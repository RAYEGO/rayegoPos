import type { PaymentMethodCode, PaymentCategory, DigitalSubmethod } from './cashier'

export type SaleStatus = 'BORRADOR' | 'EMITIDA' | 'COBRADA' | 'ANULADA'

export type SalesDashboardResponse = {
  summary: {
    recentSalesCount: number
    issuedSalesCount: number
    paidSalesCount: number
    pendingSalesCount: number
    totalBilledAmount: number
    totalOutstandingAmount: number
    prescriptionItemsCount: number
    controlledItemsCount: number
  }
  products: Array<{
    id: string
    name: string
    sku: string
    barcode: string | null
    categoryName: string
    commercialTypeName: string | null
    commercialTypeId: string | null
    medicationTypeName: string | null
    medicationTypeId: string | null
    activePrincipleName: string | null
    activePrincipleId: string | null
    presentationName: string
    unitSymbol: string
    salePrice: number
    packaging: {
      basePresentationId: string | null
      presentations: Array<{
        id: string
        name: string
        isBase: boolean
        allowsPurchase: boolean
        allowsSale: boolean
        salePrice: number | null
        factorToBase: number | null
      }>
    } | null
    availableUnits: number
    requiresPrescription: boolean
    isControlled: boolean
    coldChain: boolean
    suggestedLot: {
      id: string
      branchId: string
      lotCode: string
      expiryDate: string | null
      availableUnits: number
      reservedUnits: number
      blockedUnits: number
    } | null
  }>
  recentSales: Array<{
    id: string
    code: string
    customerName: string
    cashierName: string
    branchId: string
    branchName: string
    // Atribución directa de la venta al turno/apertura en que se emitió.
    // `null` en ventas históricas sin vínculo (previas a la migración).
    turnoCajaId: string | null
    aperturaCajaId: string | null
    createdAt: string | null
    totalAmount: number
    outstandingAmount: number
    paymentMethods: PaymentMethodCode[]
    itemCount: number
    creditNotes: string[]
    exchangeCount: number
    pendingReturnCount: number
    approvedReturnCount: number
    pendingRefundCount: number
    completedExchangeCount: number
    status: SaleStatus
  }>
  dispensations: Array<{
    id: string
    saleId: string
    saleCode: string
    productName: string
    customerName: string
    cashierName: string
    dispensedAt: string | null
    lotCodes: string[]
    requiresPrescription: boolean
    isControlled: boolean
    status: 'VALIDADA'
  }>
  options: {
    salesTax: {
      afectacionPorDefecto: 'GRAVADO' | 'EXONERADO' | 'INAFECTO'
      porcentajePorDefecto: number
    }
    billingSetup: {
      ready: boolean
      missingFields: string[]
    }
    branches: Array<{
      id: string
      name: string
    }>
    categories: Array<{
      id: string
      name: string
    }>
    commercialTypes: Array<{
      id: string
      name: string
    }>
    medicationTypes: Array<{
      id: string
      name: string
    }>
    customers: Array<{
      id: string
      name: string
      tipoDocumento: string | null
      documentNumber: string | null
      permitirCredito: boolean
      limiteCredito: number
      saldoPendiente: number
      saldoPrepago: number
    }>
    paymentMethods: Array<{
      id: string
      code: PaymentMethodCode
      name: string
      category: PaymentCategory
      digitalSubmethod: DigitalSubmethod | null
      requiresReference: boolean
      allowsChange: boolean
    }>
  }
}

export type CreateSaleProductoRegistradoItem = {
  tipoLinea: 'PRODUCTO_REGISTRADO'
  productoId: string
  cantidad: number
  presentacionId: string
  descuentoTotal?: number
  afectacionIgv?: 'GRAVADO' | 'EXONERADO' | 'INAFECTO'
  porcentajeImpuesto?: number
}

export type CreateSaleVentaRapidaItem = {
  tipoLinea: 'VENTA_RAPIDA'
  descripcion: string
  simboloUnidad: string
  precioUnitario: number
  cantidad: number
  descuentoTotal?: number
  afectacionIgv?: 'GRAVADO' | 'EXONERADO' | 'INAFECTO'
  porcentajeImpuesto?: number
}

export type CreateSaleItem = CreateSaleProductoRegistradoItem | CreateSaleVentaRapidaItem

/** Datos fiscales temporales de una consulta DNI/RUC; no crean un cliente en el padrón. */
export type SaleCustomerSnapshot = {
  tipoDocumento: 'DNI' | 'RUC'
  numeroDocumento: string
  nombre: string
  direccion?: string | null
}

export type CreateSalePayload = {
  sucursalId?: string
  clienteId?: string
  clienteSnapshot?: SaleCustomerSnapshot
  tipoComprobante?: 'TICKET' | 'BOLETA' | 'FACTURA'
  observaciones?: string
  // Etapa 4: clave de idempotencia por intento de emisión (UUID generado en el
  // cliente). Se reutiliza en cada reintento del mismo intento y se descarta al
  // confirmar la venta o iniciar una nueva.
  idempotencyKey: string
  items: CreateSaleItem[]
  payments: Array<{
    formaPagoId: string
    monto: number
    referenciaExterna?: string
    observaciones?: string
  }>
}

export type SaleReceiptResponse = {
  document: {
    tipoComprobante: 'TICKET' | 'BOLETA' | 'FACTURA'
    correlativo: string
    electronicStatus?: string | null
    electronicExternalId?: string | null
    electronicEnvironment?: string | null
    electronicFilename?: string | null
    electronicHash?: string | null
    electronicMessage?: string | null
    electronicIssuedAt?: string | null
    creditNotes: Array<{
      id: string
      correlativo: string
      codigoMotivo: string
      descripcionMotivo: string
      estado: string
      externalId: string | null
      environment: string | null
      filename: string | null
      mensaje: string | null
      issuedAt: string | null
      operationalReturn: {
        id: string
        codigo: string
        estado: string
        refundAmount: number
      } | null
    }>
  }
  issuedAt: string | null
  company: {
    razonSocial: string
    nombreComercial: string | null
    ruc: string
    direccion: string | null
    telefono: string | null
    logoUrl: string | null
    email: string | null
  }
  branch: {
    id: string
    nombre: string
    direccion: string | null
    telefono: string | null
  }
  customer: {
    id: string | null
    nombre: string
    tipoDocumento: string | null
    numeroDocumento: string | null
    direccion: string | null
    telefono: string | null
  } | null
  cashierName: string
  items: Array<{
    id: string
    sku: string | null
    name: string
    unitSymbol: string
    quantity: number
    unitPrice: number
    discountAmount: number
    subtotal: number
    total: number
  }>
  totals: {
    subtotal: number
    discountTotal: number
    taxTotal: number
    total: number
    changeAmount: number
    outstandingAmount: number
  }
  payments: Array<{
    id: string
    methodCode: string
    methodName: string
    amount: number
    reference: string | null
    observations: string | null
  }>
  observations: string | null
}
