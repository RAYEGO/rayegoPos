import {
  ArrowLeft,
  BadgeDollarSign,
  ChevronDown,
  ChevronRight,
  CircleDollarSign,
  ClipboardCheck,
  CreditCard,
  FileDown,
  HandCoins,
  MapPin,
  Pencil,
  PlayCircle,
  Plus,
  Power,
  Printer,
  RefreshCw,
  ShieldCheck,
  Timer,
  Wallet,
  Wrench,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { toast } from 'sonner'
import { z } from 'zod'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardDescription,
  CardContent,
  CardHeader,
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
import { SidePanel, SidePanelClose, SidePanelContent } from '@/components/ui/side-panel'
import { AuthorizationGate } from '@/components/auth/AuthorizationGate'
import { CashOpeningNotifications } from '@/components/cash/OpeningLongOpenReminderAlert'
import { FundsSection } from '@/components/cash/FundsSection'
import { CashDrawerHistory } from '@/components/cash/CashDrawerHistory'
import { BranchBadge } from '@/components/cash/BranchBadge'
import { cashRegisterAdministrationAccess } from '@shared/cashRegisterAdministration'
import { rtService } from '@/services/rtService'
import type { OrdenPago, OrdenServicio } from '@/types/rayegotech'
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
import { PaymentMethodButtons } from '@/components/ui/payment-method-buttons'
import {
  buildPaymentCategoryGroups,
  classifyPaymentMethod,
  labelForCategory,
  labelForMethodCode,
} from '@/lib/payment-methods'
import type { PaymentCategory } from '@/lib/payment-methods'
import {
  computeOpeningExpectedCash,
  filterMovementsByOpening,
  resolveCashDrawerSelection,
} from '@shared/cashDrawerScope'
import { useAuth } from '@/hooks/useAuth'
import { useAuthorization } from '@/hooks/useAuthorization'
import { useBusinessFeatures } from '@/hooks/useBusinessFeatures'
import { useHandleUnauthorized } from '@/hooks/useHandleUnauthorized'
import { ApiError, ApiNetworkError } from '@/services/apiClient'
import { cashierService } from '@/services/cashierService'
import type { AuthRole } from '@/types/auth'
import type {
  CashDrawerRecord,
  CashDrawerStatus,
  CashMovementType,
  CashierDashboardResponse,
  CashCountsResponse,
  CashReconciliationPreviewResponse,
  CashRegisterRecord,
  CashTurnRecord,
  CashTurnStartOption,
  CashTurnStatus,
  CashTurnDigitalSummaryResponse,
  CreateCashCountPayload,
  FinalizeCashTurnPayload,
  OpenCashDrawerPayload,
  CreateCashMovementPayload,
  SaveCashReconciliationPayload,
  StartCashTurnPayload,
  ValidateCashTurnPayload,
} from '@/types/cashier'

/**
 * Etapa 3C.7.3: etiquetas de las declaraciones de efectivo por turno.
 *
 * El cajero saliente solo declara el efectivo que deja en la caja; no se
 * registra una entrega física entre cajeros. El entrante declara el efectivo
 * que encuentra y el supervisor el que cuenta al validar.
 */
const CASH_TURN_AMOUNT_LABELS = {
  declaradoAlIniciar: 'Declarado al iniciar',
  declaradoAlFinalizar: 'Declarado al finalizar',
  diferenciaConTurnoAnterior: 'Diferencia con el turno anterior',
} as const

function formatCurrency(value: number) {
  return new Intl.NumberFormat('es-PE', {
    style: 'currency',
    currency: 'PEN',
    minimumFractionDigits: 2,
  }).format(value)
}

/** Tolerancia monetaria: diferencias menores a medio céntimo no son diferencias. */
const MONEY_EPSILON = 0.005

function roundMoney2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100
}

/**
 * Etapa 3C.7.3: espejo en cliente de `resolveIncomingTurnRule` del servidor.
 *
 * Decide si el efectivo declarado por el cajero entrante se compara con lo
 * declarado por el saliente y si la diferencia obliga a registrar
 * observaciones. La autoridad es el servidor: esto solo habilita la validación
 * previa en la interfaz. No registra ninguna entrega física ni movimiento.
 */
function resolveIncomingTurnRuleClient(input: {
  previousEstado: CashTurnStatus | null
  montoEntregado: number | null
  montoRecibido: number | null
}): { compararConSaliente: boolean; diferencia: number | null; requiereObservaciones: boolean } {
  if (input.previousEstado !== 'PENDIENTE_VALIDACION') {
    return { compararConSaliente: false, diferencia: null, requiereObservaciones: false }
  }

  const entregado = input.montoEntregado
  const recibido = input.montoRecibido
  if (entregado == null || recibido == null) {
    return { compararConSaliente: false, diferencia: null, requiereObservaciones: false }
  }

  const diferencia = roundMoney2(recibido - entregado)
  return {
    compararConSaliente: true,
    diferencia,
    requiereObservaciones: Math.abs(diferencia) >= MONEY_EPSILON,
  }
}

