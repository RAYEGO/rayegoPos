/**
 * Reglas puras de gestión de cajas físicas (`Caja`).
 *
 * Este módulo NO importa Prisma ni toca la base de datos: solo normaliza y
 * valida los datos de entrada, resuelve los cambios de estado y decide qué caja
 * física se usa al abrir una apertura. Se prueba con `node:test` sin conexión.
 *
 * Distinción funcional: una caja física (`Caja`) puede tener muchas aperturas
 * históricas (`AperturaCaja`). Estos helpers nunca tocan las aperturas; solo
 * describen reglas de la estructura de cajas.
 */

/** Límites alineados con las columnas `VARCHAR` del modelo `Caja`. */
export const CASH_REGISTER_CODE_MAX_LENGTH = 30
export const CASH_REGISTER_NAME_MAX_LENGTH = 120
export const CASH_REGISTER_DESCRIPTION_MAX_LENGTH = 255

/** Correlativo por sucursal; incluye cajas inactivas/eliminadas para no reutilizar códigos. */
export function nextCashRegisterCode(codes: readonly string[], branchCode = ''): string {
  let highest = 0n
  for (const code of codes) {
    const match = /^(?:.*-)?CAJA-(\d+)$/i.exec(code.trim())
    if (match) {
      const number = BigInt(match[1])
      if (number > highest) highest = number
    }
  }
  const prefix = branchCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '')
  const next = `${prefix ? `${prefix}-` : ''}CAJA-${String(highest + 1n).padStart(3, '0')}`
  if (next.length > CASH_REGISTER_CODE_MAX_LENGTH) throw new Error('Se agotó la numeración de cajas de esta sucursal.')
  return next
}

/**
 * Código permitido: letras (sin acentos), dígitos, espacio, guion, punto y
 * guion bajo. Debe empezar por letra o número para evitar códigos ambiguos.
 */
const CASH_REGISTER_CODE_PATTERN = /^[A-Z0-9][A-Z0-9 ._-]*$/

export type CashRegisterEstado = 'ACTIVA' | 'INACTIVA'

/** Normaliza el código: recorta, colapsa espacios internos y pasa a mayúsculas. */
export function normalizeCashRegisterCode(raw: string): string {
  return (raw ?? '').trim().replace(/\s+/g, ' ').toUpperCase()
}

/** Normaliza el nombre: recorta y colapsa espacios internos. */
export function normalizeCashRegisterName(raw: string): string {
  return (raw ?? '').trim().replace(/\s+/g, ' ')
}

/** Normaliza la descripción opcional: vacía se convierte en `null`. */
export function normalizeCashRegisterDescription(
  raw: string | null | undefined,
): string | null {
  const value = (raw ?? '').trim().replace(/\s+/g, ' ')
  return value ? value : null
}

export type CashRegisterInput = {
  codigo: string
  nombre: string
  descripcion?: string | null
}

export type CashRegisterNormalizedInput = {
  codigo: string
  nombre: string
  descripcion: string | null
}

export type CashRegisterValidationResult =
  | { ok: true; value: CashRegisterNormalizedInput }
  | { ok: false; errors: string[] }

/**
 * Valida y normaliza la entrada de una caja física. La unicidad del código por
 * sucursal NO se comprueba aquí (requiere la lista de códigos existentes): ver
 * `isDuplicateCashRegisterCode`.
 */
export function validateCashRegisterInput(
  input: CashRegisterInput,
): CashRegisterValidationResult {
  const codigo = normalizeCashRegisterCode(input.codigo ?? '')
  const nombre = normalizeCashRegisterName(input.nombre ?? '')
  const descripcion = normalizeCashRegisterDescription(input.descripcion)
  const errors: string[] = []

  if (!codigo) {
    errors.push('El código es obligatorio.')
  } else if (codigo.length > CASH_REGISTER_CODE_MAX_LENGTH) {
    errors.push(
      `El código no puede superar ${CASH_REGISTER_CODE_MAX_LENGTH} caracteres.`,
    )
  } else if (!CASH_REGISTER_CODE_PATTERN.test(codigo)) {
    errors.push(
      'El código solo admite letras, números, espacio, guion, punto y guion bajo, y debe empezar por letra o número.',
    )
  }

  if (!nombre) {
    errors.push('El nombre es obligatorio.')
  } else if (nombre.length > CASH_REGISTER_NAME_MAX_LENGTH) {
    errors.push(
      `El nombre no puede superar ${CASH_REGISTER_NAME_MAX_LENGTH} caracteres.`,
    )
  }

  if (descripcion && descripcion.length > CASH_REGISTER_DESCRIPTION_MAX_LENGTH) {
    errors.push(
      `La descripción no puede superar ${CASH_REGISTER_DESCRIPTION_MAX_LENGTH} caracteres.`,
    )
  }

  if (errors.length > 0) {
    return { ok: false, errors }
  }
  return { ok: true, value: { codigo, nombre, descripcion } }
}

