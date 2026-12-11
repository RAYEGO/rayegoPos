import { zodResolver } from '@hookform/resolvers/zod'
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { z } from 'zod'
import { Eye, X } from 'lucide-react'
import {
  CreditCard,
  MoreVertical,
  Edit,
  MonitorCog,
  Plus,
  Search,
  ShieldCheck,
  ShieldAlert,
  Trash2,
  Wrench,
  Users,
  History,
  Wallet,
  Award,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardTitle,
} from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Loader } from '@/components/ui/loader'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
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
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { AuthorizationGate } from '@/components/auth/AuthorizationGate'
import { useAuth } from '@/hooks/useAuth'
import { useBusinessFeatures } from '@/hooks/useBusinessFeatures'
import { useHandleUnauthorized } from '@/hooks/useHandleUnauthorized'
import { ApiError, ApiNetworkError } from '@/services/apiClient'
import { customersService } from '@/services/customersService'
import { rtService } from '@/services/rtService'
import type {
  CustomerAccountStatementResponse,
  CustomerItem,
  CustomerSalesResponse,
  CustomerStatusFilter,
  CustomersDashboardResponse,
  RegisterCustomerPaymentPayload,
} from '@/types/customers'
import type {
  ClienteEquipo,
  GarantiaOrden,
  OrdenPago,
  OrdenServicio,
} from '@/types/rayegotech'
import { toast } from 'sonner'
import { PaymentMethodButtons } from '@/components/ui/payment-method-buttons'
import { CustomerFormDialog } from '@/components/customers/CustomerFormDialog'
import { SaleDetailsDialog } from '@/components/sales/SaleDetailsDialog'

const customerPaymentSchema = z
  .object({
    monto: z
      .number({
        message: 'Ingresa un monto válido.',
      })
      .min(0.01, 'El monto debe ser mayor a 0.'),
    formaPagoId: z.string().min(1, 'Selecciona un medio de pago.'),
    referenciaExterna: z.string().max(120).optional().nullable(),
    observaciones: z.string().max(255).optional().nullable(),
  })

type CustomerPaymentFormValues = z.infer<typeof customerPaymentSchema>

const defaultDashboard: CustomersDashboardResponse = {
  summary: {
    totalCustomers: 0,
    activeCustomers: 0,
    inactiveCustomers: 0,
    withDocument: 0,
    withPhone: 0,
  },
  customers: [],
  options: {
    tiposPersona: [],
    tiposDocumento: [],
  },
}

function formatCurrency(value: number) {
  return new Intl.NumberFormat('es-PE', {
    style: 'currency',
    currency: 'PEN',
    minimumFractionDigits: 2,
  }).format(value)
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

function getCustomerStatusVariant(isActive: boolean) {
  return isActive ? 'success' : 'outline'
}

function getCustomerDisplayName(customer: CustomerItem) {
  return customer.nombreCompleto ?? customer.razonSocial ?? 'Cliente'
}

function getCustomerSearchTokens(customer: CustomerItem) {
  return [
    getCustomerDisplayName(customer),
    customer.numeroDocumento ?? '',
    customer.telefono ?? '',
    customer.email ?? '',
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
}

function formatDateTime(value: string) {
  return new Intl.DateTimeFormat('es-PE', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value))
}

function getSaleStatusVariant(status: string) {
  if (status === 'COBRADA') return 'success'
  if (status === 'EMITIDA') return 'info'
  if (status === 'BORRADOR') return 'warning'
  return 'destructive'
}

function getSaleStatusLabel(status: string) {
  if (status === 'COBRADA') return 'COBRADA'
  if (status === 'EMITIDA') return 'EMITIDA'
  if (status === 'BORRADOR') return 'BORRADOR'
  return 'ANULADA'
}

function CustomerAutocomplete({
  customers,
  value,
  onValueChange,
  placeholder,
}: {
  customers: CustomerItem[]
  value: string
  onValueChange: (value: string) => void
  placeholder: string
}) {
  const [query, setQuery] = useState('')
  const [isOpen, setIsOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)
  const listId = useId()
  const selected = customers.find((customer) => customer.id === value)

  const filteredCustomers = useMemo(() => {
    const normalized = query.trim().toLowerCase()
    const source = normalized
      ? customers.filter((customer) => getCustomerSearchTokens(customer).includes(normalized))
      : customers
    return source.slice(0, 12)
  }, [customers, query])

  return (
    <div className="relative">
      <Input
        role="combobox"
        aria-label={placeholder}
        aria-expanded={isOpen}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={isOpen && filteredCustomers[activeIndex] ? `${listId}-${activeIndex}` : undefined}
        value={query}
        onChange={(event) => {
          setQuery(event.target.value)
          setActiveIndex(0)
          setIsOpen(true)
        }}
        onFocus={() => { setActiveIndex(0); setIsOpen(true) }}
        onBlur={() => setIsOpen(false)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') { setIsOpen(false); return }
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            setIsOpen(true)
            setActiveIndex((index) => Math.max(0, Math.min(filteredCustomers.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1))))
          }
          if (event.key === 'Enter' && isOpen && filteredCustomers[activeIndex]) {
            event.preventDefault()
            onValueChange(filteredCustomers[activeIndex].id)
            setQuery('')
            setIsOpen(false)
          }
        }}
        placeholder={selected ? getCustomerDisplayName(selected) : placeholder}
      />
      {isOpen ? (
        <Card className="absolute z-50 mt-1 w-full overflow-hidden p-1 shadow-lg">
          <div id={listId} role="listbox" className="max-h-72 overflow-y-auto">
            {filteredCustomers.length === 0 ? (
              <div className="px-3 py-2 text-sm text-muted-foreground">Sin resultados</div>
            ) : (
              filteredCustomers.map((customer, index) => {
                const name = getCustomerDisplayName(customer)
                const document = customer.numeroDocumento ? ` · ${customer.numeroDocumento}` : ''
                const isActive = customer.id === value

                return (
                  <button
                    key={customer.id}
                    id={`${listId}-${index}`}
                    role="option"
                    aria-selected={isActive}
                    type="button"
                    className={
                      'flex min-h-11 w-full items-center justify-between gap-3 rounded-md border border-transparent px-3 py-2 text-left text-sm ' +
                      (index === activeIndex || isActive ? 'border-primary/30 bg-primary/10' : 'hover:bg-muted/60')
                    }
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => {
                      onValueChange(customer.id)
                      setQuery('')
                      setIsOpen(false)
                    }}
                  >
                    <span className="min-w-0 flex-1 truncate text-foreground">
                      {name}
                      <span className="text-muted-foreground">{document}</span>
                    </span>
                    <Badge variant={getCustomerStatusVariant(customer.activo)}>
                      {customer.activo ? 'ACTIVO' : 'INACTIVO'}
                    </Badge>
                  </button>
                )
              })
            )}
          </div>
        </Card>
      ) : null}
    </div>
  )
}

