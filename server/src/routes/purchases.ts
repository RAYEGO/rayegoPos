import {
  AfectacionIgv,
  EstadoCompra,
  EstadoCompraFinanciero,
  EstadoCompraLogistico,
  TipoComprobante,
  TipoDocumentoIdentidad,
} from '@prisma/client'
import type { FastifyInstance } from 'fastify'
import { fundAmountSchema } from './funds.js'
import { z } from 'zod'
import {
  createPurchaseOrder,
  createPurchaseReception,
  getPurchaseDashboard,
  getPurchaseOrderById,
  registerPurchasePayment,
  receivePurchaseItem,
  returnPurchaseItem,
  updatePurchaseOrder,
} from '../modules/purchases/purchases.service.js'

const purchaseDashboardQuerySchema = z.object({
  search: z.string().optional(),
  status: z.nativeEnum(EstadoCompra).optional(),
  logisticsStatus: z.nativeEnum(EstadoCompraLogistico).optional(),
  financialStatus: z.nativeEnum(EstadoCompraFinanciero).optional(),
  branchId: z.string().uuid().optional(),
  supplierId: z.string().uuid().optional(),
})

const getPurchaseOrderParamSchema = z.object({
  id: z.string().uuid(),
})

const purchaseOccasionalSupplierSchema = z.object({
  nombre: z.string().max(200).optional(),
  tipoDocumento: z.nativeEnum(TipoDocumentoIdentidad).optional(),
  numeroDocumento: z.string().max(20).optional(),
})

const createPurchaseOrderSchema = z.object({
  sucursalId: z.string().uuid().optional(),
  proveedorId: z.string().uuid().nullish(),
  proveedorOcasional: purchaseOccasionalSupplierSchema.optional(),
  guardarProveedor: z.boolean().optional(),
  fechaEmision: z.string().optional(),
  fechaRecepcion: z.string().optional(),
  tipoComprobante: z.nativeEnum(TipoComprobante).optional(),
  serieComprobante: z.string().max(20).optional(),
  numeroComprobante: z.string().max(30).optional(),
  estado: z.enum([EstadoCompra.BORRADOR, EstadoCompra.REGISTRADA]),
  observaciones: z.string().max(255).optional(),
  items: z
    .array(
      z.object({
        productoId: z.string().uuid(),
        cantidad: z.number().int().positive(),
        costoUnitario: z.number().nonnegative(),
        porcentajeImpuesto: z.number().min(0).max(100).optional(),
        afectacionIgv: z.nativeEnum(AfectacionIgv).optional(),
      }),
    )
    .min(1),
})

const updatePurchaseOrderParamSchema = z.object({
  id: z.string().uuid(),
})

const updatePurchaseOrderBodySchema = createPurchaseOrderSchema
  .partial()
  .required({ items: true })

const receivePurchaseItemSchema = z.object({
  detalleCompraId: z.string().uuid(),
  numeroLote: z.string().min(1).max(80),
  fechaFabricacion: z.string().optional(),
  fechaVencimiento: z.string(),
  cantidadRecibida: z.number().int().positive(),
  stockReservado: z.number().int().min(0).optional(),
  stockBloqueado: z.number().int().min(0).optional(),
  almacen: z.string().max(120).optional(),
  observaciones: z.string().max(255).optional(),
})

const createPurchaseReceptionSchema = z.object({
  compraId: z.string().uuid(),
  observaciones: z.string().max(255).optional(),
  items: z.array(receivePurchaseItemSchema).min(1),
})

const returnPurchaseItemSchema = z.object({
  lotId: z.string().uuid(),
  detalleCompraId: z.string().uuid().optional(),
  target: z.enum(['DISPONIBLE', 'RESERVADO', 'BLOQUEADO']),
  quantity: z.number().int().positive(),
  observaciones: z.string().max(255).optional(),
})

const registerPurchasePaymentSchema = z.object({
  fondoId: z.string().uuid(),
  idempotencyKey: z.string().uuid(),
  compraId: z.string().uuid(),
  formaPagoId: z.string().uuid(),
  monto: fundAmountSchema,
  fechaPago: z.iso.date().optional(),
  referenciaExterna: z.string().max(120).optional(),
  observaciones: z.string().max(255).optional(),
})

export async function purchaseRoutes(app: FastifyInstance) {
  app.get('/dashboard', async (request) => {
    const query = purchaseDashboardQuerySchema.parse(request.query)
    return getPurchaseDashboard(query, request)
  })

  app.get('/orders/:id', async (request) => {
    const { id } = getPurchaseOrderParamSchema.parse(request.params)
    return getPurchaseOrderById(id, request)
  })

  app.post('/orders', async (request) => {
    const body = createPurchaseOrderSchema.parse(request.body)
    return createPurchaseOrder(body, request)
  })

  app.put('/orders/:id', async (request) => {
    const { id } = updatePurchaseOrderParamSchema.parse(request.params)
    const body = updatePurchaseOrderBodySchema.parse(request.body)
    return updatePurchaseOrder(id, body, request)
  })

  app.post('/receipts', async (request) => {
    const body = receivePurchaseItemSchema.parse(request.body)
    return receivePurchaseItem(body, request)
  })

  app.post('/receptions', async (request) => {
    const body = createPurchaseReceptionSchema.parse(request.body)
    return createPurchaseReception(body, request)
  })

  app.post('/returns', async (request) => {
    const body = returnPurchaseItemSchema.parse(request.body)
    return returnPurchaseItem(body, request)
  })

  app.post('/payments', async (request) => {
    const body = registerPurchasePaymentSchema.parse(request.body)
    return registerPurchasePayment(body, request)
  })
}
