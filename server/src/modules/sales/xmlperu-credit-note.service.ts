import { Prisma, TipoComprobante } from '@prisma/client'
import { prisma } from '../../lib/prisma.js'
import { getXmlPeruTokenForEmpresa } from '../admin-pos/xmlperu-credentials.service.js'
import { recordXmlPeruConsumption } from '../admin-pos/xmlperu-credits.service.js'

const XMLPERU_API = 'https://api.xmlperu.dev/v1'
const locks = new Set<string>()

type ReasonCode = '01' | '06'
const reasons: Record<ReasonCode, string> = {
  '01': 'Anulación de la operación',
  '06': 'Devolución total',
}

const creditNoteSaleInclude = {
  sucursal: { include: { empresa: true } },
  cliente: true,
  detalles: { where: { deletedAt: null }, include: { producto: { include: { unidadMedida: true } } } },
  notasCredito: { orderBy: { createdAt: 'desc' }, take: 1 },
  cambiosVenta: {
    where: { deletedAt: null },
    include: { lineas: { where: { deletedAt: null } } },
    orderBy: { createdAt: 'desc' },
  },
} satisfies Prisma.VentaInclude

type CreditNoteSale = Prisma.VentaGetPayload<{ include: typeof creditNoteSaleInclude }>

function findFullOperationalReturn(sale: CreditNoteSale) {
  if (!sale.detalles.length || sale.detalles.some((detail) => detail.tipoLinea !== 'PRODUCTO_REGISTRADO' || !detail.productoId)) return null
  const expectedTotal = Number(sale.total)
  return sale.cambiosVenta.find((operation) => {
    if (Number(operation.totalEntregado) !== 0 || Math.abs(Number(operation.totalDevuelto) - expectedTotal) >= 0.01) return false
    if (operation.lineas.some((line) => line.tipo !== 'DEVUELTO')) return false
    return sale.detalles.every((detail) =>
      operation.lineas
        .filter((line) => line.tipo === 'DEVUELTO' && line.detalleVentaId === detail.id)
        .reduce((sum, line) => sum + line.cantidad, 0) === detail.cantidad,
    )
  }) ?? null
}

const roundMoney = (value: number) => Number(value.toFixed(2))
function peruDate(value: Date) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(value)
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '00'
  return `${get('year')}-${get('month')}-${get('day')}`
}
function docType(type: TipoComprobante) { return type === TipoComprobante.FACTURA ? '01' : '03' }
function noteSeries(type: TipoComprobante) { return type === TipoComprobante.FACTURA ? 'FC01' : 'BC01' }
function unitCode(value: string | null | undefined) {
  const symbol = (value ?? '').toUpperCase()
  if (['KG', 'KGM'].includes(symbol)) return 'KGM'
  if (['L', 'LT', 'LTR'].includes(symbol)) return 'LTR'
  if (['M', 'MT', 'MTR'].includes(symbol)) return 'MTR'
  return 'NIU'
}

