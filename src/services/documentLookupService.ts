import { apiRequest } from '@/services/apiClient'
import type { CustomerLookupApiPeruPayload } from '@/types/customers'

export type DocumentLookupResponse =
  | { source: 'api_peru'; found: true; cliente: CustomerLookupApiPeruPayload }
  | { source: 'api_peru'; found: false; reason?: 'NOT_FOUND' | 'EXTERNAL_ERROR' | 'UNSUPPORTED_DOCUMENT_TYPE' }

export const documentLookupService = {
  lookup(accessToken: string, documento: string) {
    const params = new URLSearchParams({ documento })
    return apiRequest<DocumentLookupResponse>(`/api/documents/lookup?${params.toString()}`, { accessToken })
  },
}
