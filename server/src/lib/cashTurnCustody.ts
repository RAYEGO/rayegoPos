/**
 * Etapa 3C.7.3 — Custodia de efectivo entre turnos (lógica pura).
 *
 * Este módulo NO importa Prisma ni accede a base de datos: recibe datos ya
 * resueltos y devuelve cálculos deterministas, de modo que pueda probarse con
 * `node:test` sin conexión alguna.
 *
 * Reglas de negocio que encapsula:
 *  - Regla 7: el efectivo esperado de un turno parte del monto inicial que el
 *    cajero entrante declara al iniciar (`montoRecibido`) y solo considera los
 *    movimientos de ESE turno. Nunca suma el efectivo de apertura ya contado en
 *    la apertura física, evitando el doble conteo.
 *  - Reglas 6 y 9: las declaraciones (saliente, entrante y validada) se
 *    conservan por separado y solo se comparan; una transferencia de custodia
 *    no crea efectivo nuevo ni duplica el contable.
 */

/** Tolerancia monetaria: diferencias menores a medio céntimo no son diferencias. */
export const MONEY_EPSILON = 0.005

export type CashMovementKind =
  | 'APERTURA'
  | 'INGRESO'
  | 'EGRESO'
  | 'VENTA'
  | 'CIERRE'
  | 'AJUSTE'
  | string

export type CashMovementDirection = 'INGRESO' | 'EGRESO'

/**
 * Movimiento ya resuelto del libro de caja, en la forma mínima que necesita el
 * cálculo por turno. `esEfectivo` lo resuelve el llamador a partir de la forma
 * de pago (los medios digitales se concilian aparte).
 */
export type TurnLedgerMovement = {
  tipo: CashMovementKind
  operacion: CashMovementDirection
  monto: number
  esEfectivo: boolean
}

/** Redondeo monetario a 2 decimales, consistente con el resto del módulo de caja. */
export function roundMoney2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100
}

/**
 * Normaliza un monto declarado por el cliente.
 *
 * Devuelve `null` cuando el valor falta, no es finito o es negativo; en caso
 * contrario devuelve el importe redondeado a 2 decimales. Se usa para exigir la
 * declaración obligatoria del cajero entrante (regla 5) sin aceptar basura.
 */
export function normalizeDeclaredAmount(value: number | null | undefined): number | null {
  if (value == null) return null
  const parsed = Number(value)
  if (!Number.isFinite(parsed) || parsed < 0) return null
  return roundMoney2(parsed)
}

/**
 * Efectivo esperado de un turno.
 *
 * `montoInicialDeclarado` es lo que el cajero entrante declara al iniciar
 * (o el monto de apertura para el primer turno de la apertura física). A ese
 * monto se le suman los ingresos en efectivo del turno y se le restan los
 * egresos en efectivo del turno.
 *
 * Los movimientos `APERTURA` y `CIERRE` se ignoran porque representan el propio
 * umbral de la apertura física y volver a sumarlos duplicaría el efectivo
 * existente antes de que el turno comenzara.
 */
export function resolveTurnExpectedCash(input: {
  montoInicialDeclarado: number
  movimientos: TurnLedgerMovement[]
}): number {
  let expected = roundMoney2(input.montoInicialDeclarado)

  for (const movement of input.movimientos) {
    if (movement.tipo === 'APERTURA' || movement.tipo === 'CIERRE') continue
    if (!movement.esEfectivo) continue
    const amount = roundMoney2(movement.monto)
    expected = roundMoney2(expected + (movement.operacion === 'INGRESO' ? amount : -amount))
  }

  return expected
}

export type DeclaredDifference = {
  /** `declarado - esperado`. Negativo ⇒ faltante; positivo ⇒ sobrante. */
  diferencia: number
  coincide: boolean
}

/** Compara un importe declarado contra el esperado, con tolerancia monetaria. */
export function resolveDeclaredDifference(input: {
  declarado: number
  esperado: number
}): DeclaredDifference {
  const diferencia = roundMoney2(input.declarado - input.esperado)
  return { diferencia, coincide: Math.abs(diferencia) < MONEY_EPSILON }
}