function formatDateTimeDisplay(value: string | null | undefined) {
  if (!value) {
    return { date: '—', time: '' }
  }

  const date = new Date(value)
  if (Number.isNaN(date.getTime())) {
    return { date: value, time: '' }
  }

  return {
    date: new Intl.DateTimeFormat('es-PE', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date),
    time: new Intl.DateTimeFormat('es-PE', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(date),
  }
}

function pad2(value: number) {
  return value < 10 ? `0${value}` : `${value}`
}

function fmtDate(iso: string | null | undefined): string {
  if (!iso) return '—'
  if (iso.length >= 10) {
    const d = iso.slice(0, 10)
    const [y, m, day] = d.split('-')
    if (y && m && day) return `${day}/${m}/${y}`
  }
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso.slice(0, 10) || '—'
  return `${pad2(date.getDate())}/${pad2(date.getMonth() + 1)}/${date.getFullYear()}`
}

function getDrawerStatusVariant(status: CashDrawerStatus) {
  if (status === 'ABIERTA') return 'success'
  if (status === 'EN_CIERRE') return 'warning'
  return 'outline'
}

function CashDrawerStaff({ drawer }: { drawer?: CashDrawerRecord }) {
  if (!drawer) return null

  return (
    <div className="space-y-1 text-xs text-muted-foreground">
      <p>
        Abierta por <span className="font-medium text-foreground">{drawer.cashierName || '—'}</span>
      </p>
      {drawer.status === 'ABIERTA' && drawer.activeCashierName !== undefined ? (
        <p>
          {drawer.activeCashierName ? (
            <>
              Turno activo <span className="font-medium text-foreground">{drawer.activeCashierName}</span>
            </>
          ) : 'Sin turno activo'}
        </p>
      ) : null}
    </div>
  )
}

function getTurnStatusVariant(status: CashTurnStatus) {
  if (status === 'ACTIVO') return 'success'
  if (status === 'PENDIENTE_VALIDACION') return 'warning'
  if (status === 'ANULADO') return 'destructive'
  return 'outline'
}

function getTurnUserName(user: { nombres: string; apellidos: string } | null | undefined) {
  if (!user) return '—'
  return `${user.nombres} ${user.apellidos}`.trim() || '—'
}

function getMovementVariant(type: CashMovementType | string) {
  if (type === 'VENTA' || type === 'INGRESO_MANUAL' || type === 'SERVICIO_TECNICO') return 'success'
  if (type === 'CUADRE') return 'info'
  return 'warning'
}

// Zod schemas for forms
const openCashDrawerSchema = z.object({
  openingAmount: z
    .number()
    .min(0.01, 'El monto debe ser mayor a 0'),
  observations: z.string().optional(),
})

const createCashMovementSchema = z.object({
  openingId: z.string().min(1, 'Selecciona una apertura de caja'),
  type: z.enum(['INGRESO', 'EGRESO']),
  paymentMethodId: z.string().min(1, 'Selecciona un medio de dinero.'),
  amount: z.number().min(0.01, 'El monto debe ser mayor a 0'),
  concept: z.string().min(1, 'El concepto es obligatorio'),
  reference: z.string().optional(),
})

const cashCountSchema = z.object({
  openingId: z.string().min(1, 'Selecciona una apertura de caja'),
  countedCashAmount: z.number().min(0, 'El monto debe ser mayor o igual a 0'),
  observations: z.string().optional(),
})

type OpenCashDrawerFormValues = z.infer<typeof openCashDrawerSchema>
type CreateCashMovementFormValues = z.infer<typeof createCashMovementSchema>
type CashCountFormValues = z.infer<typeof cashCountSchema>

export function CajaPage() {
  const { session } = useAuth()
  const [section, setSection] = useState<'caja' | 'fondos' | 'administracion'>('caja')
  const [cashSubsection, setCashSubsection] = useState<'operacion' | 'turnos' | 'historial'>('operacion')
  const [fundsBusy, setFundsBusy] = useState(false)
  const canConsultFunds = session?.user.roles.some((role) =>
    ['ADMIN', 'ADMIN_EMPRESA', 'ADMIN_BOTICA', 'ADMIN_SERVICIO_TECNICO',
      'SUPERVISOR', 'SUPERVISOR_BOTICA', 'SUPERVISOR_ST'].includes(role),
  )
  const accessToken = session?.accessToken ?? ''
  const activeBranchName = session?.user.branchName ?? 'Sucursal activa'
  const canSelectCashBranch = (session?.user.roles ?? []).some((role) =>
    ['ADMIN', 'ADMIN_EMPRESA', 'ADMIN_BOTICA', 'ADMIN_SERVICIO_TECNICO', 'SUPERVISOR', 'SUPERVISOR_BOTICA', 'SUPERVISOR_ST'].includes(role),
  )
  const [selectedCashBranchId, setSelectedCashBranchId] = useState(session?.user.branchId ?? '')
  const cashBranchId = canSelectCashBranch ? selectedCashBranchId || session?.user.branchId : undefined
  const isSessionBranchSelected = !canSelectCashBranch || !cashBranchId || cashBranchId === session?.user.branchId
  const { isFeatureEnabled } = useBusinessFeatures()
  const hasOSTab = isFeatureEnabled('cashier_tab_os_payments')
  const { can } = useAuthorization()
  // El listado de turnos pendientes es de supervisión: solo se consulta si el
  // usuario tiene el permiso específico (administradores y supervisores).
  const canSuperviseTurns = can('caja.turnos.supervisar')
  const canCloseDrawer = useMemo<boolean>(() => {
    if (!session?.user) return false
    const ROLES_CIERRE_CAJA_BOTICA: ReadonlySet<AuthRole> = new Set([
      'ADMIN',
      'ADMIN_EMPRESA',
      'ADMIN_POS',
      'ADMIN_BOTICA',
      'SUPERVISOR',
      'SUPERVISOR_BOTICA',
    ])
    const ROLES_CIERRE_CAJA_ST: ReadonlySet<AuthRole> = new Set([
      'ADMIN',
      'ADMIN_EMPRESA',
      'ADMIN_POS',
      'ADMIN_SERVICIO_TECNICO',
      'SUPERVISOR',
      'SUPERVISOR_ST',
    ])
    const rolesUsuario = session.user.roles ?? []
    const tipo = session.user.companyTypeCode
    const esST = tipo === 'SERVICIO_TECNICO'
    const permitidos = esST ? ROLES_CIERRE_CAJA_ST : ROLES_CIERRE_CAJA_BOTICA
    return rolesUsuario.some((r) => permitidos.has(r))
  }, [session])
  const closeDrawerDisabledReason = useMemo<string | null>(() => {
    if (canCloseDrawer) return null
    return 'Tu rol no puede realizar el cierre definitivo. Contacta a tu administrador o supervisor.'
  }, [canCloseDrawer])
  const [dashboard, setDashboard] = useState<CashierDashboardResponse | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [cashDrawersPage, setCashDrawersPage] = useState(1)
  const cashDrawersPageSize = 4
  // El listado histórico de cajas se mantiene plegado para no empujar el resumen
  // hacia abajo; la caja/apertura activa se elige con un selector compacto.

  // Dialog state
  const [openDrawerDialogOpen, setOpenDrawerDialogOpen] = useState(false)
  const [createMovementDialogOpen, setCreateMovementDialogOpen] = useState(false)
  const [cashCountDialogOpen, setCashCountDialogOpen] = useState(false)
  const [closeConfirmDialogOpen, setCloseConfirmDialogOpen] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [selectedDrawerId, setSelectedDrawerId] = useState<string | null>(null)

  // Cajas físicas (estructura). El listado de aperturas es distinto: una misma
  // caja física puede tener varias aperturas históricas (ABIERTA/CERRADA).
  const [selectedCashRegisterId, setSelectedCashRegisterId] = useState('')
  const [registerBranchId, setRegisterBranchId] = useState(session?.user.branchId ?? '')
  const [administrationRegisters, setAdministrationRegisters] = useState<CashRegisterRecord[]>([])
  const [registerListLoading, setRegisterListLoading] = useState(false)
  const registerListRequest = useRef(0)
  const invalidateAdministrationRequests = useCallback(() => { registerListRequest.current++ }, [])
  const [registerFormCodigo, setRegisterFormCodigo] = useState('')
  const [registerFormNombre, setRegisterFormNombre] = useState('')
  const [registerFormDescripcion, setRegisterFormDescripcion] = useState('')
  const [editingRegisterId, setEditingRegisterId] = useState<string | null>(null)
  const [registerFormError, setRegisterFormError] = useState<string | null>(null)
  const [isRegisterSubmitting, setIsRegisterSubmitting] = useState(false)

  // Turno de cajero (independiente del cierre definitivo de la apertura física)
  const [activeTurn, setActiveTurn] = useState<CashTurnRecord | null>(null)
  const [isTurnLoading, setIsTurnLoading] = useState(false)
  const [turnError, setTurnError] = useState<string | null>(null)
  const [startTurnDialogOpen, setStartTurnDialogOpen] = useState(false)
  const [finalizeTurnDialogOpen, setFinalizeTurnDialogOpen] = useState(false)
  const [validateTurnDialogOpen, setValidateTurnDialogOpen] = useState(false)
  const [startTurnMontoRecibido, setStartTurnMontoRecibido] = useState('')
  const [startTurnObservaciones, setStartTurnObservaciones] = useState('')
  // Cajas físicas elegibles para iniciar turno (apertura ABIERTA, caja activa y
  // sin otro turno activo). El backend entrega solo el contexto mínimo del turno
  // anterior de esa caja; no es el historial de aperturas de otros usuarios.
  const [turnStartOptions, setTurnStartOptions] = useState<CashTurnStartOption[]>([])
  const [selectedTurnStartOptionId, setSelectedTurnStartOptionId] = useState('')
  const [isTurnStartOptionsLoading, setIsTurnStartOptionsLoading] = useState(false)
  const [turnStartOptionsError, setTurnStartOptionsError] = useState<string | null>(null)
  const [finalizeTurnMontoEntregado, setFinalizeTurnMontoEntregado] = useState('')
  const [finalizeTurnObservaciones, setFinalizeTurnObservaciones] = useState('')
  // Etapa 3C.7.3: finalización excepcional por ADMIN/SUPERVISOR de un turno ajeno
  // que quedó activo porque el cajero se retiró sin finalizar ni declarar.
  const [finalizeTurnTarget, setFinalizeTurnTarget] = useState<CashTurnRecord | null>(null)
  const [finalizeTurnExcepcional, setFinalizeTurnExcepcional] = useState(false)
  const [finalizeTurnMotivo, setFinalizeTurnMotivo] = useState('')
  const [finalizeTurnMontoContado, setFinalizeTurnMontoContado] = useState('')
  // Resumen digital informativo mostrado al cajero tras finalizar su turno.
  const [digitalSummary, setDigitalSummary] = useState<CashTurnDigitalSummaryResponse | null>(null)
  const [digitalSummaryDialogOpen, setDigitalSummaryDialogOpen] = useState(false)
  const [validateTurnObservaciones, setValidateTurnObservaciones] = useState('')
  // Regla 6: importe contado/validado por el supervisor (obligatorio).
  const [validateTurnMontoValidado, setValidateTurnMontoValidado] = useState('')

  // Turnos pendientes de validación (supervisión de sucursales autorizadas)
  const [pendingTurns, setPendingTurns] = useState<CashTurnRecord[]>([])
  const [pendingTurnsTotal, setPendingTurnsTotal] = useState(0)
  const [pendingTurnsPage, setPendingTurnsPage] = useState(1)
  const [pendingTurnsTotalPages, setPendingTurnsTotalPages] = useState(1)
  const [isPendingTurnsLoading, setIsPendingTurnsLoading] = useState(false)
  const [pendingTurnsError, setPendingTurnsError] = useState<string | null>(null)
  // Etapa 3C.7.3: turnos ACTIVOS sin finalizar de sucursales autorizadas. Permiten
  // detectar turnos abandonados y finalizarlos excepcionalmente.
  const [activeSupervisionTurns, setActiveSupervisionTurns] = useState<CashTurnRecord[]>([])
  const [isActiveSupervisionLoading, setIsActiveSupervisionLoading] = useState(false)
  const [activeSupervisionError, setActiveSupervisionError] = useState<string | null>(null)
  // Turno seleccionado para validar (puede venir del turno activo o del listado de pendientes).
  const [validateTurnTarget, setValidateTurnTarget] = useState<CashTurnRecord | null>(null)
  const [detailTab, setDetailTab] = useState<
    'resumen' | 'movimientos' | 'conciliacion' | 'historial' | 'pagos-os'
  >('resumen')

  useEffect(() => {
    setDetailTab((prev) => {
      if (prev === 'pagos-os' && !hasOSTab) return 'resumen'
      return prev
    })
  }, [hasOSTab])

  const [reconciliationPreview, setReconciliationPreview] =
    useState<CashReconciliationPreviewResponse | null>(null)
  const [reconciliationCounted, setReconciliationCounted] = useState<Record<string, number>>({})
  const [reconciliationObservations, setReconciliationObservations] = useState('')
  const [isReconciliationLoading, setIsReconciliationLoading] = useState(false)
  const [reconciliationError, setReconciliationError] = useState<string | null>(null)

  const [cashCounts, setCashCounts] = useState<CashCountsResponse | null>(null)
  const [isCashCountsLoading, setIsCashCountsLoading] = useState(false)
  const [cashCountsError, setCashCountsError] = useState<string | null>(null)
  // Los submedios digitales (Yape, Plin, transferencia, etc.) quedan plegados
  // inicialmente para priorizar los saldos principales del resumen.
  const [digitalCategoryExpanded, setDigitalCategoryExpanded] = useState(false)

  const [movementTypeFilter, setMovementTypeFilter] = useState<
    'TODOS' | 'SERVICIO_TECNICO' | 'OTROS'
  >('TODOS')
  type PagoOSExtendido = OrdenPago & {
    ordenNumero?: string
    clienteNombre?: string
    ordenEstado?: string
  }
  const [pagosOS, setPagosOS] = useState<PagoOSExtendido[]>([])
  const [pagosOSLoading, setPagosOSLoading] = useState(false)

  // Forms
  const openDrawerForm = useForm<OpenCashDrawerFormValues>({
    resolver: zodResolver(openCashDrawerSchema),
    defaultValues: {
      openingAmount: 0,
      observations: '',
    },
  })

  const createMovementForm = useForm<CreateCashMovementFormValues>({
    resolver: zodResolver(createCashMovementSchema),
    defaultValues: {
      openingId: '',
      type: 'INGRESO',
      paymentMethodId: '',
      amount: 0,
      concept: '',
      reference: '',
    },
  })

  const setMovementOpeningIdRef = useRef(createMovementForm.setValue)
  setMovementOpeningIdRef.current = createMovementForm.setValue

  const cashCountForm = useForm<CashCountFormValues>({
    resolver: zodResolver(cashCountSchema),
    defaultValues: {
      openingId: '',
      countedCashAmount: 0,
      observations: '',
    },
  })

  const handleUnauthorized = useHandleUnauthorized('CajaPage')
  const loadAdministrationRegisters = useCallback(async () => {
    if (!accessToken || !registerBranchId) return
    const sequence = ++registerListRequest.current
    setRegisterListLoading(true)
    try {
      const response = await cashierService.listRegisters(accessToken, registerBranchId)
      if (sequence === registerListRequest.current) setAdministrationRegisters(response.registers)
    } catch (err) {
      if (sequence !== registerListRequest.current) return
      setAdministrationRegisters([])
      if (err instanceof ApiError && err.status === 401) await handleUnauthorized()
      else setRegisterFormError(err instanceof Error ? err.message : 'No se pudieron consultar las cajas.')
    } finally {
      if (sequence === registerListRequest.current) setRegisterListLoading(false)
    }
  }, [accessToken, registerBranchId, handleUnauthorized])


  // Referencias estables de la selección de apertura. `loadDashboard` debe
  // decidir la apertura por defecto sin reutilizar una selección obsoleta ni
  // elegir a ciegas la primera de la lista (que podría ser la de otro cajero).
  const selectedDrawerIdRef = useRef<string | null>(null)
  selectedDrawerIdRef.current = selectedDrawerId
  const activeTurnAperturaRef = useRef<string | null>(null)
  activeTurnAperturaRef.current = activeTurn?.aperturaCajaId ?? null
  const canSuperviseTurnsRef = useRef(false)
  canSuperviseTurnsRef.current = canSuperviseTurns

  const loadDashboard = useCallback(async (branchOverride?: string): Promise<boolean> => {
    if (!accessToken) {
      return false
    }

    setIsLoading(true)
    setError(null)

    try {
      const response = await cashierService.getDashboard(
        accessToken,
        canSelectCashBranch && (branchOverride ?? selectedCashBranchId)
          ? { branchId: branchOverride ?? selectedCashBranchId }
          : {},
      )
      setDashboard(response)

      // Selección de la apertura a consultar acotada al propio cajero: se
      // conserva la selección explícita y, si no existe, se prefiere la apertura
      // del turno activo o la abierta por el propio usuario. Nunca se selecciona
      // automáticamente la apertura de otro cajero de la sucursal.
      const nextSelectedId = resolveCashDrawerSelection({
        drawers: response.cashDrawers.filter((drawer) => drawer.status !== 'CERRADA'),
        currentSelectedId: selectedDrawerIdRef.current,
        activeTurnAperturaId: activeTurnAperturaRef.current,
        canSupervise: canSuperviseTurnsRef.current,
      })
      setSelectedDrawerId(nextSelectedId)

      const nextDrawer = nextSelectedId
        ? response.cashDrawers.find((drawer) => drawer.id === nextSelectedId) ?? null
        : null
      if (nextDrawer) {
        setMovementOpeningIdRef.current('openingId', nextDrawer.id)
      }
      return true
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        await handleUnauthorized()
        return false
      }

      if (err instanceof ApiError || err instanceof ApiNetworkError) {
        setError(err.message)
        return false
      }

      setError(err instanceof Error ? err.message : 'Error al cargar el dashboard')
      return false
    } finally {
      setIsLoading(false)
    }
  }, [accessToken, canSelectCashBranch, handleUnauthorized, selectedCashBranchId])

  const loadActiveTurn = useCallback(async () => {
    if (!accessToken) return

    setIsTurnLoading(true)
    setTurnError(null)
    try {
      const response = await cashierService.getActiveTurn(accessToken)
      setActiveTurn(response)
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        await handleUnauthorized()
        return
      }

      if (err instanceof ApiError && (err.status === 403 || err.status === 404)) {
        // El usuario no tiene permiso de lectura de caja o no hay contexto de sucursal:
        // no se bloquea el resto de la pantalla, solo no se muestra el turno.
        setActiveTurn(null)
        setTurnError(err.message)
        return
      }

      setTurnError(err instanceof Error ? err.message : 'Error al consultar el turno activo.')
      setActiveTurn(null)
    } finally {
      setIsTurnLoading(false)
    }
  }, [accessToken, handleUnauthorized])

  // Cajas físicas en las que se puede iniciar un turno: el backend devuelve solo
  // las que tienen apertura ABIERTA, caja activa y sin turno activo de otro
  // cajero. No expone el historial de aperturas; solo el contexto mínimo del
  // turno anterior para continuar una caja compartida.
  const loadTurnStartOptions = useCallback(async () => {
    if (!accessToken) return

    setIsTurnStartOptionsLoading(true)
    setTurnStartOptionsError(null)
    try {
      const response = await cashierService.getTurnStartOptions(accessToken)
      setTurnStartOptions(response.options)
      setSelectedTurnStartOptionId((current) => {
        if (response.options.some((option) => option.aperturaCajaId === current)) return current
        return response.options.length === 1 ? response.options[0].aperturaCajaId : ''
      })
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        await handleUnauthorized()
        return
      }

      setTurnStartOptions([])
      setTurnStartOptionsError(
        err instanceof Error ? err.message : 'Error al consultar las cajas disponibles.',
      )
    } finally {
      setIsTurnStartOptionsLoading(false)
    }
  }, [accessToken, handleUnauthorized])

  useEffect(() => {
    void loadDashboard()
    void loadActiveTurn()
    void loadTurnStartOptions()
  }, [loadDashboard, loadActiveTurn, loadTurnStartOptions])

  const pendingTurnsPageSize = 10

  const loadPendingTurns = useCallback(
    async (page = 1, branchOverride?: string) => {
      if (!accessToken) return

      // Sin permiso de supervisión no se consulta el endpoint: el cajero no debe
      // disparar llamadas que el backend rechazará con 403.
      if (!canSuperviseTurns) {
        setPendingTurns([])
        setPendingTurnsTotal(0)
        setPendingTurnsTotalPages(1)
        setPendingTurnsError(null)
        return
      }

      setIsPendingTurnsLoading(true)
      setPendingTurnsError(null)
      try {
        const response = await cashierService.getPendingTurns(accessToken, {
          page,
          pageSize: pendingTurnsPageSize,
          sucursalId: canSelectCashBranch ? branchOverride ?? selectedCashBranchId : undefined,
        })
        setPendingTurns(response.items)
        setPendingTurnsTotal(response.pagination.totalItems)
        setPendingTurnsPage(response.pagination.page)
        setPendingTurnsTotalPages(response.pagination.totalPages)
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          await handleUnauthorized()
          return
        }

        if (err instanceof ApiError && err.status === 403) {
          // Sin autorización para el listado: no se bloquea el resto de la pantalla.
          setPendingTurns([])
          setPendingTurnsTotal(0)
          setPendingTurnsTotalPages(1)
          setPendingTurnsError(err.message)
          return
        }

        setPendingTurns([])
        setPendingTurnsTotal(0)
        setPendingTurnsTotalPages(1)
        setPendingTurnsError(
          err instanceof Error ? err.message : 'Error al consultar los turnos pendientes.',
        )
      } finally {
        setIsPendingTurnsLoading(false)
      }
    },
    [accessToken, canSelectCashBranch, canSuperviseTurns, handleUnauthorized, selectedCashBranchId],
  )

  useEffect(() => {
    void loadPendingTurns(1)
  }, [loadPendingTurns])

  // Etapa 3C.7.3: turnos ACTIVOS sin finalizar (supervisión). Solo se consultan
  // con permiso de supervisión; el backend valida el alcance por sucursal.
  const loadActiveSupervisionTurns = useCallback(async (branchOverride?: string) => {
    if (!accessToken) return

    if (!canSuperviseTurns) {
      setActiveSupervisionTurns([])
      setActiveSupervisionError(null)
      return
    }

    setIsActiveSupervisionLoading(true)
    setActiveSupervisionError(null)
    try {
      const pageSize = 100
      const firstPage = await cashierService.getActiveTurnsForSupervision(accessToken, {
        page: 1,
        pageSize,
        sucursalId: canSelectCashBranch ? branchOverride ?? selectedCashBranchId : undefined,
      })
      const remainingPages = await Promise.all(
        Array.from({ length: firstPage.pagination.totalPages - 1 }, (_, index) =>
          cashierService.getActiveTurnsForSupervision(accessToken, {
            page: index + 2,
            pageSize,
            sucursalId: canSelectCashBranch ? branchOverride ?? selectedCashBranchId : undefined,
          }),
        ),
      )
      setActiveSupervisionTurns([
        ...firstPage.items,
        ...remainingPages.flatMap((response) => response.items),
      ])
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        await handleUnauthorized()
        return
      }

      setActiveSupervisionTurns([])
      setActiveSupervisionError(
        err instanceof Error ? err.message : 'Error al consultar los turnos activos.',
      )
    } finally {
      setIsActiveSupervisionLoading(false)
    }
  }, [accessToken, canSelectCashBranch, canSuperviseTurns, handleUnauthorized, selectedCashBranchId])

  useEffect(() => {
    void loadActiveSupervisionTurns()
  }, [loadActiveSupervisionTurns])

  // Caja física elegida para iniciar el turno: apertura ABIERTA y sin turno activo.
  const selectedTurnStartOption = useMemo(
    () =>
      turnStartOptions.find((option) => option.aperturaCajaId === selectedTurnStartOptionId) ??
      null,
    [selectedTurnStartOptionId, turnStartOptions],
  )

  // Etapa 3C.7.3: regla de inicio del turno entrante según el turno anterior de
  // esa misma caja física. Compara el efectivo declarado por el entrante con lo
  // declarado por el saliente (solo si el turno previo está pendiente de
  // validación) para saber si las observaciones son obligatorias. Esta
  // comparación no valida ni libera el turno anterior; la autoridad sigue siendo
  // el servidor.
  const startTurnIncomingRule = useMemo(() => {
    const raw = startTurnMontoRecibido.trim()
    const parsed = raw === '' ? null : Number(raw)
    return resolveIncomingTurnRuleClient({
      previousEstado: selectedTurnStartOption?.turnoAnterior?.estado ?? null,
      montoEntregado: selectedTurnStartOption?.turnoAnterior?.montoEntregado ?? null,
      montoRecibido: parsed != null && Number.isFinite(parsed) ? parsed : null,
    })
  }, [selectedTurnStartOption, startTurnMontoRecibido])

  // Handlers
  const handleOpenDrawer = async (values: OpenCashDrawerFormValues) => {
    if (!accessToken) return

    if (hasOwnActiveTurn) {
      toast.error('Finaliza tu turno actual para abrir otra caja.')
      return
    }

    // La caja física se elige explícitamente cuando hay varias disponibles. Con
    // una sola, el servidor la resuelve; no se envía ningún id.
    const cajaId =
      availableCashRegisters.length === 1 ? availableCashRegisters[0].id : selectedCashRegisterId
    if (requiresCashRegisterSelection && !cajaId) {
      toast.error('Selecciona la caja física que vas a abrir.')
      return
    }

    setIsSubmitting(true)
    try {
      const payload: OpenCashDrawerPayload = {
        cajaId: cajaId || undefined,
        openingAmount: values.openingAmount,
        observations: values.observations,
      }

      const { openingId } = await cashierService.openDrawer(accessToken, payload)
      toast.success('Caja abierta y turno iniciado.')
      setOpenDrawerDialogOpen(false)
      setSelectedCashRegisterId('')
      openDrawerForm.reset({
        openingAmount: 0,
        observations: '',
      })
      // La apertura inicia el turno del cajero en la misma operación. Se
      // selecciona EXPLÍCITAMENTE la apertura recién creada: no se reutiliza la
      // selección anterior ni se elige la primera de la lista. Se limpia el
      // detalle para que el resumen (fondo, ventas, movimientos) corresponda a
      // ESTA apertura y no a otra caja de la sucursal.
      setSelectedDrawerId(openingId)
      selectedDrawerIdRef.current = openingId
      setDetailTab('resumen')
      setReconciliationPreview(null)
      setReconciliationCounted({})
      setReconciliationObservations('')
      setReconciliationError(null)
      setCashCounts(null)
      setCashCountsError(null)
      // Se recargan el dashboard, el turno activo (ya del cajero que abrió) y
      // las cajas físicas disponibles.
      await Promise.all([loadDashboard(), loadActiveTurn(), loadTurnStartOptions()])

    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        await handleUnauthorized()
        return
      }

      toast.error(err instanceof Error ? err.message : 'Error al abrir la caja.')
    } finally {
      setIsSubmitting(false)
    }
  }

  // --- Gestión de la estructura de cajas físicas (solo ADMIN autorizado) ---

  const resetRegisterForm = () => {
    setEditingRegisterId(null)
    setRegisterFormCodigo('')
    setRegisterFormNombre('')
    setRegisterFormDescripcion('')
    setRegisterFormError(null)
  }

  const handleStartEditRegister = (register: CashRegisterRecord) => {
    setEditingRegisterId(register.id)
    setRegisterFormCodigo(register.codigo)
    setRegisterFormNombre(register.nombre)
    setRegisterFormDescripcion(register.descripcion ?? '')
    setRegisterFormError(null)
  }

  const handleSubmitRegister = async () => {
    if (!accessToken) return
    const nombre = registerFormNombre.trim()
    if (!nombre) {
      setRegisterFormError('El nombre es obligatorio.')
      return
    }

    setIsRegisterSubmitting(true)
    setRegisterFormError(null)
    try {
      const payload = {
        branchId: registerBranchId,
        nombre,
        descripcion: registerFormDescripcion.trim() || null,
      }
      if (editingRegisterId) {
        await cashierService.updateRegister(accessToken, editingRegisterId, payload)
        toast.success('Caja actualizada.')
      } else {
        const response = await cashierService.createRegister(accessToken, payload)
        toast.success(`Caja ${response.register.codigo} creada.`)
      }
      resetRegisterForm()
      await Promise.all([loadDashboard(), loadAdministrationRegisters()])
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        await handleUnauthorized()
        return
      }
      setRegisterFormError(err instanceof Error ? err.message : 'No se pudo guardar la caja.')
    } finally {
      setIsRegisterSubmitting(false)
    }
  }

  const handleToggleRegisterStatus = async (register: CashRegisterRecord) => {
    if (!accessToken) return
    const nextEstado = register.estado === 'ACTIVA' ? 'INACTIVA' : 'ACTIVA'

    setIsRegisterSubmitting(true)
    try {
      const response = await cashierService.setRegisterStatus(accessToken, register.id, {
        estado: nextEstado, branchId: registerBranchId,
      })
      if (response.changed) {
        toast.success(nextEstado === 'ACTIVA' ? 'Caja activada.' : 'Caja desactivada.')
      }
      await Promise.all([loadDashboard(), loadAdministrationRegisters()])
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        await handleUnauthorized()
        return
      }
      // El backend rechaza desactivar una caja con apertura activa (409).
      toast.error(
        err instanceof Error ? err.message : 'No se pudo cambiar el estado de la caja.',
      )
    } finally {
      setIsRegisterSubmitting(false)
    }
  }

  const handleCreateMovement = async (values: CreateCashMovementFormValues) => {
    if (!accessToken) return
    
    setIsSubmitting(true)
    try {
      await cashierService.createMovement(accessToken, values as CreateCashMovementPayload)
      toast.success('Movimiento creado exitosamente.')
      setCreateMovementDialogOpen(false)
      createMovementForm.reset({
        ...createMovementForm.getValues(),
        amount: 0,
        concept: '',
        reference: '',
      })
      await loadDashboard()
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        await handleUnauthorized()
        return
      }

      toast.error(err instanceof Error ? err.message : 'Error al crear el movimiento.')
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleCreateCashCount = async (values: CashCountFormValues) => {
    if (!accessToken) return

    setIsSubmitting(true)
    try {
      await cashierService.createCashCount(accessToken, {
        ...(values as CreateCashCountPayload),
        branchId: cashBranchId,
      })
      toast.success('Arqueo registrado correctamente.')
      setCashCountDialogOpen(false)
      cashCountForm.reset({
        openingId: values.openingId,
        countedCashAmount: 0,
        observations: '',
      })
      await Promise.all([loadDashboard(), loadCashCounts(values.openingId)])
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        await handleUnauthorized()
        return
      }

      toast.error(err instanceof Error ? err.message : 'Error al registrar el arqueo.')
    } finally {
      setIsSubmitting(false)
    }
  }

  const loadReconciliationPreview = useCallback(
    async (openingId: string) => {
      if (!accessToken) return

      setIsReconciliationLoading(true)
      setReconciliationError(null)
      try {
        const response = await cashierService.getReconciliationPreview(accessToken, openingId, cashBranchId)
        setReconciliationPreview(response)
        setReconciliationObservations(response.lastSaved?.observations ?? '')
        const counted = Object.fromEntries(
          response.rows.map((row) => [row.paymentMethodId, row.countedAmount]),
        )
        setReconciliationCounted(counted)
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          await handleUnauthorized()
          return
        }

        setReconciliationError(err instanceof Error ? err.message : 'Error al cargar conciliación.')
        setReconciliationPreview(null)
      } finally {
        setIsReconciliationLoading(false)
      }
    },
    [accessToken, cashBranchId, handleUnauthorized],
  )

  const loadCashCounts = useCallback(
    async (openingId: string) => {
      if (!accessToken) return

      setIsCashCountsLoading(true)
      setCashCountsError(null)
      try {
        const response = await cashierService.getCashCounts(accessToken, openingId, cashBranchId)
        setCashCounts(response)
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          await handleUnauthorized()
          return
        }

        setCashCounts(null)
        setCashCountsError(err instanceof Error ? err.message : 'Error al cargar arqueos.')
      } finally {
        setIsCashCountsLoading(false)
      }
    },
    [accessToken, cashBranchId, handleUnauthorized],
  )

  useEffect(() => {
    if (!selectedDrawerId) {
      return
    }

    if (reconciliationPreview?.opening.id === selectedDrawerId) {
      return
    }

    void loadReconciliationPreview(selectedDrawerId)
    void loadCashCounts(selectedDrawerId)
  }, [
    loadCashCounts,
    loadReconciliationPreview,
    reconciliationPreview?.opening.id,
    selectedDrawerId,
  ])

  const handleSelectDrawer = useCallback(
    async (openingId: string) => {
      setSelectedDrawerId(openingId)
      setDetailTab('resumen')
      setReconciliationPreview(null)
      setReconciliationCounted({})
      setReconciliationObservations('')
      setReconciliationError(null)
      setCashCounts(null)
      setCashCountsError(null)
      await Promise.all([loadReconciliationPreview(openingId), loadCashCounts(openingId)])
    },
    [loadCashCounts, loadReconciliationPreview],
  )

  const loadPagosOS = useCallback(async () => {
    if (!accessToken) return
    setPagosOSLoading(true)
    try {
      const response = await rtService.listOrdenes()
      const ordenes: OrdenServicio[] = response?.items ?? []
      const flat: PagoOSExtendido[] = []
      for (const orden of ordenes) {
        if (orden.pagos && orden.pagos.length > 0) {
          for (const pago of orden.pagos) {
            flat.push({
              ...pago,
              ordenNumero: orden.numeroOrden,
              clienteNombre: orden.cliente?.nombresRazonSocial ?? '—',
              ordenEstado: orden.estado,
            })
          }
        }
      }
      setPagosOS(flat)
    } catch (nextError) {
      if (nextError instanceof ApiError && nextError.status === 401) {
        await handleUnauthorized()
        return
      }
      setPagosOS([])
    } finally {
      setPagosOSLoading(false)
    }
  }, [accessToken, handleUnauthorized])

  useEffect(() => {
    if (detailTab === 'pagos-os') {
      void loadPagosOS()
    }
  }, [detailTab, loadPagosOS])

  const cashDrawers = (dashboard?.cashDrawers ?? []).filter((drawer) => drawer.status !== 'CERRADA')
  const cashMovements = dashboard?.cashMovements ?? []
  const movementPaymentMethods = dashboard?.options.paymentMethods ?? []
  // El resumen, los movimientos y el efectivo quedan acotados SIEMPRE a la
  // apertura seleccionada (`aperturaCajaId`). No se cae a la apertura "activa"
  // de la sucursal: si el cajero no tiene una apertura propia seleccionada, el
  // resumen queda vacío en lugar de mostrar fondo/ventas de otra caja.
  const selectedDrawer = selectedDrawerId
    ? cashDrawers.find((drawer) => drawer.id === selectedDrawerId) ?? null
    : null
  const selectedMovementsBase = filterMovementsByOpening(cashMovements, selectedDrawerId)
  const selectedMovements = selectedMovementsBase.filter((m) => {
    if (movementTypeFilter === 'TODOS') return true
    if (movementTypeFilter === 'SERVICIO_TECNICO') return String(m.type) === 'SERVICIO_TECNICO'
    return String(m.type) !== 'SERVICIO_TECNICO'
  })
  const canOperateSelected = selectedDrawer?.status === 'ABIERTA'
  // Registrar movimientos exige un turno ACTIVO del usuario en ESTA apertura.
  // El servidor lo valida igual; aquí solo se evita ofrecer una acción que será
  // rechazada. El estado debe ser ACTIVO: tras finalizar el turno (de forma
  // normal o excepcional) el turno queda en PENDIENTE_VALIDACION y el cajero ya
  // no puede operar, aunque la apertura física siga ABIERTA. No se amplía ningún
  // permiso: se restringe la misma acción.
  const hasActiveTurnOnSelected = Boolean(
    activeTurn &&
      activeTurn.estado === 'ACTIVO' &&
      selectedDrawer &&
      activeTurn.aperturaCajaId === selectedDrawer.id,
  )
  const summaryDrawer = selectedDrawer
  const summaryMovements = filterMovementsByOpening(cashMovements, summaryDrawer?.id ?? null)
  const cashSummaryMovements = summaryMovements.filter(
    (movement) =>
      (movement.paymentMethod === 'EFECTIVO' || movement.paymentMethod === 'INTERNO') &&
      movement.type !== 'CUADRE' &&
      movement.description !== 'Apertura de caja',
  )
  const summaryEntriesAmount = cashSummaryMovements.reduce(
    (sum, movement) => sum + (movement.amount > 0 ? movement.amount : 0),
    0,
  )
  const summaryExitsAmount = cashSummaryMovements.reduce(
    (sum, movement) => sum + (movement.amount < 0 ? Math.abs(movement.amount) : 0),
    0,
  )
  const summaryExpectedCashAmount = computeOpeningExpectedCash({
    openingAmount: summaryDrawer?.openingAmount ?? 0,
    movements: summaryMovements,
  })
  const cashCountsForSelectedDrawer =
    selectedDrawer && cashCounts?.openingId === selectedDrawer.id ? cashCounts : null
  const latestCashCount = cashCountsForSelectedDrawer?.rows?.[0] ?? null
  const hasCashCountForSelectedDrawer = Boolean(latestCashCount)
  const cashCountActionDisabled =
    !canCloseDrawer ||
    isCashCountsLoading ||
    Boolean(cashCountsError) ||
    hasCashCountForSelectedDrawer
  const expectedCashAmountForCount =
    reconciliationPreview?.rows.find((row) => row.code === 'EFECTIVO')?.expectedAmount ?? 0

  // Cajas físicas de la sucursal (activas e inactivas) para administrar la
  // estructura y elegir cuál se abre. Solo el administrador autorizado del
  // vertical puede crear/editar/activar/desactivar; el backend lo valida igual.
  const cashRegisters: CashRegisterRecord[] = dashboard?.options.cashRegisters ?? []
  const openDrawersByRegister = new Map(
    cashDrawers
      .filter((drawer) => drawer.status === 'ABIERTA')
      .map((drawer) => [drawer.cashRegisterId, drawer]),
  )
  // Disponibilidad POR CAJA FÍSICA: solo las activas y sin apertura abierta
  // pueden recibir una apertura nueva. Varias cajas de la misma sucursal pueden
  // operar en paralelo: una apertura abierta en una caja no bloquea abrir otra.
  const availableCashRegisters = cashRegisters.filter(
    (register) =>
      register.disponibleParaApertura ?? (register.estado === 'ACTIVA' && register.aperturasActivas === 0),
  )
  const registerAccess = cashRegisterAdministrationAccess(session?.user.roles ?? [], session?.user.companyTypeCode ?? null)
  const canManageCashRegisters = registerAccess.canManage && can('caja.manage')
  const canCreateCashRegisters = registerAccess.canCreate && can('caja.manage')
  useEffect(() => {
    if (section === 'administracion' && canCreateCashRegisters) void loadAdministrationRegisters()
    return invalidateAdministrationRequests
  }, [section, canCreateCashRegisters, loadAdministrationRegisters, invalidateAdministrationRequests])

  const selectedCashRegister = selectedCashRegisterId
    ? availableCashRegisters.find((register) => register.id === selectedCashRegisterId) ?? null
    : null
  // Con una sola caja disponible se usa esa; con ninguna o varias se exige una
  // decisión explícita (no se elige silenciosamente la primera).
  const requiresCashRegisterSelection = availableCashRegisters.length !== 1
  const hasOwnActiveTurn = activeTurn?.estado === 'ACTIVO'
  const canSubmitOpenDrawer =
    !hasOwnActiveTurn &&
    !isTurnLoading &&
    (availableCashRegisters.length === 1 || Boolean(selectedCashRegister))

  const reconciliationTotals = useMemo(() => {
    const rows = reconciliationPreview?.rows ?? []
    const expectedAmount = rows.reduce((sum, row) => sum + row.expectedAmount, 0)
    const countedAmount = rows.reduce(
      (sum, row) => sum + (reconciliationCounted[row.paymentMethodId] ?? row.countedAmount),
      0,
    )
    const differenceAmount = countedAmount - expectedAmount
    return {
      expectedAmount,
      countedAmount,
      differenceAmount,
    }
  }, [reconciliationCounted, reconciliationPreview?.rows])

  const digitalReconciliation = useMemo(() => {
    const rows = (reconciliationPreview?.rows ?? []).filter((row) => row.code !== 'EFECTIVO')
    const expectedAmount = rows.reduce((sum, row) => sum + row.expectedAmount, 0)
    const countedAmount = rows.reduce(
      (sum, row) => sum + (reconciliationCounted[row.paymentMethodId] ?? row.countedAmount),
      0,
    )
    const differenceAmount = countedAmount - expectedAmount

    return {
      rows,
      totals: {
        expectedAmount,
        countedAmount,
        differenceAmount,
      },
    }
  }, [reconciliationCounted, reconciliationPreview?.rows])

  const summaryBalancesByCategory = useMemo(() => {
    const balances = summaryDrawer?.balances ?? []
    return buildPaymentCategoryGroups(balances, (b) => classifyPaymentMethod(b.code as any))
  }, [summaryDrawer?.balances])

  const closeRowsByCategory = useMemo(() => {
    const rows = reconciliationPreview?.rows ?? []
    return buildPaymentCategoryGroups(rows, (r) => classifyPaymentMethod(r.code as any))
  }, [reconciliationPreview?.rows])

  const handleSaveReconciliation = useCallback(async () => {
    if (!accessToken || !selectedDrawerId) return
    if (reconciliationPreview?.lastSaved) {
      toast.message('La conciliación ya está guardada. Continúa con el cierre de caja.')
      return
    }

    if (digitalReconciliation.totals.differenceAmount !== 0 && reconciliationObservations.trim().length === 0) {
      toast.error('Debes registrar observaciones cuando exista diferencia.')
      return
    }

    setIsSubmitting(true)
    try {
      const payload: SaveCashReconciliationPayload = {
        openingId: selectedDrawerId,
        branchId: cashBranchId,
        counted: reconciliationCounted,
        observations: reconciliationObservations.trim() || undefined,
      }

      await cashierService.saveReconciliation(accessToken, payload)
      toast.success('Conciliación guardada correctamente.', { duration: 5000 })
      await loadReconciliationPreview(selectedDrawerId)
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        await handleUnauthorized()
        return
      }

      toast.error(err instanceof Error ? err.message : 'Error al guardar conciliación.')
    } finally {
      setIsSubmitting(false)
    }
  }, [
    accessToken,
    cashBranchId,
    digitalReconciliation.totals.differenceAmount,
    handleUnauthorized,
    loadReconciliationPreview,
    reconciliationPreview?.lastSaved,
    reconciliationCounted,
    reconciliationObservations,
    selectedDrawerId,
  ])

  // Abre el diálogo para elegir la caja física e iniciar el turno. Solo se
  // ofrecen cajas con apertura ABIERTA y sin turno activo; el contexto del turno
  // anterior es el mínimo y no valida ni libera el turno previo.
  const openStartTurnDialog = async () => {
    setStartTurnMontoRecibido('')
    setStartTurnObservaciones('')
    setSelectedTurnStartOptionId('')
    setStartTurnDialogOpen(true)
    await loadTurnStartOptions()
  }

  const handleStartTurn = async () => {
    if (!accessToken) return

    if (!selectedTurnStartOption) {
      toast.error('Selecciona la caja física en la que vas a iniciar el turno.')
      return
    }

    const montoRecibidoTexto = startTurnMontoRecibido.trim()
    if (montoRecibidoTexto === '') {
      toast.error(
        'Debes declarar obligatoriamente el efectivo que encuentras en la caja antes de iniciar el turno.',
      )
      return
    }
    const montoRecibido = Number(montoRecibidoTexto)
    if (Number.isNaN(montoRecibido) || montoRecibido < 0) {
      toast.error('El monto recibido debe ser un número mayor o igual a 0.')
      return
    }

    // Regla de inicio del entrante: si el turno anterior está pendiente de
    // validación y los montos difieren, las observaciones son obligatorias.
    const incomingRule = resolveIncomingTurnRuleClient({
      previousEstado: selectedTurnStartOption.turnoAnterior?.estado ?? null,
      montoEntregado: selectedTurnStartOption.turnoAnterior?.montoEntregado ?? null,
      montoRecibido,
    })

    if (incomingRule.requiereObservaciones && startTurnObservaciones.trim() === '') {
      toast.error(
        'El monto difiere de lo declarado por el turno anterior. Registra observaciones que expliquen la diferencia antes de iniciar el turno.',
      )
      return
    }

    setIsSubmitting(true)
    try {
      const payload: StartCashTurnPayload = {
        aperturaCajaId: selectedTurnStartOption.aperturaCajaId,
        montoRecibido,
        observaciones: startTurnObservaciones.trim() || null,
      }

      const turno = await cashierService.startTurn(accessToken, payload)
      toast.success('Turno iniciado correctamente.')
      setActiveTurn(turno)
      setTurnError(null)
      setStartTurnDialogOpen(false)
      setStartTurnMontoRecibido('')
      setStartTurnObservaciones('')
      // La apertura del turno recién iniciado debe quedar seleccionada de
      // inmediato usando el identificador devuelto por la operación. Se
      // sincronizan las referencias antes de refrescar para que el dashboard no
      // reutilice una selección obsoleta ni elija la apertura de otro cajero.
      setSelectedDrawerId(turno.aperturaCajaId)
      selectedDrawerIdRef.current = turno.aperturaCajaId
      activeTurnAperturaRef.current = turno.aperturaCajaId
      setDetailTab('resumen')
      setReconciliationPreview(null)
      setReconciliationCounted({})
      setReconciliationObservations('')
      setReconciliationError(null)
      setCashCounts(null)
      setCashCountsError(null)
      // Se actualizan en conjunto la caja física, la apertura seleccionada, su
      // resumen y las cajas elegibles (la usada deja de estarlo). El turno ya
      // quedó confirmado en el estado, así que un refresco fallido no lo pierde.
      const dashboardRefreshed = await loadDashboard()
      await loadTurnStartOptions()
      if (!dashboardRefreshed) {
        toast.error(
          'El turno se inició correctamente, pero no se pudo actualizar la pantalla. Actualiza los datos para ver la apertura del turno.',
        )
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        await handleUnauthorized()
        return
      }

      toast.error(err instanceof Error ? err.message : 'Error al iniciar el turno.')
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleFinalizeTurn = async () => {
    const target = finalizeTurnTarget ?? activeTurn
    if (!accessToken || !target) return

    const payload: FinalizeCashTurnPayload = {
      observaciones: finalizeTurnObservaciones.trim() || null,
    }

    if (finalizeTurnExcepcional) {
      // Finalización excepcional: el cajero no declaró nada. Se exige el motivo
      // y, opcionalmente, el conteo del responsable. `montoEntregado` se omite.
      const motivo = finalizeTurnMotivo.trim()
      if (!motivo) {
        toast.error('Debes registrar el motivo de la finalización excepcional.')
        return
      }
      payload.motivo = motivo
      payload.sucursalId = target.apertura?.caja.sucursalId

      const contadoTexto = finalizeTurnMontoContado.trim()
      if (contadoTexto !== '') {
        const contado = Number(contadoTexto)
        if (Number.isNaN(contado) || contado < 0) {
          toast.error('El efectivo contado por el responsable no puede ser negativo.')
          return
        }
        payload.montoContadoResponsable = contado
      }
    } else {
      const montoEntregadoTexto = finalizeTurnMontoEntregado.trim()
      const montoEntregado = Number(montoEntregadoTexto)
      if (montoEntregadoTexto === '' || Number.isNaN(montoEntregado) || montoEntregado < 0) {
        toast.error('Debes declarar el efectivo que dejas en la caja y no puede ser negativo.')
        return
      }
      payload.montoEntregado = montoEntregado
    }

    setIsSubmitting(true)
    try {
      const { turno, digitalSummary: resumen } = await cashierService.finalizeTurn(
        accessToken,
        target.id,
        payload,
      )
      toast.success('Turno finalizado. Queda pendiente de validación; la caja sigue abierta.')
      // Solo se refresca el turno activo cuando era el turno del propio cajero.
      if (!finalizeTurnExcepcional) {
        setActiveTurn(turno)
      }
      setTurnError(null)
      setFinalizeTurnDialogOpen(false)
      setFinalizeTurnMontoEntregado('')
      setFinalizeTurnObservaciones('')
      setFinalizeTurnMotivo('')
      setFinalizeTurnMontoContado('')
      setFinalizeTurnTarget(null)
      setFinalizeTurnExcepcional(false)
      // Resumen digital informativo del turno recién finalizado.
      setDigitalSummary(resumen)
      setDigitalSummaryDialogOpen(true)
      if (canSuperviseTurns) {
        await Promise.all([
          loadDashboard(),
          loadPendingTurns(pendingTurnsPage),
          loadActiveSupervisionTurns(),
        ])
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        await handleUnauthorized()
        return
      }

      toast.error(err instanceof Error ? err.message : 'Error al finalizar el turno.')
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleValidateTurn = async () => {
    const target = validateTurnTarget
    if (!accessToken || !target) return

    setIsSubmitting(true)
    try {
      const montoValidadoTexto = validateTurnMontoValidado.trim()
      // Regla 6: validar exige registrar el efectivo contado.
      if (montoValidadoTexto === '') {
        toast.error('Debes registrar el efectivo contado para validar el turno.')
        setIsSubmitting(false)
        return
      }
      const parsed = Number(montoValidadoTexto)
      if (Number.isNaN(parsed) || parsed < 0) {
        toast.error('El monto validado debe ser un número mayor o igual a 0.')
        setIsSubmitting(false)
        return
      }

      const payload: ValidateCashTurnPayload = {
        montoValidado: parsed,
        observaciones: validateTurnObservaciones.trim() || null,
      }

      await cashierService.validateTurn(accessToken, target.id, payload)
      toast.success('Turno validado correctamente.')
      setValidateTurnDialogOpen(false)
      setValidateTurnTarget(null)
      setValidateTurnObservaciones('')
      setValidateTurnMontoValidado('')
      // Refrescar con el resultado real del servidor. Si el turno validado era el
      // único de la página actual, se retrocede una página para no dejar la lista vacía.
      const nextPage = pendingTurns.length <= 1 && pendingTurnsPage > 1
        ? pendingTurnsPage - 1
        : pendingTurnsPage
      await Promise.all([loadActiveTurn(), loadPendingTurns(nextPage)])
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        await handleUnauthorized()
        return
      }

      // Cualquier error HTTP se muestra como error, nunca como éxito.
      toast.error(err instanceof Error ? err.message : 'Error al validar el turno.')
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleConfirmCloseDrawer = useCallback(async () => {
    if (!accessToken || !selectedDrawerId || !reconciliationPreview) return

    const efectivoRow = reconciliationPreview.rows.find((row) => row.code === 'EFECTIVO')
    const efectivoCounted =
      efectivoRow ? reconciliationCounted[efectivoRow.paymentMethodId] ?? efectivoRow.countedAmount : 0

    setIsSubmitting(true)
    try {
      await cashierService.closeDrawer(accessToken, {
        openingId: selectedDrawerId,
        branchId: cashBranchId,
        countedAmount: efectivoCounted,
      })
      toast.success('Caja cerrada definitivamente.')
      setCloseConfirmDialogOpen(false)
      await Promise.all([loadDashboard(), loadActiveTurn()])
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        await handleUnauthorized()
        return
      }

      toast.error(err instanceof Error ? err.message : 'Error al cerrar la caja.')
    } finally {
      setIsSubmitting(false)
    }
  }, [
    accessToken,
    cashBranchId,
    handleUnauthorized,
    loadActiveTurn,
    loadDashboard,
    reconciliationCounted,
    reconciliationPreview,
    selectedDrawerId,
  ])

  const watchedCountedCashAmount = cashCountForm.watch('countedCashAmount')
  const watchedCashCountObservations = cashCountForm.watch('observations')
  const cashCountDifferenceAmount = watchedCountedCashAmount - expectedCashAmountForCount
  const watchedMovementType = createMovementForm.watch('type')
  const watchedMovementPaymentMethodId = createMovementForm.watch('paymentMethodId')
  const isMovementIngreso = watchedMovementType === 'INGRESO'

  const movementSelectedPaymentMethod = useMemo(
    () => movementPaymentMethods.find((m) => m.id === watchedMovementPaymentMethodId) ?? null,
    [movementPaymentMethods, watchedMovementPaymentMethodId],
  )

  const movementMethodIsCash = !watchedMovementPaymentMethodId
    ? true
    : classifyPaymentMethod((movementSelectedPaymentMethod?.code ?? '') as any).category === 'CASH'

  const movementMethodMovements = summaryMovements.filter(
    (m) =>
      m.type !== 'CUADRE' &&
      m.description !== 'Apertura de caja' &&
      (movementMethodIsCash
        ? m.paymentMethod === 'EFECTIVO' || m.paymentMethod === 'INTERNO'
        : m.paymentMethod === movementSelectedPaymentMethod?.code),
  )
  const movementMethodEntries = movementMethodMovements.reduce(
    (sum, m) => sum + (m.amount > 0 ? m.amount : 0),
    0,
  )
  const movementMethodExits = movementMethodMovements.reduce(
    (sum, m) => sum + (m.amount < 0 ? Math.abs(m.amount) : 0),
    0,
  )
  const watchedMovementAmount = createMovementForm.watch('amount') || 0
  const availableBalanceForMovement =
    (movementMethodIsCash ? summaryDrawer?.openingAmount ?? 0 : 0) +
    movementMethodEntries -
    movementMethodExits
  const movementRequired =
    isMovementIngreso ? 0 : Math.max(0, Math.abs(watchedMovementAmount))
  const movementMissing = Math.max(0, movementRequired - availableBalanceForMovement)
  const cashDrawersTotalPages = Math.max(
    1,
    Math.ceil(cashDrawers.length / cashDrawersPageSize),
  )
  const safeCashDrawersPage = Math.min(cashDrawersPage, cashDrawersTotalPages)
  const cashDrawersPageStart = (safeCashDrawersPage - 1) * cashDrawersPageSize
  const visibleCashDrawers = cashDrawers.slice(
    cashDrawersPageStart,
    cashDrawersPageStart + cashDrawersPageSize,
  )

  const ownTurnCard = (
    <Card className="p-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Timer className="h-4 w-4 text-muted-foreground" />
            <p className="text-sm font-semibold text-foreground">
              {canSuperviseTurns ? 'Mi turno' : 'Turno de cajero'}
            </p>
            <Badge variant={activeTurn ? getTurnStatusVariant(activeTurn.estado) : 'outline'}>
              {activeTurn ? activeTurn.estado : 'SIN TURNO'}
            </Badge>
          </div>

          {isTurnLoading ? (
            <p className="text-xs text-muted-foreground">Consultando turno…</p>
          ) : turnError ? (
            <p className="text-xs text-destructive">{turnError}</p>
          ) : activeTurn ? (
            <div className="space-y-0.5 text-xs text-muted-foreground">
              <p>
                Inicio: {formatDateTimeDisplay(activeTurn.fechaInicio).date}{' '}
                {formatDateTimeDisplay(activeTurn.fechaInicio).time}
              </p>
              <p>Cajero: {getTurnUserName(activeTurn.usuario)}</p>
              {hasOwnActiveTurn ? (
                <p>Finaliza tu turno actual para abrir otra caja.</p>
              ) : null}
              {activeTurn.montoRecibido != null ? (
                <p>
                  {CASH_TURN_AMOUNT_LABELS.declaradoAlIniciar}:{' '}
                  {formatCurrency(activeTurn.montoRecibido)}
                </p>
              ) : null}
              {activeTurn.expectedCash != null ? (
                <p>Efectivo esperado del turno: {formatCurrency(activeTurn.expectedCash)}</p>
              ) : null}
              {activeTurn.turnoAnterior ? (
                <p>Turno anterior: {getTurnUserName(activeTurn.turnoAnterior.usuario)}</p>
              ) : null}
              {activeTurn.diferenciaRelevo != null ? (
                <p>
                  {CASH_TURN_AMOUNT_LABELS.diferenciaConTurnoAnterior}:{' '}
                  {formatCurrency(activeTurn.diferenciaRelevo)}
                </p>
              ) : null}
              {activeTurn.fechaFin ? (
                <p>
                  Fin: {formatDateTimeDisplay(activeTurn.fechaFin).date}{' '}
                  {formatDateTimeDisplay(activeTurn.fechaFin).time}
                </p>
              ) : null}
              {activeTurn.montoEntregado != null ? (
                <p>
                  {CASH_TURN_AMOUNT_LABELS.declaradoAlFinalizar}:{' '}
                  {formatCurrency(activeTurn.montoEntregado)}
                </p>
              ) : null}
              {activeTurn.finalizacionExcepcional ? (
                <p>
                  Finalizado excepcionalmente por{' '}
                  {getTurnUserName(activeTurn.finalizadoPor)}
                  {activeTurn.montoContadoFinalizacion != null
                    ? ` · conteo del responsable: ${formatCurrency(activeTurn.montoContadoFinalizacion)}`
                    : ''}
                  {activeTurn.motivoFinalizacionExcepcional
                    ? ` · motivo: ${activeTurn.motivoFinalizacionExcepcional}`
                    : ''}
                </p>
              ) : activeTurn.finalizadoPor ? (
                <p>Finalizado por {getTurnUserName(activeTurn.finalizadoPor)}</p>
              ) : null}
              {activeTurn.validadoPorId ? (
                <p>
                  Validado por {getTurnUserName(activeTurn.validadoPor)}
                  {activeTurn.fechaValidacion
                    ? ` · ${formatDateTimeDisplay(activeTurn.fechaValidacion).date} ${formatDateTimeDisplay(activeTurn.fechaValidacion).time}`
                    : ''}
                </p>
              ) : null}
              {activeTurn.estado === 'PENDIENTE_VALIDACION' ? (
                <p className="text-amber-600 dark:text-amber-400">
                  Pendiente de validación por un supervisor. La caja física permanece abierta.
                </p>
              ) : null}
            </div>
          ) : !canSuperviseTurns ? (
            <p className="text-xs text-muted-foreground">
              Inicia tu turno para comenzar a vender.
            </p>
          ) : null}
        </div>

        <div className="flex flex-wrap gap-2">
          {!activeTurn ? (
            <AuthorizationGate permission="caja.manage">
              <Button
                type="button"
                size="sm"
                variant="success"
                disabled={isSubmitting}
                onClick={() => {
                  void openStartTurnDialog()
                }}
              >
                <PlayCircle className="mr-1 h-4 w-4" />
                Iniciar turno
              </Button>
            </AuthorizationGate>
          ) : activeTurn.estado === 'ACTIVO' ? (
            <AuthorizationGate permission="caja.manage">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={isSubmitting}
                onClick={() => {
                  setFinalizeTurnTarget(activeTurn)
                  setFinalizeTurnExcepcional(false)
                  setFinalizeTurnMontoEntregado('')
                  setFinalizeTurnObservaciones('')
                  setFinalizeTurnMotivo('')
                  setFinalizeTurnMontoContado('')
                  setFinalizeTurnDialogOpen(true)
                }}
              >
                Finalizar turno
              </Button>
            </AuthorizationGate>
          ) : activeTurn.estado === 'PENDIENTE_VALIDACION' ? (
            <AuthorizationGate permission="caja.cierre.manage">
              <Button
                type="button"
                size="sm"
                disabled={isSubmitting}
                onClick={() => {
                  setValidateTurnObservaciones('')
                  setValidateTurnMontoValidado('')
                  setValidateTurnTarget(activeTurn)
                  setValidateTurnDialogOpen(true)
                }}
              >
                <ShieldCheck className="mr-1 h-4 w-4" />
                Validar turno
              </Button>
            </AuthorizationGate>
          ) : null}

          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={isTurnLoading}
            onClick={() => void loadActiveTurn()}
          >
            <RefreshCw className="mr-1 h-4 w-4" />
            Actualizar turno
          </Button>
        </div>
      </div>
    </Card>
  )

  // El cargador de página completa se muestra únicamente en la carga inicial.
  // En los refrescos (registrar arqueo, movimiento, conciliación, cierre, etc.)
  // se conserva el contenido montado para no perder la posición de scroll ni
  // descolocar al usuario. La actualización de datos sigue ocurriendo igual.
  if (isLoading && !dashboard) {
    return (
      <div className="flex min-h-[400px] items-center justify-center">
        <Loader className="h-10 w-10" />
      </div>
    )
  }

  if (error) {
    return (
      <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-4">
        <p className="font-medium text-destructive">{error}</p>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <h1 className="text-xl font-bold text-foreground">Caja</h1>
        <CashOpeningNotifications drawers={cashDrawers} />
      </div>


      <Tabs
        value={section}
        onValueChange={(value) => {
          if (fundsBusy || isRegisterSubmitting) return
          setSection(value as typeof section)
          if (value === 'administracion' || value === 'caja' || value === 'fondos') void loadDashboard()
          if (section === 'administracion') resetRegisterForm()
        }}
        className="w-full"
      >
        {canSuperviseTurns || canConsultFunds || canCreateCashRegisters ? (
        <TabsList className="h-auto flex-nowrap justify-start gap-1 overflow-x-auto">
          <TabsTrigger value="caja" disabled={fundsBusy || isRegisterSubmitting}>Caja</TabsTrigger>
          {canConsultFunds ? <TabsTrigger value="fondos" disabled={fundsBusy || isRegisterSubmitting}>Fondos</TabsTrigger> : null}
          {canCreateCashRegisters ? <TabsTrigger value="administracion" disabled={fundsBusy || isRegisterSubmitting}>Administración</TabsTrigger> : null}
        </TabsList>
        ) : null}

        <TabsContent value="caja" className="space-y-4 pt-4">
      {canSelectCashBranch ? (
        <Card className="flex flex-wrap items-end justify-between gap-3 p-4">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold">Sucursal que estás administrando</h2>
            <p className="text-xs text-muted-foreground">
              El administrador puede elegir cualquier sucursal de la empresa; el supervisor solo las asignadas.
            </p>
          </div>
          <div className="w-full space-y-1 sm:w-72">
            <label htmlFor="cash-branch-select" className="text-xs font-medium text-muted-foreground">Sucursal</label>
            <Select
              value={selectedCashBranchId || session?.user.branchId || ''}
              onValueChange={(value) => {
                setSelectedCashBranchId(value)
                setSelectedDrawerId(null)
                selectedDrawerIdRef.current = null
                setCashCounts(null)
                setReconciliationPreview(null)
                void loadDashboard(value)
                void loadPendingTurns(1, value)
                void loadActiveSupervisionTurns(value)
              }}
              disabled={isLoading}
            >
              <SelectTrigger id="cash-branch-select"><SelectValue placeholder="Seleccionar sucursal" /></SelectTrigger>
              <SelectContent>
                {(dashboard?.options.branches ?? []).map((branch) => (
                  <SelectItem key={branch.id} value={branch.id}>{branch.nombre}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </Card>
      ) : null}
          <Tabs
            value={cashSubsection}
            onValueChange={(value) => {
              setCashSubsection(value as typeof cashSubsection)
              if (value === 'turnos') {
                void loadActiveTurn()
                void loadPendingTurns(1)
                void loadActiveSupervisionTurns()
              }
            }}
            className="w-full"
          >
            <TabsList className="h-auto flex-nowrap justify-start gap-1 overflow-x-auto">
              <TabsTrigger value="operacion">Operación</TabsTrigger>
              {canSuperviseTurns ? <TabsTrigger value="turnos">Turnos</TabsTrigger> : null}
              {canSuperviseTurns ? <TabsTrigger value="historial">Historial</TabsTrigger> : null}
            </TabsList>
            <TabsContent value="operacion" className="space-y-4 pt-4">

          {isSessionBranchSelected ? ownTurnCard : (
            <Card className="p-4 text-sm text-muted-foreground">
              El turno propio se muestra en la sucursal activa de tu sesión. En esta sucursal puedes revisar las aperturas y realizar las acciones de supervisión autorizadas.
            </Card>
          )}

      <div className="space-y-4">
        <Card className="p-4">
          {canSelectCashBranch ? (
            <div className="mb-4 space-y-2">
              <div>
                <p className="text-sm font-semibold text-foreground">Cajas de la sucursal</p>
                <p className="text-xs text-muted-foreground">Estado de cada caja y del turno actual.</p>
              </div>
              {cashRegisters.length ? (
                <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                  {cashRegisters.map((register) => {
                    const drawer = openDrawersByRegister.get(register.id)
                    return (
                      <button
                        key={register.id}
                        type="button"
                        className="rounded-xl border border-border bg-card p-3 text-left transition-colors hover:bg-muted/50 disabled:cursor-default disabled:hover:bg-card"
                        disabled={!drawer}
                        onClick={() => drawer && void handleSelectDrawer(drawer.id)}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-medium text-foreground">{register.nombre}</span>
                            <span className="text-xs text-muted-foreground">{register.codigo}</span>
                          </span>
                          <Badge variant={register.estado === 'ACTIVA' ? 'success' : 'outline'}>
                            {register.estado === 'ACTIVA' ? 'Activa' : 'Inactiva'}
                          </Badge>
                        </div>
                        <p className="mt-2 text-xs text-muted-foreground">
                          {drawer
                            ? drawer.activeCashierName
                              ? `Turno activo: ${drawer.activeCashierName}`
                              : `Abierta sin turno · ${drawer.cashierName}`
                            : register.estado === 'ACTIVA'
                              ? 'Sin apertura activa'
                              : 'Inactiva · sin apertura activa'}
                        </p>
                      </button>
                    )
                  })}
                </div>
              ) : <p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">Esta sucursal aún no tiene cajas físicas.</p>}
            </div>
          ) : null}
          {canSelectCashBranch && !isSessionBranchSelected ? (
            <p className="rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-xs text-muted-foreground">
              Estás consultando otra sucursal. Para abrir cajas o registrar movimientos, vuelve a la sucursal activa de tu sesión.
            </p>
          ) : null}
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="min-w-0 flex-1 space-y-1">
              <p className="text-sm font-semibold text-foreground">Caja / apertura</p>
              {summaryDrawer ? (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <Badge variant={getDrawerStatusVariant(summaryDrawer.status)}>
                      {summaryDrawer.status}
                    </Badge>
                    <span className="truncate">
                      {summaryDrawer.name} · {summaryDrawer.code}
                    </span>
                    <span>Esperado {formatCurrency(summaryDrawer.expectedAmount)}</span>
                  </div>
                  {canSuperviseTurns ? <CashDrawerStaff drawer={summaryDrawer} /> : null}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">
                  {canSuperviseTurns
                    ? cashDrawers.length === 0
                      ? 'No hay cajas abiertas.'
                      : 'Selecciona una apertura para ver su resumen.'
                    : 'Sin apertura activa a tu cargo.'}
                </p>
              )}
            </div>

            {/* El selector de consulta y el listado histórico son de supervisión:
                un CAJERO no consulta aperturas de otros turnos. La elección
                operativa de caja física (abrir / iniciar turno) se hace en sus
                propios diálogos y no depende de este selector. */}
            <div className="flex flex-wrap items-end gap-2">
              {canSuperviseTurns ? (
              <div className="space-y-1">
                <label
                  htmlFor="cash-drawer-select"
                  className="text-xs font-medium text-muted-foreground"
                >
                  Caja en operación
                </label>
                <Select
                  value={selectedDrawerId ?? ''}
                  onValueChange={(value) => void handleSelectDrawer(value)}
                  disabled={cashDrawers.length === 0}
                >
                  <SelectTrigger id="cash-drawer-select" className="h-9 w-[16rem]">
                    <SelectValue placeholder={cashDrawers.length ? 'Selecciona una caja' : 'No hay cajas abiertas'} />
                  </SelectTrigger>
                  <SelectContent>
                    {cashDrawers.map((drawer) => (
                      <SelectItem key={drawer.id} value={drawer.id}>
                        {drawer.name} · {drawer.code}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>


              ) : null}
          <Button
            type="button"
            variant="primary"
            size="sm"
            disabled={
              !isSessionBranchSelected || hasOwnActiveTurn || isTurnLoading || isSubmitting || availableCashRegisters.length === 0
            }
            title={
              !isSessionBranchSelected
                ? 'Cambiar la sucursal activa de la sesión para abrir una caja allí.'
                : hasOwnActiveTurn
                ? 'Finaliza tu turno actual para abrir otra caja.'
                : availableCashRegisters.length === 0
                  ? 'No hay cajas físicas activas libres en esta sucursal.'
                  : undefined
            }
            onClick={() => setOpenDrawerDialogOpen(true)}
          >
            <HandCoins className="mr-1 h-4 w-4" />
            Abrir caja
          </Button>
            </div>
          </div>
        </Card>

        {canSuperviseTurns ? (
          <div id="cash-drawer-history" className="space-y-4">
            {cashDrawers.length === 0 ? <p className="rounded-xl border p-4 text-sm text-muted-foreground">No hay cajas abiertas.</p> : null}
        <div className="flex justify-end">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={isLoading}
            onClick={() => void loadDashboard()}
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Actualizar cajas
          </Button>
        </div>
        <div className="md:hidden space-y-3">
          {visibleCashDrawers.map((drawer) => (
            <button
              key={drawer.id}
              type="button"
              className="w-full text-left"
              onClick={() => void handleSelectDrawer(drawer.id)}
            >
              <Card className="p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-foreground">{drawer.name}</p>
                    {registerAccess.canManage ? <BranchBadge branchId={drawer.branchId ?? drawer.branchName} name={drawer.branchName} /> : null}
                    <p className="mt-1 text-xs text-muted-foreground">{drawer.code}</p>
                    <p className="mt-2 text-xs text-muted-foreground">
                      fondo {formatCurrency(drawer.openingAmount)}
                    </p>
                    <div className="mt-2"><CashDrawerStaff drawer={drawer} /></div>
                  </div>
                  <div className="flex flex-col items-end gap-2">
                    <Badge variant={getDrawerStatusVariant(drawer.status)}>{drawer.status}</Badge>
                    <p className="text-sm font-medium text-foreground">
                      {formatCurrency(drawer.expectedAmount)}
                    </p>
                  </div>
                </div>
              </Card>
            </button>
          ))}
        </div>

        <div className="hidden md:block">
          <Card>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Caja</TableHead>
                    <TableHead>Apertura y turno</TableHead>
                    <TableHead className="hidden md:table-cell">Apertura</TableHead>
                    <TableHead>Esperado</TableHead>
                    <TableHead className="hidden md:table-cell">Contado</TableHead>
                    <TableHead>Estado</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visibleCashDrawers.map((drawer) => (
                    <TableRow
                      key={drawer.id}
                      className="cursor-pointer"
                      onClick={() => void handleSelectDrawer(drawer.id)}
                    >
                      <TableCell>
                        <div className="space-y-1">
                          <p className="font-medium text-foreground">{drawer.name}</p>
                          {registerAccess.canManage ? <BranchBadge branchId={drawer.branchId ?? drawer.branchName} name={drawer.branchName} /> : null}
                          <p className="text-xs text-muted-foreground">{drawer.code}</p>
                          <p className="text-xs text-muted-foreground">
                            fondo {formatCurrency(drawer.openingAmount)}
                          </p>
                        </div>
                      </TableCell>
                      <TableCell>
                        <CashDrawerStaff drawer={drawer} />
                      </TableCell>
                      <TableCell className="hidden md:table-cell text-muted-foreground">
                        <div className="space-y-1">
                          <p className="text-sm font-medium text-foreground">
                            {formatDateTimeDisplay(drawer.openedAt).date}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {formatDateTimeDisplay(drawer.openedAt).time}
                          </p>
                        </div>
                      </TableCell>
                      <TableCell className="font-medium text-foreground">
                        {formatCurrency(drawer.expectedAmount)}
                      </TableCell>
                      <TableCell className="hidden md:table-cell">
                        <div className="space-y-1">
                          <p className="font-medium text-foreground">
                            {formatCurrency(drawer.countedAmount)}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            dif. {formatCurrency(drawer.differenceAmount)}
                          </p>
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge variant={getDrawerStatusVariant(drawer.status)}>{drawer.status}</Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>

        {cashDrawers.length > cashDrawersPageSize ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-muted/20 px-3 py-2">
            <p className="text-xs text-muted-foreground">
              Mostrando {cashDrawersPageStart + 1}-
              {Math.min(cashDrawersPageStart + cashDrawersPageSize, cashDrawers.length)} de{' '}
              {cashDrawers.length}
            </p>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={safeCashDrawersPage <= 1}
                onClick={() => setCashDrawersPage((current) => Math.max(1, current - 1))}
              >
                Anterior
              </Button>
              <p className="text-xs text-muted-foreground">
                Página {safeCashDrawersPage} de {cashDrawersTotalPages}
              </p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={safeCashDrawersPage >= cashDrawersTotalPages}
                onClick={() =>
                  setCashDrawersPage((current) =>
                    Math.min(cashDrawersTotalPages, current + 1),
                  )
                }
              >
                Siguiente
              </Button>
            </div>
          </div>
        ) : null}
          </div>
        ) : null}
      </div>

      {selectedDrawer ? (
        <Card className="p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-8 w-8 p-0"
                onClick={() => {
                  setSelectedDrawerId(null)
                  setReconciliationPreview(null)
                  setReconciliationCounted({})
                  setReconciliationObservations('')
                  setReconciliationError(null)
                }}
              >
                <ArrowLeft className="h-4 w-4" />
              </Button>
              <div className="min-w-0">
                <p className="truncate text-lg font-bold text-foreground">{selectedDrawer.name}</p>
                <p className="mt-1 text-xs text-muted-foreground">{selectedDrawer.code}</p>
                <div className="mt-1">
                  {canSuperviseTurns ? (
                    <CashDrawerStaff drawer={selectedDrawer} />
                  ) : (
                    <p className="text-xs text-muted-foreground">Abierta por {selectedDrawer.cashierName}</p>
                  )}
                </div>
              </div>
            </div>
            <Badge variant={getDrawerStatusVariant(selectedDrawer.status)}>{selectedDrawer.status}</Badge>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2 rounded-xl bg-muted/20 p-2">
            {canOperateSelected ? (
              <>
                <Button
                  type="button"
                  size="sm"
                  disabled={!hasActiveTurnOnSelected}
                  title={
                    hasActiveTurnOnSelected
                      ? undefined
                      : 'Necesitas un turno de caja activo en esta apertura para registrar movimientos.'
                  }
                  onClick={() => {
                    createMovementForm.setValue('openingId', selectedDrawer.id)
                    createMovementForm.setValue('type', 'INGRESO')
                    setCreateMovementDialogOpen(true)
                  }}
                >
                  Registrar movimiento
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  // Regla 2 y 3: el arqueo es de supervisión (administrador o
                  // supervisor autorizado). El servidor también lo exige.
                  disabled={cashCountActionDisabled}
                  title={
                    hasCashCountForSelectedDrawer
                      ? 'Esta apertura ya tiene un arqueo registrado. Revisa la pestaña Arqueos y continúa con el cierre.'
                      : isCashCountsLoading
                        ? 'Consultando el estado del arqueo.'
                        : cashCountsError
                          ? 'No se pudo comprobar si ya existe un arqueo. Actualiza la información antes de continuar.'
                          : closeDrawerDisabledReason ?? undefined
                  }
                  onClick={() => {
                    if (cashCountActionDisabled) return
                    const expectedCashAmount =
                      reconciliationPreview?.rows.find((row) => row.code === 'EFECTIVO')?.expectedAmount ?? 0
                    cashCountForm.reset({
                      openingId: selectedDrawer.id,
                      countedCashAmount: expectedCashAmount,
                      observations: '',
                    })
                    setCashCountDialogOpen(true)
                  }}
                >
                  <ClipboardCheck className="mr-1 h-4 w-4" />
                  {hasCashCountForSelectedDrawer ? 'Arqueo registrado' : 'Realizar arqueo'}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  // Regla: la conciliación es una acción de supervisión
                  // (administrador o supervisor autorizado). El servidor también
                  // lo exige; aquí solo se evita ofrecer una acción que será
                  // rechazada. La pestaña de solo lectura permanece disponible.
                  disabled={!canCloseDrawer}
                  title={closeDrawerDisabledReason ?? undefined}
                  onClick={() => setDetailTab('conciliacion')}
                >
                  Conciliación
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setDetailTab('movimientos')}
                >
                  Movimientos
                </Button>
                <Button
                  type="button"
                  size="sm"
                  className="ml-auto"
                  disabled={
                    !canCloseDrawer ||
                    !reconciliationPreview?.lastSaved ||
                    (digitalReconciliation.totals.differenceAmount !== 0 &&
                      reconciliationObservations.trim().length === 0)
                  }
                  title={closeDrawerDisabledReason ?? undefined}
                  onClick={() => setCloseConfirmDialogOpen(true)}
                >
                  Cerrar caja (definitivo)
                </Button>
              </>
            ) : (
              <>
                <Button type="button" size="sm" variant="outline" onClick={() => toast.message('Impresión en desarrollo.')}>
                  <Printer className="mr-1 h-4 w-4" />
                  Imprimir reporte
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={() => toast.message('Exportación en desarrollo.')}>
                  <FileDown className="mr-1 h-4 w-4" />
                  Exportar PDF
                </Button>
              </>
            )}
          </div>

          <Tabs value={detailTab} onValueChange={(value) => setDetailTab(value as any)} className="mt-6">
            <TabsList className={`sticky top-0 z-20 grid h-auto w-full gap-1 sm:h-11 sm:w-fit ${hasOSTab ? 'grid-cols-3 sm:grid-cols-5' : 'grid-cols-2 sm:grid-cols-4'}`}>
              <TabsTrigger value="resumen">Resumen</TabsTrigger>
              <TabsTrigger value="movimientos">Movimientos</TabsTrigger>
              <TabsTrigger value="conciliacion">Conciliación</TabsTrigger>
              <TabsTrigger value="historial">Arqueos</TabsTrigger>
              {hasOSTab ? (
                <TabsTrigger value="pagos-os" className="gap-2">
                  <Wrench className="h-4 w-4" />
                  Pagos OS
                </TabsTrigger>
              ) : null}
            </TabsList>

            <TabsContent value="resumen" className="space-y-4 pt-4">
              {summaryDrawer?.balances?.length ? (
                <div className="space-y-4">
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {(['CASH', 'DIGITAL', 'CARD'] as PaymentCategory[]).map((category) => {
                      const items = summaryBalancesByCategory.groups[category] ?? []
                      const categoryTotal = items.reduce((s, b) => s + b.expectedAmount, 0)
                      const categoryIncome = items.reduce((s, b) => s + b.income, 0)
                      const categoryExpense = items.reduce((s, b) => s + b.expense, 0)
                      const categoryLabel = labelForCategory(category)
                      const isDigital = category === 'DIGITAL'
                      const isCash = category === 'CASH'

                      if (items.length === 0) {
                        return null
                      }

                      const single = items.length === 1 ? items[0] : null

                      return (
                        <Card
                          key={category}
                          className={`p-4 ${isDigital ? 'ring-1 ring-indigo-200 dark:ring-indigo-900' : ''}`}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <Badge
                                  variant={
                                    isCash ? 'default' : isDigital ? 'outline' : 'outline'
                                  }
                                >
                                  {categoryLabel}
                                </Badge>
                                {isDigital ? (
                                  <Badge variant="outline" className="text-[10px]">
                                    Resumen
                                  </Badge>
                                ) : null}
                                {categoryTotal < 0 ? (
                                  <Badge variant="destructive">Negativo</Badge>
                                ) : null}
                              </div>
                              <p className="mt-1 text-xs text-muted-foreground">
                                {isDigital
                                  ? `${items.length} submedio(s) · No operativo`
                                  : single
                                    ? single.name
                                    : `${items.length} medios`}
                              </p>
                              <p className="mt-3 truncate text-2xl font-semibold text-foreground">
                                {formatCurrency(categoryTotal)}
                              </p>
                              <p className="mt-1 text-xs text-muted-foreground">
                                Saldo {isDigital ? 'informativo' : 'sistema'}
                              </p>

                              <div className="mt-4 space-y-2 border-t pt-3">
                                {isCash && single ? (
                                  <div className="flex items-center justify-between gap-3">
                                    <p className="text-sm text-muted-foreground">Fondo apertura</p>
                                    <p className="text-sm font-medium text-foreground">
                                      {formatCurrency(single.openingBase)}
                                    </p>
                                  </div>
                                ) : null}
                                <div className="flex items-center justify-between gap-3">
                                  <p className="text-sm text-muted-foreground">Entradas</p>
                                  <p className="text-sm font-semibold text-emerald-600">
                                    + {formatCurrency(categoryIncome)}
                                  </p>
                                </div>
                                <div className="flex items-center justify-between gap-3">
                                  <p className="text-sm text-muted-foreground">Salidas</p>
                                  <p className="text-sm font-semibold text-rose-600">
                                    - {formatCurrency(categoryExpense)}
                                  </p>
                                </div>
                              </div>

                              {isCash && single ? (
                                <div className="mt-4 space-y-2 border-t pt-3">
                                  <p className="text-sm font-medium text-foreground">Arqueo</p>
                                  <div className="flex items-center justify-between gap-3">
                                    <p className="text-sm text-muted-foreground">Contado</p>
                                    <p className="text-sm font-semibold text-foreground">
                                      {latestCashCount
                                        ? formatCurrency(latestCashCount.countedCashAmount)
                                        : 'Pendiente'}
                                    </p>
                                  </div>
                                  <div className="flex items-center justify-between gap-3">
                                    <p className="text-sm text-muted-foreground">Diferencia</p>
                                    <p
                                      className={`text-sm font-semibold ${
                                        !latestCashCount
                                          ? 'text-muted-foreground'
                                          : latestCashCount.differenceCashAmount === 0
                                          ? 'text-emerald-600'
                                          : latestCashCount.differenceCashAmount < 0
                                          ? 'text-rose-600'
                                          : 'text-amber-600'
                                      }`}
                                    >
                                      {latestCashCount
                                        ? formatCurrency(latestCashCount.differenceCashAmount)
                                        : '--'}
                                    </p>
                                  </div>
                                  <p className="mt-1 text-xs text-muted-foreground">
                                    {latestCashCount
                                      ? 'Arqueo registrado.'
                                      : 'Aún no se realizó arqueo.'}
                                  </p>
                                </div>
                              ) : null}
                            </div>
                            <div className="flex flex-col items-end gap-2">
                              <div
                                className={`rounded-lg border bg-muted/30 p-2 shrink-0 ${
                                  isDigital ? 'bg-indigo-50 dark:bg-indigo-950/40' : ''
                                }`}
                              >
                                {isCash ? (
                                  <HandCoins className="h-4 w-4 text-primary" />
                                ) : isDigital ? (
                                  <Wallet className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                                ) : (
                                  <CreditCard className="h-4 w-4 text-primary" />
                                )}
                              </div>
                              {isDigital ? (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7"
                                  onClick={() =>
                                    setDigitalCategoryExpanded((prev) => !prev)
                                  }
                                  title={
                                    digitalCategoryExpanded
                                      ? 'Contraer submedios'
                                      : 'Expandir submedios'
                                  }
                                >
                                  {digitalCategoryExpanded ? (
                                    <ChevronDown className="h-4 w-4" />
                                  ) : (
                                    <ChevronRight className="h-4 w-4" />
                                  )}
                                </Button>
                              ) : null}
                            </div>
                          </div>
                        </Card>
                      )
                    })}
                  </div>

                  {digitalCategoryExpanded &&
                  (summaryBalancesByCategory.groups.DIGITAL?.length ?? 0) > 0 ? (
                    <div className="space-y-2 rounded-2xl border border-indigo-200/60 dark:border-indigo-900/50 bg-indigo-50/30 dark:bg-indigo-950/10 p-4">
                      <div className="flex items-center gap-2">
                        <Badge variant="outline" className="text-xs">
                          Submedios digitales
                        </Badge>
                        <p className="text-xs text-muted-foreground">
                          Cada submedio mantiene su propio saldo operativo.
                        </p>
                      </div>
                      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                        {(summaryBalancesByCategory.groups.DIGITAL ?? []).map((balance) => {
                          const cls = classifyPaymentMethod(balance.code as any)
                          const methodLabel = labelForMethodCode(balance.code as any)
                          return (
                            <Card
                              key={balance.paymentMethodId}
                              className="p-3 bg-white/70 dark:bg-background/60"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-2">
                                    <Badge variant="outline">{methodLabel}</Badge>
                                    {balance.expectedAmount < 0 ? (
                                      <Badge variant="destructive" className="text-[10px]">
                                        -
                                      </Badge>
                                    ) : null}
                                  </div>
                                  <p className="mt-1 text-xs text-muted-foreground truncate">
                                    {balance.name}
                                  </p>
                                  <p className="mt-2 truncate text-xl font-semibold text-foreground">
                                    {formatCurrency(balance.expectedAmount)}
                                  </p>
                                  <div className="mt-3 space-y-1.5 border-t pt-2 text-xs">
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="text-muted-foreground">Entradas</span>
                                      <span className="font-semibold text-emerald-600">
                                        + {formatCurrency(balance.income)}
                                      </span>
                                    </div>
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="text-muted-foreground">Salidas</span>
                                      <span className="font-semibold text-rose-600">
                                        - {formatCurrency(balance.expense)}
                                      </span>
                                    </div>
                                  </div>
                                </div>
                                <div className="rounded-md border bg-muted/30 p-1.5 shrink-0">
                                  {cls.digitalSubmethod === 'YAPE' ||
                                  cls.digitalSubmethod === 'PLIN' ? (
                                    <BadgeDollarSign className="h-3.5 w-3.5 text-primary" />
                                  ) : (
                                    <CreditCard className="h-3.5 w-3.5 text-primary" />
                                  )}
                                </div>
                              </div>
                            </Card>
                          )
                        })}
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <Card className="p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-foreground">Apertura</p>
                        <p className="mt-2 truncate text-2xl font-semibold text-foreground">
                          {formatCurrency(summaryDrawer?.openingAmount ?? 0)}
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {summaryDrawer?.code ?? '—'}
                        </p>
                      </div>
                      <div className="rounded-lg border bg-muted/30 p-2">
                        <HandCoins className="h-4 w-4 text-primary" />
                      </div>
                    </div>
                  </Card>

                  <Card className="p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-foreground">Movimientos</p>
                        <div className="mt-2 space-y-2">
                          <div className="flex items-center justify-between gap-3">
                            <p className="text-sm text-muted-foreground">Entradas</p>
                            <p className="text-sm font-semibold text-emerald-600">
                              + {formatCurrency(summaryEntriesAmount)}
                            </p>
                          </div>
                          <div className="flex items-center justify-between gap-3">
                            <p className="text-sm text-muted-foreground">Salidas</p>
                            <p className="text-sm font-semibold text-rose-600">
                              - {formatCurrency(summaryExitsAmount)}
                            </p>
                          </div>
                        </div>
                        <p className="mt-2 text-xs text-muted-foreground">
                          Incluye efectivo: ventas, ingresos manuales, egresos, retiros y
                          devoluciones.
                        </p>
                      </div>
                      <div className="rounded-lg border bg-muted/30 p-2">
                        <BadgeDollarSign className="h-4 w-4 text-primary" />
                      </div>
                    </div>
                  </Card>

                  <Card className="p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-foreground">Caja esperada</p>
                        <p className="mt-2 truncate text-2xl font-semibold text-foreground">
                          {formatCurrency(summaryExpectedCashAmount)}
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          Apertura + Entradas - Salidas
                        </p>
                      </div>
                      <div className="rounded-lg border bg-muted/30 p-2">
                        <CircleDollarSign className="h-4 w-4 text-primary" />
                      </div>
                    </div>
                  </Card>

                  <Card className="p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-foreground">Arqueo</p>
                        <div className="mt-2 space-y-2">
                          <div className="flex items-center justify-between gap-3">
                            <p className="text-sm text-muted-foreground">Contado</p>
                            <p className="text-sm font-semibold text-foreground">
                              {latestCashCount
                                ? formatCurrency(latestCashCount.countedCashAmount)
                                : 'Pendiente'}
                            </p>
                          </div>
                          <div className="flex items-center justify-between gap-3">
                            <p className="text-sm text-muted-foreground">Diferencia</p>
                            <p className="text-sm font-semibold text-foreground">
                              {latestCashCount
                                ? formatCurrency(latestCashCount.differenceCashAmount)
                                : '--'}
                            </p>
                          </div>
                        </div>
                        <p className="mt-2 text-xs text-muted-foreground">
                          {latestCashCount
                            ? 'Arqueo registrado.'
                            : 'Aún no se realizó arqueo.'}
                        </p>
                      </div>
                      <div className="rounded-lg border bg-muted/30 p-2">
                        <ClipboardCheck className="h-4 w-4 text-primary" />
                      </div>
                    </div>
                  </Card>
                </div>
              )}
            </TabsContent>

            <TabsContent value="movimientos" className="space-y-4 pt-4">
              <div className="grid gap-3 md:grid-cols-3">
                <div className="space-y-1 md:col-span-1">
                  <p className="text-xs font-medium text-muted-foreground">Tipo de movimiento</p>
                  <Select value={movementTypeFilter} onValueChange={(v) => setMovementTypeFilter(v as any)}>
                    <SelectTrigger className="h-12">
                      <SelectValue placeholder="Todos" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="TODOS">Todos</SelectItem>
                      <SelectItem value="SERVICIO_TECNICO">Solo Servicio Técnico</SelectItem>
                      <SelectItem value="OTROS">Otros (Ventas/Mánuales)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {selectedMovements.length === 0 ? (
                <div className="rounded-2xl border border-dashed p-8 text-center">
                  <p className="text-sm font-medium text-foreground">No hay movimientos registrados</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Los cobros de ventas y movimientos manuales aparecerán aquí
                  </p>
                </div>
              ) : (
                <>
                  <div className="md:hidden space-y-3">
                    {selectedMovements.map((movement) => (
                      <Card key={movement.id} className="p-4">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-medium text-foreground">{movement.description}</p>
                            <p className="mt-1 text-xs text-muted-foreground">{movement.createdAt}</p>
                            <p className="mt-2 text-xs text-muted-foreground">{movement.actorName}</p>
                          </div>
                          <div className="flex flex-col items-end gap-2">
                            <Badge variant={getMovementVariant(movement.type)}>{movement.type}</Badge>
                            <p className="font-medium text-foreground">{formatCurrency(movement.amount)}</p>
                          </div>
                        </div>
                      </Card>
                    ))}
                  </div>

                  <div className="hidden md:block">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Fecha</TableHead>
                          <TableHead>Tipo</TableHead>
                          <TableHead>Detalle</TableHead>
                          <TableHead className="hidden md:table-cell">Referencia</TableHead>
                          <TableHead className="hidden lg:table-cell">Medio</TableHead>
                          <TableHead className="text-right">Monto</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {selectedMovements.map((movement) => (
                          <TableRow key={movement.id}>
                            <TableCell className="text-muted-foreground">{movement.createdAt}</TableCell>
                            <TableCell>
                              <Badge variant={getMovementVariant(movement.type)}>{movement.type}</Badge>
                            </TableCell>
                            <TableCell>
                              <div className="space-y-1">
                                <p className="font-medium text-foreground">{movement.description}</p>
                                <p className="text-xs text-muted-foreground">{movement.actorName}</p>
                              </div>
                            </TableCell>
                            <TableCell className="hidden md:table-cell text-muted-foreground">
                              {movement.reference}
                            </TableCell>
                            <TableCell className="hidden lg:table-cell">
                              <Badge variant={movement.paymentMethod === 'INTERNO' ? 'outline' : 'info'}>
                                {movement.paymentMethod}
                              </Badge>
                            </TableCell>
                            <TableCell className="text-right font-medium text-foreground">
                              {formatCurrency(movement.amount)}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </>
              )}
            </TabsContent>

            <TabsContent value="conciliacion" className="space-y-4 pt-4">
              {isReconciliationLoading && !reconciliationPreview ? (
                <div className="flex items-center justify-center py-8">
                  <Loader className="h-8 w-8" />
                </div>
              ) : reconciliationError ? (
                <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
                  {reconciliationError}
                </div>
              ) : reconciliationPreview ? (
                <>
                  {isReconciliationLoading ? (
                    <div
                      role="status"
                      className="flex items-center gap-2 text-xs text-muted-foreground"
                    >
                      <Loader className="h-4 w-4" />
                      Actualizando conciliación…
                    </div>
                  ) : null}
                  {reconciliationPreview.lastSaved ? (
                    <div
                      role="status"
                      className="rounded-xl border border-emerald-600/30 bg-emerald-600/5 p-3 text-sm text-emerald-800 dark:text-emerald-300"
                    >
                      Conciliación guardada. Continúa con “Cerrar caja (definitivo)” cuando estés listo.
                    </div>
                  ) : null}
                  <div className="rounded-xl border bg-muted/20 p-4 text-sm text-muted-foreground">
                    Conciliación de pagos digitales (Yape, Plin, tarjeta, transferencias). El efectivo se controla en el
                    resumen y el arqueo.
                  </div>
                  <Card>
                    <CardContent className="overflow-x-auto p-0">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Medio</TableHead>
                            <TableHead>Esperado</TableHead>
                            <TableHead>Contado</TableHead>
                            <TableHead>Diferencia</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {digitalReconciliation.rows.length === 0 ? (
                            <TableRow>
                              <TableCell colSpan={4}>
                                <div className="p-6 text-center text-sm text-muted-foreground">
                                  No hay medios digitales para conciliar.
                                </div>
                              </TableCell>
                            </TableRow>
                          ) : (
                            digitalReconciliation.rows.map((row) => {
                            const countedAmount = reconciliationCounted[row.paymentMethodId] ?? row.countedAmount
                            const difference = countedAmount - row.expectedAmount
                            return (
                              <TableRow key={row.paymentMethodId}>
                                <TableCell>
                                  <div className="space-y-1">
                                    <Badge variant="outline">{row.code}</Badge>
                                    <p className="text-xs text-muted-foreground">{row.name}</p>
                                  </div>
                                </TableCell>
                                <TableCell className="font-medium text-foreground">
                                  {formatCurrency(row.expectedAmount)}
                                </TableCell>
                                <TableCell className="w-[160px]">
                                  <Input
                                    type="number"
                                    step="0.01"
                                    value={countedAmount}
                                    onChange={(event) =>
                                      setReconciliationCounted((current) => ({
                                        ...current,
                                        [row.paymentMethodId]: Number(event.target.value || 0),
                                      }))
                                    }
                                  />
                                </TableCell>
                                <TableCell>
                                  <Badge variant={difference === 0 ? 'success' : 'warning'}>
                                    {formatCurrency(difference)}
                                  </Badge>
                                </TableCell>
                              </TableRow>
                            )
                          })
                          )}
                        </TableBody>
                      </Table>
                    </CardContent>
                  </Card>

                  <div className="grid gap-3 md:grid-cols-3">
                    <div className="rounded-2xl border p-4">
                      <p className="text-xs text-muted-foreground">Total esperado</p>
                      <p className="mt-2 text-xl font-bold text-foreground">
                        {formatCurrency(digitalReconciliation.totals.expectedAmount)}
                      </p>
                    </div>
                    <div className="rounded-2xl border p-4">
                      <p className="text-xs text-muted-foreground">Total contado</p>
                      <p className="mt-2 text-xl font-bold text-foreground">
                        {formatCurrency(digitalReconciliation.totals.countedAmount)}
                      </p>
                    </div>
                    <div className="rounded-2xl border p-4">
                      <p className="text-xs text-muted-foreground">Diferencia</p>
                      <p className="mt-2 text-xl font-bold text-foreground">
                        {formatCurrency(digitalReconciliation.totals.differenceAmount)}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {digitalReconciliation.totals.differenceAmount === 0
                          ? 'Caja conciliada correctamente.'
                          : 'Existen diferencias en el cierre.'}
                      </p>
                    </div>
                  </div>

                  {digitalReconciliation.totals.differenceAmount !== 0 ? (
                    <div className="space-y-2">
                      <p className="text-xs font-medium text-foreground">Observaciones del cajero</p>
                      <Textarea
                        value={reconciliationObservations}
                        onChange={(event) => setReconciliationObservations(event.target.value)}
                        placeholder="Explica la diferencia encontrada (obligatorio)."
                      />
                      {reconciliationObservations.trim().length === 0 ? (
                        <p className="text-xs text-destructive">
                          Las observaciones son obligatorias cuando existe diferencia.
                        </p>
                      ) : null}
                    </div>
                  ) : null}

                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      onClick={handleSaveReconciliation}
                      // Regla 2 y 3: la conciliación es de supervisión; el
                      // servidor también lo exige.
                      disabled={
                        isSubmitting ||
                        !canCloseDrawer ||
                        Boolean(reconciliationPreview.lastSaved)
                      }
                      title={closeDrawerDisabledReason ?? undefined}
                    >
                      {reconciliationPreview.lastSaved
                        ? 'Conciliación guardada'
                        : 'Guardar conciliación'}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => void loadReconciliationPreview(selectedDrawer.id)}
                      disabled={isSubmitting}
                    >
                      Actualizar
                    </Button>
                  </div>
                </>
              ) : (
                <div className="rounded-2xl border border-dashed p-8 text-center">
                  <p className="text-sm text-muted-foreground">Selecciona una caja para conciliar.</p>
                </div>
              )}
            </TabsContent>

            <TabsContent value="historial" className="space-y-4 pt-4">
              <Card>
                <CardHeader>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <CardTitle>Arqueos (efectivo)</CardTitle>
                      <CardDescription>Conteos físicos registrados durante la apertura de caja.</CardDescription>
                    </div>
                    {selectedDrawer && cashCountsError ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => void loadCashCounts(selectedDrawer.id)}
                      >
                        <RefreshCw className="mr-1 h-4 w-4" />
                        Reintentar
                      </Button>
                    ) : null}
                  </div>
                </CardHeader>
                <CardContent className="space-y-3 overflow-x-auto">
                  {isCashCountsLoading ? (
                    <div className="flex items-center justify-center py-6">
                      <Loader className="h-7 w-7" />
                    </div>
                  ) : cashCountsError ? (
                    <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
                      {cashCountsError}
                    </div>
                  ) : cashCountsForSelectedDrawer?.rows?.length ? (
                    <>
                    <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3 text-sm text-emerald-700 dark:text-emerald-300">
                      Arqueo guardado. Esta apertura no admite otro conteo; continúa con “Cerrar caja (definitivo)” cuando estés listo.
                    </div>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Fecha</TableHead>
                          <TableHead>Esperado</TableHead>
                          <TableHead>Contado</TableHead>
                          <TableHead>Diferencia</TableHead>
                          <TableHead className="hidden md:table-cell">Usuario</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {cashCountsForSelectedDrawer.rows.map((row) => (
                          <TableRow key={row.id}>
                            <TableCell className="text-muted-foreground">
                              <div className="space-y-0.5">
                                <p>{formatDateTimeDisplay(row.createdAt).date}</p>
                                <p className="text-xs">{formatDateTimeDisplay(row.createdAt).time}</p>
                              </div>
                            </TableCell>
                            <TableCell className="font-medium text-foreground">
                              {formatCurrency(row.expectedCashAmount)}
                            </TableCell>
                            <TableCell className="font-medium text-foreground">
                              {formatCurrency(row.countedCashAmount)}
                            </TableCell>
                            <TableCell>
                              <Badge variant={row.differenceCashAmount === 0 ? 'success' : 'warning'}>
                                {formatCurrency(row.differenceCashAmount)}
                              </Badge>
                            </TableCell>
                            <TableCell className="hidden md:table-cell text-muted-foreground">
                              {row.actorName}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                    </>
                  ) : (
                    <div className="rounded-2xl border border-dashed p-8 text-center">
                      <p className="text-sm text-muted-foreground">Aún no hay arqueos registrados.</p>
                    </div>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Conciliaciones</CardTitle>
                  <CardDescription>Conciliaciones guardadas por medio de pago.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-3 overflow-x-auto">
                  {reconciliationPreview?.history?.length ? (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Fecha</TableHead>
                          <TableHead>Esperado</TableHead>
                          <TableHead>Contado</TableHead>
                          <TableHead>Diferencia</TableHead>
                          <TableHead className="hidden md:table-cell">Usuario</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {reconciliationPreview.history.map((entry) => (
                          <TableRow key={entry.id}>
                            <TableCell className="text-muted-foreground">
                              <div className="space-y-0.5">
                                <p>{formatDateTimeDisplay(entry.createdAt).date}</p>
                                <p className="text-xs">{formatDateTimeDisplay(entry.createdAt).time}</p>
                              </div>
                            </TableCell>
                            <TableCell className="font-medium text-foreground">
                              {formatCurrency(entry.expectedAmount)}
                            </TableCell>
                            <TableCell className="font-medium text-foreground">
                              {formatCurrency(entry.countedAmount)}
                            </TableCell>
                            <TableCell>
                              <Badge variant={entry.differenceAmount === 0 ? 'success' : 'warning'}>
                                {formatCurrency(entry.differenceAmount)}
                              </Badge>
                            </TableCell>
                            <TableCell className="hidden md:table-cell text-muted-foreground">
                              {entry.actorName}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  ) : (
                    <div className="rounded-2xl border border-dashed p-8 text-center">
                      <p className="text-sm text-muted-foreground">
                        Aún no hay conciliaciones registradas para esta apertura de caja.
                      </p>
                    </div>
                  )}
                </CardContent>
              </Card>
            </TabsContent>

            {hasOSTab ? (
              <TabsContent value="pagos-os" className="space-y-4 pt-4">
                <AuthorizationGate
                  permission="pagosOrdenServicio.write"
                  fallback={
                    <Card>
                      <CardContent className="py-10 text-center text-sm text-muted-foreground">
                        No tienes permiso para ver los pagos de órdenes de servicio.
                      </CardContent>
                  </Card>
                }
              >
                <>
                  <div className="flex flex-wrap items-end justify-between gap-3">
                    <div className="grid gap-3 md:grid-cols-3 flex-1">
                      <div className="md:col-span-1" />
                    </div>
                    <Button type="button" size="xl" variant="outline" onClick={() => void loadPagosOS()}>
                      <RefreshCw className="mr-2 h-5 w-5" />
                      Actualizar
                    </Button>
                  </div>

                  {pagosOSLoading ? (
                    <div className="flex items-center justify-center py-8">
                      <Loader className="h-8 w-8" />
                    </div>
                  ) : pagosOS.length === 0 ? (
                    <div className="rounded-2xl border border-dashed p-8 text-center">
                      <p className="text-sm font-medium text-foreground">No hay pagos de órdenes de servicio</p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Los cobros de órdenes de servicio integrados a caja aparecerán aquí
                      </p>
                    </div>
                  ) : (
                    <>
                      <div className="grid gap-3 sm:grid-cols-3">
                        <Card className="p-4">
                          <p className="text-xs text-muted-foreground">Pagos OS</p>
                          <p className="mt-2 text-xl font-bold text-foreground">{pagosOS.length}</p>
                        </Card>
                        <Card className="p-4">
                          <p className="text-xs text-muted-foreground">Monto total cobrado</p>
                          <p className="mt-2 text-xl font-bold text-emerald-600 dark:text-emerald-500">
                            {formatCurrency(pagosOS.reduce((s, p) => s + (p.monto ?? 0), 0))}
                          </p>
                        </Card>
                        <Card className="p-4">
                          <p className="text-xs text-muted-foreground">Órdenes con pago</p>
                          <p className="mt-2 text-xl font-bold text-foreground">
                            {new Set(pagosOS.map((p) => p.ordenServicioId)).size}
                          </p>
                        </Card>
                      </div>

                      <div className="md:hidden space-y-3">
                        {pagosOS.map((pago) => (
                          <Card key={pago.id} className="p-4">
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0 flex-1">
                                <p className="truncate font-medium text-foreground">{pago.ordenNumero ?? '—'}</p>
                                <p className="mt-1 text-xs text-muted-foreground">{pago.clienteNombre ?? '—'}</p>
                                <p className="mt-2 text-xs text-muted-foreground">
                                  {fmtDate(pago.fechaPago)} · {pago.formaPago?.nombre ?? '—'}
                                </p>
                                {pago.referencia ? (
                                  <p className="mt-1 text-xs text-muted-foreground">Ref: {pago.referencia}</p>
                                ) : null}
                              </div>
                              <div className="flex flex-col items-end gap-2">
                                <Badge variant="outline">{pago.ordenEstado ?? '—'}</Badge>
                                <p className="font-medium text-foreground">{formatCurrency(pago.monto)}</p>
                              </div>
                            </div>
                          </Card>
                        ))}
                      </div>

                      <div className="hidden md:block">
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead>N° OS</TableHead>
                              <TableHead>Cliente</TableHead>
                              <TableHead>Fecha</TableHead>
                              <TableHead>Método</TableHead>
                              <TableHead className="hidden lg:table-cell">Referencia</TableHead>
                              <TableHead>Estado</TableHead>
                              <TableHead className="text-right">Monto</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {pagosOS.map((pago) => (
                              <TableRow key={pago.id}>
                                <TableCell className="font-medium text-foreground">
                                  {pago.ordenNumero ?? '—'}
                                </TableCell>
                                <TableCell className="text-muted-foreground">{pago.clienteNombre ?? '—'}</TableCell>
                                <TableCell className="text-muted-foreground">{fmtDate(pago.fechaPago)}</TableCell>
                                <TableCell>
                                  <Badge variant="info">{pago.formaPago?.nombre ?? '—'}</Badge>
                                </TableCell>
                                <TableCell className="hidden lg:table-cell text-muted-foreground">
                                  {pago.referencia ?? '—'}
                                </TableCell>
                                <TableCell>
                                  <Badge variant="outline">{pago.ordenEstado ?? '—'}</Badge>
                                </TableCell>
                                <TableCell className="text-right font-medium text-foreground">
                                  {formatCurrency(pago.monto)}
                                </TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </div>
                    </>
                  )}
                </>
              </AuthorizationGate>
            </TabsContent>
            ) : null}
          </Tabs>
        </Card>
      ) : null}


            </TabsContent>

        {canSuperviseTurns ? (
        <TabsContent value="turnos" className="space-y-4 pt-4">
      <div className="space-y-4">
        <AuthorizationGate permission="caja.turnos.supervisar">
          <Card className="p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <ClipboardCheck className="h-4 w-4 text-muted-foreground" />
                  <p className="text-sm font-semibold text-foreground">Supervisión de turnos</p>
                  <Badge variant={activeSupervisionTurns.length > 0 ? 'warning' : 'outline'}>
                    Activos sin finalizar: {activeSupervisionTurns.length}
                  </Badge>
                  <Badge variant={pendingTurnsTotal > 0 ? 'warning' : 'outline'}>
                    Pendientes de validación: {pendingTurnsTotal}
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground">
                  Turnos dentro de tu alcance de supervisión. Finalizar excepcionalmente o validar no
                  cierra la apertura física de la caja.
                </p>
              </div>


            </div>

              <div
                id="cash-turn-supervision-detail"
                role="region"
                aria-label="Detalle de supervisión de turnos"
                className="mt-4 space-y-4"
              >
                <div className="rounded-lg border p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-xs font-semibold text-foreground">
                        Turnos activos sin finalizar
                      </p>
                      <Badge variant="warning">{activeSupervisionTurns.length}</Badge>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={isActiveSupervisionLoading}
                      onClick={() => void loadActiveSupervisionTurns()}
                    >
                      <RefreshCw className="mr-1 h-4 w-4" />
                      Actualizar lista
                    </Button>
                  </div>

            {isActiveSupervisionLoading ? (
              <p className="mt-3 text-xs text-muted-foreground">Consultando turnos activos…</p>
            ) : activeSupervisionError ? (
              <p className="mt-3 text-xs text-destructive">{activeSupervisionError}</p>
            ) : activeSupervisionTurns.length === 0 ? (
              <p className="mt-3 text-xs text-muted-foreground">
                No hay turnos activos sin finalizar en tus sucursales autorizadas.
              </p>
            ) : (
              <div className="mt-3 overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Cajero</TableHead>
                      <TableHead>Sucursal</TableHead>
                      <TableHead>Caja</TableHead>
                      <TableHead>Inicio</TableHead>
                      <TableHead>{CASH_TURN_AMOUNT_LABELS.declaradoAlIniciar}</TableHead>
                      <TableHead>Efectivo esperado</TableHead>
                      <TableHead className="text-right">Acción</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {activeSupervisionTurns.map((turn) => {
                      const inicio = formatDateTimeDisplay(turn.fechaInicio)
                      return (
                        <TableRow key={turn.id}>
                          <TableCell className="text-xs">
                            {getTurnUserName(turn.usuario)}
                          </TableCell>
                          <TableCell className="text-xs">
                            {turn.apertura?.caja.sucursal?.nombre ?? '—'}
                          </TableCell>
                          <TableCell className="text-xs">
                            {turn.apertura?.caja.codigo ?? '—'}
                          </TableCell>
                          <TableCell className="text-xs">
                            {inicio.date}
                            {inicio.time ? ` ${inicio.time}` : ''}
                          </TableCell>
                          <TableCell className="text-xs">
                            {turn.montoRecibido != null
                              ? formatCurrency(turn.montoRecibido)
                              : '—'}
                          </TableCell>
                          <TableCell className="text-xs">
                            {turn.expectedCash != null ? formatCurrency(turn.expectedCash) : '—'}
                          </TableCell>
                          <TableCell className="text-right">
                            <AuthorizationGate permission="caja.cierre.manage">
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={isSubmitting}
                                onClick={() => {
                                  setFinalizeTurnTarget(turn)
                                  setFinalizeTurnExcepcional(true)
                                  setFinalizeTurnMontoEntregado('')
                                  setFinalizeTurnObservaciones('')
                                  setFinalizeTurnMotivo('')
                                  setFinalizeTurnMontoContado('')
                                  setFinalizeTurnDialogOpen(true)
                                }}
                              >
                                Finalizar excepcional
                              </Button>
                            </AuthorizationGate>
                          </TableCell>
                        </TableRow>
                      )
                    })}
                  </TableBody>
                </Table>
              </div>
            )}
                </div>

                <div className="rounded-lg border p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-xs font-semibold text-foreground">
                        Turnos pendientes de validación
                      </p>
                      <Badge variant="warning">{pendingTurnsTotal}</Badge>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={isPendingTurnsLoading}
                      onClick={() => void loadPendingTurns(pendingTurnsPage)}
                    >
                      <RefreshCw className="mr-1 h-4 w-4" />
                      Actualizar lista
                    </Button>
                  </div>

            {isPendingTurnsLoading ? (
              <p className="mt-3 text-xs text-muted-foreground">Consultando turnos pendientes…</p>
            ) : pendingTurnsError ? (
              <p className="mt-3 text-xs text-destructive">{pendingTurnsError}</p>
            ) : pendingTurns.length === 0 ? (
              <p className="mt-3 text-xs text-muted-foreground">
                No hay turnos pendientes de validación en tus sucursales autorizadas.
              </p>
            ) : (
              <div className="mt-3 space-y-3">
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Cajero</TableHead>
                        <TableHead>Sucursal</TableHead>
                        <TableHead>Caja</TableHead>
                        <TableHead>Inicio</TableHead>
                        <TableHead>Fin</TableHead>
                        <TableHead>Finalizado por</TableHead>
                        <TableHead>{CASH_TURN_AMOUNT_LABELS.declaradoAlFinalizar}</TableHead>
                        <TableHead>Efectivo esperado</TableHead>
                        <TableHead>Observaciones</TableHead>
                        <TableHead className="text-right">Acción</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {pendingTurns.map((turn) => {
                        const inicio = formatDateTimeDisplay(turn.fechaInicio)
                        const fin = formatDateTimeDisplay(turn.fechaFin)
                        return (
                          <TableRow key={turn.id}>
                            <TableCell className="text-xs">
                              {getTurnUserName(turn.usuario)}
                            </TableCell>
                            <TableCell className="text-xs">
                              {turn.apertura?.caja.sucursal?.nombre ?? '—'}
                            </TableCell>
                            <TableCell className="text-xs">
                              {turn.apertura?.caja.codigo ?? '—'}
                            </TableCell>
                            <TableCell className="text-xs">
                              {inicio.date}
                              {inicio.time ? ` ${inicio.time}` : ''}
                            </TableCell>
                            <TableCell className="text-xs">
                              {fin.date}
                              {fin.time ? ` ${fin.time}` : ''}
                            </TableCell>
                            <TableCell className="text-xs">
                              {turn.finalizadoPor ? getTurnUserName(turn.finalizadoPor) : '—'}
                              {turn.finalizacionExcepcional
                                ? ` (excepcional${
                                    turn.montoContadoFinalizacion != null
                                      ? `, conteo ${formatCurrency(turn.montoContadoFinalizacion)}`
                                      : ''
                                  })`
                                : ''}
                            </TableCell>
                            <TableCell className="text-xs">
                              {turn.montoEntregado != null
                                ? formatCurrency(turn.montoEntregado)
                                : '—'}
                            </TableCell>
                            <TableCell className="text-xs">
                              {turn.expectedCash != null ? formatCurrency(turn.expectedCash) : '—'}
                            </TableCell>
                            <TableCell
                              className="max-w-[16rem] truncate text-xs"
                              title={turn.observaciones ?? undefined}
                            >
                              {turn.observaciones ?? '—'}
                            </TableCell>
                            <TableCell className="text-right">
                              <AuthorizationGate permission="caja.cierre.manage">
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  disabled={isSubmitting}
                                  onClick={() => {
                                    setValidateTurnObservaciones('')
                                    setValidateTurnMontoValidado('')
                                    setValidateTurnTarget(turn)
                                    setValidateTurnDialogOpen(true)
                                  }}
                                >
                                  <ShieldCheck className="mr-1 h-4 w-4" />
                                  Validar
                                </Button>
                              </AuthorizationGate>
                            </TableCell>
                          </TableRow>
                        )
                      })}
                    </TableBody>
                  </Table>
                </div>

                {pendingTurnsTotalPages > 1 ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span>
                      Página {pendingTurnsPage} de {pendingTurnsTotalPages} · {pendingTurnsTotal}{' '}
                      turno{pendingTurnsTotal === 1 ? '' : 's'}
                    </span>
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={isPendingTurnsLoading || pendingTurnsPage <= 1}
                        onClick={() => void loadPendingTurns(pendingTurnsPage - 1)}
                      >
                        Anterior
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={isPendingTurnsLoading || pendingTurnsPage >= pendingTurnsTotalPages}
                        onClick={() => void loadPendingTurns(pendingTurnsPage + 1)}
                      >
                        Siguiente
                      </Button>
                    </div>
                  </div>
                ) : null}
              </div>
            )}
                </div>
              </div>
          </Card>
        </AuthorizationGate>
      </div>


        </TabsContent>
        ) : null}

        {canSuperviseTurns ? (
          <TabsContent value="historial" className="pt-4">
            <CashDrawerHistory branches={dashboard?.options.branches ?? []} isAdmin={registerAccess.canManage} />
          </TabsContent>
        ) : null}

                  </Tabs>
        </TabsContent>

{canConsultFunds ? (
          <TabsContent value="fondos" className="pt-4">
            <FundsSection onBusyChange={setFundsBusy} />
          </TabsContent>
        ) : null}

        {canCreateCashRegisters ? (
          <TabsContent value="administracion" className="space-y-4 pt-4">
            <Card className="space-y-4 p-4">
              <div>
                <h2 className="font-semibold">Cajas físicas</h2>
                {canManageCashRegisters ? (
                  <div className="mt-2 max-w-md space-y-1">
                    <label htmlFor="register-branch" className="text-sm">Sucursal</label>
                    <Select value={registerBranchId} disabled={isRegisterSubmitting} onValueChange={(value) => {
                      setRegisterBranchId(value); setAdministrationRegisters([]); resetRegisterForm()
                    }}>
                      <SelectTrigger id="register-branch"><SelectValue placeholder="Seleccionar sucursal" /></SelectTrigger>
                      <SelectContent>{dashboard?.options.branches.map((branch) => (
                        <SelectItem key={branch.id} value={branch.id}>{branch.nombre}</SelectItem>
                      ))}</SelectContent>
                    </Select>
                  </div>
                ) : <p className="text-sm text-muted-foreground">{activeBranchName}</p>}
              </div>
            <div className="space-y-4">
              <div className="space-y-2 rounded-xl border bg-muted/20 p-3">
                <p className="text-sm font-medium text-foreground">
                  {editingRegisterId ? 'Editar caja' : 'Agregar caja'}
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  <div className="space-y-1">
                    <label
                      htmlFor="register-codigo"
                      className="text-xs font-medium text-muted-foreground"
                    >
                      Código
                    </label>
                    <Input
                      id="register-codigo"
                      value={editingRegisterId ? registerFormCodigo : 'Se asigna al guardar'}
                      readOnly
                      className="bg-muted text-muted-foreground"
                    />
                  </div>
                  <div className="space-y-1">
                    <label
                      htmlFor="register-nombre"
                      className="text-xs font-medium text-muted-foreground"
                    >
                      Nombre
                    </label>
                    <Input
                      id="register-nombre"
                      value={registerFormNombre}
                      maxLength={120}
                      placeholder="Caja secundaria"
                      onChange={(event) => setRegisterFormNombre(event.target.value)}
                    />
                  </div>
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor="register-descripcion"
                    className="text-xs font-medium text-muted-foreground"
                  >
                    Descripción (opcional)
                  </label>
                  <Input
                    id="register-descripcion"
                    value={registerFormDescripcion}
                    maxLength={255}
                    placeholder="Ubicación o uso de la caja"
                    onChange={(event) => setRegisterFormDescripcion(event.target.value)}
                  />
                </div>
                {registerFormError ? (
                  <p className="text-xs text-destructive">{registerFormError}</p>
                ) : null}
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => void handleSubmitRegister()}
                    disabled={isRegisterSubmitting}
                  >
                    {editingRegisterId ? (
                      <>
                        <Pencil className="mr-1 h-4 w-4" />
                        Guardar cambios
                      </>
                    ) : (
                      <>
                        <Plus className="mr-1 h-4 w-4" />
                        Agregar caja
                      </>
                    )}
                  </Button>
                  {editingRegisterId ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={resetRegisterForm}
                      disabled={isRegisterSubmitting}
                    >
                      Cancelar edición
                    </Button>
                  ) : null}
                </div>
              </div>

              <div className="rounded-xl border">
                {registerListLoading ? <p className="p-3 text-sm text-muted-foreground">Consultando cajas…</p> : administrationRegisters.length === 0 ? (
                  <p className="p-3 text-xs text-muted-foreground">
                    Aún no hay cajas registradas en esta sucursal.
                  </p>
                ) : (
                  <div className="divide-y">
                    {administrationRegisters.map((register) => (
                      <div
                        key={register.id}
                        className="flex flex-wrap items-center justify-between gap-2 p-3"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-medium text-foreground">
                              {register.nombre}
                            </span>
                            <Badge variant="outline">{register.codigo}</Badge>
                            {registerAccess.canManage ? <BranchBadge
                              branchId={registerBranchId}
                              name={dashboard?.options.branches.find((branch) => branch.id === registerBranchId)?.nombre ?? activeBranchName}
                            /> : null}
                            <Badge variant={register.estado === 'ACTIVA' ? 'success' : 'outline'}>
                              {register.estado}
                            </Badge>
                            {register.aperturasActivas > 0 ? (
                              <Badge variant="warning">Apertura activa</Badge>
                            ) : null}
                          </div>
                          {register.descripcion ? (
                            <p className="text-xs text-muted-foreground">{register.descripcion}</p>
                          ) : null}
                          <CashDrawerStaff drawer={openDrawersByRegister.get(register.id)} />
                          {register.estado === 'ACTIVA' && register.aperturasActivas > 0 ? (
                            <p className="text-xs text-muted-foreground">
                              Cierra la apertura activa antes de desactivar esta caja.
                            </p>
                          ) : null}
                        </div>
                        {canManageCashRegisters ? <div className="flex flex-wrap gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => handleStartEditRegister(register)}
                            disabled={isRegisterSubmitting}
                          >
                            <Pencil className="mr-1 h-4 w-4" />
                            Editar
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant={register.estado === 'ACTIVA' ? 'outline' : 'primary'}
                            onClick={() => void handleToggleRegisterStatus(register)}
                            disabled={isRegisterSubmitting}
                          >
                            <Power className="mr-1 h-4 w-4" />
                            {register.estado === 'ACTIVA' ? 'Desactivar' : 'Activar'}
                          </Button>
                        </div> : null}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            </Card>
          </TabsContent>
        ) : null}
      </Tabs>


      {/* Dialogs */}

      {/* Open Cash Drawer Dialog */}
      <Dialog open={openDrawerDialogOpen} onOpenChange={setOpenDrawerDialogOpen}>
        <DialogContent className="sm:max-w-[425px]" onPointerDownOutside={(event) => event.preventDefault()} onEscapeKeyDown={(event) => event.preventDefault()}>
          <DialogHeader>
            <DialogTitle>Registrar fondo (Apertura de caja)</DialogTitle>
            <DialogDescription>
              Registra el monto de apertura para una caja.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={openDrawerForm.handleSubmit(handleOpenDrawer)} className="space-y-4">
            <div className="space-y-3 rounded-xl border bg-muted/20 p-3">
              <div className="space-y-1">
                <p className="text-xs font-medium text-muted-foreground">Sucursal</p>
                <div className="flex items-center gap-2 text-sm font-medium text-foreground">
                  <MapPin className="h-4 w-4 text-muted-foreground" />
                  <span>{activeBranchName}</span>
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-medium text-muted-foreground">Caja física</p>
                {availableCashRegisters.length === 0 ? (
                  <p className="text-xs text-destructive">
                    No hay cajas físicas activas libres en esta sucursal. Cierra una apertura o
                    activa otra caja antes de abrir.
                  </p>
                ) : availableCashRegisters.length === 1 ? (
                  <>
                    <p className="text-sm font-medium text-foreground">
                      {availableCashRegisters[0].nombre}
                    </p>
                    <p className="text-xs text-muted-foreground">{availableCashRegisters[0].codigo}</p>
                  </>
                ) : (
                  <>
                    <Select
                      value={selectedCashRegisterId}
                      onValueChange={setSelectedCashRegisterId}
                    >
                      <SelectTrigger id="open-cash-register-select" className="h-9">
                        <SelectValue placeholder="Selecciona la caja que vas a abrir" />
                      </SelectTrigger>
                      <SelectContent>
                        {availableCashRegisters.map((register) => (
                          <SelectItem key={register.id} value={register.id}>
                            {register.nombre} · {register.codigo}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <p className="text-xs text-muted-foreground">
                      Estas cajas están libres: elige explícitamente cuál abres.
                    </p>
                  </>
                )}
              </div>
            </div>

            <div className="space-y-2">
              <label
                htmlFor="openingAmount"
                className="text-xs font-medium text-foreground"
              >
                Monto de apertura
              </label>
              <Input
                id="openingAmount"
                type="number"
                step="0.01"
                {...openDrawerForm.register('openingAmount', {
                  valueAsNumber: true,
                })}
              />
              {openDrawerForm.formState.errors.openingAmount ? (
                <p className="text-xs text-destructive">
                  {openDrawerForm.formState.errors.openingAmount.message}
                </p>
              ) : null}
            </div>

            <div className="space-y-2">
              <label
                htmlFor="observations"
                className="text-xs font-medium text-foreground"
              >
                Observaciones (opcional)
              </label>
              <Textarea
                id="observations"
                placeholder="Agrega observaciones si es necesario..."
                {...openDrawerForm.register('observations')}
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setOpenDrawerDialogOpen(false)}
                disabled={isSubmitting}
              >
                Cancelar
              </Button>
              <Button type="submit" disabled={isSubmitting || !canSubmitOpenDrawer} size="sm">
                {isSubmitting ? (
                  <>
                    <Loader className="h-4 w-4 text-current mr-2" />
                    Guardando...
                  </>
                ) : (
                  'Abrir caja'
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={closeConfirmDialogOpen} onOpenChange={setCloseConfirmDialogOpen}>
        <DialogContent className="sm:max-w-xl" onPointerDownOutside={(event) => event.preventDefault()} onEscapeKeyDown={(event) => event.preventDefault()}>
          <DialogHeader>
            <DialogTitle>Cerrar caja (definitivo)</DialogTitle>
            <DialogDescription>
              Revisa el desglose por medio de pago antes de confirmar el cierre definitivo de la
              apertura física. Esta acción no finaliza el turno del cajero: son operaciones
              distintas.
            </DialogDescription>
          </DialogHeader>

          {reconciliationPreview?.rows?.length ? (
            <div className="space-y-4">
              <div className="overflow-x-auto">
              <div className="min-w-[440px] rounded-xl border">
                <div className="grid grid-cols-12 gap-2 border-b bg-muted/30 p-3 text-xs font-medium text-muted-foreground">
                  <div className="col-span-3">Medio</div>
                  <div className="col-span-3 text-right">Esperado</div>
                  <div className="col-span-3 text-right">Contado</div>
                  <div className="col-span-3 text-right">Diferencia</div>
                </div>
                <div className="divide-y">
                  {(['CASH', 'DIGITAL', 'CARD'] as PaymentCategory[])
                    .flatMap((category) => {
                      const rows = closeRowsByCategory.groups[category] ?? []
                      if (rows.length === 0) return []

                      const catExpected = rows.reduce((s, r) => s + r.expectedAmount, 0)
                      const catCounted = rows.reduce(
                        (s, r) =>
                          s + (reconciliationCounted[r.paymentMethodId] ?? r.countedAmount),
                        0,
                      )
                      const catDifference = catCounted - catExpected
                      const categoryLabel = labelForCategory(category)
                      const isCash = category === 'CASH'
                      const isDigital = category === 'DIGITAL'

                      const header = (
                        <div
                          key={`cat-${category}`}
                          className={`grid grid-cols-12 items-center gap-2 px-3 py-2 text-xs ${
                            isDigital
                              ? 'bg-indigo-50/80 dark:bg-indigo-950/20'
                              : 'bg-muted/40'
                          }`}
                        >
                          <div className="col-span-3">
                            <Badge
                              variant={
                                isCash ? 'default' : isDigital ? 'info' : 'outline'
                              }
                              className="text-[11px]"
                            >
                              {categoryLabel}
                            </Badge>
                            {isDigital ? (
                              <span className="ml-2 text-[10px] text-muted-foreground">
                                ({rows.length} submedios)
                              </span>
                            ) : null}
                          </div>
                          <div className="col-span-3 text-right text-[11px] font-semibold text-muted-foreground tabular-nums">
                            {isDigital ? formatCurrency(catExpected) : '—'}
                          </div>
                          <div className="col-span-3 text-right text-[11px] font-semibold text-muted-foreground tabular-nums">
                            {isDigital ? formatCurrency(catCounted) : '—'}
                          </div>
                          <div className="col-span-3 text-right text-[11px] tabular-nums">
                            {isDigital ? (
                              <span
                                className={`font-semibold ${
                                  catDifference === 0
                                    ? 'text-emerald-600'
                                    : catDifference < 0
                                    ? 'text-rose-600'
                                    : 'text-amber-600'
                                }`}
                              >
                                {formatCurrency(catDifference)}
                              </span>
                            ) : (
                              '—'
                            )}
                          </div>
                        </div>
                      )

                      const lineItems = rows.map((row) => {
                        const countedAmount =
                          reconciliationCounted[row.paymentMethodId] ?? row.countedAmount
                        const difference = countedAmount - row.expectedAmount
                        const rowIsCash = row.code === 'EFECTIVO'
                        const methodLabel = labelForMethodCode(row.code as any)
                        return (
                          <div
                            key={row.paymentMethodId}
                            className="grid grid-cols-12 items-center gap-2 p-3 text-sm"
                          >
                            <div className="col-span-3 min-w-0">
                              <Badge variant={rowIsCash ? 'default' : 'outline'}>
                                {methodLabel}
                              </Badge>
                              <p className="mt-1 text-xs text-muted-foreground truncate">
                                {row.name}
                              </p>
                            </div>
                            <div className="col-span-3 text-right font-medium text-foreground tabular-nums">
                              {formatCurrency(row.expectedAmount)}
                            </div>
                            <div className="col-span-3 text-right font-medium text-foreground tabular-nums">
                              {formatCurrency(countedAmount)}
                              {!rowIsCash ? (
                                <p className="mt-0.5 text-[10px] text-muted-foreground">
                                  sistema
                                </p>
                              ) : null}
                            </div>
                            <div className="col-span-3 text-right tabular-nums">
                              <Badge
                                variant={
                                  difference === 0
                                    ? 'success'
                                    : difference < 0
                                    ? 'destructive'
                                    : 'warning'
                                }
                              >
                                {formatCurrency(difference)}
                              </Badge>
                            </div>
                          </div>
                        )
                      })

                      return [header, ...lineItems]
                    })
                    .map((el) => el)}
                </div>
              </div>
              </div>

              <div className="space-y-2 rounded-xl border bg-muted/20 p-4 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Total esperado</span>
                  <span className="font-semibold text-foreground tabular-nums">
                    {formatCurrency(reconciliationTotals.expectedAmount)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Total contado</span>
                  <span className="font-semibold text-foreground tabular-nums">
                    {formatCurrency(reconciliationTotals.countedAmount)}
                  </span>
                </div>
                <div className="flex items-center justify-between pt-2 border-t">
                  <span className="font-medium text-foreground">Diferencia global</span>
                  <Badge
                    variant={
                      reconciliationTotals.differenceAmount === 0
                        ? 'success'
                        : reconciliationTotals.differenceAmount < 0
                        ? 'destructive'
                        : 'warning'
                    }
                  >
                    {formatCurrency(reconciliationTotals.differenceAmount)}
                  </Badge>
                </div>
                {reconciliationObservations.trim() ? (
                  <div className="pt-3 border-t mt-2">
                    <p className="text-xs font-medium text-muted-foreground mb-1">
                      Observaciones
                    </p>
                    <p className="text-sm text-foreground">{reconciliationObservations}</p>
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}

          <DialogFooter className="sticky bottom-0 z-10 -mx-6 -mb-6 border-t bg-popover px-6 py-4">
            <Button
              type="button"
              variant="outline"
              onClick={() => setCloseConfirmDialogOpen(false)}
              disabled={isSubmitting}
            >
              Cancelar
            </Button>
            <Button type="button" onClick={handleConfirmCloseDrawer} disabled={isSubmitting}>
              {isSubmitting ? (
                <>
                  <Loader className="h-4 w-4 text-current" />
                  Cerrando...
                </>
              ) : (
                'Confirmar cierre de caja'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={startTurnDialogOpen} onOpenChange={setStartTurnDialogOpen}>
        <DialogContent className="sm:max-w-md" onPointerDownOutside={(event) => event.preventDefault()} onEscapeKeyDown={(event) => event.preventDefault()}>
          <DialogHeader>
            <DialogTitle>Iniciar turno de cajero</DialogTitle>
            <DialogDescription>
              Elige una caja física con apertura abierta y sin turno activo, y declara el efectivo
              que encuentras. El turno no cierra la caja física.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            {isTurnStartOptionsLoading ? (
              <p className="text-xs text-muted-foreground">Consultando cajas disponibles...</p>
            ) : turnStartOptionsError ? (
              <div className="rounded-2xl border border-destructive/40 bg-destructive/5 p-4 text-sm">
                <p className="text-xs font-medium text-destructive">
                  No se pudieron consultar las cajas disponibles.
                </p>
                <p className="mt-1 text-xs text-muted-foreground">{turnStartOptionsError}</p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="mt-2"
                  disabled={isTurnStartOptionsLoading}
                  onClick={() => void loadTurnStartOptions()}
                >
                  Reintentar
                </Button>
              </div>
            ) : turnStartOptions.length === 0 ? (
              <div className="rounded-2xl border p-4 text-sm">
                <p className="font-medium text-foreground">No hay cajas disponibles</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Para iniciar un turno necesitas una caja física con apertura abierta y sin turno
                  activo. Abre una caja primero o espera a que finalice el turno en curso.
                </p>
              </div>
            ) : (
              <>
                <div className="space-y-2">
                  <label
                    htmlFor="startTurnCajaFisica"
                    className="text-xs font-medium text-foreground"
                  >
                    Caja física
                  </label>
                  <Select
                    value={selectedTurnStartOptionId}
                    onValueChange={setSelectedTurnStartOptionId}
                  >
                    <SelectTrigger id="startTurnCajaFisica">
                      <SelectValue placeholder="Selecciona una caja física" />
                    </SelectTrigger>
                    <SelectContent>
                      {turnStartOptions.map((option) => (
                        <SelectItem key={option.aperturaCajaId} value={option.aperturaCajaId}>
                          {option.caja.nombre} · {option.caja.codigo}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {selectedTurnStartOption ? (
                  <>
                    <div className="space-y-1.5 rounded-lg border bg-muted/20 p-3 text-xs">
                      <p className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-foreground">
                          {selectedTurnStartOption.caja.nombre} · {selectedTurnStartOption.caja.codigo}
                        </span>
                        <Badge variant="success">ABIERTA</Badge>
                      </p>
                      <p className="text-muted-foreground">
                        {selectedTurnStartOption.sucursal.nombre} · abierta el{' '}
                        {formatDateTimeDisplay(selectedTurnStartOption.fechaApertura).date}
                      </p>
                      {selectedTurnStartOption.turnoAnterior == null ? (
                        <p className="text-muted-foreground">Sin turno anterior en esta apertura.</p>
                      ) : selectedTurnStartOption.turnoAnterior.estado ===
                        'PENDIENTE_VALIDACION' ? (
                        <p className="text-muted-foreground">
                          <span className="font-medium text-foreground">
                            Turno anterior pendiente:
                          </span>{' '}
                          {selectedTurnStartOption.turnoAnterior.montoEntregado != null
                            ? `declaró ${formatCurrency(
                                selectedTurnStartOption.turnoAnterior.montoEntregado,
                              )} al finalizar.`
                            : 'no declaró el efectivo que dejó en la caja.'}{' '}
                          Si tu conteo difiere, las observaciones son obligatorias. Esta comparación
                          no valida ni libera el turno anterior.
                        </p>
                      ) : (
                        <p className="text-muted-foreground">
                          Turno anterior ya validado: tu declaración no se compara como entrega del
                          cajero anterior.
                        </p>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="startTurnMontoRecibido"
                        className="text-xs font-medium text-foreground"
                      >
                        Efectivo encontrado al iniciar (obligatorio)
                      </label>
                      <Input
                        id="startTurnMontoRecibido"
                        type="number"
                        min="0"
                        step="0.01"
                        required
                        value={startTurnMontoRecibido}
                        onChange={(event) => setStartTurnMontoRecibido(event.target.value)}
                      />
                      <p className="text-xs text-muted-foreground">
                        Efectivo que cuentas tú; no es una entrega física entre cajeros.
                      </p>
                    </div>

                    <div className="space-y-2">
                      <label
                        htmlFor="startTurnObservaciones"
                        className="text-xs font-medium text-foreground"
                      >
                        {startTurnIncomingRule.requiereObservaciones
                          ? 'Observaciones (obligatorias: el monto difiere)'
                          : 'Observaciones (opcional)'}
                      </label>
                      <Textarea
                        id="startTurnObservaciones"
                        maxLength={255}
                        value={startTurnObservaciones}
                        onChange={(event) => setStartTurnObservaciones(event.target.value)}
                      />
                      {startTurnIncomingRule.requiereObservaciones ? (
                        <p className="text-xs text-amber-600 dark:text-amber-400">
                          {startTurnIncomingRule.diferencia != null
                            ? `Diferencia con el turno anterior: ${formatCurrency(
                                startTurnIncomingRule.diferencia,
                              )}. `
                            : ''}
                          Registra observaciones que expliquen la diferencia para poder iniciar el
                          turno.
                        </p>
                      ) : null}
                    </div>
                  </>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Selecciona una caja física para ver su apertura y el contexto del turno anterior.
                  </p>
                )}
              </>
            )}
          </div>

          <DialogFooter className="sticky bottom-0 z-10 -mx-6 -mb-6 border-t bg-popover px-6 py-4">
            <Button
              type="button"
              variant="outline"
              onClick={() => setStartTurnDialogOpen(false)}
              disabled={isSubmitting}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="success"
              onClick={() => void handleStartTurn()}
              disabled={isSubmitting || !selectedTurnStartOption}
            >
              {isSubmitting ? (
                <>
                  <Loader className="h-4 w-4 text-current" />
                  Iniciando...
                </>
              ) : (
                'Iniciar turno'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={finalizeTurnDialogOpen} onOpenChange={setFinalizeTurnDialogOpen}>
        <DialogContent className="overflow-hidden sm:max-w-md" onPointerDownOutside={(event) => event.preventDefault()} onEscapeKeyDown={(event) => event.preventDefault()}>
          <DialogHeader className="shrink-0">
            <DialogTitle>
              {finalizeTurnExcepcional ? 'Finalizar turno (excepcional)' : 'Finalizar turno de cajero'}
            </DialogTitle>
            <DialogDescription>
              {finalizeTurnExcepcional
                ? 'Registra el motivo y, si corresponde, el efectivo contado. El turno quedará pendiente de validación.'
                : 'El turno quedará pendiente de validación por un supervisor.'}
            </DialogDescription>
          </DialogHeader>

          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
            <div className="space-y-1 rounded-2xl border p-3 text-sm">
              <p className="text-xs text-muted-foreground">Cajero</p>
              <p className="font-medium text-foreground">
                {getTurnUserName((finalizeTurnTarget ?? activeTurn)?.usuario)}
              </p>
              {(finalizeTurnTarget ?? activeTurn)?.montoRecibido != null ? (
                <p className="text-xs text-muted-foreground">
                  {CASH_TURN_AMOUNT_LABELS.declaradoAlIniciar}:{' '}
                  {formatCurrency((finalizeTurnTarget ?? activeTurn)?.montoRecibido ?? 0)}
                </p>
              ) : null}
              {(finalizeTurnTarget ?? activeTurn)?.expectedCash != null ? (
                <p className="text-xs text-muted-foreground">
                  Efectivo esperado del turno:{' '}
                  {formatCurrency((finalizeTurnTarget ?? activeTurn)?.expectedCash ?? 0)}
                </p>
              ) : null}
              {(finalizeTurnTarget ?? activeTurn)?.diferenciaRelevo != null ? (
                <p className="text-xs text-muted-foreground">
                  {CASH_TURN_AMOUNT_LABELS.diferenciaConTurnoAnterior}:{' '}
                  {formatCurrency((finalizeTurnTarget ?? activeTurn)?.diferenciaRelevo ?? 0)}
                </p>
              ) : null}
            </div>

            {finalizeTurnExcepcional ? (
              <>
                <div className="space-y-1.5">
                  <label
                    htmlFor="finalizeTurnMotivo"
                    className="text-xs font-medium text-foreground"
                  >
                    Motivo de la finalización excepcional (obligatorio)
                  </label>
                  <Textarea
                    id="finalizeTurnMotivo"
                    maxLength={255}
                    rows={2}
                    className="min-h-16"
                    value={finalizeTurnMotivo}
                    onChange={(event) => setFinalizeTurnMotivo(event.target.value)}
                  />
                  <p className="text-xs text-muted-foreground">
                    Indica por qué se finaliza el turno sin la declaración del cajero.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="finalizeTurnMontoContado"
                    className="text-xs font-medium text-foreground"
                  >
                    Efectivo contado por el responsable (opcional)
                  </label>
                  <Input
                    id="finalizeTurnMontoContado"
                    type="number"
                    min="0"
                    step="0.01"
                    value={finalizeTurnMontoContado}
                    onChange={(event) => setFinalizeTurnMontoContado(event.target.value)}
                  />
                  <p className="text-xs text-muted-foreground">
                    Conteo independiente de la declaración del cajero.
                  </p>
                </div>
              </>
            ) : (
              <div className="space-y-1.5">
                <label
                  htmlFor="finalizeTurnMontoEntregado"
                  className="text-xs font-medium text-foreground"
                >
                  {CASH_TURN_AMOUNT_LABELS.declaradoAlFinalizar} (obligatorio)
                </label>
                <Input
                  id="finalizeTurnMontoEntregado"
                  type="number"
                  min="0"
                  step="0.01"
                  required
                  value={finalizeTurnMontoEntregado}
                  onChange={(event) => setFinalizeTurnMontoEntregado(event.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  Efectivo que declaras que queda en la caja al cerrar tu turno.
                </p>
              </div>
            )}

            <div className="space-y-1.5">
              <label
                htmlFor="finalizeTurnObservaciones"
                className="text-xs font-medium text-foreground"
              >
                Observaciones (opcional)
              </label>
              <Textarea
                id="finalizeTurnObservaciones"
                maxLength={255}
                rows={2}
                className="min-h-16"
                value={finalizeTurnObservaciones}
                onChange={(event) => setFinalizeTurnObservaciones(event.target.value)}
              />
            </div>
          </div>

          <DialogFooter className="shrink-0 border-t pt-4">
            <Button
              type="button"
              variant="outline"
              onClick={() => setFinalizeTurnDialogOpen(false)}
              disabled={isSubmitting}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={() => void handleFinalizeTurn()}
              disabled={isSubmitting}
            >
              {isSubmitting ? (
                <>
                  <Loader className="h-4 w-4 text-current" />
                  Finalizando...
                </>
              ) : finalizeTurnExcepcional ? (
                'Finalizar excepcionalmente'
              ) : (
                'Finalizar turno'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={digitalSummaryDialogOpen} onOpenChange={setDigitalSummaryDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Resumen digital del turno</DialogTitle>
            <DialogDescription>
              Resumen informativo de las ventas con medios de pago digitales registradas en el turno.
              No incluye efectivo, no forma parte del efectivo esperado ni del conteo físico, y no
              puede ser modificado ni conciliado por el cajero.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            {digitalSummary && digitalSummary.alCierre.length > 0 ? (
              <div className="space-y-2 overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Método de pago</TableHead>
                      <TableHead className="text-right">Operaciones</TableHead>
                      <TableHead className="text-right">Monto al cierre</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {digitalSummary.alCierre.map((row) => (
                      <TableRow key={row.formaPagoId}>
                        <TableCell className="text-xs">{row.nombreFormaPago}</TableCell>
                        <TableCell className="text-right text-xs">{row.operaciones}</TableCell>
                        <TableCell className="text-right text-xs">
                          {formatCurrency(row.monto)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <div className="flex items-center justify-between rounded-2xl border p-3 text-sm">
                  <span className="text-muted-foreground">Total digital al cierre</span>
                  <span className="font-semibold text-foreground">
                    {formatCurrency(digitalSummary.totalAlCierre)}
                  </span>
                </div>
                {digitalSummary.ajustes.length > 0 ? (
                  <div className="space-y-1 text-xs text-muted-foreground">
                    <p>
                      Ajustes posteriores:{' '}
                      <span className="font-medium text-foreground">
                        {formatCurrency(digitalSummary.totalAjustes)}
                      </span>
                    </p>
                    <p>
                      Total vigente: {formatCurrency(digitalSummary.totalActual)}
                    </p>
                  </div>
                ) : null}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                No se registraron ventas con medios de pago digitales en este turno.
              </p>
            )}
          </div>

          <DialogFooter className="sticky bottom-0 z-10 -mx-6 -mb-6 border-t bg-popover px-6 py-4">
            <Button type="button" onClick={() => setDigitalSummaryDialogOpen(false)}>
              Entendido
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={validateTurnDialogOpen} onOpenChange={setValidateTurnDialogOpen}>
        <DialogContent className="sm:max-w-md" onPointerDownOutside={(event) => event.preventDefault()} onEscapeKeyDown={(event) => event.preventDefault()}>
          <DialogHeader>
            <DialogTitle>Validar turno de cajero</DialogTitle>
            <DialogDescription>
              La validación marca el turno como finalizado. No cierra la apertura física de la caja.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-1 rounded-2xl border p-4 text-sm">
              <p className="text-xs text-muted-foreground">Cajero</p>
              <p className="font-medium text-foreground">{getTurnUserName(validateTurnTarget?.usuario)}</p>
              {validateTurnTarget?.apertura?.caja.sucursal ? (
                <p className="text-xs text-muted-foreground">
                  Sucursal: {validateTurnTarget.apertura.caja.sucursal.nombre}
                </p>
              ) : null}
              {validateTurnTarget?.apertura?.caja.codigo ? (
                <p className="text-xs text-muted-foreground">
                  Caja: {validateTurnTarget.apertura.caja.codigo}
                </p>
              ) : null}
              {validateTurnTarget?.fechaFin ? (
                <p className="text-xs text-muted-foreground">
                  Fin del turno: {formatDateTimeDisplay(validateTurnTarget.fechaFin).date}{' '}
                  {formatDateTimeDisplay(validateTurnTarget.fechaFin).time}
                </p>
              ) : null}
              {validateTurnTarget?.finalizadoPorId ? (
                <p className="text-xs text-muted-foreground">
                  Finalizado por: {getTurnUserName(validateTurnTarget.finalizadoPor)}
                  {validateTurnTarget.finalizacionExcepcional
                    ? ` (excepcional${
                        validateTurnTarget.montoContadoFinalizacion != null
                          ? `, conteo del responsable: ${formatCurrency(validateTurnTarget.montoContadoFinalizacion)}`
                          : ''
                      }${
                        validateTurnTarget.motivoFinalizacionExcepcional
                          ? ` · motivo: ${validateTurnTarget.motivoFinalizacionExcepcional}`
                          : ''
                      })`
                    : ''}
                </p>
              ) : null}
              {validateTurnTarget?.montoRecibido != null ? (
                <p className="text-xs text-muted-foreground">
                  {CASH_TURN_AMOUNT_LABELS.declaradoAlIniciar}:{' '}
                  {formatCurrency(validateTurnTarget.montoRecibido)}
                </p>
              ) : null}
              {validateTurnTarget?.montoEntregado != null ? (
                <p className="text-xs text-muted-foreground">
                  {CASH_TURN_AMOUNT_LABELS.declaradoAlFinalizar}:{' '}
                  {formatCurrency(validateTurnTarget.montoEntregado)}
                </p>
              ) : null}
              {validateTurnTarget?.expectedCash != null ? (
                <p className="text-xs text-muted-foreground">
                  Efectivo esperado del turno: {formatCurrency(validateTurnTarget.expectedCash)}
                </p>
              ) : null}
              {validateTurnTarget?.diferenciaRelevo != null ? (
                <p className="text-xs text-muted-foreground">
                  {CASH_TURN_AMOUNT_LABELS.diferenciaConTurnoAnterior}:{' '}
                  {formatCurrency(validateTurnTarget.diferenciaRelevo)}
                </p>
              ) : null}
              {validateTurnTarget?.montoValidado != null ? (
                <p className="text-xs text-muted-foreground">
                  Monto validado: {formatCurrency(validateTurnTarget.montoValidado)}
                  {validateTurnTarget.diferenciaValidacion != null
                    ? ` · diferencia vs. esperado: ${formatCurrency(validateTurnTarget.diferenciaValidacion)}`
                    : ''}
                </p>
              ) : null}
              {validateTurnTarget?.observaciones ? (
                <p className="text-xs text-muted-foreground">
                  Observaciones del turno: {validateTurnTarget.observaciones}
                </p>
              ) : null}
            </div>

            <div className="space-y-2">
              <label
                htmlFor="validateTurnMontoValidado"
                className="text-xs font-medium text-foreground"
              >
                Monto contado / validado (obligatorio)
              </label>
              <Input
                id="validateTurnMontoValidado"
                type="number"
                min="0"
                step="0.01"
                required
                value={validateTurnMontoValidado}
                onChange={(event) => setValidateTurnMontoValidado(event.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                Efectivo que cuentas al validar. Es obligatorio y se conserva aparte; no
                reemplaza las declaraciones del cajero saliente ni del entrante.
              </p>
            </div>

            <div className="space-y-2">
              <label
                htmlFor="validateTurnObservaciones"
                className="text-xs font-medium text-foreground"
              >
                Observaciones de validación (opcional)
              </label>
              <Textarea
                id="validateTurnObservaciones"
                maxLength={255}
                value={validateTurnObservaciones}
                onChange={(event) => setValidateTurnObservaciones(event.target.value)}
              />
            </div>
          </div>

          <DialogFooter className="sticky bottom-0 z-10 -mx-6 -mb-6 border-t bg-popover px-6 py-4">
            <Button
              type="button"
              variant="outline"
              onClick={() => setValidateTurnDialogOpen(false)}
              disabled={isSubmitting}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={() => void handleValidateTurn()}
              disabled={isSubmitting || validateTurnMontoValidado.trim() === ''}
            >
              {isSubmitting ? (
                <>
                  <Loader className="h-4 w-4 text-current" />
                  Validando...
                </>
              ) : (
                'Validar turno'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={cashCountDialogOpen} onOpenChange={setCashCountDialogOpen}>
        <DialogContent className="sm:max-w-md" onPointerDownOutside={(event) => event.preventDefault()} onEscapeKeyDown={(event) => event.preventDefault()}>
          <DialogHeader>
            <DialogTitle>Arqueo de efectivo</DialogTitle>
            <DialogDescription>
              Registra el conteo físico de efectivo durante el turno. No cierra la caja.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={cashCountForm.handleSubmit(handleCreateCashCount)} className="space-y-4">
            <input type="hidden" {...cashCountForm.register('openingId')} />
            <div className="space-y-2 rounded-lg border bg-muted/20 p-3 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Esperado</span>
                <span className="font-medium text-foreground">
                  {formatCurrency(expectedCashAmountForCount)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Diferencia</span>
                <Badge variant={cashCountDifferenceAmount === 0 ? 'success' : 'warning'}>
                  {formatCurrency(cashCountDifferenceAmount)}
                </Badge>
              </div>
            </div>

            <div className="space-y-2">
              <label htmlFor="countedCashAmount" className="text-xs font-medium text-foreground">
                Contado (efectivo)
              </label>
              <Input
                id="countedCashAmount"
                type="number"
                step="0.01"
                {...cashCountForm.register('countedCashAmount', { valueAsNumber: true })}
              />
              {cashCountForm.formState.errors.countedCashAmount ? (
                <p className="text-xs text-destructive">
                  {cashCountForm.formState.errors.countedCashAmount.message}
                </p>
              ) : null}
            </div>

            {cashCountDifferenceAmount !== 0 ? (
              <div className="space-y-2">
                <label htmlFor="cashCountObservations" className="text-xs font-medium text-foreground">
                  Observaciones del cajero (obligatorio)
                </label>
                <Textarea
                  id="cashCountObservations"
                  placeholder="Explica la diferencia encontrada."
                  {...cashCountForm.register('observations')}
                />
                {watchedCashCountObservations?.trim() ? null : (
                  <p className="text-xs text-destructive">
                    Las observaciones son obligatorias cuando existe diferencia.
                  </p>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                <label htmlFor="cashCountObservations" className="text-xs font-medium text-foreground">
                  Observaciones (opcional)
                </label>
                <Textarea
                  id="cashCountObservations"
                  placeholder="Agrega observaciones si es necesario."
                  {...cashCountForm.register('observations')}
                />
              </div>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setCashCountDialogOpen(false)}
                disabled={isSubmitting}
              >
                Cancelar
              </Button>
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting ? (
                  <>
                    <Loader className="h-4 w-4 text-current" />
                    Guardando...
                  </>
                ) : (
                  'Registrar arqueo'
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Create Cash Movement Dialog */}
      <SidePanel
        open={createMovementDialogOpen}
        onOpenChange={(open) => {
          setCreateMovementDialogOpen(open)
          if (!open) {
            createMovementForm.reset({
              ...createMovementForm.getValues(),
              paymentMethodId:
                movementPaymentMethods.find((m) => m.code === 'EFECTIVO')?.id ?? '',
              amount: 0,
              concept: '',
              reference: '',
            })
          } else {
            const defaultMethodId =
              createMovementForm.getValues().paymentMethodId ||
              movementPaymentMethods.find((m) => m.code === 'EFECTIVO')?.id ||
              ''
            if (defaultMethodId && !createMovementForm.getValues().paymentMethodId) {
              createMovementForm.setValue('paymentMethodId', defaultMethodId, {
                shouldDirty: false,
                shouldValidate: false,
              })
            }
          }
        }}
      >
        <SidePanelContent className="p-0" onPointerDownOutside={(event) => event.preventDefault()} onEscapeKeyDown={(event) => event.preventDefault()}>
          <form
            onSubmit={createMovementForm.handleSubmit(handleCreateMovement)}
            className="flex h-full flex-col"
          >
            <div className="flex items-start justify-between gap-4 border-b bg-popover px-6 py-4">
              <div className="space-y-1">
                <p className="text-base font-semibold text-foreground">Registrar movimiento</p>
                <p className="text-sm text-muted-foreground">
                  {isMovementIngreso
                    ? movementSelectedPaymentMethod
                      ? `Ingreso en ${movementSelectedPaymentMethod.name}.`
                      : 'Ingreso de dinero.'
                    : movementSelectedPaymentMethod
                      ? `Egreso desde ${movementSelectedPaymentMethod.name}.`
                      : 'Egreso de dinero.'}
                </p>
              </div>
              <SidePanelClose asChild>
                <Button type="button" variant="ghost" size="icon" className="h-9 w-9">
                  <X className="h-4 w-4" />
                  <span className="sr-only">Cerrar</span>
                </Button>
              </SidePanelClose>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-4">
              <div className="grid gap-4">
                <div className="rounded-2xl border p-4">
                  <p className="text-xs text-muted-foreground">Caja</p>
                  <p className="mt-1 font-medium text-foreground">{summaryDrawer?.name ?? '—'}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{summaryDrawer?.code ?? '—'}</p>
                  {summaryDrawer?.branchName ? (
                    <p className="mt-1 text-xs text-muted-foreground">{summaryDrawer.branchName}</p>
                  ) : null}
                </div>

                <div className="rounded-2xl border p-4">
                  <p className="text-xs font-medium text-foreground">Tipo</p>
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <Button
                      type="button"
                      variant={isMovementIngreso ? 'primary' : 'outline'}
                      onClick={() =>
                        createMovementForm.setValue('type', 'INGRESO', {
                          shouldValidate: true,
                          shouldDirty: true,
                        })
                      }
                      className={isMovementIngreso ? 'bg-emerald-600 hover:bg-emerald-600/90' : undefined}
                    >
                      Ingreso
                    </Button>
                    <Button
                      type="button"
                      variant={!isMovementIngreso ? 'primary' : 'outline'}
                      onClick={() =>
                        createMovementForm.setValue('type', 'EGRESO', {
                          shouldValidate: true,
                          shouldDirty: true,
                        })
                      }
                      className={!isMovementIngreso ? 'bg-rose-600 hover:bg-rose-600/90' : undefined}
                    >
                      Egreso
                    </Button>
                  </div>
                </div>

                {isMovementIngreso ? (
                  <div className="grid gap-4 rounded-2xl border p-4 md:grid-cols-2">
                    <div className="space-y-1 rounded-xl bg-muted/30 p-3">
                      <p className="text-xs text-muted-foreground">Saldo disponible</p>
                      <p className="text-lg font-semibold text-foreground">
                        {formatCurrency(availableBalanceForMovement)}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {movementSelectedPaymentMethod?.name ?? 'Medio'}
                      </p>
                    </div>
                    <div className="space-y-1 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/20 p-3 ring-1 ring-emerald-200/60 dark:ring-emerald-900/50">
                      <p className="text-xs text-muted-foreground">Monto a ingresar</p>
                      <p className="text-lg font-semibold text-emerald-700 dark:text-emerald-300">
                        {formatCurrency(Math.max(0, watchedMovementAmount))}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {watchedMovementAmount > 0 ? 'Monto declarado' : 'Aún no se define'}
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="grid gap-4 rounded-2xl border p-4 md:grid-cols-3">
                    <div className="space-y-1 rounded-xl bg-muted/30 p-3">
                      <p className="text-xs text-muted-foreground">Saldo disponible</p>
                      <p className="text-lg font-semibold text-foreground">
                        {formatCurrency(availableBalanceForMovement)}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {movementSelectedPaymentMethod?.name ?? 'Medio'}
                      </p>
                    </div>
                    <div className="space-y-1 rounded-xl bg-rose-50/60 dark:bg-rose-950/20 p-3 ring-1 ring-rose-200/60 dark:ring-rose-900/50">
                      <p className="text-xs text-muted-foreground">Monto a retirar</p>
                      <p className="text-lg font-semibold text-rose-700 dark:text-rose-300">
                        {formatCurrency(Math.max(0, watchedMovementAmount))}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {watchedMovementAmount > 0 ? 'Monto declarado' : 'Aún no se define'}
                      </p>
                    </div>
                    <div
                      className="space-y-1 rounded-xl p-3"
                      style={
                        movementMissing > 0
                          ? { background: 'rgba(239, 68, 68, 0.10)' }
                          : { background: 'rgba(16, 185, 129, 0.10)' }
                      }
                    >
                      <p className="text-xs text-muted-foreground">Saldo resultante</p>
                      <p
                        className="text-lg font-semibold"
                        style={{
                          color:
                            availableBalanceForMovement - watchedMovementAmount < 0
                              ? '#dc2626'
                              : '#047857',
                        }}
                      >
                        {formatCurrency(
                          Math.max(0, availableBalanceForMovement) -
                            Math.max(0, watchedMovementAmount),
                        )}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {movementMissing > 0
                          ? `Falta ${formatCurrency(movementMissing)} · Saldo insuficiente`
                          : 'Fondos OK'}
                      </p>
                    </div>
                  </div>
                )}

                <div className="grid gap-4 rounded-2xl border p-4 md:grid-cols-2">
                  <div className="md:col-span-2">
                    <Controller
                      control={createMovementForm.control}
                      name="paymentMethodId"
                      render={({ field, fieldState }) => (
                        <PaymentMethodButtons
                          label="Medio de dinero"
                          methods={movementPaymentMethods}
                          value={field.value}
                          onChange={field.onChange}
                          disabled={isSubmitting}
                          error={fieldState.error?.message}
                        />
                      )}
                    />
                  </div>

                  <div className="space-y-2">
                    <label htmlFor="amount" className="text-xs font-medium text-foreground">
                      Monto
                    </label>
                    <Input
                      id="amount"
                      type="number"
                      step="0.01"
                      {...createMovementForm.register('amount', {
                        valueAsNumber: true,
                      })}
                    />
                    {createMovementForm.formState.errors.amount ? (
                      <p className="text-xs text-destructive">
                        {createMovementForm.formState.errors.amount.message}
                      </p>
                    ) : null}
                  </div>

                  <div className="space-y-2">
                    <label htmlFor="reference" className="text-xs font-medium text-foreground">
                      Referencia (opcional)
                    </label>
                    <Input
                      id="reference"
                      placeholder="Número de factura o referencia..."
                      {...createMovementForm.register('reference')}
                    />
                  </div>

                  <div className="space-y-2 md:col-span-2">
                    <label htmlFor="concept" className="text-xs font-medium text-foreground">
                      Concepto
                    </label>
                    <Input
                      id="concept"
                      placeholder={
                        isMovementIngreso
                          ? 'Ej: Fondo adicional, ingreso por vuelto...'
                          : 'Ej: Pago de servicios, retiro, gasto de papelería...'
                      }
                      {...createMovementForm.register('concept')}
                    />
                    {createMovementForm.formState.errors.concept ? (
                      <p className="text-xs text-destructive">
                        {createMovementForm.formState.errors.concept.message}
                      </p>
                    ) : null}
                  </div>
                </div>
              </div>
            </div>

            <div className="border-t bg-popover px-6 py-4">
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setCreateMovementDialogOpen(false)}
                  disabled={isSubmitting}
                >
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  disabled={isSubmitting || movementMissing > 0 || !watchedMovementPaymentMethodId}
                  title={
                    movementMissing > 0
                      ? `Falta ${formatCurrency(movementMissing)} en ${movementSelectedPaymentMethod?.name ?? 'el medio'} para cubrir el egreso.`
                      : !watchedMovementPaymentMethodId
                        ? 'Selecciona un medio de dinero.'
                        : 'Registrar movimiento'
                  }
                >
                  {isSubmitting ? (
                    <>
                      <Loader className="mr-2 h-4 w-4 text-current" />
                      Guardando...
                    </>
                  ) : (
                    'Registrar movimiento'
                  )}
                </Button>
              </div>
            </div>
          </form>
        </SidePanelContent>
      </SidePanel>
    </div>
  )
}
