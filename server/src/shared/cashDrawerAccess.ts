/**
 * Visibilidad de las aperturas de caja por usuario.
 *
 * Un CAJERO solo puede ver (listar y consultar) las aperturas que abrió él
 * mismo o donde tiene un turno ACTIVO (relevo de turno en una caja compartida).
 * Nunca debe poder consultar la apertura de otro cajero de la misma sucursal.
 *
 * Quien supervisa turnos (ADMIN/SUPERVISOR autorizado) conserva la consulta de
 * las aperturas permitidas por sucursal/empresa.
 *
 * Este módulo es PURO: no importa Prisma, no lee `.env` y no accede a ninguna
 * base de datos, de modo que puede probarse localmente sin infraestructura.
 */

export type CashOpeningVisibilityInput = {
  /** Identificador de la apertura evaluada. */
  openingId: string
  /** Usuario que abrió físicamente la caja. */
  ownerUserId: string
  /** Usuario autenticado. */
  currentUserId: string
  /**
   * Identificadores de las aperturas donde el usuario autenticado tiene un
   * turno ACTIVO. Para un no supervisor es el único modo de acceder a una
   * apertura que no abrió él.
   */
  activeTurnOpeningIds: ReadonlySet<string>
  /** `true` si el usuario supervisa turnos (ADMIN/SUPERVISOR autorizado). */
  canSupervise: boolean
}

/**
 * Decide si el usuario puede ver la apertura indicada.
 *
 * Es una función pura y total. El backend la usa tanto para filtrar el listado
 * del dashboard como para autorizar la consulta de una apertura concreta, de
 * modo que ocultar el control en el frontend no sea la única barrera.
 */
export function isCashOpeningVisibleToUser(input: CashOpeningVisibilityInput): boolean {
  if (input.canSupervise) return true
  if (input.ownerUserId === input.currentUserId) return true
  return input.activeTurnOpeningIds.has(input.openingId)
}
