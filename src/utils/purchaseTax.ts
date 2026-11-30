import type { PurchaseIgvAffectation } from '@/types/purchases'

/// Límite superior aceptado para la tasa de IGV configurable por línea (en %).
/// Debe coincidir con el rango que valida el backend.
export const PURCHASE_IGV_MAX_RATE = 100

/// Tasa propuesta al pasar una línea a gravado (tasa general del IGV en Perú).
export const PURCHASE_IGV_DEFAULT_RATE = 18

/// Valores iniciales de una nueva línea de compra: nace exonerada al 0 %.
export const PURCHASE_LINE_DEFAULT_TAX = {
  afectacionIgv: 'EXONERADO',
  porcentajeImpuesto: 0,
} as const satisfies {
  afectacionIgv: PurchaseIgvAffectation
  porcentajeImpuesto: number
}

export type PurchaseLineTaxInput = {
  cantidad?: number
  costoUnitario?: number
  afectacionIgv?: PurchaseIgvAffectation
  porcentajeImpuesto?: number
}

/// Calcula subtotal, IGV y total de una línea de compra.
/// La afectación manda sobre la tasa: una línea exonerada siempre tributa 0.
/// El costo unitario ingresado es la base imponible antes de impuestos.
export function computePurchaseLineTotals(input: PurchaseLineTaxInput) {
  const quantity = Number(input.cantidad)
  const unitCost = Number(input.costoUnitario)
  const taxRate = Number(input.porcentajeImpuesto)
  const isGravado = input.afectacionIgv === 'GRAVADO'

  const safeQuantity = Number.isFinite(quantity) ? quantity : 0
  const safeUnitCost = Number.isFinite(unitCost) ? unitCost : 0
  const safeTaxRate = isGravado && Number.isFinite(taxRate) ? taxRate : 0
  const subtotal = safeQuantity * safeUnitCost
  const igv = subtotal * (safeTaxRate / PURCHASE_IGV_MAX_RATE)
  const total = subtotal + igv

  return { subtotal, igv, total }
}

/// Indica si la tasa de una línea es editable en el formulario.
/// Solo las líneas gravadas admiten una tasa configurable.
export function isPurchaseIgvRateEditable(afectacionIgv?: PurchaseIgvAffectation): boolean {
  return afectacionIgv === 'GRAVADO'
}

/// Aplica un cambio de afectación sobre la línea y devuelve el estado coherente
/// de afectación y tasa:
///  - EXONERADO siempre queda con tasa 0 (se restablece al cambiar de afectación).
///  - GRAVADO conserva la tasa vigente solo si es una tasa gravada válida;
///    en caso contrario propone la tasa general.
export function applyPurchaseIgvAffectation(
  afectacionIgv: PurchaseIgvAffectation,
  currentTaxRate?: number,
): { afectacionIgv: PurchaseIgvAffectation; porcentajeImpuesto: number } {
  if (!isPurchaseIgvRateEditable(afectacionIgv)) {
    return { afectacionIgv: 'EXONERADO', porcentajeImpuesto: 0 }
  }

  const currentRate = Number(currentTaxRate)
  const isUsableRate =
    Number.isFinite(currentRate) && currentRate > 0 && currentRate <= PURCHASE_IGV_MAX_RATE

  return {
    afectacionIgv: 'GRAVADO',
    porcentajeImpuesto: isUsableRate ? currentRate : PURCHASE_IGV_DEFAULT_RATE,
  }
}
