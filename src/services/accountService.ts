import { apiRequest } from '@/services/apiClient'

export type MyAccount = {
  id: string
  firstName: string
  lastName: string
  email: string
  phone: string
  username: string
}

export type UpdateMyAccountPayload = Omit<MyAccount, 'id' | 'username'> & {
  currentPassword?: string
  newPassword?: string
}

export const accountService = {
  get(accessToken: string) {
    return apiRequest<MyAccount>('/api/auth/me/account', { accessToken })
  },
  update(accessToken: string, payload: UpdateMyAccountPayload) {
    return apiRequest<MyAccount>('/api/auth/me/account', { method: 'PUT', accessToken, body: payload })
  },
}
