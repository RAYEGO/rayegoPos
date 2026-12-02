/** Inventory is company-wide for administrators; other users stay in their active branch. */
export function canViewCompanyInventory(roles: readonly string[]) {
  return roles.some((role) => ['ADMIN', 'ADMIN_EMPRESA', 'ADMIN_BOTICA', 'ADMIN_SERVICIO_TECNICO'].includes(role))
}
