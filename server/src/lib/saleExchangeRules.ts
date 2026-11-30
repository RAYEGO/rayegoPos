/**
 * Reglas puras del flujo de CAMBIO DE PRODUCTOS vinculado a una venta emitida.
 *
 * Este módulo NO importa Prisma ni accede a base de datos: recibe datos ya
 * resueltos y devuelve decisiones deterministas, de modo que pueda probarse con
 * `node:test` sin conexión alguna. Las decisiones se aplican después en el
 * servicio de cambios y en los guards de `auth`.
 *
 * Política corregida (sin aprobación previa que haga esperar al cliente):
 *  - La venta original NUNCA se edita ni se anula como parte del cambio. Una
 *    anulación independiente conserva su flujo existente (motivo + auditoría).
 *  - Mismo costo  ⇒ el CAJERO completa el cambio en el momento, sin dinero.
 *  - Mayor costo  ⇒ el CAJERO completa y cobra ÚNICAMENTE la diferencia, en su
 *    turno/apertura activos.
 *  - Menor costo  ⇒ no se permite entregar un sustituto. Se registra como
 *    devolución: el cajero devuelve el dinero y lo registra como egreso; el
 *    ADMIN/SUPERVISOR revisa después sin emitir un segundo egreso.
 */

import { createHash } from 'node:crypto'
import { MONEY_EPSILON, roundMoney2 } from './cashTurnCustody.js'

/** Longitud máxima del motivo de un cambio (coherente con las observaciones). */
export const EXCHANGE_REASON_MAX_LENGTH = 255

/** Código de conflicto de idempotencia de un cambio (doble envío con datos distintos). */
export const EXCHANGE_IDEMPOTENCY_CONFLICT_CODE = 'CAMBIO_IDEMPOTENCIA_CONFLICTO' as const

/* -------------------------------------------------------------------------- */
/* Motivo                                                                     */
/* -------------------------------------------------------------------------- */

export type ExchangeReasonValidation =
  | { ok: true; motivo: string }
  | {
      ok: false
      code: 'MOTIVO_CAMBIO_REQUERIDO' | 'MOTIVO_CAMBIO_EXCEDE_LONGITUD'
      message: string
    }

/**
 * Un cambio exige un motivo no vacío. Se normaliza (recorta extremos y colapsa
 * espacios internos) y se valida la longitud. Regla pura.
 */
export function validateExchangeReason(raw: string | null | undefined): ExchangeReasonValidation {
  const motivo = (raw ?? '').trim().replace(/\s+/g, ' ')
  if (!motivo) {
    return {
      ok: false,
      code: 'MOTIVO_CAMBIO_REQUERIDO',
      message: 'Debes indicar el motivo del cambio de productos.',
    }
  }
  if (motivo.length > EXCHANGE_REASON_MAX_LENGTH) {
    return {
      ok: false,
      code: 'MOTIVO_CAMBIO_EXCEDE_LONGITUD',
      message: `El motivo del cambio no puede superar ${EXCHANGE_REASON_MAX_LENGTH} caracteres.`,
    }
  }
  return { ok: true, motivo }
}

/* -------------------------------------------------------------------------- */
/* Alcance (empresa/sucursal)                                                 */
/* -------------------------------------------------------------------------- */

export type ExchangeScopeDecision =
  | { allowed: true }
  | { allowed: false; code: 'VENTA_FUERA_DE_ALCANCE' }

/**
 * ¿La venta original cae dentro del alcance autorizado del usuario? Debe
 * pertenecer a la MISMA sucursal activa de la sesión. Como la sucursal activa ya
 * fue validada contra la empresa activa (`requireBranchAuthContext`), exigir la
 * misma sucursal garantiza también el alcance de empresa: una venta de otra
 * empresa siempre pertenece a otra sucursal. Regla pura (sin acceso a datos).
 */
export function resolveExchangeScope(input: {
  saleSucursalId: string | null
  authBranchId: string
}): ExchangeScopeDecision {
  if (input.saleSucursalId && input.saleSucursalId === input.authBranchId) {
    return { allowed: true }
  }
  return { allowed: false, code: 'VENTA_FUERA_DE_ALCANCE' }
}

/* -------------------------------------------------------------------------- */
/* Turno activo                                                               */
/* -------------------------------------------------------------------------- */

export type ExchangeTurnRequirementDecision =
  | { allowed: true }
  | { allowed: false; code: 'CAMBIO_SIN_TURNO_ACTIVO'; message: string }

