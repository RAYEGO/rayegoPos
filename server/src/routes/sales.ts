import { EstadoVenta, TipoComprobante, TipoLineaVenta } from '@prisma/client'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { cancelSale, createSale, getSaleReceipt, getSalesDashboard, getSaleSignedXml, issueSaleCreditNote, refreshSaleCreditNote, refreshSaleElectronicStatus, retrySaleElectronicEmission, sendSaleElectronicDocument } from '../modules/sales/sales.service.js'
import {
  createSaleExchange,
  getSaleExchangeable,
  liquidateSaleExchange,
  listPendingSaleExchanges,
} from '../modules/sales/saleExchange.service.js'

const salesDashboardQuerySchema = z.object({
  search: z.string().optional(),
  branchId: z.string().uuid().optional(),
  commercialTypeId: z.string().uuid().optional(),
  activePrincipleId: z.string().uuid().optional(),
  categoryId: z.string().uuid().optional(),
  availability: z.enum(['TODOS', 'CON_STOCK', 'SIN_STOCK']).optional(),
  status: z.nativeEnum(EstadoVenta).optional(),
})

const saleItemBaseSchema = z.object({
  cantidad: z.number().int().positive(),
  descuentoTotal: z.number().min(0).optional(),
  afectacionIgv: z.enum(['GRAVADO', 'EXONERADO', 'INAFECTO']).optional(),
  porcentajeImpuesto: z.number().min(0).max(100).optional(),
})

const saleProductoRegistradoSchema = saleItemBaseSchema.extend({
  tipoLinea: z.literal(TipoLineaVenta.PRODUCTO_REGISTRADO),
  productoId: z.string().uuid(),
  presentacionId: z.string().uuid(),
})

const saleVentaRapidaSchema = saleItemBaseSchema.extend({
  tipoLinea: z.literal(TipoLineaVenta.VENTA_RAPIDA),
  descripcion: z.string().min(1).max(255),
  simboloUnidad: z.string().min(1).max(20),
  precioUnitario: z.number().positive(),
})

const saleBackwardsCompatibleSchema = saleItemBaseSchema.extend({
  tipoLinea: z.undefined().optional(),
  productoId: z.string().uuid(),
  presentacionId: z.string().uuid(),
}).transform((item) => ({
  ...item,
  tipoLinea: TipoLineaVenta.PRODUCTO_REGISTRADO,
}))

const createSaleItemSchema = z.union([
  saleVentaRapidaSchema,
  saleProductoRegistradoSchema,
  saleBackwardsCompatibleSchema,
]).pipe(z.discriminatedUnion('tipoLinea', [
  saleProductoRegistradoSchema,
  saleVentaRapidaSchema,
]))

const createSaleSchema = z.object({
  sucursalId: z.string().uuid().optional(),
  clienteId: z.string().uuid().optional(),
  clienteSnapshot: z.object({
    tipoDocumento: z.enum(['DNI', 'RUC']),
    numeroDocumento: z.string().trim().regex(/^(?:\d{8}|\d{11})$/),
    nombre: z.string().trim().min(1).max(200),
    direccion: z.string().trim().max(200).nullable().optional(),
  }).optional(),
  tipoComprobante: z.nativeEnum(TipoComprobante).optional(),
  observaciones: z.string().max(255).optional(),
  // Etapa 4: clave de idempotencia por intento de emisión, generada en el
  // cliente (UUID) y reutilizada en cada reintento del mismo intento. Una nueva
  // emisión del usuario recibe una clave nueva aunque el carrito sea idéntico.
  idempotencyKey: z.string().uuid(),
  items: z.array(createSaleItemSchema).min(1),
  payments: z
    .array(
      z.object({
        formaPagoId: z.string().uuid(),
        monto: z.number().min(0),
        referenciaExterna: z.string().max(120).optional(),
        observaciones: z.string().max(255).optional(),
      }),
    )
    .default([]),
}).superRefine((value, context) => {
  if (value.clienteId && value.clienteSnapshot) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['clienteSnapshot'], message: 'Elige un cliente registrado o datos fiscales temporales, no ambos.' })
  }
  if (value.clienteSnapshot) {
    const expectedLength = value.clienteSnapshot.tipoDocumento === 'DNI' ? 8 : 11
    if (value.clienteSnapshot.numeroDocumento.length !== expectedLength) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['clienteSnapshot', 'numeroDocumento'], message: `El ${value.clienteSnapshot.tipoDocumento} debe tener ${expectedLength} dígitos.` })
    }
    if (value.tipoComprobante === TipoComprobante.FACTURA && value.clienteSnapshot.tipoDocumento !== 'RUC') {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['clienteSnapshot', 'tipoDocumento'], message: 'La factura requiere un RUC.' })
    }
  }
  if (
    (value.tipoComprobante === TipoComprobante.BOLETA || value.tipoComprobante === TipoComprobante.FACTURA) &&
    !value.clienteId &&
    !value.clienteSnapshot
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['clienteId'],
      message: value.tipoComprobante === TipoComprobante.FACTURA
        ? 'Selecciona un cliente o consulta un RUC para emitir factura.'
        : 'Selecciona un cliente o consulta un DNI/RUC para emitir boleta.',
    })
  }
})

