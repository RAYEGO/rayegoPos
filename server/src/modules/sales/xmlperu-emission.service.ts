import { TipoComprobante } from '@prisma/client'
import { prisma } from '../../lib/prisma.js'
import { getXmlPeruTokenForEmpresa } from '../admin-pos/xmlperu-credentials.service.js'
import { recordXmlPeruConsumption } from '../admin-pos/xmlperu-credits.service.js'

const XMLPERU_API = 'https://api.xmlperu.dev/v1'
const retryLocks = new Set<string>()

type XmlPeruDocument = {
  success?: boolean
  message?: string
  external_id?: string
  filename?: string
  hash?: string
  environment?: string
  environment_name?: string
  status?: string
  xml?: string
  errors?: string[]
  data?: { company?: { ruc?: string; environment?: string; is_active?: boolean } }
}

const money = (amount: number) => Number(amount.toFixed(2))

function peruDateTime(value: Date) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(value)
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '00'
  return `${get('year')}-${get('month')}-${get('day')}`
}

function unitCode(symbol: string | null | undefined) {
  const normalized = (symbol ?? '').trim().toUpperCase()
  if (['KG', 'KGM'].includes(normalized)) return 'KGM'
  if (['L', 'LT', 'LTR'].includes(normalized)) return 'LTR'
  if (['M', 'MT', 'MTR'].includes(normalized)) return 'MTR'
  if (['H', 'HR', 'HUR'].includes(normalized)) return 'HUR'
  return 'NIU'
}

function customerDocumentType(kind: string | null) {
  if (kind === 'RUC') return '6'
  if (kind === 'DNI') return '1'
  return null
}

async function saveFailure(saleId: string, state: string, message: string, response?: unknown) {
  await prisma.venta.update({
    where: { id: saleId },
    data: { xmlPeruEstado: state, xmlPeruMensaje: message, xmlPeruRespuesta: response as never ?? undefined },
  })
}

/**
 * Signs/queues a saved sale in XmlPeru. The stable sale id is the provider
 * idempotency key so retries after a timeout cannot create a second CPE.
 */
