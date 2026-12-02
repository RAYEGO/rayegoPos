import { apiRequest } from './apiClient'
import type { ReportWorkspaceFilters, ReportFilterOptions, WorkspaceReport } from '@shared/reportWorkspace'

function query(filters: object) {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(filters)) if (value !== undefined && value !== '') params.set(key, String(value))
  return params.toString()
}
export const reportWorkspaceService = {
  options(token: string, filters: Omit<ReportWorkspaceFilters, 'section'>) {
    return apiRequest<ReportFilterOptions>(`/api/reports/filters?${query(filters)}`, { accessToken: token })
  },
  report(token: string, filters: ReportWorkspaceFilters) {
    return apiRequest<WorkspaceReport>(`/api/reports/workspace?${query(filters)}`, { accessToken: token })
  },
}
