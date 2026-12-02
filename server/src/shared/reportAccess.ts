export function canViewCompanyReports(roles: readonly string[]) {
  return roles.some((role) => ['ADMIN', 'ADMIN_EMPRESA', 'ADMIN_BOTICA', 'ADMIN_SERVICIO_TECNICO'].includes(role))
}
