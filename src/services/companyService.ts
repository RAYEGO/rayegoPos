import { apiRequest } from '@/services/apiClient'
import type {
  CompanyProfile,
  CompanyLoyaltySettings,
  CompanyPlanUsage,
  DeleteCompanyLogoResponse,
  UpdateCompanyProfilePayload,
  UploadCompanyLogoPayload,
  UploadCompanyLogoResponse,
} from '@/types/company'

export const companyService = {
  getLoyaltySettings(accessToken: string) {
    return apiRequest<{ settings: CompanyLoyaltySettings }>('/api/settings/company/loyalty', { accessToken })
  },

  updateLoyaltySettings(accessToken: string, settings: CompanyLoyaltySettings) {
    return apiRequest<{ settings: CompanyLoyaltySettings }>('/api/settings/company/loyalty', {
      method: 'PUT',
      accessToken,
      body: settings,
    })
  },

  getPlanUsage(accessToken: string) {
    return apiRequest<CompanyPlanUsage>('/api/settings/company/plan-usage', { accessToken })
  },

  getProfile(accessToken: string) {
    return apiRequest<{ company: CompanyProfile }>('/api/settings/company', {
      accessToken,
    })
  },

  updateProfile(accessToken: string, payload: UpdateCompanyProfilePayload) {
    return apiRequest<{ company: CompanyProfile }>('/api/settings/company', {
      method: 'PUT',
      accessToken,
      body: payload,
    })
  },

  uploadLogo(accessToken: string, payload: UploadCompanyLogoPayload) {
    return apiRequest<UploadCompanyLogoResponse>('/api/settings/company/logo', {
      method: 'POST',
      accessToken,
      body: payload,
    })
  },

  deleteLogo(accessToken: string) {
    return apiRequest<DeleteCompanyLogoResponse>('/api/settings/company/logo', {
      method: 'DELETE',
      accessToken,
    })
  },
}
