/**
 * Reglas puras del flujo de apertura/turno de caja y de emisión de ventas.
 *
 * Este módulo NO importa Prisma ni accede a base de datos: recibe datos ya
 * resueltos y devuelve decisiones deterministas, de modo que pueda probarse con
 * `node:test` sin conexión alguna. Las decisiones se aplican después en los
 * servicios (`cashier.service`, `sales.service`) y en los guards de `auth`.
 */

import type { AuthRole } from '../modules/auth/auth.types.js'

/** Tolerancia monetaria, consistente con el resto del módulo de caja. */
function roundMoney2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100
}

export type SaleTurnRequirementDecision =
  | { allowed: true }
  | { allowed: false; code: 'VENTA_SIN_TURNO_ACTIVO'; message: string }

/**
 * Emitir una venta exige un turno de caja ACTIVO del usuario autenticado.
 *
 * No existe ninguna autorización para vender sin turno: la política aplica a
 * todos los roles. El cajero debe abrir la caja o iniciar su turno en la
 * pantalla Caja. El control efectivo vive en el servidor (punto de emisión);
 * deshabilitar botones en el frontend no basta.
 */
export function resolveSaleTurnRequirement(input: {
  hasActiveTurn: boolean
}): SaleTurnRequirementDecision {
  if (input.hasActiveTurn) return { allowed: true }
  return {
    allowed: false,
    code: 'VENTA_SIN_TURNO_ACTIVO',
    message: 'Debes iniciar tu turno de caja en la pantalla Caja antes de emitir ventas.',
  }
}

export type CashMovementTurnRequirementDecision =
  | { allowed: true }
  | { allowed: false; code: 'MOVIMIENTO_SIN_TURNO_ACTIVO'; message: string }

/**
 * Registrar un movimiento de caja exige un turno de caja ACTIVO del usuario
 * autenticado EN LA MISMA apertura.
 *
 * Ser quien abrió físicamente la caja ya no basta: al finalizar su turno (de
 * forma normal o excepcional por un ADMIN/SUPERVISOR) el cajero queda sin turno
 * y no puede seguir operando la caja. El permiso `caja.manage` por sí solo no
 * habilita el alta de movimientos. El control efectivo vive en el servidor;
 * ocultar o deshabilitar el botón en el frontend no basta.
 */
export function resolveCashMovementTurnRequirement(input: {
  hasActiveTurn: boolean
}): CashMovementTurnRequirementDecision {
  if (input.hasActiveTurn) return { allowed: true }
  return {
    allowed: false,
    code: 'MOVIMIENTO_SIN_TURNO_ACTIVO',
    message:
      'Debes tener un turno de caja activo en esta apertura para registrar movimientos.',
  }
}

export type OpeningInitialTurnDecision =
  | { ok: true; turnoMontoRecibido: number }
  | { ok: false; code: 'CAJA_YA_ABIERTA'; message: string }

/**
 * Al abrir una caja física cerrada, la apertura y el primer turno del cajero se
 * crean en una sola operación lógica: el turno arranca con el mismo efectivo
 * inicial que el cajero declara al abrir. Si la caja física ya tiene una
 * apertura abierta, se bloquea para no generar una segunda apertura/turno
 * simultáneo sobre la misma caja.
 */
export function resolveOpeningInitialTurnDecision(input: {
  registerAlreadyOpen: boolean
  openingAmount: number
}): OpeningInitialTurnDecision {
  if (input.registerAlreadyOpen) {
    return {
      ok: false,
      code: 'CAJA_YA_ABIERTA',
      message:
        'La caja física ya tiene una apertura abierta. Cierra esa apertura o elige otra caja física.',
    }
  }
  return { ok: true, turnoMontoRecibido: roundMoney2(input.openingAmount) }
}

const ROLES_CIERRE_CAJA_BOTICA: ReadonlySet<AuthRole> = new Set<AuthRole>([
  'ADMIN',
  'ADMIN_EMPRESA',
  'ADMIN_POS',
  'ADMIN_BOTICA',
  'SUPERVISOR',
  'SUPERVISOR_BOTICA',
])

const ROLES_CIERRE_CAJA_ST: ReadonlySet<AuthRole> = new Set<AuthRole>([
  'ADMIN',
  'ADMIN_EMPRESA',
  'ADMIN_POS',
  'ADMIN_SERVICIO_TECNICO',
  'SUPERVISOR',
  'SUPERVISOR_ST',
])

function resolveRolesAutorizados(input: {
  companyTypeCode: string | null
}): ReadonlySet<AuthRole> {
  return input.companyTypeCode === 'SERVICIO_TECNICO'
    ? ROLES_CIERRE_CAJA_ST
    : ROLES_CIERRE_CAJA_BOTICA
}

