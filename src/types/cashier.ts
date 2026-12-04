import type {
  PaymentCategory as SharedPaymentCategory,
  DigitalSubmethod as SharedDigitalSubmethod,
} from '@/lib/payment-methods'

export type CashDrawerStatus = 'ABIERTA' | 'EN_CIERRE' | 'CERRADA'

export type CashHistoryResponse = {
  total: number; totalPages: number
  registers: Array<{ id: string; nombre: string; codigo: string }>
  items: Array<{
    id: string; name: string; code: string; branchId: string; branchName: string
    openedAt: string; closedAt: string; openedBy: string; closedBy: string
    expected: number; counted: number; difference: number; observations: string | null
  }>
}

export type CashMovementType =
  | 'VENTA'
  | 'INGRESO_MANUAL'
  | 'EGRESO'
  | 'RETIRO'
  | 'CUADRE'

export type PaymentMethodCode =
  | 'EFECTIVO'
  | 'TARJETA'
  | 'YAPE'
  | 'PLIN'
  | 'TRANSFERENCIA'
  | 'OTRO'
  | 'SALDO_CLIENTE'

export type PaymentCategory = SharedPaymentCategory
export type DigitalSubmethod = SharedDigitalSubmethod

export type CashDrawerBalanceByMethod = {
  paymentMethodId: string
  code: PaymentMethodCode
  name: string
  expectedAmount: number
  openingBase: number
  income: number
  expense: number
}

export type CashDrawerRecord = {
  id: string
  cashRegisterId?: string
  name: string
  code: string
  branchName: string
  branchId?: string
  cashierName: string
  activeCashierName?: string | null
  openedAt: string | null
  openingAmount: number
  expectedAmount: number
  countedAmount: number
  differenceAmount: number
  status: CashDrawerStatus
  /**
   * `true` cuando la apertura física la abrió el usuario autenticado. Permite
   * seleccionar por defecto la apertura propia y no la de otro cajero de la
   * misma sucursal.
   */
  isOwnedByCurrentUser?: boolean
  balances: CashDrawerBalanceByMethod[]
}

export type CashMovementRecord = {
  id: string
  openingId: string
  createdAt: string | null
  type: CashMovementType
  description: string
  reference: string
  paymentMethod: PaymentMethodCode | 'INTERNO'
  amount: number
  actorName: string
}

export type CashPaymentSummaryRecord = {
  method: PaymentMethodCode
  salesAmount: number
  collectedAmount: number
  operations: number
}

export type CashReconciliationRow = {
  paymentMethodId: string
  code: PaymentMethodCode
  name: string
  expectedAmount: number
  countedAmount: number
  differenceAmount: number
}

export type CashReconciliationPreviewResponse = {
  opening: {
    id: string
    branchName: string
    cashDrawerCode: string
    openedAt: string | null
  }
  rows: CashReconciliationRow[]
  totals: {
    expectedAmount: number
    countedAmount: number
    differenceAmount: number
  }
  lastSaved: {
    id: string
    createdAt: string | null
    observations: string | null
  } | null
  history: Array<{
    id: string
    createdAt: string | null
    expectedAmount: number
    countedAmount: number
    differenceAmount: number
    observations: string | null
    actorName: string
  }>
}

export type SaveCashReconciliationPayload = {
  openingId: string
  branchId?: string
  counted: Record<string, number>
  observations?: string
}

export type SaveCashReconciliationResponse = {
  success: boolean
  reconciliationId: string
  totals: {
    expectedAmount: number
    countedAmount: number
    differenceAmount: number
  }
}

export type CreateCashCountPayload = {
  openingId: string
  branchId?: string
  countedCashAmount: number
  observations?: string
}

export type CreateCashCountResponse = {
  success: boolean
  cashCountId: string
  createdAt: string | null
  expectedCashAmount: number
  countedCashAmount: number
  differenceCashAmount: number
}

export type CashCountRecord = {
  id: string
  createdAt: string | null
  expectedCashAmount: number
  countedCashAmount: number
  differenceCashAmount: number
  observations: string | null
  actorName: string
}

export type CashCountsResponse = {
  openingId: string
  rows: CashCountRecord[]
}

export type ActiveCashDrawerResponse = {
  openingId: string
  openedAt: string | null
  openingAmount: number
  expectedAmount: number
}

export interface BranchOption {
  id: string
  nombre: string
  codigo: string
}

export interface CashierDashboardOptions {
  branches: BranchOption[]
  paymentMethods: Array<{
    id: string
    code: PaymentMethodCode
    name: string
    category: PaymentCategory
    digitalSubmethod: DigitalSubmethod | null
  }>
  /** Cajas físicas de la sucursal (activas e inactivas) para el selector de apertura. */
  cashRegisters: CashRegisterRecord[]
}

export type CashRegisterEstado = 'ACTIVA' | 'INACTIVA'

