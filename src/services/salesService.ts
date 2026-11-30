import { apiRequest } from '@/services/apiClient'
import { API_BASE_URL } from '@/config/auth'
import type { CreateSalePayload, SaleReceiptResponse, SalesDashboardResponse } from '@/types/sales'
import type {
  CreateSaleExchangePayload,
  LiquidateSaleExchangePayload,
  SaleExchangeItem,
  SaleExchangeableResponse,
} from '@/types/saleExchange'

type SalesDashboardFilters = {
  search?: string
  branchId?: string
  commercialTypeId?: string
  activePrincipleId?: string
  medicationTypeId?: string
  categoryId?: string
  availability?: 'TODOS' | 'CON_STOCK' | 'SIN_STOCK'
}

function buildQuery(filters: SalesDashboardFilters) {
  const searchParams = new URLSearchParams()

  if (filters.search?.trim()) {
    searchParams.set('search', filters.search.trim())
  }

  if (filters.branchId) {
    searchParams.set('branchId', filters.branchId)
  }

  if (filters.commercialTypeId) {
    searchParams.set('commercialTypeId', filters.commercialTypeId)
  } else if (filters.medicationTypeId) {
    searchParams.set('commercialTypeId', filters.medicationTypeId)
  }

  if (filters.activePrincipleId) {
    searchParams.set('activePrincipleId', filters.activePrincipleId)
  }

  if (filters.categoryId) {
    searchParams.set('categoryId', filters.categoryId)
  }

  if (filters.availability) {
    searchParams.set('availability', filters.availability)
  }

  const query = searchParams.toString()
  return query ? `?${query}` : ''
}

export const salesService = {
  getDashboard(accessToken: string, filters: SalesDashboardFilters = {}) {
    return apiRequest<SalesDashboardResponse>(`/api/sales/dashboard${buildQuery(filters)}`, {
      accessToken,
    })
  },

  create(accessToken: string, payload: CreateSalePayload) {
    return apiRequest<{
      item: {
        id: string
        code: string
        customerName: string
        cashierName: string
        totalAmount: number
        paidAmount: number
        changeAmount: number
        outstandingAmount: number
        status: 'EMITIDA' | 'COBRADA'
      }
    }>('/api/sales', {
      method: 'POST',
      accessToken,
      body: payload,
    })
  },

  cancel(accessToken: string, saleId: string, motivo: string, observaciones?: string) {
    return apiRequest<{
      item: SalesDashboardResponse['recentSales'][0]
    }>(`/api/sales/${saleId}/cancel`, {
      method: 'PATCH',
      accessToken,
      body: { motivo, observaciones },
    })
  },

  getReceipt(accessToken: string, saleId: string) {
    return apiRequest<SaleReceiptResponse>(`/api/sales/${saleId}/receipt`, {
      accessToken,
    })
  },

  retryElectronicEmission(accessToken: string, saleId: string) {
    return apiRequest<{ ventaId: string; estado: string }>(`/api/sales/${saleId}/electronic/retry`, {
      method: 'POST', accessToken,
    })
  },

  refreshElectronicStatus(accessToken: string, saleId: string) {
    return apiRequest<{ estado: string | null; resuelto?: boolean; actualizado: boolean }>(`/api/sales/${saleId}/electronic/refresh`, {
      method: 'POST', accessToken,
    })
  },

  sendElectronicDocument(accessToken: string, saleId: string) {
    return apiRequest<{ ventaId: string; estado: string }>(`/api/sales/${saleId}/electronic/send`, {
      method: 'POST', accessToken,
    })
  },

  issueCreditNote(accessToken: string, saleId: string, payload: { codigoMotivo: '01' | '06'; descripcion?: string }) {
    return apiRequest<{ id: string; serie: string; numero: string; estado: string; externalId: string | null; mensaje: string | null }>(`/api/sales/${saleId}/electronic/credit-note`, {
      method: 'POST', accessToken, body: payload,
    })
  },

  refreshCreditNote(accessToken: string, noteId: string) {
    return apiRequest<{ estado: string; resuelto?: boolean; actualizado: boolean }>(`/api/sales/electronic/credit-notes/${noteId}/refresh`, { method: 'POST', accessToken })
  },

  getSignedXmlUrl(saleId: string) {
    const apiBase = String(API_BASE_URL ?? '').replace(/\/+$/, '')
    return `${apiBase}/api/sales/${saleId}/electronic/xml`
  },

  /** Líneas cambiables de una venta (vendido − ya devuelto en cambios previos). */
  getExchangeable(accessToken: string, saleId: string) {
    return apiRequest<SaleExchangeableResponse>(`/api/sales/${saleId}/exchangeable`, {
      accessToken,
    })
  },

  /** Registra un cambio de productos vinculado a una venta emitida. */
  createExchange(accessToken: string, payload: CreateSaleExchangePayload) {
    return apiRequest<{ item: SaleExchangeItem }>('/api/sales/exchanges', {
      method: 'POST',
      accessToken,
      body: payload,
    })
  },

  /** Devoluciones ya reembolsadas pendientes de aprobación por ADMIN/SUPERVISOR. */
  listPendingExchanges(accessToken: string) {
    return apiRequest<{ items: SaleExchangeItem[] }>('/api/sales/exchanges/pending', {
      accessToken,
    })
  },

  /** Aprueba una devolución ya reembolsada por caja; no genera otro egreso. */
  liquidateExchange(accessToken: string, exchangeId: string, payload: LiquidateSaleExchangePayload) {
    return apiRequest<{ item: SaleExchangeItem }>(`/api/sales/exchanges/${exchangeId}/liquidate`, {
      method: 'PATCH',
      accessToken,
      body: payload,
    })
  },
}
