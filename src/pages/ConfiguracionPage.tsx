import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Controller, useFieldArray, useForm } from 'react-hook-form'
import { z } from 'zod'
import {
  Award,
  BadgeCheck,
  Building2,
  Download,
  GitBranch,
  ImageUp,
  Package,
  Plus,
  RefreshCcw,
  Search,
  Settings2,
  Trash2,
  Upload,
  Wrench,
  X,
} from 'lucide-react'
import * as XLSX from 'xlsx'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { SidePanel, SidePanelClose, SidePanelContent } from '@/components/ui/side-panel'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { AuthorizationGate } from '@/components/auth/AuthorizationGate'
import { branchesService } from '@/services/branchesService'
import { implementationService } from '@/services/implementationService'
import { companyService } from '@/services/companyService'
import { documentLookupService } from '@/services/documentLookupService'
import { productsService } from '@/services/productsService'
import { systemService, type EnvironmentMode } from '@/services/systemService'
import { rtService } from '@/services/rtService'
import type { InitialInventoryLoadRow } from '@/types/implementation'
import type { CreateProductPayload, ProductCatalogItem } from '@/types/products'
import type { Branch } from '@/types/settings'
import type { TipoEquipo, TipoServicio } from '@/types/rayegotech'
import { formatImplementationMessage, IMPLEMENTATION_MESSAGES } from '@/modules/implementation/messages'
import { ConfiguracionPlataformaPage } from '@/pages/ConfiguracionPlataformaPage'
import { CompanyPlanUsagePanel } from '@/components/settings/CompanyPlanUsagePanel'
import { CompanyLoyaltySettingsPanel } from '@/components/settings/CompanyLoyaltySettingsPanel'
import { useAuth } from '@/hooks/useAuth'
import { useAuthorization } from '@/hooks/useAuthorization'
import { useBusinessFeatures } from '@/hooks/useBusinessFeatures'
import { useHandleUnauthorized } from '@/hooks/useHandleUnauthorized'
import { ApiError, ApiNetworkError } from '@/services/apiClient'
import { toast } from 'sonner'
import type { CompanyProfile, UpdateCompanyProfilePayload } from '@/types/company'
import {
  buildStockAlertRangeLabels,
  DEFAULT_STOCK_ALERT_CONFIG,
  evaluateStockLevel,
  loadStockThresholdBranchConfig,
  loadStockThresholdCompanyConfig,
  saveStockThresholdBranchConfig,
  saveStockThresholdCompanyConfig,
  type StockThresholdConfig,
  type StockThresholdConfigInput,
  validateStockThresholdConfig,
} from '@/lib/stockThresholds'

function formatDateTime(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) {
    return value
  }
  return new Intl.DateTimeFormat('es-PE', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date)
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

function getLoadStatusVariant(status: string) {
  if (status === 'COMPLETADA') return 'success'
  if (status === 'FALLIDA') return 'destructive'
  if (status === 'ANULADA') return 'warning'
  return 'outline'
}

function ProductAutocomplete({
  accessToken,
  value: _value,
  onValueChange,
  onProductSelected,
  placeholder,
}: {
  accessToken: string
  value: string
  onValueChange: (value: string) => void
  onProductSelected?: (product: ProductCatalogItem) => void
  placeholder: string
}) {
  const [query, setQuery] = useState('')
  const [displayValue, setDisplayValue] = useState('')
  const [isOpen, setIsOpen] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [items, setItems] = useState<ProductCatalogItem[]>([])

  useEffect(() => {
    if (!query.trim() || !accessToken) {
      setItems([])
      return
    }

    const handle = window.setTimeout(() => {
      setIsLoading(true)
      productsService
        .list(accessToken, {
          search: query.trim(),
          page: 1,
          pageSize: 12,
          sortBy: 'name',
          sortDir: 'asc',
        })
        .then((response) => setItems(response.items))
        .catch(() => setItems([]))
        .finally(() => setIsLoading(false))
    }, 250)

    return () => window.clearTimeout(handle)
  }, [accessToken, query])

  return (
    <div className="relative">
      <Input
        value={displayValue}
        onChange={(event) => {
          const v = event.currentTarget.value
          setDisplayValue(v)
          setQuery(v)
          setIsOpen(true)
        }}
        onFocus={() => {
          if (query.trim()) setIsOpen(true)
        }}
        onBlur={() => window.setTimeout(() => setIsOpen(false), 120)}
        placeholder={placeholder}
      />
      {isOpen ? (
        <Card className="absolute z-50 mt-1 w-full overflow-hidden p-1 shadow-lg">
          <div className="max-h-72 overflow-y-auto">
            {isLoading ? (
              <div className="flex items-center justify-center py-6">
                <Loader className="h-6 w-6" />
              </div>
            ) : items.length === 0 ? (
              <div className="px-3 py-2 text-sm text-muted-foreground">Sin resultados</div>
            ) : (
              items.map((product) => (
                <button
                  key={product.id}
                  type="button"
                  className="flex w-full items-center justify-between gap-3 rounded-md px-3 py-2 text-left text-sm hover:bg-muted/60"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    onValueChange(product.id)
                    onProductSelected?.(product)
                    setDisplayValue(`${product.name} · ${product.sku}`)
                    setQuery('')
                    setItems([])
                    setIsOpen(false)
                  }}
                >
                  <span className="min-w-0 flex-1 truncate text-foreground">
                    {product.name}
                    <span className="text-muted-foreground"> · {product.sku}</span>
                  </span>
                  <Badge variant={product.status === 'ACTIVO' ? 'success' : 'outline'}>
                    {product.status}
                  </Badge>
                </button>
              ))
            )}
          </div>
        </Card>
      ) : null}
    </div>
  )
}

const initialInventoryItemSchema = z
  .object({
    productoId: z.string().uuid({ message: 'Selecciona un producto.' }),
    presentacionId: z.string().uuid({ message: 'Selecciona una presentación.' }),
    numeroLote: z.string().min(2, 'Ingresa un lote.').max(80, 'Máximo 80 caracteres.'),
    fechaVencimiento: z.string().min(1, 'Ingresa una fecha de vencimiento.'),
    costoUnitario: z.number().min(0, 'El costo debe ser mayor o igual a 0.'),
    cantidad: z.number().int().min(1, 'La cantidad debe ser mayor a 0.'),
  })

const initialInventorySchema = z.object({
  items: z.array(initialInventoryItemSchema).min(1, 'Agrega al menos un lote.'),
})

type InitialInventoryFormValues = z.infer<typeof initialInventorySchema>

const nullableText = (schema: z.ZodTypeAny) =>
  z.preprocess((value) => {
    if (typeof value === 'string' && value.trim() === '') {
      return null
    }
    return value
  }, schema)

const companyProfileSchema = z.object({
  logoUrl: nullableText(z.string().max(500).nullable().optional()),
  razonSocial: z.string().min(3, 'Ingresa la razón social.').max(200),
  nombreComercial: nullableText(z.string().max(200).nullable().optional()),
  ruc: z.string().regex(/^\d{11}$/, 'El RUC debe tener 11 dígitos.'),
  direccionFiscal: nullableText(z.string().max(255).nullable().optional()),
  telefono: nullableText(z.string().max(30).nullable().optional()),
  email: nullableText(z.string().email('Ingresa un correo válido.').max(150).nullable().optional()),
  moneda: z.string().min(3).max(3),
  afectacionIgvVentasPorDefecto: z.enum(['GRAVADO', 'EXONERADO', 'INAFECTO']),
  igvPorDefecto: z
    .number()
    .min(0, 'El IGV debe estar entre 0 y 100.')
    .max(100, 'El IGV debe estar entre 0 y 100.'),
})

type CompanyProfileFormValues = z.infer<typeof companyProfileSchema>

const supportedCurrencies = [
  { code: 'PEN', label: 'Soles' },
  { code: 'USD', label: 'Dólares' },
] as const

const branchFormSchema = z.object({
  nombre: z
    .string({ message: 'El nombre es obligatorio.' })
    .trim()
    .min(2, 'El nombre debe tener al menos 2 caracteres.')
    .max(120, 'Máximo 120 caracteres.'),
  codigo: z
    .string({ message: 'El código es obligatorio.' })
    .trim()
    .min(2, 'El código debe tener al menos 2 caracteres.')
    .max(20, 'Máximo 20 caracteres.')
    .regex(/^[A-Z0-9_-]+$/i, 'Usa letras, números, guion bajo o guion.')
    .transform((value) => value.toUpperCase()),
  direccion: nullableText(z.string().max(255).nullable().optional()),
  ubigeo: nullableText(z.string().regex(/^\d{6}$/, 'El ubigeo debe tener 6 dígitos.').nullable().optional()),
  departamento: nullableText(z.string().max(80).nullable().optional()),
  provincia: nullableText(z.string().max(80).nullable().optional()),
  distrito: nullableText(z.string().max(80).nullable().optional()),
  codigoLocalSunat: z.string().regex(/^\d{4}$/, 'Usa 4 dígitos, por ejemplo 0000.'),
  telefono: nullableText(z.string().max(30).nullable().optional()),
  email: z
    .string()
    .email('Ingresa un correo válido.')
    .max(150)
    .nullable()
    .optional()
    .or(z.literal(''))
    .transform((value) => (value === '' ? null : value)),
  activo: z.boolean().default(true),
})

const branchUpdateSchema = branchFormSchema
  .partial()
  .omit({ codigo: true, activo: true })
  .extend({
    nombre: branchFormSchema.shape.nombre.optional(),
  })

type BranchFormValues = z.infer<typeof branchFormSchema>

function FieldError({ message }: { message?: string }) {
  if (!message) return null
  return <p className="text-xs text-destructive">{message}</p>
}

export function ConfiguracionPage() {
  const authorization = useAuthorization()
  if (authorization.hasAnyRole(['ADMIN_POS'])) return <ConfiguracionPlataformaPage />
  return <ConfiguracionEmpresaPage />
}

