import { zodResolver } from '@hookform/resolvers/zod'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Controller, useFieldArray, useForm, useWatch, type UseFormReturn } from 'react-hook-form'
import { z } from 'zod'
import {
  ArrowLeftRight,
  ArrowLeft,
  ArrowRight,
  AlertTriangle,
  BadgeCheck,
  Ban,
  Banknote,
  Building2,
  CreditCard,
  FileText,
  FileMinus2,
  Landmark,
  Loader2,
  Minus,
  Percent,
  Plus,
  ReceiptText,
  Search,
  ShoppingBasket,
  ShoppingCart,
  Smartphone,
  Wallet,
  Trash2,
  MoreVertical,
  History,
  ClipboardList,
  UserPlus,
  UserRound,
  X,
  MessageSquarePlus,
  Zap,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
} from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Loader } from '@/components/ui/loader'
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
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { getMethodVariant, labelForMethodCode } from '@/lib/payment-methods'
import { ReceiptDialog } from '@/components/sales/ReceiptDialog'
import { SaleDetailsDialog } from '@/components/sales/SaleDetailsDialog'
import { SaleExchangeDialog } from '@/components/sales/SaleExchangeDialog'
import { PendingSaleExchangesCard } from '@/components/sales/PendingSaleExchangesCard'
import { useAuth } from '@/hooks/useAuth'
import type { AuthRole } from '@/types/auth'

const DISCOUNT_ROLE_CAP: Readonly<Partial<Record<AuthRole, number>>> = {
  CAJERO: 10,
  CAJERO_BOTICA: 10,
  CAJERO_ST: 10,
  SUPERVISOR: 20,
  SUPERVISOR_BOTICA: 20,
  SUPERVISOR_ST: 20,
}

type DiscountCapResult =
  | { admin: false; cap: number }
  | { admin: true; cap: null }

function resolveDiscountCapForRoles(userRoles: AuthRole[]): DiscountCapResult {
  if (!userRoles.length) return { admin: false, cap: 0 }
  const adminRoles: ReadonlySet<AuthRole> = new Set<AuthRole>([
    'ADMIN_POS',
    'ADMIN',
    'ADMIN_EMPRESA',
    'ADMIN_BOTICA',
    'ADMIN_SERVICIO_TECNICO',
  ])
  if (userRoles.some((role) => adminRoles.has(role))) {
    return { admin: true, cap: null }
  }
  let cap = 0
  for (const role of userRoles) {
    const candidate = DISCOUNT_ROLE_CAP[role] ?? null
    if (candidate !== null && candidate > cap) cap = candidate
  }
  return { admin: false, cap }
}

function validateLineDiscountPercent(params: {
  grossAmount: number
  discountAmount: number
  cap: DiscountCapResult
}): { valid: boolean; appliedPercent: number; message?: string } {
  const grossAmount = Number.isFinite(params.grossAmount) ? params.grossAmount : 0
  const discountAmount = Number.isFinite(params.discountAmount) ? params.discountAmount : 0
  if (discountAmount <= 0 || grossAmount <= 0) {
    return { valid: true, appliedPercent: 0 }
  }
  const appliedPercent = Number(((discountAmount / grossAmount) * 100).toFixed(4))
  if (params.cap.admin) {
    return { valid: true, appliedPercent }
  }
  const cap = params.cap.cap ?? 0
  if (appliedPercent - cap > 1e-4) {
    return {
      valid: false,
      appliedPercent,
      message: `El descuento aplicado (${appliedPercent.toFixed(2)}%) excede el límite máximo permitido para tu rol (${cap.toFixed(2)}%).`,
    }
  }
  return { valid: true, appliedPercent }
}

function percentToDiscountAmount(params: { percent: number; grossAmount: number }): number {
  const percent = Number.isFinite(params.percent) ? params.percent : 0
  const gross = Number.isFinite(params.grossAmount) ? params.grossAmount : 0
  const clamped = Math.max(0, Math.min(100, percent))
  if (!gross || !clamped) return 0
  return Number(((clamped * gross) / 100).toFixed(2))
}

function discountAmountToPercent(params: { discountAmount: number; grossAmount: number }): number {
  const discount = Number.isFinite(params.discountAmount) ? params.discountAmount : 0
  const gross = Number.isFinite(params.grossAmount) ? params.grossAmount : 0
  if (!gross || discount <= 0) return 0
  return Number(((discount / gross) * 100).toFixed(2))
}

function discountCapLabel(cap: DiscountCapResult): string {
  if (cap.admin) return 'Administrador · máximo 100%'
  const value = cap.cap ?? 0
  if (value <= 0) return 'Sin descuento permitido'
  if (value === 10) return 'Cajero · máximo 10%'
  if (value === 20) return 'Supervisor · máximo 20%'
  return `Rol · máximo ${value.toFixed(0)}%`
}

function saleSnapshotFromLookup(customer: CustomerLookupApiPeruPayload): SaleCustomerSnapshot | null {
  const apellidos = customer.apellidos ?? [customer.apellidoPaterno, customer.apellidoMaterno].filter(Boolean).join(' ')
  const nombre = customer.tipoDocumento === 'RUC'
    ? customer.razonSocial?.trim()
    : [customer.nombres, apellidos].filter(Boolean).join(' ').trim()
  if (!nombre) return null
  return {
    tipoDocumento: customer.tipoDocumento,
    numeroDocumento: customer.numeroDocumento,
    nombre,
    direccion: customer.direccion?.trim() || null,
  }
}

import { useHandleUnauthorized } from '@/hooks/useHandleUnauthorized'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { useNavigate } from 'react-router-dom'
import { paths } from '@/routes/paths'
import { ApiError, ApiNetworkError } from '@/services/apiClient'
import { cashierService } from '@/services/cashierService'
import { customersService } from '@/services/customersService'
import { salesService } from '@/services/salesService'
import {
  canCancelSaleWithRoles,
  canShowSaleCancelAction,
  isSaleCancellableStatus,
  resolveSaleCancelErrorMessage,
  resolveSaleCancelSubmit,
  SALE_CANCEL_REASON_MAX_LENGTH,
} from '@/lib/saleCancellation'
import { canExchangeSaleWithRoles, canShowSaleExchangeAction } from '@/lib/saleExchange'
import { CustomerFormDialog } from '@/components/customers/CustomerFormDialog'
import type { CustomerFormValues } from '@/components/customers/customerFormSchema'
import type { CustomerLookupResponse, CustomerLookupApiPeruPayload } from '@/types/customers'
import type { CreateSalePayload, SaleCustomerSnapshot, SaleReceiptResponse, SalesDashboardResponse } from '@/types/sales'
import { toast } from 'sonner'

const checkoutPaymentMethods = [
  {
    code: 'EFECTIVO', Icon: Banknote,
    selectedClass: 'border-emerald-600 bg-emerald-100 text-emerald-900 hover:bg-emerald-200 dark:border-emerald-400 dark:bg-emerald-950 dark:text-emerald-100 dark:hover:bg-emerald-900',
  },
  {
    code: 'YAPE', Icon: Smartphone,
    selectedClass: 'border-violet-600 bg-violet-100 text-violet-900 hover:bg-violet-200 dark:border-violet-400 dark:bg-violet-950 dark:text-violet-100 dark:hover:bg-violet-900',
  },
  {
    code: 'PLIN', Icon: Smartphone,
    selectedClass: 'border-teal-600 bg-teal-100 text-teal-900 hover:bg-teal-200 dark:border-teal-400 dark:bg-teal-950 dark:text-teal-100 dark:hover:bg-teal-900',
  },
  {
    code: 'TRANSFERENCIA', Icon: Landmark,
    selectedClass: 'border-blue-600 bg-blue-100 text-blue-900 hover:bg-blue-200 dark:border-blue-400 dark:bg-blue-950 dark:text-blue-100 dark:hover:bg-blue-900',
  },
  {
    code: 'TARJETA', Icon: CreditCard,
    selectedClass: 'border-slate-600 bg-slate-100 text-slate-900 hover:bg-slate-200 dark:border-slate-400 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800',
  },
] as const

const checkoutReceiptTypes = [
  { code: 'TICKET', label: 'Ticket', Icon: ReceiptText },
  { code: 'BOLETA', label: 'Boleta', Icon: ClipboardList },
  { code: 'FACTURA', label: 'Factura', Icon: FileText },
] as const

const saleCheckoutSchema = z.object({
  clienteId: z.string().optional(),
  tipoComprobante: z.enum(['TICKET', 'BOLETA', 'FACTURA']),
  observaciones: z.string().max(255, 'Máximo 255 caracteres.').optional(),
  payments: z
    .array(
      z.object({
        formaPagoId: z.union([z.string().uuid('Selecciona un medio de pago.'), z.literal('')]),
        monto: z.number().min(0, 'El monto no puede ser negativo.'),
        referenciaExterna: z.string().max(120, 'Máximo 120 caracteres.').optional(),
        observaciones: z.string().max(255, 'Máximo 255 caracteres.').optional(),
      }),
    )
    .superRefine((payments, ctx) => {
      payments.forEach((payment, index) => {
        if (payment.monto > 0 && !payment.formaPagoId) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Selecciona un medio de pago.', path: [index, 'formaPagoId'] })
        }
      })
    }),
})

type SaleCheckoutFormValues = z.infer<typeof saleCheckoutSchema>

function getCheckoutPaymentError(
  payments: SaleCheckoutFormValues['payments'],
  availableMethods: SalesDashboardResponse['options']['paymentMethods'],
  allowsCreditWithoutPayment: boolean,
  walletAmount = 0,
) {
  const activePayments = payments.filter((payment) => Number.isFinite(payment.monto) && payment.monto > 0)
  if (!activePayments.length && walletAmount <= 0) {
    return allowsCreditWithoutPayment ? null : 'Agrega un pago y selecciona su medio.'
  }

  const hasMissingMethod = activePayments.some(
    (payment) => !availableMethods.some((method) => method.id === payment.formaPagoId),
  )
  if (hasMissingMethod) {
    return 'Selecciona un medio para cada pago.'
  }

  return null
}

const _ventaRapidaBaseSchema = z.object({
  descripcion: z.string().trim().min(1, 'Agrega una descripción.').max(255, 'Máximo 255 caracteres.'),
  simboloUnidad: z.string().trim().min(1, 'Agrega un símbolo.').max(20, 'Máximo 20 caracteres.').default('u'),
  precioUnitario: z.coerce.number().positive('El precio debe ser mayor a 0.'),
  cantidad: z.coerce.number().int().positive('La cantidad debe ser mayor a 0.'),
  descuentoTotal: z.coerce.number().min(0, 'El descuento no puede ser negativo.').default(0),
})

type VentaRapidaFormInput = z.input<typeof _ventaRapidaBaseSchema>
type VentaRapidaFormValues = z.output<typeof _ventaRapidaBaseSchema>

const ventaRapidaSchema = _ventaRapidaBaseSchema.superRefine((value, ctx) => {
  const bruto = value.precioUnitario * value.cantidad
  if (value.descuentoTotal > bruto) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'El descuento no puede superar el subtotal de la línea.',
      path: ['descuentoTotal'],
    })
  }
})

type LocalCartPresentationOption = {
  id: string
  name: string
  salePrice: number
  factorToBase: number
}

type LocalCartItemProductoRegistrado = {
  tipoLinea: 'PRODUCTO_REGISTRADO'
  cartKey: string
  productId: string
  name: string
  sku: string
  unitSymbol: string
  presentationId: string | null
  presentationName: string | null
  presentationPrice: number | null
  presentationFactorToBase: number | null
  presentationOptions: LocalCartPresentationOption[]
  quantity: number
  discountTotal: number
  afectacionIgv: 'GRAVADO' | 'EXONERADO' | 'INAFECTO'
  porcentajeImpuesto: number
  availableUnits: number
  requiresPrescription: boolean
  isControlled: boolean
  coldChain: boolean
  suggestedLotCode: string
  suggestedLotExpiryDate: string | null
}

type LocalCartItemVentaRapida = {
  tipoLinea: 'VENTA_RAPIDA'
  cartKey: string
  descripcion: string
  simboloUnidad: string
  unitPrice: number
  quantity: number
  discountTotal: number
  afectacionIgv: 'GRAVADO' | 'EXONERADO' | 'INAFECTO'
  porcentajeImpuesto: number
}

type LocalCartItem = LocalCartItemProductoRegistrado | LocalCartItemVentaRapida

function isLocalCartProductoRegistrado(item: LocalCartItem): item is LocalCartItemProductoRegistrado {
  return item.tipoLinea === 'PRODUCTO_REGISTRADO'
}

function isLocalCartVentaRapida(item: LocalCartItem): item is LocalCartItemVentaRapida {
  return item.tipoLinea === 'VENTA_RAPIDA'
}

function makeProductoRegistradoCartKey(productId: string) {
  return `pr:${productId}`
}

function makeVentaRapidaCartKey(params: { descripcion: string; simboloUnidad: string; precioUnitario: number }) {
  const descripcion = params.descripcion.trim().toLowerCase()
  const simbolo = params.simboloUnidad.trim().toLowerCase()
  const precio = Number.isFinite(params.precioUnitario) ? params.precioUnitario : 0
  return `vr:${descripcion}|${simbolo}|${precio.toFixed(6)}`
}

const emptyCheckoutPayment: SaleCheckoutFormValues['payments'][number] = {
  formaPagoId: '',
  monto: 0,
  referenciaExterna: '',
  observaciones: '',
}

const defaultCheckoutFormValues: SaleCheckoutFormValues = {
  clienteId: 'SHOWROOM',
  tipoComprobante: 'TICKET',
  observaciones: '',
  payments: [emptyCheckoutPayment],
}

const VENTA_RAPIDA_UNIDADES_MEDIDA = [
  { codigo: 'UND', nombre: 'Unidad', simbolo: 'und' },
  { codigo: 'CAJ', nombre: 'Caja', simbolo: 'caj' },
  { codigo: 'BLI', nombre: 'Blíster', simbolo: 'blis' },
  { codigo: 'SOB', nombre: 'Sobre', simbolo: 'sob' },
  { codigo: 'FRA', nombre: 'Frasco', simbolo: 'fra' },
  { codigo: 'PAQ', nombre: 'Paquete', simbolo: 'paq' },
  { codigo: 'PACK', nombre: 'Pack', simbolo: 'pack' },
  { codigo: 'BOL', nombre: 'Bolsa', simbolo: 'bol' },
  { codigo: 'OTR', nombre: 'Otro', simbolo: 'otr' },
] as const

const VENTA_RAPIDA_DEFAULT_SIMBOLO = VENTA_RAPIDA_UNIDADES_MEDIDA[0].simbolo

function formatCurrency(value: number) {
  return new Intl.NumberFormat('es-PE', {
    style: 'currency',
    currency: 'PEN',
    minimumFractionDigits: 2,
  }).format(value)
}

function formatDate(value: string | null) {
  if (!value) {
    return 'Pendiente'
  }

  return new Intl.DateTimeFormat('es-PE', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(`${value}T00:00:00`))
}

function formatDateTime(value: string | null) {
  if (!value) {
    return 'Pendiente'
  }

  return new Intl.DateTimeFormat('es-PE', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value))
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

function FieldError({ message }: { message?: string }) {
  if (!message) {
    return null
  }

  return <p className="text-xs text-destructive">{message}</p>
}

function getSaleStatusVariant(status: SalesDashboardResponse['recentSales'][number]['status']) {
  if (status === 'COBRADA') return 'success'
  if (status === 'EMITIDA') return 'info'
  if (status === 'BORRADOR') return 'warning'
  return 'destructive'
}

function getPaymentVariant(
  method: SalesDashboardResponse['recentSales'][number]['paymentMethods'][number],
) {
  return getMethodVariant(method)
}

function clampQuantity(value: number, max: number) {
  if (!Number.isFinite(value)) {
    return 1
  }
  return Math.min(Math.max(1, Math.floor(value)), Math.max(1, Math.floor(max)))
}

function getCartItemMax(item: LocalCartItem) {
  if (isLocalCartVentaRapida(item)) {
    return 9999
  }
  const factor = item.presentationFactorToBase ?? null
  if (!factor || !Number.isFinite(factor) || factor <= 0) {
    return Math.max(0, Math.floor(item.availableUnits))
  }
  return Math.max(0, Math.floor(item.availableUnits / factor))
}

function getCartItemUnitPrice(item: LocalCartItem) {
  if (isLocalCartVentaRapida(item)) {
    return item.unitPrice
  }
  if (typeof item.presentationPrice === 'number') {
    return item.presentationPrice
  }
  return 0
}

function getCartItemReservedUnits(item: LocalCartItem) {
  if (isLocalCartVentaRapida(item)) {
    return item.quantity
  }
  const factor = item.presentationFactorToBase ?? null
  if (!factor || !Number.isFinite(factor) || factor <= 0) {
    return item.quantity
  }
  return item.quantity * factor
}

