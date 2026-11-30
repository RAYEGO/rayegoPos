export const reportSections = ['RESUMEN', 'VENTAS', 'CAJA', 'FONDOS', 'COMPRAS', 'INVENTARIO', 'CLIENTES', 'PRODUCTOS', 'UTILIDADES'] as const
export type ReportSection = typeof reportSections[number]
export type ReportFormat = 'text' | 'money' | 'number' | 'date' | 'status'
export type ReportValue = string | number | null
export type ReportDetail = { label: string; value: ReportValue; format?: ReportFormat }
export type ReportRow = { id: string; values: Record<string, ReportValue>; details?: ReportDetail[] }
export type ReportColumn = { key: string; label: string; format?: ReportFormat; secondary?: boolean }
export type WorkspaceReport = {
  section: ReportSection
  period: { from: string; to: string }
  metrics: Array<{ label: string; value: number; format: 'money' | 'number'; help?: string }>
  title: string
  columns: ReportColumn[]
  rows: ReportRow[]
  total: number
  page: number
  pages: number
  notes: string[]
  breakdown?: Array<{ label: string; amount: number }>
}
export type ReportWorkspaceFilters = {
  section: ReportSection; from?: string; to?: string; branchId?: string; userId?: string; turnId?: string
  page?: number; search?: string
  view?: string
}
export type ReportFilterOptions = {
  canConsolidate: boolean
  branches: Array<{ id: string; name: string; code: string }>
  users: Array<{ id: string; name: string }>
  turns: Array<{ id: string; userId: string; userName: string; branchName: string; cashRegister: string; startedAt: string; endedAt: string | null; status: string }>
  turnsLimited: boolean
}
