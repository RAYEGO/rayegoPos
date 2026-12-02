/**
 * Etapa 3C.7.3 — Resumen digital del turno (lógica pura).
 *
 * Este módulo NO importa Prisma ni accede a base de datos: recibe datos ya
 * resueltos (movimientos del libro de caja del turno, snapshot del cierre y
 * ajustes posteriores) y devuelve cálculos deterministas, de modo que pueda
 * probarse con `node:test` sin conexión alguna.
 *
 * Reglas que encapsula:
 *  - El resumen considera SOLO entradas DIGITALES (todo medio distinto de
 *    EFECTIVO) de ventas o ingresos en sentido INGRESO. Así incluye el cobro
 *    digital de la diferencia de un cambio sin tratarlo como venta completa.
 *    Los egresos digitales nunca forman parte del total de entradas.
 *  - Es informativo: no crea movimientos de caja, ventas ni ingresos, y jamás
 *    entra en el efectivo esperado ni en el conteo físico.
 *  - `buildTurnDigitalSummary` produce el valor congelado al cierre.
 *  - `resolveAdjustedDigitalSummary` combina ese valor con los ajustes
 *    posteriores (anulación/edición de ventas) sin sobrescribir el original.
 */

import { MONEY_EPSILON, roundMoney2 } from './cashTurnCustody.js'

/** Código del único medio que NO es digital; se excluye del resumen. */
export const EFECTIVO_CODE = 'EFECTIVO'

/** Movimiento del libro de caja, en la forma mínima que necesita el resumen. */
export type DigitalSummaryMovement = {
  tipo: string
  operacion: string
  monto: number
  formaPagoId: string | null
  codigoFormaPago: string | null
  nombreFormaPago: string | null
}

export type DigitalSummaryRow = {
  formaPagoId: string
  codigoFormaPago: string
  nombreFormaPago: string
  monto: number
  operaciones: number
}

/** `true` cuando un código de medio de pago es digital (distinto de EFECTIVO). */
export function isDigitalPaymentCode(code: string | null | undefined): boolean {
  const normalized = (code ?? '').trim().toUpperCase()
  if (!normalized) return false
  return normalized !== EFECTIVO_CODE
}

/**
 * Resumen de ventas digitales del turno, desglosado por método de pago.
 *
 * El total es la suma de los pagos digitales recibidos (VENTA/INGRESO); nunca
 * incluye efectivo ni el vuelto entregado. Se usa tanto para mostrar el resumen
 * al cajero al finalizar como para congelarlo en el snapshot del cierre.
 */
export function buildTurnDigitalSummary(input: {
  movimientos: DigitalSummaryMovement[]
}): { rows: DigitalSummaryRow[]; totalDigital: number } {
  const byMethod = new Map<string, DigitalSummaryRow>()

  for (const movement of input.movimientos) {
    if (movement.tipo !== 'VENTA' && movement.tipo !== 'INGRESO') continue
    if (movement.operacion !== 'INGRESO') continue
    if (!movement.formaPagoId) continue
    if (!isDigitalPaymentCode(movement.codigoFormaPago)) continue

    const amount = roundMoney2(movement.monto)
    if (amount <= 0) continue

    const existing = byMethod.get(movement.formaPagoId)
    if (existing) {
      existing.monto = roundMoney2(existing.monto + amount)
      existing.operaciones += 1
    } else {
      byMethod.set(movement.formaPagoId, {
        formaPagoId: movement.formaPagoId,
        codigoFormaPago: (movement.codigoFormaPago ?? 'OTRO').trim().toUpperCase() || 'OTRO',
        nombreFormaPago: movement.nombreFormaPago ?? movement.formaPagoId,
        monto: amount,
        operaciones: 1,
      })
    }
  }

  const rows = sortDigitalRows(Array.from(byMethod.values()))
  const totalDigital = roundMoney2(rows.reduce((acc, row) => roundMoney2(acc + row.monto), 0))
  return { rows, totalDigital }
}