function getCartItemLineSubtotal(item: LocalCartItem) {
  return item.quantity * getCartItemUnitPrice(item) - item.discountTotal
}

function getCartItemTaxAmount(item: LocalCartItem) {
  if (item.afectacionIgv !== 'GRAVADO' || item.porcentajeImpuesto <= 0) return 0
  const finalAmount = getCartItemLineSubtotal(item)
  return Number((finalAmount * item.porcentajeImpuesto / (100 + item.porcentajeImpuesto)).toFixed(2))
}

function getStockVariant(product: SalesDashboardResponse['products'][number]) {
  if (product.availableUnits === 0) return 'destructive'
  if (product.availableUnits <= 20) return 'warning'
  return 'success'
}

type VentaRapidaFormHandle = UseFormReturn<VentaRapidaFormInput, any, VentaRapidaFormValues>

function VentaRapidaDiscountBlock(props: {
  form: VentaRapidaFormHandle
  cap: DiscountCapResult
}) {
  const { form, cap } = props
  const [unitPrice, quantity, discountAmount] = useWatch({
    control: form.control,
    name: ['precioUnitario', 'cantidad', 'descuentoTotal'],
  })
  const grossAmount = Number.isFinite(unitPrice) && Number.isFinite(quantity)
    ? Number((Number(unitPrice) * Number(quantity)).toFixed(2))
    : 0
  const currentPercent = discountAmountToPercent({
    discountAmount: Number(discountAmount),
    grossAmount,
  })
  const disabled = cap.admin === false && cap.cap <= 0
  const finalPercent = Number.isFinite(currentPercent) ? currentPercent : 0

  return (
    <div className="space-y-1.5 w-full">
      <div className="flex items-end justify-between gap-2">
        <div>
          <Label htmlFor="venta-rapida-descuento-total">Descuento en soles (opcional)</Label>
          <div className="mt-1.5">
            <Input
              id="venta-rapida-descuento-total"
              type="number"
              step="0.01"
              min={0}
              max={grossAmount}
              className="h-9"
              disabled={disabled}
              {...form.register('descuentoTotal', { valueAsNumber: true })}
            />
          </div>
          <FieldError message={form.formState.errors.descuentoTotal?.message} />
        </div>
        <div>
          <Label htmlFor="venta-rapida-descuento-percent">o Porcentaje</Label>
          <div className="mt-1.5 relative w-[160px]">
            <Input
              id="venta-rapida-descuento-percent"
              type="number"
              min={0}
              max={cap.admin ? 100 : cap.cap}
              step="0.01"
              defaultValue={finalPercent}
              disabled={disabled}
              onKeyDown={(event) => {
                if (event.key !== 'Enter') return
                const value = Number((event.currentTarget as HTMLInputElement).value)
                if (value < 0 || Number.isNaN(value)) return
                if (value > 100) return
                if (cap.admin === false && value - cap.cap > 1e-4) {
                  toast.error(
                    `El descuento máximo permitido para tu rol es ${cap.cap.toFixed(0)}%.`,
                  )
                  return
                }
                const nextAmount = percentToDiscountAmount({
                  percent: value,
                  grossAmount,
                })
                form.setValue('descuentoTotal', nextAmount, {
                  shouldDirty: true,
                  shouldTouch: true,
                })
              }}
              onChange={(event) => {
                const inputValue = Number(event.currentTarget.value)
                const percent = Number.isFinite(inputValue) ? inputValue : 0
                if (percent < 0 || Number.isNaN(percent)) return
                if (percent > 100) return
                if (cap.admin === false && percent - cap.cap > 1e-4) {
                  const safe = Math.min(percent, cap.cap)
                  if (safe !== percent) {
                    event.currentTarget.value = String(safe)
                  }
                }
                const clamped = cap.admin
                  ? Math.max(0, Math.min(100, percent))
                  : Math.max(0, Math.min(cap.cap, percent))
                const nextAmount = percentToDiscountAmount({
                  percent: clamped,
                  grossAmount,
                })
                form.setValue('descuentoTotal', nextAmount, {
                  shouldDirty: true,
                  shouldTouch: true,
                })
              }}
              className="h-9 pr-9 text-sm"
            />
            <div className="pointer-events-none absolute inset-y-0 right-2 flex items-center text-xs text-muted-foreground tabular-nums">
              %
            </div>
          </div>
        </div>
      </div>
      <div className="text-[11px] text-muted-foreground tabular-nums">
        {grossAmount > 0 ? (
          <>
            Bruto: {formatCurrency(grossAmount)} · Descuento aplicado: {finalPercent.toFixed(2)}% (-
            {formatCurrency(Number(discountAmount) || 0)}) · Final:{' '}
            <span className="font-medium text-foreground">
              {formatCurrency(Math.max(0, grossAmount - (Number(discountAmount) || 0)))}
            </span>
          </>
        ) : (
          <>Ingresa un precio y una cantidad mayor a cero para calcular descuentos.</>
        )}
      </div>
      <p
        className={
          'text-[11px] ' +
          (disabled ? 'text-destructive' : 'text-muted-foreground')
        }
      >
        {discountCapLabel(cap)}
      </p>
    </div>
  )
}

/**
 * Etapa 4: genera la clave de idempotencia de un intento de emisión. Es un
 * identificador aleatorio (UUID v4) NO derivado del contenido del carrito:
 * dos compras legítimas idénticas reciben claves distintas y se aceptan como
 * intenciones diferentes. Se reutiliza la misma clave en cada reintento de un
 * mismo intento (ver `checkoutIntentRef`).
 */