function ConfiguracionEmpresaPage() {
  const { session } = useAuth()
  const authorization = useAuthorization()
  const isPlatformAdmin = authorization.hasAnyRole(['ADMIN_POS'])
  const accessToken = session?.accessToken ?? ''
  const branchName = session?.user.branchName ?? ''
  const canEditCompany = authorization.hasAnyRole([
    'ADMIN',
    'ADMIN_EMPRESA',
    'ADMIN_BOTICA',
    'ADMIN_SERVICIO_TECNICO',
  ])
  const canManageCompanyLoyalty =
    !isPlatformAdmin &&
    authorization.hasAnyRole(['ADMIN', 'ADMIN_EMPRESA', 'ADMIN_BOTICA', 'ADMIN_SERVICIO_TECNICO'])
  const canEditBranchInformation = authorization.hasAnyRole([
    'ADMIN',
    'ADMIN_EMPRESA',
    'ADMIN_BOTICA',
    'ADMIN_SERVICIO_TECNICO',
  ])
  const canViewPlanUsage = authorization.hasAnyRole(['ADMIN', 'ADMIN_EMPRESA', 'ADMIN_BOTICA'])
  const { isFeatureEnabled } = useBusinessFeatures()
  const hasEquiposTypesTab = isFeatureEnabled('config_tab_equipment_types')
  const hasServiceTypesTab = isFeatureEnabled('config_tab_service_types')
  const hasRTGeneralTab = isFeatureEnabled('config_section_technical_service')

  const [activeTab, setActiveTab] = useState<
    | 'empresa'
    | 'plan'
    | 'sucursales'
    | 'fidelizacion'
    | 'implementacion'
    | 'inventario'
    | 'herramientas'
    | 'rt-tipos-equipo'
    | 'rt-tipos-servicio'
    | 'rt-general'
  >('empresa')
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [loads, setLoads] = useState<InitialInventoryLoadRow[]>([])
  const [productCache, setProductCache] = useState<Record<string, ProductCatalogItem>>({})
  const [isDrawerOpen, setIsDrawerOpen] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isImporting, setIsImporting] = useState(false)
  const [isDownloadingInitialInventoryTemplate, setIsDownloadingInitialInventoryTemplate] = useState(false)
  const [isCatalogDrawerOpen, setIsCatalogDrawerOpen] = useState(false)
  const [isCatalogImporting, setIsCatalogImporting] = useState(false)
  const [catalogImportSummary, setCatalogImportSummary] = useState<{
    created: number
    skipped: number
    errors: number
    errorDetails: string[]
  } | null>(null)
  const [company, setCompany] = useState<CompanyProfile | null>(null)
  const [deploymentEnvironment, setDeploymentEnvironment] = useState<EnvironmentMode>('unknown')
  const [companyError, setCompanyError] = useState<string | null>(null)
  const [isCompanyLoading, setIsCompanyLoading] = useState(false)
  const [isCompanySubmitting, setIsCompanySubmitting] = useState(false)
  const [isCompanyRucLookup, setIsCompanyRucLookup] = useState(false)
  const [isCompanyLogoUploading, setIsCompanyLogoUploading] = useState(false)
  const [purgeDialogOpen, setPurgeDialogOpen] = useState(false)
  const [purgeConfirmText, setPurgeConfirmText] = useState('')
  const [isPurging, setIsPurging] = useState(false)

  const [branches, setBranches] = useState<Branch[]>([])
  const [isBranchesLoading, setIsBranchesLoading] = useState(false)
  const [branchesError, setBranchesError] = useState<string | null>(null)
  const [isBranchPanelOpen, setIsBranchPanelOpen] = useState(false)
  const [isBranchPanelSubmitting, setIsBranchPanelSubmitting] = useState(false)
  const [selectedBranch, setSelectedBranch] = useState<Branch | null>(null)
  const [isBranchesRefreshing, setIsBranchesRefreshing] = useState(false)

  // ================ RayegoTech: estados tabs RT ================
  const [tiposEquipo, setTiposEquipo] = useState<TipoEquipo[]>([])
  const [tiposEquipoLoading, setTiposEquipoLoading] = useState(false)
  const [isTipoEquipoPanelOpen, setIsTipoEquipoPanelOpen] = useState(false)
  const [isTipoEquipoSaving, setIsTipoEquipoSaving] = useState(false)
  const [nuevoTipoEquipo, setNuevoTipoEquipo] = useState({
    nombre: '',
    descripcion: '',
    activo: true,
  })

  const [tiposServicio, setTiposServicio] = useState<TipoServicio[]>([])
  const [tiposServicioLoading, setTiposServicioLoading] = useState(false)
  const [isTipoServicioPanelOpen, setIsTipoServicioPanelOpen] = useState(false)
  const [isTipoServicioSaving, setIsTipoServicioSaving] = useState(false)
  const [nuevoTipoServicio, setNuevoTipoServicio] = useState({
    nombre: '',
    descripcion: '',
    costoBase: 0,
    activo: true,
  })

  const [garantiaDefaultDias, setGarantiaDefaultDias] = useState<number>(30)
  const [garantiaGuardando] = useState(false)

  const companyId = session?.user.companyId ?? null
  const userBranchId = session?.user.branchId ?? null
  const [stockAlertScope, setStockAlertScope] = useState<'company' | 'branch'>('company')
  const [stockAlertBranchId, setStockAlertBranchId] = useState<string | null>(null)
  const [stockAlertEnabled, setStockAlertEnabled] = useState(DEFAULT_STOCK_ALERT_CONFIG.enabled)
  const [stockAlertCriticalMax, setStockAlertCriticalMax] = useState<number>(DEFAULT_STOCK_ALERT_CONFIG.criticalMax)
  const [stockAlertLowMax, setStockAlertLowMax] = useState<number>(DEFAULT_STOCK_ALERT_CONFIG.lowMax)
  const [stockAlertSavedConfig, setStockAlertSavedConfig] = useState<StockThresholdConfig | null>(null)
  const [isStockAlertLoading, setIsStockAlertLoading] = useState(false)
  const [isStockAlertSaving, setIsStockAlertSaving] = useState(false)
  const [stockAlertDirty, setStockAlertDirty] = useState(false)

  const stockAlertValidation = useMemo(() => {
    const input: StockThresholdConfigInput = {
      enabled: stockAlertEnabled,
      criticalMax: stockAlertCriticalMax,
      lowMax: stockAlertLowMax,
    }
    const validation = validateStockThresholdConfig(input)
    const previewRanges = buildStockAlertRangeLabels(input)
    return { input, validation, previewRanges }
  }, [stockAlertEnabled, stockAlertCriticalMax, stockAlertLowMax])

  const csvInputRef = useRef<HTMLInputElement | null>(null)
  const catalogCsvInputRef = useRef<HTMLInputElement | null>(null)
  const companyLogoInputRef = useRef<HTMLInputElement | null>(null)

  const initialInventoryForm = useForm<InitialInventoryFormValues>({
    resolver: zodResolver(initialInventorySchema),
    defaultValues: {
      items: [
        {
          productoId: '',
          presentacionId: '',
          numeroLote: '',
          fechaVencimiento: '',
          costoUnitario: 0,
          cantidad: 1,
        },
      ],
    },
  })

  const branchForm = useForm<BranchFormValues>({
    resolver: zodResolver(selectedBranch ? branchUpdateSchema : branchFormSchema) as never,
    defaultValues: {
      nombre: '',
      codigo: '',
      direccion: null,
      ubigeo: null,
      departamento: null,
      provincia: null,
      distrito: null,
      codigoLocalSunat: '0000',
      telefono: null,
      email: null,
      activo: true,
    },
    mode: 'onChange',
  })

  const companyForm = useForm<CompanyProfileFormValues>({
    resolver: zodResolver(companyProfileSchema) as never,
    defaultValues: {
      logoUrl: null,
      razonSocial: '',
      nombreComercial: '',
      ruc: '',
      direccionFiscal: '',
      telefono: '',
      email: '',
      moneda: 'PEN',
      afectacionIgvVentasPorDefecto: 'GRAVADO',
      igvPorDefecto: 18,
    },
  })

  const {
    fields: itemFields,
    append: appendItem,
    remove: removeItem,
  } = useFieldArray({
    control: initialInventoryForm.control,
    name: 'items',
  })

  const handleUnauthorized = useHandleUnauthorized('ConfiguracionPage')

  async function loadInitialInventoryLoads() {
    if (!accessToken) return
    setIsLoading(true)
    setError(null)
    try {
      const response = await implementationService.listInitialInventoryLoads(accessToken)
      setLoads(response.rows)
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        await handleUnauthorized()
        return
      }
      setError(getApiErrorMessage(err))
    } finally {
      setIsLoading(false)
    }
  }

  async function loadDeploymentEnvironment() {
    if (!accessToken) {
      setDeploymentEnvironment('unknown')
      return
    }
    try {
      const response = await systemService.getEnvironmentMode({ accessToken })
      setDeploymentEnvironment(response.environment)
    } catch {
      setDeploymentEnvironment('unknown')
    }
  }

  function mapCompanyToFormValues(value: CompanyProfile): CompanyProfileFormValues {
    return {
      logoUrl: value.logoUrl,
      razonSocial: value.razonSocial,
      nombreComercial: value.nombreComercial ?? '',
      ruc: value.ruc,
      direccionFiscal: value.direccionFiscal ?? '',
      telefono: value.telefono ?? '',
      email: value.email ?? '',
      moneda: value.moneda ?? 'PEN',
      afectacionIgvVentasPorDefecto: value.afectacionIgvVentasPorDefecto ?? 'GRAVADO',
      igvPorDefecto: value.igvPorDefecto ?? 18,
    }
  }

  async function loadCompanyProfile() {
    if (!accessToken) {
      return
    }

    setIsCompanyLoading(true)
    setCompanyError(null)

    try {
      const response = await companyService.getProfile(accessToken)
      setCompany(response.company)
      companyForm.reset(mapCompanyToFormValues(response.company))
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        await handleUnauthorized()
        return
      }
      setCompanyError(getApiErrorMessage(err))
    } finally {
      setIsCompanyLoading(false)
    }
  }

  async function verifyCompanyRuc() {
    const ruc = companyForm.getValues('ruc').trim()
    if (!/^\d{11}$/.test(ruc)) {
      toast.error('Ingresa un RUC de 11 dígitos para verificarlo.')
      return
    }
    setIsCompanyRucLookup(true)
    try {
      const response = await documentLookupService.lookup(accessToken, ruc)
      if (!response.found) {
        toast.error(response.reason === 'EXTERNAL_ERROR'
          ? 'No se pudo verificar ahora. Puedes completar los datos fiscales manualmente.'
          : 'No se encontraron datos para ese RUC. Puedes completar los datos fiscales manualmente.')
        return
      }
      const result = response.cliente
      if (result.tipoDocumento !== 'RUC') {
        toast.error('La consulta no devolvió datos de RUC. Completa los datos fiscales manualmente.')
        return
      }
      if (result.razonSocial) companyForm.setValue('razonSocial', result.razonSocial, { shouldDirty: true, shouldValidate: true })
      if (result.direccion) companyForm.setValue('direccionFiscal', result.direccion, { shouldDirty: true, shouldValidate: true })
      const estado = result.estado?.trim().toUpperCase() ?? ''
      const condicion = result.condicion?.trim().toUpperCase() ?? ''
      const requiresReview = (estado && !estado.includes('ACTIVO')) || (condicion && !condicion.includes('HABIDO'))
      const details = [result.estado && `Estado: ${result.estado}`, result.condicion && `Condición: ${result.condicion}`].filter(Boolean).join(' · ')
      if (requiresReview) toast.warning(`RUC encontrado; revisa su estado antes de emitir.${details ? ` ${details}` : ''}`)
      else toast.success(`RUC verificado. Revisa razón social y domicilio antes de guardar.${details ? ` ${details}` : ''}`)
    } catch (error) {
      toast.error(error instanceof Error ? `${error.message}. Puedes completar los datos fiscales manualmente.` : 'No se pudo verificar el RUC. Puedes completar los datos fiscales manualmente.')
    } finally {
      setIsCompanyRucLookup(false)
    }
  }

  async function loadBranches(options?: { silent?: boolean }) {
    if (!accessToken) return
    if (options?.silent) {
      setIsBranchesRefreshing(true)
    } else {
      setIsBranchesLoading(true)
    }
    setBranchesError(null)
    try {
      const items = await branchesService.list(accessToken)
      setBranches(items)
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        await handleUnauthorized()
        return
      }
      setBranchesError(getApiErrorMessage(err))
    } finally {
      setIsBranchesLoading(false)
      setIsBranchesRefreshing(false)
    }
  }

  // ================ RayegoTech: catálogos RT ================
  async function loadTiposEquipo() {
    if (!accessToken) return
    try {
      setTiposEquipoLoading(true)
      const res = await rtService.listTiposEquipo()
      setTiposEquipo(res.items || [])
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        await handleUnauthorized()
        return
      }
      if (!(err instanceof ApiNetworkError) && !(err instanceof ApiError)) throw err
    } finally {
      setTiposEquipoLoading(false)
    }
  }
  async function guardarTipoEquipo() {
    const nombre = nuevoTipoEquipo.nombre.trim()
    if (!nombre) {
      toast.error('Ingresa un nombre para el tipo de equipo.')
      return
    }
    try {
      setIsTipoEquipoSaving(true)
      await rtService.createTipoEquipo({
        nombre,
        descripcion: nuevoTipoEquipo.descripcion.trim() || null,
        activo: nuevoTipoEquipo.activo,
      })
      toast.success('Tipo de equipo creado.')
      setNuevoTipoEquipo({ nombre: '', descripcion: '', activo: true })
      setIsTipoEquipoPanelOpen(false)
      await loadTiposEquipo()
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        await handleUnauthorized()
        return
      }
      toast.error(getApiErrorMessage(err))
    } finally {
      setIsTipoEquipoSaving(false)
    }
  }

  async function loadTiposServicio() {
    if (!accessToken) return
    try {
      setTiposServicioLoading(true)
      const res = await rtService.listTiposServicio()
      setTiposServicio(res.items || [])
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        await handleUnauthorized()
        return
      }
      if (!(err instanceof ApiNetworkError) && !(err instanceof ApiError)) throw err
    } finally {
      setTiposServicioLoading(false)
    }
  }
  async function guardarTipoServicio() {
    const nombre = nuevoTipoServicio.nombre.trim()
    if (!nombre) {
      toast.error('Ingresa un nombre para el tipo de servicio.')
      return
    }
    const costo = Number(nuevoTipoServicio.costoBase || 0)
    if (costo < 0) {
      toast.error('El costo base no puede ser negativo.')
      return
    }
    try {
      setIsTipoServicioSaving(true)
      await rtService.createTipoServicio({
        nombre,
        descripcion: nuevoTipoServicio.descripcion.trim() || null,
        costoBase: costo,
        activo: nuevoTipoServicio.activo,
      })
      toast.success('Tipo de servicio creado.')
      setNuevoTipoServicio({ nombre: '', descripcion: '', costoBase: 0, activo: true })
      setIsTipoServicioPanelOpen(false)
      await loadTiposServicio()
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        await handleUnauthorized()
        return
      }
      toast.error(getApiErrorMessage(err))
    } finally {
      setIsTipoServicioSaving(false)
    }
  }

  async function guardarConfigGarantia() {
    const dias = Number(garantiaDefaultDias || 0)
    if (!Number.isInteger(dias) || dias < 0) {
      toast.error('Los días de garantía deben ser un número entero ≥ 0.')
      return
    }
    toast.info(`Guardar ${dias} días garantía: endpoint /configuracion próximamente.`)
  }

  useEffect(() => {
    void loadInitialInventoryLoads()
    void loadCompanyProfile()
    void loadBranches()
    void loadDeploymentEnvironment()
    // Catálogos de Servicio Técnico: solo si el tipo de empresa los habilita.
    if (hasEquiposTypesTab) void loadTiposEquipo()
    if (hasServiceTypesTab) void loadTiposServicio()
  }, [accessToken, hasEquiposTypesTab, hasServiceTypesTab])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      setIsStockAlertLoading(true)
      try {
        const scopeId =
          stockAlertScope === 'branch'
            ? stockAlertBranchId ?? userBranchId
            : null
        const loaded =
          stockAlertScope === 'branch' && scopeId
            ? loadStockThresholdBranchConfig(scopeId, companyId)
            : loadStockThresholdCompanyConfig(companyId)
        if (cancelled) return
        setStockAlertSavedConfig(loaded)
        const base = loaded
          ? { enabled: loaded.enabled, criticalMax: loaded.criticalMax, lowMax: loaded.lowMax }
          : { ...DEFAULT_STOCK_ALERT_CONFIG }
        setStockAlertEnabled(base.enabled)
        setStockAlertCriticalMax(base.criticalMax)
        setStockAlertLowMax(base.lowMax)
        setStockAlertDirty(false)
      } finally {
        if (!cancelled) setIsStockAlertLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [stockAlertScope, stockAlertBranchId, companyId, userBranchId])

  async function handleSaveStockAlertConfig() {
    const validation = stockAlertValidation.validation
    if (!validation.ok) {
      if (validation.errors.criticalMax) toast.error(validation.errors.criticalMax)
      if (validation.errors.lowMax) toast.error(validation.errors.lowMax)
      return
    }
    setIsStockAlertSaving(true)
    try {
      const input = stockAlertValidation.input
      const scopeId =
        stockAlertScope === 'branch'
          ? stockAlertBranchId ?? userBranchId
          : null
      const saved =
        stockAlertScope === 'branch' && scopeId
          ? saveStockThresholdBranchConfig(scopeId, input, companyId)
          : saveStockThresholdCompanyConfig(input, companyId)
      if (!saved) {
        toast.error('No fue posible guardar la configuración.')
        return
      }
      setStockAlertSavedConfig(saved)
      setStockAlertDirty(false)
      toast.success('Configuración de alertas guardada.')
    } finally {
      setIsStockAlertSaving(false)
    }
  }

  function openEditBranchPanel(branch: Branch) {
    if (!canEditBranchInformation) return
    setSelectedBranch(branch)
    branchForm.reset({
      nombre: branch.nombre,
      codigo: branch.codigo,
      direccion: branch.direccion ?? null,
      ubigeo: branch.ubigeo ?? null,
      departamento: branch.departamento ?? null,
      provincia: branch.provincia ?? null,
      distrito: branch.distrito ?? null,
      codigoLocalSunat: branch.codigoLocalSunat ?? '0000',
      telefono: branch.telefono ?? null,
      email: branch.email ?? null,
      activo: branch.activo,
    })
    setIsBranchPanelOpen(true)
  }

  async function handleBranchSubmit(values: any) {
    const typedValues = values as BranchFormValues
    if (!accessToken) return
    setIsBranchPanelSubmitting(true)
    try {
      if (selectedBranch) {
        const payload = {
          nombre: typedValues.nombre,
          direccion: (typedValues.direccion ?? null) as string | null,
          ubigeo: (typedValues.ubigeo ?? null) as string | null,
          departamento: (typedValues.departamento ?? null) as string | null,
          provincia: (typedValues.provincia ?? null) as string | null,
          distrito: (typedValues.distrito ?? null) as string | null,
          codigoLocalSunat: typedValues.codigoLocalSunat,
          telefono: (typedValues.telefono ?? null) as string | null,
          email: typedValues.email ?? null,
        }
        const updated = await branchesService.update(accessToken, selectedBranch.id, payload)
        toast.success(`Sucursal "${updated.nombre}" actualizada.`)
      } else {
        throw new Error('La creación de sucursales se realiza desde Admin POS.')
      }
      setIsBranchPanelOpen(false)
      setSelectedBranch(null)
      await loadBranches({ silent: true })
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        await handleUnauthorized()
        return
      }
      toast.error(getApiErrorMessage(err))
    } finally {
      setIsBranchPanelSubmitting(false)
    }
  }

  const totals = useMemo(() => {
    const values = initialInventoryForm.getValues()
    const products = new Set(values.items.map((item) => item.productoId).filter(Boolean))
    return {
      rows: values.items.length,
      products: products.size,
      lots: values.items.length,
    }
  }, [initialInventoryForm])

  const isImplementationMode = company?.operationMode === 'IMPLEMENTACION'
  const canUseImplementationTools = deploymentEnvironment === 'development' && isImplementationMode

  useEffect(() => {
    const tabAllowed: Record<typeof activeTab, boolean> = {
      empresa: true,
      plan: canViewPlanUsage,
      sucursales: true,
      fidelizacion: canManageCompanyLoyalty,
      implementacion: !isPlatformAdmin,
      inventario: !isPlatformAdmin,
      herramientas: canUseImplementationTools,
      'rt-tipos-equipo': hasEquiposTypesTab,
      'rt-tipos-servicio': hasServiceTypesTab,
      'rt-general': hasRTGeneralTab,
    }
    setActiveTab((prev) => (tabAllowed[prev] ? prev : 'empresa'))
  }, [canEditCompany, canManageCompanyLoyalty, canUseImplementationTools, hasEquiposTypesTab, hasServiceTypesTab, hasRTGeneralTab, isPlatformAdmin])

  async function handlePurgeTestData() {
    if (!accessToken || !canUseImplementationTools) return
    setIsPurging(true)
    try {
      const response = await implementationService.purgeTestData(accessToken, {
        confirmText: purgeConfirmText,
      })
      toast.success(`Datos de prueba eliminados: ${Object.values(response.deleted).reduce((sum, value) => sum + value, 0)} registros.`)
      setPurgeDialogOpen(false)
      setPurgeConfirmText('')
      await loadInitialInventoryLoads()
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        await handleUnauthorized()
        return
      }
      toast.error(getApiErrorMessage(err))
    } finally {
      setIsPurging(false)
    }
  }

  async function handleCreateInitialInventoryLoad(values: InitialInventoryFormValues) {
    if (!accessToken) return
    setIsSubmitting(true)
    try {
      await implementationService.createInitialInventoryLoad(accessToken, values)
      toast.success('Carga inicial registrada correctamente.')
      setIsDrawerOpen(false)
      initialInventoryForm.reset()
      await loadInitialInventoryLoads()
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        await handleUnauthorized()
        return
      }
      toast.error(getApiErrorMessage(err))
    } finally {
      setIsSubmitting(false)
    }
  }

  function escapeCsv(value: string) {
    const normalized = value ?? ''
    if (/[",\n\r]/.test(normalized)) {
      return `"${normalized.replace(/"/g, '""')}"`
    }
    return normalized
  }

  async function buildInitialInventoryCsvTemplate() {
    const headers = [
      'sku',
      'producto',
      'presentacion',
      'factorABase',
      'cantidad',
      'numeroLote',
      'fechaVencimiento',
      'costoAdquisicion',
    ]

    const lines: string[] = [headers.join(',')]
    const skipped: Array<{ sku: string; name: string }> = []

    let page = 1
    let totalPages = 1

    while (page <= totalPages) {
      const response = await productsService.list(accessToken, {
        search: '',
        page,
        pageSize: 200,
        sortBy: 'name',
        sortDir: 'asc',
      })

      totalPages = response.pagination.totalPages

      for (const product of response.items) {
        const purchasePresentation = product.packaging.presentations.find(
          (entry) => entry.id === product.packaging.purchasePresentationId && Boolean(entry.factorToBase && entry.factorToBase > 0),
        )

        if (!purchasePresentation) {
          skipped.push({ sku: product.sku, name: product.name })
          continue
        }

        lines.push(
          [
            escapeCsv(product.sku),
            escapeCsv(product.name),
            escapeCsv(purchasePresentation.name),
            String(purchasePresentation.factorToBase),
            '',
            '',
            '',
            '',
          ].join(','),
        )
      }

      page += 1
    }

    return {
      content: `${lines.join('\n')}\n`,
      skipped,
    }
  }

  async function downloadCsvTemplate() {
    if (!accessToken) return
    setIsDownloadingInitialInventoryTemplate(true)
    try {
      const { content, skipped } = await buildInitialInventoryCsvTemplate()
      const blob = new Blob([content], { type: 'text/csv;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = 'rayego-carga-inicial-inventario.csv'
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)

      if (skipped.length) {
        toast.warning(
          `Se omitieron ${skipped.length} productos sin equivalencias válidas. Configura presentaciones/conversiones en Productos para incluirlos.`,
        )
      }
    } catch (err) {
      toast.error(getApiErrorMessage(err))
    } finally {
      setIsDownloadingInitialInventoryTemplate(false)
    }
  }

  function parseCsv(content: string) {
    const lines = content
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)

    if (!lines.length) {
      throw new Error(
        formatImplementationMessage(
          'INVALID_FILE',
          'El archivo CSV está vacío.',
        ),
      )
    }

    const delimiter = lines[0]?.includes(';') ? ';' : ','
    const headers = lines[0].split(delimiter).map((header) => header.trim())
    const expectedHeadersNew = [
      'sku',
      'producto',
      'presentacion',
      'factorabase',
      'cantidad',
      'numerolote',
      'fechavencimiento',
      'costoadquisicion',
    ]

    const expectedHeadersOld = [
      'sku',
      'numerolote',
      'fechavencimiento',
      'costounitario',
      'cantidad',
    ]

    const normalizedHeaders = headers.map((header) => header.toLowerCase())
    const hasNewFormat = expectedHeadersNew.every((header) => normalizedHeaders.includes(header))
    const hasOldFormat = expectedHeadersOld.every((header) => normalizedHeaders.includes(header))

    if (!hasNewFormat && !hasOldFormat) {
      const missingNew = expectedHeadersNew.filter((header) => !normalizedHeaders.includes(header))
      const missingOld = expectedHeadersOld.filter((header) => !normalizedHeaders.includes(header))
      throw new Error(
        formatImplementationMessage(
          'INVALID_FILE',
          `Faltan columnas en el CSV. Nuevo formato: ${missingNew.join(', ')}. Formato anterior: ${missingOld.join(', ')}.`,
        ),
      )
    }

    const headerIndex = Object.fromEntries(
      normalizedHeaders.map((header, index) => [header, index]),
    ) as Record<string, number>

    return lines.slice(1).map((line, rowIndex) => {
      const columns = line.split(delimiter).map((col) => col.trim())
      const get = (key: string) => columns[headerIndex[key]] ?? ''
      if (hasNewFormat) {
        return {
          row: rowIndex + 2,
          format: 'new' as const,
          sku: get('sku'),
          producto: get('producto'),
          presentacion: get('presentacion'),
          factorABase: get('factorabase'),
          cantidad: get('cantidad'),
          numeroLote: get('numerolote'),
          fechaVencimiento: get('fechavencimiento'),
          costoAdquisicion: get('costoadquisicion'),
        }
      }

      return {
        row: rowIndex + 2,
        format: 'old' as const,
        sku: get('sku'),
        cantidad: get('cantidad'),
        numeroLote: get('numerolote'),
        fechaVencimiento: get('fechavencimiento'),
        costoAdquisicion: get('costounitario'),
      }
    })
  }

  async function resolveProductBySku(sku: string, skuCache: Map<string, ProductCatalogItem>) {
    const normalizedSku = sku.trim()
    if (!normalizedSku) {
      throw new Error('SKU vacío.')
    }

    const cached = skuCache.get(normalizedSku.toLowerCase())
    if (cached) {
      return cached
    }

    const response = await productsService.list(accessToken, {
      search: normalizedSku,
      page: 1,
      pageSize: 30,
      sortBy: 'name',
      sortDir: 'asc',
    })
    const product =
      response.items.find((item) => item.sku.toLowerCase() === normalizedSku.toLowerCase()) ?? null

    if (!product) {
      throw new Error(IMPLEMENTATION_MESSAGES.SKU_NOT_FOUND)
    }

    skuCache.set(normalizedSku.toLowerCase(), product)
    setProductCache((prev) => ({ ...prev, [product.id]: product }))
    return product
  }

  async function handleCsvImport(file: File) {
    if (!accessToken) return
    setIsImporting(true)

    try {
      const text = await file.text()
      const rows = parseCsv(text)
      const skuCache = new Map<string, ProductCatalogItem>()

      const items: InitialInventoryFormValues['items'] = []

      for (const row of rows) {
        let product: ProductCatalogItem
        try {
          product = await resolveProductBySku(row.sku, skuCache)
        } catch (err) {
          const message = err instanceof Error ? err.message : 'Producto no encontrado.'
          throw new Error(`Fila ${row.row}: ${message}`)
        }

        let presentationId = product.packaging.purchasePresentationId ?? product.packaging.basePresentationId ?? ''

        if (row.format === 'new') {
          const expectedName = product.name.trim().toLowerCase()
          const providedName = row.producto.trim().toLowerCase()
          if (expectedName !== providedName) {
            throw new Error(`Fila ${row.row}: El nombre del producto no coincide con el catálogo.`)
          }

          const presentationName = row.presentacion.trim()
          if (!presentationName) {
            throw new Error(`Fila ${row.row}: La presentación es obligatoria.`)
          }

          const presentation =
            product.packaging.presentations.find(
              (entry) => entry.name.trim().toLowerCase() === presentationName.toLowerCase(),
            ) ?? null

          if (!presentation) {
            throw new Error(`Fila ${row.row}: La presentación no pertenece al producto.`)
          }

          if (!presentation.factorToBase || presentation.factorToBase <= 0) {
            throw new Error(`Fila ${row.row}: La presentación no tiene un factor válido.`)
          }

          const providedFactor = Number(row.factorABase)
          if (
            !Number.isFinite(providedFactor) ||
            Math.floor(providedFactor) !== Math.floor(presentation.factorToBase)
          ) {
            throw new Error(`Fila ${row.row}: El factor a base no coincide con el maestro del producto.`)
          }

          presentationId = presentation.id
        }

        if (!presentationId) {
          throw new Error(`Fila ${row.row}: No se pudo resolver una presentación válida para el producto.`)
        }
        const quantity = Number(row.cantidad)
        const unitCost = Number(row.costoAdquisicion)
        if (!Number.isFinite(quantity) || quantity <= 0 || !Number.isInteger(quantity)) {
          throw new Error(`Fila ${row.row}: La cantidad debe ser un entero mayor a 0.`)
        }
        if (!Number.isFinite(unitCost) || unitCost < 0) {
          throw new Error(`Fila ${row.row}: El costo unitario debe ser mayor o igual a 0.`)
        }

        items.push({
          productoId: product.id,
          presentacionId: presentationId,
          numeroLote: row.numeroLote,
          fechaVencimiento: row.fechaVencimiento,
          costoUnitario: unitCost,
          cantidad: quantity,
        })
      }

      initialInventoryForm.reset({ items })
      toast.success(`Se importaron ${items.length} filas. Revisa y registra la carga.`)
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'No se pudo importar el archivo.'
      toast.error(`${IMPLEMENTATION_MESSAGES.INVALID_FILE}\n\n${detail}`)
    } finally {
      setIsImporting(false)
      if (csvInputRef.current) {
        csvInputRef.current.value = ''
      }
    }
  }

  function buildProductCatalogTemplate() {
    const packagingHeaders = Array.from({ length: 4 }, (_, index) => {
      const step = index + 1
      return [
        `presentacion${step}`,
        `permiteCompra${step}`,
        `permiteVenta${step}`,
        `precioVenta${step}`,
        `cantidadEquivalencia${step}`,
      ]
    }).flat()
    const packagingExample = [
      'Caja', 'SI', 'NO', '', '10',
      'Blíster', 'NO', 'SI', '9.00', '10',
      'Cápsula', 'NO', 'SI', '1.00', '',
      '', '', '', '', '',
    ]
    return [
      [
        'sku',
        'codigoBarras',
        'nombre',
        'categoria',
        'laboratorio',
        'tipoComercial',
        'principioActivo',
        'unidadNombre',
        'unidadSimbolo',
        'requiereReceta',
        'esControlado',
        'descripcion',
        'concentracion',
        'registroSanitario',
        ...packagingHeaders,
      ],
      [
        'EJEMPLO-AMOX-500MG',
        '7750001234567',
        'Amoxicilina 500 mg [EJEMPLO - NO IMPORTAR]',
        'ANTIBIÓTICOS',
        'LABORATORIO FARMA S.A.',
        'Genérico',
        'Amoxicilina',
        'Cápsula',
        'cap',
        'SI',
        'NO',
        'Antibiótico betalactámico de amplio espectro. Unidad base = 1 cápsula. 1 blíster = 10 cápsulas · 1 caja = 10 blísteres · 1 caja = 100 cápsulas.',
        '500 mg',
        'RS-PER-2026-0012345',
        ...packagingExample,
      ],
    ]
  }

  function buildProductCatalogInstructions() {
    return [
      ['HOJA DE INSTRUCCIONES — Productos y presentaciones de empaque'],
      [],
      ['ANTES DE EMPEZAR'],
      ['1. Completa la hoja "Productos". La fila 2 es un ejemplo y se omite al importar.'],
      ['2. Cada fila representa un producto y admite hasta 4 presentaciones, en orden de mayor a menor.'],
      ['3. La importación crea el catálogo y la cadena de empaque. No crea stock, lotes ni movimientos.'],
      ['4. Para registrar existencias usa por separado la opción "Carga inicial de inventario".'],
      ['5. Categorías, laboratorios, presentaciones y unidades se crean si aún no existen.'],
      ['6. Tipo comercial y principio activo deben existir previamente en el Centro de Maestros.'],
      ['7. El costo del stock inicial se registra después, junto con el lote y su vencimiento.'],
      [],
      ['COLUMNAS GENERALES'],
      ['COLUMNA', 'REQUI?', 'FORMATO', 'DESCRIPCIÓN Y EJEMPLO'],
      ['sku', '✅ SI', 'texto ÚNICO', 'Código interno que solicita la importación masiva. No se puede repetir. Ej: AMOX-500-CAP'],
      ['codigoBarras', '— opcional', 'texto numérico', 'Código EAN-13 / GTIN si lo tiene. Dejar vacío si no.'],
      ['nombre', '✅ SI', 'texto', 'Nombre del producto como aparecerá en la venta. Ej: Amoxicilina 500 mg'],
      ['categoria', '✅ SI', 'texto', 'Nombre de la categoría. Se crea automáticamente si no existe. Ej: ANTIBIÓTICOS'],
      ['laboratorio', '— opcional', 'texto', 'Nombre del laboratorio. Se crea automáticamente si no existe.'],
      ['tipoComercial', '✅ SI', 'texto (exacto)', 'Nombre exacto registrado en maestro Tipos Comerciales. Ej: Genérico / Marca / Similar'],
      ['principioActivo', '✅ SI', 'texto (exacto)', 'Nombre exacto registrado en maestro Principios Activos. Ej: Amoxicilina'],
      ['unidadNombre', '✅ SI', 'texto', 'Unidad base de conteo. Se crea auto. Ej: Cápsula / Tableta / Mililitro / Unidad'],
      ['unidadSimbolo', '✅ SI', 'texto corto', 'Símbolo / abreviatura de la unidad. Ej: cap / tab / ml / und'],
      ['requiereReceta', '✅ SI', 'SI / NO', '¿Requiere receta médica para vender? Valores válidos: SI / NO / 1 / 0 / VERDADERO / FALSO'],
      ['esControlado', '✅ SI', 'SI / NO', '¿Producto de control especial (CIS, antibiótico controlado)? Valores válidos = mismas reglas que requiereReceta.'],
      ['descripcion', '— opcional', 'texto', 'Texto libre que aparece en la ficha del producto.'],
      ['concentracion', '— opcional', 'texto', 'Concentración del principio activo. Ej: 500 mg / 250 mg / 120 ml'],
      ['registroSanitario', '— opcional', 'texto', 'Número de registro sanitario de DIGEMID/MINSA si corresponde.'],
      [],
      ['PRESENTACIONES DE EMPAQUE (repite el bloque 1–4)'],
      ['presentacionN', 'Nombre exacto o nuevo nombre del empaque. Ordena de mayor a menor y deja espacios vacíos al final.'],
      ['permiteCompraN', 'SI/NO. Al menos una debe ser SI; la primera presentación debe ser la de compra.'],
      ['permiteVentaN', 'SI/NO. Al menos una debe ser SI.'],
      ['precioVentaN', 'Precio en soles si permiteVentaN=SI; déjalo vacío si no se vende.'],
      ['cantidadEquivalenciaN', 'Unidades de la siguiente presentación. Entero mayor que cero; vacío solo en el último paso.'],
      ['La última presentación es la unidad base. unidadNombre y unidadSimbolo describen esa unidad.'],
      ['Ejemplo: Caja (compra) → 10 blísteres; Blíster (venta) → 10 cápsulas; Cápsula (venta/base).'],
      [],
      ['VALIDACIONES'],
      ['• SKU único y obligatorio. Debe coincidir con el identificador que se usará en Productos.'],
      ['• Cada producto requiere al menos una presentación de compra y una de venta.'],
      ['• Cada presentación habilitada para venta requiere precio. Usa números decimales sin texto ni símbolo S/.'],
      ['• Evita repetir una presentación en dos pasos del mismo producto.'],
      ['• Marca SI o NO en los permisos de cada presentación que llenes.'],
      ['• La fila de ejemplo se omite automáticamente por su SKU y nombre.'],
    ]
  }

  function downloadProductCatalogTemplate() {
    const workbook = XLSX.utils.book_new()
    const worksheet = XLSX.utils.aoa_to_sheet(buildProductCatalogTemplate())
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Productos')
    const instructionsSheet = XLSX.utils.aoa_to_sheet(buildProductCatalogInstructions())
    XLSX.utils.book_append_sheet(workbook, instructionsSheet, 'INSTRUCCIONES')
    const content = XLSX.write(workbook, {
      bookType: 'xlsx',
      type: 'array',
    })
    const blob = new Blob([content], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'rayego-importar-catalogo-productos-template.xlsx'
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
  }

  function parseBooleanCell(value: string): boolean | null {
    const normalized = value.trim().toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    if (['1', 'SI', 'S', 'TRUE', 'VERDADERO', 'YES'].includes(normalized)) return true
    if (['0', 'NO', 'N', 'FALSE', 'FALSO'].includes(normalized)) return false
    return null
  }

  function normalizeMasterKey(value: string) {
    return value.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  }

  function isExampleNoImportRow(entry: {
    sku: string
    nombre: string
  }) {
    const marker = 'EJEMPLO - NO IMPORTAR'
    const check = (v: string) =>
      v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().includes(marker)
    return check(entry.sku) || check(entry.nombre)
  }

  function normalizeCell(value: unknown) {
    if (value === null || value === undefined) return ''
    return String(value).trim()
  }

  function ensureProductCatalogHeaders(headers: string[]) {
    const expectedHeaders = [
      'sku',
      'codigobarras',
      'nombre',
      'categoria',
      'laboratorio',
      'principioactivo',
      'unidadnombre',
      'unidadsimbolo',
      'requierereceta',
      'escontrolado',
      'descripcion',
      'concentracion',
      'registrosanitario',
    ]

    const hasCommercialTypeHeader =
      headers.includes('tipocomercial') || headers.includes('tipomedicamento')
    const missing = expectedHeaders.filter((header) => !headers.includes(header))
    if (!hasCommercialTypeHeader) {
      missing.push('tipocomercial')
    }
    const hasPackagingColumns = headers.includes('presentacion1')
    if (hasPackagingColumns) {
      for (let step = 1; step <= 4; step += 1) {
        for (const header of [
          `presentacion${step}`,
          `permitecompra${step}`,
          `permiteventa${step}`,
          `precioventa${step}`,
          `cantidadequivalencia${step}`,
        ]) {
          if (!headers.includes(header)) missing.push(header)
        }
      }
    } else if (!headers.includes('presentacion')) {
      missing.push('presentacion1 (o presentacion para plantillas antiguas)')
    }
    if (missing.length) {
      throw new Error(`Faltan columnas en el archivo: ${missing.join(', ')}`)
    }
  }

  function parseProductCatalogSpreadsheet(buffer: ArrayBuffer) {
    const workbook = XLSX.read(buffer, { type: 'array' })
    const sheetName = workbook.SheetNames[0]
    if (!sheetName) {
      throw new Error('El archivo Excel no contiene hojas.')
    }

    const sheet = workbook.Sheets[sheetName]
    const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' })
    if (!rows.length) {
      throw new Error('El archivo Excel está vacío.')
    }

    const normalizedHeaders = rows[0]?.map((cell) => normalizeMasterKey(normalizeCell(cell))) ?? []
    ensureProductCatalogHeaders(normalizedHeaders)

    const headerIndex = Object.fromEntries(
      normalizedHeaders.map((header, index) => [header, index]),
    ) as Record<string, number>

    return rows
      .slice(1)
      .map((cols, rowIndex) => {
        const get = (key: string) => normalizeCell(cols[headerIndex[key]])
        const packagingSlots = Array.from({ length: 4 }, (_, index) => {
          const step = index + 1
          return {
            presentacion: get(`presentacion${step}`),
            permiteCompra: get(`permitecompra${step}`),
            permiteVenta: get(`permiteventa${step}`),
            precioVenta: get(`precioventa${step}`),
            cantidadEquivalencia: get(`cantidadequivalencia${step}`),
          }
        })
        const firstEmptyPackagingIndex = packagingSlots.findIndex((entry) => entry.presentacion === '')
        const packagingHasGap = firstEmptyPackagingIndex >= 0 && packagingSlots
          .slice(firstEmptyPackagingIndex + 1)
          .some((entry) => Object.values(entry).some((value) => value !== ''))
        const packagingRows = packagingSlots.filter((entry) => Object.values(entry).some((value) => value !== ''))
        const legacyPresentation = get('presentacion')
        const packaging = packagingRows.length > 0
          ? packagingRows
          : legacyPresentation
            ? [{
                presentacion: legacyPresentation,
                permiteCompra: 'SI',
                permiteVenta: 'SI',
                precioVenta: get('precioventa'),
                cantidadEquivalencia: '',
              }]
            : []

        return {
          row: rowIndex + 2,
          sku: get('sku'),
          codigoBarras: get('codigobarras'),
          nombre: get('nombre'),
          categoria: get('categoria'),
          laboratorio: get('laboratorio'),
          tipoMedicamento: get('tipocomercial') || get('tipomedicamento'),
          principioActivo: get('principioactivo'),
          presentacionesEmpaque: packaging,
          presentacionesEmpaqueConHueco: packagingHasGap,
          unidadNombre: get('unidadnombre'),
          unidadSimbolo: get('unidadsimbolo'),
          precioVenta: get('precioventa'),
          requiereReceta: get('requierereceta'),
          esControlado: get('escontrolado'),
          descripcion: get('descripcion'),
          concentracion: get('concentracion'),
          registroSanitario: get('registrosanitario'),
        }
      })
      .filter((entry) =>
        Object.entries(entry).some(([key, value]) => key !== 'row' && String(value).trim() !== ''),
      )
  }

  async function parseProductCatalogFile(file: File) {
    const extension = file.name.split('.').pop()?.toLowerCase() ?? ''
    if (extension === 'xlsx') {
      return parseProductCatalogSpreadsheet(await file.arrayBuffer())
    }

    if (file.type.includes('spreadsheet') || file.type.includes('excel') || file.type === '') {
      return parseProductCatalogSpreadsheet(await file.arrayBuffer())
    }

    throw new Error('Formato de archivo no soportado. Usa únicamente archivos Excel (.xlsx).')
  }

  async function handleProductCatalogImport(file: File) {
    if (!accessToken) return
    setIsCatalogImporting(true)
    setCatalogImportSummary(null)

    try {
      const [
        categoriesResponse,
        laboratoriesResponse,
        commercialTypesResponse,
        activePrinciplesResponse,
        presentationsResponse,
        unitsResponse,
      ] =
        await Promise.all([
          productsService.listMasterCategories(accessToken),
          productsService.listMasterLaboratories(accessToken),
          productsService.listMasterCommercialTypes(accessToken),
          productsService.listMasterActivePrinciples(accessToken),
          productsService.listMasterPresentations(accessToken),
          productsService.listMasterUnits(accessToken),
        ])

      const categoriesByName = new Map(
        categoriesResponse.rows.map((row) => [normalizeMasterKey(row.nombre), row]),
      )
      const labsByName = new Map(
        laboratoriesResponse.rows.map((row) => [normalizeMasterKey(row.nombre), row]),
      )
      const medicationTypesByName = new Map(
        commercialTypesResponse.rows.map((row) => [normalizeMasterKey(row.nombre), row]),
      )
      const activePrinciplesByName = new Map(
        activePrinciplesResponse.rows.map((row) => [normalizeMasterKey(row.nombre), row]),
      )
      const presentationsByName = new Map(
        presentationsResponse.rows.map((row) => [normalizeMasterKey(row.nombre), row]),
      )
      const unitsByName = new Map(
        unitsResponse.rows.map((row) => [normalizeMasterKey(row.nombre), row]),
      )

      const rows = await parseProductCatalogFile(file)

      let created = 0
      let skipped = 0
      let errors = 0
      const errorDetails: string[] = []
      const skuInFile = new Set<string>()

      const pushError = (row: number, message: string) => {
        errors += 1
        if (errorDetails.length < 20) {
          errorDetails.push(`Fila ${row}: ${message}`)
        }
      }

      for (const row of rows) {
        try {
          if (isExampleNoImportRow(row)) {
            skipped += 1
            continue
          }

          const rawSku = row.sku.trim()
          if (!rawSku) {
            pushError(row.row, 'El SKU es obligatorio. Usa un código único para el producto.')
            continue
          }

          const sku = rawSku.toUpperCase()
          if (skuInFile.has(sku)) {
            pushError(
              row.row,
              formatImplementationMessage(
                'INVALID_FILE',
                'El SKU está duplicado en el archivo.',
              ),
            )
            continue
          }
          skuInFile.add(sku)

          const productName = row.nombre.trim()
          if (!productName) {
            pushError(
              row.row,
              formatImplementationMessage(
                'INVALID_REQUIRED_FIELD',
                'Campo: Nombre',
              ),
            )
            continue
          }

          const categoryName = row.categoria.trim()
          if (!categoryName) {
            pushError(
              row.row,
              formatImplementationMessage(
                'INVALID_REQUIRED_FIELD',
                'Campo: Categoría',
              ),
            )
            continue
          }

          const categoryKey = normalizeMasterKey(categoryName)
          let category = categoriesByName.get(categoryKey) ?? null
          if (!category) {
            try {
              await productsService.createMasterCategory(accessToken, { nombre: categoryName })
            } catch (err) {
              if (!(err instanceof ApiError && err.status === 409)) {
                throw err
              }
            }

            const refreshed = await productsService.listMasterCategories(accessToken)
            refreshed.rows.forEach((entry) =>
              categoriesByName.set(normalizeMasterKey(entry.nombre), entry),
            )
            category = categoriesByName.get(categoryKey) ?? null
          }

          if (!category) {
            pushError(row.row, IMPLEMENTATION_MESSAGES.CATEGORY_NOT_FOUND)
            continue
          }

          const unitName = row.unidadNombre.trim()
          const unitSymbol = row.unidadSimbolo.trim()
          if (!unitName || !unitSymbol) {
            pushError(
              row.row,
              formatImplementationMessage(
                'INVALID_REQUIRED_FIELD',
                'Campos: Unidad de medida (Nombre y símbolo)',
              ),
            )
            continue
          }

          let unit = unitsByName.get(normalizeMasterKey(unitName)) ?? null
          if (!unit) {
            try {
              const result = await productsService.createMasterUnit(accessToken, {
                nombre: unitName,
                simbolo: unitSymbol,
              })
              const refreshed = await productsService.listMasterUnits(accessToken)
              refreshed.rows.forEach((entry) => {
                unitsByName.set(normalizeMasterKey(entry.nombre), entry)
              })
              unit =
                refreshed.rows.find((entry) => entry.id === result.id) ??
                unitsByName.get(normalizeMasterKey(unitName)) ??
                null
            } catch (err) {
              if (err instanceof ApiError && err.status === 409) {
                const refreshed = await productsService.listMasterUnits(accessToken)
                refreshed.rows.forEach((entry) => {
                  unitsByName.set(normalizeMasterKey(entry.nombre), entry)
                })
                unit = unitsByName.get(normalizeMasterKey(unitName)) ?? null
              } else {
                throw err
              }
            }
          }

          if (!unit) {
            pushError(row.row, IMPLEMENTATION_MESSAGES.UNIT_NOT_FOUND)
            continue
          }

          const laboratoryName = row.laboratorio.trim()
          let labId: string | undefined
          if (laboratoryName) {
            const labKey = normalizeMasterKey(laboratoryName)
            let lab = labsByName.get(labKey) ?? null
            if (!lab) {
              try {
                const result = await productsService.createMasterLaboratory(accessToken, {
                  nombre: laboratoryName,
                })
                const refreshed = await productsService.listMasterLaboratories(accessToken)
                refreshed.rows.forEach((entry) =>
                  labsByName.set(normalizeMasterKey(entry.nombre), entry),
                )
                lab = refreshed.rows.find((entry) => entry.id === result.id) ?? null
              } catch (err) {
                if (err instanceof ApiError && err.status === 409) {
                  const refreshed = await productsService.listMasterLaboratories(accessToken)
                  refreshed.rows.forEach((entry) =>
                    labsByName.set(normalizeMasterKey(entry.nombre), entry),
                  )
                  lab = labsByName.get(labKey) ?? null
                } else {
                  throw err
                }
              }
            }

            if (!lab) {
              pushError(row.row, IMPLEMENTATION_MESSAGES.LABORATORY_NOT_FOUND)
              continue
            }

            labId = lab.id
          }

          const medicationTypeName = row.tipoMedicamento.trim()
          if (!medicationTypeName) {
            pushError(
              row.row,
              formatImplementationMessage(
                'INVALID_REQUIRED_FIELD',
                'Campo: Tipo comercial',
              ),
            )
            continue
          }

          const medicationTypeKey = normalizeMasterKey(medicationTypeName)
          let medicationType = medicationTypesByName.get(medicationTypeKey) ?? null
          if (!medicationType) {
            pushError(
              row.row,
              `Tipo comercial inválido: "${medicationTypeName}". Verifica el valor en el maestro.`,
            )
            continue
          }

          const activePrincipleName = row.principioActivo.trim()
          if (!activePrincipleName) {
            pushError(
              row.row,
              formatImplementationMessage(
                'INVALID_REQUIRED_FIELD',
                'Campo: Principio activo',
              ),
            )
            continue
          }

          const activePrincipleKey = normalizeMasterKey(activePrincipleName)
          const activePrinciple = activePrinciplesByName.get(activePrincipleKey) ?? null
          if (!activePrinciple) {
            pushError(
              row.row,
              `Principio activo inválido: "${activePrincipleName}". Verifica el valor en el maestro.`,
            )
            continue
          }

          const packagingEntries = row.presentacionesEmpaque
          if (row.presentacionesEmpaqueConHueco) {
            pushError(row.row, 'Completa las presentaciones en orden y no dejes espacios vacíos entre ellas.')
            continue
          }
          if (packagingEntries.length === 0) {
            pushError(row.row, 'Agrega al menos una presentación de empaque.')
            continue
          }

          const packaging = []
          const presentationIds = new Set<string>()
          let packagingError = false
          for (let index = 0; index < packagingEntries.length; index += 1) {
            const entry = packagingEntries[index]
            const presentationName = entry.presentacion.trim()
            if (!presentationName) {
              pushError(row.row, 'Completa las presentaciones en orden, sin dejar espacios entre los pasos.')
              packagingError = true
              break
            }
            const purchaseFlag = parseBooleanCell(entry.permiteCompra)
            const saleFlag = parseBooleanCell(entry.permiteVenta)
            if (purchaseFlag === null || saleFlag === null) {
              pushError(row.row, `Presentación ${index + 1}: completa permiteCompra y permiteVenta con SI o NO.`)
              packagingError = true
              break
            }

            const presentationKey = normalizeMasterKey(presentationName)
            let presentation = presentationsByName.get(presentationKey) ?? null
            if (!presentation) {
              try {
                const result = await productsService.createMasterPresentation(accessToken, { nombre: presentationName })
                const refreshed = await productsService.listMasterPresentations(accessToken)
                refreshed.rows.forEach((master) => presentationsByName.set(normalizeMasterKey(master.nombre), master))
                presentation = refreshed.rows.find((master) => master.id === result.id) ?? presentationsByName.get(presentationKey) ?? null
              } catch (err) {
                if (err instanceof ApiError && err.status === 409) {
                  const refreshed = await productsService.listMasterPresentations(accessToken)
                  refreshed.rows.forEach((master) => presentationsByName.set(normalizeMasterKey(master.nombre), master))
                  presentation = presentationsByName.get(presentationKey) ?? null
                } else {
                  throw err
                }
              }
            }
            if (!presentation) {
              pushError(row.row, IMPLEMENTATION_MESSAGES.PRESENTATION_NOT_FOUND)
              packagingError = true
              break
            }
            if (presentationIds.has(presentation.id)) {
              pushError(row.row, 'No repitas una presentación dentro de la cadena de empaque.')
              packagingError = true
              break
            }
            presentationIds.add(presentation.id)

            let salePrice: number | undefined
            if (saleFlag) {
              salePrice = Number(entry.precioVenta)
              if (entry.precioVenta.trim() === '' || !Number.isFinite(salePrice) || salePrice < 0) {
                pushError(row.row, `Presentación ${index + 1}: el precio de venta debe ser un número mayor o igual a 0.`)
                packagingError = true
                break
              }
            }

            const isLast = index === packagingEntries.length - 1
            let quantity: number | undefined
            if (!isLast) {
              quantity = Number(entry.cantidadEquivalencia)
              if (entry.cantidadEquivalencia.trim() === '' || !Number.isInteger(quantity) || quantity <= 0) {
                pushError(row.row, `Presentación ${index + 1}: indica un entero positivo en cantidadEquivalencia.`)
                packagingError = true
                break
              }
            }
            packaging.push({
              presentacionId: presentation.id,
              permiteCompra: purchaseFlag,
              permiteVenta: saleFlag,
              ...(saleFlag ? { precioVenta: salePrice } : {}),
              ...(quantity !== undefined ? { cantidad: quantity } : {}),
            })
          }
          if (packagingError) continue

          if (!packaging[0]?.permiteCompra || !packaging.some((entry) => entry.permiteCompra)) {
            pushError(row.row, 'La primera presentación debe ser la presentación de compra y estar habilitada para compra.')
            continue
          }
          if (!packaging.some((entry) => entry.permiteVenta)) {
            pushError(row.row, 'Habilita al menos una presentación para venta.')
            continue
          }

          const requiresPrescription = parseBooleanCell(row.requiereReceta)
          const isControlled = parseBooleanCell(row.esControlado)
          if (requiresPrescription === null || isControlled === null) {
            pushError(row.row, 'Completa requiereReceta y esControlado con SI o NO.')
            continue
          }

          const payload: CreateProductPayload = {
            categoriaId: category.id,
            laboratorioId: labId,
            tipoComercialId: medicationType.id,
            principioActivoId: activePrinciple.id,
            unidadMedidaId: unit.id,
            cadenaEmpaque: packaging,
            sku,
            ...(row.codigoBarras?.trim() ? { codigoBarras: row.codigoBarras.trim() } : {}),
            nombre: productName,
            ...(row.descripcion?.trim() ? { descripcion: row.descripcion.trim() } : {}),
            ...(row.concentracion?.trim() ? { concentracion: row.concentracion.trim() } : {}),
            ...(row.registroSanitario?.trim()
              ? { registroSanitario: row.registroSanitario.trim() }
              : {}),
            requiereReceta: requiresPrescription,
            esControlado: isControlled,
          }

          await productsService.create(accessToken, payload)
          created += 1
        } catch (err) {
          if (err instanceof ApiError && err.status === 401) {
            throw err
          }

          if (err instanceof ApiError && err.status === 409) {
            pushError(row.row, IMPLEMENTATION_MESSAGES.SKU_ALREADY_EXISTS)
            continue
          }

          const message = err instanceof Error ? err.message : IMPLEMENTATION_MESSAGES.IMPORT_FAILED
          pushError(row.row, message)
        }
      }

      setCatalogImportSummary({ created, skipped, errors, errorDetails })
      const summaryText = `${created} creados · ${errors} con error · ${skipped} omitidos`
      if (errors === 0) {
        toast.success(`${IMPLEMENTATION_MESSAGES.IMPORT_SUCCESS}\n\n${summaryText}`)
      } else if (created > 0) {
        toast.success(`${IMPLEMENTATION_MESSAGES.IMPORT_PARTIAL_SUCCESS}\n\n${summaryText}`)
      } else {
        toast.error(`${IMPLEMENTATION_MESSAGES.IMPORT_FAILED}\n\n${summaryText}`)
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        await handleUnauthorized()
        return
      }
      const detail = err instanceof Error ? err.message : 'No se pudo importar el catálogo.'
      if (detail.startsWith(IMPLEMENTATION_MESSAGES.INVALID_FILE)) {
        toast.error(detail)
      } else {
        toast.error(formatImplementationMessage('INVALID_FILE', detail))
      }
    } finally {
      setIsCatalogImporting(false)
      if (catalogCsvInputRef.current) {
        catalogCsvInputRef.current.value = ''
      }
    }
  }

  async function handleUpdateCompany(values: CompanyProfileFormValues) {
    if (!accessToken) return
    setIsCompanySubmitting(true)

    try {
      const response = await companyService.updateProfile(
        accessToken,
        values as UpdateCompanyProfilePayload,
      )
      setCompany(response.company)
      companyForm.reset(mapCompanyToFormValues(response.company))
      toast.success('Empresa actualizada correctamente.')
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        await handleUnauthorized()
        return
      }
      toast.error(getApiErrorMessage(err))
    } finally {
      setIsCompanySubmitting(false)
    }
  }

  async function handleUploadCompanyLogo(file: File) {
    if (!accessToken) return

    const allowedTypes = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'] as const
    if (!allowedTypes.includes(file.type as (typeof allowedTypes)[number])) {
      const format = file.type || 'desconocido'
      toast.error('No se pudo subir el logo', {
        description: `El archivo “${file.name}” tiene un formato no compatible (${format}). Usa una imagen PNG, JPG/JPEG o WEBP.`,
      })
      return
    }

    const maxBytes = 2 * 1024 * 1024
    if (file.size > maxBytes) {
      const sizeMb = (file.size / (1024 * 1024)).toFixed(2)
      toast.error('No se pudo subir el logo', {
        description: `El archivo “${file.name}” pesa ${sizeMb} MB y supera el máximo de 2 MB. Reduce su tamaño o comprímelo e inténtalo de nuevo.`,
      })
      return
    }

    setIsCompanyLogoUploading(true)
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => {
          if (typeof reader.result === 'string') {
            resolve(reader.result)
            return
          }
          reject(new Error('No se pudo leer el archivo.'))
        }
        reader.onerror = () => reject(new Error('No se pudo leer el archivo.'))
        reader.readAsDataURL(file)
      })

      const response = await companyService.uploadLogo(accessToken, {
        fileName: file.name,
        mimeType: file.type,
        base64,
      })

      setCompany(response.company)
      companyForm.setValue('logoUrl', response.company.logoUrl, { shouldDirty: false })
      toast.success('Logo actualizado correctamente.')
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        await handleUnauthorized()
        return
      }
      toast.error(getApiErrorMessage(err))
    } finally {
      setIsCompanyLogoUploading(false)
    }
  }

  async function handleDeleteCompanyLogo() {
    if (!accessToken) return
    const currentLogoUrl = companyForm.getValues('logoUrl')
    if (!currentLogoUrl) return

    setIsCompanyLogoUploading(true)
    try {
      const response = await companyService.deleteLogo(accessToken)
      setCompany(response.company)
      companyForm.setValue('logoUrl', response.company.logoUrl, { shouldDirty: false })
      toast.success('Logo eliminado correctamente.')
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        await handleUnauthorized()
        return
      }
      toast.error(getApiErrorMessage(err))
    } finally {
      setIsCompanyLogoUploading(false)
    }
  }

  const companyLogoValue = companyForm.watch('logoUrl')
  const companyLogoUrl = typeof companyLogoValue === 'string' ? companyLogoValue : null

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-5 px-3 py-4 sm:px-5 lg:px-6">
      <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/70 bg-card p-4 shadow-sm sm:p-5">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#1A4B6E]/10 text-[#1A4B6E]">
            <Settings2 className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-2xl font-bold tracking-tight text-foreground">Configuración</h1>
            <p className="text-sm text-muted-foreground">Administra los datos y parámetros operativos del sistema.</p>
          </div>
        </div>
      </header>

      <Tabs value={activeTab} onValueChange={(value) => setActiveTab(value as any)}>
        <TabsList className="flex h-auto w-full justify-start gap-1 overflow-x-auto rounded-xl border border-border/70 bg-muted/30 p-2 sm:w-fit">
          <TabsTrigger value="empresa" className="min-h-11 shrink-0 gap-2 rounded-lg px-4">
            <Building2 className="h-4 w-4" />Empresa
          </TabsTrigger>
          {canViewPlanUsage ? <TabsTrigger value="plan" className="min-h-11 shrink-0 gap-2 rounded-lg px-4"><BadgeCheck className="h-4 w-4" />Plan y uso</TabsTrigger> : null}
          <TabsTrigger value="sucursales" className="min-h-11 shrink-0 gap-2 rounded-lg px-4">
            <GitBranch className="h-4 w-4" />Sucursales
          </TabsTrigger>
          {canManageCompanyLoyalty ? (
            <TabsTrigger value="fidelizacion" className="min-h-11 shrink-0 gap-2 rounded-lg px-4">
              <Award className="h-4 w-4" />Fidelización
            </TabsTrigger>
          ) : null}
          {!isPlatformAdmin ? <TabsTrigger value="implementacion" className="min-h-11 shrink-0 gap-2 rounded-lg px-4">
            <Upload className="h-4 w-4" />Implementación
          </TabsTrigger> : null}
          {!isPlatformAdmin ? <TabsTrigger value="inventario" className="min-h-11 shrink-0 gap-2 rounded-lg px-4">
            <Package className="h-4 w-4" />Inventario
          </TabsTrigger> : null}
          {canUseImplementationTools ? (
            <TabsTrigger value="herramientas" className="min-h-11 shrink-0 gap-2 rounded-lg px-4">
              <Wrench className="h-4 w-4" />
              Herramientas del sistema
            </TabsTrigger>
          ) : null}
          {hasEquiposTypesTab ? (
            <TabsTrigger value="rt-tipos-equipo" className="min-h-11 shrink-0 gap-2 rounded-lg px-4">
              <Wrench className="h-4 w-4" />Tipos de equipo
            </TabsTrigger>
          ) : null}
          {hasServiceTypesTab ? (
            <TabsTrigger value="rt-tipos-servicio" className="min-h-11 shrink-0 gap-2 rounded-lg px-4">
              <Wrench className="h-4 w-4" />Tipos de servicio
            </TabsTrigger>
          ) : null}
          {hasRTGeneralTab ? (
            <TabsTrigger value="rt-general" className="min-h-11 shrink-0 gap-2 rounded-lg px-4">
              <Wrench className="h-4 w-4" />Servicio Técnico
            </TabsTrigger>
          ) : null}
        </TabsList>

        <TabsContent value="empresa" className="space-y-4 pt-4">
          {companyError ? (
            <div className="rounded-xl border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive">
              {companyError}
            </div>
          ) : isCompanyLoading ? (
            <div className="flex items-center justify-center py-10">
              <Loader className="h-7 w-7" />
            </div>
          ) : (
            <form
              onSubmit={companyForm.handleSubmit(handleUpdateCompany)}
              className="space-y-4"
            >
              <div className="flex flex-col gap-3 rounded-2xl border bg-card p-4 shadow-softSm sm:flex-row sm:items-start sm:justify-between">
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-foreground">Empresa</p>
                  <p className="text-xs text-muted-foreground">
                    Edita los datos de la empresa asociada a tu sesión. No es posible crear, eliminar o cambiar de empresa.
                  </p>
                </div>

                <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={!companyForm.formState.isDirty || isCompanySubmitting || !canEditCompany}
                    onClick={() => {
                      if (company) {
                        companyForm.reset(mapCompanyToFormValues(company))
                      }
                    }}
                  >
                    Descartar cambios
                  </Button>
                  <Button
                    type="submit"
                    disabled={!companyForm.formState.isDirty || isCompanySubmitting || !canEditCompany}
                  >
                    {isCompanySubmitting ? <Loader className="h-4 w-4" /> : null}
                    Guardar cambios
                  </Button>
                </div>
              </div>

              <Card>
                <CardHeader>
                  <CardTitle>Información general</CardTitle>
                  <CardDescription>Datos legales y comerciales de la empresa.</CardDescription>
                </CardHeader>
                <CardContent className="grid gap-4 md:grid-cols-2">
                  {!canEditCompany ? (
                    <div className="rounded-xl border border-muted bg-muted/30 p-3 text-xs text-muted-foreground md:col-span-2">
                      Solo un usuario administrador puede editar la información y el logo de la empresa.
                    </div>
                  ) : null}
                  <div className="space-y-2 md:col-span-2">
                    <p className="text-sm font-medium text-foreground">Logo</p>
                    <div className="flex flex-col gap-4 rounded-xl border p-4 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex items-center gap-4">
                        <div className="h-16 w-16 overflow-hidden rounded-2xl border bg-muted">
                          {companyLogoUrl ? (
                            <img
                              src={companyLogoUrl}
                              alt="Logo de la empresa"
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-muted-foreground">
                              <ImageUp className="h-6 w-6" />
                            </div>
                          )}
                        </div>
                        <div className="space-y-1">
                          <p className="text-sm font-medium text-foreground">
                            Logo corporativo
                          </p>
                          <p className="text-xs text-muted-foreground">
                            Se mostrará en comprobantes y pantallas administrativas. Formatos: PNG, JPG/JPEG o WEBP; máximo 2 MB.
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-col gap-2 sm:flex-row">
                        <input
                          ref={companyLogoInputRef}
                          type="file"
                          accept="image/png,image/jpeg,image/jpg,image/webp"
                          className="sr-only"
                          onChange={(event) => {
                            const file = event.target.files?.[0]
                            event.target.value = ''
                            if (!file) return
                            void handleUploadCompanyLogo(file)
                          }}
                        />
                        <Button
                          type="button"
                          variant="outline"
                          disabled={isCompanyLogoUploading || isCompanySubmitting || !canEditCompany}
                          onClick={() => companyLogoInputRef.current?.click()}
                        >
                          {isCompanyLogoUploading ? <Loader className="h-4 w-4" /> : null}
                          Subir logo
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          disabled={!companyLogoUrl || isCompanyLogoUploading || isCompanySubmitting || !canEditCompany}
                          onClick={() => void handleDeleteCompanyLogo()}
                        >
                          Quitar
                        </Button>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="text-sm font-medium text-foreground" htmlFor="razonSocial">
                      Razón social
                    </label>
                    <Input id="razonSocial" disabled={!canEditCompany || isCompanySubmitting} {...companyForm.register('razonSocial')} />
                    <FieldError message={companyForm.formState.errors.razonSocial?.message} />
                  </div>

                  <div className="space-y-2">
                    <label className="text-sm font-medium text-foreground" htmlFor="nombreComercial">
                      Nombre comercial
                    </label>
                    <Input id="nombreComercial" disabled={!canEditCompany || isCompanySubmitting} {...companyForm.register('nombreComercial')} />
                    <FieldError message={companyForm.formState.errors.nombreComercial?.message as string | undefined} />
                  </div>

                  <div className="space-y-2">
                    <label className="text-sm font-medium text-foreground" htmlFor="ruc">
                      RUC
                    </label>
                    <div className="flex gap-2">
                      <Input id="ruc" inputMode="numeric" maxLength={11} disabled={!canEditCompany || isCompanySubmitting} {...companyForm.register('ruc')} />
                      <Button type="button" variant="outline" className="shrink-0" onClick={() => void verifyCompanyRuc()} disabled={!canEditCompany || isCompanySubmitting || isCompanyRucLookup}><Search className="h-4 w-4" />{isCompanyRucLookup ? 'Consultando…' : 'Verificar RUC'}</Button>
                    </div>
                    <FieldError message={companyForm.formState.errors.ruc?.message} />
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Información de contacto</CardTitle>
                  <CardDescription>Datos para comunicación y facturación.</CardDescription>
                </CardHeader>
                <CardContent className="grid gap-4 md:grid-cols-2">
                  <div className="space-y-2 md:col-span-2">
                    <label className="text-sm font-medium text-foreground" htmlFor="direccionFiscal">
                      Dirección fiscal
                    </label>
                    <Input id="direccionFiscal" disabled={!canEditCompany || isCompanySubmitting} {...companyForm.register('direccionFiscal')} />
                    <FieldError message={companyForm.formState.errors.direccionFiscal?.message as string | undefined} />
                  </div>
                  <div className="space-y-2">
                    <label className="text-sm font-medium text-foreground" htmlFor="telefono">
                      Teléfono
                    </label>
                    <Input id="telefono" disabled={!canEditCompany || isCompanySubmitting} {...companyForm.register('telefono')} />
                    <FieldError message={companyForm.formState.errors.telefono?.message as string | undefined} />
                  </div>
                  <div className="space-y-2">
                    <label className="text-sm font-medium text-foreground" htmlFor="email">
                      Correo electrónico
                    </label>
                    <Input id="email" type="email" disabled={!canEditCompany || isCompanySubmitting} {...companyForm.register('email')} />
                    <FieldError message={companyForm.formState.errors.email?.message as string | undefined} />
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Configuración</CardTitle>
                  <CardDescription>Parámetros base para la operación.</CardDescription>
                </CardHeader>
                <CardContent className="grid gap-4 md:grid-cols-2">
                  <div className="space-y-2 md:col-span-2">
                    <p className="text-sm font-medium text-foreground">Afectación IGV predeterminada para ventas</p>
                    <p className="text-xs text-muted-foreground">
                      Se usará al agregar productos al carrito. El cajero puede cambiarla en cada línea antes de cobrar.
                    </p>
                    <Controller
                      control={companyForm.control}
                      name="afectacionIgvVentasPorDefecto"
                      render={({ field }) => (
                        <div className="flex flex-wrap gap-2" role="group" aria-label="Afectación IGV predeterminada para ventas">
                          {([
                            ['EXONERADO', 'Exonerado'],
                            ['INAFECTO', 'Inafecto'],
                            ['GRAVADO', 'Gravado'],
                          ] as const).map(([value, label]) => (
                            <Button
                              key={value}
                              type="button"
                              variant={field.value === value ? 'primary' : 'outline'}
                              className={field.value === value ? 'border-primary' : 'border-border'}
                              aria-pressed={field.value === value}
                              disabled={!canEditCompany || isCompanySubmitting}
                              onClick={() => field.onChange(value)}
                            >
                              {label}
                            </Button>
                          ))}
                        </div>
                      )}
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-sm font-medium text-foreground">Moneda</label>
                    <Controller
                      control={companyForm.control}
                      name="moneda"
                      render={({ field }) => (
                        <Select value={field.value} onValueChange={field.onChange} disabled={!canEditCompany || isCompanySubmitting}>
                          <SelectTrigger>
                            <SelectValue placeholder="Selecciona una moneda" />
                          </SelectTrigger>
                          <SelectContent>
                            {supportedCurrencies.map((currency) => (
                              <SelectItem key={currency.code} value={currency.code}>
                                {currency.code} · {currency.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                    />
                  </div>

                  <div className="space-y-2">
                    <label className="text-sm font-medium text-foreground" htmlFor="igvPorDefecto">
                      Tasa IGV (%) cuando esté gravado
                    </label>
                    <Input
                      id="igvPorDefecto"
                      type="number"
                      step="0.01"
                      inputMode="decimal"
                      min={0}
                      max={100}
                      disabled={!canEditCompany || isCompanySubmitting}
                      {...companyForm.register('igvPorDefecto', { valueAsNumber: true })}
                    />
                    <FieldError message={companyForm.formState.errors.igvPorDefecto?.message} />
                  </div>

                </CardContent>
              </Card>

            </form>
          )}
        </TabsContent>

        {canViewPlanUsage ? <TabsContent value="plan" className="space-y-4 pt-4"><CompanyPlanUsagePanel /></TabsContent> : null}

        {canManageCompanyLoyalty ? (
          <TabsContent value="fidelizacion" className="space-y-4 pt-4">
            <CompanyLoyaltySettingsPanel />
          </TabsContent>
        ) : null}

        <TabsContent value="sucursales" className="space-y-4 pt-4">
          <div className="flex flex-col gap-3 rounded-2xl border bg-card p-4 shadow-softSm sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-1">
              <p className="text-sm font-semibold text-foreground">Sucursales</p>
              <p className="text-xs text-muted-foreground">
                Consulta las sucursales de esta empresa. Admin POS realiza las altas; aquí el administrador de botica actualiza los datos informativos. El estado es solo de consulta.
              </p>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
              <Button
                type="button"
                variant="outline"
                onClick={() => void loadBranches({ silent: true })}
                disabled={isBranchesRefreshing || !accessToken}
              >
                <RefreshCcw
                  className={`mr-2 h-4 w-4 ${isBranchesRefreshing ? 'animate-spin' : ''}`}
                />
                Actualizar
              </Button>
            </div>
          </div>

          <Card className="border-border/70 shadow-sm">
            <CardContent className="p-0">
              {branchesError ? (
                <div className="p-5 text-sm text-destructive">{branchesError}</div>
              ) : isBranchesLoading ? (
                <div className="flex items-center justify-center py-12">
                  <Loader className="h-6 w-6" />
                </div>
              ) : (
                <Table className="min-w-[820px]">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Nombre</TableHead>
                      <TableHead>Código</TableHead>
                      <TableHead>Dirección</TableHead>
                      <TableHead>Teléfono</TableHead>
                      <TableHead>Estado</TableHead>
                      <TableHead className="w-[1%] whitespace-nowrap text-right">
                        Datos
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {branches.length === 0 ? (
                      <TableRow>
                        <TableCell
                          colSpan={6}
                          className="py-10 text-center text-sm text-muted-foreground"
                        >
                          No hay sucursales creadas. Crea la primera para habilitar los procesos
                          operativos.
                        </TableCell>
                      </TableRow>
                    ) : (
                      branches.map((branch) => (
                        <TableRow key={branch.id}>
                          <TableCell className="font-medium text-foreground">
                            <div className="flex items-center gap-2">
                              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-muted">
                                <Building2 className="h-4 w-4 text-muted-foreground" />
                              </div>
                              <div>
                                <p className="font-semibold">{branch.nombre}</p>
                                {branch.email ? (
                                  <p className="text-xs text-muted-foreground">{branch.email}</p>
                                ) : null}
                              </div>
                            </div>
                          </TableCell>
                          <TableCell>
                            <Badge variant="outline">{branch.codigo}</Badge>
                          </TableCell>
                          <TableCell className="text-muted-foreground">
                            {branch.direccion ?? '—'}
                          </TableCell>
                          <TableCell className="text-muted-foreground">
                            {branch.telefono ?? '—'}
                          </TableCell>
                          <TableCell>
                            <Badge variant={branch.activo ? 'success' : 'outline'}>
                              {branch.activo ? 'Activa' : 'Inactiva'}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex items-center justify-end gap-2">
                              {canEditBranchInformation ? (
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={() => openEditBranchPanel(branch)}
                                >
                                  Editar datos
                                </Button>
                              ) : <span className="text-xs text-muted-foreground">Solo consulta</span>}
                            </div>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {hasEquiposTypesTab ? (
          <TabsContent value="rt-tipos-equipo" className="space-y-4 pt-4">
            <AuthorizationGate permission="configuracion.read">
            <Card>
              <CardHeader>
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <CardTitle>Tipos de equipo</CardTitle>
                    <CardDescription>
                      Catálogo de equipos del Servicio Técnico (Celular, PC, Laptop, Impresora, Audio, etc.).
                    </CardDescription>
                  </div>
                  <AuthorizationGate permission="ordenesServicio.write" fallback={null}>
                    <Button
                      size="xl"
                      className="min-h-[48px]"
                      onClick={() => {
                        setNuevoTipoEquipo({ nombre: '', descripcion: '', activo: true })
                        setIsTipoEquipoPanelOpen(true)
                      }}
                    >
                      <Plus className="mr-2 h-5 w-5" /> Nuevo tipo de equipo
                    </Button>
                  </AuthorizationGate>
                </div>
              </CardHeader>
              <CardContent>
                {tiposEquipoLoading ? (
                  <div className="flex items-center justify-center py-10">
                    <Loader className="h-7 w-7" />
                  </div>
                ) : tiposEquipo.length === 0 ? (
                  <div className="rounded-xl border border-dashed p-8 text-center">
                    <p className="text-sm font-medium text-foreground">Sin tipos de equipo registrados</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Crea el primero desde el botón superior.
                    </p>
                  </div>
                ) : (
                  <div className="overflow-hidden rounded-xl border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Nombre</TableHead>
                          <TableHead>Descripción</TableHead>
                          <TableHead>Estado</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {tiposEquipo.map((t) => (
                          <TableRow key={t.id}>
                            <TableCell className="font-medium">{t.nombre}</TableCell>
                            <TableCell className="text-muted-foreground">
                              {t.descripcion || '—'}
                            </TableCell>
                            <TableCell>
                              <Badge variant={t.activo ? 'success' : 'outline'}>
                                {t.activo ? 'Activo' : 'Inactivo'}
                              </Badge>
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

          <SidePanel open={isTipoEquipoPanelOpen} onOpenChange={setIsTipoEquipoPanelOpen}>
            <SidePanelContent>
              <div className="flex flex-col gap-6 p-4 sm:p-6">
                <div className="flex items-start justify-between">
                  <div>
                    <h3 className="text-lg font-semibold">Nuevo tipo de equipo</h3>
                    <p className="text-sm text-muted-foreground">
                      Registra una categoría de equipo para el Servicio Técnico.
                    </p>
                  </div>
                  <SidePanelClose asChild>
                    <Button variant="ghost" size="icon-xl" className="rounded-xl">
                      <X className="h-5 w-5" />
                    </Button>
                  </SidePanelClose>
                </div>

                <div className="space-y-4">
                  <div className="space-y-2">
                    <label className="text-sm font-medium">Nombre *</label>
                    <Input
                      className="h-12 text-base"
                      placeholder="Ej: Celular"
                      value={nuevoTipoEquipo.nombre}
                      onChange={(e) => setNuevoTipoEquipo({ ...nuevoTipoEquipo, nombre: e.target.value })}
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-sm font-medium">Descripción</label>
                    <Textarea
                      className="min-h-[88px]"
                      placeholder="Detalles opcionales sobre esta categoría"
                      value={nuevoTipoEquipo.descripcion}
                      onChange={(e) => setNuevoTipoEquipo({ ...nuevoTipoEquipo, descripcion: e.target.value })}
                    />
                  </div>
                  <div className="flex h-12 items-center justify-between rounded-xl border px-4">
                    <span className="text-sm font-medium">Activo</span>
                    <Switch
                      checked={nuevoTipoEquipo.activo}
                      onCheckedChange={(v) => setNuevoTipoEquipo({ ...nuevoTipoEquipo, activo: v })}
                    />
                  </div>
                </div>

                <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
                  <SidePanelClose asChild>
                    <Button variant="secondary" size="xl" className="w-full sm:w-auto">
                      Cancelar
                    </Button>
                  </SidePanelClose>
                  <Button size="xl" className="w-full sm:w-auto" onClick={() => void guardarTipoEquipo()} disabled={isTipoEquipoSaving}>
                    {isTipoEquipoSaving ? <Loader className="mr-2 h-5 w-5" /> : null} Guardar
                  </Button>
                </div>
              </div>
            </SidePanelContent>
          </SidePanel>
          </TabsContent>
        ) : null}

        {hasServiceTypesTab ? (
          <TabsContent value="rt-tipos-servicio" className="space-y-4 pt-4">
            <AuthorizationGate permission="configuracion.read">
            <Card>
              <CardHeader>
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <CardTitle>Tipos de servicio</CardTitle>
                    <CardDescription>
                      Catálogo de servicios del taller con costo base referencial.
                    </CardDescription>
                  </div>
                  <AuthorizationGate permission="ordenesServicio.write" fallback={null}>
                    <Button
                      size="xl"
                      className="min-h-[48px]"
                      onClick={() => {
                        setNuevoTipoServicio({ nombre: '', descripcion: '', costoBase: 0, activo: true })
                        setIsTipoServicioPanelOpen(true)
                      }}
                    >
                      <Plus className="mr-2 h-5 w-5" /> Nuevo tipo de servicio
                    </Button>
                  </AuthorizationGate>
                </div>
              </CardHeader>
              <CardContent>
                {tiposServicioLoading ? (
                  <div className="flex items-center justify-center py-10">
                    <Loader className="h-7 w-7" />
                  </div>
                ) : tiposServicio.length === 0 ? (
                  <div className="rounded-xl border border-dashed p-8 text-center">
                    <p className="text-sm font-medium text-foreground">Sin tipos de servicio registrados</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Crea el primero desde el botón superior.
                    </p>
                  </div>
                ) : (
                  <div className="overflow-hidden rounded-xl border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Nombre</TableHead>
                          <TableHead>Descripción</TableHead>
                          <TableHead className="text-right">Costo base</TableHead>
                          <TableHead>Estado</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {tiposServicio.map((t) => (
                          <TableRow key={t.id}>
                            <TableCell className="font-medium">{t.nombre}</TableCell>
                            <TableCell className="text-muted-foreground">
                              {t.descripcion || '—'}
                            </TableCell>
                            <TableCell className="text-right font-medium">
                              S/ {Number(t.costoBase || 0).toFixed(2)}
                            </TableCell>
                            <TableCell>
                              <Badge variant={t.activo ? 'success' : 'outline'}>
                                {t.activo ? 'Activo' : 'Inactivo'}
                              </Badge>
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

          <SidePanel open={isTipoServicioPanelOpen} onOpenChange={setIsTipoServicioPanelOpen}>
            <SidePanelContent>
              <div className="flex flex-col gap-6 p-4 sm:p-6">
                <div className="flex items-start justify-between">
                  <div>
                    <h3 className="text-lg font-semibold">Nuevo tipo de servicio</h3>
                    <p className="text-sm text-muted-foreground">
                      Define un servicio con costo base referencial.
                    </p>
                  </div>
                  <SidePanelClose asChild>
                    <Button variant="ghost" size="icon-xl" className="rounded-xl">
                      <X className="h-5 w-5" />
                    </Button>
                  </SidePanelClose>
                </div>

                <div className="space-y-4">
                  <div className="space-y-2">
                    <label className="text-sm font-medium">Nombre *</label>
                    <Input
                      className="h-12 text-base"
                      placeholder="Ej: Diagnóstico"
                      value={nuevoTipoServicio.nombre}
                      onChange={(e) => setNuevoTipoServicio({ ...nuevoTipoServicio, nombre: e.target.value })}
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-sm font-medium">Descripción</label>
                    <Textarea
                      className="min-h-[88px]"
                      placeholder="Detalle opcional del servicio"
                      value={nuevoTipoServicio.descripcion}
                      onChange={(e) => setNuevoTipoServicio({ ...nuevoTipoServicio, descripcion: e.target.value })}
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-sm font-medium">Costo base (S/) *</label>
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      className="h-12 text-base"
                      placeholder="0.00"
                      value={nuevoTipoServicio.costoBase}
                      onChange={(e) => setNuevoTipoServicio({ ...nuevoTipoServicio, costoBase: Number(e.target.value || 0) })}
                    />
                  </div>
                  <div className="flex h-12 items-center justify-between rounded-xl border px-4">
                    <span className="text-sm font-medium">Activo</span>
                    <Switch
                      checked={nuevoTipoServicio.activo}
                      onCheckedChange={(v) => setNuevoTipoServicio({ ...nuevoTipoServicio, activo: v })}
                    />
                  </div>
                </div>

                <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
                  <SidePanelClose asChild>
                    <Button variant="secondary" size="xl" className="w-full sm:w-auto">
                      Cancelar
                    </Button>
                  </SidePanelClose>
                  <Button size="xl" className="w-full sm:w-auto" onClick={() => void guardarTipoServicio()} disabled={isTipoServicioSaving}>
                    {isTipoServicioSaving ? <Loader className="mr-2 h-5 w-5" /> : null} Guardar
                  </Button>
                </div>
              </div>
            </SidePanelContent>
          </SidePanel>
        </TabsContent>
        ) : null}

        {hasRTGeneralTab ? (
          <TabsContent value="rt-general" className="space-y-4 pt-4">
            <AuthorizationGate permission="configuracion.read">
            <Card>
              <CardHeader>
                <CardTitle>Configuración General · Servicio Técnico</CardTitle>
                <CardDescription>
                  Ajustes generales aplicados a Órdenes de Servicio y Garantías.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                <AuthorizationGate permission="ordenesServicio.write">
                  <div className="rounded-xl border p-4 sm:p-6">
                    <div className="flex flex-col gap-2">
                      <label className="text-sm font-semibold">Días de garantía por defecto</label>
                      <p className="text-xs text-muted-foreground">
                        Garantía asignada automáticamente a las Órdenes de Servicio al marcar Entregada.
                      </p>
                      <div className="mt-2 flex flex-col gap-3 sm:flex-row sm:items-end">
                        <div className="w-full sm:max-w-[220px] space-y-2">
                          <label className="text-xs text-muted-foreground">Número de días</label>
                          <Input
                            type="number"
                            min="0"
                            step="1"
                            className="h-12 text-base"
                            value={garantiaDefaultDias}
                            onChange={(e) => setGarantiaDefaultDias(Number(e.target.value || 0))}
                          />
                        </div>
                        <Button size="xl" className="min-h-[48px]" onClick={() => void guardarConfigGarantia()} disabled={garantiaGuardando}>
                          {garantiaGuardando ? <Loader className="mr-2 h-5 w-5" /> : null} Guardar
                        </Button>
                      </div>
                    </div>
                  </div>
                </AuthorizationGate>

                <div className="rounded-xl border border-dashed p-4 text-xs text-muted-foreground">
                  <p className="font-medium text-foreground">Información del sistema</p>
                  <ul className="mt-2 list-disc space-y-1 pl-4">
                    <li>Los cambios aquí se aplicarán a nivel sucursal para nuevas Órdenes de Servicio.</li>
                    <li>La persistencia de configuración requiere endpoint <code className="rounded bg-muted px-1.5 py-0.5">/configuracion</code> (próximamente).</li>
                  </ul>
                </div>
              </CardContent>
            </Card>
          </AuthorizationGate>
        </TabsContent>
        ) : null}

        <TabsContent value="inventario" className="space-y-4 pt-4">
            <AuthorizationGate permission="configuracion.read">
            <Card>
              <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div className="space-y-1">
                  <CardTitle>Alertas de stock</CardTitle>
                  <CardDescription>
                    Define niveles de stock crítico y bajo para todo el POS. Los mismos límites se usan en
                    Productos, Inventario, Dashboard, Alertas y Reportes.
                  </CardDescription>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {stockAlertSavedConfig?.updatedAt ? (
                    <Badge variant="outline">
                      Guardado {formatDateTime(stockAlertSavedConfig.updatedAt)}
                    </Badge>
                  ) : null}
                  {stockAlertDirty ? <Badge variant="warning">Cambios sin guardar</Badge> : null}
                  <Switch
                    checked={stockAlertEnabled}
                    onCheckedChange={(next) => {
                      setStockAlertEnabled(next)
                      setStockAlertDirty(true)
                    }}
                    aria-label="Activar alertas de stock"
                  />
                </div>
              </CardHeader>
              <CardContent className="space-y-6">
                <div className="grid gap-4 rounded-xl border bg-muted/20 p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
                  <div className="min-w-0 space-y-1">
                    <p className="text-sm font-medium text-foreground">
                      {stockAlertEnabled ? 'Alertas de stock activadas' : 'Alertas de stock desactivadas'}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {stockAlertEnabled
                        ? 'Se muestran colores y filtros de stock en todo el sistema.'
                        : 'Todo stock se muestra como Normal sin resaltar alertas.'}
                    </p>
                  </div>
                  <div className="grid gap-3 w-full sm:w-[340px]">
                    <div className="space-y-1.5">
                      <div className="space-y-0.5">
                        <label className="text-xs font-medium text-foreground">Alcance</label>
                        <p className="text-[11px] text-muted-foreground">
                          Define dónde se aplican estos niveles de alerta.
                        </p>
                      </div>
                      <Select
                        value={stockAlertScope}
                        onValueChange={(next: 'company' | 'branch') => {
                          setStockAlertScope(next)
                          if (next === 'company') setStockAlertBranchId(null)
                          else if (next === 'branch' && branches.at(0)) setStockAlertBranchId(branches[0].id)
                        }}
                        disabled={!canEditCompany}
                      >
                        <SelectTrigger className="h-9 w-full">
                          <SelectValue placeholder="Seleccionar alcance" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="company">Empresa (por defecto para todas las sucursales)</SelectItem>
                          <SelectItem value="branch">Sucursal (personalizado)</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    {stockAlertScope === 'branch' ? (
                      <div className="space-y-1.5">
                        <div className="space-y-0.5">
                          <label className="text-xs font-medium text-foreground">Sucursal</label>
                          <p className="text-[11px] text-muted-foreground">
                            Los límites se aplicarán solo a esta sucursal.
                          </p>
                        </div>
                        <Select
                          value={stockAlertBranchId ?? userBranchId ?? '__none'}
                          onValueChange={(next) => setStockAlertBranchId(next === '__none' ? null : next)}
                          disabled={!canEditCompany || branches.length === 0}
                        >
                          <SelectTrigger className="h-9 w-full">
                            <SelectValue placeholder="Seleccionar sucursal" />
                          </SelectTrigger>
                          <SelectContent>
                            {branches.map((b) => (
                              <SelectItem key={b.id} value={b.id}>
                                {b.codigo} · {b.nombre}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    ) : null}
                  </div>
                </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium">🔴 Stock crítico (máx)</label>
                  <span className="text-[11px] text-muted-foreground">
                    Cantidad máxima considerada urgente
                  </span>
                </div>
                <Input
                  type="number"
                  min={0}
                  step={1}
                  value={stockAlertCriticalMax}
                  disabled={!canEditCompany || isStockAlertLoading}
                  onChange={(e) => {
                    const raw = e.target.value.replace(/[^0-9]/g, '')
                    const v = raw ? Math.max(0, Number(raw)) : 0
                    setStockAlertCriticalMax(Number.isInteger(v) ? v : 0)
                    setStockAlertDirty(true)
                  }}
                />
                {stockAlertValidation.validation.ok ? null : (
                  <p className="text-xs text-destructive">
                    {stockAlertValidation.validation.errors?.criticalMax ?? stockAlertValidation.validation.errors?.lowMax}
                  </p>
                )}
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium">🟡 Stock bajo (máx)</label>
                  <span className="text-[11px] text-muted-foreground">
                    Cantidad máxima para reposición
                  </span>
                </div>
                <Input
                  type="number"
                  min={0}
                  step={1}
                  value={stockAlertLowMax}
                  disabled={!canEditCompany || isStockAlertLoading}
                  onChange={(e) => {
                    const raw = e.target.value.replace(/[^0-9]/g, '')
                    const v = raw ? Math.max(0, Number(raw)) : 0
                    setStockAlertLowMax(Number.isInteger(v) ? v : 0)
                    setStockAlertDirty(true)
                  }}
                />
                {stockAlertValidation.validation.ok ? null : (
                  <p className="text-xs text-destructive">
                    {stockAlertValidation.validation.errors?.lowMax ?? stockAlertValidation.validation.errors?.criticalMax}
                  </p>
                )}
              </div>
            </div>

            <div className="space-y-2 rounded-xl border p-4">
              <div className="flex flex-col gap-1">
                <p className="text-sm font-medium text-foreground">Vista previa</p>
                <p className="text-xs text-muted-foreground">
                  Estos son los rangos y colores que se mostrarán en todo el POS para evaluar el stock.
                </p>
              </div>
              <div className="grid gap-2 sm:grid-cols-3">
                <div className="flex items-start gap-3 rounded-lg border p-3 bg-rose-50 dark:bg-rose-500/10">
                  <span className="mt-1 inline-flex h-2.5 w-2.5 shrink-0 rounded-full bg-rose-500"></span>
                  <div>
                    <p className="text-sm font-medium text-foreground">🔴 Crítico</p>
                    <p className="text-xs text-muted-foreground">
                      Rango {stockAlertValidation.previewRanges.critical?.label ?? '—'}
                    </p>
                    <p className="text-xs text-rose-700 dark:text-rose-300">
                      requiere reposición urgente
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3 rounded-lg border p-3 bg-amber-50 dark:bg-amber-500/10">
                  <span className="mt-1 inline-flex h-2.5 w-2.5 shrink-0 rounded-full bg-amber-500"></span>
                  <div>
                    <p className="text-sm font-medium text-foreground">🟡 Bajo</p>
                    <p className="text-xs text-muted-foreground">
                      Rango {stockAlertValidation.previewRanges.low?.label ?? '—'}
                    </p>
                    <p className="text-xs text-amber-700 dark:text-amber-300">
                      considerar reposición
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3 rounded-lg border p-3 bg-emerald-50 dark:bg-emerald-500/10">
                  <span className="mt-1 inline-flex h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-500"></span>
                  <div>
                    <p className="text-sm font-medium text-foreground">🟢 Normal</p>
                    <p className="text-xs text-muted-foreground">
                      Rango {stockAlertValidation.previewRanges.normal?.label ?? '—'}
                    </p>
                    <p className="text-xs text-emerald-700 dark:text-emerald-300">
                      stock suficiente
                    </p>
                  </div>
                </div>
              </div>
              <div className="grid gap-2 sm:grid-cols-3">
                {(() => {
                  const previewConfig: StockThresholdConfigInput = stockAlertValidation.input
                  const samples = [
                    { label: '0 unidades', units: 0 },
                    { label: `${stockAlertCriticalMax} unidades`, units: Math.max(0, stockAlertCriticalMax) },
                    { label: `${stockAlertLowMax + 5} unidades`, units: Math.max(1, stockAlertLowMax + 5) },
                  ]
                  return samples.map((sample) => {
                    const ev = evaluateStockLevel({
                      stockUnits: sample.units,
                      companyConfig: {
                        ...previewConfig,
                        updatedAt: null,
                        scope: 'company',
                        scopeId: companyId ?? 'preview',
                      },
                    })
                    return (
                      <div
                        key={sample.label}
                        className="flex items-center justify-between rounded-lg border p-3"
                      >
                        <div className="min-w-0">
                          <p className="text-xs text-muted-foreground">Ejemplo</p>
                          <p className="text-sm font-medium text-foreground">{sample.label}</p>
                        </div>
                        <Badge
                          variant="outline"
                          className={[
                            'ring-1',
                            ev.level === 'outOfStock' || ev.level === 'critical'
                              ? 'border-rose-200 dark:border-rose-500/40 text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-500/10'
                              : ev.level === 'low'
                              ? 'border-amber-200 dark:border-amber-500/40 text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-500/10'
                              : 'border-emerald-200 dark:border-emerald-500/40 text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-500/10'
                          ].join(' ')}
                        >
                          {ev.levelLabel}
                        </Badge>
                      </div>
                    )
                  })
                })()}
              </div>
            </div>

            <div className="rounded-xl border border-dashed p-4 text-xs text-muted-foreground space-y-2">
              <p className="font-medium text-foreground">Notas</p>
              <ul className="list-disc space-y-1 pl-4">
                <li>
                  <span className="font-medium text-foreground">Arquitectura por sucursal:</span> si no existe configuración personalizada para una sucursal,
                  se usa la configuración de la empresa.
                </li>
                <li>
                  <span className="font-medium text-foreground">Overrides por producto:</span> la arquitectura ya admite límites personalizados
                  producto (listos para integrarse en una próxima etapa sin romper datos).
                </li>
                <li>
                  La misma regla evalúa en Productos, Inventario, Dashboard, Alertas y Reportes. No hay valores hardcodeados por módulo.
                </li>
              </ul>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-end">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  const base = stockAlertSavedConfig
                    ? { enabled: stockAlertSavedConfig.enabled, criticalMax: stockAlertSavedConfig.criticalMax, lowMax: stockAlertSavedConfig.lowMax }
                    : { ...DEFAULT_STOCK_ALERT_CONFIG }
                  setStockAlertEnabled(base.enabled)
                  setStockAlertCriticalMax(base.criticalMax)
                  setStockAlertLowMax(base.lowMax)
                  setStockAlertDirty(false)
                }}
                disabled={!stockAlertDirty || !canEditCompany || isStockAlertLoading || isStockAlertSaving}
              >
                Restablecer
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => void handleSaveStockAlertConfig()}
                disabled={
                  !canEditCompany ||
                  isStockAlertLoading ||
                  isStockAlertSaving ||
                  !stockAlertDirty ||
                  !stockAlertValidation.validation.ok
                }
              >
                {isStockAlertSaving ? <Loader className="mr-2 h-4 w-4" /> : null}
                Guardar configuración
              </Button>
            </div>
          </CardContent>
        </Card>
          </AuthorizationGate>
          </TabsContent>

        {canUseImplementationTools ? (
        <TabsContent value="herramientas" className="space-y-4 pt-4">


          <Card>
            <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
              <div className="space-y-1">
                <CardTitle>Eliminar datos de prueba</CardTitle>
                <CardDescription>
                  Elimina información generada durante la implementación para iniciar la operación real.
                </CardDescription>
              </div>
              <Button
                type="button"
                variant="danger"
                onClick={() => setPurgeDialogOpen(true)}
                disabled={!canUseImplementationTools || isPurging}
              >
                {isPurging ? <Loader className="mr-2 h-4 w-4" /> : <Trash2 className="mr-2 h-4 w-4" />}
                Eliminar datos de prueba
              </Button>
            </CardHeader>
            <CardContent>
              <div className="rounded-xl border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive">
                Esta operación elimina datos de ventas, compras, movimientos de caja, inventario, lotes, productos,
                catálogos maestros, clientes y proveedores. No elimina empresa, usuarios, roles, permisos, configuración ni auditoría.
              </div>
            </CardContent>
          </Card>

          <Dialog
            open={purgeDialogOpen}
            onOpenChange={(open) => {
              setPurgeDialogOpen(open)
              if (!open) setPurgeConfirmText('')
            }}
          >
            <DialogContent className="sm:max-w-lg">
              <DialogHeader>
                <DialogTitle>Eliminar datos de prueba</DialogTitle>
                <DialogDescription className="whitespace-pre-line">
                  Esta operación es irreversible.
                  {'\n\n'}
                  Escribe ELIMINAR para habilitar la ejecución.
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-2">
                <p className="text-xs font-medium text-muted-foreground">Confirmación</p>
                <Input value={purgeConfirmText} onChange={(event) => setPurgeConfirmText(event.target.value)} />
              </div>
              <DialogFooter className="gap-2 sm:gap-0">
                <Button type="button" variant="outline" size="sm" className="h-auto min-h-9 px-4" onClick={() => setPurgeDialogOpen(false)} disabled={isPurging}>
                  Cancelar
                </Button>
                <Button
                  type="button"
                  variant="danger"
                  size="sm"
                  className="h-auto min-h-9 border border-destructive px-4"
                  onClick={() => void handlePurgeTestData()}
                  disabled={
                    isPurging ||
                    !canUseImplementationTools ||
                    purgeConfirmText.trim().toUpperCase() !== 'ELIMINAR'
                  }
                >
                  {isPurging ? <Loader className="mr-2 h-4 w-4" /> : <Trash2 className="mr-2 h-4 w-4" />}
                  Eliminar
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>


        </TabsContent>
        ) : null}

        <TabsContent value="implementacion" className="space-y-4 pt-4">
          <Card>
            <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
              <div className="space-y-1">
                <CardTitle>Importar Catálogo de Productos</CardTitle>
                <CardDescription>
                  Crea masivamente el maestro de productos y sus catálogos relacionados. No genera stock, lotes ni
                  movimientos de inventario.
                </CardDescription>
              </div>
              <div className="grid w-full gap-2 sm:flex sm:w-auto sm:flex-wrap sm:justify-end">
                <Button type="button" variant="outline" size="sm" className="h-auto min-h-9 w-full whitespace-normal px-3 py-2 text-xs leading-tight sm:w-auto sm:text-sm" onClick={() => downloadProductCatalogTemplate()}>
                  <Download className="mr-2 h-4 w-4" />
                  Descargar plantilla Excel
                </Button>
                <Button type="button" variant="success" size="sm" className="h-auto min-h-9 w-full whitespace-normal border border-emerald-800 px-3 py-2 text-xs leading-tight sm:w-auto sm:text-sm" onClick={() => setIsCatalogDrawerOpen(true)}>
                  <Upload className="mr-2 h-4 w-4" />
                  Importar catálogo
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="rounded-xl border p-4">
                  <p className="text-xs font-medium text-muted-foreground">Stock</p>
                  <p className="mt-1 text-sm font-medium text-foreground">No se crea stock</p>
                </div>
                <div className="rounded-xl border p-4">
                  <p className="text-xs font-medium text-muted-foreground">Lotes</p>
                  <p className="mt-1 text-sm font-medium text-foreground">No se crean lotes</p>
                </div>
                <div className="rounded-xl border p-4">
                  <p className="text-xs font-medium text-muted-foreground">Inventario</p>
                  <p className="mt-1 text-sm font-medium text-foreground">Sin movimientos</p>
                </div>
              </div>
            </CardContent>
          </Card>

          <SidePanel open={isCatalogDrawerOpen} onOpenChange={setIsCatalogDrawerOpen}>
            <SidePanelContent>
              <div className="flex flex-col border-b bg-background/95 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-foreground">Importar catálogo de productos</p>
                    <p className="text-xs text-muted-foreground">
                      Esta operación solo crea el catálogo. La carga inicial de inventario se realiza por separado.
                    </p>
                  </div>
                  <SidePanelClose asChild>
                    <Button type="button" variant="ghost" size="icon">
                      <X className="h-4 w-4" />
                    </Button>
                  </SidePanelClose>
                </div>
              </div>

              <div className="flex h-full flex-col">
                <div className="flex-1 space-y-4 overflow-y-auto p-4">
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-sm">Plantilla e importación</CardTitle>
                      <CardDescription>
                        Importa los datos que utilizas al registrar el producto: ficha, permisos de compra y venta,
                        precios y equivalencias de hasta cuatro presentaciones. No registra stock.
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      <div className="grid gap-2 sm:flex sm:flex-wrap">
                        <Button type="button" variant="outline" size="sm" className="h-auto min-h-9 w-full whitespace-normal px-3 py-2 text-xs leading-tight sm:w-auto sm:text-sm" onClick={() => downloadProductCatalogTemplate()}>
                          <Download className="mr-2 h-4 w-4" />
                          Descargar plantilla Excel
                        </Button>

                        <input
                          ref={catalogCsvInputRef}
                          type="file"
                          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                          className="hidden"
                          onChange={(event) => {
                            const file = event.target.files?.[0]
                            if (!file) return
                            void handleProductCatalogImport(file)
                          }}
                        />
                        <Button
                          type="button"
                          variant="success"
                          size="sm"
                          className="h-auto min-h-9 w-full whitespace-normal border border-emerald-800 px-3 py-2 text-xs leading-tight sm:w-auto sm:text-sm"
                          disabled={isCatalogImporting}
                          onClick={() => catalogCsvInputRef.current?.click()}
                        >
                          {isCatalogImporting ? <Loader className="mr-2 h-4 w-4" /> : <Upload className="mr-2 h-4 w-4" />}
                          Importar Excel
                        </Button>
                      </div>

                      {catalogImportSummary ? (
                        <div className="rounded-xl border bg-muted/30 p-4">
                          <p className="text-sm font-medium text-foreground">Resumen</p>
                          <p className="mt-1 text-xs text-muted-foreground">
                            {catalogImportSummary.created} creados · {catalogImportSummary.errors} con error ·{' '}
                            {catalogImportSummary.skipped} omitidos
                          </p>
                          {catalogImportSummary.errorDetails.length > 0 ? (
                            <div className="mt-3 space-y-1 text-xs text-muted-foreground">
                              {catalogImportSummary.errorDetails.map((line) => (
                                <p key={line}>{line}</p>
                              ))}
                            </div>
                          ) : null}
                        </div>
                      ) : null}
                    </CardContent>
                  </Card>
                </div>

                <div className="sticky bottom-0 border-t bg-background/95 p-4">
                  <div className="flex justify-end">
                    <SidePanelClose asChild>
                      <Button type="button" variant="outline" size="sm" className="h-auto min-h-9 px-4" disabled={isCatalogImporting}>
                        Cerrar
                      </Button>
                    </SidePanelClose>
                  </div>
                </div>
              </div>
            </SidePanelContent>
          </SidePanel>

          <Card>
            <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
              <div className="space-y-1">
                <CardTitle>Carga Inicial de Inventario</CardTitle>
                <CardDescription>
                  Permite registrar el stock existente de la botica antes de iniciar operaciones con Rayego
                  POS.
                </CardDescription>
              </div>
              <div className="grid w-full gap-2 sm:flex sm:w-auto sm:flex-wrap sm:justify-end">
                <Button type="button" variant="outline" size="sm" className="h-auto min-h-9 w-full whitespace-normal px-3 py-2 text-xs leading-tight sm:w-auto sm:text-sm" onClick={() => void loadInitialInventoryLoads()}>
                  <RefreshCcw className="mr-2 h-4 w-4" />
                  Actualizar
                </Button>
                <Button type="button" variant="success" size="sm" className="h-auto min-h-9 w-full whitespace-normal border border-emerald-800 px-3 py-2 text-xs leading-tight sm:w-auto sm:text-sm" onClick={() => setIsDrawerOpen(true)}>
                  <Plus className="mr-2 h-4 w-4" />
                  Nueva carga
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              {error ? (
                <div className="rounded-xl border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive">
                  {error}
                </div>
              ) : isLoading ? (
                <div className="flex items-center justify-center py-10">
                  <Loader className="h-7 w-7" />
                </div>
              ) : loads.length === 0 ? (
                <div className="rounded-xl border border-dashed p-8 text-center">
                  <p className="text-sm font-medium text-foreground">Aún no existen cargas registradas</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Cuando realices una carga inicial aparecerá en esta lista.
                  </p>
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Fecha</TableHead>
                      <TableHead>Sucursal</TableHead>
                      <TableHead className="text-right">Productos cargados</TableHead>
                      <TableHead className="text-right">Lotes creados</TableHead>
                      <TableHead>Responsable</TableHead>
                      <TableHead>Estado</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {loads.map((row) => (
                      <TableRow key={row.id}>
                        <TableCell className="text-muted-foreground">{formatDateTime(row.createdAt)}</TableCell>
                        <TableCell className="font-medium text-foreground">{row.branchName}</TableCell>
                        <TableCell className="text-right text-muted-foreground">{row.productsLoaded}</TableCell>
                        <TableCell className="text-right text-muted-foreground">{row.lotsCreated}</TableCell>
                        <TableCell className="text-muted-foreground">{row.responsibleName}</TableCell>
                        <TableCell>
                          <Badge variant={getLoadStatusVariant(row.status)}>{row.status}</Badge>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Verificar implementación</CardTitle>
              <CardDescription>Disponible en futuras versiones.</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="rounded-xl border border-dashed p-8 text-center">
                <p className="text-sm font-medium text-foreground">No disponible en la versión 1.0</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  En futuras versiones se incluirán validaciones automáticas para asegurar que la implementación esté lista para operar.
                </p>
              </div>
            </CardContent>
          </Card>

          <SidePanel open={isDrawerOpen} onOpenChange={setIsDrawerOpen}>
            <SidePanelContent>
              <div className="flex flex-col border-b bg-background/95 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-foreground">Nueva carga inicial</p>
                    <p className="text-xs text-muted-foreground">
                      Sucursal: <span className="font-medium text-foreground">{branchName}</span>
                    </p>
                  </div>
                  <SidePanelClose asChild>
                    <Button type="button" variant="ghost" size="icon">
                      <X className="h-4 w-4" />
                    </Button>
                  </SidePanelClose>
                </div>
              </div>

              <form
                onSubmit={initialInventoryForm.handleSubmit(handleCreateInitialInventoryLoad)}
                className="flex h-full flex-col"
              >
                <div className="flex-1 space-y-4 overflow-y-auto p-4">
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-sm">Lotes a registrar</CardTitle>
                      <CardDescription>
                        Busca productos con presentación de compra, incluso si aún están inactivos. Completa cantidad, lote, vencimiento y costo. Los inactivos seguirán sin poder venderse hasta configurar su precio y activarlos.
                      </CardDescription>
                      <div className="grid gap-2 pt-2 sm:flex sm:flex-wrap">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-auto min-h-9 w-full whitespace-normal px-3 py-2 text-xs leading-tight sm:w-auto sm:text-sm"
                          disabled={isDownloadingInitialInventoryTemplate}
                          onClick={() => void downloadCsvTemplate()}
                        >
                          <Download className="mr-2 h-4 w-4" />
                          Descargar plantilla prellenada
                        </Button>
                        <input
                          ref={csvInputRef}
                          type="file"
                          accept=".csv,text/csv"
                          className="hidden"
                          onChange={(event) => {
                            const file = event.target.files?.[0]
                            if (!file) return
                            void handleCsvImport(file)
                          }}
                        />
                        <Button
                          type="button"
                          variant="success"
                          size="sm"
                          className="h-auto min-h-9 w-full whitespace-normal border border-emerald-800 px-3 py-2 text-xs leading-tight sm:w-auto sm:text-sm"
                          disabled={isImporting}
                          onClick={() => csvInputRef.current?.click()}
                        >
                          {isImporting ? <Loader className="mr-2 h-4 w-4" /> : <Upload className="mr-2 h-4 w-4" />}
                          Importar CSV
                        </Button>
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      {itemFields.map((field, index) => {
                        const itemError = initialInventoryForm.formState.errors.items?.[index]
                        const productId = initialInventoryForm.watch(`items.${index}.productoId`)
                        const selectedProduct = productId ? productCache[productId] ?? null : null
                        const selectedPresentationId = initialInventoryForm.watch(
                          `items.${index}.presentacionId`,
                        ) as string
                        const presentationOptions = selectedProduct?.packaging?.presentations?.length
                          ? selectedProduct.packaging.presentations.filter(
                              (entry) => entry.factorToBase && entry.factorToBase > 0,
                            )
                          : []
                        const selectedPresentation = selectedPresentationId
                          ? presentationOptions.find((entry) => entry.id === selectedPresentationId) ?? null
                          : null
                        const selectedFactor =
                          selectedPresentation?.factorToBase && selectedPresentation.factorToBase > 0
                            ? selectedPresentation.factorToBase
                            : null
                        const selectedQuantity = initialInventoryForm.watch(
                          `items.${index}.cantidad`,
                        ) as number
                        const baseUnits =
                          selectedFactor && Number.isFinite(selectedQuantity)
                            ? Math.floor(Number(selectedQuantity)) * selectedFactor
                            : null
                        return (
                          <div key={field.id} className="rounded-xl border p-4">
                            <div className="flex items-start justify-between gap-3">
                              <p className="text-sm font-medium text-foreground">Lote #{index + 1}</p>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                disabled={itemFields.length === 1}
                                onClick={() => removeItem(index)}
                              >
                                <X className="h-4 w-4" />
                              </Button>
                            </div>

                            <div className="mt-4 grid gap-4 md:grid-cols-2">
                              <div className="space-y-2 md:col-span-2">
                                <p className="text-xs font-medium text-muted-foreground">Producto</p>
                                <ProductAutocomplete
                                  accessToken={accessToken}
                                  value={productId}
                                  onValueChange={(value) => {
                                    initialInventoryForm.setValue(`items.${index}.productoId`, value, {
                                      shouldValidate: true,
                                      shouldDirty: true,
                                    })
                                    initialInventoryForm.setValue(`items.${index}.presentacionId`, '', {
                                      shouldValidate: true,
                                      shouldDirty: true,
                                    })
                                  }}
                                  onProductSelected={(product) => {
                                    setProductCache((prev) => ({ ...prev, [product.id]: product }))
                                    const options = product.packaging.presentations.filter(
                                      (entry) => entry.factorToBase && entry.factorToBase > 0,
                                    )
                                    const desired =
                                      (product.packaging.purchasePresentationId &&
                                        options.some(
                                          (entry) => entry.id === product.packaging.purchasePresentationId,
                                        ) &&
                                        product.packaging.purchasePresentationId) ||
                                      (product.packaging.basePresentationId &&
                                        options.some(
                                          (entry) => entry.id === product.packaging.basePresentationId,
                                        ) &&
                                        product.packaging.basePresentationId) ||
                                      options[0]?.id ||
                                      ''
                                    initialInventoryForm.setValue(`items.${index}.presentacionId`, desired, {
                                      shouldValidate: true,
                                      shouldDirty: true,
                                    })
                                  }}
                                  placeholder="Buscar por nombre o SKU"
                                />
                                <FieldError message={itemError?.productoId?.message} />
                              </div>

                              <div className="space-y-2">
                                <p className="text-xs font-medium text-muted-foreground">
                                  Presentación de ingreso
                                </p>
                                <Controller
                                  control={initialInventoryForm.control}
                                  name={`items.${index}.presentacionId` as const}
                                  render={({ field }) => (
                                    <Select value={field.value} onValueChange={field.onChange}>
                                      <SelectTrigger>
                                        <SelectValue placeholder="Selecciona presentación" />
                                      </SelectTrigger>
                                      <SelectContent>
                                        {presentationOptions.map((entry) => (
                                          <SelectItem key={entry.id} value={entry.id}>
                                            {entry.name}
                                          </SelectItem>
                                        ))}
                                      </SelectContent>
                                    </Select>
                                  )}
                                />
                                <FieldError message={itemError?.presentacionId?.message} />
                                {selectedPresentation && selectedFactor ? (
                                  <p className="text-xs text-muted-foreground">
                                    1 {selectedPresentation.name} = {selectedFactor} unidades base
                                  </p>
                                ) : null}
                                {baseUnits ? (
                                  <p className="text-xs text-muted-foreground">
                                    Stock que se registrará: {baseUnits} unidades base
                                  </p>
                                ) : null}
                              </div>

                              <div className="space-y-2">
                                <p className="text-xs font-medium text-muted-foreground">Cantidad</p>
                                <Input
                                  type="number"
                                  inputMode="numeric"
                                  {...initialInventoryForm.register(`items.${index}.cantidad` as const, {
                                    valueAsNumber: true,
                                  })}
                                />
                                <FieldError message={itemError?.cantidad?.message} />
                              </div>

                              <div className="space-y-2">
                                <p className="text-xs font-medium text-muted-foreground">Número de lote</p>
                                <Input
                                  {...initialInventoryForm.register(`items.${index}.numeroLote` as const)}
                                />
                                <FieldError message={itemError?.numeroLote?.message} />
                              </div>

                              <div className="space-y-2">
                                <p className="text-xs font-medium text-muted-foreground">Vencimiento</p>
                                <Input
                                  type="date"
                                  {...initialInventoryForm.register(`items.${index}.fechaVencimiento` as const)}
                                />
                                <FieldError message={itemError?.fechaVencimiento?.message} />
                              </div>

                              <div className="space-y-2">
                                <p className="text-xs font-medium text-muted-foreground">
                                  Costo de adquisición
                                </p>
                                <Input
                                  type="number"
                                  step="0.01"
                                  inputMode="decimal"
                                  {...initialInventoryForm.register(`items.${index}.costoUnitario` as const, {
                                    valueAsNumber: true,
                                  })}
                                />
                                <FieldError message={itemError?.costoUnitario?.message} />
                              </div>
                            </div>
                          </div>
                        )
                      })}

                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-auto min-h-9 whitespace-normal px-3 py-2 text-xs leading-tight sm:text-sm"
                        onClick={() =>
                          appendItem({
                            productoId: '',
                            presentacionId: '',
                            numeroLote: '',
                            fechaVencimiento: '',
                            costoUnitario: 0,
                            cantidad: 1,
                          })
                        }
                      >
                        <Plus className="mr-2 h-4 w-4" />
                        Agregar lote
                      </Button>
                      <FieldError message={initialInventoryForm.formState.errors.items?.message} />
                    </CardContent>
                  </Card>
                </div>

                <div className="sticky bottom-0 border-t bg-background/95 p-4">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="text-xs text-muted-foreground">
                      {totals.lots} lotes · {totals.products} productos
                    </div>
                    <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
                      <SidePanelClose asChild>
                        <Button type="button" variant="outline" size="sm" className="h-auto min-h-9 px-4" disabled={isSubmitting}>
                          Cancelar
                        </Button>
                      </SidePanelClose>
                      <Button type="submit" variant="success" size="sm" className="h-auto min-h-9 whitespace-normal border border-emerald-800 px-4 py-2" disabled={isSubmitting}>
                        {isSubmitting ? <Loader className="mr-2 h-4 w-4" /> : null}
                        Registrar carga
                      </Button>
                    </div>
                  </div>
                </div>
              </form>
            </SidePanelContent>
          </SidePanel>
        </TabsContent>
      </Tabs>

      <SidePanel
        open={isBranchPanelOpen}
        onOpenChange={(open) => {
          setIsBranchPanelOpen(open)
          if (!open) {
            setSelectedBranch(null)
            branchForm.reset({
              nombre: '',
              codigo: '',
              direccion: null,
              ubigeo: null,
              departamento: null,
              provincia: null,
              distrito: null,
              codigoLocalSunat: '0000',
              telefono: null,
              email: null,
              activo: true,
            })
          }
        }}
      >
        <SidePanelContent>
          <form
            className="flex h-full flex-col"
            onSubmit={branchForm.handleSubmit(handleBranchSubmit)}
          >
            <div className="flex-1 overflow-y-auto p-4 sm:p-6">
              <div className="space-y-6">
                <div className="flex items-start justify-between gap-4">
                  <div className="space-y-1">
                    <p className="text-base font-semibold text-foreground">
                      {selectedBranch ? 'Editar sucursal' : 'Nueva sucursal'}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {selectedBranch
                        ? 'Actualiza los datos operativos y el estado de la sucursal.'
                        : 'Crea una nueva sucursal para operar en la empresa actual.'}
                    </p>
                  </div>
                  <SidePanelClose asChild>
                    <Button variant="ghost" size="icon">
                      <X className="h-4 w-4" />
                    </Button>
                  </SidePanelClose>
                </div>

                <div className="space-y-4">
                  <div className="space-y-2">
                    <label className="text-sm font-medium">
                      Nombre <span className="text-rose-600">*</span>
                    </label>
                    <Input
                      placeholder="Ej. Sucursal Pichanaki"
                      {...branchForm.register('nombre')}
                      disabled={isBranchPanelSubmitting}
                    />
                    <FieldError message={branchForm.formState.errors.nombre?.message} />
                  </div>

                  {selectedBranch ? (
                    <div className="space-y-2">
                      <label className="text-sm font-medium">Código</label>
                      <Input
                        value={selectedBranch.codigo}
                        disabled
                        className="cursor-not-allowed bg-muted/60"
                      />
                      <p className="text-xs text-muted-foreground">
                        El código no puede modificarse después de la creación.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <label className="text-sm font-medium">
                        Código <span className="text-rose-600">*</span>
                      </label>
                      <Input
                        placeholder="Ej. PICH"
                        {...branchForm.register('codigo')}
                        disabled={isBranchPanelSubmitting}
                      />
                      <FieldError message={branchForm.formState.errors.codigo?.message} />
                      <p className="text-xs text-muted-foreground">
                        Máximo 20 caracteres (letras, números, guion bajo o guion). Debe ser
                        único dentro de la empresa.
                      </p>
                    </div>
                  )}

                  <div className="space-y-2">
                    <label className="text-sm font-medium">Dirección</label>
                    <Input
                      placeholder="Av. principal 123"
                      {...branchForm.register('direccion')}
                      disabled={isBranchPanelSubmitting}
                    />
                    <FieldError message={branchForm.formState.errors.direccion?.message} />
                  </div>

                  <div className="rounded-xl border border-sky-200 bg-sky-50/60 p-4 dark:border-sky-900 dark:bg-sky-950/20">
                    <p className="text-sm font-semibold">Datos fiscales para comprobantes electrónicos</p>
                    <p className="mt-1 text-xs text-muted-foreground">Completa la ubicación oficial de SUNAT de esta sucursal para emitir boletas y facturas.</p>
                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                      <div className="space-y-1.5"><label className="text-xs font-medium">Ubigeo (6 dígitos)</label><Input placeholder="120601" {...branchForm.register('ubigeo')} disabled={isBranchPanelSubmitting} /><FieldError message={branchForm.formState.errors.ubigeo?.message as string | undefined} /></div>
                      <div className="space-y-1.5"><label className="text-xs font-medium">Código de local SUNAT</label><Input placeholder="0000" {...branchForm.register('codigoLocalSunat')} disabled={isBranchPanelSubmitting} /><FieldError message={branchForm.formState.errors.codigoLocalSunat?.message as string | undefined} /></div>
                      <div className="space-y-1.5"><label className="text-xs font-medium">Departamento</label><Input placeholder="JUNÍN" {...branchForm.register('departamento')} disabled={isBranchPanelSubmitting} /><FieldError message={branchForm.formState.errors.departamento?.message as string | undefined} /></div>
                      <div className="space-y-1.5"><label className="text-xs font-medium">Provincia</label><Input placeholder="SATIPO" {...branchForm.register('provincia')} disabled={isBranchPanelSubmitting} /><FieldError message={branchForm.formState.errors.provincia?.message as string | undefined} /></div>
                      <div className="space-y-1.5 sm:col-span-2"><label className="text-xs font-medium">Distrito</label><Input placeholder="SATIPO" {...branchForm.register('distrito')} disabled={isBranchPanelSubmitting} /><FieldError message={branchForm.formState.errors.distrito?.message as string | undefined} /></div>
                    </div>
                  </div>

                  <div className="grid gap-4 md:grid-cols-2">
                    <div className="space-y-2">
                      <label className="text-sm font-medium">Teléfono</label>
                      <Input
                        placeholder="+51 900 000 000"
                        {...branchForm.register('telefono')}
                        disabled={isBranchPanelSubmitting}
                      />
                      <FieldError
                        message={branchForm.formState.errors.telefono?.message}
                      />
                    </div>
                    <div className="space-y-2">
                      <label className="text-sm font-medium">Correo</label>
                      <Input
                        type="email"
                        placeholder="sucursal@botica.pe"
                        {...branchForm.register('email')}
                        disabled={isBranchPanelSubmitting}
                      />
                      <FieldError message={branchForm.formState.errors.email?.message} />
                    </div>
                  </div>

                  <p className="rounded-lg border bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
                    El estado de la sucursal se administra desde Admin POS. El historial se conserva.
                  </p>
                </div>
              </div>
            </div>

            <div className="border-t bg-card p-4 sm:p-6">
              <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
                <SidePanelClose asChild>
                  <Button type="button" variant="outline" disabled={isBranchPanelSubmitting}>
                    Cancelar
                  </Button>
                </SidePanelClose>
                <Button type="submit" disabled={isBranchPanelSubmitting}>
                  {isBranchPanelSubmitting ? (
                    <>
                      <Loader className="mr-2 h-4 w-4" />
                      Guardando
                    </>
                  ) : selectedBranch ? (
                    'Guardar cambios'
                  ) : (
                    'Crear sucursal'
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