export async function emitSaleToXmlPeru(saleId: string) {
  if (retryLocks.has(saleId)) return
  retryLocks.add(saleId)
  try {
    const sale = await prisma.venta.findUnique({
      where: { id: saleId },
      include: {
        sucursal: { include: { empresa: true } },
        cliente: true,
        detalles: { where: { deletedAt: null }, include: { producto: { include: { unidadMedida: true } }, presentacion: true } },
      },
    })
    if (!sale || (sale.tipoComprobante !== TipoComprobante.BOLETA && sale.tipoComprobante !== TipoComprobante.FACTURA)) return
    if (sale.xmlPeruEstado && sale.xmlPeruEstado !== 'PENDIENTE_FIRMA') return

    const empresa = sale.sucursal.empresa
    const sucursal = sale.sucursal
    if (!/^\d{11}$/.test(empresa.numeroDocumento) || !/^\d{6}$/.test(sucursal.ubigeo ?? '') || !sucursal.departamento || !sucursal.provincia || !sucursal.distrito || !(sucursal.direccion || empresa.direccion)) {
      await saveFailure(saleId, 'CONFIGURACION_INCOMPLETA', 'Completa RUC, dirección, ubigeo, departamento, provincia y distrito en la configuración de la sucursal antes de emitir.')
      return
    }

    let token: string
    try {
      token = await getXmlPeruTokenForEmpresa(empresa.id)
    } catch {
      await saveFailure(saleId, 'SIN_CREDENCIAL', 'La empresa aún no tiene una credencial XmlPeru configurada.')
      return
    }

    let accountResponse: Response
    try {
      accountResponse = await fetch(`${XMLPERU_API}/me`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        signal: AbortSignal.timeout(8_000),
      })
    } catch {
      await saveFailure(saleId, 'PENDIENTE_REVISION', 'XmlPeru no respondió al validar el entorno; la venta quedó guardada sin emitir. Puedes volver a intentar.')
      return
    }
    const account = await accountResponse.json().catch(() => null) as XmlPeruDocument | null
    const providerCompany = account?.data?.company
    if (!accountResponse.ok || account?.success !== true || !providerCompany) {
      await saveFailure(saleId, 'ERROR_CREDENCIAL', 'No se pudo validar la cuenta de XmlPeru. Revisa la credencial guardada.')
      return
    }
    if (providerCompany.ruc?.replace(/\D/g, '') !== empresa.numeroDocumento.replace(/\D/g, '')) {
      await saveFailure(saleId, 'RUC_NO_COINCIDE', 'El RUC del token XmlPeru no coincide con el RUC de la empresa en Rayego POS.')
      return
    }
    const environment = providerCompany.environment ?? ''
    const productionEmissionEnabled = environment === '02' && process.env.XMLPERU_ALLOW_PRODUCTION_EMISSION === 'true' && !empresa.esDemo
    if (environment !== '01' && !productionEmissionEnabled) {
      const message = empresa.esDemo
        ? 'La emisión en producción está bloqueada para la empresa de demostración.'
        : 'La emisión real está bloqueada en esta instalación. Habilítala de forma explícita después de validar la configuración fiscal.'
      await prisma.venta.update({ where: { id: sale.id }, data: { xmlPeruEstado: 'PRODUCCION_BLOQUEADA', xmlPeruEnvironment: environment, xmlPeruMensaje: message } })
      return
    }
    if (providerCompany.is_active === false) {
      await saveFailure(saleId, 'EMPRESA_XMLPERU_INACTIVA', 'La empresa emisora no está activa en XmlPeru.')
      return
    }

    const tipoDocumento = sale.tipoComprobante === TipoComprobante.FACTURA ? '01' : '03'
    let cliente: { tipoDoc: string; numDoc: string; nombre: string; address?: { ubigeo: string; direccion: string; codigoPais: string } }
    const snapshot = sale.clienteSnapshot && typeof sale.clienteSnapshot === 'object' && !Array.isArray(sale.clienteSnapshot)
      ? sale.clienteSnapshot as { tipoDocumento?: string; numeroDocumento?: string; nombre?: string; direccion?: string | null }
      : null
    const customerType = sale.cliente?.tipoDocumento ?? snapshot?.tipoDocumento ?? null
    const customerNumber = sale.cliente?.numeroDocumento ?? snapshot?.numeroDocumento ?? null
    const customerName = sale.cliente
      ? sale.cliente.razonSocial || sale.cliente.nombreCompleto || `${sale.cliente.nombres ?? ''} ${sale.cliente.apellidos ?? ''}`.trim()
      : snapshot?.nombre
    const customerAddress = sale.cliente?.direccion ?? snapshot?.direccion ?? null
    if (customerNumber && customerDocumentType(customerType)) {
      cliente = {
        tipoDoc: customerDocumentType(customerType)!,
        numDoc: customerNumber.replace(/\D/g, ''),
        nombre: customerName || 'CLIENTE',
        ...(sale.cliente?.ubigeo && customerAddress ? { address: { ubigeo: sale.cliente.ubigeo, direccion: customerAddress, codigoPais: 'PE' } } : {}),
      }
    } else if (tipoDocumento === '03' && !sale.cliente && !snapshot) {
      cliente = { tipoDoc: '1', numDoc: '00000000', nombre: 'CLIENTES VARIOS' }
    } else {
      await saveFailure(saleId, 'CLIENTE_INCOMPLETO', tipoDocumento === '01'
        ? 'Para emitir factura, selecciona un cliente con RUC vÃ¡lido o consulta sus datos fiscales.'
        : 'Para emitir boleta, selecciona un cliente con DNI o RUC vÃ¡lido.')
      return
    }
    if (tipoDocumento === '01' && cliente.tipoDoc !== '6') {
      await saveFailure(saleId, 'CLIENTE_INCOMPLETO', 'La factura requiere un cliente con RUC vÃ¡lido.')
      return
    }

    const details = sale.detalles.map((detail) => {
      const quantity = detail.cantidadPresentacion ?? detail.cantidadEmpaque ?? detail.cantidad
      const baseSubtotal = Number(detail.subtotal)
      const baseQuantity = Number(detail.cantidad)
      const presentationFactor = detail.factorPresentacion ?? detail.factorEmpaque ?? 1
      const lineQuantity = quantity > 0 ? quantity : baseQuantity / presentationFactor
      const netUnitValue = lineQuantity > 0 ? money(baseSubtotal / lineQuantity) : 0
      const affectation = detail.afectacionIgv === 'EXONERADO' ? '20' : detail.afectacionIgv === 'INAFECTO' ? '30' : '10'
      return {
        descripcion: detail.producto?.nombre ?? detail.descripcion ?? 'Producto',
        cantidad: lineQuantity,
        unidad: unitCode(detail.producto?.unidadMedida?.simbolo ?? detail.simboloUnidad),
        valorUnitario: netUnitValue,
        afectacionIgv: affectation,
        porcentajeIgv: detail.afectacionIgv === 'GRAVADO' ? Number(detail.porcentajeImpuesto ?? 18) : 0,
      }
    })
    const payload = {
      tipoDoc: tipoDocumento,
      serie: sale.serie,
      correlativo: sale.numero,
      fechaEmision: peruDateTime(sale.fechaEmision),
      tipoMoneda: empresa.monedaBase,
      formaPago: sale.saldoPendiente.gt(0) ? 'Credito' : 'Contado',
      emisor: {
        ruc: empresa.numeroDocumento,
        razonSocial: empresa.razonSocial,
        establecimiento: {
          ubigeo: sucursal.ubigeo,
          codLocal: sucursal.codigoLocalSunat,
          departamento: sucursal.departamento.trim().toUpperCase(),
          provincia: sucursal.provincia.trim().toUpperCase(),
          distrito: sucursal.distrito.trim().toUpperCase(),
          direccion: sucursal.direccion || empresa.direccion,
          codigoPais: 'PE',
        },
      },
      cliente,
      items: details,
    }

    let response: Response
    try {
      response = await fetch(`${XMLPERU_API}/cpe`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'Idempotency-Key': `rayego-sale-${sale.id}`,
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(12_000),
      })
    } catch {
      await saveFailure(saleId, 'PENDIENTE_REVISION', 'No se pudo confirmar la respuesta de XmlPeru. No reemitas: revisa el estado en XmlPeru antes de continuar.')
      return
    }
    const result = await response.json().catch(() => null) as XmlPeruDocument | null
    if (!response.ok || result?.success !== true) {
      const message = result?.errors?.join(' · ') || result?.message || `XmlPeru respondió con estado ${response.status}.`
      await prisma.venta.update({
        where: { id: sale.id },
        data: { xmlPeruEstado: response.status === 422 ? 'ERROR_VALIDACION' : 'ERROR_XMLPERU', xmlPeruEnvironment: environment, xmlPeruMensaje: message, xmlPeruRespuesta: result as never ?? undefined },
      })
      return
    }
    const responseWithoutXml = { ...result }
    delete responseWithoutXml.xml
    await prisma.venta.update({
      where: { id: sale.id },
      data: {
        xmlPeruEstado: result.status === 'to_send' ? 'PENDIENTE_ENVIO_MANUAL' : 'FIRMADO_PENDIENTE_SUNAT',
        xmlPeruExternalId: result.external_id,
        xmlPeruEnvironment: result.environment ?? environment,
        xmlPeruFilename: result.filename,
        xmlPeruHash: result.hash,
        xmlPeruXml: result.xml,
        xmlPeruMensaje: result.message ?? null,
        xmlPeruRespuesta: responseWithoutXml as never,
        xmlPeruEmitidoAt: new Date(),
      },
    })
    try {
      await recordXmlPeruConsumption({
        empresaId: empresa.id,
        sucursalId: sucursal.id,
        ventaId: sale.id,
        cantidad: environment === '01' ? 0.1 : 1,
        referencia: sale.id,
        observacion: `${sale.tipoComprobante} ${sale.serie}-${sale.numero} firmado en entorno ${environment}`,
      })
    } catch (error) {
      console.error('No se pudo guardar el consumo de firma XmlPeru:', error)
    }
  } finally {
    retryLocks.delete(saleId)
  }
}