/**
 * Caja física de la sucursal. Es distinta de una apertura histórica: una misma
 * caja puede tener muchas aperturas (ABIERTA el 02/11, CERRADA el 20/10, etc.).
 */
export type CashRegisterRecord = {
  id: string
  codigo: string
  nombre: string
  descripcion: string | null
  estado: CashRegisterEstado
  /** Aperturas actualmente ABIERTAS de esta caja; > 0 impide desactivarla. */
  aperturasActivas: number
  /**
   * Disponibilidad por caja física: `true` si está ACTIVA y no tiene ninguna
   * apertura abierta. Varias cajas de la misma sucursal pueden estar
   * disponibles a la vez.
   */
  disponibleParaApertura?: boolean
  createdAt?: string | null
  updatedAt?: string | null
}

export type CashRegisterListResponse = {
  registers: CashRegisterRecord[]
}

export type CashRegisterWritePayload = {
  branchId?: string
  codigo?: string
  nombre: string
  descripcion?: string | null
}

export type CashRegisterWriteResponse = {
  register: CashRegisterRecord
}

export type CashRegisterStatusPayload = {
  branchId?: string
  estado: CashRegisterEstado
}

export type CashRegisterStatusResponse = {
  register: CashRegisterRecord
  /** `false` cuando el estado solicitado ya era el actual (no-op). */
  changed: boolean
}

export type CashierDashboardResponse = {
  cashDrawers: CashDrawerRecord[]
  cashMovements: CashMovementRecord[]
  cashPaymentSummary: CashPaymentSummaryRecord[]
  dashboardTotals: {
    totalSales: number
    totalInternalMovements: number
    pendingCollections: number
  }
  options: CashierDashboardOptions
}

export type OpenCashDrawerPayload = {
  branchId?: string
  /** Caja física que se abre. Obligatoria cuando la sucursal tiene varias activas. */
  cajaId?: string
  openingAmount: number
  observations?: string
}

export type CloseCashDrawerPayload = {
  openingId: string
  branchId?: string
  countedAmount: number
  observations?: string
}

export type CreateCashMovementPayload = {
  openingId: string
  type: 'INGRESO' | 'EGRESO'
  paymentMethodId?: string
  amount: number
  concept: string
  reference?: string
  observations?: string
}

export type CashTurnStatus =
  | 'ACTIVO'
  | 'FINALIZADO'
  | 'PENDIENTE_VALIDACION'
  | 'ANULADO'

export type CashTurnUserRef = {
  id: string
  nombres: string
  apellidos: string
}

export type CashTurnRecord = {
  id: string
  aperturaCajaId: string
  usuarioId: string
  turnoAnteriorId: string | null
  fechaInicio: string
  fechaFin: string | null
  estado: CashTurnStatus
  montoRecibido: number | null
  montoEntregado: number | null
  diferenciaRelevo: number | null
  /**
   * Regla 7 (Etapa 3C.7.3): efectivo esperado de ESTE turno, calculado a partir
   * del monto inicial declarado y solo los movimientos de este turno. Es `null`
   * cuando el turno no tiene declaración inicial registrada.
   */
  expectedCash: number | null
  /**
   * Regla 6 (Etapa 3C.7.3): importe contado/validado por ADMIN/SUPERVISOR,
   * conservado aparte de las declaraciones del saliente y del entrante.
   */
  montoValidado: number | null
  /** `montoValidado - expectedCash`; `null` si falta alguno de los dos. */
  diferenciaValidacion: number | null
  observaciones: string | null
  validadoPorId: string | null
  fechaValidacion: string | null
  /**
   * Etapa 3C.7.3: auditoría de la finalización. `finalizacionExcepcional` es
   * `true` cuando un ADMIN/SUPERVISOR autorizado finalizó el turno de un cajero
   * que se retiró sin finalizar. En ese caso `montoContadoFinalizacion` conserva
   * el conteo del responsable y `montoEntregado` permanece `null`.
   */
  finalizadoPorId: string | null
  finalizacionExcepcional: boolean
  motivoFinalizacionExcepcional: string | null
  montoContadoFinalizacion: number | null
  apertura: {
    id: string
    estado: CashDrawerStatus
    fechaApertura: string
    caja: {
      id: string
      codigo: string
      nombre: string
      sucursalId: string
      sucursal: { id: string; nombre: string; empresaId: string }
    }
  } | null
  usuario: CashTurnUserRef | null
  validadoPor: CashTurnUserRef | null
  finalizadoPor: CashTurnUserRef | null
  turnoAnterior: {
    id: string
    fechaInicio: string
    fechaFin: string | null
    estado: CashTurnStatus
    usuario: CashTurnUserRef | null
  } | null
}

