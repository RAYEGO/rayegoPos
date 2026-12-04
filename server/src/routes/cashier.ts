import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { getCashHistory } from '../modules/cashier/cashHistory.service.js'
import {
  closeCashDrawer,
  createCashCount,
  createCashMovement,
  createCashRegister,
  getActiveCashDrawer,
  getCashierDashboard,
  getCashCounts,
  getCashReconciliationPreview,
  listCashRegisters,
  saveCashReconciliation,
  setCashRegisterStatus,
  openCashDrawer,
  updateCashRegister,
} from '../modules/cashier/cashier.service.js'
import {
  finalizeTurn,
  getActiveTurnForUser,
  getActiveTurnsForSupervision,
  getLastTurnForOpening,
  getPendingTurns,
  getTurnDigitalSummary,
  getTurnStartOptions,
  registerTurnDigitalAdjustment,
  startTurn,
  validateTurn,
} from '../modules/cashier/turnos.service.js'

const cashierDashboardQuerySchema = z.object({
  branchId: z.string().uuid().optional(),
})

const activeCashDrawerQuerySchema = z.object({
  paymentMethodId: z.string().uuid().optional(),
})

const openCashDrawerSchema = z.object({
  branchId: z.string().uuid().optional(),
  // Caja física que se abre. Con varias cajas activas es obligatoria; con una
  // sola se resuelve en el servidor. Nunca se elige silenciosamente una caja.
  cajaId: z.string().uuid().optional(),
  openingAmount: z.number().nonnegative(),
  observations: z.string().max(255).optional(),
})

const cashRegisterWriteSchema = z.object({
  branchId: z.string().uuid().optional(),
  codigo: z.string().max(30).optional(),
  nombre: z.string().min(1).max(120),
  descripcion: z.string().max(255).optional().nullable(),
})

const cashRegisterStatusSchema = z.object({
  branchId: z.string().uuid().optional(),
  estado: z.enum(['ACTIVA', 'INACTIVA']),
})

const cashRegisterIdParamSchema = z.object({
  id: z.string().uuid(),
})

const closeCashDrawerSchema = z.object({
  openingId: z.string().uuid(),
  branchId: z.string().uuid().optional(),
  countedAmount: z.number().nonnegative(),
  observations: z.string().max(255).optional(),
})

const createCashMovementSchema = z.object({
  openingId: z.string().uuid(),
  type: z.enum(['INGRESO', 'EGRESO']),
  amount: z.number().positive(),
  paymentMethodId: z.string().uuid().optional(),
  concept: z.string().max(120),
  reference: z.string().max(120).optional(),
  observations: z.string().max(255).optional(),
})

const cashReconciliationPreviewQuerySchema = z.object({
  openingId: z.string().uuid(),
  branchId: z.string().uuid().optional(),
})

const cashReconciliationSchema = z.object({
  openingId: z.string().uuid(),
  branchId: z.string().uuid().optional(),
  counted: z.record(z.string().uuid(), z.number().nonnegative()),
  observations: z.string().max(255).optional(),
})

const cashCountSchema = z.object({
  openingId: z.string().uuid(),
  branchId: z.string().uuid().optional(),
  countedCashAmount: z.number().nonnegative(),
  observations: z.string().max(255).optional(),
})

const cashCountsQuerySchema = z.object({
  openingId: z.string().uuid(),
  branchId: z.string().uuid().optional(),
})

const startTurnSchema = z.object({
  aperturaCajaId: z.string().uuid().optional(),
  // Regla 5: el cajero entrante declara obligatoriamente el efectivo que recibe.
  montoRecibido: z.number().nonnegative(),
  observaciones: z.string().max(255).optional().nullable(),
})

const turnIdParamSchema = z.object({
  id: z.string().uuid(),
})

const finalizeTurnSchema = z.object({
  sucursalId: z.string().uuid().optional(),
  // Finalización normal: el cajero declara el efectivo que deja en la caja.
  // En la finalización excepcional (ADMIN/SUPERVISOR autorizado) se omite y en
  // su lugar se exige `motivo`; el conteo del responsable es opcional.
  montoEntregado: z.number().nonnegative().optional().nullable(),
  motivo: z.string().max(255).optional().nullable(),
  montoContadoResponsable: z.number().nonnegative().optional().nullable(),
  observaciones: z.string().max(255).optional().nullable(),
})

const digitalAdjustmentSchema = z.object({
  formaPagoId: z.string().uuid(),
  codigoFormaPago: z
    .enum(['EFECTIVO', 'TARJETA', 'YAPE', 'PLIN', 'TRANSFERENCIA', 'OTRO'])
    .optional()
    .nullable(),
  ventaId: z.string().uuid().optional().nullable(),
  tipo: z.enum(['ANULACION', 'EDICION']),
  // Delta con signo: negativo reduce el total digital del resumen.
  monto: z.number(),
  motivo: z.string().max(255).optional().nullable(),
})

const validateTurnSchema = z.object({
  // Regla 6: validar un turno exige que el supervisor registre el efectivo
  // contado. Es obligatorio y no puede ser negativo.
  montoValidado: z.number().nonnegative(),
  observaciones: z.string().max(255).optional().nullable(),
})

const pendingTurnsQuerySchema = z.object({
  sucursalId: z.string().uuid().optional(),
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().optional(),
})