/**
 * ¿El código ya existe en la sucursal? La comparación es normalizada (recorte,
 * espacios colapsados y mayúsculas) para que «caja 01» y «CAJA 01» se traten
 * como el mismo código. `ignoreId` permite excluir la propia caja al editar.
 */
export function isDuplicateCashRegisterCode(
  codigo: string,
  existing: readonly { id: string; codigo: string }[],
  ignoreId?: string,
): boolean {
  const target = normalizeCashRegisterCode(codigo)
  if (!target) return false
  return existing.some(
    (row) => row.id !== ignoreId && normalizeCashRegisterCode(row.codigo) === target,
  )
}

export type CashRegisterStatusDecision =
  | { ok: true; estado: CashRegisterEstado; cambiado: boolean }
  | { ok: false; reason: 'APERTURA_ACTIVA'; message: string }

/**
 * Reglas de activación/desactivación:
 * - Repetir el estado actual es un no-op (no rompe ninguna apertura).
 * - Desactivar una caja con una apertura activa se bloquea: hay que cerrarla
 *   primero. Activar siempre es válido.
 */
export function resolveCashRegisterStatusChange(input: {
  estadoActual: CashRegisterEstado
  estadoDeseado: CashRegisterEstado
  tieneAperturaActiva: boolean
}): CashRegisterStatusDecision {
  if (input.estadoActual === input.estadoDeseado) {
    return { ok: true, estado: input.estadoDeseado, cambiado: false }
  }

  if (input.estadoDeseado === 'INACTIVA' && input.tieneAperturaActiva) {
    return {
      ok: false,
      reason: 'APERTURA_ACTIVA',
      message:
        'No se puede desactivar la caja porque tiene una apertura activa. Cierra la apertura antes de desactivarla.',
    }
  }

  return { ok: true, estado: input.estadoDeseado, cambiado: true }
}

/**
 * ¿La caja física puede recibir una NUEVA apertura?
 *
 * Solo una caja ACTIVA y sin ninguna apertura abierta (`aperturasActivas === 0`)
 * acepta una apertura nueva. La disponibilidad es POR CAJA FÍSICA: una apertura
 * abierta en una caja no impide abrir otra caja libre de la misma sucursal.
 *
 * Regla pura: no consulta la base de datos ni modifica estados.
 */
export function isCashRegisterAvailableForOpening(input: {
  estado: CashRegisterEstado
  aperturasActivas: number
}): boolean {
  return input.estado === 'ACTIVA' && input.aperturasActivas <= 0
}

/** Filtra, de una lista de cajas físicas, las que pueden recibir una apertura nueva. */
export function filterCashRegistersAvailableForOpening<
  T extends { estado: CashRegisterEstado; aperturasActivas: number },
>(registers: readonly T[]): T[] {
  return registers.filter((register) => isCashRegisterAvailableForOpening(register))
}

export type CashRegisterSelectionReason =
  | 'NONE_AVAILABLE'
  | 'SELECTION_REQUIRED'
  | 'NOT_FOUND_OR_INACTIVE'

export type CashRegisterSelectionDecision =
  | { ok: true; registerId: string; autoSelected: boolean }
  | { ok: false; reason: CashRegisterSelectionReason; message: string }

/**
 * Resuelve qué caja física se abre:
 * - Si se solicitó una caja explícita, debe existir y estar ACTIVA.
 * - Sin selección explícita: con una sola caja activa se usa esa (sin
 *   ambigüedad); con ninguna se informa `NONE_AVAILABLE`; con varias se exige
 *   una selección explícita para no elegir silenciosamente la primera ni
 *   reutilizar «Caja Principal».
 */
export function resolveOpeningCashRegisterSelection(input: {
  requestedRegisterId?: string | null
  activeRegisters: readonly { id: string }[]
}): CashRegisterSelectionDecision {
  const requested = (input.requestedRegisterId ?? '').trim()
  const active = input.activeRegisters

  if (requested) {
    const match = active.find((register) => register.id === requested)
    if (!match) {
      return {
        ok: false,
        reason: 'NOT_FOUND_OR_INACTIVE',
        message:
          'La caja seleccionada no existe o está inactiva en esta sucursal. Elige una caja activa.',
      }
    }
    return { ok: true, registerId: match.id, autoSelected: false }
  }

  if (active.length === 0) {
    return {
      ok: false,
      reason: 'NONE_AVAILABLE',
      message:
        'No hay cajas activas en esta sucursal. Crea o activa una caja antes de abrir.',
    }
  }

  if (active.length === 1) {
    return { ok: true, registerId: active[0].id, autoSelected: true }
  }

  return {
    ok: false,
    reason: 'SELECTION_REQUIRED',
    message:
      'Esta sucursal tiene varias cajas activas. Selecciona explícitamente la caja que vas a abrir.',
  }
}