export type StartCashTurnPayload = {
  aperturaCajaId?: string
  /** El cajero entrante declara obligatoriamente el efectivo que encuentra al iniciar. */
  montoRecibido: number
  /** Obligatorias cuando el monto difiere de lo declarado por el turno anterior. */
  observaciones?: string | null
}

export type FinalizeCashTurnPayload = {
  /** Sucursal del turno, únicamente para cierre excepcional supervisado. */
  sucursalId?: string
  /**
   * Efectivo que el cajero declara que deja en la caja al finalizar el turno.
   * Obligatorio en la finalización normal; se omite en la finalización
   * excepcional por ADMIN/SUPERVISOR (el cajero no declaró nada).
   */
  montoEntregado?: number | null
  /** Motivo obligatorio en la finalización excepcional. */
  motivo?: string | null
  /** Conteo del responsable en la finalización excepcional (opcional). */
  montoContadoResponsable?: number | null
  observaciones?: string | null
}

export type ValidateCashTurnPayload = {
  /** Regla 6: importe contado/validado por el supervisor (obligatorio). */
  montoValidado: number
  observaciones?: string | null
}

export type PendingCashTurnsFilters = {
  sucursalId?: string
  page?: number
  pageSize?: number
}

export type PendingCashTurnsResponse = {
  items: CashTurnRecord[]
  pagination: {
    page: number
    pageSize: number
    totalItems: number
    totalPages: number
  }
}

/**
 * Etapa 3C.7.3: último turno (no anulado) de una apertura física. Permite al
 * cajero entrante ver cuánto declaró el saliente antes de iniciar su turno.
 * Es solo lectura: no valida, no libera ni modifica el turno previo.
 */
export type LastCashTurnResponse = {
  turno: CashTurnRecord | null
}

/**
 * Caja física en la que el cajero puede iniciar un turno: tiene una apertura
 * ABIERTA y no tiene otro turno activo. Solo expone el contexto mínimo del
 * turno anterior (su estado y el efectivo que declaró al finalizar) para
 * continuar una caja compartida; no es el historial de aperturas.
 */
export type CashTurnStartOption = {
  aperturaCajaId: string
  caja: { id: string; codigo: string; nombre: string }
  sucursal: { id: string; nombre: string }
  fechaApertura: string
  turnoAnterior: {
    id: string
    estado: CashTurnStatus
    montoEntregado: number | null
    fechaFin: string | null
  } | null
}

export type CashTurnStartOptionsResponse = {
  options: CashTurnStartOption[]
}

/**
 * Etapa 3C.7.3: fila del resumen digital desglosada por método de pago. Todos
 * los medios listados son digitales (nunca EFECTIVO).
 */
export type CashTurnDigitalSummaryRow = {
  formaPagoId: string
  codigoFormaPago: PaymentMethodCode
  nombreFormaPago: string
  monto: number
  operaciones: number
}

/** Ajuste posterior al cierre del resumen digital (trazabilidad). */
export type CashTurnDigitalAdjustment = {
  id: string
  formaPagoId: string | null
  codigoFormaPago: PaymentMethodCode | null
  ventaId: string | null
  tipo: 'ANULACION' | 'EDICION'
  /** Delta con signo: negativo reduce el total digital. */
  monto: number
  motivo: string | null
  usuarioId: string
  fechaAjuste: string
}

/**
 * Etapa 3C.7.3: resumen digital informativo del turno. `alCierre` es el valor
 * congelado al finalizar el turno (inmutable) y `rowsActuales`/`totalActual` el
 * valor vigente tras los ajustes posteriores. Nunca incluye efectivo ni forma
 * parte del efectivo esperado o del conteo físico.
 */
export type CashTurnDigitalSummaryResponse = {
  turnoId: string
  alCierre: CashTurnDigitalSummaryRow[]
  totalAlCierre: number
  rowsActuales: CashTurnDigitalSummaryRow[]
  totalActual: number
  ajustes: CashTurnDigitalAdjustment[]
  totalAjustes: number
  fechaCierre: string | null
}

/** Etapa 3C.7.3: resultado de finalizar un turno (turno + resumen digital). */
export type FinalizeCashTurnResponse = {
  turno: CashTurnRecord
  digitalSummary: CashTurnDigitalSummaryResponse
}

/** Payload de un ajuste manual del resumen digital (ADMIN/SUPERVISOR). */
export type RegisterCashTurnDigitalAdjustmentPayload = {
  formaPagoId: string
  codigoFormaPago?: PaymentMethodCode | null
  ventaId?: string | null
  tipo: 'ANULACION' | 'EDICION'
  /** Delta con signo: negativo reduce el total digital. */
  monto: number
  motivo?: string | null
}

export type RegisterCashTurnDigitalAdjustmentResponse = {
  id: string
  turnoId: string
  formaPagoId: string | null
  tipo: 'ANULACION' | 'EDICION'
  monto: number
  fechaAjuste: string
}
