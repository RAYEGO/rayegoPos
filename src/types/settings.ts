export type Branch = {
  id: string
  nombre: string
  codigo: string
  direccion: string | null
  ubigeo?: string | null
  departamento?: string | null
  provincia?: string | null
  distrito?: string | null
  codigoLocalSunat?: string
  telefono: string | null
  email: string | null
  activo: boolean
}

export type CreateBranchPayload = {
  nombre: string
  codigo: string
  direccion?: string | null
  ubigeo?: string | null
  departamento?: string | null
  provincia?: string | null
  distrito?: string | null
  codigoLocalSunat?: string
  telefono?: string | null
  email?: string | null
  activo?: boolean
}

export type UpdateBranchPayload = {
  nombre?: string
  direccion?: string | null
  ubigeo?: string | null
  departamento?: string | null
  provincia?: string | null
  distrito?: string | null
  codigoLocalSunat?: string
  telefono?: string | null
  email?: string | null
  activo?: boolean
}
