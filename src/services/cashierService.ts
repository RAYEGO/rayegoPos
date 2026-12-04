import { apiRequest } from '@/services/apiClient'
import type {
  ActiveCashDrawerResponse,
  CashierDashboardResponse,
  CashTurnRecord,
  CloseCashDrawerPayload,
  CreateCashMovementPayload,
  FinalizeCashTurnPayload,
  LastCashTurnResponse,
  OpenCashDrawerPayload,
  PendingCashTurnsFilters,
  PendingCashTurnsResponse,
  StartCashTurnPayload,
  ValidateCashTurnPayload,
  CashReconciliationPreviewResponse,
  CashCountsResponse,
  CreateCashCountPayload,
  CreateCashCountResponse,
  SaveCashReconciliationPayload,
  SaveCashReconciliationResponse,
  CashTurnDigitalSummaryResponse,
  CashTurnStartOptionsResponse,
  FinalizeCashTurnResponse,
  RegisterCashTurnDigitalAdjustmentPayload,
  RegisterCashTurnDigitalAdjustmentResponse,
  CashRegisterListResponse,
  CashRegisterStatusPayload,
  CashRegisterStatusResponse,
  CashHistoryResponse,
  CashRegisterWritePayload,
  CashRegisterWriteResponse,
} from '@/types/cashier'

type CashierDashboardFilters = {
  branchId?: string
}

function buildQuery(filters: CashierDashboardFilters) {
  const searchParams = new URLSearchParams()

  if (filters.branchId) {
    searchParams.set('branchId', filters.branchId)
  }

  const query = searchParams.toString()
  return query ? `?${query}` : ''
}

