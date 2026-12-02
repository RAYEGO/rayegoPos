/**
 * Selección y alcance de la caja física / apertura en la pantalla de Caja.
 *
 * Varias cajas físicas de una misma sucursal pueden tener su propia apertura
 * abierta en simultáneo. Por eso la selección y el resumen deben quedar acotados
 * a UNA apertura concreta (`aperturaCajaId`): nunca se mezclan el fondo, las
 * ventas ni los movimientos de otra caja de la misma sucursal.
 *
 * Este módulo es PURO: no importa Prisma, no lee `.env` y no accede a ninguna
 * base de datos, de modo que puede probarse localmente sin infraestructura.
 */

export type CashDrawerScopeStatus = 'ABIERTA' | 'CERRADA' | 'EN_CIERRE'

export type CashDrawerSelectionCandidate = {
  id: string
  status: CashDrawerScopeStatus
  /** `true` si la apertura física la abrió el usuario autenticado. */
  isOwnedByCurrentUser?: boolean
}

export type ResolveCashDrawerSelectionInput = {
  /** Aperturas visibles para el usuario (propias + abiertas según permisos). */
  drawers: readonly CashDrawerSelectionCandidate[]
  /** Selección explícita actual (p. ej. tras abrir una caja). */
  currentSelectedId: string | null
  /** Apertura del turno ACTIVO del propio cajero, si tiene uno. */
  activeTurnAperturaId?: string | null
  /** Los perfiles de supervisión pueden ver la apertura abierta más reciente. */
  canSupervise?: boolean
}

/**
 * Decide qué apertura debe quedar seleccionada sin reutilizar la de otro cajero
 * ni elegir a ciegas la primera de la lista.
 *
 * Prioridad:
 *  1. La selección explícita actual, si la apertura sigue existiendo.
 *  2. La apertura del turno ACTIVO del propio cajero (esté o no trabajando en
 *     una caja compartida que abrió otro).
 *  3. La apertura propia abierta (evita mostrar la apertura de otro cajero).
 *  4. Solo para supervisión: la apertura abierta más reciente.
 *  5. En caso contrario, ninguna: el cajero no tiene una apertura propia.
 */
export function resolveCashDrawerSelection(
  input: ResolveCashDrawerSelectionInput,
): string | null {
  const {
    drawers,
    currentSelectedId,
    activeTurnAperturaId = null,
    canSupervise = false,
  } = input

  if (drawers.length === 0) return null

  if (currentSelectedId && drawers.some((drawer) => drawer.id === currentSelectedId)) {
    return currentSelectedId
  }

  if (
    activeTurnAperturaId &&
    drawers.some((drawer) => drawer.id === activeTurnAperturaId)
  ) {
    return activeTurnAperturaId
  }

  const ownOpen = drawers.find(
    (drawer) => drawer.isOwnedByCurrentUser && drawer.status !== 'CERRADA',
  )
  if (ownOpen) return ownOpen.id

  if (canSupervise) {
    const firstOpen = drawers.find((drawer) => drawer.status !== 'CERRADA')
    return firstOpen?.id ?? null
  }

  return null
}

export type OpeningScopedMovement = {
  openingId: string
  paymentMethod: string
  type: string
  description: string
  amount: number
}

/**
 * Devuelve solo los movimientos de la apertura indicada. Si no hay apertura
 * seleccionada devuelve una lista vacía (nunca el total de la sucursal).
 */
export function filterMovementsByOpening<T extends { openingId: string }>(
  movements: readonly T[],
  openingId: string | null,
): T[] {
  if (!openingId) return []
  return movements.filter((movement) => movement.openingId === openingId)
}

/**
 * Efectivo esperado de UNA apertura: su fondo inicial más los ingresos en
 * efectivo menos los egresos. Ignora el movimiento `APERTURA` (que solo repite
 * el fondo), los cuadres y los medios de pago digitales para no duplicar ni
 * mezclar el efectivo de la apertura.
 */
export function computeOpeningExpectedCash(input: {
  openingAmount: number
  movements: readonly OpeningScopedMovement[]
}): number {
  let entries = 0
  let exits = 0

  for (const movement of input.movements) {
    const isCash =
      movement.paymentMethod === 'EFECTIVO' || movement.paymentMethod === 'INTERNO'
    if (!isCash) continue
    if (movement.type === 'CUADRE') continue
    if (movement.description === 'Apertura de caja') continue

    if (movement.amount > 0) entries += movement.amount
    else exits += Math.abs(movement.amount)
  }

  return input.openingAmount + entries - exits
}
