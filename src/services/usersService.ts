import { apiRequest } from '@/services/apiClient'
import type { AuthRole, UserStatus } from '@/types/auth'

export type UsersModuleUserRecord = {
  id: string
  firstName: string
  lastName: string
  documentId: string | null
  phone: string | null
  email: string | null
  username: string
  primaryRole: AuthRole
  roles: AuthRole[]
  branchIds: string[]
  status: UserStatus
  lastAccessAt: string
  daysWithoutAccess: number
  archivedAt: string | null
  mustChangePassword: boolean
  mfaEnabled: boolean
  empresaId: string | null
  empresaNombre: string | null
}

export type UsersBranchRecord = {
  id: string
  nombre: string
  codigo: string
  direccion: string | null
  telefono: string | null
  email: string | null
  activo: boolean
  empresaId: string | null
  empresaNombre: string | null
}

export type CreateUserPayload = {
  firstName: string
  lastName: string
  documentId: string
  tipoDocumento?: 'DNI' | 'CE' | 'PASAPORTE' | 'RUC' | 'OTRO'
  phone: string
  email: string
  username: string
  password: string
  role: 'ADMIN_POS' | 'ADMIN' | 'ADMIN_EMPRESA' | 'SUPERVISOR' | 'CAJERO' | 'ALMACEN' | 'TECNICO'
  branchIds: string[]
  isActive: boolean
  mustChangePassword?: boolean
}

export type UpdateUserPayload = Omit<CreateUserPayload, 'password'> & {
  password?: string
}

export type RemoveUserResult =
  | {
      kind: 'DELETED'
      id: string
      username: string
      message: string
    }
  | {
      kind: 'DEACTIVATED'
      id: string
      username: string
      message: string
    }
  | {
      kind: 'ARCHIVED'
      id: string
      username: string
      message: string
    }

type UserListOptions = { archived?: boolean }

export const usersService = {
  list(accessToken: string, options: UserListOptions = {}) {
    const query = options.archived ? '?archived=1' : ''
    return apiRequest<UsersModuleUserRecord[]>(`/api/users${query}`, {
      accessToken,
    })
  },

  listBranches(accessToken: string) {
    return apiRequest<UsersBranchRecord[]>('/api/users/branches', {
      accessToken,
    })
  },

  create(accessToken: string, payload: CreateUserPayload) {
    return apiRequest<UsersModuleUserRecord>('/api/users', {
      method: 'POST',
      accessToken,
      body: payload,
    })
  },

  update(accessToken: string, userId: string, payload: UpdateUserPayload) {
    return apiRequest<UsersModuleUserRecord>(`/api/users/${userId}`, {
      method: 'PUT',
      accessToken,
      body: payload,
    })
  },

  remove(accessToken: string, userId: string) {
    return apiRequest<RemoveUserResult>(`/api/users/${userId}`, {
      method: 'DELETE',
      accessToken,
    })
  },
}