export async function schedulePendingXmlPeruSales() {
  const pending = await prisma.venta.findMany({
    where: { xmlPeruEstado: 'PENDIENTE_FIRMA', tipoComprobante: { in: [TipoComprobante.BOLETA, TipoComprobante.FACTURA] }, deletedAt: null },
    select: { id: true },
    orderBy: { createdAt: 'asc' },
    take: 10,
  })
  await Promise.all(pending.map((sale) => emitSaleToXmlPeru(sale.id)))
}

export async function retryXmlPeruSale(saleId: string, companyId: string) {
  const sale = await prisma.venta.findFirst({
    where: { id: saleId, sucursal: { empresaId: companyId }, deletedAt: null },
    select: { id: true, xmlPeruEstado: true, xmlPeruExternalId: true },
  })
  if (!sale) throw Object.assign(new Error('La venta no existe.'), { statusCode: 404 })
  const safeRetryStates = [
    'PENDIENTE_FIRMA', 'PENDIENTE_REVISION', 'SIN_CREDENCIAL', 'ERROR_CREDENCIAL',
    'RUC_NO_COINCIDE', 'CONFIGURACION_INCOMPLETA', 'PRODUCCION_BLOQUEADA', 'ERROR_XMLPERU',
  ]
  if (sale.xmlPeruExternalId || !safeRetryStates.includes(sale.xmlPeruEstado ?? '')) {
    throw Object.assign(new Error('Esta venta no se puede reemitir. Consulta su estado en XmlPeru para evitar duplicados.'), { statusCode: 409 })
  }
  await prisma.venta.update({ where: { id: saleId }, data: { xmlPeruEstado: 'PENDIENTE_FIRMA', xmlPeruMensaje: null } })
  void emitSaleToXmlPeru(saleId)
  return { ventaId: saleId, estado: 'PENDIENTE_FIRMA' }
}

