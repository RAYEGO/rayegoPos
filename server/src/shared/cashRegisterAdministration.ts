export function cashRegisterAdministrationAccess(roles: readonly string[], companyTypeCode: string | null) {
  const service = companyTypeCode === 'SERVICIO_TECNICO'
  const admin = roles.includes(service ? 'ADMIN_SERVICIO_TECNICO' : 'ADMIN_BOTICA')
  const supervisor = roles.includes('SUPERVISOR') || roles.includes(service ? 'SUPERVISOR_ST' : 'SUPERVISOR_BOTICA')
  return { canCreate: admin || supervisor, canManage: admin }
}