/** Emits only a full-operation cancellation or full return note, linked to its original CPE. */
export async function issueXmlPeruCreditNote(saleId: string, companyId: string, branchId: string, userId: string, reasonCode: ReasonCode, descriptionInput?: string) {
  if (locks.has(saleId)) throw Object.assign(new Error('Ya se está procesando una nota para esta venta.'), { statusCode: 409 })
  locks.add(saleId)
  try {
    const sale = await prisma.venta.findFirst({
      where: { id: saleId, deletedAt: null, sucursalId: branchId, sucursal: { empresaId: companyId } },
      include: creditNoteSaleInclude,
    })
    if (!sale) throw Object.assign(new Error('La venta no existe en la sucursal activa.'), { statusCode: 404 })
    if (sale.tipoComprobante !== TipoComprobante.BOLETA && sale.tipoComprobante !== TipoComprobante.FACTURA) throw Object.assign(new Error('La nota de crédito requiere una boleta o factura electrónica.'), { statusCode: 409 })
    if (!sale.serie || !sale.numero || !sale.xmlPeruExternalId || sale.xmlPeruEstado !== 'ACEPTADO') throw Object.assign(new Error('Solo puedes emitir una nota cuando el comprobante original esté aceptado por SUNAT.'), { statusCode: 409 })
    const priorNote = sale.notasCredito[0]
    const safePendingRetry = priorNote?.estado === 'PENDIENTE_REVISION' && !priorNote.externalId
    if (priorNote && priorNote.externalId) throw Object.assign(new Error('Ya existe una nota de crédito enviada para este comprobante. No generes otra mientras su estado esté en revisión.'), { statusCode: 409 })
    if (priorNote && !safePendingRetry && !['ERROR_VALIDACION', 'RECHAZADO'].includes(priorNote.estado)) throw Object.assign(new Error('Ya existe una nota de crédito en curso para este comprobante.'), { statusCode: 409 })
    const snapshot = sale.clienteSnapshot && typeof sale.clienteSnapshot === 'object' && !Array.isArray(sale.clienteSnapshot)
      ? sale.clienteSnapshot as { tipoDocumento?: string; numeroDocumento?: string; nombre?: string }
      : null
    const customerType = sale.cliente?.tipoDocumento ?? snapshot?.tipoDocumento ?? null
    const customerNumber = sale.cliente?.numeroDocumento ?? snapshot?.numeroDocumento ?? null
    if (sale.tipoComprobante === TipoComprobante.FACTURA && (customerType !== 'RUC' || !customerNumber)) throw Object.assign(new Error('La factura debe conservar el RUC original para emitir la nota.'), { statusCode: 409 })
    if (customerNumber && (!customerType || !['RUC', 'DNI'].includes(customerType))) throw Object.assign(new Error('El cliente de la venta no tiene un documento compatible con la nota.'), { statusCode: 409 })

    const effectiveReasonCode = safePendingRetry ? priorNote.codigoMotivo as ReasonCode : reasonCode
    const fullReturnOperation = effectiveReasonCode === '06' ? findFullOperationalReturn(sale) : null
    const description = (safePendingRetry ? priorNote.descripcionMotivo : descriptionInput?.trim() || reasons[effectiveReasonCode]).replace(/[\r\n\t]+/g, ' ').slice(0, 250)
    const company = sale.sucursal.empresa
    const branch = sale.sucursal
    const token = await getXmlPeruTokenForEmpresa(companyId)
    const accountResponse = await fetch(`${XMLPERU_API}/me`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, signal: AbortSignal.timeout(8_000) })
    const account = await accountResponse.json().catch(() => null) as { success?: boolean; data?: { company?: { ruc?: string; environment?: string; is_active?: boolean } } } | null
    const provider = account?.data?.company
    if (!accountResponse.ok || !account?.success || !provider) throw Object.assign(new Error('No se pudo validar la conexión de XmlPeru.'), { statusCode: 502 })
    if (provider.ruc?.replace(/\D/g, '') !== company.numeroDocumento.replace(/\D/g, '')) throw Object.assign(new Error('El RUC del token XmlPeru no coincide con la empresa.'), { statusCode: 409 })
    const environment = provider.environment ?? ''
    if (environment !== '01' && !(environment === '02' && process.env.XMLPERU_ALLOW_PRODUCTION_EMISSION === 'true' && !company.esDemo)) throw Object.assign(new Error(company.esDemo ? 'La emisión en producción está bloqueada para la empresa de demostración.' : 'La emisión en producción está bloqueada en esta instalación.'), { statusCode: 409 })
    if (provider.is_active === false) throw Object.assign(new Error('La empresa emisora está inactiva en XmlPeru.'), { statusCode: 409 })

    const noteType = sale.tipoComprobante
    const noteSerie = noteSeries(noteType)
    const reserved = safePendingRetry ? { note: priorNote, number: priorNote.numero } : await prisma.$transaction(async (tx) => {
      const series = await tx.serieDocumento.upsert({
        where: { empresaId_sucursalId_tipoComprobante_serie: { empresaId: companyId, sucursalId: branchId, tipoComprobante: TipoComprobante.NOTA_CREDITO, serie: noteSerie } },
        update: { activo: true, deletedAt: null, updatedById: userId },
        create: { empresaId: companyId, sucursalId: branchId, tipoComprobante: TipoComprobante.NOTA_CREDITO, serie: noteSerie, createdById: userId, updatedById: userId },
      })
      const updated = await tx.serieDocumento.update({ where: { id: series.id }, data: { siguienteNumero: { increment: 1 }, updatedById: userId } })
      const number = String(updated.siguienteNumero - 1).padStart(updated.longitudNumero, '0')
      const note = await tx.xmlPeruNotaCredito.create({ data: { ventaId: sale.id, cambioVentaId: fullReturnOperation?.id ?? null, serie: noteSerie, numero: number, codigoMotivo: effectiveReasonCode, descripcionMotivo: description, estado: 'PENDIENTE_FIRMA', createdById: userId } })
      return { note, number }
    }, { isolationLevel: 'Serializable' })
    if (safePendingRetry && fullReturnOperation && !priorNote.cambioVentaId) {
      await prisma.xmlPeruNotaCredito.update({ where: { id: priorNote.id }, data: { cambioVentaId: fullReturnOperation.id } })
    }

    const tipoDocumento = docType(sale.tipoComprobante)
    const details = sale.detalles.map((detail) => {
      const quantity = Number(detail.cantidadPresentacion ?? detail.cantidadEmpaque ?? detail.cantidad)
      const factor = Number(detail.factorPresentacion ?? detail.factorEmpaque ?? 1)
      const subtotal = Number(detail.subtotal)
      const lineQuantity = quantity > 0 ? quantity : Number(detail.cantidad) / factor
      return {
        descripcion: detail.producto?.nombre ?? detail.descripcion ?? 'Producto',
        cantidad: lineQuantity,
        unidad: unitCode(detail.producto?.unidadMedida?.simbolo ?? detail.simboloUnidad),
        valorUnitario: lineQuantity > 0 ? roundMoney(subtotal / lineQuantity) : 0,
        afectacionIgv: detail.afectacionIgv === 'EXONERADO' ? '20' : detail.afectacionIgv === 'INAFECTO' ? '30' : '10',
        porcentajeIgv: detail.afectacionIgv === 'GRAVADO' ? Number(detail.porcentajeImpuesto ?? 18) : 0,
      }
    })
    const clientType = customerType === 'RUC' ? '6' : '1'
    const clientName = sale.cliente
      ? sale.cliente.razonSocial || sale.cliente.nombreCompleto || `${sale.cliente.nombres ?? ''} ${sale.cliente.apellidos ?? ''}`.trim()
      : snapshot?.nombre
    const payload = {
      tipoDoc: '07', serie: noteSerie, correlativo: reserved.number,
      fechaEmision: peruDate(new Date()), tipoMoneda: company.monedaBase,
      formaPago: 'Contado', tipoOperacion: '0101',
      emisor: { ruc: company.numeroDocumento, razonSocial: company.razonSocial, establecimiento: {
        ubigeo: branch.ubigeo, codLocal: branch.codigoLocalSunat, departamento: branch.departamento?.trim().toUpperCase(),
        provincia: branch.provincia?.trim().toUpperCase(), distrito: branch.distrito?.trim().toUpperCase(),
        direccion: branch.direccion || company.direccion, codigoPais: 'PE',
      } },
      cliente: customerNumber ? { tipoDoc: clientType, numDoc: customerNumber.replace(/\D/g, ''), nombre: clientName || 'CLIENTE' } : { tipoDoc: '1', numDoc: '00000000', nombre: 'CLIENTES VARIOS' },
      items: details,
      documentoAfectado: { id: `${sale.serie}-${sale.numero}`, tipoDoc: tipoDocumento, fechaEmision: peruDate(sale.fechaEmision) },
      codMotivo: effectiveReasonCode, desMotivo: description,
    }

    let response: Response
    try {
      response = await fetch(`${XMLPERU_API}/cpe`, { method: 'POST', headers: {
        Authorization: `Bearer ${token}`, Accept: 'application/json', 'Content-Type': 'application/json',
        'Idempotency-Key': `rayego-credit-note-${reserved.note.id}`,
      }, body: JSON.stringify(payload), signal: AbortSignal.timeout(12_000) })
    } catch {
      await prisma.xmlPeruNotaCredito.update({ where: { id: reserved.note.id }, data: { estado: 'PENDIENTE_REVISION', mensaje: 'No se confirmó la respuesta. Consulta XmlPeru antes de reintentar.' } })
      throw Object.assign(new Error('No se confirmó la respuesta de XmlPeru. La nota quedó pendiente de revisión para evitar duplicarla.'), { statusCode: 502 })
    }
    const result = await response.json().catch(() => null) as { success?: boolean; message?: string; errors?: string[]; external_id?: string; environment?: string; filename?: string; hash?: string; xml?: string; status?: string } | null
    if (!response.ok || !result?.success || !result.external_id) {
      const message = result?.errors?.join(' · ') || result?.message || `XmlPeru respondió ${response.status}.`
      await prisma.xmlPeruNotaCredito.update({ where: { id: reserved.note.id }, data: { estado: 'ERROR_VALIDACION', mensaje: message } })
      throw Object.assign(new Error(message), { statusCode: response.status >= 400 && response.status < 500 ? response.status : 502 })
    }
    const { xml, ...safeResult } = result
    const saved = await prisma.xmlPeruNotaCredito.update({ where: { id: reserved.note.id }, data: {
      estado: result.status === 'to_send' ? 'PENDIENTE_ENVIO_MANUAL' : 'FIRMADO_PENDIENTE_SUNAT',
      externalId: result.external_id, environment: result.environment ?? environment, filename: result.filename,
      hash: result.hash, xml, mensaje: result.message ?? null, respuesta: safeResult as never, emitidoAt: new Date(),
    } })
    await recordXmlPeruConsumption({ empresaId: companyId, sucursalId: branchId, notaCreditoId: saved.id,
      cantidad: environment === '01' ? 0.1 : 1, referencia: saved.id,
      observacion: `NOTA_CREDITO ${saved.serie}-${saved.numero} para ${sale.serie}-${sale.numero}; ambiente ${environment}` })
    return { id: saved.id, serie: saved.serie, numero: saved.numero, estado: saved.estado, externalId: saved.externalId, mensaje: saved.mensaje }
  } finally {
    locks.delete(saleId)
  }
}