export async function getXmlPeruSignedXml(saleId: string, companyId: string) {
  const sale = await prisma.venta.findFirst({
    where: { id: saleId, sucursal: { empresaId: companyId }, deletedAt: null },
    select: { xmlPeruXml: true, xmlPeruFilename: true, tipoComprobante: true },
  })
  if (!sale) throw Object.assign(new Error('La venta no existe.'), { statusCode: 404 })
  if (!sale.xmlPeruXml) throw Object.assign(new Error('XmlPeru aún no ha devuelto el XML firmado.'), { statusCode: 409 })
  return { xml: Buffer.from(sale.xmlPeruXml, 'base64'), filename: `${sale.xmlPeruFilename ?? 'comprobante'}.xml` }
}

export async function refreshXmlPeruSaleStatus(saleId: string, companyId: string) {
  const sale = await prisma.venta.findFirst({
    where: { id: saleId, sucursal: { empresaId: companyId }, deletedAt: null },
    select: { id: true, xmlPeruExternalId: true, xmlPeruEstado: true, sucursal: { select: { empresaId: true } } },
  })
  if (!sale) throw Object.assign(new Error('La venta no existe.'), { statusCode: 404 })
  if (!sale.xmlPeruExternalId) return { estado: sale.xmlPeruEstado, actualizado: false }
  const token = await getXmlPeruTokenForEmpresa(sale.sucursal.empresaId)
  const response = await fetch(`${XMLPERU_API}/cpe/${sale.xmlPeruExternalId}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(8_000),
  })
  const payload = await response.json().catch(() => null) as {
    success?: boolean
    data?: { document?: { resolved?: boolean; status?: string; status_code?: string; result?: { message?: string } | null } }
    message?: string
  } | null
  if (!response.ok || payload?.success !== true || !payload.data?.document) {
    throw Object.assign(new Error(payload?.message ?? 'No se pudo consultar el estado del comprobante en XmlPeru.'), { statusCode: 502 })
  }
  const document = payload.data.document
  const normalizedStatus: Record<string, string> = {
    registered: 'FIRMADO_PENDIENTE_SUNAT',
    sent: 'ENVIADO_PENDIENTE_SUNAT',
    to_send: 'PENDIENTE_ENVIO_MANUAL',
    to_summarize: 'PENDIENTE_RESUMEN',
    accepted: 'ACEPTADO',
    observed: 'ACEPTADO_CON_OBSERVACIONES',
    rejected: 'RECHAZADO',
  }
  const state = normalizedStatus[document.status ?? ''] ?? sale.xmlPeruEstado ?? 'FIRMADO_PENDIENTE_SUNAT'
  const resultMessage = document.result?.message ?? null
  await prisma.venta.update({ where: { id: saleId }, data: { xmlPeruEstado: state, xmlPeruMensaje: resultMessage ?? undefined, xmlPeruRespuesta: payload as never } })
  return { estado: state, resuelto: document.resolved ?? false, mensaje: resultMessage, actualizado: true }
}

export async function sendXmlPeruSale(saleId: string, companyId: string) {
  const sale = await prisma.venta.findFirst({
    where: { id: saleId, sucursal: { empresaId: companyId }, deletedAt: null },
    select: { id: true, xmlPeruExternalId: true, xmlPeruEstado: true },
  })
  if (!sale) throw Object.assign(new Error('La venta no existe.'), { statusCode: 404 })
  if (!sale.xmlPeruExternalId || sale.xmlPeruEstado !== 'PENDIENTE_ENVIO_MANUAL') {
    throw Object.assign(new Error('Este comprobante no está pendiente de envío manual.'), { statusCode: 409 })
  }
  const token = await getXmlPeruTokenForEmpresa(companyId)
  let response: Response
  try {
    response = await fetch(`${XMLPERU_API}/cpe/${sale.xmlPeruExternalId}/send`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
        'Idempotency-Key': `rayego-send-${sale.id}`,
      },
      signal: AbortSignal.timeout(10_000),
    })
  } catch {
    throw Object.assign(new Error('No se pudo confirmar el envío. Consulta el estado en XmlPeru antes de intentarlo otra vez.'), { statusCode: 502 })
  }
  const result = await response.json().catch(() => null) as XmlPeruDocument | null
  if (!response.ok || result?.success !== true) {
    throw Object.assign(new Error(result?.message ?? 'XmlPeru no pudo enviar el comprobante.'), { statusCode: 502 })
  }
  await prisma.venta.update({
    where: { id: sale.id },
    data: {
      xmlPeruEstado: 'ENVIADO_PENDIENTE_SUNAT',
      xmlPeruMensaje: result.message ?? 'Enviado a SUNAT; pendiente de respuesta.',
      xmlPeruRespuesta: result as never,
    },
  })
  return { ventaId: sale.id, estado: 'ENVIADO_PENDIENTE_SUNAT' }
}