const lastTurnQuerySchema = z.object({
  aperturaCajaId: z.string().uuid(),
})

export async function cashierRoutes(app: FastifyInstance) {
  app.get('/dashboard', async (request) => {
    const query = cashierDashboardQuerySchema.parse(request.query)
    return getCashierDashboard(
      {
        branchId: query.branchId,
      },
      request,
    )
  })

  app.get('/active', async (request) => {
    const query = activeCashDrawerQuerySchema.parse(request.query)
    return getActiveCashDrawer(request, {
      paymentMethodId: query.paymentMethodId,
    })
  })

  app.post('/open', async (request) => {
    const body = openCashDrawerSchema.parse(request.body)
    return openCashDrawer(request, body)
  })

  app.post('/close', async (request) => {
    const body = closeCashDrawerSchema.parse(request.body)
    return closeCashDrawer(request, body)
  })

  app.post('/movement', async (request) => {
    const body = createCashMovementSchema.parse(request.body)
    return createCashMovement(request, body)
  })

  // Cajas físicas de la sucursal (activas e inactivas). La lectura basta con
  // `caja.read`; la administración de la estructura se valida en el servicio.
  app.get('/registers', async (request) => {
    const query = cashierDashboardQuerySchema.parse(request.query)
    return listCashRegisters(request, query.branchId)
  })

  app.get('/history', async (request) => {
    const filters = z.object({
      page: z.coerce.number().int().positive().default(1), search: z.string().max(100).optional(),
      branchId: z.string().uuid().optional(), registerId: z.string().uuid().optional(),
      from: z.iso.date().optional(), to: z.iso.date().optional(),
    }).parse(request.query)
    return getCashHistory(request, filters)
  })

  app.post('/registers', async (request) => {
    const body = cashRegisterWriteSchema.parse(request.body)
    return createCashRegister(request, body)
  })

  app.patch('/registers/:id', async (request) => {
    const { id } = cashRegisterIdParamSchema.parse(request.params)
    const body = cashRegisterWriteSchema.parse(request.body)
    return updateCashRegister(request, id, body)
  })

  app.patch('/registers/:id/status', async (request) => {
    const { id } = cashRegisterIdParamSchema.parse(request.params)
    const body = cashRegisterStatusSchema.parse(request.body)
    return setCashRegisterStatus(request, id, body)
  })

  app.get('/reconciliation/preview', async (request) => {
    const query = cashReconciliationPreviewQuerySchema.parse(request.query)
    return getCashReconciliationPreview(request, query)
  })

  app.post('/reconciliation', async (request) => {
    const body = cashReconciliationSchema.parse(request.body)
    return saveCashReconciliation(request, body)
  })

  app.post('/cash-count', async (request) => {
    const body = cashCountSchema.parse(request.body)
    return createCashCount(request, body)
  })

  app.get('/cash-counts', async (request) => {
    const query = cashCountsQuerySchema.parse(request.query)
    return getCashCounts(request, query)
  })

  app.get('/turn/active', async (request) => {
    return getActiveTurnForUser(request)
  })

  app.get('/turn/pending', async (request) => {
    const query = pendingTurnsQuerySchema.parse(request.query)
    return getPendingTurns(request, query)
  })

  // Turnos ACTIVOS (sin finalizar) para supervisión: permiten detectar turnos
  // abandonados y finalizarlos excepcionalmente.
  app.get('/turn/active-supervision', async (request) => {
    const query = pendingTurnsQuerySchema.parse(request.query)
    return getActiveTurnsForSupervision(request, query)
  })

  app.get('/turn/last', async (request) => {
    const query = lastTurnQuerySchema.parse(request.query)
    return getLastTurnForOpening(request, query)
  })

  // Cajas físicas en las que el cajero puede iniciar turno (apertura abierta y
  // sin otro turno activo). Solo expone el contexto mínimo del turno anterior.
  app.get('/turn/start-options', async (request) => {
    return getTurnStartOptions(request)
  })

  app.post('/turn/start', async (request) => {
    const body = startTurnSchema.parse(request.body)
    return startTurn(request, body)
  })

  app.post('/turn/:id/finalize', async (request) => {
    const { id } = turnIdParamSchema.parse(request.params)
    const body = finalizeTurnSchema.parse(request.body)
    return finalizeTurn(request, { turnoId: id, ...body })
  })

  app.post('/turn/:id/validate', async (request) => {
    const { id } = turnIdParamSchema.parse(request.params)
    const body = validateTurnSchema.parse(request.body)
    return validateTurn(request, { turnoId: id, ...body })
  })

  // Resumen digital del turno (solo lectura, informativo). El cajero puede
  // consultarlo; no lo modifica ni lo concilia.
  app.get('/turn/:id/digital-summary', async (request) => {
    const { id } = turnIdParamSchema.parse(request.params)
    return getTurnDigitalSummary(request, { turnoId: id })
  })

  // Ajuste posterior al cierre del resumen digital. Reservado a
  // ADMIN/SUPERVISOR autorizado; no sobrescribe el snapshot original.
  app.post('/turn/:id/digital-adjustment', async (request) => {
    const { id } = turnIdParamSchema.parse(request.params)
    const body = digitalAdjustmentSchema.parse(request.body)
    return registerTurnDigitalAdjustment(request, { turnoId: id, ...body })
  })
}