export async function refreshXmlPeruCreditNote(noteId: string, companyId: string) {
  const note = await prisma.xmlPeruNotaCredito.findFirst({ where: { id: noteId, venta: { sucursal: { empresaId: companyId } } }, include: { venta: { select: { sucursal: { select: { empresaId: true } } } } } })
  if (!note) throw Object.assign(new Error('La nota de crédito no existe.'), { statusCode: 404 })
  if (!note.externalId) return { estado: note.estado, actualizado: false }
  const token = await getXmlPeruTokenForEmpresa(companyId)
  const response = await fetch(`${XMLPERU_API}/cpe/${note.externalId}`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, signal: AbortSignal.timeout(8_000) })
  const payload = await response.json().catch(() => null) as { success?: boolean; data?: { document?: { resolved?: boolean; status?: string; result?: { message?: string } | null } }; message?: string } | null
  const document = payload?.data?.document
  if (!response.ok || payload?.success !== true || !document) throw Object.assign(new Error(payload?.message ?? 'No se pudo consultar la nota en XmlPeru.'), { statusCode: 502 })
  const states: Record<string, string> = { registered: 'FIRMADO_PENDIENTE_SUNAT', sent: 'ENVIADO_PENDIENTE_SUNAT', to_send: 'PENDIENTE_ENVIO_MANUAL', to_summarize: 'PENDIENTE_RESUMEN', accepted: 'ACEPTADO', observed: 'ACEPTADO_CON_OBSERVACIONES', rejected: 'RECHAZADO' }
  const state = states[document.status ?? ''] ?? note.estado
  await prisma.xmlPeruNotaCredito.update({ where: { id: note.id }, data: { estado: state, mensaje: document.result?.message ?? undefined, respuesta: payload as never } })
  return { estado: state, resuelto: document.resolved ?? false, actualizado: true }
}
