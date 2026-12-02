import { createHash } from 'node:crypto'

/**
 * Reglas PURAS de idempotencia de emisión de ventas (Etapa 4).
 *
 * No accede a Prisma ni a la base de datos: la huella y la decisión se calculan
 * a partir del payload recibido y, en su caso, de la venta ya existente. Esto
 * permite probar la lógica sin infraestructura.
 *
 * Diseño de la clave (ver createSale):
 *   - `idempotencyKey`: identificador impredecible generado por el CLIENTE por
 *     cada INTENTO de emisión y reutilizado en cada reintento del mismo intento.
 *     Una nueva emisión del usuario recibe una clave nueva, aunque el carrito sea
 *     idéntico (no se deriva del contenido del carrito).
 *   - `idempotencyFingerprint`: huella (SHA-256) del payload normalizado —
 *     incluidos los campos persistidos `observaciones` de la venta y
 *     `referenciaExterna`/`observaciones` de cada pago — para detectar que la
 *     misma clave se reutilice por error con datos distintos. Solo se persiste
 *     el digest, nunca los valores en claro.
 *
 * La reproducción (`REPLAY`) está vinculada al USUARIO que originó la venta: una
 * clave ajena no devuelve datos, aunque provenga de la misma sucursal.
 */

export type SaleFingerprintItem =
  | {
      tipoLinea: 'PRODUCTO_REGISTRADO'
      productoId: string
      presentacionId: string
      cantidad: number
      descuentoTotal?: number | null
      afectacionIgv?: 'GRAVADO' | 'EXONERADO' | 'INAFECTO' | null
      porcentajeImpuesto?: number | null
    }
  | {
      tipoLinea: 'VENTA_RAPIDA'
      descripcion: string
      simboloUnidad: string
      precioUnitario: number
      cantidad: number
      descuentoTotal?: number | null
      afectacionIgv?: 'GRAVADO' | 'EXONERADO' | 'INAFECTO' | null
      porcentajeImpuesto?: number | null
    }

export type SaleFingerprintPayment = {
  formaPagoId: string
  monto: number
  referenciaExterna?: string | null
  observaciones?: string | null
}

export type SaleFingerprintPayload = {
  sucursalId?: string | null
  clienteId?: string | null
  clienteSnapshot?: {
    tipoDocumento: string
    numeroDocumento: string
    nombre: string
    direccion?: string | null
  } | null
  tipoComprobante?: string | null
  observaciones?: string | null
  items: ReadonlyArray<SaleFingerprintItem>
  payments: ReadonlyArray<SaleFingerprintPayment>
}

function round(value: number, digits: number): number {
  const numeric = Number(value)
  if (!Number.isFinite(numeric)) return 0
  const factor = 10 ** digits
  return Math.round(numeric * factor) / factor
}

function normalizeText(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null
  const trimmed = String(value).trim()
  return trimmed.length > 0 ? trimmed : null
}

function itemSortKey(item: ReturnType<typeof normalizeItem>): string {
  return item.tipoLinea === 'PRODUCTO_REGISTRADO'
    ? `0|${item.productoId}|${item.presentacionId}`
    : `1|${item.descripcion ?? ''}|${item.simboloUnidad ?? ''}|${item.precioUnitario}`
}

function normalizeItem(item: SaleFingerprintItem) {
  if (item.tipoLinea === 'PRODUCTO_REGISTRADO') {
    return {
      tipoLinea: 'PRODUCTO_REGISTRADO' as const,
      productoId: item.productoId,
      presentacionId: item.presentacionId,
      cantidad: round(item.cantidad, 3),
      descuentoTotal: round(item.descuentoTotal ?? 0, 2),
      afectacionIgv: item.afectacionIgv ?? null,
      porcentajeImpuesto: item.porcentajeImpuesto == null ? null : round(item.porcentajeImpuesto, 4),
    }
  }
  return {
    tipoLinea: 'VENTA_RAPIDA' as const,
    descripcion: normalizeText(item.descripcion),
    simboloUnidad: normalizeText(item.simboloUnidad),
    precioUnitario: round(item.precioUnitario, 6),
    cantidad: round(item.cantidad, 3),
    descuentoTotal: round(item.descuentoTotal ?? 0, 2),
    afectacionIgv: item.afectacionIgv ?? null,
    porcentajeImpuesto: item.porcentajeImpuesto == null ? null : round(item.porcentajeImpuesto, 4),
  }
}