function createSaleIdempotencyKey(): string {
  const cryptoObj = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined
  if (cryptoObj && typeof cryptoObj.randomUUID === 'function') {
    return cryptoObj.randomUUID()
  }
  // Respaldo para contextos sin `randomUUID`: UUID v4 con bytes aleatorios.
  const bytes = new Uint8Array(16)
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    cryptoObj.getRandomValues(bytes)
  } else {
    for (let index = 0; index < bytes.length; index += 1) {
      bytes[index] = Math.floor(Math.random() * 256)
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

export function VentasPage() {
  const { session } = useAuth()
  const navigate = useNavigate()
  const accessToken = session?.accessToken ?? ''
  const userRoles = (session?.user.roles ?? []) as AuthRole[]
  const discountCap = useMemo(() => resolveDiscountCapForRoles(userRoles), [userRoles])
  const companyTypeCode = session?.user.companyTypeCode ?? null
  // Anular ventas es una acción de supervisión: solo ADMIN/SUPERVISOR autorizado
  // del vertical. El CAJERO conserva `ventas.manage` para emitir, pero no ve ni
  // invoca esta acción. El servidor vuelve a comprobarlo (fuente de verdad).
  const canCancelSales = canCancelSaleWithRoles({ roles: userRoles, companyTypeCode })
  // Cambiar productos es una operación de mostrador: el CAJERO también puede
  // registrarla. La sucursal y el turno activo se validan en el servidor.
  const canExchangeSales = canExchangeSaleWithRoles({ roles: userRoles, companyTypeCode })

  const [dashboard, setDashboard] = useState<SalesDashboardResponse | null>(null)
  const [searchText, setSearchText] = useState('')
  const [searchDebounced, setSearchDebounced] = useState('')
  const [categoryFilter, setCategoryFilter] = useState<string>('TODAS')
  const [availabilityFilter, setAvailabilityFilter] = useState<'TODOS' | 'CON_STOCK' | 'SIN_STOCK'>('TODOS')
  const [medicationTypeFilter, _setMedicationTypeFilter] = useState<string>('TODOS')
  const [error, setError] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [cartItems, setCartItems] = useState<LocalCartItem[]>([])
  const [isCartPanelOpen, setIsCartPanelOpen] = useState(false)
  const [cartStep, setCartStep] = useState<'products' | 'checkout'>('products')
  const [isReceiptDialogOpen, setIsReceiptDialogOpen] = useState(false)
  const [receiptSale, setReceiptSale] = useState<{ id: string; code: string } | null>(null)
  const [receiptPayload, setReceiptPayload] = useState<SaleReceiptResponse | null>(null)
  const [detailsSale, setDetailsSale] = useState<SalesDashboardResponse['recentSales'][number] | null>(null)
  // Diálogo de anulación: la venta objetivo, el motivo obligatorio, las
  // observaciones opcionales, el error mostrado y el bloqueo anti doble envío.
  const [cancelTarget, setCancelTarget] = useState<SalesDashboardResponse['recentSales'][number] | null>(null)
  const [cancelReason, setCancelReason] = useState('')
  const [cancelObservaciones, setCancelObservaciones] = useState('')
  const [cancelError, setCancelError] = useState<string | null>(null)
  const [isCancelling, setIsCancelling] = useState(false)
  // Diálogo de CAMBIO DE PRODUCTOS: venta objetivo. La acción se muestra solo a
  // los roles habilitados y sobre ventas no anuladas.
  const [exchangeTarget, setExchangeTarget] = useState<
    SalesDashboardResponse['recentSales'][number] | null
  >(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  // Etapa 4: intento de emisión en curso. Guarda la clave de idempotencia y una
  // firma del payload para reutilizar la MISMA clave en reintentos del mismo
  // intento (doble clic, timeout, reintento de red) y generar una clave nueva
  // cuando el usuario modifica la venta o emite una venta distinta.
  const checkoutIntentRef = useRef<{ key: string; signature: string } | null>(null)
  const [saleTurnStatus, setSaleTurnStatus] = useState<'checking' | 'active' | 'missing' | 'error'>('checking')
  const saleTurnRequest = useRef<{
    accessToken: string
    promise: Promise<'active' | 'missing' | 'error'>
  } | null>(null)
  const [isSaleObservacionesDialogOpen, setIsSaleObservacionesDialogOpen] = useState(false)
  const [saleObservacionesDraft, setSaleObservacionesDraft] = useState('')
  const [isCartDiscountExpanded, setIsCartDiscountExpanded] = useState(false)
  const [cartDiscountPercent, setCartDiscountPercent] = useState(0)
  const [cartPulseNonce, setCartPulseNonce] = useState(0)
  const [isCartJustAdded, setIsCartJustAdded] = useState(false)
  const [isVentaRapidaSubmittingAnim, setIsVentaRapidaSubmittingAnim] = useState(false)
  const [expandedPaymentNotes, setExpandedPaymentNotes] = useState<Record<number, boolean>>({})
  const [isVentaRapidaDialogOpen, setIsVentaRapidaDialogOpen] = useState(false)
  const [customerSearchInput, setCustomerSearchInput] = useState('')
  const [customerManualDocType, setCustomerManualDocType] = useState<
    '' | 'DNI' | 'RUC' | 'CE' | 'PASAPORTE' | 'OTRO'
  >('')
  const [isClassicCustomerPickerOpen, setIsClassicCustomerPickerOpen] = useState(false)
  const [customerLookupLoading, setCustomerLookupLoading] = useState(false)
  const [customerLookupResult, setCustomerLookupResult] = useState<CustomerLookupResponse | null>(null)
  const [selectedCustomerSnapshot, setSelectedCustomerSnapshot] = useState<SaleCustomerSnapshot | null>(null)
  const [customerRegisterOpen, setCustomerRegisterOpen] = useState(false)
  const [customerRegisterInitialValues, setCustomerRegisterInitialValues] = useState<Partial<CustomerFormValues> | null>(null)
  const [recentlyCreatedCustomers, setRecentlyCreatedCustomers] = useState<Array<SalesDashboardResponse['options']['customers'][number]>>([])
  const [walletAmount, setWalletAmount] = useState(0)
  const [tiposPersona, setTiposPersona] = useState<string[]>(['NATURAL', 'JURIDICA'])
  const [tiposDocumento, setTiposDocumento] = useState<string[]>(['DNI', 'RUC', 'CE', 'PASAPORTE', 'OTRO'])

  const handleUnauthorized = useHandleUnauthorized('VentasPage')

  const checkSaleTurn = useCallback(() => {
    if (!accessToken) return Promise.resolve('error' as const)
    const pending = saleTurnRequest.current
    if (pending?.accessToken === accessToken) return pending.promise

    const promise = (async () => {
      try {
        const turn = await cashierService.getActiveTurn(accessToken)
        return turn?.estado === 'ACTIVO' ? 'active' as const : 'missing' as const
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          void handleUnauthorized(error.status, error.message, 'cashier.turn.active')
        }
        return 'error' as const
      }
    })().then((status) => {
      if (saleTurnRequest.current?.promise === promise) {
        saleTurnRequest.current = null
        setSaleTurnStatus(status)
        return status
      }
      return 'error' as const
    })
    saleTurnRequest.current = { accessToken, promise }
    return promise
  }, [accessToken, handleUnauthorized])

  useEffect(() => {
    setSaleTurnStatus('checking')
    const refresh = () => { void checkSaleTurn() }
    refresh()
    window.addEventListener('focus', refresh)
    return () => {
      window.removeEventListener('focus', refresh)
      saleTurnRequest.current = null
    }
  }, [checkSaleTurn])

  async function ensureSaleTurn(refresh = false) {
    if (!refresh && saleTurnStatus === 'active' && !saleTurnRequest.current) return true

    const status = await checkSaleTurn()
    if (status === 'active') return true

    toast.warning(
      status === 'missing'
        ? 'Abre caja o inicia tu turno en Caja antes de agregar productos.'
        : 'No pudimos comprobar tu turno de caja. Inténtalo de nuevo.',
      { id: 'sales-active-turn-required' },
    )
    return false
  }

  useEffect(() => {
    const handle = window.setTimeout(() => setSearchDebounced(searchText), 220)
    return () => window.clearTimeout(handle)
  }, [searchText])

  const checkoutForm = useForm({
    resolver: zodResolver(saleCheckoutSchema) as any,
    defaultValues: defaultCheckoutFormValues,
  })

  const {
    fields: paymentFields,
    append: appendPayment,
    remove: removePayment,
    replace: replacePayments,
  } = useFieldArray({
    control: checkoutForm.control,
    name: 'payments',
  })

  const ventaRapidaForm = useForm<VentaRapidaFormInput, any, VentaRapidaFormValues>({
    resolver: zodResolver(ventaRapidaSchema),
    defaultValues: {
      descripcion: '',
      simboloUnidad: VENTA_RAPIDA_DEFAULT_SIMBOLO,
      precioUnitario: 0,
      cantidad: 1,
      descuentoTotal: 0,
    },
  })

  async function handleAddVentaRapida(values: VentaRapidaFormValues) {
    if (!(await ensureSaleTurn())) return
    try {
      const vrGross = Number(values.precioUnitario) * Number(values.cantidad)
      const vrValidation = validateLineDiscountPercent({
        grossAmount: vrGross,
        discountAmount: Number(values.descuentoTotal),
        cap: discountCap,
      })
      if (!vrValidation.valid && vrValidation.message) {
        toast.error(vrValidation.message)
        return
      }

      addVentaRapidaToCart(values)
      toast.success('Venta rápida agregada al carrito.')
      setIsVentaRapidaSubmittingAnim(true)
      window.setTimeout(() => setIsVentaRapidaSubmittingAnim(false), 220)
      setIsVentaRapidaDialogOpen(false)
      ventaRapidaForm.reset({
        descripcion: '',
        simboloUnidad: VENTA_RAPIDA_DEFAULT_SIMBOLO,
        precioUnitario: 0,
        cantidad: 1,
        descuentoTotal: 0,
      })
    } catch (nextError) {
      toast.error(getApiErrorMessage(nextError))
    }
  }

  const watchedPayments =
    useWatch({
      control: checkoutForm.control,
      name: 'payments',
    }) ?? []

  const watchedCustomerId =
    useWatch({
      control: checkoutForm.control,
      name: 'clienteId',
    }) ?? 'SHOWROOM'

  const watchedReceiptType =
    useWatch({
      control: checkoutForm.control,
      name: 'tipoComprobante',
    }) ?? 'TICKET'

  const watchedSaleObservaciones =
    useWatch({
      control: checkoutForm.control,
      name: 'observaciones',
    }) ?? ''

  // `silent` refresca el listado sin mostrar el loader global, de modo que la
  // tabla no se desmonte y se conserven los filtros, la paginación y la posición
  // de scroll tras una acción (p. ej. anular una venta).
  const loadDashboard = useCallback(async (options: { silent?: boolean } = {}) => {
    if (!accessToken) {
      return
    }

    if (!options.silent) {
      setIsLoading(true)
      setError(null)
    }

    try {
      const response = await salesService.getDashboard(accessToken, {
        search: searchDebounced,
        categoryId: categoryFilter === 'TODAS' ? undefined : categoryFilter,
        availability: availabilityFilter,
        commercialTypeId: medicationTypeFilter === 'TODOS' ? undefined : medicationTypeFilter,
      })

      setDashboard(response)
    } catch (nextError) {
      setError(getApiErrorMessage(nextError))
    } finally {
      if (!options.silent) {
        setIsLoading(false)
      }
    }
  }, [accessToken, categoryFilter, availabilityFilter, medicationTypeFilter, searchDebounced])

  useEffect(() => {
    void loadDashboard()
  }, [loadDashboard])

  useEffect(() => {
    if (!accessToken) return
    let cancelled = false
    void (async () => {
      try {
        const res = await customersService.getDashboard(accessToken, {})
        if (cancelled) return
        if (res?.options?.tiposPersona?.length) {
          setTiposPersona(res.options.tiposPersona)
        }
        if (res?.options?.tiposDocumento?.length) {
          setTiposDocumento(res.options.tiposDocumento)
        }
      } catch (next) {
        if (next instanceof ApiError && next.status === 401) {
          await handleUnauthorized()
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [accessToken, handleUnauthorized])

  const options = {
    branches: dashboard?.options?.branches ?? [],
    salesTax: dashboard?.options?.salesTax ?? { afectacionPorDefecto: 'GRAVADO', porcentajePorDefecto: 18 },
    billingSetup: dashboard?.options?.billingSetup ?? null,
    categories: dashboard?.options?.categories ?? [],
    commercialTypes: dashboard?.options?.commercialTypes ?? [],
    medicationTypes: dashboard?.options?.medicationTypes ?? [],
    customers: [...(dashboard?.options?.customers ?? []), ...recentlyCreatedCustomers],
    paymentMethods: dashboard?.options?.paymentMethods ?? [],
  }

  const electronicReceiptSelected = watchedReceiptType === 'BOLETA' || watchedReceiptType === 'FACTURA'
  const electronicReceiptBlocked = electronicReceiptSelected && options.billingSetup?.ready !== true

  const availableProducts = dashboard?.products ?? []
  const recentSales = dashboard?.recentSales ?? []
  const dispensations = dashboard?.dispensations ?? []

  const cartMetrics = useMemo(() => {
    const subtotal = cartItems.reduce((sum, item) => sum + getCartItemLineSubtotal(item), 0)
    const pr = cartItems.filter(isLocalCartProductoRegistrado)
    const vr = cartItems.filter(isLocalCartVentaRapida)

    return {
      itemCount: cartItems.length,
      prCount: pr.length,
      vrCount: vr.length,
      totalUnits: cartItems.reduce((sum, item) => sum + getCartItemReservedUnits(item), 0),
      subtotal,
      total: subtotal,
      taxTotal: Number(cartItems.reduce((sum, item) => sum + getCartItemTaxAmount(item), 0).toFixed(2)),
      prescriptionItems: pr.filter((item) => item.requiresPrescription).length,
      controlledItems: pr.filter((item) => item.isControlled).length,
    }
  }, [cartItems])

  useEffect(() => {
    if (cartItems.length === 0) {
      setIsCartPanelOpen(false)
      setCartStep('products')
      setIsCartDiscountExpanded(false)
      setCartDiscountPercent(0)
      replacePayments([emptyCheckoutPayment])
      setWalletAmount(0)
      checkoutForm.setValue('tipoComprobante', defaultCheckoutFormValues.tipoComprobante)
      setExpandedPaymentNotes({})
    }
  }, [cartItems.length, checkoutForm.setValue, replacePayments])

  useEffect(() => {
    if (cartPulseNonce === 0) return
    setIsCartJustAdded(true)
    const handle = window.setTimeout(() => setIsCartJustAdded(false), 420)
    return () => window.clearTimeout(handle)
  }, [cartPulseNonce])

  const watchedPaymentTotal = watchedPayments.reduce(
    (sum, payment) =>
      sum + (Number.isFinite(payment?.monto) && payment.monto > 0 ? payment.monto : 0),
    0,
  )

  const walletPaymentMethod = options.paymentMethods.find((method) => method.code === 'SALDO_CLIENTE')

  const selectedPaymentMethods = watchedPayments.map((payment) =>
    options.paymentMethods.find((method) => method.id === payment?.formaPagoId),
  )

  const selectedCustomer = useMemo(
    () =>
      watchedCustomerId === 'SHOWROOM'
        ? null
        : options.customers.find((customer) => customer.id === watchedCustomerId) ?? null,
    [options.customers, watchedCustomerId],
  )

  useEffect(() => {
    setWalletAmount(0)
  }, [watchedCustomerId])

  const walletAmountApplied = Math.min(walletAmount, selectedCustomer?.saldoPrepago ?? 0, cartMetrics.total)
  const totalPaidIncludingWallet = watchedPaymentTotal + walletAmountApplied
  const estimatedOutstanding = Math.max(0, cartMetrics.total - Math.min(cartMetrics.total, totalPaidIncludingWallet))
  const estimatedChange =
    walletAmountApplied <= 0 && watchedPayments.length === 1 && selectedPaymentMethods[0]?.allowsChange
      ? Math.max(0, watchedPaymentTotal - cartMetrics.total)
      : 0

  const selectedFiscalDocumentType =
    selectedCustomerSnapshot?.tipoDocumento ??
    (selectedCustomer?.tipoDocumento === 'DNI' || selectedCustomer?.tipoDocumento === 'RUC'
      ? selectedCustomer.tipoDocumento
      : null)
  const selectedFiscalDocumentNumber = (
    selectedCustomerSnapshot?.numeroDocumento ?? selectedCustomer?.documentNumber ?? ''
  ).replace(/\D/g, '')
  const hasValidDni = selectedFiscalDocumentType === 'DNI' && /^\d{8}$/.test(selectedFiscalDocumentNumber)
  const hasValidRuc = selectedFiscalDocumentType === 'RUC' && /^\d{11}$/.test(selectedFiscalDocumentNumber)
  const canSelectBoleta = hasValidDni || hasValidRuc
  const canSelectFactura = hasValidRuc
  const receiptCustomerError =
    watchedReceiptType === 'BOLETA' && !canSelectBoleta
      ? 'Para emitir boleta, selecciona un cliente con DNI o RUC válido.'
      : watchedReceiptType === 'FACTURA' && !canSelectFactura
        ? 'Para emitir factura, selecciona un cliente con RUC válido.'
        : null

  const customerSearchClean = customerSearchInput.replace(/\s+/g, '').trim()

  const detectedCustomerDocType: '' | 'DNI' | 'RUC' = useMemo(() => {
    if (!customerSearchClean) return ''
    if (/^\d{8}$/.test(customerSearchClean)) return 'DNI'
    if (/^\d{11}$/.test(customerSearchClean)) return 'RUC'
    return ''
  }, [customerSearchClean])

  const resolvedCustomerDocType: '' | 'DNI' | 'RUC' | 'CE' | 'PASAPORTE' | 'OTRO' =
    detectedCustomerDocType || customerManualDocType

  const foundCustomer = useMemo(() => {
    if (!customerSearchClean || customerSearchClean.length < 5) return null
    const needle = customerSearchClean.toLowerCase()
    const byDoc = options.customers.find(
      (c) => c.documentNumber && c.documentNumber.replace(/\s+/g, '').toLowerCase() === needle,
    )
    if (byDoc) return byDoc
    if (resolvedCustomerDocType) return null
    const byName = options.customers.find(
      (c) => c.name.toLowerCase().includes(needle) || c.name.toLowerCase().startsWith(needle),
    )
    return byName ?? null
  }, [options.customers, customerSearchClean, resolvedCustomerDocType])

  // Indicación persistente del estado "sin cliente identificado" derivada del
  // modelo existente. Se oculta mientras hay una búsqueda de documento activa.
  const customerShowroomHintShown = watchedCustomerId === 'SHOWROOM' && !customerSearchClean

  useEffect(() => {
    if (!accessToken) return
    if (!customerSearchClean || customerSearchClean.length < 5) {
      setCustomerLookupLoading(false)
      setCustomerLookupResult(null)
      return
    }
    if (foundCustomer) {
      setCustomerLookupLoading(false)
      setCustomerLookupResult(null)
      return
    }
    if (!detectedCustomerDocType) {
      setCustomerLookupLoading(false)
      setCustomerLookupResult(null)
      return
    }

    let cancelled = false
    const controller = new AbortController()

    const handle = window.setTimeout(async () => {
      setCustomerLookupLoading(true)
      setCustomerLookupResult(null)
      try {
        const res = await customersService.lookupDocument(accessToken, customerSearchClean)
        if (cancelled || controller.signal.aborted) return
        setCustomerLookupResult(res)
      } catch (next) {
        if (cancelled || controller.signal.aborted) return
        if (next instanceof ApiError && next.status === 401) {
          await handleUnauthorized()
          return
        }
        setCustomerLookupResult({
          source: 'api_peru',
          found: false,
          reason: 'EXTERNAL_ERROR',
        })
      } finally {
        if (!cancelled && !controller.signal.aborted) {
          setCustomerLookupLoading(false)
        }
      }
    }, 350)

    return () => {
      cancelled = true
      controller.abort()
      window.clearTimeout(handle)
    }
  }, [accessToken, customerSearchClean, foundCustomer, detectedCustomerDocType, handleUnauthorized])

  function openRegisterManualFromLookup(customer?: CustomerLookupApiPeruPayload) {
    const tipoDoc = customer?.tipoDocumento ?? detectedCustomerDocType ?? resolvedCustomerDocType ?? ''
    const tipoPersona = customer?.tipoPersona ?? 'NATURAL'
    const apiNaturalName = customer
      ? [customer.nombres, customer.apellidoPaterno, customer.apellidoMaterno ?? customer.apellidos]
          .filter(Boolean)
          .join(' ')
      : ''
    const initial: Partial<CustomerFormValues> = {
      tipoPersona,
      tipoDocumento: tipoDoc,
      numeroDocumento: customer?.numeroDocumento ?? customerSearchClean,
      nombres: tipoPersona === 'NATURAL' ? apiNaturalName : '',
      apellidos: '',
      razonSocial: tipoPersona === 'JURIDICA' ? customer?.razonSocial ?? '' : '',
      direccion: customer?.direccion ?? '',
    }
    setCustomerRegisterInitialValues(initial)
    setCustomerRegisterOpen(true)
  }

  // Registra de forma persistente la venta como mostrador/sin cliente
  // identificado usando el modelo existente (`clienteId: 'SHOWROOM'`) y limpia
  // la consulta de documento (texto, tipo, carga, error y resultado) con el
  // mismo mecanismo que el alta de cliente. No toca el carrito ni otros datos
  // de venta. El toast queda solo como confirmación adicional.
  function selectShowroomSale() {
    checkoutForm.setValue('clienteId', 'SHOWROOM', { shouldDirty: false })
    setSelectedCustomerSnapshot(null)
    setCustomerSearchInput('')
    setCustomerManualDocType('')
    setCustomerLookupLoading(false)
    setCustomerLookupResult(null)
    toast.info('Venta mostrador seleccionada.')
  }

  function selectCustomerSnapshot(customer: CustomerLookupApiPeruPayload) {
    const snapshot = saleSnapshotFromLookup(customer)
    if (!snapshot) {
      toast.error('La consulta no devolvió un nombre válido para esta venta.')
      return
    }
    checkoutForm.setValue('clienteId', 'SHOWROOM', { shouldDirty: false })
    setSelectedCustomerSnapshot(snapshot)
    setCustomerSearchInput('')
    setCustomerManualDocType('')
    setCustomerLookupLoading(false)
    setCustomerLookupResult(null)
    toast.success('Cliente seleccionado solo para esta venta.', {
      description: 'No se agregará al padrón de clientes.',
    })
  }

  const customerAllowsCredit = selectedCustomer?.permitirCredito ?? false
  const availableCreditAmount =
    selectedCustomer && customerAllowsCredit
      ? Math.max(0, Number((selectedCustomer.limiteCredito - selectedCustomer.saldoPendiente).toFixed(2)))
      : 0

  const requiresFullPayment = watchedCustomerId === 'SHOWROOM' || !customerAllowsCredit
  const allowsCreditWithoutPayment = customerAllowsCredit && estimatedOutstanding <= availableCreditAmount

  const paymentEntryError = getCheckoutPaymentError(
    watchedPayments,
    options.paymentMethods,
    allowsCreditWithoutPayment,
    walletAmountApplied,
  )

  const paymentBalanceError =
    requiresFullPayment && estimatedOutstanding > 0
      ? watchedCustomerId === 'SHOWROOM' && !selectedCustomerSnapshot
        ? 'Las ventas de mostrador deben quedar completamente pagadas.'
        : 'El cliente seleccionado no tiene crédito habilitado. La venta debe quedar completamente pagada.'
      : customerAllowsCredit && estimatedOutstanding > availableCreditAmount
        ? 'El saldo pendiente supera el límite de crédito disponible del cliente.'
        : null

  const walletOverpaymentError =
    walletAmountApplied > 0 && totalPaidIncludingWallet > cartMetrics.total + 0.001
      ? 'Los pagos y el saldo a favor superan el total. Reduce el monto del pago.'
      : null

  const paymentBlockingMessage = paymentEntryError ?? walletOverpaymentError ?? paymentBalanceError

  function syncCartWithProduct(
    current: LocalCartItemProductoRegistrado,
    nextProduct?: SalesDashboardResponse['products'][number],
  ): LocalCartItemProductoRegistrado {
    if (!nextProduct) {
      return current
    }

    const presentationOptions =
      nextProduct.packaging?.presentations
        ?.filter(
          (entry) =>
            entry.allowsSale &&
            entry.salePrice !== null &&
            entry.factorToBase !== null &&
            entry.factorToBase > 0,
        )
        .map((entry) => ({
          id: entry.id,
          name: entry.name,
          salePrice: entry.salePrice ?? 0,
          factorToBase: entry.factorToBase ?? 1,
        })) ?? []

    const basePresentationId = nextProduct.packaging?.basePresentationId ?? null
    const resolvedPresentationId =
      presentationOptions.length > 0
        ? presentationOptions.some((option) => option.id === current.presentationId)
          ? current.presentationId
          : presentationOptions.find((option) => option.id === basePresentationId)?.id
            ?? presentationOptions[0]?.id
            ?? null
        : null

    const resolvedPresentation = resolvedPresentationId
      ? presentationOptions.find((option) => option.id === resolvedPresentationId) ?? null
      : null

    return {
      ...current,
      name: nextProduct.name,
      sku: nextProduct.sku,
      unitSymbol: nextProduct.unitSymbol,
      presentationId: resolvedPresentationId,
      presentationName: resolvedPresentation?.name ?? null,
      presentationPrice: resolvedPresentation?.salePrice ?? null,
      presentationFactorToBase: resolvedPresentation?.factorToBase ?? null,
      presentationOptions,
      availableUnits: nextProduct.availableUnits,
      requiresPrescription: nextProduct.requiresPrescription,
      isControlled: nextProduct.isControlled,
      coldChain: nextProduct.coldChain,
      suggestedLotCode: nextProduct.suggestedLot?.lotCode ?? current.suggestedLotCode,
      suggestedLotExpiryDate:
        nextProduct.suggestedLot?.expiryDate ?? current.suggestedLotExpiryDate,
    }
  }

  useEffect(() => {
    if (!availableProducts.length) {
      return
    }

    const productMap = new Map(availableProducts.map((product) => [product.id, product]))

    setCartItems((current) =>
      current
        .map((item) => {
          if (isLocalCartVentaRapida(item)) {
            return item
          }
          const product = productMap.get(item.productId)

          if (!product) {
            return item
          }

          const synced = syncCartWithProduct(item, product)
          return {
            ...synced,
            quantity: clampQuantity(item.quantity, getCartItemMax(synced)),
          }
        })
        .filter((item) => (isLocalCartVentaRapida(item) ? true : item.availableUnits > 0)),
    )
  }, [availableProducts])

  async function addToCart(product: SalesDashboardResponse['products'][number]) {
    if (!(await ensureSaleTurn(cartItems.length === 0))) return

    if (!product.suggestedLot || product.availableUnits <= 0) {
      toast.error('El producto no tiene stock disponible para venta inmediata.')
      return
    }

    const suggestedLot = product.suggestedLot
    const cartKey = makeProductoRegistradoCartKey(product.id)

    setCartItems((current) => {
      const existing = current.find((item) => item.cartKey === cartKey)

      if (existing && isLocalCartProductoRegistrado(existing)) {
        const synced = syncCartWithProduct(existing, product)
        if (existing.quantity >= getCartItemMax(synced)) {
          toast.error('Ya alcanzaste el stock disponible para este producto.')
          return current
        }

        return current.map((item) =>
          item.cartKey === cartKey && isLocalCartProductoRegistrado(item)
            ? syncCartWithProduct(
                {
                  ...item,
                  quantity: item.quantity + 1,
                },
                product,
              )
            : item,
        )
      }

      const presentationOptions =
        product.packaging?.presentations
          ?.filter(
            (entry) =>
              entry.allowsSale &&
              entry.salePrice !== null &&
              entry.factorToBase !== null &&
              entry.factorToBase > 0,
          )
          .map((entry) => ({
            id: entry.id,
            name: entry.name,
            salePrice: entry.salePrice ?? 0,
            factorToBase: entry.factorToBase ?? 1,
          })) ?? []

      if (!presentationOptions.length) {
        toast.error('El producto no tiene presentaciones habilitadas para venta.')
        return current
      }

      const basePresentationId = product.packaging?.basePresentationId ?? null
      const selectedPresentationId =
        presentationOptions.find((option) => option.id === basePresentationId)?.id ??
        presentationOptions[0]?.id ??
        null
      const selectedPresentation = selectedPresentationId
        ? presentationOptions.find((option) => option.id === selectedPresentationId) ?? null
        : null

      return [
        ...current,
        {
          tipoLinea: 'PRODUCTO_REGISTRADO',
          cartKey,
          productId: product.id,
          name: product.name,
          sku: product.sku,
          unitSymbol: product.unitSymbol,
          presentationId: selectedPresentationId,
          presentationName: selectedPresentation?.name ?? null,
          presentationPrice: selectedPresentation?.salePrice ?? null,
          presentationFactorToBase: selectedPresentation?.factorToBase ?? null,
          presentationOptions,
          quantity: 1,
          discountTotal: 0,
          afectacionIgv: options.salesTax.afectacionPorDefecto,
          porcentajeImpuesto: options.salesTax.porcentajePorDefecto,
          availableUnits: product.availableUnits,
          requiresPrescription: product.requiresPrescription,
          isControlled: product.isControlled,
          coldChain: product.coldChain,
          suggestedLotCode: suggestedLot.lotCode,
          suggestedLotExpiryDate: suggestedLot.expiryDate,
        },
      ]
    })
  }

  function addVentaRapidaToCart(values: VentaRapidaFormValues) {
    const cartKey = makeVentaRapidaCartKey({
      descripcion: values.descripcion,
      simboloUnidad: values.simboloUnidad,
      precioUnitario: values.precioUnitario,
    })

    let added = false
    setCartItems((current) => {
      const existing = current.find((item) => item.cartKey === cartKey)
      if (existing && isLocalCartVentaRapida(existing)) {
        toast.warning('Esta venta rápida ya está en el carrito; ajusta la cantidad desde allí.')
        return current
      }

      const next: LocalCartItemVentaRapida = {
        tipoLinea: 'VENTA_RAPIDA',
        cartKey,
        descripcion: values.descripcion.trim(),
        simboloUnidad: values.simboloUnidad.trim(),
        unitPrice: Number.isFinite(values.precioUnitario) ? values.precioUnitario : 0,
        quantity: Number.isInteger(values.cantidad) ? Math.max(1, values.cantidad) : 1,
        discountTotal: Number.isFinite(values.descuentoTotal) ? Math.max(0, values.descuentoTotal) : 0,
        afectacionIgv: options.salesTax.afectacionPorDefecto,
        porcentajeImpuesto: options.salesTax.porcentajePorDefecto,
      }
      added = true
      return [...current, next]
    })
    if (added) {
      setCartPulseNonce((n) => n + 1)
    }
  }

  function updateCartQuantity(cartKey: string, nextQuantity: number) {
    setCartItems((current) =>
      current.map((item) =>
        item.cartKey === cartKey
          ? {
              ...item,
              quantity: clampQuantity(nextQuantity, getCartItemMax(item)),
            }
          : item,
      ),
    )
  }

  function updateCartPresentation(productCartKey: string, presentationId: string) {
    setCartItems((current) =>
      current.map((item) => {
        if (item.cartKey !== productCartKey) return item
        if (!isLocalCartProductoRegistrado(item)) return item
        if (!item.presentationOptions.length) return item

        const selected = item.presentationOptions.find((option) => option.id === presentationId) ?? null
        if (!selected) return item

        const next: LocalCartItemProductoRegistrado = {
          ...item,
          presentationId: selected.id,
          presentationName: selected.name,
          presentationPrice: selected.salePrice,
          presentationFactorToBase: selected.factorToBase,
        }

        return {
          ...next,
          quantity: clampQuantity(next.quantity, getCartItemMax(next)),
        }
      }),
    )
  }

  function updateCartTax(cartKey: string, update: { afectacionIgv?: 'GRAVADO' | 'EXONERADO' | 'INAFECTO'; porcentajeImpuesto?: number }) {
    setCartItems((current) => current.map((item) => {
      if (item.cartKey !== cartKey) return item
      const nextRate = update.porcentajeImpuesto ?? item.porcentajeImpuesto
      if (!Number.isFinite(nextRate) || nextRate < 0 || nextRate > 100) return item
      return { ...item, ...update, porcentajeImpuesto: nextRate }
    }))
  }

  function removeFromCart(cartKey: string) {
    setCartItems((current) => current.filter((item) => item.cartKey !== cartKey))
  }

  function applyCartDiscountPercent(rawPercent: number): boolean {
    const percent = Number.isFinite(rawPercent) ? rawPercent : 0
    if (percent < 0) {
      toast.error('El descuento no puede ser negativo.')
      return false
    }
    if (percent > 100) {
      toast.error('El descuento no puede superar el 100%.')
      return false
    }
    if (discountCap.admin === false && percent - discountCap.cap > 1e-4) {
      toast.error(
        `El descuento máximo permitido para tu rol es ${discountCap.cap.toFixed(0)}%.`,
      )
      return false
    }

    let validationMessage: string | null = null
    const updatedItems = cartItems.map((item) => {
        const gross = item.quantity * getCartItemUnitPrice(item)
        const discountAmount = percentToDiscountAmount({ percent, grossAmount: gross })
        if (discountAmount > gross) {
          validationMessage = 'El descuento no puede superar el total de la compra.'
          return item
        }
        const validation = validateLineDiscountPercent({
          grossAmount: gross,
          discountAmount,
          cap: discountCap,
        })
        if (!validation.valid && validation.message) {
          validationMessage = validation.message
          return item
        }
        return { ...item, discountTotal: discountAmount }
      })
    if (validationMessage) {
      toast.error(validationMessage)
      return false
    }
    setCartItems(updatedItems)
    setCartDiscountPercent(percent)
    return true
  }

  function openCartPanel() {
    if (!cartItems.length) {
      toast.error('Agrega productos al carrito antes de continuar.')
      return
    }

    const savedPayments = checkoutForm.getValues('payments')
    const savedPaymentNotes: Record<number, boolean> = {}
    savedPayments.forEach((payment, index) => {
      if (payment.observaciones) savedPaymentNotes[index] = true
    })
    setExpandedPaymentNotes(savedPaymentNotes)

    setIsCartPanelOpen(true)
    setCartStep('products')
    setIsCartDiscountExpanded(false)
  }

  async function handleCreateSale(values: SaleCheckoutFormValues) {
    if (!accessToken) {
      toast.error('La sesión actual no está disponible.')
      return
    }

    if (!cartItems.length) {
      toast.error('No hay productos en el carrito para emitir la venta.')
      return
    }

    const selectedCustomerForSale = values.clienteId && values.clienteId !== 'SHOWROOM'
      ? options.customers.find((customer) => customer.id === values.clienteId) ?? null
      : null
    const saleDocumentType = selectedCustomerSnapshot?.tipoDocumento ??
      (selectedCustomerForSale?.tipoDocumento === 'DNI' || selectedCustomerForSale?.tipoDocumento === 'RUC'
        ? selectedCustomerForSale.tipoDocumento
        : null)
    const saleDocumentNumber = (
      selectedCustomerSnapshot?.numeroDocumento ?? selectedCustomerForSale?.documentNumber ?? ''
    ).replace(/\D/g, '')
    const saleHasDni = saleDocumentType === 'DNI' && /^\d{8}$/.test(saleDocumentNumber)
    const saleHasRuc = saleDocumentType === 'RUC' && /^\d{11}$/.test(saleDocumentNumber)
    if (values.tipoComprobante === 'BOLETA' && !saleHasDni && !saleHasRuc) {
      toast.error('Para emitir boleta, selecciona un cliente con DNI o RUC válido.')
      return
    }
    if (values.tipoComprobante === 'FACTURA' && !saleHasRuc) {
      toast.error('Para emitir factura, selecciona un cliente con RUC válido.')
      return
    }

    if (
      (values.tipoComprobante === 'BOLETA' || values.tipoComprobante === 'FACTURA') &&
      options.billingSetup?.ready !== true
    ) {
      const missingFields = options.billingSetup?.missingFields ?? []
      toast.error(
        missingFields.length
          ? `Completa los datos de facturación en Configuración: ${missingFields.join(', ')}.`
          : 'No se pudo validar la configuración de facturación. Actualiza Ventas e inténtalo de nuevo.',
      )
      return
    }

    const paidAmount = values.payments.reduce(
      (sum, payment) =>
        sum + (Number.isFinite(payment.monto) && payment.monto > 0 ? payment.monto : 0),
      0,
    ) + walletAmountApplied
    if (walletAmountApplied > 0 && paidAmount > cartMetrics.total + 0.001) {
      toast.error('Los pagos y el saldo a favor no pueden superar el total de la venta.')
      return
    }
    const outstandingAmount = Math.max(
      0,
      cartMetrics.total - Math.min(cartMetrics.total, paidAmount),
    )
    const customerId = values.clienteId ?? 'SHOWROOM'
    const isShowroom = customerId === 'SHOWROOM' && !selectedCustomerSnapshot
    const selectedCustomer =
      isShowroom ? null : options.customers.find((customer) => customer.id === customerId) ?? null
    const customerAllowsCredit = selectedCustomer?.permitirCredito ?? false
    const availableCreditAmount =
      selectedCustomer && customerAllowsCredit
        ? Math.max(
            0,
            Number((selectedCustomer.limiteCredito - selectedCustomer.saldoPendiente).toFixed(2)),
          )
        : 0

    const paymentError = getCheckoutPaymentError(
      values.payments,
      options.paymentMethods,
      customerAllowsCredit && Math.max(0, cartMetrics.total - walletAmountApplied) <= availableCreditAmount,
      walletAmountApplied,
    )
    if (paymentError) {
      toast.error(paymentError)
      return
    }

    if (outstandingAmount > 0 && (isShowroom || !customerAllowsCredit)) {
      toast.error(
        isShowroom
          ? 'Las ventas de mostrador deben quedar completamente pagadas.'
          : 'El cliente seleccionado no tiene crédito habilitado. La venta debe quedar completamente pagada.',
      )
      return
    }

    if (!isShowroom && customerAllowsCredit && outstandingAmount > availableCreditAmount) {
      toast.error('El saldo pendiente supera el límite de crédito disponible del cliente.')
      return
    }

    if (walletAmount > 0 && (!selectedCustomer || !walletPaymentMethod)) {
      toast.error('El saldo a favor requiere un cliente registrado y su medio de pago configurado.')
      return
    }
    if (walletAmount > 0 && walletAmount > Math.min(selectedCustomer?.saldoPrepago ?? 0, cartMetrics.total) + 0.001) {
      toast.error('El saldo a favor no puede superar el saldo disponible ni el total de la venta.')
      return
    }

    for (const item of cartItems) {
      const lineGross = item.quantity * getCartItemUnitPrice(item)
      const lineValidation = validateLineDiscountPercent({
        grossAmount: lineGross,
        discountAmount: item.discountTotal,
        cap: discountCap,
      })
      if (!lineValidation.valid && lineValidation.message) {
        toast.error(
          isLocalCartVentaRapida(item)
            ? `Artículo "${item.descripcion}": ${lineValidation.message}`
            : `Producto "${item.name}": ${lineValidation.message}`,
        )
        return
      }
    }

    const payloadWithoutKey: Omit<CreateSalePayload, 'idempotencyKey'> = {
      clienteId: values.clienteId && values.clienteId !== 'SHOWROOM' ? values.clienteId : undefined,
      clienteSnapshot: selectedCustomerSnapshot ?? undefined,
      tipoComprobante: values.tipoComprobante,
      observaciones: values.observaciones,
      items: cartItems.map((item) => {
        if (isLocalCartVentaRapida(item)) {
          return {
            tipoLinea: 'VENTA_RAPIDA',
            descripcion: item.descripcion,
            simboloUnidad: item.simboloUnidad,
            precioUnitario: item.unitPrice,
            cantidad: item.quantity,
            descuentoTotal: item.discountTotal > 0 ? item.discountTotal : undefined,
            afectacionIgv: item.afectacionIgv,
            porcentajeImpuesto: item.porcentajeImpuesto,
          } as const
        }
        return {
          tipoLinea: 'PRODUCTO_REGISTRADO',
          productoId: item.productId,
          presentacionId: item.presentationId ?? '',
          cantidad: item.quantity,
          descuentoTotal: item.discountTotal > 0 ? item.discountTotal : undefined,
          afectacionIgv: item.afectacionIgv,
          porcentajeImpuesto: item.porcentajeImpuesto,
        } as const
      }),
      payments: [
        ...values.payments.flatMap((payment) => {
        const amount = Number.isFinite(payment.monto) ? payment.monto : 0
        if (amount <= 0 || !payment.formaPagoId) return []
        const reference = payment.referenciaExterna?.trim()
        return [
          {
            formaPagoId: payment.formaPagoId,
            monto: amount,
            referenciaExterna: reference ? reference : undefined,
            observaciones: payment.observaciones,
          },
        ]
        }),
        ...(walletAmountApplied > 0 && walletPaymentMethod
          ? [{ formaPagoId: walletPaymentMethod.id, monto: walletAmountApplied, observaciones: 'Aplicación de saldo a favor del cliente.' }]
          : []),
      ],
    }

    // Etapa 4: idempotencia de emisión. La clave es aleatoria (no derivada del
    // carrito). Si el payload coincide con el del intento pendiente (mismo
    // doble clic, timeout o reintento de red) se reutiliza la misma clave para
    // que el servidor reproduzca la venta ya creada en vez de duplicarla. Si el
    // usuario cambia la venta, la firma cambia y se emite una clave nueva.
    const intentSignature = JSON.stringify(payloadWithoutKey)
    const previousIntent = checkoutIntentRef.current
    const idempotencyKey =
      previousIntent && previousIntent.signature === intentSignature
        ? previousIntent.key
        : createSaleIdempotencyKey()
    checkoutIntentRef.current = { key: idempotencyKey, signature: intentSignature }

    const payload: CreateSalePayload = { ...payloadWithoutKey, idempotencyKey }

    setIsSubmitting(true)

    try {
      const response = await salesService.create(accessToken, payload)

      // Intento confirmado: la clave queda consumida. La próxima emisión del
      // usuario (aunque sea idéntica) recibirá una clave nueva.
      checkoutIntentRef.current = null

      toast.success(
        `Venta ${response.item.code} registrada. Total ${formatCurrency(response.item.totalAmount)}.`,
      )

      setReceiptSale({ id: response.item.id, code: response.item.code })
      setIsReceiptDialogOpen(true)
      try {
        const receipt = await salesService.getReceipt(accessToken, response.item.id)
        setReceiptPayload(receipt)
      } catch (error) {
        setReceiptPayload(null)
      }
      setCartItems([])
      setIsCartPanelOpen(false)
      setIsCartDiscountExpanded(false)
      setSelectedCustomerSnapshot(null)
      setWalletAmount(0)
      checkoutForm.reset(defaultCheckoutFormValues)
      await loadDashboard()
    } catch (nextError) {
      if (nextError instanceof ApiError && nextError.status === 401) {
        await handleUnauthorized(nextError.status, nextError.message, 'sales.create')
        return
      }

      // El servidor exige un turno de caja activo para emitir ventas. Se muestra
      // un aviso persistente con acceso directo a Caja, además del toast.
      if (nextError instanceof ApiError && nextError.code === 'VENTA_SIN_TURNO_ACTIVO') {
        setSaleTurnStatus('missing')
      }

      toast.error(getApiErrorMessage(nextError))
    } finally {
      setIsSubmitting(false)
    }
  }

  const openReceiptDialog = useCallback((saleId: string, saleCode: string) => {
    setReceiptSale({ id: saleId, code: saleCode })
    setReceiptPayload(null)
    setIsReceiptDialogOpen(true)
  }, [])

  const openCancelDialog = useCallback((sale: SalesDashboardResponse['recentSales'][number]) => {
    // Defensa adicional: el CAJERO no debe poder abrir el diálogo aunque se
    // invocara por otra vía. La acción ya se oculta con `canShowSaleCancelAction`.
    if (
      !canCancelSales ||
      !isSaleCancellableStatus(sale.status) ||
      sale.exchangeCount > 0 ||
      sale.creditNotes.length > 0
    ) {
      return
    }
    setCancelTarget(sale)
    setCancelReason('')
    setCancelObservaciones('')
    setCancelError(null)
  }, [canCancelSales])

  const openExchangeDialog = useCallback(
    (sale: SalesDashboardResponse['recentSales'][number]) => {
      // Defensa adicional: la acción ya se oculta con `canShowSaleExchangeAction`.
      if (!canExchangeSales || sale.status === 'ANULADA' || sale.pendingReturnCount > 0) {
        return
      }
      setExchangeTarget(sale)
    },
    [canExchangeSales],
  )

  const handleCancelDialogOpenChange = useCallback(
    (nextOpen: boolean) => {
      // No cerrar el diálogo mientras la anulación está en curso: evita perder
      // el estado del envío en vuelo.
      if (!nextOpen && isCancelling) {
        return
      }
      if (!nextOpen) {
        setCancelTarget(null)
        setCancelReason('')
        setCancelObservaciones('')
        setCancelError(null)
      }
    },
    [isCancelling],
  )

  async function handleConfirmCancel() {
    if (!cancelTarget) {
      return
    }

    // Punto único de decisión: autorización, anti doble envío y motivo válido.
    const decision = resolveSaleCancelSubmit({
      canCancel: canCancelSales,
      isCancelling,
      reason: cancelReason,
    })
    if (!decision.allowed) {
      if (decision.reason !== 'EN_CURSO') {
        setCancelError(decision.message)
      }
      return
    }

    setIsCancelling(true)
    setCancelError(null)

    try {
      await salesService.cancel(
        accessToken,
        cancelTarget.id,
        decision.motivo,
        cancelObservaciones.trim() || undefined,
      )

      setIsCancelling(false)
      setCancelTarget(null)
      setCancelReason('')
      setCancelObservaciones('')
      toast.success('Venta anulada correctamente.')
      // Refresco silencioso: conserva filtros, paginación y scroll.
      await loadDashboard({ silent: true })
    } catch (nextError) {
      setIsCancelling(false)
      if (nextError instanceof ApiError && nextError.status === 401) {
        await handleUnauthorized(nextError.status, nextError.message, 'sales.cancel')
        return
      }
      setCancelError(resolveSaleCancelErrorMessage(nextError))
    }
  }

  return (
    <div className="space-y-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-xl font-bold text-foreground">Ventas</h1>
      </div>

      {saleTurnStatus === 'missing' ? (
        <Alert variant="warning" aria-live="polite">
          <AlertTitle>Necesitas un turno de caja activo para vender</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center gap-3">
            <span>
              Abre caja o inicia tu turno en Caja antes de agregar productos.
            </span>
            <Button type="button" size="sm" onClick={() => navigate(paths.caja)}>
              Ir a Caja
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      <Tabs defaultValue="mostrador" className="w-full">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <TabsList>
            <TabsTrigger value="mostrador">Mostrador</TabsTrigger>
            <TabsTrigger value="operaciones">Operaciones</TabsTrigger>
            <TabsTrigger value="dispensacion">Dispensación</TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="mostrador" className="space-y-4 pt-4">
          <Card className="p-4">
            <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_220px_220px_auto]">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={searchText}
                  onChange={(event) => setSearchText(event.currentTarget.value)}
                  placeholder="Buscar por nombre, código de barras o principio activo"
                  className="pl-9"
                />
              </div>
              <Select value={categoryFilter} onValueChange={setCategoryFilter}>
                <SelectTrigger>
                  <SelectValue placeholder="Categoría" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="TODAS">Todas las categorías</SelectItem>
                  {(options?.categories ?? []).map((category) => (
                    <SelectItem key={category.id} value={category.id}>
                      {category.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={availabilityFilter} onValueChange={(value) => setAvailabilityFilter(value as any)}>
                <SelectTrigger>
                  <SelectValue placeholder="Disponibilidad" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="TODOS">Todos los productos</SelectItem>
                  <SelectItem value="CON_STOCK">Con stock disponible</SelectItem>
                  <SelectItem value="SIN_STOCK">Sin stock disponible</SelectItem>
                </SelectContent>
              </Select>
              <Button
                type="button"
                variant="ghost"
                onClick={async () => {
                  if (await ensureSaleTurn(cartItems.length === 0)) {
                    setIsVentaRapidaDialogOpen(true)
                  }
                }}
                className="justify-center gap-2 h-9 bg-green-600 hover:bg-green-700 text-white active:scale-95 shadow-md shadow-green-100 rounded-xl transition-all duration-200"
              >
                <Zap className="h-4 w-4 fill-white/90" />
                Venta rápida
              </Button>
            </div>
          </Card>

          <div>
            {isLoading ? (
              <div className="flex items-center justify-center py-8">
                <Loader className="h-7 w-7" />
              </div>
            ) : error ? (
              <div className="rounded-xl border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive">
                {error}
              </div>
            ) : availableProducts.length === 0 ? (
              <div className="rounded-xl border border-dashed p-8 text-center">
                <p className="text-sm font-medium text-foreground">
                  No hay productos con stock disponible
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Ajusta la búsqueda o filtros
                </p>
              </div>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {availableProducts.map((product) => {
                  const cartEntry = cartItems.find(
                    (item) => isLocalCartProductoRegistrado(item) && item.productId === product.id,
                  )
                  const reservedUnits = cartEntry ? getCartItemReservedUnits(cartEntry) : 0
                  const remainingUnits = product.availableUnits - reservedUnits
                  const sellablePresentationPrices =
                    product.packaging?.presentations
                      ?.filter((entry) => entry.allowsSale && entry.salePrice !== null)
                      .map((entry) => entry.salePrice ?? 0) ?? []
                  const displayPrice =
                    sellablePresentationPrices.length > 0
                      ? Math.min(...sellablePresentationPrices)
                      : product.salePrice

                  return (
                    <Card key={product.id} className="p-4">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-medium text-foreground">{product.name}</p>
                          <p className="mt-1 text-xs text-muted-foreground">
                            {product.sku}
                            {(product.commercialTypeName ?? product.medicationTypeName)
                              ? ` · ${product.commercialTypeName ?? product.medicationTypeName}`
                              : ''}
                          </p>
                        </div>
                      </div>

                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <Badge variant="info">{formatCurrency(displayPrice)}</Badge>
                        <Badge variant={getStockVariant(product)}>
                          {product.availableUnits.toFixed(0)} {product.unitSymbol}
                        </Badge>
                        {product.requiresPrescription && <Badge variant="warning">R</Badge>}
                        {product.isControlled && <Badge variant="destructive">C</Badge>}
                        {product.coldChain && <Badge variant="info">â„ï¸</Badge>}
                      </div>

                      {product.suggestedLot && (
                        <div className="mt-3 rounded-lg border bg-muted/20 p-3">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-medium text-foreground">
                              Lote: {product.suggestedLot.lotCode}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              Vence: {formatDate(product.suggestedLot.expiryDate)}
                            </p>
                          </div>
                        </div>
                      )}

                      <div className="mt-3 flex gap-2">
                        <Button
                          type="button"
                          size="sm"
                          className="flex-1"
                          onClick={() => addToCart(product)}
                          disabled={!product.suggestedLot || remainingUnits <= 0}
                        >
                          <Plus className="mr-1 h-4 w-4" />
                          {cartEntry ? `Agregar (${cartEntry.quantity})` : 'Agregar'}
                        </Button>
                      </div>
                    </Card>
                  )
                })}
              </div>
            )}
          </div>

          {cartItems.length > 0 ? (
            <button
              type="button"
              onClick={openCartPanel}
              className={
                'fixed bottom-4 right-4 z-50 flex items-center gap-3 rounded-2xl border bg-background/95 px-4 py-3 shadow-lg backdrop-blur supports-[backdrop-filter]:bg-background/80 transition-all duration-300 ease-out ' +
                (isCartJustAdded
                  ? 'ring-2 ring-green-500 ring-offset-2 scale-105 -translate-y-0.5 shadow-xl shadow-green-200/60'
                  : '')
              }
            >
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-green-600 text-white shadow-md shadow-green-200/60">
                <ShoppingBasket className="h-5 w-5" />
              </div>
              <div className="text-left">
                <div className="flex items-center gap-1.5">
                  <ShoppingCart className="h-4 w-4 text-foreground/80" />
                  <p className="text-sm font-semibold text-foreground">Carrito</p>
                </div>
                <p className="text-xs text-muted-foreground">
                  {cartMetrics.vrCount > 0
                    ? `Productos: ${cartMetrics.prCount} · VR: ${cartMetrics.vrCount} · Total: ${formatCurrency(cartMetrics.total)}`
                    : `Productos: ${cartMetrics.itemCount} · Total: ${formatCurrency(cartMetrics.total)}`}
                </p>
              </div>
            </button>
          ) : null}
        </TabsContent>

        <TabsContent value="operaciones" className="space-y-4 pt-4">
          <PendingSaleExchangesCard
            accessToken={accessToken}
            canManage={canCancelSales}
            onUnauthorized={handleUnauthorized}
            onChanged={() => loadDashboard({ silent: true })}
          />
          {/* Mobile Cards View */}
          <div className="md:hidden space-y-3">
            {isLoading ? (
              <div className="flex items-center justify-center py-8">
                <Loader className="h-7 w-7" />
              </div>
            ) : recentSales.length === 0 ? (
              <div className="rounded-xl border border-dashed p-8 text-center">
                <p className="text-sm font-medium text-foreground">
                  No hay ventas recientes
                </p>
              </div>
            ) : (
              recentSales.map((sale) => (
                <Card key={sale.id} className="p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex-1 min-w-0">
                      <p className="font-medium text-foreground truncate">{sale.code}</p>
                      <p className="text-xs text-muted-foreground mt-1">
                        {formatDateTime(sale.createdAt)}
                      </p>
                    </div>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="sm" className="h-8 w-8 p-0">
                          <MoreVertical className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => openReceiptDialog(sale.id, sale.code)}>
                          <ClipboardList className="h-4 w-4 mr-2" />
                          Ver comprobante
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => setDetailsSale(sale)}>
                          <History className="h-4 w-4 mr-2" />
                          Ver detalles
                        </DropdownMenuItem>
                        {canShowSaleExchangeAction({
                          roles: userRoles,
                          companyTypeCode,
                          status: sale.status,
                          hasPendingReturn: sale.pendingReturnCount > 0,
                        }) ? (
                          <DropdownMenuItem onClick={() => openExchangeDialog(sale)}>
                            <ArrowLeftRight className="h-4 w-4 mr-2" />
                            Cambiar productos
                          </DropdownMenuItem>
                        ) : null}
                        {canShowSaleCancelAction({
                          roles: userRoles,
                          companyTypeCode,
                          status: sale.status,
                          hasActiveProcess: sale.exchangeCount > 0 || sale.creditNotes.length > 0,
                        }) ? (
                          <DropdownMenuItem
                            onClick={() => openCancelDialog(sale)}
                            className="text-destructive focus:text-destructive"
                          >
                            <Ban className="h-4 w-4 mr-2" />
                            Anular venta
                          </DropdownMenuItem>
                        ) : null}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2 items-center">
                    <Badge variant={getSaleStatusVariant(sale.status)}>{sale.status}</Badge>
                    {sale.creditNotes.map((noteNumber) => (
                      <Badge key={noteNumber} variant="outline" className="border-violet-300 bg-violet-50 text-violet-800">
                        <FileMinus2 className="mr-1 h-3 w-3" />Nota de crédito · {noteNumber}
                      </Badge>
                    ))}
                    {sale.pendingReturnCount > 0 ? (
                      <Badge variant="warning">
                        Devolución pendiente{sale.pendingReturnCount > 1 ? ` · ${sale.pendingReturnCount}` : ''}
                      </Badge>
                    ) : null}
                    {sale.approvedReturnCount > 0 ? (
                      <Badge variant="success">
                        Devolución aprobada{sale.approvedReturnCount > 1 ? ` · ${sale.approvedReturnCount}` : ''}
                      </Badge>
                    ) : null}
                    {sale.pendingRefundCount > 0 ? (
                      <Badge variant="warning">Reembolso pendiente</Badge>
                    ) : null}
                    {sale.completedExchangeCount > 0 ? (
                      <Badge variant="info">
                        {sale.completedExchangeCount} {sale.completedExchangeCount === 1 ? 'cambio' : 'cambios'}
                      </Badge>
                    ) : null}
                    <p className="font-medium text-sm text-foreground">
                      {formatCurrency(sale.totalAmount)}
                    </p>
                  </div>
                  <p className="text-xs text-muted-foreground mt-1">
                    {sale.customerName} · {sale.itemCount} items
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1">
                    {sale.paymentMethods.map((method) => (
                      <Badge key={method} variant={getPaymentVariant(method)} className="text-xs">
                        {method}
                      </Badge>
                    ))}
                  </div>
                </Card>
              ))
            )}
          </div>

          {/* Desktop Table View */}
          <div className="hidden md:block">
            {isLoading ? (
              <div className="flex items-center justify-center py-8">
                <Loader className="h-7 w-7" />
              </div>
            ) : recentSales.length === 0 ? (
              <div className="rounded-xl border border-dashed p-8 text-center">
                <p className="text-sm font-medium text-foreground">
                  No hay ventas recientes
                </p>
              </div>
            ) : (
              <Card>
                <CardContent className="p-0">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Comprobante</TableHead>
                        <TableHead className="hidden lg:table-cell">Cliente</TableHead>
                        <TableHead className="hidden md:table-cell">Cajero</TableHead>
                        <TableHead className="hidden md:table-cell">Fecha</TableHead>
                        <TableHead>Total</TableHead>
                        <TableHead className="hidden lg:table-cell">Pagos</TableHead>
                        <TableHead>Estado</TableHead>
                        <TableHead className="w-[80px] text-right">Acciones</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {recentSales.map((sale) => (
                        <TableRow key={sale.id}>
                          <TableCell>
                            <div className="space-y-1">
                              <p className="font-medium text-foreground">{sale.code}</p>
                              <p className="text-xs text-muted-foreground hidden sm:block">
                                {sale.itemCount} items
                              </p>
                              {sale.creditNotes.map((noteNumber) => (
                                <Badge key={noteNumber} variant="outline" className="mt-1 border-violet-300 bg-violet-50 text-violet-800">
                                  <FileMinus2 className="mr-1 h-3 w-3" />Nota de crédito · {noteNumber}
                                </Badge>
                              ))}
                            </div>
                          </TableCell>
                          <TableCell className="hidden lg:table-cell text-muted-foreground">
                            {sale.customerName}
                          </TableCell>
                          <TableCell className="hidden md:table-cell text-muted-foreground">
                            {sale.cashierName}
                          </TableCell>
                          <TableCell className="hidden md:table-cell text-muted-foreground">
                            {formatDateTime(sale.createdAt)}
                          </TableCell>
                          <TableCell>
                            <div className="space-y-1">
                              <p className="font-medium text-foreground">
                                {formatCurrency(sale.totalAmount)}
                              </p>
                              {sale.outstandingAmount > 0 ? (
                                <p className="text-xs text-amber-700">
                                  saldo {formatCurrency(sale.outstandingAmount)}
                                </p>
                              ) : null}
                            </div>
                          </TableCell>
                          <TableCell className="hidden lg:table-cell">
                            <div className="flex flex-wrap gap-1">
                              {sale.paymentMethods.map((method) => (
                                <Badge key={method} variant={getPaymentVariant(method)} className="text-xs">
                                  {method}
                                </Badge>
                              ))}
                            </div>
                          </TableCell>
                          <TableCell>
                            <div className="flex flex-wrap items-center gap-1">
                              <Badge variant={getSaleStatusVariant(sale.status)}>{sale.status}</Badge>
                              {sale.pendingReturnCount > 0 ? (
                                <Badge variant="warning">
                                  Devolución pendiente{sale.pendingReturnCount > 1 ? ` · ${sale.pendingReturnCount}` : ''}
                                </Badge>
                              ) : null}
                              {sale.approvedReturnCount > 0 ? (
                                <Badge variant="success">
                                  Devolución aprobada{sale.approvedReturnCount > 1 ? ` · ${sale.approvedReturnCount}` : ''}
                                </Badge>
                              ) : null}
                              {sale.pendingRefundCount > 0 ? (
                                <Badge variant="warning">Reembolso pendiente</Badge>
                              ) : null}
                              {sale.completedExchangeCount > 0 ? (
                                <Badge variant="info">
                                  {sale.completedExchangeCount} {sale.completedExchangeCount === 1 ? 'cambio' : 'cambios'}
                                </Badge>
                              ) : null}
                            </div>
                          </TableCell>
                          <TableCell className="text-right">
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button variant="ghost" size="sm" className="h-8 w-8 p-0">
                                  <MoreVertical className="h-4 w-4" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                <DropdownMenuItem onClick={() => openReceiptDialog(sale.id, sale.code)}>
                                  <ClipboardList className="h-4 w-4 mr-2" />
                                  Ver comprobante
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => setDetailsSale(sale)}>
                                  <History className="h-4 w-4 mr-2" />
                                  Ver detalles
                                </DropdownMenuItem>
                                {canShowSaleExchangeAction({
                                  roles: userRoles,
                                  companyTypeCode,
                                  status: sale.status,
                                  hasPendingReturn: sale.pendingReturnCount > 0,
                                }) ? (
                                  <DropdownMenuItem onClick={() => openExchangeDialog(sale)}>
                                    <ArrowLeftRight className="h-4 w-4 mr-2" />
                                    Cambiar productos
                                  </DropdownMenuItem>
                                ) : null}
                                {canShowSaleCancelAction({
                                  roles: userRoles,
                                  companyTypeCode,
                                  status: sale.status,
                                  hasActiveProcess: sale.exchangeCount > 0 || sale.creditNotes.length > 0,
                                }) ? (
                                  <DropdownMenuItem
                                    onClick={() => openCancelDialog(sale)}
                                    className="text-destructive focus:text-destructive"
                                  >
                                    <Ban className="h-4 w-4 mr-2" />
                                    Anular venta
                                  </DropdownMenuItem>
                                ) : null}
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            )}
          </div>
        </TabsContent>

        <TabsContent value="dispensacion" className="space-y-4 pt-4">
          {/* Mobile Cards View */}
          <div className="md:hidden space-y-3">
            {isLoading ? (
              <div className="flex items-center justify-center py-8">
                <Loader className="h-7 w-7" />
              </div>
            ) : dispensations.length === 0 ? (
              <div className="rounded-xl border border-dashed p-8 text-center">
                <p className="text-sm font-medium text-foreground">
                  No hay dispensaciones registradas
                </p>
              </div>
            ) : (
              dispensations.map((record) => (
                <Card key={record.id} className="p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex-1 min-w-0">
                      <p className="font-medium text-foreground truncate">{record.productName}</p>
                      <p className="text-xs text-muted-foreground mt-1">
                        Venta: {record.saleCode}
                      </p>
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2 items-center">
                    <Badge variant="success">{record.status}</Badge>
                    {record.isControlled && <Badge variant="destructive">Controlado</Badge>}
                  </div>
                  <p className="text-xs text-muted-foreground mt-1">
                    Cliente: {record.customerName} · Lotes: {record.lotCodes.join(', ')}
                  </p>
                </Card>
              ))
            )}
          </div>

          {/* Desktop Table View */}
          <div className="hidden md:block">
            {isLoading ? (
              <div className="flex items-center justify-center py-8">
                <Loader className="h-7 w-7" />
              </div>
            ) : dispensations.length === 0 ? (
              <div className="rounded-xl border border-dashed p-8 text-center">
                <p className="text-sm font-medium text-foreground">
                  No hay dispensaciones registradas
                </p>
              </div>
            ) : (
              <Card>
                <CardContent className="p-0">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Venta</TableHead>
                        <TableHead>Producto</TableHead>
                        <TableHead className="hidden lg:table-cell">Cliente</TableHead>
                        <TableHead className="hidden md:table-cell">Responsable</TableHead>
                        <TableHead className="hidden lg:table-cell">Lotes</TableHead>
                        <TableHead className="hidden md:table-cell">Fecha</TableHead>
                        <TableHead>Estado</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {dispensations.map((record) => (
                        <TableRow key={record.id}>
                          <TableCell>
                            <div className="space-y-1">
                              <p className="font-medium text-foreground">{record.saleCode}</p>
                              <p className="text-xs text-muted-foreground">
                                {record.requiresPrescription ? 'Con receta' : 'Controlado'}
                              </p>
                            </div>
                          </TableCell>
                          <TableCell className="font-medium text-foreground">
                            {record.productName}
                          </TableCell>
                          <TableCell className="hidden lg:table-cell text-muted-foreground">
                            {record.customerName}
                          </TableCell>
                          <TableCell className="hidden md:table-cell text-muted-foreground">
                            {record.cashierName}
                          </TableCell>
                          <TableCell className="hidden lg:table-cell text-muted-foreground">
                            {record.lotCodes.join(', ')}
                          </TableCell>
                          <TableCell className="hidden md:table-cell text-muted-foreground">
                            {formatDateTime(record.dispensedAt)}
                          </TableCell>
                          <TableCell>
                            <div className="flex flex-wrap gap-1">
                              <Badge variant="success">{record.status}</Badge>
                              {record.isControlled && <Badge variant="destructive">Controlado</Badge>}
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            )}
          </div>
        </TabsContent>
      </Tabs>

      <SidePanel open={isCartPanelOpen} onOpenChange={setIsCartPanelOpen}>
        <SidePanelContent className="p-0" onPointerDownOutside={(event) => event.preventDefault()} onEscapeKeyDown={(event) => event.preventDefault()}>
          <form
            className="flex h-full flex-col"
            onSubmit={cartStep === 'products'
              ? (event) => event.preventDefault()
              : checkoutForm.handleSubmit(handleCreateSale)}
          >
            <div className="flex items-center justify-between gap-4 border-b bg-popover px-4 py-3 sm:px-6">
              <div className="space-y-1">
                <div className="flex items-center gap-1.5">
                  <ShoppingCart className="h-4 w-4 text-foreground/80" />
                  <p className="text-base font-semibold text-foreground">Carrito</p>
                </div>
                <p className="text-xs text-muted-foreground">
                  Paso {cartStep === 'products' ? '1 de 2 · Productos' : '2 de 2 · Datos de venta y pagos'}
                  {' · '}{cartMetrics.itemCount} {cartMetrics.itemCount === 1 ? 'producto' : 'productos'}
                </p>
              </div>
              <SidePanelClose asChild>
                <Button type="button" variant="ghost" size="icon" className="h-11 w-11">
                  <X className="h-4 w-4" />
                  <span className="sr-only">Cerrar</span>
                </Button>
              </SidePanelClose>
            </div>

            <div className="flex-1 overflow-y-auto px-4 py-3 sm:px-6 sm:py-4">
              <div className="grid gap-3">
                {cartStep === 'products' && (
                <Card className="p-3 sm:p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <p className="font-medium text-foreground">Productos</p>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setCartItems([])}
                      disabled={cartItems.length === 0}
                    >
                      Vaciar carrito
                    </Button>
                  </div>

                  {cartItems.length === 0 ? (
                    <div className="mt-4 rounded-lg border border-dashed p-6 text-center">
                      <p className="text-sm font-medium text-foreground">
                        Aún no hay ítems en el carrito
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Agrega productos desde el catálogo o{' '}
                        <span className="inline-flex items-center gap-1 font-medium text-foreground/80">
                          <Zap className="h-3.5 w-3.5" />
                          ventas rápidas
                        </span>
                        .
                      </p>
                    </div>
                  ) : (
                    <div className="mt-3 space-y-3">
                      {cartItems.map((item) => {
                        const lineGross = Number(
                          (item.quantity * getCartItemUnitPrice(item)).toFixed(2),
                        )
                        const lineFinal = Number((lineGross - item.discountTotal).toFixed(2))

                        return (
                          <div
                            key={item.cartKey}
                            className="rounded-xl border-2 border-border/80 bg-muted/20 p-3 shadow-sm sm:p-4"
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <p className="truncate font-medium text-foreground">
                                    {isLocalCartProductoRegistrado(item)
                                      ? item.name
                                      : item.descripcion}
                                  </p>
                                  {isLocalCartVentaRapida(item) ? (
                                    <Badge
                                      variant="outline"
                                      className="inline-flex items-center gap-1 border-green-200 bg-green-50 text-green-700 text-[11px]"
                                    >
                                      <Zap className="h-3 w-3" />
                                      Venta rápida
                                    </Badge>
                                  ) : null}
                                </div>
                                <p className="mt-1 text-xs text-muted-foreground break-words">
                                  {formatCurrency(getCartItemUnitPrice(item))} /{' '}
                                  {isLocalCartProductoRegistrado(item)
                                    ? item.presentationName ?? item.unitSymbol
                                    : item.simboloUnidad}
                                </p>
                              </div>

                              <div className="text-right min-w-[120px]">
                                <p className="font-medium text-foreground">
                                  {formatCurrency(lineFinal)}
                                </p>
                                {isLocalCartProductoRegistrado(item) ? (
                                  <p className="mt-1 text-xs text-muted-foreground">
                                    Lote: {item.suggestedLotCode}
                                  </p>
                                ) : null}
                              </div>
                            </div>

                            <div className="mt-2 flex flex-wrap items-end gap-x-4 gap-y-2">
                              {isLocalCartProductoRegistrado(item) &&
                              item.presentationOptions.length > 1 ? (
                                <fieldset className="min-w-0 flex-[1_1_12rem]">
                                  <legend className="mb-1 text-xs font-medium">Presentación</legend>
                                  <div className="flex flex-wrap gap-1.5">
                                    {item.presentationOptions.map((option) => {
                                      const isSelected = option.id === item.presentationId
                                      return (
                                        <Button
                                          key={option.id}
                                          type="button"
                                          size="sm"
                                          variant={isSelected ? 'primary' : 'outline'}
                                          className="min-h-11 h-auto max-w-full whitespace-normal px-2.5 py-2 text-xs"
                                          aria-pressed={isSelected}
                                          onClick={() => {
                                            if (!isSelected) updateCartPresentation(item.cartKey, option.id)
                                          }}
                                        >
                                          {option.name}
                                        </Button>
                                      )
                                    })}
                                  </div>
                                </fieldset>
                              ) : null}

                              <div className="space-y-1">
                                <Label htmlFor={`cart-quantity-${item.cartKey}`} className="text-xs">
                                  Cantidad
                                </Label>
                                <div className="flex items-center gap-1.5">
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="icon"
                                    className="h-11 w-11"
                                    aria-label={`Reducir cantidad de ${isLocalCartProductoRegistrado(item) ? item.name : item.descripcion}`}
                                    onClick={() => updateCartQuantity(item.cartKey, item.quantity - 1)}
                                  >
                                    <Minus className="h-4 w-4" />
                                  </Button>
                                  <Input
                                    id={`cart-quantity-${item.cartKey}`}
                                    type="number"
                                    min={1}
                                    max={Math.max(1, getCartItemMax(item))}
                                    value={item.quantity}
                                    onChange={(event) =>
                                      updateCartQuantity(
                                        item.cartKey,
                                        Number(event.target.value || item.quantity),
                                      )
                                    }
                                    className="h-11 w-14 text-center"
                                    aria-label={`Cantidad de ${isLocalCartProductoRegistrado(item) ? item.name : item.descripcion}`}
                                  />
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="icon"
                                    className="h-11 w-11"
                                    aria-label={`Aumentar cantidad de ${isLocalCartProductoRegistrado(item) ? item.name : item.descripcion}`}
                                    onClick={() => updateCartQuantity(item.cartKey, item.quantity + 1)}
                                    disabled={item.quantity >= getCartItemMax(item)}
                                  >
                                    <Plus className="h-4 w-4" />
                                  </Button>
                                </div>
                              </div>
                            </div>

                            <div className="mt-2 flex flex-wrap items-end gap-3 border-t pt-2">
                              <fieldset className="space-y-1">
                                <legend className="text-xs font-medium">IGV</legend>
                                <div className="flex flex-wrap gap-1.5">
                                  {([
                                    ['GRAVADO', 'Gravado'],
                                    ['EXONERADO', 'Exonerado'],
                                    ['INAFECTO', 'Inafecto'],
                                  ] as const).map(([value, label]) => (
                                    <Button
                                      key={value}
                                      type="button"
                                      size="sm"
                                      variant={item.afectacionIgv === value ? 'primary' : 'outline'}
                                      className="min-h-9 h-9 px-2.5 text-xs"
                                      aria-pressed={item.afectacionIgv === value}
                                      onClick={() => updateCartTax(item.cartKey, { afectacionIgv: value })}
                                    >
                                      {label}
                                    </Button>
                                  ))}
                                </div>
                              </fieldset>
                              {item.afectacionIgv === 'GRAVADO' ? (
                                <div className="w-28 space-y-1">
                                  <Label htmlFor={`cart-igv-${item.cartKey}`} className="text-xs">Tasa (%)</Label>
                                  <Input
                                    id={`cart-igv-${item.cartKey}`}
                                    type="number"
                                    min={0}
                                    max={100}
                                    step="0.01"
                                    inputMode="decimal"
                                    value={item.porcentajeImpuesto}
                                    onChange={(event) => updateCartTax(item.cartKey, { porcentajeImpuesto: Number(event.target.value) })}
                                    className="h-11"
                                  />
                                </div>
                              ) : null}
                              <p className="pb-1 text-xs text-muted-foreground">
                                {item.afectacionIgv === 'GRAVADO'
                                  ? `IGV incluido: ${formatCurrency(getCartItemTaxAmount(item))}`
                                  : item.afectacionIgv === 'EXONERADO' ? 'Operación exonerada de IGV' : 'Operación inafecta de IGV'}
                              </p>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="ml-auto h-9 w-9 shrink-0"
                                aria-label={`Quitar ${isLocalCartProductoRegistrado(item) ? item.name : item.descripcion}`}
                                onClick={() => removeFromCart(item.cartKey)}
                              >
                                <Trash2 className="h-4 w-4" aria-hidden="true" />
                              </Button>
                            </div>




                          </div>
                        )
                      })}
                      <div className="rounded-xl border border-primary/30 bg-primary/5 p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="text-sm font-medium text-foreground">Descuento general de la compra</p>
                            <p className="text-xs text-muted-foreground">
                              Se aplica al total del carrito. Descuento actual: {formatCurrency(cartItems.reduce((sum, item) => sum + item.discountTotal, 0))}
                            </p>
                          </div>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-9 min-h-9 gap-1.5 border-primary/40 px-2.5 text-xs text-primary hover:bg-primary/10"
                            disabled={discountCap.admin === false && discountCap.cap <= 0}
                            aria-expanded={isCartDiscountExpanded}
                            onClick={() => setIsCartDiscountExpanded((current) => !current)}
                          >
                            <Percent className="h-3.5 w-3.5" aria-hidden="true" />
                            {isCartDiscountExpanded ? 'Ocultar' : cartDiscountPercent > 0 ? 'Editar descuento' : 'Aplicar descuento'}
                          </Button>
                        </div>
                        {isCartDiscountExpanded ? (
                          <div className="mt-3 flex flex-wrap items-end gap-2 border-t border-primary/15 pt-3">
                            <div className="w-32 space-y-1">
                              <Label htmlFor="cart-global-discount" className="text-xs">Descuento (%)</Label>
                              <Input
                                key={cartDiscountPercent}
                                id="cart-global-discount"
                                type="number"
                                min={0}
                                max={discountCap.admin ? 100 : discountCap.cap}
                                step="0.01"
                                defaultValue={cartDiscountPercent}
                                className="h-9"
                                onBlur={(event) => applyCartDiscountPercent(Number(event.currentTarget.value))}
                                onKeyDown={(event) => {
                                  if (event.key !== 'Enter') return
                                  event.preventDefault()
                                  applyCartDiscountPercent(Number(event.currentTarget.value))
                                  event.currentTarget.blur()
                                }}
                              />
                            </div>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-9"
                              onClick={() => applyCartDiscountPercent(0)}
                            >
                              Quitar descuento
                            </Button>
                            <p className="text-xs text-muted-foreground sm:ml-auto">
                              {discountCapLabel(discountCap)}
                            </p>
                          </div>
                        ) : null}
                      </div>
                    </div>
                  )}
                </Card>
                )}

                {cartStep === 'checkout' && (
                <>
                <Card className="p-3 sm:p-4">
                  <div className="min-w-0">
                      <p className="font-medium text-foreground">Datos de venta</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {selectedCustomerSnapshot?.nombre ?? selectedCustomer?.name ??
                          (customerSearchClean ? 'Búsqueda de cliente' : 'Venta mostrador')}
                        {' · '}
                        {watchedReceiptType === 'FACTURA'
                          ? 'Factura'
                          : watchedReceiptType === 'BOLETA'
                            ? 'Boleta'
                            : 'Ticket'}
                        {watchedSaleObservaciones.trim() ? ' · Con observaciones' : ''}
                      </p>
                  </div>

                    <div className="mt-3 space-y-3 border-t pt-3">
                      <div className="grid gap-3 md:grid-cols-2">
                    <div className="space-y-2 md:col-span-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="text-sm font-medium">Cliente</label>
                        {customerShowroomHintShown ? (
                          <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                            <UserRound className="h-3.5 w-3.5 text-muted-foreground" />
                            Venta mostrador
                          </span>
                        ) : null}
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-7 px-2 text-[11px] text-muted-foreground"
                          onClick={() =>
                            setIsClassicCustomerPickerOpen((v) => !v)
                          }
                        >
                          {isClassicCustomerPickerOpen
                            ? 'Cerrar lista'
                            : 'Seleccionar de la lista'}
                        </Button>
                      </div>

                      <div className="relative w-full">
                        <div className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-muted-foreground">
                          <Search className="h-4 w-4" />
                        </div>
                        <Input
                          value={customerSearchInput}
                          onChange={(e) => {
                            if (selectedCustomerSnapshot) {
                              setSelectedCustomerSnapshot(null)
                              checkoutForm.setValue('clienteId', 'SHOWROOM', { shouldDirty: false })
                            }
                            setCustomerSearchInput(e.target.value)
                            if (customerManualDocType) setCustomerManualDocType('')
                          }}
                          placeholder="DNI, RUC o documento..."
                          className="h-10 pl-9 pr-3 text-sm"
                          autoComplete="off"
                        />
                      </div>

                      {selectedCustomerSnapshot ? (
                        <div className="flex items-center justify-between gap-3 rounded-xl border border-primary/30 bg-primary/5 p-2.5 sm:p-3">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <BadgeCheck className="h-3.5 w-3.5 shrink-0 text-green-600" />
                              <p className="truncate text-sm font-medium text-foreground">{selectedCustomerSnapshot.nombre}</p>
                            </div>
                            <p className="mt-0.5 text-[11px] text-muted-foreground">
                              {selectedCustomerSnapshot.tipoDocumento} · {selectedCustomerSnapshot.numeroDocumento} · Solo esta venta; no se guarda en Clientes
                            </p>
                          </div>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-8 shrink-0 px-2.5 text-xs"
                            onClick={() => setSelectedCustomerSnapshot(null)}
                          >
                            Quitar
                          </Button>
                        </div>
                      ) : customerSearchClean ? (
                        <div className="space-y-2">
                          {detectedCustomerDocType ? (
                            <div className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground">
                              {detectedCustomerDocType === 'RUC' ? (
                                <Building2 className="h-3.5 w-3.5 text-primary" />
                              ) : (
                                <BadgeCheck className="h-3.5 w-3.5 text-green-600" />
                              )}
                              <span className="font-medium">
                                {detectedCustomerDocType === 'RUC' ? 'RUC' : 'DNI'} detectado
                              </span>
                            </div>
                          ) : resolvedCustomerDocType ? (
                            <div className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground">
                              {resolvedCustomerDocType === 'RUC' ? (
                                <Building2 className="h-3.5 w-3.5 text-primary" />
                              ) : resolvedCustomerDocType === 'DNI' ? (
                                <UserRound className="h-3.5 w-3.5 text-primary" />
                              ) : (
                                <BadgeCheck className="h-3.5 w-3.5 text-primary" />
                              )}
                              <span className="font-medium">
                                {resolvedCustomerDocType} seleccionado manualmente
                              </span>
                            </div>
                          ) : (
                            <div className="space-y-2 rounded-lg border border-dashed border-muted-foreground/30 bg-muted/20 p-2.5">
                              <p className="text-[11px] text-muted-foreground">
                                Documento no identificado automáticamente.
                              </p>
                              <div className="flex flex-wrap items-center gap-2">
                                <Select
                                  value={customerManualDocType}
                                  onValueChange={(v) =>
                                    setCustomerManualDocType(
                                      v as '' | 'DNI' | 'RUC' | 'CE' | 'PASAPORTE' | 'OTRO',
                                    )
                                  }
                                >
                                  <SelectTrigger className="h-8 text-xs">
                                    <SelectValue placeholder="Elegir tipo" />
                                  </SelectTrigger>
                                  <SelectContent>
                                    <SelectItem value="DNI">DNI</SelectItem>
                                    <SelectItem value="RUC">RUC</SelectItem>
                                    <SelectItem value="CE">CE</SelectItem>
                                    <SelectItem value="PASAPORTE">Pasaporte</SelectItem>
                                    <SelectItem value="OTRO">Otro</SelectItem>
                                  </SelectContent>
                                </Select>
                                <span className="text-[11px] text-muted-foreground">
                                  Podrás registrar el cliente después.
                                </span>
                              </div>
                            </div>
                          )}

                          {foundCustomer ? (
                            <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card p-2.5 sm:p-3">
                              <div className="flex min-w-0 items-center gap-3">
                                <div
                                  className={
                                    'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ' +
                                    (resolvedCustomerDocType === 'RUC'
                                      ? 'bg-primary/10 text-primary'
                                      : 'bg-primary/10 text-primary')
                                  }
                                >
                                  {resolvedCustomerDocType === 'RUC' ? (
                                    <Building2 className="h-5 w-5" />
                                  ) : (
                                    <UserRound className="h-5 w-5" />
                                  )}
                                </div>
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    <BadgeCheck className="h-3.5 w-3.5 text-green-600" />
                                    <p className="truncate text-sm font-medium text-foreground">
                                      {foundCustomer.name}
                                    </p>
                                  </div>
                                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                                    {resolvedCustomerDocType
                                      ? `${resolvedCustomerDocType} · `
                                      : ''}
                                    {foundCustomer.documentNumber ?? 'Sin documento'}
                                  </p>
                                </div>
                              </div>
                              <div className="flex items-center gap-2">
                                {selectedCustomer?.id !== foundCustomer.id ? (
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="secondary"
                                    className="h-8 px-2.5 text-xs"
                                    onClick={() => {
                                      setSelectedCustomerSnapshot(null)
                                      checkoutForm.setValue('clienteId', foundCustomer.id, {
                                        shouldDirty: false,
                                      })
                                      setCustomerSearchInput('')
                                      setCustomerManualDocType('')
                                      toast.success('Cliente seleccionado correctamente.', {
                                        description: foundCustomer.name,
                                      })
                                    }}
                                  >
                                    Seleccionar
                                  </Button>
                                ) : (
                                  <Badge variant="success" className="text-[11px] h-6 px-2">
                                    Seleccionado
                                  </Badge>
                                )}
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  className="h-8 w-8 shrink-0"
                                  onClick={() => {
                                    setCustomerSearchInput('')
                                    setCustomerManualDocType('')
                                  }}
                                  aria-label="Quitar búsqueda"
                                >
                                  <X className="h-4 w-4" />
                                </Button>
                              </div>
                            </div>
                          ) : customerSearchClean.length >= 6 ? (
                            <div className="space-y-2">
                              {customerLookupLoading ? (
                                <div className="flex items-center justify-between gap-3 rounded-xl border border-dashed border-primary/40 bg-primary/5 p-2.5 sm:p-3">
                                  <div className="flex min-w-0 items-center gap-3">
                                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                                      <Loader2 className="h-5 w-5 animate-spin" />
                                    </div>
                                    <div className="min-w-0">
                                      <p className="text-sm font-medium text-foreground">
                                        Consultando documento...
                                      </p>
                                      <p className="mt-0.5 text-[11px] text-muted-foreground">
                                        Estamos verificando los datos en RENIEC / SUNAT.
                                      </p>
                                    </div>
                                  </div>
                                </div>
                              ) : null}

                              {customerLookupResult?.source === 'api_peru' && customerLookupResult.found ? (
                                <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card p-2.5 sm:p-3">
                                  <div className="flex min-w-0 items-start gap-3">
                                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-green-600/10 text-green-700">
                                      {customerLookupResult.cliente.tipoPersona === 'JURIDICA' ? (
                                        <Building2 className="h-5 w-5" />
                                      ) : (
                                        <UserRound className="h-5 w-5" />
                                      )}
                                    </div>
                                    <div className="min-w-0">
                                      <div className="flex items-center gap-1.5">
                                        <BadgeCheck className="h-3.5 w-3.5 text-green-600" />
                                        <p className="truncate text-sm font-medium text-foreground">
                                          {customerLookupResult.cliente.tipoPersona === 'JURIDICA'
                                            ? customerLookupResult.cliente.razonSocial
                                            : [customerLookupResult.cliente.nombres, customerLookupResult.cliente.apellidos]
                                                .filter(Boolean)
                                                .join(' ') || 'Cliente encontrado'}
                                        </p>
                                      </div>
                                      <p className="mt-0.5 text-[11px] text-muted-foreground">
                                        {customerLookupResult.cliente.tipoDocumento} ·{' '}
                                        {customerLookupResult.cliente.numeroDocumento}
                                      </p>
                                      {customerLookupResult.cliente.direccion ? (
                                        <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                                          {customerLookupResult.cliente.direccion}
                                        </p>
                                      ) : null}
                                    </div>
                                  </div>
                                  <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="secondary"
                                      className="h-8 gap-1.5 px-2.5 text-xs"
                                      onClick={() => selectCustomerSnapshot(customerLookupResult.cliente)}
                                    >
                                      Usar en esta venta
                                    </Button>
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="outline"
                                      className="h-8 gap-1.5 px-2.5 text-xs"
                                      onClick={() => openRegisterManualFromLookup(customerLookupResult.cliente)}
                                    >
                                      <UserPlus className="h-3.5 w-3.5" />
                                      Registrar cliente
                                    </Button>
                                  </div>
                                </div>
                              ) : null}

                              {!customerLookupLoading &&
                              (!customerLookupResult ||
                                (customerLookupResult.source === 'api_peru' && !customerLookupResult.found)) ? (
                                <div className="flex items-center justify-between gap-3 rounded-xl border border-dashed border-muted-foreground/30 bg-muted/20 p-2.5 sm:p-3">
                                  <div className="flex min-w-0 items-start gap-3">
                                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-muted-foreground/10 text-muted-foreground">
                                      <UserRound className="h-5 w-5" />
                                    </div>
                                    <div className="min-w-0">
                                      <p className="text-sm font-medium text-foreground">
                                        {customerLookupResult?.reason === 'EXTERNAL_ERROR'
                                          ? 'No pudimos consultar el documento en este momento.'
                                          : 'No encontramos este documento.'}
                                      </p>
                                      <p className="mt-0.5 text-[11px] text-muted-foreground">
                                        Puedes continuar como Venta mostrador o registrar el cliente.
                                      </p>
                                    </div>
                                  </div>
                                  <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="outline"
                                      className="h-8 px-2.5 text-xs"
                                      onClick={selectShowroomSale}
                                    >
                                      Venta mostrador
                                    </Button>
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="primary"
                                      className="h-8 gap-1.5 px-2.5 text-xs"
                                      onClick={() => openRegisterManualFromLookup()}
                                    >
                                      <UserPlus className="h-3.5 w-3.5" />
                                      Registrar cliente
                                    </Button>
                                  </div>
                                </div>
                              ) : null}
                            </div>
                          ) : null}
                        </div>
                      ) : null}

                      {isClassicCustomerPickerOpen ? (
                        <div className="rounded-lg border border-border bg-card p-2">
                          <Controller
                            control={checkoutForm.control}
                            name="clienteId"
                            render={({ field }) => (
                              <Select
                                value={field.value || 'SHOWROOM'}
                                onValueChange={(value) => {
                                  setSelectedCustomerSnapshot(null)
                                  field.onChange(value)
                                }}
                              >
                                <SelectTrigger className="h-9">
                                  <SelectValue placeholder="Seleccionar cliente" />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="SHOWROOM">Venta mostrador</SelectItem>
                                  {options.customers.map((customer) => (
                                    <SelectItem key={customer.id} value={customer.id}>
                                      {customer.name}
                                      {customer.documentNumber
                                        ? ` · ${customer.documentNumber}`
                                        : ''}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            )}
                          />
                        </div>
                      ) : null}
                    </div>

                    <div className="min-w-0 md:col-span-2">
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <Label className="text-sm font-medium">Tipo de comprobante</Label>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-8 gap-1.5 px-2.5 text-xs"
                          onClick={() => {
                            setSaleObservacionesDraft(checkoutForm.getValues('observaciones') ?? '')
                            setIsSaleObservacionesDialogOpen(true)
                          }}
                        >
                          <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden="true" />
                          {watchedSaleObservaciones.trim() ? 'Editar observación' : 'Agregar observación'}
                        </Button>
                      </div>
                      <Controller
                        control={checkoutForm.control}
                        name="tipoComprobante"
                        render={({ field }) => (
                          <div className="flex flex-wrap gap-2">
                            {checkoutReceiptTypes.map(({ code, label, Icon }) => (
                              (() => {
                                const allowed = code === 'TICKET' ||
                                  (code === 'BOLETA' && canSelectBoleta) ||
                                  (code === 'FACTURA' && canSelectFactura)
                                return (
                              <Button
                                key={code}
                                type="button"
                                variant={field.value === code ? 'primary' : 'outline'}
                                className="h-10 gap-1.5 px-2.5"
                                aria-pressed={field.value === code}
                                disabled={isSubmitting || !allowed}
                                title={!allowed
                                  ? code === 'FACTURA'
                                    ? 'Selecciona un cliente con RUC para habilitar Factura.'
                                    : 'Selecciona un cliente con DNI o RUC para habilitar Boleta.'
                                  : undefined}
                                onBlur={field.onBlur}
                                onClick={() => field.onChange(code)}
                              >
                                <Icon aria-hidden="true" />
                                {label}
                              </Button>
                                )
                              })()
                            ))}
                          </div>
                        )}
                      />
                      <p className="mt-2 text-xs text-muted-foreground">
                        Ticket no requiere documento. Boleta requiere DNI o RUC; Factura requiere RUC.
                      </p>
                      {receiptCustomerError ? (
                        <p role="alert" className="mt-1 text-xs font-medium text-destructive">
                          {receiptCustomerError}
                        </p>
                      ) : null}
                    </div>

                    {electronicReceiptSelected && electronicReceiptBlocked ? (
                      <div
                        role="alert"
                        className="flex gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 md:col-span-2"
                      >
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        <p>
                          {options.billingSetup
                            ? `Antes de emitir una boleta o factura, completa en Configuración los datos fiscales: ${options.billingSetup.missingFields.join(', ')}. Puedes cambiar a Ticket mientras tanto.`
                            : 'No se pudo validar la configuración fiscal. Actualiza Ventas para comprobarla. Ticket sigue disponible.'}
                        </p>
                      </div>
                    ) : null}
                      </div>
                    </div>
                </Card>

                <Card className="p-3 sm:p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <p className="font-medium text-foreground">Pagos</p>
                    <div className="flex flex-wrap gap-2">
                  {allowsCreditWithoutPayment && paymentFields.length > 0 ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={isSubmitting}
                          onClick={() => {
                            replacePayments([])
                            setExpandedPaymentNotes({})
                          }}
                        >
                          Crédito sin abono
                        </Button>
                      ) : null}
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={isSubmitting || paymentFields.length >= 3}
                        onClick={() => appendPayment(emptyCheckoutPayment, { shouldFocus: false })}
                      >
                        Agregar pago
                      </Button>
                    </div>
                  </div>

                  {selectedCustomer && selectedCustomer.saldoPrepago > 0 ? (
                    <div className="mt-3 rounded-xl border border-violet-300 bg-violet-50/70 p-3 dark:border-violet-800 dark:bg-violet-950/30">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-sm font-medium text-foreground">
                          <Wallet className="h-4 w-4 text-violet-600 dark:text-violet-300" />
                          Saldo a favor disponible: {formatCurrency(selectedCustomer.saldoPrepago)}
                        </div>
                        <Button
                          type="button"
                          variant={walletAmountApplied > 0 ? 'secondary' : 'outline'}
                          size="sm"
                          disabled={isSubmitting || !walletPaymentMethod}
                          onClick={() => setWalletAmount((current) =>
                            current > 0 ? 0 : Math.min(selectedCustomer.saldoPrepago, cartMetrics.total),
                          )}
                        >
                          {walletAmountApplied > 0 ? 'Quitar saldo' : 'Usar saldo'}
                        </Button>
                      </div>
                      {walletAmountApplied > 0 ? (
                        <div className="mt-2 grid gap-1.5 sm:max-w-xs">
                          <Label htmlFor="sale-customer-wallet-amount">Monto de saldo a usar</Label>
                          <Input
                            id="sale-customer-wallet-amount"
                            type="number"
                            inputMode="decimal"
                            min="0"
                            max={Math.min(selectedCustomer.saldoPrepago, cartMetrics.total)}
                            step="0.01"
                            value={walletAmount}
                            disabled={isSubmitting}
                            onChange={(event) => setWalletAmount(Math.max(0, Number(event.target.value) || 0))}
                          />
                        </div>
                      ) : null}
                    </div>
                  ) : null}

                  {allowsCreditWithoutPayment && paymentFields.length === 0 ? (
                    <p className="mt-3 text-sm text-muted-foreground">
                      El saldo restante quedará pendiente para el cliente.
                    </p>
                  ) : null}

                  <div className={paymentFields.length ? 'mt-3 space-y-3' : undefined}>
                    {paymentFields.map((field, index) => {
                      const hasNoteField = expandedPaymentNotes[index] || Boolean(watchedPayments[index]?.observaciones)
                      const hasPaymentMethod = Boolean(selectedPaymentMethods[index])
                      const amountInputId = `sale-payment-amount-${field.id}`
                      return (
                        <div
                          key={field.id}
                          className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 rounded-xl border p-3 sm:grid-cols-[minmax(0,1fr)_auto]"
                        >
                          <fieldset className="col-span-full min-w-0">
                            <legend className="mb-2 text-sm font-medium">
                              Medio de pago
                            </legend>
                            <Controller
                              control={checkoutForm.control}
                              name={`payments.${index}.formaPagoId`}
                              render={({ field: methodField, fieldState }) => (
                                <>
                                  <div className="flex flex-wrap gap-2">
                                    {checkoutPaymentMethods.map(({ code, Icon, selectedClass }) => {
                                      const method = options.paymentMethods.find((option) => option.code === code)
                                      const isSelected = Boolean(method && methodField.value === method.id)
                                      return (
                                        <Button
                                          key={code}
                                          type="button"
                                          variant="outline"
                                          className={`h-11 gap-1.5 px-2.5 ${isSelected ? selectedClass : ''}`}
                                          aria-pressed={isSelected}
                                          disabled={!method || isSubmitting}
                                          onBlur={methodField.onBlur}
                                          onClick={() => {
                                            if (method) methodField.onChange(method.id)
                                          }}
                                        >
                                          <Icon aria-hidden="true" />
                                          {labelForMethodCode(code)}
                                        </Button>
                                      )
                                    })}
                                  </div>
                                  <FieldError message={fieldState.error?.message} />
                                </>
                              )}
                            />
                          </fieldset>

                          <div className="space-y-1.5">
                            <Label htmlFor={amountInputId}>Monto</Label>
                            <Input
                              id={amountInputId}
                              type="number"
                              inputMode="decimal"
                              min="0"
                              step="0.01"
                              disabled={!hasPaymentMethod || isSubmitting}
                              className="h-9"
                              {...checkoutForm.register(`payments.${index}.monto`, {
                                valueAsNumber: true,
                              })}
                            />
                            <FieldError
                              message={checkoutForm.formState.errors.payments?.[index]?.monto?.message}
                            />
                          </div>

                          <div className="flex items-end justify-end">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              onClick={() => removePayment(index)}
                              disabled={paymentFields.length === 1 || isSubmitting}
                              aria-label={`Quitar pago ${index + 1}`}
                              className="h-9 w-9"
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>

                          <div className="col-span-full space-y-1.5">
                            {!hasNoteField ? (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() =>
                                  setExpandedPaymentNotes((prev) => ({ ...prev, [index]: true }))
                                }
                                className="h-8 px-2 gap-1.5"
                              >
                                <MessageSquarePlus className="h-3.5 w-3.5" />
                                <span className="text-xs">Agregar nota al pago</span>
                              </Button>
                            ) : (
                              <div className="space-y-1.5">
                                <div className="flex items-center justify-between">
                                  <label className="text-sm font-medium">Observaciones del pago</label>
                                  {expandedPaymentNotes[index] &&
                                  !watchedPayments[index]?.observaciones ? (
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="sm"
                                      onClick={() => {
                                        checkoutForm.setValue(
                                          `payments.${index}.observaciones`,
                                          '',
                                          { shouldDirty: false },
                                        )
                                        setExpandedPaymentNotes((prev) => {
                                          const n = { ...prev }
                                          delete n[index]
                                          return n
                                        })
                                      }}
                                      className="h-7 px-2 text-xs"
                                    >
                                      Quitar
                                    </Button>
                                  ) : null}
                                </div>
                                <Textarea
                                  {...checkoutForm.register(`payments.${index}.observaciones`)}
                                  placeholder="Notas del cobro o conciliación"
                                  className="min-h-9 h-9 resize-none py-2 leading-5"
                                />
                                <FieldError
                                  message={
                                    checkoutForm.formState.errors.payments?.[index]?.observaciones
                                      ?.message
                                  }
                                />
                              </div>
                            )}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </Card>

                <Card className="p-3">
                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm">
                    <p className="text-muted-foreground">
                      Pagado <span className="font-medium text-foreground">{formatCurrency(totalPaidIncludingWallet)}</span>
                    </p>
                    {estimatedChange > 0 ? (
                      <p className="text-emerald-700 dark:text-emerald-400">
                        Vuelto {formatCurrency(estimatedChange)}
                      </p>
                    ) : estimatedOutstanding > 0 ? (
                      <p className={customerAllowsCredit ? 'text-muted-foreground' : 'text-destructive'}>
                        Saldo {formatCurrency(estimatedOutstanding)}
                      </p>
                    ) : (
                      <Badge variant="success">Pago completo</Badge>
                    )}
                  </div>
                  {walletAmountApplied > 0 ? (
                    <p className="mt-1 text-xs text-violet-700 dark:text-violet-300">
                      Saldo a favor aplicado: {formatCurrency(walletAmountApplied)}
                    </p>
                  ) : null}
                  {paymentBlockingMessage ? (
                    <div className="mt-2 rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive">
                      {paymentBlockingMessage}
                    </div>
                  ) : null}
                </Card>
                </>
                )}
              </div>
            </div>

            <div className="border-t bg-popover px-4 py-3 sm:px-6 sm:py-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-xs text-muted-foreground">
                    Total a cobrar · {cartMetrics.itemCount}{' '}
                    {cartMetrics.itemCount === 1 ? 'producto' : 'productos'}
                  </p>
                  {cartMetrics.taxTotal > 0 ? (
                    <p className="text-xs text-muted-foreground">IGV incluido en los precios: {formatCurrency(cartMetrics.taxTotal)}</p>
                  ) : null}
                  <p className="text-xl font-bold text-foreground tabular-nums">
                    {formatCurrency(cartMetrics.total)}
                  </p>
                </div>
                {cartStep === 'products' ? (
                  <Button
                    type="button"
                    variant="success"
                    className="min-h-11 sm:min-w-[150px]"
                    disabled={isSubmitting || !cartItems.length}
                    onClick={() => setCartStep('checkout')}
                  >
                    Siguiente
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                ) : (
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setCartStep('products')}
                      disabled={isSubmitting}
                    >
                      <ArrowLeft className="h-4 w-4" />
                      Volver a productos
                    </Button>
                    <Button
                      type="submit"
                      variant="success"
                      className="sm:min-w-[220px]"
                      disabled={
                        isSubmitting ||
                        !cartItems.length ||
                        Boolean(paymentBlockingMessage) ||
                        electronicReceiptBlocked
                      }
                    >
                      {isSubmitting ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          Registrando...
                        </>
                      ) : (
                        <>
                          <CreditCard className="h-4 w-4" />
                          Emitir venta
                        </>
                      )}
                    </Button>
                  </div>
                )}
              </div>
            </div>
          </form>
        </SidePanelContent>
      </SidePanel>

      <Dialog open={isSaleObservacionesDialogOpen} onOpenChange={setIsSaleObservacionesDialogOpen}>
        <DialogContent className="w-[calc(100vw-2rem)] sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Observación de la venta</DialogTitle>
            <p className="text-sm text-muted-foreground">Agrega una nota para identificar esta venta. Máximo 255 caracteres.</p>
          </DialogHeader>
          <Textarea
            value={saleObservacionesDraft}
            onChange={(event) => setSaleObservacionesDraft(event.target.value.slice(0, 255))}
            placeholder="Escribe una observación (opcional)"
            className="min-h-28 resize-y"
            maxLength={255}
            autoFocus
          />
          <p className="text-right text-xs text-muted-foreground">{saleObservacionesDraft.length}/255</p>
          <DialogFooter className="gap-2 sm:gap-0">
            {watchedSaleObservaciones.trim() ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  checkoutForm.setValue('observaciones', '', { shouldDirty: true, shouldValidate: true })
                  setIsSaleObservacionesDialogOpen(false)
                }}
              >
                Quitar observación
              </Button>
            ) : null}
            <Button type="button" variant="outline" onClick={() => setIsSaleObservacionesDialogOpen(false)}>
              Cancelar
            </Button>
            <Button
              type="button"
              variant="primary"
              onClick={() => {
                checkoutForm.setValue('observaciones', saleObservacionesDraft.trim(), { shouldDirty: true, shouldValidate: true })
                setIsSaleObservacionesDialogOpen(false)
              }}
            >
              Guardar observación
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={isVentaRapidaDialogOpen}
        onOpenChange={(nextOpen) => {
          setIsVentaRapidaDialogOpen(nextOpen)
          if (!nextOpen) {
            ventaRapidaForm.reset({
              descripcion: '',
              simboloUnidad: VENTA_RAPIDA_DEFAULT_SIMBOLO,
              precioUnitario: 0,
              cantidad: 1,
              descuentoTotal: 0,
            })
          }
        }}
      >
        <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto p-4 sm:p-6">
          <DialogHeader>
            <DialogTitle>
              <span className="inline-flex items-center gap-2">
                <Zap className="h-4 w-4 text-green-700" />
                Agregar venta rápida
              </span>
            </DialogTitle>
            <p className="text-sm text-muted-foreground">
              Ítem ocasional sin catálogo (servicios, delivery, envoltura, etc.). No genera
              movimiento de inventario ni lotes.
            </p>
          </DialogHeader>
          <form
            onSubmit={ventaRapidaForm.handleSubmit(handleAddVentaRapida)}
            className="grid gap-4"
          >
            <div className="space-y-1.5">
              <Label htmlFor="venta-rapida-descripcion">
                Descripción <span className="text-rose-600">*</span>
              </Label>
              <Input
                id="venta-rapida-descripcion"
                autoComplete="off"
                placeholder="Ej. Servicio delivery, Envoltura para regalo..."
                {...ventaRapidaForm.register('descripcion')}
              />
              <FieldError message={ventaRapidaForm.formState.errors.descripcion?.message} />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="venta-rapida-unidad">
                  Unidad de medida <span className="text-rose-600">*</span>
                </Label>
                <Controller
                  control={ventaRapidaForm.control}
                  name="simboloUnidad"
                  render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger id="venta-rapida-unidad" className="h-9">
                        <SelectValue placeholder="Seleccionar unidad" />
                      </SelectTrigger>
                      <SelectContent>
                        {VENTA_RAPIDA_UNIDADES_MEDIDA.map((u) => (
                          <SelectItem key={u.codigo} value={u.simbolo}>
                            {u.nombre} ({u.simbolo})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
                <FieldError message={ventaRapidaForm.formState.errors.simboloUnidad?.message} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="venta-rapida-precio">
                  Precio unitario <span className="text-rose-600">*</span>
                </Label>
                <Input
                  id="venta-rapida-precio"
                  type="number"
                  step="0.01"
                  min={0}
                  className="h-9"
                  {...ventaRapidaForm.register('precioUnitario', { valueAsNumber: true })}
                  onBlur={(event) => {
                    const raw = Number(event.currentTarget.value)
                    if (Number.isFinite(raw)) {
                      ventaRapidaForm.setValue(
                        'precioUnitario',
                        Number(raw.toFixed(2)),
                        { shouldDirty: false },
                      )
                    }
                  }}
                />
                <FieldError message={ventaRapidaForm.formState.errors.precioUnitario?.message} />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="venta-rapida-cantidad">
                  Cantidad <span className="text-rose-600">*</span>
                </Label>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="h-9 w-9"
                    onClick={() => {
                      const current = Number(ventaRapidaForm.getValues('cantidad') ?? 1)
                      ventaRapidaForm.setValue(
                        'cantidad',
                        Math.max(1, Math.floor(current) - 1),
                        { shouldDirty: true, shouldTouch: true },
                      )
                    }}
                  >
                    <Minus className="h-4 w-4" />
                  </Button>
                  <Input
                    id="venta-rapida-cantidad"
                    type="number"
                    min={1}
                    step={1}
                    className="h-9 text-center"
                    {...ventaRapidaForm.register('cantidad', { valueAsNumber: true })}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="h-9 w-9"
                    onClick={() => {
                      const current = Number(ventaRapidaForm.getValues('cantidad') ?? 1)
                      ventaRapidaForm.setValue(
                        'cantidad',
                        Math.max(1, Math.floor(current) + 1),
                        { shouldDirty: true, shouldTouch: true },
                      )
                    }}
                  >
                    <Plus className="h-4 w-4" />
                  </Button>
                </div>
                <FieldError message={ventaRapidaForm.formState.errors.cantidad?.message} />
              </div>
              <div className="space-y-1.5">
                <VentaRapidaDiscountBlock
                  form={ventaRapidaForm}
                  cap={discountCap}
                />
              </div>
            </div>

            <DialogFooter className="sm:justify-end pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsVentaRapidaDialogOpen(false)}
                className="h-9"
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={ventaRapidaForm.formState.isSubmitting}
                className={
                  'h-9 gap-2 bg-green-600 hover:bg-green-700 text-white shadow-md shadow-green-100 transition-all duration-150 ' +
                  (isVentaRapidaSubmittingAnim ? 'scale-95' : 'active:scale-[0.97]')
                }
              >
                {ventaRapidaForm.formState.isSubmitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Agregando...
                  </>
                ) : (
                  <>
                    <ShoppingBasket className="h-4 w-4" />
                    Agregar al carrito
                  </>
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <CustomerFormDialog
        open={customerRegisterOpen}
        onOpenChange={(nextOpen) => {
          setCustomerRegisterOpen(nextOpen)
          if (!nextOpen) {
            setCustomerRegisterInitialValues(null)
          }
        }}
        mode="create"
        initialValues={customerRegisterInitialValues ?? undefined}
        accessToken={accessToken}
        tiposDocumento={tiposDocumento}
        tiposPersona={tiposPersona}
        onSuccess={async (item) => {
          const displayName =
            item.nombreCompleto ??
            item.razonSocial ??
            [item.nombres, item.apellidos].filter(Boolean).join(' ') ??
            'Cliente'
          const shaped: SalesDashboardResponse['options']['customers'][number] = {
            id: item.id,
            name: displayName,
            tipoDocumento: item.tipoDocumento,
            documentNumber: item.numeroDocumento,
            permitirCredito: item.permitirCredito,
            limiteCredito: item.limiteCredito,
            saldoPendiente: item.saldoPendiente,
            saldoPrepago: item.saldoPrepago,
          }
          setRecentlyCreatedCustomers((prev) => [...prev, shaped])
          checkoutForm.setValue('clienteId', item.id, { shouldDirty: false })
          setCustomerSearchInput('')
          setCustomerLookupResult(null)
          setCustomerManualDocType('')
          toast.success('Cliente registrado correctamente.', {
            description: displayName,
          })
        }}
      />

      <ReceiptDialog
        open={isReceiptDialogOpen}
        onOpenChange={(nextOpen) => {
          setIsReceiptDialogOpen(nextOpen)
          if (!nextOpen) {
            setReceiptSale(null)
            setReceiptPayload(null)
          }
        }}
        accessToken={accessToken}
        sale={receiptSale}
        initialReceipt={receiptPayload}
        onUnauthorized={handleUnauthorized}
      />

      <SaleDetailsDialog
        open={Boolean(detailsSale)}
        onOpenChange={(nextOpen) => { if (!nextOpen) setDetailsSale(null) }}
        accessToken={accessToken}
        sale={detailsSale}
      />

      <Dialog open={Boolean(cancelTarget)} onOpenChange={handleCancelDialogOpenChange}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Anular venta</DialogTitle>
          </DialogHeader>

          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Vas a anular la venta{' '}
              <span className="font-medium text-foreground">{cancelTarget?.code}</span>.
              Se revierten los pagos asociados; los productos recibidos quedan en cuarentena para revision.
              La accion queda registrada en auditoria y no se puede deshacer.
            </p>

            <div className="space-y-2">
              <Label htmlFor="cancel-reason">Motivo de la anulación</Label>
              <Textarea
                id="cancel-reason"
                value={cancelReason}
                onChange={(event) => {
                  setCancelReason(event.target.value)
                  if (cancelError) setCancelError(null)
                }}
                maxLength={SALE_CANCEL_REASON_MAX_LENGTH}
                rows={3}
                placeholder="Describe el motivo de la anulación (obligatorio)."
                disabled={isCancelling}
                aria-invalid={Boolean(cancelError)}
              />
              <p className="text-xs text-muted-foreground">
                {cancelReason.trim().length}/{SALE_CANCEL_REASON_MAX_LENGTH} caracteres
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="cancel-notes">Observaciones (opcional)</Label>
              <Input
                id="cancel-notes"
                value={cancelObservaciones}
                onChange={(event) => setCancelObservaciones(event.target.value)}
                maxLength={255}
                placeholder="Detalle adicional para el historial."
                disabled={isCancelling}
              />
            </div>

            {cancelError ? (
              <Alert variant="destructive" aria-live="assertive">
                <AlertDescription>{cancelError}</AlertDescription>
              </Alert>
            ) : null}
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              onClick={() => handleCancelDialogOpenChange(false)}
              disabled={isCancelling}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="danger"
              onClick={() => void handleConfirmCancel()}
              disabled={isCancelling}
            >
              {isCancelling ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Anulando…
                </>
              ) : (
                'Confirmar anulación'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <SaleExchangeDialog
        open={Boolean(exchangeTarget)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setExchangeTarget(null)
        }}
        accessToken={accessToken}
        sale={exchangeTarget ? { id: exchangeTarget.id, code: exchangeTarget.code } : null}
        products={dashboard?.products ?? []}
        paymentMethods={dashboard?.options.paymentMethods ?? []}
        onCompleted={() => loadDashboard({ silent: true })}
        onUnauthorized={handleUnauthorized}
      />
    </div>
  )
}