/** Ajuste posterior al cierre (delta con signo sobre el resumen digital). */
export type DigitalSummaryAdjustment = {
  formaPagoId: string | null
  codigoFormaPago: string | null
  monto: number
}

export type AdjustedDigitalSummary = {
  /** Valor al cierre congelado en el snapshot (sin ajustes). */
  totalAlCierre: number
  /** Suma de los ajustes posteriores (delta con signo). */
  totalAjustes: number
  /** Valor vigente = al cierre + ajustes. */
  totalActual: number
  /** Desglose por método con el valor vigente. */
  rows: DigitalSummaryRow[]
}

/**
 * Combina el resumen congelado al cierre con los ajustes posteriores.
 *
 * Conserva ambos valores por separado: `totalAlCierre` (histórico inmutable) y
 * `totalActual` (vigente). Los ajustes nunca sobrescriben el snapshot original.
 */
export function resolveAdjustedDigitalSummary(input: {
  alCierre: DigitalSummaryRow[]
  ajustes: DigitalSummaryAdjustment[]
}): AdjustedDigitalSummary {
  const totalAlCierre = roundMoney2(
    input.alCierre.reduce((acc, row) => roundMoney2(acc + row.monto), 0),
  )

  const byMethod = new Map<string, DigitalSummaryRow>()
  for (const row of input.alCierre) {
    byMethod.set(row.formaPagoId, { ...row })
  }

  let totalAjustes = 0
  for (const ajuste of input.ajustes) {
    if (!ajuste.formaPagoId) continue
    const delta = roundMoney2(ajuste.monto)
    if (Math.abs(delta) < MONEY_EPSILON) continue
    totalAjustes = roundMoney2(totalAjustes + delta)

    const row = byMethod.get(ajuste.formaPagoId) ?? {
      formaPagoId: ajuste.formaPagoId,
      codigoFormaPago: (ajuste.codigoFormaPago ?? 'OTRO').trim().toUpperCase() || 'OTRO',
      nombreFormaPago: ajuste.codigoFormaPago ?? 'OTRO',
      monto: 0,
      operaciones: 0,
    }
    row.monto = roundMoney2(row.monto + delta)
    byMethod.set(ajuste.formaPagoId, row)
  }

  return {
    totalAlCierre,
    totalAjustes,
    totalActual: roundMoney2(totalAlCierre + totalAjustes),
    rows: sortDigitalRows(Array.from(byMethod.values())),
  }
}

export type FinalizeTurnActorRule = {
  /** `true` cuando el actor no es el dueño del turno (finalización excepcional). */
  excepcional: boolean
  /** `true` cuando el actor está autorizado a finalizar el turno. */
  permitido: boolean
}

/**
 * Decisión del actor que finaliza un turno.
 *
 * El propio cajero puede finalizar su turno. Un actor distinto (ADMIN/SUPERVISOR
 * autorizado) solo puede hacerlo de forma EXCEPCIONAL, cuando el cajero se
 * retiró sin finalizar; en ese caso no se le atribuye ninguna declaración al
 * cajero y se deja constancia de quién, cuándo y por qué finalizó.
 */
export function resolveFinalizeTurnActorRule(input: {
  actorUserId: string
  ownerUserId: string
  actorCanFinalizeOthers: boolean
}): FinalizeTurnActorRule {
  if (input.actorUserId && input.actorUserId === input.ownerUserId) {
    return { excepcional: false, permitido: true }
  }
  return { excepcional: true, permitido: input.actorCanFinalizeOthers === true }
}

function sortDigitalRows(rows: DigitalSummaryRow[]): DigitalSummaryRow[] {
  return rows.sort(
    (a, b) =>
      a.codigoFormaPago.localeCompare(b.codigoFormaPago) ||
      a.formaPagoId.localeCompare(b.formaPagoId),
  )
}
