/**
 * Tipos del flujo de CAMBIO DE PRODUCTOS (frontend). Reflejan la respuesta del
 * servicio `saleExchange.service.ts` del backend. La venta original nunca se
 * edita: el cambio es una operación separada vinculada a ella.
 */

export type SaleExchangeEstado = 'COMPLETADO' | 'PENDIENTE_REEMBOLSO' | 'LIQUIDADO'

export type SaleExchangeTipoDiferencia =
  | 'SIN_DIFERENCIA'
  | 'COBRO_DIFERENCIA'
  | 'REEMBOLSO_PENDIENTE'

export type SaleExchangeLineTipo = 'DEVUELTO' | 'ENTREGADO'

/** Línea del detalle original que aún puede cambiarse (vendido − ya devuelto). */
export type SaleExchangeableLine = {
  detalleVentaId: string
  productoId: string
  presentacionId: string
  presentacionNombre: string | null
  nombre: string
  sku: string | null
  cantidadVendida: number
  cantidadCambiada: number
  cantidadDisponible: number
  precioUnitario: number
}

export type SaleExchangeableResponse = {
  saleId: string
  estado: string
  totalVenta: number
  bloqueadoPorReembolsoPendiente: boolean
  reembolsoPendienteCodigo: string | null
  lineas: SaleExchangeableLine[]
}

export type SaleExchangeLine = {
  tipo: SaleExchangeLineTipo
  detalleVentaId: string | null
  productoId: string | null
  loteId: string | null
  cantidad: number
  precioUnitario: number
  total: number
}

export type SaleExchangeItem = {
  id: string
  codigo: string
  ventaOriginalId: string
  estado: SaleExchangeEstado
  tipoDiferencia: SaleExchangeTipoDiferencia
  totalDevuelto: number
  totalEntregado: number
  montoDiferencia: number
  notaCredito: { id: string; correlativo: string; estado: string } | null
  motivo: string
  observaciones: string | null
  canalAutorizacion: string | null
  liquidadoPorId: string | null
  fechaLiquidacion: string | null
  fecha: string
  lineas: SaleExchangeLine[]
}

export type CreateSaleExchangePayload = {
  ventaOriginalId: string
  motivo: string
  observaciones?: string
  canalAutorizacion?: string
  idempotencyKey: string
  lineasDevueltas: Array<{ detalleVentaId: string; cantidad: number }>
  // `cantidad` en unidades de la presentación seleccionada (el servidor la
  // convierte a unidad base).
  lineasEntregadas: Array<{ productoId: string; presentacionId: string; cantidad: number }>
  formaPagoId?: string
}

export type LiquidateSaleExchangePayload = {
  observaciones?: string
}
