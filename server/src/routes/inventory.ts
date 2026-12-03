import { EstadoLote, TipoMovimientoInventario } from '@prisma/client'
import { getInventoryMovements } from '../modules/inventory/inventoryMovements.service.js'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import {
  adjustInventoryLot,
  createInventoryLot,
  getInventoryDashboard,
  transferInventoryLot,
  retireExpiredLot,
  resolveExpiredLot,
} from '../modules/inventory/inventory.service.js'

const inventoryDashboardQuerySchema = z.object({
  search: z.string().optional(),
  status: z.nativeEnum(EstadoLote).optional(),
  branchId: z.union([z.string().uuid(), z.literal('ALL')]).optional(),
  productId: z.string().uuid().optional(),
})

const createInventoryLotSchema = z.object({
  sucursalId: z.string().uuid().optional(),
  productoId: z.string().uuid(),
  proveedorId: z.string().uuid().optional(),
  numeroLote: z.string().min(2).max(80),
  fechaFabricacion: z.string().optional(),
  fechaVencimiento: z.string(),
  costoUnitario: z.number().nonnegative(),
  stockInicial: z.number().int().positive(),
  stockReservado: z.number().int().min(0).optional(),
  stockBloqueado: z.number().int().min(0).optional(),
  almacen: z.string().max(120).optional(),
  observaciones: z.string().max(255).optional(),
})

const adjustInventoryLotSchema = z.object({
  lotId: z.string().uuid(),
  presentacionId: z.string().uuid(),
  target: z.enum(['DISPONIBLE', 'RESERVADO', 'BLOQUEADO']),
  operation: z.enum(['SUMAR', 'RESTAR']),
  quantity: z.number().int().positive(),
  observaciones: z.string().trim().min(3, 'Explica el motivo del ajuste.').max(255),
})

const transferInventoryLotSchema = z.object({
  lotId: z.string().uuid(),
  destinationBranchId: z.string().uuid(),
  presentacionId: z.string().uuid(),
  quantity: z.number().int().positive(),
  destinationWarehouse: z.string().max(120).optional(),
  observaciones: z.string().max(255).optional(),
})

const retireExpiredLotSchema = z.object({ lotId: z.string().uuid(), quantity: z.number().int().positive(), reason: z.string().trim().min(3).max(255) })
const resolveExpiredLotSchema = z.object({ managementId: z.string().uuid(), disposition: z.enum(['DEVUELTO', 'DESTRUIDO']), constancia: z.string().max(255).optional() })

export async function inventoryRoutes(app: FastifyInstance) {
  app.get('/movements', async (request) => {
    const query = z.object({
      branchId: z.union([z.string().uuid(), z.literal('ALL')]).optional(),
      from: z.iso.date().optional(), to: z.iso.date().optional(), userId: z.string().uuid().optional(), productId: z.string().uuid().optional(),
      type: z.union([z.nativeEnum(TipoMovimientoInventario), z.literal('INVENTARIO_INICIAL')]).optional(), search: z.string().max(200).optional(),
      page: z.coerce.number().int().min(1).optional(), pageSize: z.coerce.number().int().min(1).max(100).optional(),
    }).parse(request.query)
    return getInventoryMovements(query, request)
  })
  app.get('/dashboard', async (request) => {
    const query = inventoryDashboardQuerySchema.parse(request.query)
    return getInventoryDashboard(query, request)
  })

  app.post('/lots', async (request) => {
    const body = createInventoryLotSchema.parse(request.body)
    return createInventoryLot(body, request)
  })

  app.post('/lots/adjust', async (request) => {
    const body = adjustInventoryLotSchema.parse(request.body)
    return adjustInventoryLot(body, request)
  })

  app.post('/lots/transfer', async (request) => {
    const body = transferInventoryLotSchema.parse(request.body)
    return transferInventoryLot(body, request)
  })

  app.post('/lots/expired/retire', async (request) => retireExpiredLot(retireExpiredLotSchema.parse(request.body), request))
  app.post('/lots/expired/resolve', async (request) => resolveExpiredLot(resolveExpiredLotSchema.parse(request.body), request))
}
