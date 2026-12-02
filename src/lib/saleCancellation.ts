/**
 * Reglas puras de la INTERFAZ de anulación de ventas (frontend).
 *
 * Espejo de las reglas del servidor (`server/src/lib/cashFlowRules.ts`:
 * `canCancelSaleWithRoles` y `validateSaleCancelReason`) para decidir qué
 * muestra la UI ANTES de llamar a la API y para traducir los errores de la API
 * a un mensaje claro. No accede a red ni a base de datos, por lo que puede
 * probarse con `node:test` sin conexión.
 *
 * El servidor sigue siendo la autoridad: aquí solo se oculta la acción a quien
 * no corresponde y se evita enviar un motivo inválido. Ocultar la acción en el
 * frontend no sustituye la comprobación del backend.
 */

import type { AuthRole } from '@/types/auth'
import type { SaleStatus } from '@/types/sales'

const ROLES_ANULACION_VENTA_BOTICA: ReadonlySet<AuthRole> = new Set<AuthRole>([
  'ADMIN',
  'ADMIN_EMPRESA',
  'ADMIN_POS',
  'ADMIN_BOTICA',
  'SUPERVISOR',
  'SUPERVISOR_BOTICA',
])

const ROLES_ANULACION_VENTA_ST: ReadonlySet<AuthRole> = new Set<AuthRole>([
  'ADMIN',
  'ADMIN_EMPRESA',
  'ADMIN_POS',
  'ADMIN_SERVICIO_TECNICO',
  'SUPERVISOR',
  'SUPERVISOR_ST',
])

function resolveAllowedCancelRoles(companyTypeCode: string | null): ReadonlySet<AuthRole> {
  return companyTypeCode === 'SERVICIO_TECNICO'
    ? ROLES_ANULACION_VENTA_ST
    : ROLES_ANULACION_VENTA_BOTICA
}

/**
 * ¿El usuario puede ANULAR una venta? Es una acción de supervisión: solo un
 * ADMIN/SUPERVISOR autorizado del vertical. El CAJERO conserva `ventas.manage`
 * para emitir, pero NO anula ventas. Mismo predicado que el servidor.
 */
export function canCancelSaleWithRoles(input: {
  roles: readonly AuthRole[]
  companyTypeCode: string | null
}): boolean {
  const allowed = resolveAllowedCancelRoles(input.companyTypeCode)
  return input.roles.some((role) => allowed.has(role))
}

/**
 * ¿La venta admite anulación según su estado? Una venta ya ANULADA no se puede
 * volver a anular. El servidor es quien rechaza definitivamente el resto de
 * casos; esta comprobación solo evita ofrecer una acción imposible.
 */
export function isSaleCancellableStatus(status: SaleStatus): boolean {
  return status !== 'ANULADA'
}

/** ¿Debe mostrarse la acción «Anular venta» para esta venta y este usuario? */
export function canShowSaleCancelAction(input: {
  roles: readonly AuthRole[]
  companyTypeCode: string | null
  status: SaleStatus
  hasActiveProcess?: boolean
}): boolean {
  return (
    canCancelSaleWithRoles({ roles: input.roles, companyTypeCode: input.companyTypeCode }) &&
    isSaleCancellableStatus(input.status) &&
    !input.hasActiveProcess
  )
}

/** Longitud máxima del motivo de anulación, coherente con el servidor y las observaciones. */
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
 * extremos y se colapsan los espacios internos) y se valida la longitud.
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

export type SaleCancelSubmitDecision =
  | { allowed: true; motivo: string }
  | {
      allowed: false
      reason: 'NO_AUTORIZADO' | 'EN_CURSO' | 'MOTIVO_INVALIDO'
      message: string
    }

/**
 * Decide si la confirmación del diálogo puede disparar la anulación. Reúne, en
 * un único punto puro, los tres bloqueos exigidos: usuario no autorizado (el
 * CAJERO nunca debe invocar la acción), solicitud ya en curso (evita el doble
 * envío) y motivo inválido (la confirmación exige un motivo no vacío).
 */
export function resolveSaleCancelSubmit(input: {
  canCancel: boolean
  isCancelling: boolean
  reason: string | null | undefined
}): SaleCancelSubmitDecision {
  if (!input.canCancel) {
    return {
      allowed: false,
      reason: 'NO_AUTORIZADO',
      message: 'No tienes permisos para anular ventas.',
    }
  }
  if (input.isCancelling) {
    return {
      allowed: false,
      reason: 'EN_CURSO',
      message: 'La anulación de la venta ya está en proceso.',
    }
  }
  const validation = validateSaleCancelReason(input.reason)
  if (!validation.ok) {
    return { allowed: false, reason: 'MOTIVO_INVALIDO', message: validation.message }
  }
  return { allowed: true, motivo: validation.motivo }
}

const GENERIC_CANCEL_ERROR = 'No fue posible anular la venta. Intenta nuevamente.'

/**
 * Traduce el error de la API (o de red) a un mensaje claro para el usuario.
 * Cubre los casos exigidos: falta de permiso, venta fuera de alcance, estado no
 * anulable y motivo inválido. Se prefiere el mensaje del servidor cuando existe
 * y es suficientemente explícito; para «no encontrada/fuera de alcance» se usa
 * un mensaje propio, ya que el servidor responde deliberadamente de forma neutra.
 *
 * Acepta `unknown` para poder recibir directamente el error capturado, sin
 * acoplarse a las clases `ApiError`/`ApiNetworkError`.
 */
export function resolveSaleCancelErrorMessage(error: unknown): string {
  if (!error || typeof error !== 'object') return GENERIC_CANCEL_ERROR

  const source = error as { status?: unknown; code?: unknown; message?: unknown }
  const message = typeof source.message === 'string' ? source.message.trim() : ''
  const code = typeof source.code === 'string' ? source.code : undefined
  const status = typeof source.status === 'number' ? source.status : undefined

  if (
    code === 'ANULACION_VENTA_NO_AUTORIZADA' ||
    code === 'ANULACION_VENTA_SOLO_ROL_EMPRESA' ||
    status === 403
  ) {
    return (
      message ||
      'No tienes permisos para anular ventas. Contacta a tu Administrador o Supervisor.'
    )
  }

  if (code === 'VENTA_FUERA_DE_ALCANCE' || status === 404) {
    return 'La venta no está dentro de tu alcance autorizado o ya no está disponible.'
  }

  if (
    code === 'MOTIVO_ANULACION_REQUERIDO' ||
    code === 'MOTIVO_ANULACION_EXCEDE_LONGITUD'
  ) {
    return message || 'El motivo de la anulación no es válido.'
  }

  return message || GENERIC_CANCEL_ERROR
}
