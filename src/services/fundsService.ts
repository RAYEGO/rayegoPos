import { apiRequest } from './apiClient'
import type { FundMovementPage, FundOperationInput, FundsResponse } from '@/types/funds'

export const fundsService = {
  getFunds(accessToken: string) {
    return apiRequest<FundsResponse>('/api/funds/', { accessToken })
  },
  getMovements(accessToken: string, id: string, page = 1) {
    return apiRequest<FundMovementPage>(`/api/funds/${id}/movements?page=${page}`, { accessToken })
  },
  createOperation(accessToken: string, body: FundOperationInput) {
    return apiRequest<{ id: string }>('/api/funds/operations', { accessToken, method: 'POST', body })
  },
}