export type RelayOutcome = 'SIN_DIFERENCIA' | 'FALTANTE' | 'SOBRANTE' | 'SIN_DECLARAR'

export type RelayDifference = {
  /** `montoRecibido - montoEntregado`; `null` si falta alguna declaración. */
  diferencia: number | null
  outcome: RelayOutcome
}

/**
 * Diferencia de relevo entre lo que el cajero saliente declara entregar
 * (`montoEntregado`) y lo que el entrante declara recibir (`montoRecibido`).
 *
 * No sobrescribe ninguna declaración: solo las compara. Si falta cualquiera de
 * las dos, el resultado es `SIN_DECLARAR` con diferencia `null` (regla 5/10: el
 * entrante declara aunque el turno anterior siga pendiente de validación).
 */
export function resolveRelayDifference(input: {
  montoEntregado: number | null | undefined
  montoRecibido: number | null | undefined
}): RelayDifference {
  const entregado = input.montoEntregado
  const recibido = input.montoRecibido

  if (entregado == null || recibido == null) {
    return { diferencia: null, outcome: 'SIN_DECLARAR' }
  }

  const diferencia = roundMoney2(Number(recibido) - Number(entregado))
  if (Math.abs(diferencia) < MONEY_EPSILON) {
    return { diferencia: 0, outcome: 'SIN_DIFERENCIA' }
  }

  return { diferencia, outcome: diferencia > 0 ? 'SOBRANTE' : 'FALTANTE' }
}

/**
 * Etapa 3C.7.3 — Regla de inicio del turno entrante según el turno anterior.
 *
 * Decide si la declaración del entrante (`montoRecibido`) debe compararse como
 * relevo directo con lo declarado por el saliente (`montoEntregado`) y si la
 * diferencia obliga a registrar observaciones.
 *
 * - Turno anterior `PENDIENTE_VALIDACION`: es un relevo directo. Si los montos
 *   difieren, se exigen observaciones que expliquen la diferencia. La
 *   comparación NO valida ni libera el turno anterior: solo ADMIN/SUPERVISOR
 *   autorizado puede validarlo contando el efectivo.
 * - Turno anterior `FINALIZADO` (ya validado), `ANULADO`, `ACTIVO` o
 *   inexistente: no hay relevo directo. El entrante declara el efectivo con el
 *   que inicia y ese importe se maneja con ADMIN/SUPERVISOR; no se vuelve a
 *   comparar como entrega del cajero anterior ni se re-valida el turno previo.
 *
 * No registra entrega física alguna ni crea movimientos de ingreso o venta.
 */
export type IncomingTurnRule = {
  /** `true` cuando la declaración del entrante se compara con la del saliente. */
  compararConSaliente: boolean
  /** `montoRecibido - montoEntregado` a registrar; `null` si no aplica comparación. */
  diferenciaRelevo: number | null
  /** `true` cuando la diferencia obliga a registrar observaciones. */
  requiereObservaciones: boolean
}

export function resolveIncomingTurnRule(input: {
  previousEstado: string | null | undefined
  montoEntregado: number | null | undefined
  montoRecibido: number | null | undefined
}): IncomingTurnRule {
  const sinRelevo: IncomingTurnRule = {
    compararConSaliente: false,
    diferenciaRelevo: null,
    requiereObservaciones: false,
  }

  // Solo un turno anterior pendiente de validación constituye un relevo directo.
  if (input.previousEstado !== 'PENDIENTE_VALIDACION') return sinRelevo

  // Turnos históricos pendientes sin monto declarado: nada que comparar.
  const montoEntregado = normalizeDeclaredAmount(input.montoEntregado ?? null)
  const montoRecibido = normalizeDeclaredAmount(input.montoRecibido ?? null)
  if (montoEntregado === null || montoRecibido === null) return sinRelevo

  const relay = resolveRelayDifference({ montoEntregado, montoRecibido })
  return {
    compararConSaliente: true,
    diferenciaRelevo: relay.diferencia,
    requiereObservaciones: relay.outcome !== 'SIN_DIFERENCIA',
  }
}
