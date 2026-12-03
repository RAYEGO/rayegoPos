export type InventoryLotStatus = 'ACTIVO' | 'BLOQUEADO' | 'VENCIDO' | 'AGOTADO'

export type InventoryMovementType =
  | 'ENTRADA'
  | 'SALIDA'
  | 'AJUSTE'
  | 'RESERVA'
  | 'LIBERACION'
  | 'TRANSFERENCIA'

export type InventoryDashboardResponse = {
  scope?: { canConsolidate: boolean; branchId: string | null }
  summary: {
    totalAvailableUnits: number
    totalReservedUnits: number
    totalBlockedUnits: number
    expiringSoonCount: number
    branchCount: number
    lotCount: number
  }
  branchSummary: Array<{
    id: string
    name: string
    warehouseNames: string[]
    skuCount: number
    lotCount: number
    availableUnits: number
    reservedUnits: number
    blockedUnits: number
    expiringSoonCount: number
  }>
  lots: Array<{
    id: string
    productId: string
    productName: string
    productoUsoServicioTecnico?: 'SOLO_VENTA' | 'SERVICIO_TECNICO' | 'AMBOS'
    sku: string
    unitSymbol: string
    branchId: string
    branchName: string
    warehouseName: string
    supplierName: string
    lotCode: string
    manufacturedAt: string | null
    expiryDate: string | null
    receivedAt: string | null
    unitCost: number
    initialUnits: number
    availableUnits: number
    reservedUnits: number
    blockedUnits: number
    status: InventoryLotStatus
    observations: string | null
    expiresSoon: boolean
    expiredHandling: Array<{ id: string; quantity: number; status: 'RETIRADO' | 'DEVUELTO' | 'DESTRUIDO'; reason: string; proof: string | null; retiredAt: string; resolvedAt: string | null }>
  }>
  movements: Array<{
    id: string
    createdAt: string | null
    type: InventoryMovementType
    origin: string
    productName: string
    sku: string
    branchName: string
    warehouseName: string
    lotCode: string
    quantity: number
    stockAfter: number
    unitCost: number
    reference: string | null
    actorName: string
  }>
  alerts: Array<{
    id: string
    productId: string
    productName: string
    sku: string
    unitSymbol: string
    branchId: string
    branchName: string
    warehouseName: string
    supplierName: string
    lotCode: string
    manufacturedAt: string | null
    expiryDate: string | null
    receivedAt: string | null
    unitCost: number
    initialUnits: number
    availableUnits: number
    reservedUnits: number
    blockedUnits: number
    status: InventoryLotStatus
    observations: string | null
    expiresSoon: boolean
    expiredHandling: InventoryDashboardResponse['lots'][number]['expiredHandling']
    alertType: 'BLOQUEADO' | 'VENCIDO' | 'SIN_STOCK' | 'POR_VENCER'
  }>
  fifoCandidates: InventoryDashboardResponse['lots']
  options: {
    branches: Array<{
      id: string
      name: string
    }>
    products: Array<{
      id: string
      name: string
      sku: string
      usoServicioTecnico?: 'SOLO_VENTA' | 'SERVICIO_TECNICO' | 'AMBOS'
      unitSymbol: string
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
    }>
    suppliers: Array<{
      id: string
      name: string
    }>
    warehouses: Array<{
      branchId: string
      name: string
    }>
  }
}

export type CreateInventoryLotPayload = {
  sucursalId?: string
  productoId: string
  proveedorId?: string
  numeroLote: string
  fechaFabricacion?: string
  fechaVencimiento: string
  costoUnitario: number
  stockInicial: number
  stockReservado?: number
  stockBloqueado?: number
  almacen?: string
  observaciones?: string
}

export type InventoryAdjustmentTarget = 'DISPONIBLE' | 'RESERVADO' | 'BLOQUEADO'

export type InventoryAdjustmentOperation = 'SUMAR' | 'RESTAR'

export type AdjustInventoryLotPayload = {
  lotId: string
  presentacionId: string
  target: InventoryAdjustmentTarget
  operation: InventoryAdjustmentOperation
  quantity: number
  observaciones: string
}

export type InventoryMovementsFilters = {
  branchId?: string; from?: string; to?: string; userId?: string; productId?: string; search?: string
  type?: InventoryMovementType | 'INVENTARIO_INICIAL'; page?: number; pageSize?: number
}
export type InventoryMovementsResponse = {
  movements: Array<Omit<InventoryDashboardResponse['movements'][number], 'warehouseName'> & { observations: string | null }>
  pagination: { total: number; page: number; pages: number; pageSize: number }
  options: { users: Array<{ id: string; name: string }>; products: Array<{ id: string; name: string; sku: string }> }
}

export type TransferInventoryLotPayload = {
  lotId: string
  destinationBranchId: string
  presentacionId: string
  quantity: number
  destinationWarehouse?: string
  observaciones?: string
}

export type RetireExpiredLotPayload = { lotId: string; quantity: number; reason: string }
export type ResolveExpiredLotPayload = { managementId: string; disposition: 'DEVUELTO' | 'DESTRUIDO'; constancia?: string }
