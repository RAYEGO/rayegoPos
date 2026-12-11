import { zodResolver } from '@hookform/resolvers/zod'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { z } from 'zod'
import { useSearchParams } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowRightLeft,
  Building2,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  Boxes,
  ChevronDown,
  History,
  Loader2,
  RefreshCcw,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  TriangleAlert,
  Wrench,
  X,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { AuthorizationGate } from '@/components/auth/AuthorizationGate'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Loader } from '@/components/ui/loader'
import {
  SearchableSelect,
  type SearchableOption,
} from '@/components/ui/searchable-select'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { SidePanel, SidePanelClose, SidePanelContent } from '@/components/ui/side-panel'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { useAuth } from '@/hooks/useAuth'
import { useAuthorization } from '@/hooks/useAuthorization'
import { canViewCompanyInventory } from '@shared/inventoryAccess'
import { InventoryMovementsCard } from '@/components/inventory/InventoryMovementsCard'
import { useBusinessFeatures } from '@/hooks/useBusinessFeatures'
import { useHandleUnauthorized } from '@/hooks/useHandleUnauthorized'
import { ApiError, ApiNetworkError } from '@/services/apiClient'
import { inventoryService } from '@/services/inventoryService'
import { rtService } from '@/services/rtService'
import type { MovimientoInventarioRT, UsoServicioTecnico } from '@/types/rayegotech'
import type {
  AdjustInventoryLotPayload,
  InventoryAdjustmentOperation,
  InventoryAdjustmentTarget,
  InventoryDashboardResponse,
  InventoryLotStatus,
  TransferInventoryLotPayload,
} from '@/types/inventory'
import { toast } from 'sonner'

const adjustLotSchema = z.object({
  lotId: z.string().uuid({ message: 'Selecciona un lote.' }),
  presentacionId: z.string().uuid({ message: 'Selecciona una presentación.' }),
  target: z.enum(['DISPONIBLE', 'RESERVADO', 'BLOQUEADO']),
  operation: z.enum(['SUMAR', 'RESTAR']),
  quantity: z.number().int().positive('Ingresa una cantidad mayor a 0.'),
  observaciones: z.string().trim().min(3, 'Explica el motivo del ajuste (mínimo 3 caracteres).').max(255),
})

const transferLotSchema = z.object({
  lotId: z.string().uuid({ message: 'Selecciona un lote.' }),
  destinationBranchId: z.string().uuid({ message: 'Selecciona una sucursal destino.' }),
  presentacionId: z.string().uuid({ message: 'Selecciona una presentación.' }),
  quantity: z.number().int().positive('Ingresa una cantidad mayor a 0.'),
  destinationWarehouse: z.string().max(120).optional(),
  observaciones: z.string().max(255).optional(),
})

type AdjustLotFormValues = z.infer<typeof adjustLotSchema>
type TransferLotFormValues = z.infer<typeof transferLotSchema>
type InventoryLotView = InventoryDashboardResponse['lots'][number]

const defaultAdjustFormValues: AdjustLotFormValues = {
  lotId: '',
  presentacionId: '',
  target: 'DISPONIBLE',
  operation: 'RESTAR',
  quantity: 0,
  observaciones: '',
}

const defaultTransferFormValues: TransferLotFormValues = {
  lotId: '',
  destinationBranchId: '',
  presentacionId: '',
  quantity: 0,
  destinationWarehouse: '',
  observaciones: '',
}

const emptyDashboard: InventoryDashboardResponse = {
  summary: {
    totalAvailableUnits: 0,
    totalReservedUnits: 0,
    totalBlockedUnits: 0,
    expiringSoonCount: 0,
    branchCount: 0,
    lotCount: 0,
  },
  branchSummary: [],
  lots: [],
  movements: [],
  alerts: [],
  fifoCandidates: [],
  options: {
    branches: [],
    products: [],
    suppliers: [],
    warehouses: [],
  },
}

