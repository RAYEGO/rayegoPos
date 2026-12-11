import { apiRequest } from '@/services/apiClient'
import type {
  CreateCustomerPayload,
  CustomerLookupResponse,
  CustomerStatusFilter,
  CustomerAccountStatementResponse,
  CustomerSalesResponse,
  CustomersDashboardResponse,
  RegisterCustomerPaymentPayload,
  RegisterCustomerPaymentResponse,
  RechargeCustomerWalletPayload,
  RechargeCustomerWalletResponse,
  RedeemCustomerLoyaltyPointsResponse,
  UpdateCustomerPayload,
} from '@/types/customers'

type CustomersDashboardFilters = {
  search?: string
  status?: CustomerStatusFilter
}

function buildQuery(filters: CustomersDashboardFilters) {
  const searchParams = new URLSearchParams()

  if (filters.search?.trim()) {
    searchParams.set('search', filters.search.trim())
  }

  if (filters.status) {
    searchParams.set('status', filters.status)
  }

  const query = searchParams.toString()
  return query ? `?${query}` : ''
}

export const customersService = {
  getDashboard(accessToken: string, filters: CustomersDashboardFilters = {}) {
    return apiRequest<CustomersDashboardResponse>(
      `/api/customers${buildQuery(filters)}`,
      {
        accessToken,
      },
    )
  },

  create(accessToken: string, payload: CreateCustomerPayload) {
    return apiRequest<{ item: CustomersDashboardResponse['customers'][number] }>(
      '/api/customers',
      {
        method: 'POST',
        accessToken,
        body: payload,
      },
    )
  },

  update(accessToken: string, customerId: string, payload: UpdateCustomerPayload) {
    return apiRequest<{ item: CustomersDashboardResponse['customers'][number] }>(
      `/api/customers/${customerId}`,
      {
        method: 'PUT',
        accessToken,
        body: payload,
      },
    )
  },

  remove(accessToken: string, customerId: string) {
    return apiRequest<{ success: boolean }>(`/api/customers/${customerId}`, {
      method: 'DELETE',
      accessToken,
    })
  },

  getSales(accessToken: string, customerId: string) {
    return apiRequest<CustomerSalesResponse>(`/api/customers/${customerId}/sales`, {
      accessToken,
    })
  },

  getAccountStatement(accessToken: string, customerId: string) {
    return apiRequest<CustomerAccountStatementResponse>(
      `/api/customers/${customerId}/account-statement`,
      { accessToken },
    )
  },

  lookupDocument(accessToken: string, documento: string) {
    const params = new URLSearchParams({ documento })
    return apiRequest<CustomerLookupResponse>(
      `/api/customers/lookup-document?${params.toString()}`,
      { accessToken },
    )
  },

  registerPayment(
    accessToken: string,
    customerId: string,
    payload: RegisterCustomerPaymentPayload,
  ) {
    return apiRequest<RegisterCustomerPaymentResponse>(
      `/api/customers/${customerId}/payments`,
      {
        method: 'POST',
        accessToken,
        body: payload,
      },
    )
  },

  rechargeWallet(accessToken: string, customerId: string, payload: RechargeCustomerWalletPayload) {
    return apiRequest<RechargeCustomerWalletResponse>(
      `/api/customers/${customerId}/wallet/topups`,
      { method: 'POST', accessToken, body: payload },
    )
  },

  redeemLoyaltyPoints(accessToken: string, customerId: string, points: number) {
    return apiRequest<RedeemCustomerLoyaltyPointsResponse>(
      `/api/customers/${customerId}/loyalty/redemptions`,
      { method: 'POST', accessToken, body: { points } },
    )
  },
}
