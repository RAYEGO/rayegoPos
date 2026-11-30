import { AfectacionIgv } from '@prisma/client'

/// Límite superior aceptado para la tasa de IGV configurable por línea (en %).
/// Es el mismo rango que validan el esquema de la ruta y el formulario del POS.
export const MAX_PURCHASE_LINE_TAX_RATE = 100

function badRequestError(message: string) {
  const error = new Error(message) as Error & { statusCode: number }
  error.statusCode = 400
  return error
}

/// Valida la afectación tributaria de una línea de compra.
/// Si no se envía, se asume EXONERADO (valor por defecto de las nuevas líneas).
export function resolvePurchaseLineAfectacion(
  value?: AfectacionIgv | null,
): AfectacionIgv {
  if (value === undefined || value === null) {
    return AfectacionIgv.EXONERADO
  }

  if (!Object.values(AfectacionIgv).includes(value)) {
    throw badRequestError('La afectación del IGV debe ser GRAVADO o EXONERADO.')
  }

  return value
}

/// Valida la tasa de IGV configurada en una línea: numérica, finita, no negativa
/// y dentro del rango permitido (0 a 100).
export function resolvePurchaseLineTaxRate(value?: number | null): number {
  const taxRate = Number(value ?? 0)

  if (
    !Number.isFinite(taxRate) ||
    taxRate < 0 ||
    taxRate > MAX_PURCHASE_LINE_TAX_RATE
  ) {
    throw badRequestError(
      `El porcentaje de impuesto debe ser un número entre 0 y ${MAX_PURCHASE_LINE_TAX_RATE}.`,
    )
  }

  return taxRate
}

/// Valida la coherencia tributaria de una línea de compra.
/// La afectación y la tasa se validan por separado y además deben ser compatibles:
/// una operación EXONERADO solo admite tasa 0. Esta comprobación vive en el servidor
/// y no depende de que el frontend deshabilite el campo de tasa.
export function resolvePurchaseLineTaxation(input: {
  afectacionIgv?: AfectacionIgv | null
  porcentajeImpuesto?: number | null
}): { afectacionIgv: AfectacionIgv; taxRate: number } {
  const afectacionIgv = resolvePurchaseLineAfectacion(input.afectacionIgv)
  const taxRate = resolvePurchaseLineTaxRate(input.porcentajeImpuesto)

  if (afectacionIgv !== AfectacionIgv.GRAVADO && taxRate !== 0) {
    throw badRequestError(
      'Una línea exonerada del IGV debe tener una tasa de 0 %. Cambia la afectación a gravado para aplicar una tasa.',
    )
  }

  return { afectacionIgv, taxRate }
}

/// Calcula el IGV de una línea de compra.
/// La afectación manda sobre la tasa: una línea EXONERADO siempre tributa 0,
/// aunque tenga una tasa configurada mayor a 0, y conserva su clasificación tributaria.
export function calculatePurchaseLineTaxAmount(
  baseAmount: number,
  afectacionIgv: AfectacionIgv,
  taxRate: number,
): number {
  if (afectacionIgv !== AfectacionIgv.GRAVADO) {
    return 0
  }

  return baseAmount * (taxRate / MAX_PURCHASE_LINE_TAX_RATE)
}