function formatQuantity(value: number) {
  return new Intl.NumberFormat('es-PE', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(value)
}

function formatCurrency(value: number) {
  return new Intl.NumberFormat('es-PE', {
    style: 'currency',
    currency: 'PEN',
    minimumFractionDigits: 2,
  }).format(value)
}

function formatDate(value: string | null) {
  if (!value) {
    return 'Sin fecha'
  }

  return new Intl.DateTimeFormat('es-PE', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(`${value}T00:00:00`))
}

function parseDateValue(value: string | null | undefined) {
  if (!value) return 0

  const date = new Date(value.includes('T') ? value : `${value}T00:00:00`)
  const time = date.getTime()
  return Number.isNaN(time) ? 0 : time
}

function getLotStatusVariant(status: InventoryLotStatus) {
  if (status === 'ACTIVO') return 'success'
  if (status === 'BLOQUEADO') return 'destructive'
  if (status === 'VENCIDO') return 'warning'
  return 'outline'
}

function getAlertVariant(type: InventoryDashboardResponse['alerts'][number]['alertType']) {
  if (type === 'BLOQUEADO') return 'destructive'
  if (type === 'VENCIDO') return 'warning'
  if (type === 'POR_VENCER') return 'warning'
  return 'outline'
}

function getApiErrorMessage(error: unknown) {
  if (error instanceof ApiError || error instanceof ApiNetworkError) {
    return error.message
  }

  if (error instanceof Error) {
    return error.message
  }

  return 'No fue posible completar la operación.'
}

function getAdjustmentPreview(
  lot: InventoryLotView | undefined,
  target: InventoryAdjustmentTarget,
  operation: InventoryAdjustmentOperation,
  quantity: number,
) {
  if (!lot) {
    return {
      availableUnits: 0,
      reservedUnits: 0,
      blockedUnits: 0,
    }
  }

  const preview = {
    availableUnits: lot.availableUnits,
    reservedUnits: lot.reservedUnits,
    blockedUnits: lot.blockedUnits,
  }

  if (!Number.isFinite(quantity) || quantity <= 0) {
    return preview
  }

  if (target === 'DISPONIBLE') {
    preview.availableUnits += operation === 'SUMAR' ? quantity : -quantity
  }

  if (target === 'RESERVADO') {
    if (operation === 'SUMAR') {
      preview.availableUnits -= quantity
      preview.reservedUnits += quantity
    } else {
      preview.availableUnits += quantity
      preview.reservedUnits -= quantity
    }
  }

  if (target === 'BLOQUEADO') {
    if (operation === 'SUMAR') {
      preview.availableUnits -= quantity
      preview.blockedUnits += quantity
    } else {
      preview.availableUnits += quantity
      preview.blockedUnits -= quantity
    }
  }

  return preview
}

function FieldError({ message }: { message?: string }) {
  if (!message) {
    return null
  }

  return <p className="text-xs text-destructive">{message}</p>
}

export function InventarioPage() {
  const { session } = useAuth()
  const accessToken = session?.accessToken ?? ''
  const activeBranchId = session?.user.branchId ?? ''
  const activeBranchName = session?.user.branchName ?? ''
  const authorization = useAuthorization()
  const canManageInventory = authorization.can('inventario.manage')
  const canConsolidateInventory = canViewCompanyInventory(authorization.roles)
  const [inventoryBranchId, setInventoryBranchId] = useState(activeBranchId)
  const [movementRevision, setMovementRevision] = useState(0)
  const dashboardRequestRef = useRef(0)
  const { isFeatureEnabled } = useBusinessFeatures()
  const hasConsumoRTTab = isFeatureEnabled('inventory_tab_consumption_st')
  useEffect(() => { setInventoryBranchId(activeBranchId) }, [activeBranchId])
  const [searchParams] = useSearchParams()
  const initialProductId = searchParams.get('productId')
  const initialTab = searchParams.get('tab')
  const initialAction = searchParams.get('action')
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<'TODOS' | InventoryLotStatus>('TODOS')
  const [productFilter, setProductFilter] = useState(() => initialProductId ?? 'TODOS')
  const [usoServicioTecnicoFilter, setUsoServicioTecnicoFilter] = useState<'TODOS' | UsoServicioTecnico>('TODOS')
  type InventoryTab = 'lotes' | 'movimientos' | 'alertas' | 'consumo-rt'
  const INVENTORY_TABS: readonly InventoryTab[] = ['lotes', 'movimientos', 'alertas', 'consumo-rt']
  const resolvedInitialTab: InventoryTab = useMemo<InventoryTab>(() => {
    const t = initialTab
    if (t && (INVENTORY_TABS as readonly string[]).includes(t)) {
      const tValid = t as InventoryTab
      if (tValid !== 'consumo-rt') return tValid
      if (hasConsumoRTTab) return tValid
    }
    return 'lotes'
  }, [initialTab, hasConsumoRTTab])
  const [activeTab, setActiveTab] = useState<InventoryTab>(resolvedInitialTab)

  useEffect(() => {
    setActiveTab((prev) => {
      if (prev === 'consumo-rt' && !hasConsumoRTTab) return 'lotes'
      return prev
    })
  }, [hasConsumoRTTab])
  const [pendingAction, setPendingAction] = useState(() => initialAction)
  const [dashboard, setDashboard] = useState<InventoryDashboardResponse>(emptyDashboard)
  const [isLoading, setIsLoading] = useState(true)
  const [dashboardError, setDashboardError] = useState<string | null>(null)
  const [isAdjustDialogOpen, setIsAdjustDialogOpen] = useState(false)
  const [isTransferDialogOpen, setIsTransferDialogOpen] = useState(false)
  const [expiredLotDialog, setExpiredLotDialog] = useState<InventoryLotView | null>(null)
  const [expiredQuantity, setExpiredQuantity] = useState('')
  const [expiredReason, setExpiredReason] = useState('')
  const [expiredProof, setExpiredProof] = useState('')
  const [isMutating, setIsMutating] = useState(false)
  const [showSummary, setShowSummary] = useState(false)
  const [lotsPage, setLotsPage] = useState(1)

  // ================ RayegoTech: Movimientos Consumo RT ================
  const [movimientosRT, setMovimientosRT] = useState<MovimientoInventarioRT[]>([])
  const [movimientosRTLoading, setMovimientosRTLoading] = useState(false)
  const lotsPageSize = 8
  const isTransferEnabled = useMemo(() => false, [])

  const adjustForm = useForm<AdjustLotFormValues>({
    resolver: zodResolver(adjustLotSchema),
    defaultValues: defaultAdjustFormValues,
  })

  const transferForm = useForm<TransferLotFormValues>({
    resolver: zodResolver(transferLotSchema),
    defaultValues: defaultTransferFormValues,
  })

  const selectedAdjustLotId = adjustForm.watch('lotId')
  const adjustPresentationId = adjustForm.watch('presentacionId')
  const adjustTarget = adjustForm.watch('target')
  const adjustOperation = adjustForm.watch('operation')
  const adjustQuantity = adjustForm.watch('quantity')
  const selectedTransferLotId = transferForm.watch('lotId')

  const selectedAdjustLot = useMemo(
    () => dashboard.lots.find((lot) => lot.id === selectedAdjustLotId),
    [dashboard.lots, selectedAdjustLotId],
  )

  const selectedTransferLot = useMemo(
    () => dashboard.lots.find((lot) => lot.id === selectedTransferLotId),
    [dashboard.lots, selectedTransferLotId],
  )

  const selectedAdjustProduct = useMemo(() => {
    if (!selectedAdjustLot) return null
    return dashboard.options.products.find((product) => product.id === selectedAdjustLot.productId) ?? null
  }, [dashboard.options.products, selectedAdjustLot])

  const selectedTransferProduct = useMemo(() => {
    if (!selectedTransferLot) return null
    return dashboard.options.products.find((product) => product.id === selectedTransferLot.productId) ?? null
  }, [dashboard.options.products, selectedTransferLot])

  const adjustFactorToBase = useMemo(() => {
    const factor =
      selectedAdjustProduct?.packaging?.presentations.find(
        (entry) => entry.id === adjustPresentationId,
      )?.factorToBase ?? null

    return factor && factor > 0 ? factor : 1
  }, [adjustPresentationId, selectedAdjustProduct])

  const adjustmentPreview = useMemo(
    () =>
      getAdjustmentPreview(
        selectedAdjustLot,
        adjustTarget,
        adjustOperation,
        Number(adjustQuantity || 0) * adjustFactorToBase,
      ),
    [adjustFactorToBase, adjustOperation, adjustQuantity, adjustTarget, selectedAdjustLot],
  )

  const transferWarehouseSuggestions = useMemo(() => {
    const selectedBranchId = transferForm.watch('destinationBranchId')

    return dashboard.options.warehouses.filter(
      (warehouse) => warehouse.branchId === selectedBranchId,
    )
  }, [dashboard.options.warehouses, transferForm])

  const destinationBranchOptions = useMemo(() => {
    if (!selectedTransferLot) {
      return dashboard.options.branches
    }

    return dashboard.options.branches.filter(
      (branch) => branch.id !== selectedTransferLot.branchId,
    )
  }, [dashboard.options.branches, selectedTransferLot])

  const canTransferLots = isTransferEnabled && dashboard.options.branches.length > 1

  const sortedLots = useMemo(() => {
    const q = search.trim().toLowerCase()
    return [...dashboard.lots]
      .filter((lot) => {
        if (q) {
          const haystack = [
            lot.productName,
            lot.sku,
            lot.lotCode,
            lot.supplierName || '',
          ].join(' ').toLowerCase()
          if (!haystack.includes(q)) return false
        }
        if (statusFilter !== 'TODOS' && lot.status !== statusFilter) return false
        if (productFilter !== 'TODOS' && lot.productId !== productFilter) return false
        if (hasConsumoRTTab && usoServicioTecnicoFilter !== 'TODOS' && lot.productoUsoServicioTecnico !== usoServicioTecnicoFilter) return false
        return true
      })
      .sort(
        (a, b) => parseDateValue(b.receivedAt) - parseDateValue(a.receivedAt),
      )
  }, [dashboard.lots, search, statusFilter, productFilter, usoServicioTecnicoFilter, hasConsumoRTTab])
  const lotOptions = useMemo<SearchableOption[]>(
    () =>
      sortedLots.map((lot) => ({
        value: lot.id,
        title: `${lot.productName} · ${lot.lotCode}`,
        subtitle: `Disponible ${formatQuantity(lot.availableUnits)} · Reservado ${formatQuantity(lot.reservedUnits)} · Bloqueado ${formatQuantity(lot.blockedUnits)}`,
      })),
    [sortedLots],
  )
  const lotsTotalPages = Math.max(1, Math.ceil(sortedLots.length / lotsPageSize))
  const safeLotsPage = Math.min(lotsPage, lotsTotalPages)
  const lotsPageStart = (safeLotsPage - 1) * lotsPageSize
  const visibleLots = sortedLots.slice(lotsPageStart, lotsPageStart + lotsPageSize)

  const handleUnauthorized = useHandleUnauthorized('InventarioPage')

  const loadDashboard = useCallback(async () => {
    if (!accessToken) {
      return
    }

    setIsLoading(true)
    setDashboardError(null)
    const requestId = ++dashboardRequestRef.current

    try {
      const response = await inventoryService.getDashboard(accessToken, {
        branchId: inventoryBranchId || undefined,
        search,
        status: statusFilter === 'TODOS' ? undefined : statusFilter,
        productId: productFilter === 'TODOS' ? undefined : productFilter,
      })

      if (requestId === dashboardRequestRef.current) setDashboard(response)
    } catch (error) {
      if (requestId !== dashboardRequestRef.current) return
      if (error instanceof ApiError && error.status === 401) {
        await handleUnauthorized()
        return
      }

      setDashboardError(getApiErrorMessage(error))
      setDashboard(emptyDashboard)
    } finally {
      if (requestId === dashboardRequestRef.current) setIsLoading(false)
    }
  }, [
    accessToken,
    handleUnauthorized,
    productFilter,
    search,
    statusFilter,
    inventoryBranchId,
  ])

  useEffect(() => {
    void loadDashboard()
  }, [loadDashboard])

  const loadMovimientosRT = useCallback(async () => {
    if (!accessToken) return
    try {
      setMovimientosRTLoading(true)
      const res = await rtService.listMovimientosInventario({
        origen: 'SERVICIO_TECNICO',
      })
      setMovimientosRT(res.items || [])
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        await handleUnauthorized()
        return
      }
      if (!(err instanceof ApiNetworkError) && !(err instanceof ApiError)) throw err
    } finally {
      setMovimientosRTLoading(false)
    }
  }, [accessToken, handleUnauthorized])

  useEffect(() => {
    if (activeTab === 'consumo-rt') void loadMovimientosRT()
  }, [activeTab, loadMovimientosRT])

  useEffect(() => {
    setLotsPage(1)
  }, [productFilter, search, statusFilter, inventoryBranchId, usoServicioTecnicoFilter])

  function openAdjustDialog(lot?: InventoryLotView) {
    if (!canManageInventory) { toast.error('No tienes permiso para ajustar inventario.'); return }
    const lotId = lot?.id ?? dashboard.lots[0]?.id ?? ''
    const nextLot = lotId ? dashboard.lots.find((entry) => entry.id === lotId) ?? lot : lot
    const product =
      nextLot
        ? dashboard.options.products.find((entry) => entry.id === nextLot.productId) ?? null
        : null
    const presentacionId =
      product?.packaging?.basePresentationId ??
      product?.packaging?.presentations[0]?.id ??
      ''

    adjustForm.reset({
      ...defaultAdjustFormValues,
      lotId,
      presentacionId,
    })
    setIsAdjustDialogOpen(true)
  }

  useEffect(() => {
    if (pendingAction !== 'adjust') {
      return
    }

    if (isLoading) {
      return
    }

    if (dashboard.lots.length === 0) {
      return
    }

    openAdjustDialog(dashboard.lots[0])
    setPendingAction(null)
  }, [dashboard.lots, isLoading, pendingAction])

  function openTransferDialog(lot?: InventoryLotView) {
    const lotId = lot?.id ?? dashboard.lots[0]?.id ?? ''
    const nextLot = lotId ? dashboard.lots.find((entry) => entry.id === lotId) ?? lot : lot
    const product =
      nextLot
        ? dashboard.options.products.find((entry) => entry.id === nextLot.productId) ?? null
        : null
    const presentacionId =
      product?.packaging?.basePresentationId ??
      product?.packaging?.presentations[0]?.id ??
      ''

    transferForm.reset({
      ...defaultTransferFormValues,
      lotId,
      presentacionId,
    })
    setIsTransferDialogOpen(true)
  }

  async function handleAdjustLot(values: AdjustLotFormValues) {
    if (!accessToken) {
      toast.error('La sesión no está disponible.')
      return
    }

    const payload: AdjustInventoryLotPayload = {
      lotId: values.lotId,
      presentacionId: values.presentacionId,
      target: values.target,
      operation: values.operation,
      quantity: values.quantity,
      observaciones: values.observaciones.trim(),
    }

    setIsMutating(true)

    try {
      await inventoryService.adjustLot(accessToken, payload)
      toast.success('Movimiento operativo registrado correctamente.')
      setIsAdjustDialogOpen(false)
      adjustForm.reset(defaultAdjustFormValues)
      await loadDashboard()
      setMovementRevision((value) => value + 1)
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        await handleUnauthorized()
        return
      }

      toast.error(getApiErrorMessage(error))
    } finally {
      setIsMutating(false)
    }
  }

  async function handleTransferLot(values: TransferLotFormValues) {
    if (!accessToken) {
      toast.error('La sesión no está disponible.')
      return
    }

    const payload: TransferInventoryLotPayload = {
      lotId: values.lotId,
      destinationBranchId: values.destinationBranchId,
      presentacionId: values.presentacionId,
      quantity: values.quantity,
      destinationWarehouse: values.destinationWarehouse?.trim() || undefined,
      observaciones: values.observaciones?.trim() || undefined,
    }

    setIsMutating(true)

    try {
      await inventoryService.transferLot(accessToken, payload)
      toast.success('Transferencia registrada correctamente.')
      setIsTransferDialogOpen(false)
      transferForm.reset(defaultTransferFormValues)
      await loadDashboard()
      setMovementRevision((value) => value + 1)
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        await handleUnauthorized()
        return
      }

      toast.error(getApiErrorMessage(error))
    } finally {
      setIsMutating(false)
    }
  }

  async function handleRetireExpiredLot() {
    if (!accessToken || !expiredLotDialog) return
    const quantity = Number(expiredQuantity)
    if (!Number.isInteger(quantity) || quantity < 1 || expiredReason.trim().length < 3) {
      toast.error('Indica una cantidad disponible y el motivo del retiro.')
      return
    }
    setIsMutating(true)
    try {
      await inventoryService.retireExpiredLot(accessToken, { lotId: expiredLotDialog.id, quantity, reason: expiredReason.trim() })
      toast.success('Lote vencido retirado del stock vendible.')
      setExpiredQuantity(''); setExpiredReason(''); setExpiredLotDialog(null)
      await loadDashboard(); setMovementRevision((value) => value + 1)
    } catch (error) { toast.error(getApiErrorMessage(error)) }
    finally { setIsMutating(false) }
  }

  async function handleResolveExpiredLot(managementId: string, disposition: 'DEVUELTO' | 'DESTRUIDO') {
    if (!accessToken) return
    setIsMutating(true)
    try {
      await inventoryService.resolveExpiredLot(accessToken, { managementId, disposition, constancia: expiredProof.trim() || undefined })
      toast.success(disposition === 'DEVUELTO' ? 'Devolución registrada.' : 'Destrucción registrada.')
      setExpiredProof(''); setExpiredLotDialog(null)
      await loadDashboard(); setMovementRevision((value) => value + 1)
    } catch (error) { toast.error(getApiErrorMessage(error)) }
    finally { setIsMutating(false) }
  }

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-4 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-foreground"><Boxes className="h-5 w-5 text-primary" />Inventario</h1>
          <p className="mt-1 text-sm text-muted-foreground">Existencias, movimientos y alertas de tus lotes.</p>
          <p className="mt-2 inline-flex items-center gap-1.5 rounded-md border bg-muted/30 px-2 py-1 text-xs text-muted-foreground"><Building2 className="h-3.5 w-3.5" />{inventoryBranchId === 'ALL' ? 'Todas las sucursales' : dashboard.options.branches.find((branch) => branch.id === inventoryBranchId)?.name || activeBranchName || 'Sucursal actual'}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
        {canConsolidateInventory ? <Select value={inventoryBranchId || undefined} disabled={isMutating} onValueChange={(value) => {
          dashboardRequestRef.current += 1
          setInventoryBranchId(value); setLotsPage(1); setDashboard((current) => ({ ...emptyDashboard, options: current.options })); setIsAdjustDialogOpen(false); setIsTransferDialogOpen(false)
        }}><SelectTrigger className="h-11 w-[240px]" aria-label="Sucursal de inventario"><SelectValue placeholder="Seleccionar sucursal" /></SelectTrigger><SelectContent>
          <SelectItem value="ALL">Todas las sucursales</SelectItem>
          {dashboard.options.branches.length ? dashboard.options.branches.map((branch) => <SelectItem key={branch.id} value={branch.id}>{branch.name}</SelectItem>) : activeBranchId ? <SelectItem value={activeBranchId}>{activeBranchName || 'Sucursal actual'}</SelectItem> : null}
        </SelectContent></Select> : null}
        <Button variant="outline" className="min-h-11" aria-expanded={showSummary} onClick={() => setShowSummary(!showSummary)}>
          Resumen
          <ChevronDown className={`ml-1 h-4 w-4 transition-transform ${showSummary ? 'rotate-180' : ''}`} />
        </Button>
        </div>
      </div>

      {showSummary && (
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <div className="flex items-center gap-2 rounded-lg border bg-muted/30 px-3 py-2">
            <Boxes className="h-5 w-5 text-emerald-700 dark:text-emerald-400" />
            <div className="flex flex-col">
              <span className="text-lg font-bold text-foreground">{formatQuantity(dashboard.summary.totalAvailableUnits)}</span>
              <span className="text-xs text-muted-foreground">Disponible</span>
            </div>
          </div>
          <div className="flex items-center gap-2 rounded-lg border bg-muted/30 px-3 py-2">
            <SlidersHorizontal className="h-5 w-5 text-amber-700 dark:text-amber-400" />
            <div className="flex flex-col">
              <span className="text-lg font-bold text-foreground">{formatQuantity(dashboard.summary.totalReservedUnits)}</span>
              <span className="text-xs text-muted-foreground">Reservado</span>
            </div>
          </div>
          <div className="flex items-center gap-2 rounded-lg border bg-muted/30 px-3 py-2">
            <ShieldAlert className="h-5 w-5 text-destructive" />
            <div className="flex flex-col">
              <span className="text-lg font-bold text-foreground">{formatQuantity(dashboard.summary.totalBlockedUnits)}</span>
              <span className="text-xs text-muted-foreground">Bloqueado</span>
            </div>
          </div>
          <div className="flex items-center gap-2 rounded-lg border bg-muted/30 px-3 py-2">
            <TriangleAlert className="h-5 w-5 text-amber-700 dark:text-amber-400" />
            <div className="flex flex-col">
              <span className="text-lg font-bold text-foreground">{dashboard.summary.expiringSoonCount}</span>
              <span className="text-xs text-muted-foreground">Por vencer</span>
            </div>
          </div>
        </div>
      )}

      <Tabs value={activeTab} onValueChange={(value) => setActiveTab(value as InventoryTab)}>
        <TabsList className="h-auto max-w-full flex-nowrap justify-start gap-1 overflow-x-auto rounded-lg border p-1">
          <TabsTrigger value="lotes" className="min-h-11 gap-2"><Boxes className="h-4 w-4" />Stock por lotes</TabsTrigger>
          <TabsTrigger value="movimientos" className="min-h-11 gap-2"><History className="h-4 w-4" />Movimientos</TabsTrigger>
          <TabsTrigger value="alertas" className="min-h-11 gap-2"><TriangleAlert className="h-4 w-4" />Alertas y rotación</TabsTrigger>
          {hasConsumoRTTab ? (
            <TabsTrigger value="consumo-rt" className="min-h-11">
              <Wrench className="mr-1 h-4 w-4" /> Consumo ST
            </TabsTrigger>
          ) : null}
        </TabsList>

        <TabsContent value="lotes" className="space-y-4">
          <Card>
            <CardHeader className="flex flex-col gap-3 border-b p-4 xl:flex-row xl:items-center xl:justify-between">
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Boxes className="h-5 w-5 text-primary" />
                  Stock por lote
                </CardTitle>
                <CardDescription>
                  Disponible, reservado y bloqueado por producto y lote.
                </CardDescription>
              </div>

              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="min-h-11 border-amber-500/50 text-amber-800 hover:bg-amber-500/10 dark:text-amber-300"
                  onClick={() => openAdjustDialog()}
                  disabled={dashboard.lots.length === 0 || !canManageInventory}
                >
                  <SlidersHorizontal className="h-4 w-4" />
                  Ajustar lote
                </Button>
                {isTransferEnabled ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="min-h-11 border-primary/40 text-primary hover:bg-primary/5"
                    onClick={() => openTransferDialog()}
                    disabled={dashboard.lots.length === 0 || !canTransferLots}
                  >
                    <ArrowRightLeft className="h-4 w-4" />
                    Transferir stock
                  </Button>
                ) : null}

              </div>
            </CardHeader>

            <CardContent className="space-y-4 p-4">
              {dashboard.options.branches.length === 0 ||
              dashboard.options.products.length === 0 ? (
                <div className="flex items-start gap-3 rounded-2xl border border-warning/40 bg-warning/10 p-4 text-sm text-warning-foreground">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <div>
                    Necesitas una sucursal activa y productos registrados para consultar el inventario.
                  </div>
                </div>
              ) : null}

              <div className={`grid gap-3 md:grid-cols-2 ${hasConsumoRTTab ? 'xl:grid-cols-[minmax(0,1.4fr)_minmax(0,.7fr)_minmax(0,1fr)_minmax(0,1fr)]' : 'xl:grid-cols-[minmax(0,1.4fr)_minmax(0,.7fr)_minmax(0,1fr)]'}`}>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Buscar por producto, SKU, lote o proveedor"
                    className="h-11 pl-9"
                    aria-label="Buscar producto, SKU, lote o proveedor"
                  />
                </div>

                <Select
                  value={statusFilter}
                  onValueChange={(value) =>
                    setStatusFilter(value as 'TODOS' | InventoryLotStatus)
                  }
                >
                  <SelectTrigger className="h-11" aria-label="Filtrar estado del lote">
                    <SelectValue placeholder="Estado" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="TODOS">Todos los estados</SelectItem>
                    <SelectItem value="ACTIVO">Activo</SelectItem>
                    <SelectItem value="BLOQUEADO">Bloqueado</SelectItem>
                    <SelectItem value="VENCIDO">Vencido</SelectItem>
                    <SelectItem value="AGOTADO">Agotado</SelectItem>
                  </SelectContent>
                </Select>

                <Select value={productFilter} onValueChange={setProductFilter}>
                  <SelectTrigger className="h-11" aria-label="Filtrar producto">
                    <SelectValue placeholder="Producto" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="TODOS">Todos los productos</SelectItem>
                    {dashboard.options.products.map((product) => (
                      <SelectItem key={product.id} value={product.id}>
                        {product.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                {hasConsumoRTTab ? <Select
                  value={usoServicioTecnicoFilter}
                  onValueChange={(value) =>
                    setUsoServicioTecnicoFilter(value as 'TODOS' | UsoServicioTecnico)
                  }
                >
                  <SelectTrigger className="h-11" aria-label="Filtrar uso de servicio técnico">
                    <SelectValue placeholder="Uso Serv. Técnico" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="TODOS">Todos los usos</SelectItem>
                    <SelectItem value="SOLO_VENTA">Solo venta</SelectItem>
                    <SelectItem value="SERVICIO_TECNICO">Servicio técnico</SelectItem>
                    <SelectItem value="AMBOS">Ambos</SelectItem>
                  </SelectContent>
                </Select> : null}
              </div>

              {isLoading ? (
                <div className="flex min-h-56 items-center justify-center rounded-2xl border">
                  <Loader className="h-7 w-7" />
                </div>
              ) : dashboardError ? (
                <div className="rounded-2xl border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive">
                  {dashboardError}
                </div>
              ) : dashboard.lots.length === 0 ? (
                <div className="rounded-2xl border border-dashed p-10 text-center">
                  <p className="text-sm font-medium text-foreground">
                    Aún no hay lotes registrados con los filtros actuales.
                  </p>
                  <p className="mt-1 text-small text-muted-foreground">
                    Registra una compra o realiza la carga inicial para empezar el control real del inventario.
                  </p>
                </div>
              ) : (
                <>
                  {isTransferEnabled && !canTransferLots ? (
                    <div className="rounded-2xl border border-warning/40 bg-warning/10 p-4 text-sm text-warning-foreground">
                      Agrega al menos una segunda sucursal para habilitar transferencias entre locales.
                    </div>
                  ) : null}

                  <div className="space-y-3">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Producto</TableHead>
                          <TableHead>Lote</TableHead>
                          <TableHead className="hidden xl:table-cell">Ubicación</TableHead>
                          <TableHead>Stock</TableHead>
                          <TableHead>Vencimiento / costo</TableHead>
                          <TableHead>Estado</TableHead>
                          <TableHead className="text-right">Acción</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {visibleLots.map((lot) => (
                          <TableRow
                            key={lot.id}
                            className={canManageInventory ? 'cursor-pointer hover:bg-primary/5' : ''}
                            onClick={() => { if (canManageInventory) openAdjustDialog(lot) }}
                          >
                            <TableCell>
                              <div className="space-y-1">
                                <p className="min-w-[140px] max-w-[240px] break-words font-medium text-foreground">{lot.productName}</p>
                                <p className="text-small text-muted-foreground">
                                  {lot.sku} · {lot.unitSymbol}
                                </p>
                                {inventoryBranchId === 'ALL' ? <Badge variant="outline">{lot.branchName}</Badge> : null}
                              </div>
                            </TableCell>
                            <TableCell>
                              <div className="space-y-1">
                                <p className="max-w-[160px] break-words font-medium text-foreground">{lot.lotCode}</p>
                                <p className="hidden text-xs text-muted-foreground xl:block">
                                  {lot.supplierName}
                                </p>
                                <p className="max-w-[160px] break-words text-xs text-muted-foreground xl:hidden">{lot.warehouseName || 'Sin ubicación'}</p>
                              </div>
                            </TableCell>
                            <TableCell className="hidden xl:table-cell">
                              <div className="space-y-1">
                                <p className="font-medium text-foreground">
                                  {lot.warehouseName || 'Sin ubicación'}
                                </p>
                              </div>
                            </TableCell>
                            <TableCell>
                              <div className="space-y-1">
                                <p className="whitespace-nowrap font-semibold tabular-nums text-foreground">
                                  {formatQuantity(lot.availableUnits)} disponibles
                                </p>
                                <p className="text-xs text-muted-foreground">Reservado: {formatQuantity(lot.reservedUnits)}</p>
                                <p className={`text-xs ${lot.blockedUnits > 0 ? 'text-destructive' : 'text-muted-foreground'}`}>Bloqueado: {formatQuantity(lot.blockedUnits)}</p>
                              </div>
                            </TableCell>
                            <TableCell>
                              <div className="space-y-1">
                                <p className={`flex items-center gap-1.5 whitespace-nowrap text-sm font-medium ${lot.status === 'VENCIDO' ? 'text-destructive' : lot.expiresSoon ? 'text-amber-700 dark:text-amber-400' : 'text-foreground'}`}><CalendarClock className="h-4 w-4 shrink-0" />{formatDate(lot.expiryDate)}</p>
                                <p className="whitespace-nowrap text-xs text-muted-foreground">Costo: {formatCurrency(lot.unitCost)}</p>
                              </div>
                            </TableCell>
                            <TableCell>
                              <div className="flex flex-wrap gap-2">
                                <Badge variant={getLotStatusVariant(lot.status)}>
                                  {lot.status}
                                </Badge>
                                {lot.expiresSoon ? (
                                  <Badge variant="warning">Por vencer</Badge>
                                ) : null}
                              </div>
                            </TableCell>
                            <TableCell className="text-right">
                              <div className="flex justify-end gap-1">
                                {(lot.status === 'VENCIDO' || lot.expiredHandling.length > 0) && canManageInventory ? <Button type="button" variant="outline" size="sm" className="h-10 border-amber-500/50 text-amber-800 dark:text-amber-300" onClick={(event) => { event.stopPropagation(); setExpiredLotDialog(lot); setExpiredQuantity(''); setExpiredReason(''); setExpiredProof('') }}>Gestionar vencido</Button> : null}
                                <Button type="button" variant="outline" size="icon" className="h-11 w-11" disabled={!canManageInventory} title="Ajustar lote" aria-label={`Ajustar lote ${lot.lotCode} de ${lot.productName}`} onClick={(event) => { event.stopPropagation(); openAdjustDialog(lot) }}><SlidersHorizontal className="h-4 w-4" /></Button>
                              </div>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>

                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <p className="text-small text-muted-foreground">
                        Mostrando {lotsPageStart + 1}-
                        {Math.min(lotsPageStart + lotsPageSize, sortedLots.length)} de{' '}
                        {sortedLots.length}
                      </p>
                      <div className="flex items-center justify-end gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setLotsPage((current) => Math.max(1, current - 1))}
                          disabled={safeLotsPage <= 1}
                        >
                          <ChevronLeft className="h-4 w-4" />Anterior
                        </Button>
                        <span className="text-small text-muted-foreground">
                          Página {safeLotsPage} de {lotsTotalPages}
                        </span>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            setLotsPage((current) => Math.min(lotsTotalPages, current + 1))
                          }
                          disabled={safeLotsPage >= lotsTotalPages}
                        >
                          Siguiente<ChevronRight className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="movimientos" className="space-y-4">
          <InventoryMovementsCard key={inventoryBranchId} accessToken={accessToken} branchId={inventoryBranchId} refreshKey={movementRevision} />
        </TabsContent>

        <TabsContent value="alertas" className="space-y-4">
          <div className="grid items-start gap-4 xl:grid-cols-2">
            <Card>
              <CardHeader className="border-b p-4">
                <CardTitle className="flex items-center gap-2">
                  <TriangleAlert className="h-5 w-5 text-amber-700 dark:text-amber-400" />
                  Alertas operativas
                </CardTitle>
                <CardDescription>
                  Lotes que requieren atención por vencimiento, bloqueo o falta de disponibilidad.
                </CardDescription>
              </CardHeader>
              <CardContent className="max-h-[480px] space-y-3 overflow-y-auto p-4">
                {dashboard.alerts.length === 0 ? (
                  <div className="rounded-2xl border border-dashed p-6 text-small text-muted-foreground">
                    No hay alertas activas con los filtros actuales.
                  </div>
                ) : (
                  dashboard.alerts.map((alert) => (
                    <div key={alert.id} className="rounded-2xl border p-4">
                      <div className="flex items-start justify-between gap-4">
                        <div>
                          <p className="font-medium text-foreground">{alert.productName}</p>
                          <p className="mt-1 text-small text-muted-foreground">
                            {alert.lotCode} · {alert.branchName} · {alert.warehouseName}
                          </p>
                          <p className="mt-1 text-small text-muted-foreground">
                            Disponible {formatQuantity(alert.availableUnits)} · vence{' '}
                            {formatDate(alert.expiryDate)}
                          </p>
                        </div>
                        <Badge variant={getAlertVariant(alert.alertType)}>
                          {alert.alertType.replaceAll('_', ' ')}
                        </Badge>
                      </div>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="border-b p-4">
                <CardTitle className="flex items-center gap-2">
                  <ShieldAlert className="h-5 w-5 text-primary" />
                  Primero en vencer
                </CardTitle>
                <CardDescription>
                  Prioridad por vencimiento entre los lotes consultados; a igual fecha, primero el recibido antes.
                </CardDescription>
              </CardHeader>
              <CardContent className="max-h-[480px] space-y-3 overflow-y-auto p-4">
                {dashboard.fifoCandidates.length === 0 ? (
                  <div className="rounded-2xl border border-dashed p-6 text-small text-muted-foreground">
                    Aquí aparecerán los lotes disponibles y no vencidos, ordenados por su vencimiento.
                  </div>
                ) : (
                  dashboard.fifoCandidates.map((lot, index) => (
                    <div key={lot.id} className="rounded-2xl border p-4">
                      <div>
                        <p className="font-medium text-foreground">
                          {index + 1}. {lot.productName}
                        </p>
                        <p className="mt-1 text-small text-muted-foreground">
                          {lot.lotCode} · {formatQuantity(lot.availableUnits)} disponibles · vence{' '}
                          {formatDate(lot.expiryDate)}
                        </p>
                      </div>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {hasConsumoRTTab ? (
          <TabsContent value="consumo-rt" className="space-y-6">
            <AuthorizationGate permission="consumoInventarioRT.write">
            <Card>
              <CardHeader className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <Wrench className="h-5 w-5 text-primary" /> Consumo de Repuestos · Servicio Técnico
                  </CardTitle>
                  <CardDescription>
                    Movimientos de inventario asociados a Órdenes de Servicio (Consumo y Devolución).
                  </CardDescription>
                </div>
                <Button
                  variant="outline"
                  size="xl"
                  className="min-h-[48px]"
                  onClick={() => void loadMovimientosRT()}
                >
                  <RefreshCcw className="mr-2 h-5 w-5" /> Actualizar
                </Button>
              </CardHeader>
              <CardContent className="p-4">
                {movimientosRTLoading ? (
                  <div className="flex min-h-56 items-center justify-center rounded-2xl border">
                    <Loader className="h-7 w-7" />
                  </div>
                ) : movimientosRT.length === 0 ? (
                  <div className="rounded-2xl border border-dashed p-10 text-center">
                    <p className="text-sm font-medium text-foreground">
                      Sin movimientos de consumo/devolución por Órdenes de Servicio.
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Cuando una Orden de Servicio consuma repuestos, quedará registrada aquí con vínculo a la OS.
                    </p>
                  </div>
                ) : (
                  <div className="overflow-hidden rounded-xl border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Fecha</TableHead>
                          <TableHead>Tipo</TableHead>
                          <TableHead>Producto / Lote</TableHead>
                          <TableHead className="text-right">Cantidad</TableHead>
                          <TableHead>Orden Servicio</TableHead>
                          <TableHead>Técnico</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {movimientosRT.map((m) => (
                          <TableRow key={m.id}>
                            <TableCell className="text-xs text-muted-foreground">
                              {typeof m.createdAt === 'string' && m.createdAt
                                ? new Date(m.createdAt).toLocaleString('es-PE', {
                                    year: 'numeric',
                                    month: '2-digit',
                                    day: '2-digit',
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })
                                : '—'}
                            </TableCell>
                            <TableCell>
                              <Badge
                                variant={
                                  m.tipoMovimiento === 'SERVICIO_TECNICO_CONSUMO'
                                    ? 'default'
                                    : m.tipoMovimiento === 'SERVICIO_TECNICO_DEVOLUCION'
                                      ? 'info'
                                      : 'outline'
                                }
                              >
                                {m.tipoMovimiento === 'SERVICIO_TECNICO_CONSUMO'
                                  ? 'Consumo OS'
                                  : m.tipoMovimiento === 'SERVICIO_TECNICO_DEVOLUCION'
                                    ? 'Devolución OS'
                                    : (m.tipoMovimiento as string)}
                              </Badge>
                            </TableCell>
                            <TableCell>
                              <div className="space-y-0.5">
                                <p className="font-medium">{m.productoNombre || '—'}</p>
                                <p className="text-xs text-muted-foreground">
                                  Lote: {m.loteCodigo || '—'}
                                </p>
                              </div>
                            </TableCell>
                            <TableCell className="text-right font-medium">
                              {m.cantidadSigno ?? (m.tipoMovimiento === 'SERVICIO_TECNICO_DEVOLUCION' ? '+' : '-')}
                              {Math.abs(m.cantidad ?? 0)}
                            </TableCell>
                            <TableCell>
                              {m.ordenServicioNumero ? (
                                <span className="inline-flex items-center rounded-md bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
                                  {m.ordenServicioNumero}
                                </span>
                              ) : (
                                '—'
                              )}
                            </TableCell>
                            <TableCell className="text-sm text-muted-foreground">
                              {m.tecnicoNombre || '—'}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </CardContent>
            </Card>
            </AuthorizationGate>
          </TabsContent>
        ) : null}
      </Tabs>

      <SidePanel
        open={isAdjustDialogOpen}
        onOpenChange={(open) => {
          setIsAdjustDialogOpen(open)
          if (!open) {
            adjustForm.reset(defaultAdjustFormValues)
          }
        }}
      >
        <SidePanelContent className="p-0" onPointerDownOutside={(event) => event.preventDefault()} onEscapeKeyDown={(event) => event.preventDefault()}>
          <form className="flex h-full min-h-0 flex-col" onSubmit={adjustForm.handleSubmit(handleAdjustLot)}>
            <div className="flex items-start justify-between gap-4 border-b bg-popover px-6 py-4">
              <div className="space-y-1">
                <p className="text-base font-semibold text-foreground">Ajuste operativo de lote</p>
                <p className="text-sm text-muted-foreground">
                  Mueve stock disponible, reservado o bloqueado sin salir del módulo.
                </p>
              </div>
              <SidePanelClose asChild>
                <Button type="button" variant="ghost" size="icon" className="h-11 w-11">
                  <X className="h-4 w-4" />
                  <span className="sr-only">Cerrar</span>
                </Button>
              </SidePanelClose>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
              <div className="space-y-5">
                <div className="space-y-2">
                  <label className="text-sm font-medium">Lote</label>
                  <Controller
                    control={adjustForm.control}
                    name="lotId"
                    render={({ field }) => (
                      <SearchableSelect
                        value={field.value || undefined}
                        onValueChange={(nextValue) => {
                          field.onChange(nextValue)
                          const nextLot =
                            dashboard.lots.find((entry) => entry.id === nextValue) ?? null
                          const product =
                            nextLot
                              ? dashboard.options.products.find(
                                  (entry) => entry.id === nextLot.productId,
                                ) ?? null
                              : null
                          const presentacionId =
                            product?.packaging?.basePresentationId ??
                            product?.packaging?.presentations[0]?.id ??
                            ''
                          adjustForm.setValue('presentacionId', presentacionId, {
                            shouldDirty: true,
                            shouldValidate: true,
                          })
                        }}
                        options={lotOptions}
                        placeholder="Buscar producto, SKU o código de lote..."
                        searchPlaceholder="Buscar producto, SKU o código de lote..."
                        emptyMessage="No se encontraron lotes con ese texto."
                      />
                    )}
                  />
                  <FieldError message={adjustForm.formState.errors.lotId?.message} />
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-medium">Presentación</label>
                  <Controller
                    control={adjustForm.control}
                    name="presentacionId"
                    render={({ field }) => (
                      <Select value={field.value || undefined} onValueChange={field.onChange}>
                        <SelectTrigger>
                          <SelectValue placeholder="Seleccionar" />
                        </SelectTrigger>
                        <SelectContent>
                          {(selectedAdjustProduct?.packaging?.presentations ?? [])
                            .filter(
                              (entry) => entry.factorToBase !== null && entry.factorToBase > 0,
                            )
                            .map((entry) => (
                              <SelectItem key={entry.id} value={entry.id}>
                                {entry.name}
                              </SelectItem>
                            ))}
                        </SelectContent>
                      </Select>
                    )}
                  />
                  <FieldError message={adjustForm.formState.errors.presentacionId?.message} />
                </div>

                <div className="rounded-2xl border bg-muted/25 p-4">
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                    Stock actual
                  </p>
                  <div className="mt-3 grid grid-cols-3 gap-3">
                    <div className="space-y-1 rounded-xl bg-card px-3 py-2 text-center shadow-sm ring-1 ring-border/40">
                      <p className="text-[11px] font-medium text-muted-foreground">Disponible</p>
                      <p className="text-lg font-bold text-emerald-600 dark:text-emerald-400">
                        {formatQuantity(selectedAdjustLot?.availableUnits ?? 0)}
                      </p>
                    </div>
                    <div className="space-y-1 rounded-xl bg-card px-3 py-2 text-center shadow-sm ring-1 ring-border/40">
                      <p className="text-[11px] font-medium text-muted-foreground">Reservado</p>
                      <p className="text-lg font-bold text-amber-600 dark:text-amber-400">
                        {formatQuantity(selectedAdjustLot?.reservedUnits ?? 0)}
                      </p>
                    </div>
                    <div className="space-y-1 rounded-xl bg-card px-3 py-2 text-center shadow-sm ring-1 ring-border/40">
                      <p className="text-[11px] font-medium text-muted-foreground">Bloqueado</p>
                      <p className="text-lg font-bold text-rose-600 dark:text-rose-400">
                        {formatQuantity(selectedAdjustLot?.blockedUnits ?? 0)}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="grid gap-3 md:grid-cols-3">
                  <div className="space-y-2">
                    <label className="text-sm font-medium">Tipo de stock</label>
                    <Controller
                      control={adjustForm.control}
                      name="target"
                      render={({ field }) => (
                        <Select value={field.value} onValueChange={field.onChange}>
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="DISPONIBLE">Disponible</SelectItem>
                            <SelectItem value="RESERVADO">Reservado</SelectItem>
                            <SelectItem value="BLOQUEADO">Bloqueado</SelectItem>
                          </SelectContent>
                        </Select>
                      )}
                    />
                  </div>

                  <div className="space-y-2">
                    <label className="text-sm font-medium">Operación</label>
                    <Controller
                      control={adjustForm.control}
                      name="operation"
                      render={({ field }) => (
                        <Select value={field.value} onValueChange={field.onChange}>
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="SUMAR">Sumar</SelectItem>
                            <SelectItem value="RESTAR">Restar</SelectItem>
                          </SelectContent>
                        </Select>
                      )}
                    />
                  </div>

                  <div className="space-y-2">
                    <label className="text-sm font-medium">Cantidad</label>
                    <Input
                      type="number"
                      min={1}
                      step="1"
                      {...adjustForm.register('quantity', { valueAsNumber: true })}
                    />
                    <FieldError message={adjustForm.formState.errors.quantity?.message} />
                  </div>
                </div>

                <div className="rounded-2xl border border-primary/30 bg-primary/5 p-4">
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">
                    Vista previa
                  </p>
                  <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
                    <div>
                      <p className="text-[11px] font-medium uppercase text-muted-foreground">
                        {adjustTarget === 'DISPONIBLE'
                          ? 'Disponible actual'
                          : adjustTarget === 'RESERVADO'
                            ? 'Reservado actual'
                            : 'Bloqueado actual'}
                      </p>
                      <p className="mt-1 text-lg font-bold text-foreground">
                        {formatQuantity(
                          adjustTarget === 'DISPONIBLE'
                            ? selectedAdjustLot?.availableUnits ?? 0
                            : adjustTarget === 'RESERVADO'
                              ? selectedAdjustLot?.reservedUnits ?? 0
                              : selectedAdjustLot?.blockedUnits ?? 0,
                        )}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] font-medium uppercase text-muted-foreground">
                        {adjustTarget === 'DISPONIBLE'
                          ? 'Nuevo disponible'
                          : adjustTarget === 'RESERVADO'
                            ? 'Nuevo reservado'
                            : 'Nuevo bloqueado'}
                      </p>
                      <p
                        className={
                          'mt-1 text-lg font-bold ' +
                          (adjustTarget === 'DISPONIBLE'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : adjustTarget === 'RESERVADO'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-rose-600 dark:text-rose-400')
                        }
                      >
                        {formatQuantity(
                          adjustTarget === 'DISPONIBLE'
                            ? adjustmentPreview.availableUnits
                            : adjustTarget === 'RESERVADO'
                              ? adjustmentPreview.reservedUnits
                              : adjustmentPreview.blockedUnits,
                        )}
                      </p>
                    </div>
                  </div>
                  {selectedAdjustLot &&
                  Number.isFinite(adjustQuantity) &&
                  Number(adjustQuantity) > 0 &&
                  adjustOperation === 'RESTAR' &&
                  adjustTarget === 'DISPONIBLE' &&
                  adjustmentPreview.availableUnits < 0 ? (
                    <p className="mt-3 rounded-lg bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive">
                      No puedes restar una cantidad mayor al stock disponible.
                    </p>
                  ) : null}
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-medium">Motivo del ajuste <span className="text-destructive">*</span></label>
                  <Textarea
                    {...adjustForm.register('observaciones')}
                    placeholder="Motivo del ajuste (ej: diferencia en conteo físico, producto dañado, corrección de inventario)."
                    rows={2} className="min-h-20 resize-y"
                  />
                  <FieldError message={adjustForm.formState.errors.observaciones?.message} />
                </div>
              </div>
            </div>

            <div className="border-t bg-popover px-6 py-4">
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setIsAdjustDialogOpen(false)
                    adjustForm.reset(defaultAdjustFormValues)
                  }}
                  disabled={isMutating}
                >
                  Cancelar
                </Button>
                <Button type="submit" variant="success" className="min-h-11" disabled={isMutating}>
                  {isMutating ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Registrando...
                    </>
                  ) : (
                    <>
                      <SlidersHorizontal className="h-4 w-4" />
                      Aplicar ajuste
                    </>
                  )}
                </Button>
              </div>
            </div>
          </form>
        </SidePanelContent>
      </SidePanel>

      <SidePanel open={Boolean(expiredLotDialog)} onOpenChange={(open) => { if (!open) setExpiredLotDialog(null) }}>
        <SidePanelContent className="p-0" onPointerDownOutside={(event) => event.preventDefault()} onEscapeKeyDown={(event) => event.preventDefault()}>
          {expiredLotDialog ? <div className="flex h-full min-h-0 flex-col">
            <div className="flex items-start justify-between border-b bg-popover px-6 py-4">
              <div><p className="font-semibold">Gestión de lote vencido</p><p className="text-sm text-muted-foreground">{expiredLotDialog.productName} · Lote {expiredLotDialog.lotCode}</p></div>
              <SidePanelClose asChild><Button variant="outline" size="icon" className="h-10 w-10"><X className="h-4 w-4" /></Button></SidePanelClose>
            </div>
            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5">
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm">Las unidades retiradas pasan a stock bloqueado y dejan de estar disponibles para venta. La devolución o destrucción se registra después.</div>
              <div className="rounded-xl border p-4"><h3 className="font-medium">Retirar del stock vendible</h3><p className="mt-1 text-sm text-muted-foreground">Disponible ahora: {formatQuantity(expiredLotDialog.availableUnits)} {expiredLotDialog.unitSymbol}</p>
                <label className="mt-3 block text-sm font-medium">Cantidad</label><Input type="number" min="1" max={expiredLotDialog.availableUnits} step="1" value={expiredQuantity} onChange={(event) => setExpiredQuantity(event.target.value)} disabled={expiredLotDialog.availableUnits < 1} />
                <label className="mt-3 block text-sm font-medium">Motivo del retiro</label><Textarea rows={2} maxLength={255} value={expiredReason} onChange={(event) => setExpiredReason(event.target.value)} placeholder="Ej.: vencimiento detectado en revisión de anaquel" />
                <Button className="mt-3" disabled={isMutating || expiredLotDialog.availableUnits < 1} onClick={() => void handleRetireExpiredLot()}>Registrar retiro</Button>
              </div>
              <div className="space-y-3"><h3 className="font-medium">Retiros y disposición</h3>
                {expiredLotDialog.expiredHandling.length === 0 ? <p className="text-sm text-muted-foreground">Aún no hay retiros registrados para este lote.</p> : expiredLotDialog.expiredHandling.map((handling) => <div key={handling.id} className="rounded-xl border p-3 text-sm">
                  <div className="flex items-center justify-between"><span>{formatQuantity(handling.quantity)} {expiredLotDialog.unitSymbol}</span><Badge variant={handling.status === 'RETIRADO' ? 'warning' : 'outline'}>{handling.status === 'RETIRADO' ? 'Retirado · pendiente' : handling.status === 'DEVUELTO' ? 'Devuelto' : 'Destruido'}</Badge></div>
                  <p className="mt-1 text-muted-foreground">Motivo: {handling.reason}</p>
                  {handling.proof ? <p className="text-muted-foreground">Constancia: {handling.proof}</p> : null}
                  {handling.status === 'RETIRADO' ? <div className="mt-3 space-y-2"><label className="block text-sm font-medium">Constancia o referencia (opcional)</label><Input maxLength={255} value={expiredProof} onChange={(event) => setExpiredProof(event.target.value)} placeholder="Documento, guía o acta"/><div className="flex flex-wrap gap-2"><Button variant="outline" disabled={isMutating} onClick={() => void handleResolveExpiredLot(handling.id, 'DEVUELTO')}>Marcar devuelto</Button><Button variant="danger" disabled={isMutating} onClick={() => void handleResolveExpiredLot(handling.id, 'DESTRUIDO')}>Marcar destruido</Button></div></div> : null}
                </div>)}
              </div>
            </div>
          </div> : null}
        </SidePanelContent>
      </SidePanel>

      {isTransferEnabled ? (
        <SidePanel
          open={isTransferDialogOpen}
          onOpenChange={(open) => {
            setIsTransferDialogOpen(open)
            if (!open) {
              transferForm.reset(defaultTransferFormValues)
            }
          }}
        >
          <SidePanelContent className="p-0">
            <form
              className="flex h-full min-h-0 flex-col"
              onSubmit={transferForm.handleSubmit(handleTransferLot)}
            >
            <div className="flex items-start justify-between gap-4 border-b bg-popover px-6 py-4">
              <div className="space-y-1">
                <p className="text-base font-semibold text-foreground">
                  Transferir stock entre sucursales
                </p>
                <p className="text-sm text-muted-foreground">
                  Mueve stock disponible del lote y conserva la trazabilidad del mismo número de lote.
                </p>
              </div>
              <SidePanelClose asChild>
                <Button type="button" variant="ghost" size="icon" className="h-11 w-11">
                  <X className="h-4 w-4" />
                  <span className="sr-only">Cerrar</span>
                </Button>
              </SidePanelClose>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
              <div className="grid gap-6">
                <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2 md:col-span-2">
                <label className="text-sm font-medium">Lote origen</label>
                <Controller
                  control={transferForm.control}
                  name="lotId"
                  render={({ field }) => (
                    <SearchableSelect
                      value={field.value || undefined}
                      onValueChange={(nextValue) => {
                        field.onChange(nextValue)
                        const nextLot =
                          dashboard.lots.find((entry) => entry.id === nextValue) ?? null
                        const product =
                          nextLot
                            ? dashboard.options.products.find(
                                (entry) => entry.id === nextLot.productId,
                              ) ?? null
                            : null
                        const presentacionId =
                          product?.packaging?.basePresentationId ??
                          product?.packaging?.presentations[0]?.id ??
                          ''
                        transferForm.setValue('presentacionId', presentacionId, {
                          shouldDirty: true,
                          shouldValidate: true,
                        })
                      }}
                      options={lotOptions}
                      placeholder="Buscar producto, SKU o código de lote..."
                      searchPlaceholder="Buscar producto, SKU o código de lote..."
                      emptyMessage="No se encontraron lotes con ese texto."
                    />
                  )}
                />
                <FieldError message={transferForm.formState.errors.lotId?.message} />
              </div>

              <div className="space-y-2">
                <label className="text-sm font-medium">Presentación</label>
                <Controller
                  control={transferForm.control}
                  name="presentacionId"
                  render={({ field }) => (
                    <Select value={field.value || undefined} onValueChange={field.onChange}>
                      <SelectTrigger>
                        <SelectValue placeholder="Selecciona presentación" />
                      </SelectTrigger>
                      <SelectContent>
                        {(selectedTransferProduct?.packaging?.presentations ?? [])
                          .filter(
                            (entry) =>
                              entry.factorToBase !== null && entry.factorToBase > 0,
                          )
                          .map((entry) => (
                            <SelectItem key={entry.id} value={entry.id}>
                              {entry.name}
                            </SelectItem>
                          ))}
                      </SelectContent>
                    </Select>
                  )}
                />
                <FieldError
                  message={transferForm.formState.errors.presentacionId?.message}
                />
              </div>

              <div className="rounded-2xl border bg-muted/20 p-4 md:col-span-2">
                <p className="text-sm font-medium text-foreground">
                  {selectedTransferLot
                    ? `${selectedTransferLot.productName} · ${selectedTransferLot.lotCode}`
                    : 'Selecciona un lote para ver el resumen'}
                </p>
                <p className="mt-2 text-small text-muted-foreground">
                  Disponible {formatQuantity(selectedTransferLot?.availableUnits ?? 0)}
                </p>
              </div>

              <div className="space-y-2">
                <label className="text-sm font-medium">Sucursal origen</label>
                <Input value={activeBranchName || 'Sin sucursal'} disabled />
              </div>

              <div className="space-y-2">
                <label className="text-sm font-medium">Sucursal destino</label>
                <Controller
                  control={transferForm.control}
                  name="destinationBranchId"
                  render={({ field }) => (
                    <Select value={field.value || undefined} onValueChange={field.onChange}>
                      <SelectTrigger>
                        <SelectValue placeholder="Seleccionar" />
                      </SelectTrigger>
                      <SelectContent>
                        {destinationBranchOptions.map((branch) => (
                          <SelectItem key={branch.id} value={branch.id}>
                            {branch.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
                <FieldError
                  message={transferForm.formState.errors.destinationBranchId?.message}
                />
              </div>

              <div className="space-y-2">
                <label className="text-sm font-medium">Cantidad a transferir</label>
                <Input
                  type="number"
                  step="1"
                  {...transferForm.register('quantity', { valueAsNumber: true })}
                />
                <FieldError message={transferForm.formState.errors.quantity?.message} />
              </div>

              <div className="space-y-2 md:col-span-2">
                <label className="text-sm font-medium">Almacén destino</label>
                <Input
                  {...transferForm.register('destinationWarehouse')}
                  placeholder={
                    transferWarehouseSuggestions[0]?.name ??
                    'Mostrador principal / tránsito / refrigerado'
                  }
                />
                {transferWarehouseSuggestions.length > 0 ? (
                  <p className="text-xs text-muted-foreground">
                    Sugerencias:{' '}
                    {transferWarehouseSuggestions
                      .map((warehouse) => warehouse.name)
                      .join(', ')}
                  </p>
                ) : null}
                <FieldError
                  message={transferForm.formState.errors.destinationWarehouse?.message}
                />
              </div>

              <div className="space-y-2 md:col-span-2">
                <label className="text-sm font-medium">Observaciones</label>
                <Textarea
                  {...transferForm.register('observaciones')}
                  placeholder="Motivo o contexto de la transferencia"
                  rows={2} className="min-h-20 resize-y"
                />
                <FieldError message={transferForm.formState.errors.observaciones?.message} />
              </div>
            </div>
              </div>
            </div>

            <div className="border-t bg-popover px-6 py-4">
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setIsTransferDialogOpen(false)
                    transferForm.reset(defaultTransferFormValues)
                  }}
                  disabled={isMutating}
                >
                  Cancelar
                </Button>
                <Button type="submit" variant="success" className="min-h-11" disabled={isMutating}>
                  {isMutating ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Registrando...
                    </>
                  ) : (
                    <>
                      <ArrowRightLeft className="h-4 w-4" />
                      Confirmar transferencia
                    </>
                  )}
                </Button>
              </div>
            </div>
          </form>
          </SidePanelContent>
        </SidePanel>
      ) : null}
    </div>
  )
}
