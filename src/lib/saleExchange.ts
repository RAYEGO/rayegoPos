/**
 * Reglas puras de la INTERFAZ del CAMBIO DE PRODUCTOS (frontend).
 *
 * Espejo de las reglas del servidor (`server/src/lib/saleExchangeRules.ts`) para
 * decidir qué muestra la UI ANTES de llamar a la API y para traducir los errores
 * de la API a un mensaje claro. No accede a red ni a base de datos, por lo que
 * puede probarse con `node:test` sin conexión.
 *
 * El servidor sigue siendo la autoridad: aquí solo se oculta la acción a quien
 * no corresponde y se evita enviar un cambio inválido. Ocultar la acción en el
 * frontend NO sustituye la comprobación del backend.
 */

import type { AuthRole } from '@/types/auth'
import type { SaleStatus } from '@/types/sales'

/**
 * A diferencia de la anulación (exclusiva de supervisión), el cambio de
 * productos es una operación de MOSTRADOR: el CAJERO puede completarlo. Se
 * incluyen también los roles de supervisión del vertical.
 */
const ROLES_CAMBIO_BOTICA: ReadonlySet<AuthRole> = new Set<AuthRole>([
  'ADMIN',
  'ADMIN_EMPRESA',
  'ADMIN_POS',
  'ADMIN_BOTICA',
  'SUPERVISOR',
  'SUPERVISOR_BOTICA',
  'CAJERO',
  'CAJERO_BOTICA',
])

const ROLES_CAMBIO_ST: ReadonlySet<AuthRole> = new Set<AuthRole>([
  'ADMIN',
  'ADMIN_EMPRESA',
  'ADMIN_POS',
  'ADMIN_SERVICIO_TECNICO',
  'SUPERVISOR',
  'SUPERVISOR_ST',
  'CAJERO',
  'CAJERO_ST',
])

function resolveAllowedExchangeRoles(companyTypeCode: string | null): ReadonlySet<AuthRole> {
  return companyTypeCode === 'SERVICIO_TECNICO' ? ROLES_CAMBIO_ST : ROLES_CAMBIO_BOTICA
}

/** ¿El usuario puede registrar un cambio de productos? */
export function canExchangeSaleWithRoles(input: {
  roles: readonly AuthRole[]
  companyTypeCode: string | null
}): boolean {
  const allowed = resolveAllowedExchangeRoles(input.companyTypeCode)
  return input.roles.some((role) => allowed.has(role))
}

/**
 * ¿Debe mostrarse la acción «Cambiar productos»? Requiere rol habilitado y que
 * la venta NO esté anulada (una venta anulada no se puede cambiar).
 */
export function canShowSaleExchangeAction(input: {
  roles: readonly AuthRole[]
  companyTypeCode: string | null
  status: SaleStatus
  hasPendingReturn?: boolean
}): boolean {
  return (
    canExchangeSaleWithRoles({ roles: input.roles, companyTypeCode: input.companyTypeCode }) &&
    input.status !== 'ANULADA' &&
    !input.hasPendingReturn
  )
}

/** Longitud máxima del motivo de un cambio, coherente con el servidor. */
export const EXCHANGE_REASON_MAX_LENGTH = 255

export type ExchangeReasonValidation =
  | { ok: true; motivo: string }
  | {
      ok: false
      code: 'MOTIVO_CAMBIO_REQUERIDO' | 'MOTIVO_CAMBIO_EXCEDE_LONGITUD'
      message: string
    }

/**
 * Un cambio exige un motivo no vacío. Se normaliza (recorta extremos y colapsa
 * espacios internos) y se valida la longitud. Misma regla que el servidor.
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

export type ExchangeSettlementPreviewKind =
  | 'SIN_DIFERENCIA'
  | 'COBRO_DIFERENCIA'
  | 'REEMBOLSO_PENDIENTE'

export type ExchangeSettlementPreview = {
  kind: ExchangeSettlementPreviewKind
  /** Diferencia absoluta `entregado − devuelto` (0 si no hay diferencia). */
  montoDiferencia: number
}

/** Épsilon de dinero alineado con `MONEY_EPSILON` del servidor. */
const MONEY_EPSILON = 0.005

function roundMoney2(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100
}

