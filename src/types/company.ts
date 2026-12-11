export type CompanyProfile = {
  id: string
  logoUrl: string | null
  operationMode: 'IMPLEMENTACION' | 'PRODUCCION'
  razonSocial: string
  nombreComercial: string | null
  ruc: string
  direccionFiscal: string | null
  telefono: string | null
  email: string | null
  moneda: string
  afectacionIgvVentasPorDefecto: 'GRAVADO' | 'EXONERADO' | 'INAFECTO'
  igvPorDefecto: number
  activo: boolean
  createdAt: string
  updatedAt: string
}

export type CompanyPlanUsage = {
  empresaId: string
  empresa: string
  plan: null | {
    nombre: string
    precioMensual: number
    maxSucursales: number
    maxUsuarios: number
    maxCajas: number
    precioSucursalAdicional: number
  }
  uso: { sucursales: number; usuarios: number; cajas: number }
  supportWhatsApp: string
}

export type CompanyLoyaltySettings = {
  enabled: boolean
  pointsPerSole: number
  redemptionPointsPerSole: number
}

export type UpdateCompanyProfilePayload = {
  logoUrl?: string | null
  razonSocial: string
  nombreComercial?: string | null
  ruc: string
  direccionFiscal?: string | null
  telefono?: string | null
  email?: string | null
  moneda: string
  afectacionIgvVentasPorDefecto: 'GRAVADO' | 'EXONERADO' | 'INAFECTO'
  igvPorDefecto: number
}

export type UploadCompanyLogoPayload = {
  fileName: string
  mimeType: string
  base64: string
}

export type UploadCompanyLogoResponse = {
  company: CompanyProfile
}

export type DeleteCompanyLogoResponse = {
  company: CompanyProfile
}