/**
 * ¿El usuario puede cerrar FÍSICAMENTE la apertura de caja? Es una decisión
 * exclusiva de ADMIN/SUPERVISOR autorizado del vertical. Finalizar un turno no
 * cierra la apertura física: solo esta acción lo hace.
 *
 * Predicado puro (sin acceso a datos) que conserva la política actual de roles.
 */
export function canCloseCashDrawerWithRoles(input: {
  roles: readonly AuthRole[]
  companyTypeCode: string | null
}): boolean {
  const permitidos = resolveRolesAutorizados(input)
  return input.roles.some((role) => permitidos.has(role))
}

/**
 * ¿El usuario puede validar turnos de caja? Aplica la misma política de roles
 * que el cierre físico (ADMIN/SUPERVISOR autorizado del vertical).
 *
 * Predicado puro (sin acceso a datos) que conserva la política actual de roles.
 */
export function canValidateCashTurnsWithRoles(input: {
  roles: readonly AuthRole[]
  companyTypeCode: string | null
}): boolean {
  const permitidos = resolveRolesAutorizados(input)
  return input.roles.some((role) => permitidos.has(role))
}

/**
 * ¿El usuario puede ANULAR una venta? Es una acción de SUPERVISIÓN: solo un
 * ADMIN/SUPERVISOR autorizado del vertical. El CAJERO conserva `ventas.manage`
 * para emitir, pero NO anula ventas. Se reutiliza la misma política vertical que
 * el cierre/validación de caja para no crear una comprobación de rol global que
 * ignore el tipo de empresa.
 *
 * El alcance de empresa/sucursal de la venta NO se decide aquí: ver
 * `resolveSaleCancelScope`. Predicado puro (sin acceso a datos).
 */
export function canCancelSaleWithRoles(input: {
  roles: readonly AuthRole[]
  companyTypeCode: string | null
}): boolean {
  const permitidos = resolveRolesAutorizados(input)
  return input.roles.some((role) => permitidos.has(role))
}

export type SaleCancelScopeDecision =
  | { allowed: true }
  | { allowed: false; code: 'VENTA_FUERA_DE_ALCANCE' }

/**
 * ¿La venta objetivo cae dentro del alcance autorizado del usuario?
 *
 * La venta debe pertenecer a la MISMA sucursal activa de la sesión. Como esa
 * sucursal ya fue validada contra la empresa activa (`requireBranchAuthContext`
 * exige `branch.empresaId === companyId`), exigir la misma sucursal garantiza
 * también el alcance de empresa: una venta de otra empresa siempre pertenece a
 * otra sucursal. Así nunca se anula una venta de otra empresa/sucursal aunque se
 * conozca su UUID.
 *
 * Regla pura (sin acceso a datos).
 */
export function resolveSaleCancelScope(input: {
  saleSucursalId: string | null
  authBranchId: string
}): SaleCancelScopeDecision {
  if (input.saleSucursalId && input.saleSucursalId === input.authBranchId) {
    return { allowed: true }
  }
  return { allowed: false, code: 'VENTA_FUERA_DE_ALCANCE' }
}

/** Longitud máxima del motivo de anulación (coherente con las observaciones de venta). */
export const SALE_CANCEL_REASON_MAX_LENGTH = 255

export type SaleCancelReasonValidation =
  | { ok: true; motivo: string }
  | {
      ok: false
      code: 'MOTIVO_ANULACION_REQUERIDO' | 'MOTIVO_ANULACION_EXCEDE_LONGITUD'
      message: string
    }

/**
 * Anular una venta exige un motivo no vacío. Se normaliza (se recortan los
 * extremos y se colapsan los espacios internos) y se valida la longitud. Regla
 * pura: no accede a base de datos.
 */
export function validateSaleCancelReason(
  raw: string | null | undefined,
): SaleCancelReasonValidation {
  const motivo = (raw ?? '').trim().replace(/\s+/g, ' ')
  if (!motivo) {
    return {
      ok: false,
      code: 'MOTIVO_ANULACION_REQUERIDO',
      message: 'Debes indicar el motivo de la anulación de la venta.',
    }
  }
  if (motivo.length > SALE_CANCEL_REASON_MAX_LENGTH) {
    return {
      ok: false,
      code: 'MOTIVO_ANULACION_EXCEDE_LONGITUD',
      message: `El motivo de la anulación no puede superar ${SALE_CANCEL_REASON_MAX_LENGTH} caracteres.`,
    }
  }
  return { ok: true, motivo }
}

export type SaleCancellationAuditInput = {
  saleId: string
  usuarioId: string
  empresaId: string
  sucursalId: string
  estadoAnterior: string
  estadoNuevo: string
  motivo: string
  direccionIp: string | null
  userAgent: string | null
}