const cancelSaleSchema = z.object({
  // El motivo de anulación es obligatorio; su contenido y longitud se validan en
  // el servidor (regla pura `validateSaleCancelReason`).
  motivo: z.string(),
  observaciones: z.string().max(255).optional(),
})

const creditNoteSchema = z.object({
  codigoMotivo: z.enum(['01', '06']),
  descripcion: z.string().trim().max(250).optional(),
})

const saleExchangeReturnedLineSchema = z.object({
  detalleVentaId: z.string().uuid(),
  cantidad: z.number().int().positive(),
})

const saleExchangeDeliveredLineSchema = z.object({
  productoId: z.string().uuid(),
  presentacionId: z.string().uuid(),
  cantidad: z.number().int().positive(),
})

const createSaleExchangeSchema = z.object({
  ventaOriginalId: z.string().uuid(),
  // El motivo es obligatorio; su contenido y longitud se validan en el servidor
  // (regla pura `validateExchangeReason`).
  motivo: z.string(),
  observaciones: z.string().max(255).optional(),
  // Canal informado (llamada, WhatsApp, etc.). Informativo: no sustituye la
  // aprobación real asociada a la sesión del aprobador.
  canalAutorizacion: z.string().max(60).optional(),
  idempotencyKey: z.string().uuid(),
  lineasDevueltas: z.array(saleExchangeReturnedLineSchema).min(1),
  lineasEntregadas: z.array(saleExchangeDeliveredLineSchema),
  // Obligatorio cuando se cobra o devuelve dinero en el turno.
  formaPagoId: z.string().uuid().optional(),
})

const liquidateSaleExchangeSchema = z.object({
  observaciones: z.string().max(255).optional(),
})

export async function salesRoutes(app: FastifyInstance) {
  app.get('/dashboard', async (request) => {
    const query = salesDashboardQuerySchema.parse(request.query)

    return getSalesDashboard({
      search: query.search,
      branchId: query.branchId,
      commercialTypeId: query.commercialTypeId,
      activePrincipleId: query.activePrincipleId,
      categoryId: query.categoryId,
      availability: query.availability,
    }, request)
  })

  app.post('/', async (request) => {
    const body = createSaleSchema.parse(request.body)
    return createSale(body, request)
  })

  // Cambio de productos vinculado a una venta emitida. Operación separada que
  // NO edita ni anula la venta original.
  app.post('/exchanges', async (request) => {
    const body = createSaleExchangeSchema.parse(request.body)
    return createSaleExchange(body, request)
  })

  // Devoluciones cuyo reembolso ya se registró en caja y requieren aprobación.
  app.get('/exchanges/pending', async (request) => {
    return listPendingSaleExchanges(request)
  })

  // Aprobación posterior ADMIN/SUPERVISOR; no registra un segundo egreso.
  app.patch('/exchanges/:id/liquidate', async (request) => {
    const params = z.object({ id: z.string().uuid() }).parse(request.params)
    const body = liquidateSaleExchangeSchema.parse(request.body)
    return liquidateSaleExchange(params.id, body, request)
  })

  // Líneas cambiables de la venta original (vendido − ya devuelto en cambios).
  app.get('/:id/exchangeable', async (request) => {
    const params = z.object({ id: z.string().uuid() }).parse(request.params)
    return getSaleExchangeable(params.id, request)
  })

  app.get('/:id/receipt', async (request) => {
    const params = z.object({ id: z.string().uuid() }).parse(request.params)
    return getSaleReceipt(params.id, request)
  })

  app.post('/:id/electronic/retry', async (request) => {
    const params = z.object({ id: z.string().uuid() }).parse(request.params)
    return retrySaleElectronicEmission(params.id, request)
  })

  app.post('/:id/electronic/refresh', async (request) => {
    const params = z.object({ id: z.string().uuid() }).parse(request.params)
    return refreshSaleElectronicStatus(params.id, request)
  })

  app.post('/:id/electronic/send', async (request) => {
    const params = z.object({ id: z.string().uuid() }).parse(request.params)
    return sendSaleElectronicDocument(params.id, request)
  })

  app.post('/:id/electronic/credit-note', async (request) => {
    const params = z.object({ id: z.string().uuid() }).parse(request.params)
    const body = creditNoteSchema.parse(request.body)
    return issueSaleCreditNote(params.id, request, body)
  })

  app.post('/electronic/credit-notes/:noteId/refresh', async (request) => {
    const params = z.object({ noteId: z.string().uuid() }).parse(request.params)
    return refreshSaleCreditNote(params.noteId, request)
  })

  app.get('/:id/electronic/xml', async (request, reply) => {
    const params = z.object({ id: z.string().uuid() }).parse(request.params)
    const result = await getSaleSignedXml(params.id, request)
    return reply.type('application/xml; charset=utf-8').header('Content-Disposition', `attachment; filename="${result.filename.replace(/[^a-zA-Z0-9._-]/g, '_')}"`).send(result.xml)
  })

  app.patch('/:id/cancel', async (request) => {
    const params = z.object({ id: z.string().uuid() }).parse(request.params)
    const body = cancelSaleSchema.parse(request.body)
    return cancelSale(params.id, request, {
      motivo: body.motivo,
      observaciones: body.observaciones,
    })
  })
}
