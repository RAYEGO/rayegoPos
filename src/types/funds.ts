export type FundRecord = {
  id: string
  name: string
  branchId: string | null
  balance: number
  balances: Array<{ paymentMethodId: string; name: string; amount: number }>
}

export type FundsResponse = {
  canManage: boolean
  funds: FundRecord[]
  methods: Array<{ id: string; code: string; name: string; requiresReference: boolean }>
}

export type FundMovementPage = {
  totalPages: number
  items: Array<{
    id: string; type: string; amount: number; balanceAfter: number
    concept: string; reference: string | null; createdAt: string
    paymentMethod: string; actor: string; purchaseId: string | null
  }>
}

export type FundOperationInput = {
  idempotencyKey: string
  type: 'INGRESO' | 'GASTO' | 'TRANSFERENCIA'
  fundId: string
  destinationId?: string
  paymentMethodId: string
  amount: number
  concept: string
  reference?: string
}