export function ClientesPage() {
  const { session } = useAuth()
  const accessToken = session?.accessToken ?? ''
  const { isFeatureEnabled } = useBusinessFeatures()
  const hasEquiposTab = isFeatureEnabled('customers_tab_equipment')
  const hasOrdenesRTTab = isFeatureEnabled('customers_tab_st_orders')
  const hasPagosOSTab = isFeatureEnabled('customers_tab_os_payments')
  const hasGarantiasTab = isFeatureEnabled('customers_tab_warranties')

  const [activeTab, setActiveTab] = useState<
    | 'padron'
    | 'historial-compras'
    | 'estado-cuenta'
    | 'equipos-cliente'
    | 'ordenes-rt'
    | 'pagos-os'
    | 'garantias'
  >('padron')

  useEffect(() => {
    const tabIsAllowed: Record<typeof activeTab, boolean> = {
      padron: true,
      'historial-compras': true,
      'estado-cuenta': true,
      'equipos-cliente': hasEquiposTab,
      'ordenes-rt': hasOrdenesRTTab,
      'pagos-os': hasPagosOSTab,
      garantias: hasGarantiasTab,
    }
    setActiveTab((prev) => (tabIsAllowed[prev] ? prev : 'padron'))
  }, [hasEquiposTab, hasOrdenesRTTab, hasPagosOSTab, hasGarantiasTab])
  const [selectedCustomerId, setSelectedCustomerId] = useState('')
  const currentCustomerIdRef = useRef(selectedCustomerId)
  currentCustomerIdRef.current = selectedCustomerId
  const salesRequestRef = useRef(0)
  const accountRequestRef = useRef(0)
  const [customerSales, setCustomerSales] = useState<CustomerSalesResponse['sales']>([])
  const [customerSalesLoading, setCustomerSalesLoading] = useState(false)
  const [customerSalesError, setCustomerSalesError] = useState<string | null>(null)
  const [historySale, setHistorySale] = useState<CustomerSalesResponse['sales'][number] | null>(null)

  const [accountStatement, setAccountStatement] =
    useState<CustomerAccountStatementResponse | null>(null)
  const [accountStatementLoading, setAccountStatementLoading] = useState(false)
  const [accountStatementError, setAccountStatementError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [statusFilter, setStatusFilter] = useState<'todos' | CustomerStatusFilter>('todos')
  const [dashboard, setDashboard] = useState<CustomersDashboardResponse>(defaultDashboard)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [isDialogOpen, setIsDialogOpen] = useState(false)
  const [editingCustomer, setEditingCustomer] = useState<CustomerItem | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<CustomerItem | null>(null)
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [isPaymentDialogOpen, setIsPaymentDialogOpen] = useState(false)
  const [isPaymentSubmitting, setIsPaymentSubmitting] = useState(false)
  const [isWalletDialogOpen, setIsWalletDialogOpen] = useState(false)
  const [isWalletSubmitting, setIsWalletSubmitting] = useState(false)
  const [isLoyaltyRedeemDialogOpen, setIsLoyaltyRedeemDialogOpen] = useState(false)
  const [loyaltyRedeemPoints, setLoyaltyRedeemPoints] = useState('')
  const [isLoyaltyRedeemSubmitting, setIsLoyaltyRedeemSubmitting] = useState(false)
  const paymentAmountInputRef = useRef<HTMLInputElement | null>(null)

  // ================ RayegoTech: tabs RT por cliente ================
  const [equiposCliente, setEquiposCliente] = useState<ClienteEquipo[]>([])
  const [equiposClienteLoading, setEquiposClienteLoading] = useState(false)
  const [ordenesRT, setOrdenesRT] = useState<OrdenServicio[]>([])
  const [ordenesRTLoading, setOrdenesRTLoading] = useState(false)
  const [pagosOS, setPagosOS] = useState<OrdenPago[]>([])
  const [pagosOSLoading, setPagosOSLoading] = useState(false)
  const [garantiasRT, setGarantiasRT] = useState<GarantiaOrden[]>([])
  const [garantiasRTLoading, setGarantiasRTLoading] = useState(false)

  const paymentForm = useForm<CustomerPaymentFormValues>({
    resolver: zodResolver(customerPaymentSchema),
    defaultValues: {
      monto: 0,
      formaPagoId: '',
      referenciaExterna: null,
      observaciones: null,
    },
  })

  const walletForm = useForm<CustomerPaymentFormValues>({
    resolver: zodResolver(customerPaymentSchema),
    defaultValues: { monto: 0, formaPagoId: '', referenciaExterna: null, observaciones: null },
  })

  const selectedCustomer = useMemo(() => {
    if (!selectedCustomerId) {
      return null
    }

    return dashboard.customers.find((customer) => customer.id === selectedCustomerId) ?? null
  }, [dashboard.customers, selectedCustomerId])

  const filteredCustomers = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('es-PE')
    return dashboard.customers.filter((customer) =>
      (statusFilter === 'todos' || customer.activo === (statusFilter === 'activo')) &&
      (!query || getCustomerSearchTokens(customer).includes(query)),
    )
  }, [dashboard.customers, search, statusFilter])
  const pageCount = Math.max(1, Math.ceil(filteredCustomers.length / 25))
  const currentPage = Math.min(page, pageCount)
  const visibleCustomers = filteredCustomers.slice((currentPage - 1) * 25, currentPage * 25)
  useEffect(() => { setPage(1) }, [search, statusFilter])

  function openCustomerWorkspace(customer: CustomerItem, tab: 'historial-compras' | 'estado-cuenta') {
    selectCustomer(customer.id)
    setActiveTab(tab)
  }

  function selectCustomer(id: string) {
    if (id !== selectedCustomerId) {
      setCustomerSales([])
      setCustomerSalesError(null)
      setAccountStatement(null)
      setAccountStatementError(null)
      setCustomerSalesLoading(true)
      setAccountStatementLoading(true)
    }
    setSelectedCustomerId(id)
  }

  const _accountSummary = useMemo(() => {
    if (!selectedCustomer) {
      return null
    }

    const creditLimit = accountStatement?.summary.creditLimit ?? selectedCustomer.limiteCredito
    const outstanding = accountStatement?.summary.outstandingAmount ?? selectedCustomer.saldoPendiente
    const available =
      accountStatement?.summary.availableCredit ??
      Math.max(0, Number((creditLimit - outstanding).toFixed(2)))

    return { creditLimit, outstanding, available }
  }, [accountStatement, selectedCustomer])
  void _accountSummary
  const isRefreshing = isLoading || Boolean(selectedCustomerId && (
    (activeTab === 'historial-compras' && customerSalesLoading) ||
    (activeTab === 'estado-cuenta' && accountStatementLoading)
  ))

  const handleUnauthorized = useHandleUnauthorized('ClientesPage')

  const loadDashboard = useCallback(async () => {
    if (!accessToken) {
      return
    }

    setIsLoading(true)
    setError(null)

    try {
      const response = await customersService.getDashboard(accessToken)
      setDashboard(response)
    } catch (nextError) {
      if (nextError instanceof ApiError && nextError.status === 401) {
        await handleUnauthorized()
        return
      }

      setError(getApiErrorMessage(nextError))
      setDashboard(defaultDashboard)
    } finally {
      setIsLoading(false)
    }
  }, [accessToken, handleUnauthorized])

  useEffect(() => {
    void loadDashboard()
  }, [loadDashboard])

  const loadCustomerSales = useCallback(
    async (customerId: string, background = false) => {
      if (!accessToken) {
        return
      }

      if (!background) setCustomerSalesLoading(true)
      setCustomerSalesError(null)
      const requestId = ++salesRequestRef.current

      try {
        const response = await customersService.getSales(accessToken, customerId)
        if (requestId !== salesRequestRef.current || currentCustomerIdRef.current !== customerId) return
        setCustomerSales(response.sales)
      } catch (nextError) {
        if (requestId !== salesRequestRef.current || currentCustomerIdRef.current !== customerId) return
        if (nextError instanceof ApiError && nextError.status === 401) {
          await handleUnauthorized()
          return
        }

        setCustomerSales([])
        setCustomerSalesError(getApiErrorMessage(nextError))
      } finally {
        if (requestId === salesRequestRef.current && currentCustomerIdRef.current === customerId) setCustomerSalesLoading(false)
      }
    },
    [accessToken, handleUnauthorized],
  )

  const loadAccountStatement = useCallback(
    async (customerId: string, background = false) => {
      if (!accessToken) {
        return
      }

      if (!background) setAccountStatementLoading(true)
      setAccountStatementError(null)
      const requestId = ++accountRequestRef.current

      try {
        const response = await customersService.getAccountStatement(accessToken, customerId)
        if (requestId !== accountRequestRef.current || currentCustomerIdRef.current !== customerId) return
        setAccountStatement(response)
      } catch (nextError) {
        if (requestId !== accountRequestRef.current || currentCustomerIdRef.current !== customerId) return
        if (nextError instanceof ApiError && nextError.status === 401) {
          await handleUnauthorized()
          return
        }

        setAccountStatement(null)
        setAccountStatementError(getApiErrorMessage(nextError))
      } finally {
        if (requestId === accountRequestRef.current && currentCustomerIdRef.current === customerId) setAccountStatementLoading(false)
      }
    },
    [accessToken, handleUnauthorized],
  )

  // ================ RayegoTech: loaders tabs RT por cliente ================
  const loadEquiposCliente = useCallback(
    async (clienteId: string) => {
      if (!accessToken) return
      try {
        setEquiposClienteLoading(true)
        const res = await rtService.listEquipos(clienteId)
        setEquiposCliente(res.items || [])
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          await handleUnauthorized()
          return
        }
        if (!(err instanceof ApiNetworkError) && !(err instanceof ApiError)) throw err
        setEquiposCliente([])
      } finally {
        setEquiposClienteLoading(false)
      }
    },
    [accessToken, handleUnauthorized],
  )
  const loadOrdenesRT = useCallback(
    async (clienteId: string) => {
      if (!accessToken) return
      try {
        setOrdenesRTLoading(true)
        const res = await rtService.listOrdenes({ clienteId })
        setOrdenesRT(res.items || [])
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          await handleUnauthorized()
          return
        }
        if (!(err instanceof ApiNetworkError) && !(err instanceof ApiError)) throw err
        setOrdenesRT([])
      } finally {
        setOrdenesRTLoading(false)
      }
    },
    [accessToken, handleUnauthorized],
  )
  const loadPagosOS = useCallback(
    async (clienteId: string) => {
      setPagosOS([])
      setPagosOSLoading(true)
      try {
        const ordenes = await rtService.listOrdenes({ clienteId })
        const todos: OrdenPago[] = []
        for (const o of ordenes.items || []) {
          if (o.pagos && o.pagos.length > 0) todos.push(...o.pagos)
        }
        setPagosOS(todos)
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          await handleUnauthorized()
          return
        }
        if (!(err instanceof ApiNetworkError) && !(err instanceof ApiError)) throw err
      } finally {
        setPagosOSLoading(false)
      }
    },
    [accessToken, handleUnauthorized],
  )
  const loadGarantiasRT = useCallback(
    async (clienteId: string) => {
      setGarantiasRT([])
      setGarantiasRTLoading(true)
      try {
        const ordenes = await rtService.listOrdenes({ clienteId })
        const todas: GarantiaOrden[] = []
        for (const o of ordenes.items || []) {
          if (o.garantia) todas.push(o.garantia)
        }
        setGarantiasRT(todas)
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          await handleUnauthorized()
          return
        }
        if (!(err instanceof ApiNetworkError) && !(err instanceof ApiError)) throw err
      } finally {
        setGarantiasRTLoading(false)
      }
    },
    [accessToken, handleUnauthorized],
  )

  useEffect(() => {
    if (!selectedCustomerId) {
      setCustomerSales([])
      setCustomerSalesError(null)
      setAccountStatement(null)
      setAccountStatementError(null)
      setEquiposCliente([])
      setOrdenesRT([])
      setPagosOS([])
      setGarantiasRT([])
      return
    }

    if (activeTab === 'historial-compras') {
      void loadCustomerSales(selectedCustomerId)
      return
    }

    if (activeTab === 'estado-cuenta') {
      void loadAccountStatement(selectedCustomerId)
      return
    }

    if (activeTab === 'equipos-cliente') {
      void loadEquiposCliente(selectedCustomerId)
      return
    }

    if (activeTab === 'ordenes-rt') {
      void loadOrdenesRT(selectedCustomerId)
      return
    }

    if (activeTab === 'pagos-os') {
      void loadPagosOS(selectedCustomerId)
      return
    }

    if (activeTab === 'garantias') {
      void loadGarantiasRT(selectedCustomerId)
    }
  }, [
    activeTab,
    loadAccountStatement,
    loadCustomerSales,
    loadEquiposCliente,
    loadGarantiasRT,
    loadOrdenesRT,
    loadPagosOS,
    selectedCustomerId,
  ])

  function handleClearSelectedClient() {
    setSelectedCustomerId('')
    setCustomerSales([])
    setCustomerSalesError(null)
    setAccountStatement(null)
    setAccountStatementError(null)
    setEquiposCliente([])
    setOrdenesRT([])
    setPagosOS([])
    setGarantiasRT([])
    setIsPaymentDialogOpen(false)
    paymentForm.reset({
      monto: 0,
      formaPagoId: '',
      referenciaExterna: null,
      observaciones: null,
    })
  }

  function openPaymentDialog() {
    const outstanding = accountStatement?.totals?.outstandingAmount ?? 0
    const defaultAmount = Number(outstanding.toFixed(2))
    paymentForm.reset({
      monto: defaultAmount,
      formaPagoId: '',
      referenciaExterna: null,
      observaciones: null,
    })
    setIsPaymentDialogOpen(true)
    window.requestAnimationFrame(() => {
      if (paymentAmountInputRef.current) {
        paymentAmountInputRef.current.value = defaultAmount > 0 ? defaultAmount.toFixed(2) : ''
      }
    })
  }

  async function handleSubmitPayment() {
    if (!selectedCustomerId) {
      return
    }

    const maxAmount = accountStatement?.totals?.outstandingAmount ?? 0
    let rawAmount = 0
    if (paymentAmountInputRef.current) {
      const raw = paymentAmountInputRef.current.value
      if (raw === '' || raw === null || raw === undefined) {
        paymentForm.setError('monto', {
          type: 'manual',
          message: 'Ingresa el monto a pagar.',
        })
        return
      }
      const parsed = Number(raw)
      if (!Number.isFinite(parsed)) {
        paymentForm.setError('monto', {
          type: 'manual',
          message: 'Ingresa un monto válido.',
        })
        return
      }
      rawAmount = parsed
    } else {
      rawAmount = Number(paymentForm.getValues('monto'))
    }

    const amount = Number(rawAmount.toFixed(2))

    if (amount <= 0) {
      paymentForm.setError('monto', {
        type: 'manual',
        message: 'El monto debe ser mayor a 0.',
      })
      return
    }

    if (amount > maxAmount + 0.0001) {
      paymentForm.setError('monto', {
        type: 'manual',
        message: `El monto no puede superar el saldo pendiente de ${formatCurrency(
          maxAmount,
        )}.`,
      })
      return
    }

    paymentForm.setValue('monto', amount, { shouldValidate: true })

    const formaPagoId = paymentForm.getValues('formaPagoId')
    if (!formaPagoId?.trim()) {
      paymentForm.setError('formaPagoId', {
        type: 'manual',
        message: 'Selecciona un medio de pago.',
      })
      return
    }

    const isValid = await paymentForm.trigger()
    if (!isValid) {
      return
    }

    const values = paymentForm.getValues()

    setIsPaymentSubmitting(true)
    try {
      const payload: RegisterCustomerPaymentPayload = {
        monto: Number(values.monto.toFixed(2)),
        formaPagoId: values.formaPagoId,
        referenciaExterna: values.referenciaExterna?.trim() || null,
        observaciones: values.observaciones?.trim() || null,
      }

      const response = await customersService.registerPayment(
        accessToken,
        selectedCustomerId,
        payload,
      )

      toast.success(
        `Pago de ${formatCurrency(payload.monto)} registrado. Nuevo saldo: ${formatCurrency(
          response.newBalance,
        )}`,
      )
      setIsPaymentDialogOpen(false)
      paymentForm.reset({
        monto: 0,
        formaPagoId: '',
        referenciaExterna: null,
        observaciones: null,
      })

      await Promise.all([
        loadAccountStatement(selectedCustomerId),
        loadCustomerSales(selectedCustomerId),
        loadDashboard(),
      ])
    } catch (nextError) {
      if (nextError instanceof ApiError && nextError.status === 401) {
        await handleUnauthorized()
        return
      }
      toast.error(getApiErrorMessage(nextError))
    } finally {
      setIsPaymentSubmitting(false)
    }
  }

  function openWalletDialog() {
    walletForm.reset({ monto: 0, formaPagoId: '', referenciaExterna: null, observaciones: null })
    setIsWalletDialogOpen(true)
  }

  async function handleSubmitWalletRecharge() {
    if (!selectedCustomerId || !accessToken) return
    const valid = await walletForm.trigger()
    if (!valid) return
    const values = walletForm.getValues()
    setIsWalletSubmitting(true)
    try {
      const response = await customersService.rechargeWallet(accessToken, selectedCustomerId, {
        monto: Number(values.monto.toFixed(2)),
        formaPagoId: values.formaPagoId,
        referenciaExterna: values.referenciaExterna?.trim() || null,
        observaciones: values.observaciones?.trim() || null,
      })
      toast.success(`Recarga de ${formatCurrency(response.amount)} registrada. Saldo a favor: ${formatCurrency(response.newBalance)}.`)
      setIsWalletDialogOpen(false)
      walletForm.reset({ monto: 0, formaPagoId: '', referenciaExterna: null, observaciones: null })
      await Promise.all([loadAccountStatement(selectedCustomerId), loadDashboard()])
    } catch (nextError) {
      if (nextError instanceof ApiError && nextError.status === 401) {
        await handleUnauthorized()
        return
      }
      toast.error(getApiErrorMessage(nextError))
    } finally {
      setIsWalletSubmitting(false)
    }
  }

  async function handleRedeemLoyaltyPoints() {
    if (!selectedCustomerId || !accessToken || !accountStatement) return
    const points = Number(loyaltyRedeemPoints)
    const pointsPerSole = accountStatement.loyalty.redemptionPointsPerSole
    const amount = Math.floor((points * 100) / pointsPerSole) / 100
    if (!Number.isSafeInteger(points) || points <= 0) {
      toast.error('Ingresa una cantidad entera de puntos mayor que cero.')
      return
    }
    if (points > accountStatement.loyalty.balance) {
      toast.error('La cantidad supera los puntos disponibles en tus sucursales autorizadas.')
      return
    }
    if (amount < 0.01) {
      toast.error(`Se necesitan al menos ${pointsPerSole} puntos para canjear S/ 1.00.`)
      return
    }

    setIsLoyaltyRedeemSubmitting(true)
    try {
      const response = await customersService.redeemLoyaltyPoints(accessToken, selectedCustomerId, points)
      toast.success(`${points.toLocaleString('es-PE')} puntos canjeados por ${formatCurrency(response.amount)} de saldo a favor.`)
      setIsLoyaltyRedeemDialogOpen(false)
      setLoyaltyRedeemPoints('')
      await Promise.all([loadAccountStatement(selectedCustomerId), loadDashboard()])
    } catch (nextError) {
      if (nextError instanceof ApiError && nextError.status === 401) {
        await handleUnauthorized()
        return
      }
      toast.error(getApiErrorMessage(nextError))
    } finally {
      setIsLoyaltyRedeemSubmitting(false)
    }
  }

  useEffect(() => {
    if (!selectedCustomerId) {
      return
    }

    const interval = window.setInterval(() => {
      if (activeTab === 'historial-compras') {
        void loadCustomerSales(selectedCustomerId, true)
        return
      }

      if (activeTab === 'estado-cuenta') {
        void loadAccountStatement(selectedCustomerId, true)
      }
    }, 15000)

    return () => window.clearInterval(interval)
  }, [activeTab, loadAccountStatement, loadCustomerSales, selectedCustomerId])

  function openCreateDialog() {
    setEditingCustomer(null)
    setIsDialogOpen(true)
  }

  function openEditDialog(customer: CustomerItem) {
    setEditingCustomer(customer)
    setIsDialogOpen(true)
  }

  function openDeleteDialog(customer: CustomerItem) {
    setDeleteTarget(customer)
    setIsDeleteDialogOpen(true)
  }

  async function handleToggleStatus(customer: CustomerItem) {
    if (!accessToken) {
      toast.error('La sesión no está disponible.')
      return
    }

    try {
      await customersService.update(accessToken, customer.id, {
        activo: !customer.activo,
      })
      toast.success(customer.activo ? 'Cliente desactivado.' : 'Cliente reactivado.')
      await loadDashboard()
    } catch (nextError) {
      if (nextError instanceof ApiError && nextError.status === 401) {
        await handleUnauthorized()
        return
      }

      toast.error(getApiErrorMessage(nextError))
    }
  }

  async function handleDeleteCustomer() {
    if (!accessToken || !deleteTarget) {
      toast.error('No hay cliente seleccionado para eliminar.')
      return
    }

    setIsDeleting(true)

    try {
      await customersService.remove(accessToken, deleteTarget.id)
      toast.success('Cliente eliminado correctamente.')
      setIsDeleteDialogOpen(false)
      setDeleteTarget(null)
      await loadDashboard()
    } catch (nextError) {
      if (nextError instanceof ApiError && nextError.status === 401) {
        await handleUnauthorized()
        return
      }

      toast.error(getApiErrorMessage(nextError))
    } finally {
      setIsDeleting(false)
    }
  }

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-4 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-foreground"><Users className="h-5 w-5 text-primary" />Clientes</h1>
          <p className="mt-1 text-sm text-muted-foreground">Padrón, compras y crédito de tus clientes.</p>
        </div>
        <Button type="button" variant="outline" disabled={isRefreshing} onClick={() => {
          if (selectedCustomerId && activeTab === 'historial-compras') void loadCustomerSales(selectedCustomerId)
          else if (selectedCustomerId && activeTab === 'estado-cuenta') void loadAccountStatement(selectedCustomerId)
          else void loadDashboard()
        }}>
          <RefreshCw className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} />Actualizar
        </Button>
      </div>

      <Tabs
        value={activeTab}
        onValueChange={(value) =>
          setActiveTab(value as typeof activeTab)
        }
        className="w-full"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <TabsList className="h-auto max-w-full flex-nowrap justify-start gap-1 overflow-x-auto rounded-lg border p-1">
            <TabsTrigger value="padron" className="min-h-11 gap-2"><Users className="h-4 w-4" />Padrón</TabsTrigger>
            <TabsTrigger value="historial-compras" className="min-h-11 gap-2"><History className="h-4 w-4" />Historial de compras</TabsTrigger>
            <TabsTrigger value="estado-cuenta" className="min-h-11 gap-2"><Wallet className="h-4 w-4" />Estado de cuenta</TabsTrigger>
            {hasEquiposTab ? (
              <TabsTrigger value="equipos-cliente">
                <MonitorCog className="mr-1 h-4 w-4" /> Equipos
              </TabsTrigger>
            ) : null}
            {hasOrdenesRTTab ? (
              <TabsTrigger value="ordenes-rt">
                <Wrench className="mr-1 h-4 w-4" /> Órdenes ST
              </TabsTrigger>
            ) : null}
            {hasPagosOSTab ? (
              <TabsTrigger value="pagos-os">
                <CreditCard className="mr-1 h-4 w-4" /> Pagos OS
              </TabsTrigger>
            ) : null}
            {hasGarantiasTab ? (
              <TabsTrigger value="garantias">
                <ShieldCheck className="mr-1 h-4 w-4" /> Garantías
              </TabsTrigger>
            ) : null}
          </TabsList>
          <Button type="button" size="sm" className="min-h-11" onClick={openCreateDialog}>
            <Plus className="h-4 w-4 mr-1" />
            Nuevo cliente
          </Button>
        </div>

        <TabsContent value="padron" className="space-y-4 pt-4">
          <Card className="p-4">
            <div className="grid gap-3 md:grid-cols-[1fr_220px]">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  aria-label="Buscar clientes"
                  placeholder="Buscar por nombre, documento, teléfono o correo"
                  className="pl-9"
                />
              </div>

              <Select
                value={statusFilter}
                onValueChange={(value) =>
                  setStatusFilter(value as 'todos' | CustomerStatusFilter)
                }
              >
                <SelectTrigger className="min-h-11">
                  <SelectValue placeholder="Estado" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="todos">Todos</SelectItem>
                  <SelectItem value="activo">Activos</SelectItem>
                  <SelectItem value="inactivo">Inactivos</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </Card>

          <div className="flex flex-wrap items-center justify-between gap-2 text-sm" aria-live="polite">
            <p className="text-muted-foreground">{filteredCustomers.length} clientes encontrados</p>
            <div className="flex flex-wrap gap-2">
              <Badge variant="success">{dashboard.summary.activeCustomers} activos</Badge>
              <Badge variant="outline">{dashboard.customers.filter((customer) => customer.saldoPendiente > 0).length} con saldo pendiente</Badge>
            </div>
          </div>
          {isLoading && dashboard.customers.length === 0 ? (
            <div className="flex items-center justify-center py-8">
              <Loader className="h-7 w-7" />
            </div>
          ) : error ? (
            <div className="rounded-xl border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive">
              {error}
            </div>
          ) : filteredCustomers.length === 0 ? (
            <div className="rounded-xl border border-dashed p-8 text-center">
              <p className="text-sm font-medium text-foreground">
                No hay clientes registrados con los filtros actuales
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Crea el primer cliente para registrar ventas nominativas
              </p>
            </div>
          ) : (
            <>
              <div className="space-y-3 md:hidden">
                {visibleCustomers.map((customer) => (
                  <Card key={customer.id} className="p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium text-foreground">
                          {customer.nombreCompleto ?? customer.razonSocial ?? 'Cliente'}
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {customer.tipoDocumento && customer.numeroDocumento
                            ? `${customer.tipoDocumento} · ${customer.numeroDocumento}`
                            : 'Sin documento'}
                        </p>
                      </div>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="sm" className="h-11 w-11 p-0" aria-label="Acciones del cliente">
                            <MoreVertical className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => openEditDialog(customer)}>
                            <Edit className="mr-2 h-4 w-4" />
                            Editar
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => handleToggleStatus(customer)}>
                            <ShieldAlert className="mr-2 h-4 w-4" />
                            {customer.activo ? 'Desactivar' : 'Reactivar'}
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            className="text-destructive"
                            onClick={() => openDeleteDialog(customer)}
                          >
                            <Trash2 className="mr-2 h-4 w-4" />
                            Eliminar
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <Badge variant={getCustomerStatusVariant(customer.activo)}>
                        {customer.activo ? 'ACTIVO' : 'INACTIVO'}
                      </Badge>
                    </div>

                    <div className="mt-3 grid gap-2 text-xs text-muted-foreground">
                      <div className="flex items-center justify-between gap-2">
                        <span>Teléfono</span>
                        <span className="text-foreground/80">{customer.telefono || '—'}</span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span>Última compra</span>
                        <span className="text-foreground/80">{customer.lastPurchaseAt ? formatDateTime(customer.lastPurchaseAt) : 'Sin compras'}</span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span>Saldo pendiente</span>
                        <span className="font-medium text-foreground">
                          {formatCurrency(customer.saldoPendiente)}
                        </span>
                      </div>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button variant="outline" onClick={() => openCustomerWorkspace(customer, 'historial-compras')}><History />Historial</Button>
                      <Button variant="outline" onClick={() => openCustomerWorkspace(customer, 'estado-cuenta')}><Wallet />Estado de cuenta</Button>
                    </div>
                  </Card>
                ))}
              </div>

              <div className="hidden md:block">
                <Card>
                  <CardContent className="p-0">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Cliente</TableHead>
                          <TableHead className="hidden lg:table-cell">Documento</TableHead>
                          <TableHead className="hidden md:table-cell">Teléfono</TableHead>
                          <TableHead className="hidden lg:table-cell">Última compra</TableHead>
                          <TableHead className="text-right">Saldo pendiente</TableHead>
                          <TableHead>Estado</TableHead>
                          <TableHead className="w-[80px] text-right">Acciones</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {visibleCustomers.map((customer) => (
                          <TableRow key={customer.id}>
                            <TableCell>
                              <div className="space-y-1">
                                <button type="button" className="rounded-md border border-input px-2 py-1 text-left font-medium text-primary hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => openCustomerWorkspace(customer, 'historial-compras')}>
                                  {customer.nombreCompleto ?? customer.razonSocial ?? 'Cliente'}
                                </button>
                                <p className="text-xs text-muted-foreground">
                                  {customer.tipoPersona}
                                  <span className="ml-2 lg:hidden">{customer.numeroDocumento}</span>
                                </p>
                              </div>
                            </TableCell>
                            <TableCell className="hidden lg:table-cell text-muted-foreground">
                              {customer.tipoDocumento && customer.numeroDocumento
                                ? `${customer.tipoDocumento} · ${customer.numeroDocumento}`
                                : '—'}
                            </TableCell>
                            <TableCell className="hidden md:table-cell text-muted-foreground">
                              {customer.telefono || '—'}
                            </TableCell>
                            <TableCell className="hidden lg:table-cell text-muted-foreground">
                              {customer.lastPurchaseAt ? formatDateTime(customer.lastPurchaseAt) : 'Sin compras'}
                            </TableCell>
                            <TableCell className="text-right">
                              <Button variant="outline" className={customer.saldoPendiente > 0 ? 'border-amber-500/50 text-amber-800 dark:text-amber-300' : ''} onClick={() => openCustomerWorkspace(customer, 'estado-cuenta')} aria-label={`Ver estado de cuenta de ${getCustomerDisplayName(customer)}`}>
                                <Wallet className="h-4 w-4" />{formatCurrency(customer.saldoPendiente)}
                              </Button>
                            </TableCell>
                            <TableCell>
                              <Badge variant={getCustomerStatusVariant(customer.activo)}>
                                {customer.activo ? 'ACTIVO' : 'INACTIVO'}
                              </Badge>
                            </TableCell>
                            <TableCell className="text-right">
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button variant="ghost" size="sm" className="h-11 w-11 p-0" aria-label="Acciones del cliente">
                                    <MoreVertical className="h-4 w-4" />
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                  <DropdownMenuItem onClick={() => openEditDialog(customer)}>
                                    <Edit className="mr-2 h-4 w-4" />
                                    Editar
                                  </DropdownMenuItem>
                                  <DropdownMenuItem onClick={() => handleToggleStatus(customer)}>
                                    <ShieldAlert className="mr-2 h-4 w-4" />
                                    {customer.activo ? 'Desactivar' : 'Reactivar'}
                                  </DropdownMenuItem>
                                  <DropdownMenuItem
                                    className="text-destructive"
                                    onClick={() => openDeleteDialog(customer)}
                                  >
                                    <Trash2 className="mr-2 h-4 w-4" />
                                    Eliminar
                                  </DropdownMenuItem>
                                </DropdownMenuContent>
                              </DropdownMenu>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </CardContent>
                </Card>
              </div>
            </>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3 text-sm">
            <p className="text-muted-foreground">Página {currentPage} de {pageCount} · Hasta 25 clientes por página</p>
            <div className="flex gap-2">
              <Button variant="outline" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}><ChevronLeft />Anterior</Button>
              <Button variant="outline" disabled={currentPage === pageCount} onClick={() => setPage(currentPage + 1)}>Siguiente<ChevronRight /></Button>
            </div>
          </div>
        </TabsContent>

        <TabsContent value="historial-compras" className="space-y-4 pt-4">
          <Card className="p-4">
            <div className="grid gap-3 md:grid-cols-[1fr_260px] md:items-end">
              <div className="space-y-1">
                <p className="text-sm font-medium text-foreground">Historial de compras</p>
                <p className="text-xs text-muted-foreground">
                  Visualiza todas las ventas emitidas a nombre del cliente.
                </p>
              </div>
              <CustomerAutocomplete
                customers={dashboard.customers}
                value={selectedCustomerId}
                onValueChange={(value) => {
                  selectCustomer(value)
                }}
                placeholder="Buscar cliente por nombre o documento"
              />
            </div>

            {selectedCustomer ? (
              <div className="mt-4 rounded-xl border bg-muted/30 p-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-muted-foreground">
                      Cliente seleccionado
                    </p>
                    <p className="mt-1 truncate text-sm font-semibold text-foreground">
                      {getCustomerDisplayName(selectedCustomer)}
                      {selectedCustomer.tipoDocumento && selectedCustomer.numeroDocumento
                        ? ` · ${selectedCustomer.tipoDocumento} ${selectedCustomer.numeroDocumento}`
                        : ''}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-10 w-10 shrink-0"
                    onClick={handleClearSelectedClient}
                  >
                    <X className="h-4 w-4" />
                    <span className="sr-only">Limpiar cliente</span>
                  </Button>
                </div>
              </div>
            ) : null}
          </Card>

          {!selectedCustomer ? (
            <div className="rounded-xl border border-dashed p-8 text-center">
              <p className="text-sm font-medium text-foreground">
                Selecciona un cliente para consultar su historial de compras.
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Usa el buscador superior o el padrón para comenzar.
              </p>
              <Button
                type="button"
                variant="outline"
                className="mt-4"
                onClick={() => setActiveTab('padron')}
              >
                Ir al padrón
              </Button>
            </div>
          ) : customerSalesLoading ? (
            <div className="flex items-center justify-center py-10">
              <Loader className="h-7 w-7" />
            </div>
          ) : customerSalesError ? (
            <div className="rounded-xl border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive">
              {customerSalesError}
            </div>
          ) : customerSales.length === 0 ? (
            <div className="rounded-xl border border-dashed p-8 text-center">
              <p className="text-sm font-medium text-foreground">
                Este cliente aún no registra compras.
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Cuando se emitan ventas a su nombre aparecerán aquí.
              </p>
            </div>
          ) : (
            <Card>
              <CardContent className="p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Fecha</TableHead>
                      <TableHead>Comprobante</TableHead>
                      <TableHead className="text-right">Total</TableHead>
                      <TableHead className="text-right">Pagado</TableHead>
                      <TableHead className="text-right">Saldo pendiente</TableHead>
                      <TableHead>Estado</TableHead>
                      <TableHead className="w-[160px] text-right">Acciones</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {customerSales.map((sale) => (
                      <TableRow key={sale.id}>
                        <TableCell className="text-muted-foreground">
                          {formatDateTime(sale.createdAt)}
                        </TableCell>
                        <TableCell className="font-medium text-foreground">{sale.document}</TableCell>
                        <TableCell className="text-right text-muted-foreground">
                          {formatCurrency(sale.totalAmount)}
                        </TableCell>
                        <TableCell className="text-right text-muted-foreground">
                          {formatCurrency(sale.paidAmount)}
                        </TableCell>
                        <TableCell className="text-right text-muted-foreground">
                          {formatCurrency(sale.outstandingAmount)}
                        </TableCell>
                        <TableCell>
                          <Badge variant={getSaleStatusVariant(sale.status)}>
                            {getSaleStatusLabel(sale.status)}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-2">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="gap-2"
                              onClick={() => setHistorySale(sale)}
                            >
                              <Eye className="h-4 w-4" />
                              Ver compra
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="estado-cuenta" className="space-y-4 pt-4">
          <Card className="p-4">
            <div className="grid gap-3 md:grid-cols-[1fr_260px] md:items-end">
              <div className="space-y-1">
                <p className="text-sm font-medium text-foreground">Estado de cuenta</p>
                <p className="text-xs text-muted-foreground">
                  Resumen del crédito del cliente y movimientos futuros.
                </p>
              </div>
              <CustomerAutocomplete
                customers={dashboard.customers}
                value={selectedCustomerId}
                onValueChange={(value) => {
                  selectCustomer(value)
                }}
                placeholder="Buscar cliente por nombre o documento"
              />
            </div>

            {selectedCustomer ? (
              <div className="mt-4 rounded-xl border bg-muted/30 p-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-muted-foreground">
                      Cliente seleccionado
                    </p>
                    <p className="mt-1 truncate text-sm font-semibold text-foreground">
                      {getCustomerDisplayName(selectedCustomer)}
                      {selectedCustomer.tipoDocumento && selectedCustomer.numeroDocumento
                        ? ` · ${selectedCustomer.tipoDocumento} ${selectedCustomer.numeroDocumento}`
                        : ''}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-10 w-10 shrink-0"
                    onClick={handleClearSelectedClient}
                  >
                    <X className="h-4 w-4" />
                    <span className="sr-only">Limpiar cliente</span>
                  </Button>
                </div>
              </div>
            ) : null}
          </Card>

          {!selectedCustomer ? (
            <div className="rounded-xl border border-dashed p-8 text-center">
              <p className="text-sm font-medium text-foreground">
                Selecciona un cliente para consultar su saldo y movimientos.
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Usa el buscador superior o el padrón para comenzar.
              </p>
              <Button
                type="button"
                variant="outline"
                className="mt-4"
                onClick={() => setActiveTab('padron')}
              >
                Ir al padrón
              </Button>
            </div>
          ) : accountStatementLoading ? (
            <div className="flex items-center justify-center py-10">
              <Loader className="h-7 w-7" />
            </div>
          ) : accountStatementError ? (
            <div className="rounded-xl border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive">
              {accountStatementError}
            </div>
          ) : accountStatement?.totals ? (
            <>
              <div className="grid gap-3 md:grid-cols-3">
                <Card className="p-4">
                  <p className="text-xs text-muted-foreground">Total comprado</p>
                  <p className="mt-2 text-lg font-semibold text-foreground">
                    {formatCurrency(accountStatement.totals.totalPurchased)}
                  </p>
                </Card>
                <Card className="p-4">
                  <p className="text-xs text-muted-foreground">Total pagado</p>
                  <p className="mt-2 text-lg font-semibold text-emerald-600">
                    {formatCurrency(accountStatement.totals.totalPaid)}
                  </p>
                </Card>
                <Card className="p-4">
                  <p className="text-xs text-muted-foreground">Saldo pendiente</p>
                  <p
                    className={
                      'mt-2 text-lg font-semibold ' +
                      (accountStatement.totals.outstandingAmount > 0
                        ? 'text-rose-600'
                        : 'text-emerald-600')
                    }
                  >
                    {formatCurrency(accountStatement.totals.outstandingAmount)}
                  </p>
                </Card>
              </div>

              <Card className="border-violet-200 p-4 dark:border-violet-900">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <span className="rounded-lg bg-violet-100 p-2 text-violet-700 dark:bg-violet-950 dark:text-violet-300">
                      <Award className="h-5 w-5" />
                    </span>
                    <div>
                      <p className="text-sm font-medium">Puntos de fidelización</p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {accountStatement.loyalty.enabled
                          ? accountStatement.loyalty.enrolled
                            ? `Participa en el programa · ${accountStatement.loyalty.pointsPerSole} punto(s) por cada S/ 1 en compras pagadas.`
                            : 'El programa está activo, pero este cliente no participa.'
                          : 'El programa de puntos está desactivado para esta empresa.'}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-3">
                    <div className="text-right">
                      <p className="text-2xl font-semibold text-violet-700 dark:text-violet-300">
                        {accountStatement.loyalty.balance.toLocaleString('es-PE')}
                      </p>
                      <p className="text-xs text-muted-foreground">puntos disponibles</p>
                    </div>
                    {accountStatement.loyalty.enabled && accountStatement.loyalty.enrolled ? (
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => {
                          setLoyaltyRedeemPoints('')
                          setIsLoyaltyRedeemDialogOpen(true)
                        }}
                        disabled={accountStatementLoading || accountStatement.loyalty.balance < accountStatement.loyalty.redemptionPointsPerSole}
                      >
                        <Award className="mr-1.5 h-4 w-4" /> Canjear puntos
                      </Button>
                    ) : null}
                  </div>
                </div>
                {accountStatement.loyalty.enrolled && accountStatement.loyalty.enabled ? (
                  <div className="mt-4 border-t pt-3">
                    <p className="mb-2 text-xs font-medium text-muted-foreground">Movimientos recientes</p>
                    {accountStatement.loyalty.movements.length ? (
                      <div className="space-y-2">
                        {accountStatement.loyalty.movements.slice(0, 10).map((movement) => {
                          const label = {
                            GANADOS: 'Puntos ganados',
                            REVERSO: 'Reverso de puntos',
                            CANJE: 'Canje de puntos',
                            AJUSTE: 'Ajuste de puntos',
                          }[movement.type]
                          return (
                            <div key={movement.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-lg bg-muted/40 px-3 py-2 text-sm">
                              <div className="min-w-0">
                                <p className="font-medium text-foreground">{label}</p>
                                <p className="text-xs text-muted-foreground">
                                  {formatDateTime(movement.createdAt)} · {movement.branchName}
                                  {movement.reference ? ` · ${movement.reference}` : ''}
                                </p>
                              </div>
                              <span className={movement.points < 0 ? 'font-semibold text-rose-600' : 'font-semibold text-emerald-700 dark:text-emerald-300'}>
                                {movement.points > 0 ? '+' : ''}{movement.points} pts
                              </span>
                            </div>
                          )
                        })}
                      </div>
                    ) : (
                      <p className="text-sm text-muted-foreground">Aún no tiene movimientos de puntos.</p>
                    )}
                  </div>
                ) : null}
              </Card>

              <Card className="border-emerald-200 p-4 dark:border-emerald-900">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <span className="rounded-lg bg-emerald-100 p-2 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                      <Wallet className="h-5 w-5" />
                    </span>
                    <div>
                      <p className="text-sm font-medium">Saldo a favor (prepago)</p>
                      <p className="mt-1 text-xs text-muted-foreground">El cliente puede usarlo en próximas compras. Se mantiene separado de su crédito.</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <p className="text-xl font-semibold text-emerald-700 dark:text-emerald-300">
                      {formatCurrency(accountStatement.summary.prepaidBalance)}
                    </p>
                    <Button type="button" variant="success" onClick={openWalletDialog} disabled={accountStatementLoading}>
                      <Plus className="mr-1.5 h-4 w-4" /> Recargar saldo
                    </Button>
                  </div>
                </div>
                <p className="mt-3 text-xs text-muted-foreground">La recarga se registra como ingreso en el turno de caja activo.</p>
              </Card>

              <div className="flex justify-end">
                <Button
                  type="button"
                  onClick={openPaymentDialog}
                  disabled={
                    accountStatement.totals.outstandingAmount <= 0 || accountStatementLoading
                  }
                >
                  Registrar pago
                </Button>
              </div>

              <Card>
                <CardContent className="p-0">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Fecha</TableHead>
                        <TableHead>Tipo de movimiento</TableHead>
                        <TableHead>Documento</TableHead>
                        <TableHead>Medio</TableHead>
                        <TableHead className="text-right">Cargo</TableHead>
                        <TableHead className="text-right">Abono</TableHead>
                        <TableHead className="text-right">Saldo</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {accountStatement?.movements.length ? (
                        accountStatement.movements.map((movement) => (
                          <TableRow key={movement.id}>
                            <TableCell className="text-muted-foreground">
                              {formatDateTime(movement.createdAt)}
                            </TableCell>
                            <TableCell className="font-medium text-foreground">
                              {movement.movement}
                              {movement.reference ? (
                                <span className="block text-xs font-normal text-muted-foreground">
                                  Ref. {movement.reference}
                                </span>
                              ) : null}
                            </TableCell>
                            <TableCell className="text-muted-foreground">{movement.document}</TableCell>
                            <TableCell className="text-muted-foreground">
                              {movement.paymentMethodName ? (
                                <span className="inline-flex items-center rounded-md bg-muted px-2 py-0.5 text-xs font-medium text-foreground">
                                  {movement.paymentMethodName}
                                </span>
                              ) : (
                                '—'
                              )}
                            </TableCell>
                            <TableCell className="text-right text-muted-foreground">
                              {movement.chargeAmount > 0 ? formatCurrency(movement.chargeAmount) : '—'}
                            </TableCell>
                            <TableCell className="text-right text-muted-foreground">
                              {movement.paymentAmount > 0 ? formatCurrency(movement.paymentAmount) : '—'}
                            </TableCell>
                            <TableCell className="text-right font-medium text-foreground">
                              {formatCurrency(movement.balanceAmount)}
                            </TableCell>
                          </TableRow>
                        ))
                      ) : (
                        <TableRow>
                          <TableCell colSpan={7} className="py-10 text-center text-sm text-muted-foreground">
                            No existen movimientos para este cliente.
                          </TableCell>
                        </TableRow>
                      )}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>

              <Card>
                <div className="border-b px-4 py-3">
                  <CardTitle className="text-base">Movimientos del saldo a favor</CardTitle>
                  <CardDescription>Recargas, consumos y devoluciones del saldo prepago.</CardDescription>
                </div>
                <CardContent className="p-0">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Fecha</TableHead>
                        <TableHead>Movimiento</TableHead>
                        <TableHead>Medio</TableHead>
                        <TableHead className="text-right">Importe</TableHead>
                        <TableHead className="text-right">Saldo</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {accountStatement.walletMovements.length ? accountStatement.walletMovements.map((movement) => (
                        <TableRow key={movement.id}>
                          <TableCell className="text-muted-foreground">{formatDateTime(movement.createdAt)}</TableCell>
                          <TableCell>
                            <span className="font-medium">{{ RECARGA: 'Recarga', CONSUMO: 'Compra', DEVOLUCION: 'Devolución', AJUSTE: movement.reference?.includes('Canje fidelización') ? 'Canje de puntos' : 'Ajuste' }[movement.type]}</span>
                            {movement.reference ? <span className="block text-xs text-muted-foreground">{movement.reference}</span> : null}
                          </TableCell>
                          <TableCell className="text-muted-foreground">{movement.paymentMethodName ?? 'Saldo a favor'}</TableCell>
                          <TableCell className={'text-right font-medium ' + (movement.amount < 0 ? 'text-rose-600' : 'text-emerald-700 dark:text-emerald-300')}>
                            {movement.amount > 0 ? '+' : ''}{formatCurrency(movement.amount)}
                          </TableCell>
                          <TableCell className="text-right font-medium">{formatCurrency(movement.balanceAfter)}</TableCell>
                        </TableRow>
                      )) : (
                        <TableRow><TableCell colSpan={5} className="py-8 text-center text-sm text-muted-foreground">Aún no hay movimientos de saldo prepago.</TableCell></TableRow>
                      )}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            </>
          ) : null}
        </TabsContent>

        {hasEquiposTab ? (
          <TabsContent value="equipos-cliente" className="space-y-4 pt-4">
            <AuthorizationGate permission="equiposCliente.read">
            <Card className="p-4">
              <div className="grid gap-3 md:grid-cols-[1fr_260px] md:items-end">
                <div className="space-y-1">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <MonitorCog className="h-4 w-4 text-primary" /> Equipos del cliente
                  </CardTitle>
                  <CardDescription>
                    Equipos registrados del cliente en el módulo Servicio Técnico.
                  </CardDescription>
                </div>
                <CustomerAutocomplete
                  customers={dashboard.customers}
                  value={selectedCustomerId}
                  onValueChange={(value) => selectCustomer(value)}
                  placeholder="Seleccionar cliente"
                />
              </div>
              {selectedCustomer ? (
                <div className="mt-4 rounded-xl border bg-muted/30 p-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-muted-foreground">Cliente</p>
                      <p className="mt-1 truncate text-sm font-semibold text-foreground">
                        {getCustomerDisplayName(selectedCustomer)}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-10 w-10 shrink-0"
                      onClick={handleClearSelectedClient}
                    >
                      <X className="h-4 w-4" />
                      <span className="sr-only">Limpiar</span>
                    </Button>
                  </div>
                </div>
              ) : null}
            </Card>

            {!selectedCustomer ? (
              <div className="rounded-xl border border-dashed p-8 text-center">
                <p className="text-sm font-medium text-foreground">Selecciona un cliente</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Usa el buscador superior o el padrón.
                </p>
              </div>
            ) : equiposClienteLoading ? (
              <div className="flex items-center justify-center py-10">
                <Loader className="h-7 w-7" />
              </div>
            ) : equiposCliente.length === 0 ? (
              <div className="rounded-xl border border-dashed p-8 text-center">
                <p className="text-sm font-medium text-foreground">Sin equipos registrados</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Los equipos se pueden asociar desde la Orden de Servicio.
                </p>
              </div>
            ) : (
              <Card className="p-4">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Tipo equipo</TableHead>
                      <TableHead>Marca / Modelo</TableHead>
                      <TableHead>N° Serie</TableHead>
                      <TableHead>Estado físico</TableHead>
                      <TableHead>Garantía</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {equiposCliente.map((e) => (
                      <TableRow key={e.id}>
                        <TableCell className="font-medium">
                          {e.tipoEquipo?.nombre || (e as any).tipoEquipoNombre || '—'}
                        </TableCell>
                        <TableCell>
                          <div className="space-y-0.5">
                            <p>{e.marca || '—'}</p>
                            <p className="text-xs text-muted-foreground">{e.modelo || '—'}</p>
                          </div>
                        </TableCell>
                        <TableCell>{e.numeroSerie || '—'}</TableCell>
                        <TableCell>
                          <Badge variant="outline">{e.estadoFisico || '—'}</Badge>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {e.createdAt
                            ? new Date(e.createdAt).toLocaleDateString('es-PE')
                            : '—'}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Card>
            )}
            </AuthorizationGate>
          </TabsContent>
        ) : null}

        {hasOrdenesRTTab ? (
          <TabsContent value="ordenes-rt" className="space-y-4 pt-4">
            <AuthorizationGate permission="ordenesServicio.read">
            <Card className="p-4">
              <div className="grid gap-3 md:grid-cols-[1fr_260px] md:items-end">
                <div className="space-y-1">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Wrench className="h-4 w-4 text-primary" /> Órdenes de Servicio
                  </CardTitle>
                  <CardDescription>
                    Historial de Órdenes de Servicio del cliente seleccionado.
                  </CardDescription>
                </div>
                <CustomerAutocomplete
                  customers={dashboard.customers}
                  value={selectedCustomerId}
                  onValueChange={(value) => selectCustomer(value)}
                  placeholder="Seleccionar cliente"
                />
              </div>
              {selectedCustomer ? (
                <div className="mt-4 rounded-xl border bg-muted/30 p-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-muted-foreground">Cliente</p>
                      <p className="mt-1 truncate text-sm font-semibold text-foreground">
                        {getCustomerDisplayName(selectedCustomer)}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-10 w-10 shrink-0"
                      onClick={handleClearSelectedClient}
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              ) : null}
            </Card>

            {!selectedCustomer ? (
              <div className="rounded-xl border border-dashed p-8 text-center">
                <p className="text-sm font-medium text-foreground">Selecciona un cliente</p>
              </div>
            ) : ordenesRTLoading ? (
              <div className="flex items-center justify-center py-10">
                <Loader className="h-7 w-7" />
              </div>
            ) : ordenesRT.length === 0 ? (
              <div className="rounded-xl border border-dashed p-8 text-center">
                <p className="text-sm font-medium text-foreground">Sin órdenes de servicio</p>
              </div>
            ) : (
              <Card className="p-4">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>N° OS</TableHead>
                      <TableHead>Estado</TableHead>
                      <TableHead>Equipo</TableHead>
                      <TableHead>Técnico</TableHead>
                      <TableHead className="text-right">Total</TableHead>
                      <TableHead>Fecha</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {ordenesRT.map((o) => (
                      <TableRow key={o.id}>
                        <TableCell className="font-mono text-xs font-semibold text-primary">
                          {o.numeroOrden}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={
                              (o.estado as string) === 'ENTREGADO' || (o.estado as string) === 'CERRADO'
                                ? 'success'
                                : (o.estado as string) === 'CANCELADO' || (o.estado as string) === 'RECHAZADO' || (o.estado as string) === 'DEVUELTO'
                                  ? 'destructive'
                                  : (o.estado as string) === 'DIAGNOSTICO' || (o.estado as string) === 'PRESUPUESTO'
                                    ? 'warning'
                                    : (o.estado as string) === 'ESPERANDO_APROBACION'
                                      ? 'info'
                                      : 'default'
                            }
                          >
                            {o.estado}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          {o.clienteEquipo?.tipoEquipo?.nombre ||
                            (o.clienteEquipo as any)?.tipoEquipoNombre ||
                            '—'}
                        </TableCell>
                        <TableCell>
                          {o.tecnicoAsignado?.usuario
                            ? `${o.tecnicoAsignado.usuario.nombres} ${o.tecnicoAsignado.usuario.apellidos || ''}`.trim()
                            : '—'}
                        </TableCell>
                        <TableCell className="text-right font-medium">
                          S/ {Number(o.total ?? 0).toFixed(2)}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {o.fechaRecepcion
                            ? new Date(o.fechaRecepcion).toLocaleDateString('es-PE')
                            : '—'}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Card>
            )}
            </AuthorizationGate>
          </TabsContent>
        ) : null}

        {hasPagosOSTab ? (
          <TabsContent value="pagos-os" className="space-y-4 pt-4">
            <AuthorizationGate permission="pagosOrdenServicio.write">
            <Card className="p-4">
              <div className="grid gap-3 md:grid-cols-[1fr_260px] md:items-end">
                <div className="space-y-1">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <CreditCard className="h-4 w-4 text-primary" /> Pagos · Órdenes Servicio
                  </CardTitle>
                  <CardDescription>
                    Pagos asociados a Órdenes de Servicio del cliente seleccionado.
                  </CardDescription>
                </div>
                <CustomerAutocomplete
                  customers={dashboard.customers}
                  value={selectedCustomerId}
                  onValueChange={(value) => selectCustomer(value)}
                  placeholder="Seleccionar cliente"
                />
              </div>
              {selectedCustomer ? (
                <div className="mt-4 rounded-xl border bg-muted/30 p-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-muted-foreground">Cliente</p>
                      <p className="mt-1 truncate text-sm font-semibold text-foreground">
                        {getCustomerDisplayName(selectedCustomer)}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-10 w-10 shrink-0"
                      onClick={handleClearSelectedClient}
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              ) : null}
            </Card>

            {!selectedCustomer ? (
              <div className="rounded-xl border border-dashed p-8 text-center">
                <p className="text-sm font-medium text-foreground">Selecciona un cliente</p>
              </div>
            ) : pagosOSLoading ? (
              <div className="flex items-center justify-center py-10">
                <Loader className="h-7 w-7" />
              </div>
            ) : pagosOS.length === 0 ? (
              <div className="rounded-xl border border-dashed p-8 text-center">
                <p className="text-sm font-medium text-foreground">Sin pagos por Órdenes</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Los pagos de Órdenes de Servicio se registran en la misma OS.
                </p>
              </div>
            ) : (
              <Card className="p-4">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Fecha</TableHead>
                      <TableHead>N° OS</TableHead>
                      <TableHead>Método</TableHead>
                      <TableHead>Referencia</TableHead>
                      <TableHead className="text-right">Monto</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {pagosOS.map((p) => (
                      <TableRow key={p.id}>
                        <TableCell className="text-xs text-muted-foreground">
                          {p.fechaPago
                            ? new Date(p.fechaPago).toLocaleDateString('es-PE')
                            : '—'}
                        </TableCell>
                        <TableCell className="font-mono text-xs font-semibold text-primary">
                          {(p as any).numeroOrden || '—'}
                        </TableCell>
                        <TableCell>{(p as any).formaPago?.nombre || p.formaPagoId || '—'}</TableCell>
                        <TableCell>{p.referencia || '—'}</TableCell>
                        <TableCell className="text-right font-medium">
                          S/ {Number(p.monto ?? 0).toFixed(2)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Card>
            )}
            </AuthorizationGate>
          </TabsContent>
        ) : null}

        {hasGarantiasTab ? (
          <TabsContent value="garantias" className="space-y-4 pt-4">
            <AuthorizationGate permission="ordenesServicio.read">
            <Card className="p-4">
              <div className="grid gap-3 md:grid-cols-[1fr_260px] md:items-end">
                <div className="space-y-1">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <ShieldCheck className="h-4 w-4 text-primary" /> Garantías
                  </CardTitle>
                  <CardDescription>
                    Garantías generadas al entregar Órdenes de Servicio del cliente.
                  </CardDescription>
                </div>
                <CustomerAutocomplete
                  customers={dashboard.customers}
                  value={selectedCustomerId}
                  onValueChange={(value) => selectCustomer(value)}
                  placeholder="Seleccionar cliente"
                />
              </div>
              {selectedCustomer ? (
                <div className="mt-4 rounded-xl border bg-muted/30 p-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-muted-foreground">Cliente</p>
                      <p className="mt-1 truncate text-sm font-semibold text-foreground">
                        {getCustomerDisplayName(selectedCustomer)}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-10 w-10 shrink-0"
                      onClick={handleClearSelectedClient}
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              ) : null}
            </Card>

            {!selectedCustomer ? (
              <div className="rounded-xl border border-dashed p-8 text-center">
                <p className="text-sm font-medium text-foreground">Selecciona un cliente</p>
              </div>
            ) : garantiasRTLoading ? (
              <div className="flex items-center justify-center py-10">
                <Loader className="h-7 w-7" />
              </div>
            ) : garantiasRT.length === 0 ? (
              <div className="rounded-xl border border-dashed p-8 text-center">
                <p className="text-sm font-medium text-foreground">Sin garantías activas</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Las garantías se generan al entregar una Orden de Servicio.
                </p>
              </div>
            ) : (
              <Card className="p-4">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>N° OS</TableHead>
                      <TableHead>Inicio</TableHead>
                      <TableHead>Vence</TableHead>
                      <TableHead>Estado</TableHead>
                      <TableHead>Detalle</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {garantiasRT.map((g) => {
                      const vence = g.fechaFin ? new Date(g.fechaFin) : null
                      const hoy = new Date()
                      const vencida = vence ? vence < hoy : false
                      return (
                        <TableRow key={g.id}>
                          <TableCell className="font-mono text-xs font-semibold text-primary">
                            {(g as any).numeroOrden || '—'}
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {g.fechaInicio
                              ? new Date(g.fechaInicio).toLocaleDateString('es-PE')
                              : '—'}
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {vence ? vence.toLocaleDateString('es-PE') : '—'}
                          </TableCell>
                          <TableCell>
                            <Badge variant={vencida ? 'destructive' : 'success'}>
                              {vencida ? 'Vencida' : g.estado || 'Vigente'}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {g.terminos || '—'}
                          </TableCell>
                        </TableRow>
                      )
                    })}
                  </TableBody>
                </Table>
              </Card>
            )}
          </AuthorizationGate>
          </TabsContent>
        ) : null}
        </Tabs>

      <Dialog
        open={isPaymentDialogOpen}
        onOpenChange={(open) => {
          setIsPaymentDialogOpen(open)
          if (!open) {
            paymentForm.reset({
              monto: 0,
              formaPagoId: '',
              referenciaExterna: null,
              observaciones: null,
            })
          }
        }}
      >
        <DialogContent
          onPointerDownOutside={(event) => event.preventDefault()}
          onEscapeKeyDown={(event) => event.preventDefault()}
          className={
            'flex flex-col gap-0 overflow-hidden !p-0 sm:max-w-[560px] max-h-[calc(100vh-40px)]'
          }
        >
          <DialogHeader className="flex-shrink-0 items-start gap-1 border-b bg-popover px-6 py-4 pr-14">
            <DialogTitle>Registrar pago de cliente</DialogTitle>
            <DialogDescription>
              Aplica un pago a la deuda pendiente. Se afectarán las ventas más antiguas primero.
            </DialogDescription>
          </DialogHeader>

          <form
            className="flex min-h-0 flex-1 flex-col"
            onSubmit={(ev) => {
              ev.preventDefault()
              void handleSubmitPayment()
            }}
          >
            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-5">
              <div className="rounded-xl border bg-muted/30 p-4">
                <p className="text-xs font-medium text-muted-foreground">Saldo pendiente</p>
                <p className="mt-1 text-xl font-semibold text-rose-600">
                  {formatCurrency(accountStatement?.totals?.outstandingAmount ?? 0)}
                </p>
                {accountStatement?.pendingSales?.length ? (
                  <div className="mt-3 border-t border-muted pt-3">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                      Se aplicará a (FIFO):
                    </p>
                    <ul className="mt-1.5 space-y-1.5 text-xs">
                      {accountStatement.pendingSales.slice(0, 3).map((sale) => (
                        <li key={sale.saleId} className="flex items-center justify-between gap-3">
                          <span className="flex items-center gap-2">
                            <span className="inline-block h-1.5 w-1.5 rounded-full bg-rose-500/80" />
                            <span className="font-medium text-foreground">{sale.document}</span>
                            <span className="text-muted-foreground">
                              {formatDateTime(sale.issueDate).slice(0, 10)}
                            </span>
                          </span>
                          <span className="font-semibold text-foreground">
                            {formatCurrency(sale.outstandingAmount)}
                          </span>
                        </li>
                      ))}
                      {accountStatement.pendingSales.length > 3 ? (
                        <li className="pt-1 text-[11px] text-muted-foreground">
                          +{accountStatement.pendingSales.length - 3} comprobante
                          {accountStatement.pendingSales.length - 3 === 1 ? '' : 's'} más por{' '}
                          <span className="font-semibold text-foreground">
                            {formatCurrency(
                              accountStatement.pendingSales
                                .slice(3)
                                .reduce((sum, s) => sum + s.outstandingAmount, 0),
                            )}
                          </span>
                        </li>
                      ) : null}
                    </ul>
                  </div>
                ) : null}
              </div>

              <Controller control={paymentForm.control} name="formaPagoId" render={({ field, fieldState }) => (
                <PaymentMethodButtons value={field.value} onChange={field.onChange}
                  methods={accountStatement?.options.paymentMethods ?? []}
                  disabled={isPaymentSubmitting} error={fieldState.error?.message} />
              )} />

              <div className="space-y-2">
                <label className="text-sm font-medium">
                  Monto a pagar <span className="text-rose-600">*</span>
                </label>
                {(() => {
                  const maxAmount = accountStatement?.totals?.outstandingAmount ?? 0
                  const montoError = paymentForm.formState.errors.monto?.message
                  return (
                    <div className="space-y-1">
                      <Input
                        disabled={!paymentForm.watch('formaPagoId') || isPaymentSubmitting}
                        ref={paymentAmountInputRef}
                        type="number"
                        step="0.01"
                        min={0.01}
                        max={maxAmount}
                        onBlur={(ev) => {
                          const raw = ev.target.value
                          if (!raw) {
                            paymentForm.setValue('monto', 0)
                            paymentForm.setError('monto', {
                              type: 'manual',
                              message: 'Ingresa el monto a pagar.',
                            })
                            return
                          }
                          const parsed = Number(raw)
                          if (!Number.isFinite(parsed)) {
                            paymentForm.setValue('monto', 0)
                            paymentForm.setError('monto', {
                              type: 'manual',
                              message: 'Ingresa un monto válido.',
                            })
                            return
                          }
                          const amount = Number(parsed.toFixed(2))
                          paymentForm.setValue('monto', amount)
                          if (amount <= 0) {
                            paymentForm.setError('monto', {
                              type: 'manual',
                              message: 'El monto debe ser mayor a 0.',
                            })
                            return
                          }
                          if (amount > maxAmount + 0.0001) {
                            paymentForm.setError('monto', {
                              type: 'manual',
                              message: `El monto no puede superar el saldo pendiente de ${formatCurrency(
                                maxAmount,
                              )}.`,
                            })
                            return
                          }
                          paymentForm.clearErrors('monto')
                        }}
                        placeholder="0.00"
                      />
                      <p className="text-xs text-muted-foreground">
                        Máximo a pagar: <span className="font-medium">{formatCurrency(maxAmount)}</span>
                      </p>
                      {montoError && (
                        <p className="text-xs font-medium text-rose-600">{montoError}</p>
                      )}
                    </div>
                  )
                })()}
              </div>



              <div className="space-y-2">
                <label className="text-sm font-medium">Referencia</label>
                <Controller
                  control={paymentForm.control}
                  name="referenciaExterna"
                  render={({ field }) => (
                    <Input
                      value={field.value ?? ''}
                      onChange={(ev) =>
                        field.onChange(ev.target.value === '' ? null : ev.target.value)
                      }
                      onBlur={field.onBlur}
                      placeholder="Opcional: código operación, voucher, N° externo..."
                    />
                  )}
                />
              </div>

              <div className="space-y-2">
                <label className="text-sm font-medium">Observaciones</label>
                <Controller
                  control={paymentForm.control}
                  name="observaciones"
                  render={({ field }) => (
                    <Textarea
                      value={field.value ?? ''}
                      onChange={(ev) =>
                        field.onChange(ev.target.value === '' ? null : ev.target.value)
                      }
                      onBlur={field.onBlur}
                      rows={3}
                      placeholder="Opcional: comentarios internos sobre este pago..."
                    />
                  )}
                />
              </div>
            </div>

            <DialogFooter className="flex-shrink-0 gap-2 border-t bg-popover px-6 py-4">
              <Button
                type="button"
                variant="outline"
                disabled={isPaymentSubmitting}
                onClick={() => {
                  setIsPaymentDialogOpen(false)
                  paymentForm.reset({
                    monto: 0,
                    formaPagoId: '',
                    referenciaExterna: null,
                    observaciones: null,
                  })
                }}
              >
                Cancelar
              </Button>
              <Button type="submit" variant="success" disabled={isPaymentSubmitting || !paymentForm.watch('formaPagoId')}>
                {isPaymentSubmitting ? (
                  <>
                    <Loader className="mr-2 h-4 w-4" />
                    Registrando...
                  </>
                ) : (
                  'Registrar pago'
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={isLoyaltyRedeemDialogOpen} onOpenChange={(open) => {
        setIsLoyaltyRedeemDialogOpen(open)
        if (!open && !isLoyaltyRedeemSubmitting) setLoyaltyRedeemPoints('')
      }}>
        <DialogContent className="flex max-h-[calc(100vh-40px)] flex-col gap-0 overflow-hidden !p-0 sm:max-w-[480px]">
          <DialogHeader className="flex-shrink-0 border-b bg-popover px-6 py-4">
            <DialogTitle>Canjear puntos</DialogTitle>
            <DialogDescription>El valor se convertirá en saldo a favor para usarlo en una próxima venta. No genera un movimiento de caja.</DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-5">
            <div className="rounded-lg border bg-muted/30 p-3 text-sm">
              <p><span className="text-muted-foreground">Puntos disponibles en tu alcance: </span><strong>{(accountStatement?.loyalty.balance ?? 0).toLocaleString('es-PE')}</strong></p>
              <p className="mt-1"><span className="text-muted-foreground">Conversión: </span><strong>{accountStatement?.loyalty.redemptionPointsPerSole ?? 100} puntos = S/ 1.00</strong></p>
            </div>
            <div className="space-y-2">
              <label htmlFor="loyalty-redeem-points" className="text-sm font-medium">Puntos a canjear</label>
              <Input
                id="loyalty-redeem-points"
                type="number"
                inputMode="numeric"
                min={accountStatement?.loyalty.redemptionPointsPerSole ?? 100}
                max={accountStatement?.loyalty.balance ?? 0}
                step="1"
                value={loyaltyRedeemPoints}
                onChange={(event) => setLoyaltyRedeemPoints(event.target.value)}
                disabled={isLoyaltyRedeemSubmitting}
                autoFocus
              />
            </div>
            <div className="rounded-lg border border-violet-200 bg-violet-50 p-4 dark:border-violet-900 dark:bg-violet-950/40">
              <p className="text-sm text-muted-foreground">Se agregará al saldo a favor</p>
              <p className="mt-1 text-2xl font-semibold text-violet-800 dark:text-violet-200">
                {formatCurrency(Math.floor((Number(loyaltyRedeemPoints) * 100) / (accountStatement?.loyalty.redemptionPointsPerSole ?? 100)) / 100)}
              </p>
              <p className="mt-2 text-xs text-muted-foreground">Saldo actual: {formatCurrency(accountStatement?.summary.prepaidBalance ?? 0)}</p>
            </div>
          </div>
          <DialogFooter className="flex-shrink-0 gap-2 border-t bg-popover px-6 py-4">
            <Button type="button" variant="outline" disabled={isLoyaltyRedeemSubmitting} onClick={() => setIsLoyaltyRedeemDialogOpen(false)}>Cancelar</Button>
            <Button
              type="button"
              variant="success"
              disabled={isLoyaltyRedeemSubmitting || !loyaltyRedeemPoints || Number(loyaltyRedeemPoints) < (accountStatement?.loyalty.redemptionPointsPerSole ?? 100) || Number(loyaltyRedeemPoints) > (accountStatement?.loyalty.balance ?? 0) || !Number.isSafeInteger(Number(loyaltyRedeemPoints))}
              onClick={() => void handleRedeemLoyaltyPoints()}
            >
              {isLoyaltyRedeemSubmitting ? <><Loader className="mr-2 h-4 w-4" />Canjeando...</> : 'Canjear y agregar saldo'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={isWalletDialogOpen} onOpenChange={(open) => {
        setIsWalletDialogOpen(open)
        if (!open) walletForm.reset({ monto: 0, formaPagoId: '', referenciaExterna: null, observaciones: null })
      }}>
        <DialogContent className="flex max-h-[calc(100vh-40px)] flex-col gap-0 overflow-hidden !p-0 sm:max-w-[540px]" onPointerDownOutside={(event) => event.preventDefault()} onEscapeKeyDown={(event) => event.preventDefault()}>
          <DialogHeader className="flex-shrink-0 border-b bg-popover px-6 py-4">
            <DialogTitle>Recargar saldo a favor</DialogTitle>
            <DialogDescription>El importe se suma al saldo prepago del cliente y se registra como ingreso en tu turno activo.</DialogDescription>
          </DialogHeader>
          <form className="flex min-h-0 flex-1 flex-col" onSubmit={(event) => { event.preventDefault(); void handleSubmitWalletRecharge() }}>
            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-5">
              <div className="rounded-lg border bg-muted/30 p-3 text-sm">
                <span className="text-muted-foreground">Saldo actual: </span>
                <strong>{formatCurrency(accountStatement?.summary.prepaidBalance ?? 0)}</strong>
              </div>
              <Controller control={walletForm.control} name="formaPagoId" render={({ field, fieldState }) => (
                <PaymentMethodButtons value={field.value} onChange={field.onChange} methods={accountStatement?.options.paymentMethods ?? []} disabled={isWalletSubmitting} error={fieldState.error?.message} />
              )} />
              <div className="space-y-2">
                <label className="text-sm font-medium">Monto recibido <span className="text-rose-600">*</span></label>
                <Input type="number" inputMode="decimal" min="0.01" step="0.01" disabled={!walletForm.watch('formaPagoId') || isWalletSubmitting} {...walletForm.register('monto', { valueAsNumber: true })} />
                {walletForm.formState.errors.monto?.message ? <p className="text-xs text-rose-600">{walletForm.formState.errors.monto.message}</p> : null}
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">Referencia (opcional)</label>
                <Controller control={walletForm.control} name="referenciaExterna" render={({ field }) => <Input value={field.value ?? ''} onChange={(event) => field.onChange(event.target.value || null)} placeholder="Código de operación o voucher" />} />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">Observaciones (opcional)</label>
                <Controller control={walletForm.control} name="observaciones" render={({ field }) => <Textarea value={field.value ?? ''} onChange={(event) => field.onChange(event.target.value || null)} rows={2} placeholder="Detalle interno de la recarga" />} />
              </div>
            </div>
            <DialogFooter className="flex-shrink-0 gap-2 border-t bg-popover px-6 py-4">
              <Button type="button" variant="outline" disabled={isWalletSubmitting} onClick={() => setIsWalletDialogOpen(false)}>Cancelar</Button>
              <Button type="submit" variant="success" disabled={isWalletSubmitting || !walletForm.watch('formaPagoId')}>
                {isWalletSubmitting ? <><Loader className="mr-2 h-4 w-4" />Registrando...</> : 'Registrar recarga'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <CustomerFormDialog
        open={isDialogOpen}
        onOpenChange={(nextOpen) => {
          setIsDialogOpen(nextOpen)
          if (!nextOpen) {
            setEditingCustomer(null)
          }
        }}
        mode={editingCustomer ? 'edit' : 'create'}
        editingCustomer={editingCustomer}
        accessToken={accessToken}
        tiposDocumento={dashboard.options.tiposDocumento}
        tiposPersona={dashboard.options.tiposPersona}
        refreshDashboardCallback={loadDashboard}
      />

      <SaleDetailsDialog
        open={Boolean(historySale)}
        onOpenChange={(open) => { if (!open) setHistorySale(null) }}
        accessToken={accessToken}
        sale={historySale ? { id: historySale.id, code: historySale.document } : null}
      />

      <Dialog
        open={isDeleteDialogOpen}
        onOpenChange={(open) => {
          setIsDeleteDialogOpen(open)
          if (!open) {
            setDeleteTarget(null)
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Eliminar cliente</DialogTitle>
            <DialogDescription>
              Esta acción hará una baja lógica del cliente y dejará de aparecer en el padrón activo.
            </DialogDescription>
          </DialogHeader>

          <div className="rounded-lg border bg-muted/20 p-3 text-sm">
            {deleteTarget?.nombreCompleto || deleteTarget?.razonSocial || 'Cliente no seleccionado'}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setIsDeleteDialogOpen(false)
                setDeleteTarget(null)
              }}
              disabled={isDeleting}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="danger"
              onClick={handleDeleteCustomer}
              disabled={isDeleting}
            >
              {isDeleting ? (
                <>
                  <Loader className="h-4 w-4 text-current" />
                  Eliminando...
                </>
              ) : (
                <>
                  <Trash2 className="mr-1 h-4 w-4" />
                  Confirmar baja
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