/**
 * Registrar un cambio exige un turno de caja ACTIVO del usuario autenticado en
 * su sucursal. La diferencia (cuando la hay) se imputa a ese turno y a su
 * apertura física. No existe autorización para operar sin turno. Regla pura.
 */
export function resolveExchangeTurnRequirement(input: {
  hasActiveTurn: boolean
}): ExchangeTurnRequirementDecision {
  if (input.hasActiveTurn) return { allowed: true }
  return {
    allowed: false,
    code: 'CAMBIO_SIN_TURNO_ACTIVO',
    message: 'Debes tener un turno de caja activo para registrar un cambio de productos.',
  }
}

/* -------------------------------------------------------------------------- */
/* Liquidación de la diferencia (dinero)                                      */
/* -------------------------------------------------------------------------- */

export type ExchangeSettlementKind =
  | 'SIN_DIFERENCIA'
  | 'COBRO_DIFERENCIA'
  | 'REEMBOLSO_PENDIENTE'

export type ExchangeState = 'COMPLETADO' | 'PENDIENTE_REEMBOLSO' | 'LIQUIDADO'

/**
 * Instrucción de liquidación del cambio. Codifica de forma explícita qué se
 * registra en caja:
 *  - `SIN_DIFERENCIA`: sin cobro ni reembolso (no se crea movimiento de caja).
 *  - `COBRO_DIFERENCIA`: cobra EXACTAMENTE `cobro` (la diferencia), en el turno
 *    y apertura activos. Nunca el precio completo del reemplazo.
 *  - `REEMBOLSO_PENDIENTE`: devolución sin sustituto. El importe se devuelve
 *    inmediatamente y se registra como egreso; luego queda para aprobación.
 *
 * La aprobación posterior deja el caso en `LIQUIDADO`; la venta original
 * permanece intacta.
 */
export type ExchangeSettlement =
  | {
      kind: 'SIN_DIFERENCIA'
      estado: 'COMPLETADO'
      montoDiferencia: 0
      cobro: null
      reembolsoPendiente: null
    }
  | {
      kind: 'COBRO_DIFERENCIA'
      estado: 'COMPLETADO'
      montoDiferencia: number
      cobro: number
      reembolsoPendiente: null
    }
  | {
      kind: 'REEMBOLSO_PENDIENTE'
      estado: 'PENDIENTE_REEMBOLSO'
      montoDiferencia: number
      cobro: null
      reembolsoPendiente: number
    }

/**
 * Clasifica la diferencia `entregado - devuelto` y devuelve la instrucción de
 * caja que corresponde registrar.
 *
 *  - Igual costo  ⇒ `SIN_DIFERENCIA` (COMPLETADO, sin dinero).
 *  - Mayor costo  ⇒ `COBRO_DIFERENCIA` (COMPLETADO, cobra solo la diferencia).
 *  - Sin sustituto ⇒ `REEMBOLSO_PENDIENTE` (egreso inmediato, aprobación posterior).
 *  - Sustituto de menor costo se rechaza en el servicio.
 *
 * Regla pura: no ordena ningún efecto, solo describe qué corresponde registrar.
 */
export function resolveExchangeSettlement(input: {
  totalDevuelto: number
  totalEntregado: number
}): ExchangeSettlement {
  const devuelto = roundMoney2(Number(input.totalDevuelto))
  const entregado = roundMoney2(Number(input.totalEntregado))
  const diferencia = roundMoney2(entregado - devuelto)

  if (Math.abs(diferencia) < MONEY_EPSILON) {
    return {
      kind: 'SIN_DIFERENCIA',
      estado: 'COMPLETADO',
      montoDiferencia: 0,
      cobro: null,
      reembolsoPendiente: null,
    }
  }

  if (diferencia > 0) {
    return {
      kind: 'COBRO_DIFERENCIA',
      estado: 'COMPLETADO',
      montoDiferencia: diferencia,
      cobro: diferencia,
      reembolsoPendiente: null,
    }
  }

  return {
    kind: 'REEMBOLSO_PENDIENTE',
    estado: 'PENDIENTE_REEMBOLSO',
    montoDiferencia: roundMoney2(-diferencia),
    cobro: null,
    reembolsoPendiente: roundMoney2(-diferencia),
  }
}

export type ExchangeLiquidationDecision =
  | { allowed: false; code: 'CAMBIO_NO_PENDIENTE' }
  | {
      allowed: true
      estado: 'LIQUIDADO'
      montoReembolso: number
      afectaVentaOriginal: false
      reviertePagosOriginales: false
      modificaInventario: false
    }