/**
 * Construye el registro de auditoría de una anulación de venta: actor, venta,
 * sucursal/empresa, estado anterior y nuevo, y motivo. El identificador de la
 * acción es el `id` de la propia fila de auditoría (lo asigna la base de datos);
 * la fecha/hora se fija al ejecutar (`fechaEvento`). No incluye datos personales
 * del cliente. Regla pura: devuelve el contenido del evento, sin persistirlo.
 */
export function buildSaleCancellationAudit(input: SaleCancellationAuditInput) {
  return {
    usuarioId: input.usuarioId,
    tabla: 'venta',
    registroId: input.saleId,
    accion: 'ANULAR' as const,
    valorAnterior: { estado: input.estadoAnterior },
    valorNuevo: {
      estado: input.estadoNuevo,
      motivo: input.motivo,
      empresaId: input.empresaId,
      sucursalId: input.sucursalId,
    },
    direccionIp: input.direccionIp,
    userAgent: input.userAgent,
    createdById: input.usuarioId,
    updatedById: input.usuarioId,
  }
}

export type SaleAttributionInput = {
  /** Turno ACTIVO resuelto por el SERVIDOR (nunca por el cliente). */
  turn: { id: string; aperturaCajaId: string }
  /**
   * IDs que el cliente pudiera enviar en el body. Se aceptan SOLO para
   * documentar y probar que se ignoran por completo: la atribución se toma
   * siempre del turno activo resuelto en el servidor.
   */
  clientTurnoCajaId?: string | null
  clientAperturaCajaId?: string | null
}

/**
 * Atribuye la venta al turno y a la apertura en que se emite.
 *
 * La atribución se deriva EXCLUSIVAMENTE del turno activo resuelto por el
 * servidor; cualquier `turnoCajaId`/`aperturaCajaId` enviado por el cliente se
 * ignora. Al no depender de los pagos ni de `MovimientoCaja`, aplica también a
 * las ventas a crédito SIN pagos. El requisito de turno activo se controla
 * antes con `resolveSaleTurnRequirement`. Regla pura (sin acceso a datos).
 */
export function resolveSaleAttribution(
  input: SaleAttributionInput,
): { turnoCajaId: string; aperturaCajaId: string } {
  return {
    turnoCajaId: input.turn.id,
    aperturaCajaId: input.turn.aperturaCajaId,
  }
}

export type HistoricalSaleAttribution =
  | { ok: true; turnoCajaId: string; aperturaCajaId: string }
  | {
      ok: false
      reason: 'SIN_EVIDENCIA' | 'EVIDENCIA_INCOMPLETA' | 'EVIDENCIA_CONTRADICTORIA'
    }

/**
 * Decide la atribución de una venta HISTÓRICA a partir de la evidencia dejada
 * por los movimientos de caja asociados a sus pagos.
 *
 * Solo asigna cuando la evidencia es COMPLETA y UNÍVOCA:
 *   - hay al menos un movimiento asociado;
 *   - TODOS los movimientos tienen turno y apertura no nulos (un solo
 *     movimiento incompleto invalida la atribución; no se ignora en silencio);
 *   - todos apuntan a un único turno y a una única apertura.
 *
 * Si no hay evidencia (ventas a crédito sin pagos, registros previos sin
 * `turno_caja_id`) o si hay asociaciones contradictorias, la venta se conserva
 * sin vínculo (NULL). Es la misma regla que aplica el backfill de la migración
 * `20261104120000_add_venta_turno_apertura` (que además valida la coherencia
 * turno↔apertura contra `turnos_caja`, extremo que aquí no aplica por no tener
 * esa tabla). Regla pura (sin acceso a datos).
 */
export function resolveHistoricalSaleAttribution(input: {
  movements: ReadonlyArray<{ turnoCajaId: string | null; aperturaCajaId: string | null }>
}): HistoricalSaleAttribution {
  if (input.movements.length === 0) {
    return { ok: false, reason: 'SIN_EVIDENCIA' }
  }

  const turnos = new Set<string>()
  const aperturas = new Set<string>()

  for (const movement of input.movements) {
    // Un único movimiento sin turno o sin apertura invalida TODA la atribución:
    // no se descarta en silencio, para que el conteo de valores distintos no
    // "cuele" una pareja cuando en realidad falta evidencia.
    if (!movement.turnoCajaId || !movement.aperturaCajaId) {
      return { ok: false, reason: 'EVIDENCIA_INCOMPLETA' }
    }
    turnos.add(movement.turnoCajaId)
    aperturas.add(movement.aperturaCajaId)
  }

  if (turnos.size > 1 || aperturas.size > 1) {
    return { ok: false, reason: 'EVIDENCIA_CONTRADICTORIA' }
  }

  return {
    ok: true,
    turnoCajaId: [...turnos][0],
    aperturaCajaId: [...aperturas][0],
  }
}