export const cashierService = {
  getHistory(accessToken: string, filters: { page: number; search?: string; branchId?: string; registerId?: string; from?: string; to?: string }) {
    const query = new URLSearchParams()
    for (const [key, value] of Object.entries(filters)) if (value) query.set(key, String(value))
    return apiRequest<CashHistoryResponse>(`/api/cashier/history?${query}`, { accessToken })
  },
  getDashboard(accessToken: string, filters: CashierDashboardFilters = {}) {
    return apiRequest<CashierDashboardResponse>(
      `/api/cashier/dashboard${buildQuery(filters)}`,
      {
        accessToken,
      }
    )
  },

  getActiveDrawer(accessToken: string, paymentMethodId?: string) {
    const searchParams = new URLSearchParams()
    if (paymentMethodId) {
      searchParams.set('paymentMethodId', paymentMethodId)
    }
    const query = searchParams.toString()
    return apiRequest<ActiveCashDrawerResponse>(`/api/cashier/active${query ? `?${query}` : ''}`, {
      accessToken,
    })
  },

  openDrawer(accessToken: string, payload: OpenCashDrawerPayload) {
    return apiRequest<{ success: boolean; openingId: string; turnoId?: string }>('/api/cashier/open', {
      method: 'POST',
      accessToken,
      body: payload,
    })
  },

  closeDrawer(accessToken: string, payload: CloseCashDrawerPayload) {
    return apiRequest<{ success: boolean; closingId: string }>('/api/cashier/close', {
      method: 'POST',
      accessToken,
      body: payload,
    })
  },

  createMovement(accessToken: string, payload: CreateCashMovementPayload) {
    return apiRequest<{ success: boolean; movementId: string }>('/api/cashier/movement', {
      method: 'POST',
      accessToken,
      body: payload,
    })
  },

  /** Cajas físicas de la sucursal (activas e inactivas). */
  listRegisters(accessToken: string, branchId?: string) {
    return apiRequest<CashRegisterListResponse>(`/api/cashier/registers${branchId ? `?branchId=${encodeURIComponent(branchId)}` : ''}`, {
      accessToken,
    })
  },

  /** Crea una caja física (solo ADMIN autorizado; se valida en backend). */
  createRegister(accessToken: string, payload: CashRegisterWritePayload) {
    return apiRequest<CashRegisterWriteResponse>('/api/cashier/registers', {
      method: 'POST',
      accessToken,
      body: payload,
    })
  },

  /** Edita código, nombre y descripción; conserva las aperturas históricas. */
  updateRegister(accessToken: string, registerId: string, payload: CashRegisterWritePayload) {
    return apiRequest<CashRegisterWriteResponse>(
      `/api/cashier/registers/${registerId}`,
      {
        method: 'PATCH',
        accessToken,
        body: payload,
      },
    )
  },

  /** Activa o desactiva una caja. No borra cajas con historial. */
  setRegisterStatus(
    accessToken: string,
    registerId: string,
    payload: CashRegisterStatusPayload,
  ) {
    return apiRequest<CashRegisterStatusResponse>(
      `/api/cashier/registers/${registerId}/status`,
      {
        method: 'PATCH',
        accessToken,
        body: payload,
      },
    )
  },

  getReconciliationPreview(accessToken: string, openingId: string, branchId?: string) {
    const searchParams = new URLSearchParams()
    searchParams.set('openingId', openingId)
    if (branchId) searchParams.set('branchId', branchId)
    return apiRequest<CashReconciliationPreviewResponse>(
      `/api/cashier/reconciliation/preview?${searchParams.toString()}`,
      {
        accessToken,
      },
    )
  },

  saveReconciliation(accessToken: string, payload: SaveCashReconciliationPayload) {
    return apiRequest<SaveCashReconciliationResponse>('/api/cashier/reconciliation', {
      method: 'POST',
      accessToken,
      body: payload,
    })
  },

  createCashCount(accessToken: string, payload: CreateCashCountPayload) {
    return apiRequest<CreateCashCountResponse>('/api/cashier/cash-count', {
      method: 'POST',
      accessToken,
      body: payload,
    })
  },

  getCashCounts(accessToken: string, openingId: string, branchId?: string) {
    const searchParams = new URLSearchParams()
    searchParams.set('openingId', openingId)
    if (branchId) searchParams.set('branchId', branchId)
    return apiRequest<CashCountsResponse>(`/api/cashier/cash-counts?${searchParams.toString()}`, {
      accessToken,
    })
  },

  getActiveTurn(accessToken: string) {
    return apiRequest<CashTurnRecord | null>('/api/cashier/turn/active', {
      accessToken,
    })
  },

  getPendingTurns(accessToken: string, filters: PendingCashTurnsFilters = {}) {
    const searchParams = new URLSearchParams()
    if (filters.sucursalId) searchParams.set('sucursalId', filters.sucursalId)
    if (filters.page) searchParams.set('page', String(filters.page))
    if (filters.pageSize) searchParams.set('pageSize', String(filters.pageSize))
    const query = searchParams.toString()
    return apiRequest<PendingCashTurnsResponse>(
      `/api/cashier/turn/pending${query ? `?${query}` : ''}`,
      {
        accessToken,
      },
    )
  },

  /** Turnos ACTIVOS (sin finalizar) de las sucursales autorizadas (supervisión). */
  getActiveTurnsForSupervision(accessToken: string, filters: PendingCashTurnsFilters = {}) {
    const searchParams = new URLSearchParams()
    if (filters.sucursalId) searchParams.set('sucursalId', filters.sucursalId)
    if (filters.page) searchParams.set('page', String(filters.page))
    if (filters.pageSize) searchParams.set('pageSize', String(filters.pageSize))
    const query = searchParams.toString()
    return apiRequest<PendingCashTurnsResponse>(
      `/api/cashier/turn/active-supervision${query ? `?${query}` : ''}`,
      {
        accessToken,
      },
    )
  },

  getLastTurn(accessToken: string, aperturaCajaId: string) {
    return apiRequest<LastCashTurnResponse>(
      `/api/cashier/turn/last?aperturaCajaId=${encodeURIComponent(aperturaCajaId)}`,
      {
        accessToken,
      },
    )
  },

  /**
   * Cajas físicas en las que el cajero puede iniciar turno: apertura abierta y
   * sin otro turno activo. Incluye solo el contexto mínimo del turno anterior.
   */
  getTurnStartOptions(accessToken: string) {
    return apiRequest<CashTurnStartOptionsResponse>('/api/cashier/turn/start-options', {
      accessToken,
    })
  },

  startTurn(accessToken: string, payload: StartCashTurnPayload) {
    return apiRequest<CashTurnRecord>('/api/cashier/turn/start', {
      method: 'POST',
      accessToken,
      body: payload,
    })
  },

  finalizeTurn(accessToken: string, turnoId: string, payload: FinalizeCashTurnPayload) {
    return apiRequest<FinalizeCashTurnResponse>(`/api/cashier/turn/${turnoId}/finalize`, {
      method: 'POST',
      accessToken,
      body: payload,
    })
  },

  validateTurn(accessToken: string, turnoId: string, payload: ValidateCashTurnPayload) {
    return apiRequest<CashTurnRecord>(`/api/cashier/turn/${turnoId}/validate`, {
      method: 'POST',
      accessToken,
      body: payload,
    })
  },

  /** Resumen digital (solo lectura) del turno: valor al cierre y ajustes posteriores. */
  getTurnDigitalSummary(accessToken: string, turnoId: string) {
    return apiRequest<CashTurnDigitalSummaryResponse>(
      `/api/cashier/turn/${turnoId}/digital-summary`,
      { accessToken },
    )
  },

  /** Ajuste manual del resumen digital (ADMIN/SUPERVISOR autorizado). */
  registerTurnDigitalAdjustment(
    accessToken: string,
    turnoId: string,
    payload: RegisterCashTurnDigitalAdjustmentPayload,
  ) {
    return apiRequest<RegisterCashTurnDigitalAdjustmentResponse>(
      `/api/cashier/turn/${turnoId}/digital-adjustment`,
      {
        method: 'POST',
        accessToken,
        body: payload,
      },
    )
  },
}