/**
 * Decide la aprobación posterior del reembolso ya registrado por caja; no
 * emite otro egreso ni altera la venta original, pagos o inventario.
 */
export function resolveExchangeLiquidation(input: {
  estado: string
  montoDiferencia: number
}): ExchangeLiquidationDecision {
  const monto = roundMoney2(Number(input.montoDiferencia))
  if (input.estado !== 'PENDIENTE_REEMBOLSO' || !Number.isFinite(monto) || monto <= 0) {
    return { allowed: false, code: 'CAMBIO_NO_PENDIENTE' }
  }

  return {
    allowed: true,
    estado: 'LIQUIDADO',
    montoReembolso: monto,
    afectaVentaOriginal: false,
    reviertePagosOriginales: false,
    modificaInventario: false,
  }
}

/* -------------------------------------------------------------------------- */
/* Cantidades: cambio parcial sin sobrepasar lo vendido y aún no cambiado     */
/* -------------------------------------------------------------------------- */

export type ExchangeLineTipo = 'DEVUELTO' | 'ENTREGADO'

export type ExchangeQuantityRequestLine = {
  tipo: ExchangeLineTipo
  /** Obligatorio en líneas DEVUELTO: línea del detalle de la venta original. */
  detalleVentaId?: string | null
  cantidad: number
}

export type ExchangeQuantityViolationCode =
  | 'SIN_LINEAS'
  | 'SIN_DEVOLUCION'
  | 'SIN_ENTREGA'
  | 'LINEA_INVALIDA'
  | 'CANTIDAD_INVALIDA'
  | 'LINEA_DUPLICADA'
  | 'EXCEDE_CANTIDAD_DISPONIBLE'

export type ExchangeQuantityDecision =
  | {
      ok: true
      devueltas: Array<{ detalleVentaId: string; cantidad: number }>
      entregadas: Array<{ cantidad: number }>
    }
  | { ok: false; code: ExchangeQuantityViolationCode; message: string }

function fail(code: ExchangeQuantityViolationCode, message: string): ExchangeQuantityDecision {
  return { ok: false, code, message }
}

/**
 * Valida las cantidades de un cambio parcial.
 *
 * Reglas:
 *  - Debe existir al menos una línea DEVUELTO; ENTREGADO es opcional para
 *    permitir una devolución sin sustituto.
 *  - Cada línea DEVUELTO debe referenciar una línea real del detalle original.
 *  - La cantidad de cada línea debe ser un entero > 0.
 *  - No se admite la misma línea DEVUELTO dos veces dentro de la solicitud.
 *  - Lo solicitado por línea, sumado a lo YA cambiado en cambios previos de la
 *    misma venta, no puede superar la cantidad vendida en esa línea.
 *
 * Regla pura: recibe la evidencia ya resuelta (detalle original y acumulado).
 */
export function resolveExchangeQuantityValidation(input: {
  lines: ReadonlyArray<ExchangeQuantityRequestLine>
  originalLines: ReadonlyArray<{ id: string; cantidad: number }>
  /** Acumulado de unidades ya cambiadas por línea del detalle original. */
  alreadyExchangedByDetail: Readonly<Record<string, number>>
}): ExchangeQuantityDecision {
  if (input.lines.length === 0) {
    return fail('SIN_LINEAS', 'El cambio debe incluir al menos una línea.')
  }

  const originalById = new Map(input.originalLines.map((line) => [line.id, line.cantidad]))
  const devueltas: Array<{ detalleVentaId: string; cantidad: number }> = []
  const entregadas: Array<{ cantidad: number }> = []
  const seenReturns = new Set<string>()

  for (const line of input.lines) {
    const cantidad = Number(line.cantidad)
    if (!Number.isInteger(cantidad) || cantidad <= 0) {
      return fail('CANTIDAD_INVALIDA', 'La cantidad de cada línea debe ser un entero mayor a 0.')
    }

    if (line.tipo === 'ENTREGADO') {
      entregadas.push({ cantidad })
      continue
    }

    if (line.tipo !== 'DEVUELTO') {
      return fail('LINEA_INVALIDA', 'El tipo de línea del cambio no es válido.')
    }

    const detalleVentaId = line.detalleVentaId ?? ''
    const originalQty = originalById.get(detalleVentaId)
    if (!detalleVentaId || originalQty === undefined) {
      return fail('LINEA_INVALIDA', 'Una línea devuelta no pertenece a la venta original.')
    }

    if (seenReturns.has(detalleVentaId)) {
      return fail('LINEA_DUPLICADA', 'No repitas la misma línea devuelta dentro del mismo cambio.')
    }
    seenReturns.add(detalleVentaId)

    const yaCambiado = Number(input.alreadyExchangedByDetail[detalleVentaId] ?? 0)
    const disponible = originalQty - yaCambiado
    if (cantidad > disponible) {
      return fail(
        'EXCEDE_CANTIDAD_DISPONIBLE',
        `La cantidad a devolver (${cantidad}) supera lo disponible por cambiar (${disponible}).`,
      )
    }

    devueltas.push({ detalleVentaId, cantidad })
  }

  if (devueltas.length === 0) {
    return fail('SIN_DEVOLUCION', 'El cambio debe incluir al menos un producto devuelto.')
  }
  return { ok: true, devueltas, entregadas }
}