/**
 * Construye la representación canónica (determinista) del payload de venta.
 *
 * - NO incluye la clave de idempotencia (esa identifica el intento, no el
 *   contenido).
 * - SÍ incluye `observaciones` de la venta y `referenciaExterna`/`observaciones`
 *   de cada pago, porque ambos se PERSISTEN en la venta (`Venta.observaciones`,
 *   `VentaPago.referenciaExterna`, `VentaPago.observaciones`). Reutilizar la
 *   misma clave con esos valores distintos debe producir conflicto, no reproducir
 *   la venta anterior descartando en silencio los nuevos valores.
 * - Privacidad: estos campos entran en el HASH COMPUESTO (identificadores,
 *   cantidades, montos y texto normalizado). Lo único que se persiste es el
 *   digest SHA-256 (`idempotencyFingerprint`); nunca se guarda el texto en claro.
 *   Como el digest cubre todo el payload (incluidos UUID de productos y montos
 *   de alta entropía), no es un hash aislado de un campo de baja entropía y no
 *   permite recuperar ni confirmar por fuerza bruta el contenido sensible.
 * - Ordena items y pagos y redondea los importes a una precisión fija para que
 *   reordenamientos o ruido de punto flotante en un reintento no cambien la
 *   huella.
 */
export function normalizeSaleFingerprint(payload: SaleFingerprintPayload): string {
  const items = payload.items
    .map(normalizeItem)
    .sort((a, b) => itemSortKey(a).localeCompare(itemSortKey(b)))

  const payments = payload.payments
    .map((payment) => ({
      formaPagoId: payment.formaPagoId,
      monto: round(payment.monto, 2),
      referenciaExterna: normalizeText(payment.referenciaExterna),
      observaciones: normalizeText(payment.observaciones),
    }))
    .sort((a, b) => {
      if (a.formaPagoId !== b.formaPagoId) return a.formaPagoId.localeCompare(b.formaPagoId)
      if (a.monto !== b.monto) return a.monto - b.monto
      const referencia = (a.referenciaExterna ?? '').localeCompare(b.referenciaExterna ?? '')
      if (referencia !== 0) return referencia
      return (a.observaciones ?? '').localeCompare(b.observaciones ?? '')
    })

  return JSON.stringify({
    sucursalId: payload.sucursalId ?? null,
    clienteId: payload.clienteId ?? null,
    clienteSnapshot: payload.clienteSnapshot
      ? {
          tipoDocumento: payload.clienteSnapshot.tipoDocumento,
          numeroDocumento: normalizeText(payload.clienteSnapshot.numeroDocumento),
          nombre: normalizeText(payload.clienteSnapshot.nombre),
          direccion: normalizeText(payload.clienteSnapshot.direccion),
        }
      : null,
    tipoComprobante: payload.tipoComprobante ?? 'TICKET',
    observaciones: normalizeText(payload.observaciones),
    items,
    payments,
  })
}

/** Huella SHA-256 (hex, 64 caracteres) del payload normalizado. */
export function buildSaleFingerprint(payload: SaleFingerprintPayload): string {
  return createHash('sha256').update(normalizeSaleFingerprint(payload), 'utf8').digest('hex')
}

export type SaleIdempotencyDecision =
  | { action: 'PROCEED' }
  | { action: 'REPLAY' }
  | { action: 'CONFLICT'; status: 409; code: 'VENTA_IDEMPOTENCIA_CONFLICTO' }

export const SALE_IDEMPOTENCY_CONFLICT_CODE = 'VENTA_IDEMPOTENCIA_CONFLICTO' as const

/**
 * Decide qué hacer ante una nueva solicitud con `idempotencyKey`:
 *   - `PROCEED`: no existe una venta con esa clave -> emitir normalmente.
 *   - `REPLAY`: ya existe una venta con la misma clave, MISMO USUARIO
 *     originante, misma sucursal y misma huella -> devolver la venta ya creada
 *     sin repetir efectos secundarios.
 *   - `CONFLICT` (409): cualquier otro caso (otro usuario, otra sucursal, otra
 *     huella o sin huella). No toca la venta existente y devuelve la misma
 *     respuesta genérica sin exponer datos ni confirmar la existencia de la
 *     venta ajena.
 *
 * Regla pura: no consulta ni modifica la base de datos.
 *
 * Seguridad: la clave de idempotencia es una capacidad del usuario que inició el
 * intento. Otro usuario de la misma sucursal con `ventas.manage` que reutilice
 * una clave ajena recibe `CONFLICT`, nunca la venta. No se considera autorización
 * suficiente la política de lectura por empresa de `getSaleReceipt` (acotada por
 * empresa y permiso `ventas.read`, no explícitamente por rol): aceptarla aquí
 * convertiría una clave adivinable en una fuga de la respuesta de la venta.
 */
export function resolveSaleIdempotencyDecision(input: {
  existing: {
    fingerprint: string | null
    sucursalId: string
    usuarioResponsableId: string
  } | null
  incomingFingerprint: string
  userId: string
  branchId: string
}): SaleIdempotencyDecision {
  if (!input.existing) {
    return { action: 'PROCEED' }
  }

  const sameUser = input.existing.usuarioResponsableId === input.userId
  const sameBranch = input.existing.sucursalId === input.branchId
  const sameFingerprint =
    input.existing.fingerprint !== null && input.existing.fingerprint === input.incomingFingerprint

  if (sameUser && sameBranch && sameFingerprint) {
    return { action: 'REPLAY' }
  }

  return {
    action: 'CONFLICT',
    status: 409,
    code: SALE_IDEMPOTENCY_CONFLICT_CODE,
  }
}