export type CashRegisterAperturaEstado = 'ABIERTA' | 'CERRADA' | 'ANULADA'

export type TurnStartIneligibleReason =
  | 'APERTURA_NO_ABIERTA'
  | 'CAJA_INACTIVA'
  | 'TURNO_ACTIVO_AJENO'
  | 'TURNO_ACTIVO_PROPIO'

export type TurnStartEligibilityDecision =
  | { eligible: true }
  | { eligible: false; reason: TurnStartIneligibleReason; message: string }

/**
 * ¿Se puede iniciar un turno en esta caja física?
 *
 * Un turno solo puede iniciarse sobre una caja física con apertura ABIERTA,
 * activa y sin otro turno activo. Si la apertura está abierta pero el turno
 * anterior ya finalizó (o quedó pendiente de validación), el siguiente turno
 * SÍ puede iniciarse: la continuidad del efectivo se resuelve con la
 * declaración inicial obligatoria del entrante.
 *
 * Es una regla pura: no consulta la base de datos ni modifica estados.
 */
export function resolveTurnStartEligibility(input: {
  aperturaEstado: CashRegisterAperturaEstado
  cajaActiva: boolean
  /** Usuario del turno ACTIVO en esa apertura, o `null` si no hay ninguno. */
  turnoActivoUsuarioId: string | null
  requestingUserId: string
}): TurnStartEligibilityDecision {
  if (input.aperturaEstado !== 'ABIERTA') {
    return {
      eligible: false,
      reason: 'APERTURA_NO_ABIERTA',
      message: 'La caja física no tiene una apertura abierta.',
    }
  }
  if (!input.cajaActiva) {
    return {
      eligible: false,
      reason: 'CAJA_INACTIVA',
      message: 'La caja física está inactiva.',
    }
  }
  if (input.turnoActivoUsuarioId) {
    if (input.turnoActivoUsuarioId === input.requestingUserId) {
      return {
        eligible: false,
        reason: 'TURNO_ACTIVO_PROPIO',
        message: 'Ya tienes un turno activo en esta caja física.',
      }
    }
    return {
      eligible: false,
      reason: 'TURNO_ACTIVO_AJENO',
      message: 'Otro cajero tiene un turno activo en esta caja física.',
    }
  }
  return { eligible: true }
}

export type TurnAperturaSelectionReason =
  | 'NONE_ELIGIBLE'
  | 'SELECTION_REQUIRED'
  | 'NOT_FOUND_OR_NOT_ELIGIBLE'

export type TurnAperturaSelectionDecision =
  | { ok: true; aperturaCajaId: string; autoSelected: boolean }
  | { ok: false; reason: TurnAperturaSelectionReason; message: string }

/**
 * Resuelve sobre qué apertura (caja física) se inicia el turno:
 * - Si se solicitó una apertura explícita, debe estar entre las elegibles.
 * - Sin selección explícita: con una sola apertura elegible se usa esa; con
 *   ninguna se informa `NONE_ELIGIBLE`; con varias se exige una selección
 *   explícita para no elegir silenciosamente la primera caja física.
 */
export function resolveTurnAperturaSelection(input: {
  requestedAperturaId?: string | null
  eligibleAperturas: readonly { id: string }[]
}): TurnAperturaSelectionDecision {
  const requested = (input.requestedAperturaId ?? '').trim()
  const eligible = input.eligibleAperturas

  if (requested) {
    const match = eligible.find((apertura) => apertura.id === requested)
    if (!match) {
      return {
        ok: false,
        reason: 'NOT_FOUND_OR_NOT_ELIGIBLE',
        message:
          'La caja física seleccionada no tiene una apertura abierta disponible o ya tiene un turno activo. Elige otra caja.',
      }
    }
    return { ok: true, aperturaCajaId: match.id, autoSelected: false }
  }

  if (eligible.length === 0) {
    return {
      ok: false,
      reason: 'NONE_ELIGIBLE',
      message:
        'No hay ninguna caja física lista para iniciar turno. Abre una caja o espera a que se libere el turno en curso.',
    }
  }

  if (eligible.length === 1) {
    return { ok: true, aperturaCajaId: eligible[0].id, autoSelected: true }
  }

  return {
    ok: false,
    reason: 'SELECTION_REQUIRED',
    message:
      'Hay varias cajas físicas con apertura abierta. Selecciona explícitamente en cuál inicias el turno.',
  }
}