/**
 * Vista previa de caja del cambio. Es una ESTIMACIÓN para la UI: el
 * servidor recalcula con los importes reales y es la fuente de verdad del
 * resultado (por ejemplo, si la línea original tuvo descuento).
 *
 *  - Igual costo ⇒ SIN_DIFERENCIA (no se crea movimiento de caja).
 *  - Mayor costo ⇒ COBRO_DIFERENCIA (se cobra solo la diferencia).
 *  - Sin sustituto ⇒ REEMBOLSO_PENDIENTE (reembolso inmediato, aprobación posterior).
 *  - Sustituto de menor costo ⇒ se rechaza.
 */
export function resolveExchangeSettlementPreview(input: {
  totalDevuelto: number
  totalEntregado: number
}): ExchangeSettlementPreview {
  const devuelto = roundMoney2(Number(input.totalDevuelto) || 0)
  const entregado = roundMoney2(Number(input.totalEntregado) || 0)
  const diferencia = roundMoney2(entregado - devuelto)

  if (Math.abs(diferencia) < MONEY_EPSILON) {
    return { kind: 'SIN_DIFERENCIA', montoDiferencia: 0 }
  }
  if (diferencia > 0) {
    return { kind: 'COBRO_DIFERENCIA', montoDiferencia: diferencia }
  }
  return { kind: 'REEMBOLSO_PENDIENTE', montoDiferencia: roundMoney2(-diferencia) }
}

const GENERIC_EXCHANGE_ERROR = 'No fue posible registrar el cambio. Intenta nuevamente.'

/**
 * Traduce el error de la API (o de red) a un mensaje claro para el usuario.
 * Se prefiere el mensaje del servidor cuando existe y es suficientemente
 * explícito; para «no encontrada/fuera de alcance» se usa un mensaje propio,
 * ya que el servidor responde deliberadamente de forma neutra.
 */
export function resolveSaleExchangeErrorMessage(error: unknown): string {
  if (!error || typeof error !== 'object') return GENERIC_EXCHANGE_ERROR

  const source = error as { status?: unknown; code?: unknown; message?: unknown }
  const message = typeof source.message === 'string' ? source.message.trim() : ''
  const code = typeof source.code === 'string' ? source.code : undefined
  const status = typeof source.status === 'number' ? source.status : undefined

  if (status === 403) {
    return message || 'No tienes permisos para registrar cambios de productos.'
  }

  if (code === 'VENTA_FUERA_DE_ALCANCE' || status === 404) {
    return 'La venta no está dentro de tu alcance autorizado o ya no está disponible.'
  }

  if (code === 'CAMBIO_VENTA_ANULADA') {
    return 'No puedes cambiar productos de una venta anulada.'
  }

  if (code === 'CAMBIO_SIN_TURNO_ACTIVO') {
    return message || 'Debes tener un turno de caja activo para registrar un cambio de productos.'
  }

  if (code === 'CAMBIO_IDEMPOTENCIA_CONFLICTO') {
    return 'Ya existe un cambio con la misma clave pero con datos diferentes. Actualiza e inténtalo de nuevo.'
  }

  if (code === 'CAMBIO_FORMA_PAGO_REQUERIDA') {
    return 'Debes seleccionar la forma de pago para cobrar la diferencia.'
  }

  if (code === 'CAMBIO_STOCK_INSUFICIENTE' || code === 'CAMBIO_LOTES_INSUFICIENTES') {
    return message || 'No hay stock suficiente para entregar el producto seleccionado.'
  }

  return message || GENERIC_EXCHANGE_ERROR
}

/**
 * Genera la clave de idempotencia de un intento de cambio. Es un UUID v4 NO
 * derivado del contenido: dos cambios legítimos idénticos reciben claves
 * distintas. Se reutiliza la misma clave en cada reintento de un mismo intento.
 */
export function createSaleExchangeIdempotencyKey(): string {
  const cryptoObj = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined
  if (cryptoObj && typeof cryptoObj.randomUUID === 'function') {
    return cryptoObj.randomUUID()
  }
  const bytes = new Uint8Array(16)
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    cryptoObj.getRandomValues(bytes)
  } else {
    for (let index = 0; index < bytes.length; index += 1) {
      bytes[index] = Math.floor(Math.random() * 256)
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}
