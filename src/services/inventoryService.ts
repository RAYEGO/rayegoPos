import { apiRequest } from '@/services/apiClient'
import type {
  AdjustInventoryLotPayload,
  CreateInventoryLotPayload,
  InventoryDashboardResponse,
  InventoryLotStatus,
  InventoryMovementsFilters,
  InventoryMovementsResponse,
  TransferInventoryLotPayload,
  RetireExpiredLotPayload,
  ResolveExpiredLotPayload,
} from '@/types/inventory'

type InventoryDashboardFilters = {
  branchId?: string
  search?: string
  status?: InventoryLotStatus
  productId?: string
}

function buildQuery(filters: InventoryDashboardFilters) {
  const searchParams = new URLSearchParams()

  if (filters.search?.trim()) {
    searchParams.set('search', filters.search.trim())
  }

  if (filters.status) {
    searchParams.set('status', filters.status)
  }

  if (filters.productId) {
    searchParams.set('productId', filters.productId)
  }
  if (filters.branchId) searchParams.set('branchId', filters.branchId)

  const query = searchParams.toString()
  return query ? `?${query}` : ''
}

export const inventoryService = {
  getMovements(accessToken: string, filters: InventoryMovementsFilters) {
    const query = new URLSearchParams()
    for (const [key, value] of Object.entries(filters)) if (value !== undefined && value !== '') query.set(key, String(value))
    return apiRequest<InventoryMovementsResponse>(`/api/inventory/movements?${query}`, { accessToken })
  },
  getDashboard(accessToken: string, filters: InventoryDashboardFilters = {}) {
    return apiRequest<InventoryDashboardResponse>(
      `/api/inventory/dashboard${buildQuery(filters)}`,
      {
        accessToken,
      },
    )
  },

  createLot(accessToken: string, payload: CreateInventoryLotPayload) {
    return apiRequest<{ item: InventoryDashboardResponse['lots'][number] }>(
      '/api/inventory/lots',
      {
        method: 'POST',
        accessToken,
        body: payload,
      },
    )
  },

  adjustLot(accessToken: string, payload: AdjustInventoryLotPayload) {
    return apiRequest<{ item: InventoryDashboardResponse['lots'][number] }>(
      '/api/inventory/lots/adjust',
      {
        method: 'POST',
        accessToken,
        body: payload,
      },
    )
  },

  transferLot(accessToken: string, payload: TransferInventoryLotPayload) {
    return apiRequest<{ item: InventoryDashboardResponse['lots'][number] }>(
      '/api/inventory/lots/transfer',
      {
        method: 'POST',
        accessToken,
        body: payload,
      },
    )
  },

  retireExpiredLot(accessToken: string, payload: RetireExpiredLotPayload) {
    return apiRequest<{ item: { id: string; status: 'RETIRADO'; quantity: number } }>('/api/inventory/lots/expired/retire', { method: 'POST', accessToken, body: payload })
  },

  resolveExpiredLot(accessToken: string, payload: ResolveExpiredLotPayload) {
    return apiRequest<{ item: { id: string; status: 'DEVUELTO' | 'DESTRUIDO'; quantity: number; proof: string | null } }>('/api/inventory/lots/expired/resolve', { method: 'POST', accessToken, body: payload })
  },
}