/* -------------------------------------------------------------------------- */
/* Idempotencia (protección contra doble envío)                               */
/* -------------------------------------------------------------------------- */

export type ExchangeFingerprintLine = {
  tipo: ExchangeLineTipo
  detalleVentaId?: string | null
  productoId?: string | null
  cantidad: number
  total: number
}

export type ExchangeFingerprintPayload = {
  ventaOriginalId: string
  motivo: string
  lines: ReadonlyArray<ExchangeFingerprintLine>
}

/**
 * Representación canónica (determinista) del payload de un cambio. Ordena las
 * líneas y redondea importes para que reordenamientos o ruido de punto flotante
 * en un reintento no cambien la huella. No incluye la clave de idempotencia.
 */
export function normalizeExchangeFingerprint(payload: ExchangeFingerprintPayload): string {
  const lines = payload.lines
    .map((line) => ({
      tipo: line.tipo,
      detalleVentaId: line.detalleVentaId ?? null,
      productoId: line.productoId ?? null,
      cantidad: Math.round(Number(line.cantidad) * 1000) / 1000,
      total: roundMoney2(Number(line.total)),
    }))
    .sort((a, b) => {
      if (a.tipo !== b.tipo) return a.tipo.localeCompare(b.tipo)
      const refA = a.detalleVentaId ?? a.productoId ?? ''
      const refB = b.detalleVentaId ?? b.productoId ?? ''
      if (refA !== refB) return refA.localeCompare(refB)
      return a.cantidad - b.cantidad
    })

  return JSON.stringify({
    ventaOriginalId: payload.ventaOriginalId,
    motivo: payload.motivo.trim().replace(/\s+/g, ' '),
    lines,
  })
}

/** Huella SHA-256 (hex, 64 caracteres) del payload normalizado del cambio. */
export function buildExchangeFingerprint(payload: ExchangeFingerprintPayload): string {
  return createHash('sha256').update(normalizeExchangeFingerprint(payload), 'utf8').digest('hex')
}

export type ExchangeIdempotencyDecision =
  | { action: 'PROCEED' }
  | { action: 'REPLAY' }
  | { action: 'CONFLICT'; status: 409; code: typeof EXCHANGE_IDEMPOTENCY_CONFLICT_CODE }

/**
 * Decide qué hacer ante una nueva solicitud de cambio con `idempotencyKey`:
 *   - `PROCEED`: no existe un cambio con esa clave -> registrar normalmente.
 *   - `REPLAY`: ya existe un cambio con la misma clave, MISMO usuario, misma
 *     sucursal y misma huella -> devolver el cambio ya creado sin repetir
 *     efectos (ni dinero, ni inventario).
 *   - `CONFLICT` (409): cualquier otro caso (otro usuario, otra sucursal, otra
 *     huella o sin huella). No altera el cambio existente.
 *
 * Regla pura: no consulta ni modifica la base de datos.
 */
export function resolveExchangeIdempotencyDecision(input: {
  existing: {
    fingerprint: string | null
    sucursalId: string
    usuarioId: string
  } | null
  incomingFingerprint: string
  userId: string
  branchId: string
}): ExchangeIdempotencyDecision {
  if (!input.existing) {
    return { action: 'PROCEED' }
  }

  const sameUser = input.existing.usuarioId === input.userId
  const sameBranch = input.existing.sucursalId === input.branchId
  const sameFingerprint =
    input.existing.fingerprint !== null && input.existing.fingerprint === input.incomingFingerprint

  if (sameUser && sameBranch && sameFingerprint) {
    return { action: 'REPLAY' }
  }

  return { action: 'CONFLICT', status: 409, code: EXCHANGE_IDEMPOTENCY_CONFLICT_CODE }
}
