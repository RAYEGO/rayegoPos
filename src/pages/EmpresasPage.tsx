import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { z } from 'zod'
import { Building2, Database, GitBranch, Globe2, Loader2, MoreHorizontal, Plus, RefreshCcw, Search, Server, ToggleLeft, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Loader } from '@/components/ui/loader'
import { ScrollArea } from '@/components/ui/scroll-area'
import { SidePanel, SidePanelClose, SidePanelContent } from '@/components/ui/side-panel'
import { Switch } from '@/components/ui/switch'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { adminPosService } from '@/services/adminPosService'
import { documentLookupService } from '@/services/documentLookupService'
import { getEnvironmentBadge, systemService, type SystemEnvironment } from '@/services/systemService'
import { useAuth } from '@/hooks/useAuth'
import { useAuthorization } from '@/hooks/useAuthorization'
import { useHandleUnauthorized } from '@/hooks/useHandleUnauthorized'
import { ApiError, ApiNetworkError } from '@/services/apiClient'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import type {
  CreateEmpresaAdminPayload,
  EmpresaAdminListItem,
  EmpresaDetail,
  EmpresaListItem,
  EmpresaSucursalListItem,
  CreateEmpresaPayload,
  TipoEmpresaListItem,
  UpdateEmpresaAdminPayload,
  UpdateEmpresaPayload,
} from '@/types/admin-pos'

type DrawerMode = 'create' | 'edit' | 'view'

const nullableText = () =>
  z.preprocess((value) => {
    if (typeof value === 'string' && value.trim() === '') {
      return null
    }
    return value
  }, z.string().nullable().optional())

const nullableEmail = () =>
  z.preprocess((value) => {
    if (typeof value === 'string' && value.trim() === '') return null
    return value
  }, z.string().email('Email inválido.').nullable().optional())

const empresaFormSchema = z
  .object({
    tipoEmpresaId: z.string().min(1, 'Selecciona un tipo.'),
    razonSocial: z.string().trim().min(3, 'Al menos 3 caracteres.').max(200, 'Máximo 200 caracteres.'),
    nombreComercial: nullableText(),
    numeroDocumento: z.string().trim().min(8, 'Mínimo 8 caracteres.').max(20, 'Máximo 20 caracteres.'),
    email: nullableEmail(),
    telefono: nullableText(),
    direccion: nullableText(),
    activo: z.boolean(),
    onboarding: z.boolean().optional(),
    sucursalCodigo: z.string().trim().max(20).optional(),
    sucursalNombre: z.string().trim().max(150).optional(),
    sucursalDireccion: nullableText(),
    sucursalTelefono: nullableText(),
    sucursalEmail: nullableEmail(),
    adminUsername: z.string().trim().max(50).optional(),
    adminEmail: nullableEmail(),
    adminPassword: z.string().trim().max(100).optional(),
    adminNombres: z.string().trim().max(120).optional(),
    adminApellidos: z.string().trim().max(120).optional(),
    adminTelefono: nullableText(),
    adminNumeroDocumento: nullableText(),
    adminActivo: z.boolean().optional(),
  })
  .superRefine((values, ctx) => {
    if (!values.onboarding) return
    if (!values.sucursalCodigo || !values.sucursalCodigo.trim()) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['sucursalCodigo'], message: 'Código de sucursal obligatorio.' })
    }
    if (!values.sucursalNombre || !values.sucursalNombre.trim()) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['sucursalNombre'], message: 'Nombre de sucursal obligatorio.' })
    }
    if (!values.adminUsername || !values.adminUsername.trim()) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['adminUsername'], message: 'Username obligatorio.' })
    }
    if (!values.adminPassword || values.adminPassword.trim().length < 8) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['adminPassword'], message: 'Contraseña obligatoria (mínimo 8 caracteres).' })
    }
    if (!values.adminNombres || !values.adminNombres.trim()) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['adminNombres'], message: 'Nombres obligatorios.' })
    }
    if (!values.adminApellidos || !values.adminApellidos.trim()) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['adminApellidos'], message: 'Apellidos obligatorios.' })
    }
  })

type EmpresaFormValues = {
  tipoEmpresaId: string
  razonSocial: string
  nombreComercial: string | null | undefined
  numeroDocumento: string
  email: string | null | undefined
  telefono: string | null | undefined
  direccion: string | null | undefined
  activo: boolean
  onboarding?: boolean
  sucursalCodigo?: string
  sucursalNombre?: string
  sucursalDireccion: string | null | undefined
  sucursalTelefono: string | null | undefined
  sucursalEmail: string | null | undefined
  adminUsername?: string
  adminEmail: string | null | undefined
  adminPassword?: string
  adminNombres?: string
  adminApellidos?: string
  adminTelefono: string | null | undefined
  adminNumeroDocumento: string | null | undefined
  adminActivo?: boolean
}

type AdminDrawerMode = 'create' | 'edit'

function FieldError({ message }: { message?: string }) {
  if (!message) return null
  return <p className="text-xs text-destructive">{message}</p>
}

function NativeSyncInput({
  name,
  setValue,
  id,
  placeholder,
  disabled,
  defaultValue,
  onNormalize,
  type,
  inputMode,
  inputRef,
}: {
  name: string
  setValue: (name: string, value: unknown, options?: { shouldDirty?: boolean; shouldValidate?: boolean }) => void
  id?: string
  placeholder?: string
  disabled?: boolean
  defaultValue?: string | null
  onNormalize?: (value: string) => string
  type?: string
  inputMode?: React.HTMLAttributes<HTMLInputElement>['inputMode']
  inputRef?: React.MutableRefObject<HTMLInputElement | null>
}) {
  const ref = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return

    const handler = () => {
      const raw = el.value
      const normalized = onNormalize ? onNormalize(raw) : raw
      if (normalized !== raw) {
        const pos = el.selectionStart
        el.value = normalized
        if (typeof pos === 'number') {
          const nextPos = Math.min(normalized.length, pos)
          el.setSelectionRange(nextPos, nextPos)
        }
      }
      setValue(name, normalized, { shouldDirty: true })
    }

    const blurHandler = () => {
      setValue(name, ref.current?.value ?? '', { shouldValidate: true })
    }

    el.addEventListener('input', handler)
    el.addEventListener('blur', blurHandler)
    return () => {
      el.removeEventListener('input', handler)
      el.removeEventListener('blur', blurHandler)
    }
  }, [name, onNormalize, setValue])

  return (
    <Input
      ref={(node) => {
        ref.current = node
        if (inputRef) inputRef.current = node
      }}
      id={id}
      name={name}
      placeholder={placeholder}
      disabled={disabled}
      defaultValue={defaultValue ?? ''}
      type={type}
      inputMode={inputMode}
    />
  )
}

function getApiErrorMessage(error: unknown) {
  if (error instanceof ApiError || error instanceof ApiNetworkError) return error.message
  if (error instanceof Error) return error.message
  return 'No fue posible completar la operación.'
}

export function EmpresasPage() {
  const { session } = useAuth()
  const authorization = useAuthorization()
  const handleUnauthorized = useHandleUnauthorized('EmpresasPage')
  const accessToken = session?.accessToken ?? ''

  const canManage = authorization.can('empresas.manage')
  const canManageAdmins = authorization.can('administradores.manage')

  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [items, setItems] = useState<EmpresaListItem[]>([])
  const [tipos, setTipos] = useState<TipoEmpresaListItem[]>([])
  const [search, setSearch] = useState('')
  const [environment, setEnvironment] = useState<SystemEnvironment | null>(null)
  const [environmentLoading, setEnvironmentLoading] = useState(false)
  const [environmentError, setEnvironmentError] = useState<string | null>(null)

  const [drawerMode, setDrawerMode] = useState<DrawerMode | null>(null)
  const [isDemoCreation, setIsDemoCreation] = useState(false)
  const [selectedIsDemo, setSelectedIsDemo] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isLookingUpCompanyRuc, setIsLookingUpCompanyRuc] = useState(false)
  const companyRucInputRef = useRef<HTMLInputElement | null>(null)
  const companyLegalNameInputRef = useRef<HTMLInputElement | null>(null)

  const [admins, setAdmins] = useState<EmpresaAdminListItem[]>([])
  const [branches, setBranches] = useState<EmpresaSucursalListItem[]>([])
  const [branchDialogOpen, setBranchDialogOpen] = useState(false)
  const [isBranchSubmitting, setIsBranchSubmitting] = useState(false)
  const [branchCode, setBranchCode] = useState('')
  const [branchName, setBranchName] = useState('')
  const [branchAddress, setBranchAddress] = useState('')
  const [branchPhone, setBranchPhone] = useState('')
  const [branchEmail, setBranchEmail] = useState('')
  const [adminDrawerMode, setAdminDrawerMode] = useState<AdminDrawerMode | null>(null)
  const [adminSelectedId, setAdminSelectedId] = useState<string | null>(null)
  const [isAdminLoading, setIsAdminLoading] = useState(false)
  const [isAdminSubmitting, setIsAdminSubmitting] = useState(false)
  const [adminDialogVersion, setAdminDialogVersion] = useState(0)

  const [adminUsername, setAdminUsername] = useState('')
  const [adminEmail, setAdminEmail] = useState('')
  const [adminPassword, setAdminPassword] = useState('')
  const [adminNombres, setAdminNombres] = useState('')
  const [adminApellidos, setAdminApellidos] = useState('')
  const [adminTelefono, setAdminTelefono] = useState('')
  const [adminNumeroDocumento, setAdminNumeroDocumento] = useState('')
  const [adminActivo, setAdminActivo] = useState(true)

  const [createBranchInline, setCreateBranchInline] = useState(false)
  const [newBranchCodigo, setNewBranchCodigo] = useState('PRINCIPAL')
  const [newBranchNombre, setNewBranchNombre] = useState('Sucursal principal')
  const [newBranchDireccion, setNewBranchDireccion] = useState('')
  const [newBranchTelefono, setNewBranchTelefono] = useState('')
  const [newBranchEmail, setNewBranchEmail] = useState('')

  const adminUsernameRef = useRef<HTMLInputElement | null>(null)
  const adminEmailRef = useRef<HTMLInputElement | null>(null)
  const adminPasswordRef = useRef<HTMLInputElement | null>(null)
  const adminTelefonoRef = useRef<HTMLInputElement | null>(null)
  const adminNombresRef = useRef<HTMLInputElement | null>(null)
  const adminApellidosRef = useRef<HTMLInputElement | null>(null)
  const adminNumeroDocumentoRef = useRef<HTMLInputElement | null>(null)
  const newBranchCodigoRef = useRef<HTMLInputElement | null>(null)
  const newBranchNombreRef = useRef<HTMLInputElement | null>(null)
  const newBranchDireccionRef = useRef<HTMLInputElement | null>(null)
  const newBranchTelefonoRef = useRef<HTMLInputElement | null>(null)
  const newBranchEmailRef = useRef<HTMLInputElement | null>(null)

  const {
    control,
    handleSubmit,
    reset,
    getValues,
    setValue,
    watch,
    formState: { errors },
  } = useForm<EmpresaFormValues>({
    resolver: zodResolver(empresaFormSchema) as never,
    defaultValues: {
      tipoEmpresaId: '',
      razonSocial: '',
      nombreComercial: null,
      numeroDocumento: '',
      email: null,
      telefono: null,
      direccion: null,
      activo: true,
      onboarding: false,
      sucursalCodigo: 'PRINCIPAL',
      sucursalNombre: 'Sucursal principal',
      sucursalDireccion: null,
      sucursalTelefono: null,
      sucursalEmail: null,
      adminUsername: '',
      adminEmail: null,
      adminPassword: '',
      adminNombres: '',
      adminApellidos: '',
      adminTelefono: null,
      adminNumeroDocumento: null,
      adminActivo: true,
    },
  })

  const watchActivo = watch('activo')
  const readOnly = drawerMode === 'view'
  const formKey = `${drawerMode ?? 'closed'}-${selectedId ?? 'new'}`
  const adminDialogKey = `${adminDrawerMode ?? 'closed'}-${adminSelectedId ?? 'new'}-${adminDialogVersion}`
  const nativeSetValue = (
    name: string,
    value: unknown,
    options?: { shouldDirty?: boolean; shouldValidate?: boolean },
  ) => setValue(name as never, value as never, options as never)

  async function lookupCompanyRuc() {
    if (!accessToken) return toast.error('La sesión no está disponible.')
    const ruc = String(getValues('numeroDocumento') ?? '').trim()
    if (!/^\d{11}$/.test(ruc)) return toast.error('Ingresa un RUC válido de 11 dígitos.')

    setIsLookingUpCompanyRuc(true)
    try {
      const response = await documentLookupService.lookup(accessToken, ruc)
      if (!response.found) {
        toast.error(response.reason === 'EXTERNAL_ERROR'
          ? 'No se pudo verificar ahora. Puedes completar los datos manualmente.'
          : 'No se encontraron datos para ese RUC. Puedes completar los datos manualmente.')
        return
      }
      const company = response.cliente
      if (company.tipoDocumento !== 'RUC') {
        toast.error('La consulta no devolvió información de RUC. Puedes completar los datos manualmente.')
        return
      }

      const legalName = company.razonSocial ?? ''
      setValue('numeroDocumento', company.numeroDocumento, { shouldDirty: true, shouldValidate: true })
      setValue('razonSocial', legalName, { shouldDirty: true, shouldValidate: true })
      setValue('direccion', company.direccion ?? getValues('direccion'), { shouldDirty: true })
      if (companyRucInputRef.current) companyRucInputRef.current.value = company.numeroDocumento
      if (companyLegalNameInputRef.current) companyLegalNameInputRef.current.value = legalName

      if (company.estado && !/ACTIVO/i.test(company.estado) || company.condicion && !/HABIDO/i.test(company.condicion)) {
        toast.warning(`RUC verificado: revisa su estado (${company.estado ?? 'sin dato'}) y condición (${company.condicion ?? 'sin dato'}).`)
      } else {
        toast.success('RUC verificado. Revisa los datos antes de guardar.')
      }
    } catch (lookupError) {
      toast.error(lookupError instanceof Error
        ? `${lookupError.message}. Puedes completar los datos manualmente.`
        : 'No se pudo verificar el RUC. Puedes completar los datos manualmente.')
    } finally {
      setIsLookingUpCompanyRuc(false)
    }
  }

  async function loadPlatformEnvironment() {
    if (!accessToken) return
    setEnvironmentLoading(true)
    setEnvironmentError(null)
    try {
      setEnvironment(await systemService.getEnvironment({ accessToken }))
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        void handleUnauthorized(err.status, err.message, { endpoint: 'systemEnvironment', page: 'EmpresasPage' })
      }
      setEnvironmentError(getApiErrorMessage(err))
    } finally {
      setEnvironmentLoading(false)
    }
  }

  useEffect(() => {
    if (!accessToken) return
    void loadPlatformEnvironment()
    setIsLoading(true)
    setError(null)
    Promise.all([adminPosService.listEmpresas(accessToken), adminPosService.listTiposEmpresa(accessToken)])
      .then(([empresas, tiposEmpresa]) => {
        setItems(empresas)
        setTipos(tiposEmpresa)
      })
      .catch((err) => {
        if (err instanceof ApiError) {
          void handleUnauthorized(err.status, err.message, { endpoint: 'listEmpresas', page: 'EmpresasPage' })
        } else if (err instanceof ApiNetworkError) {
          void handleUnauthorized(401, err.message, { endpoint: 'listEmpresas', page: 'EmpresasPage' })
        } else {
          void handleUnauthorized()
        }
        setError(getApiErrorMessage(err))
      })
      .finally(() => setIsLoading(false))
  }, [accessToken, handleUnauthorized])

  const loadAdminsAndBranches = async (empresaId: string) => {
    if (!accessToken) return
    setIsAdminLoading(true)
    try {
      const [adm, br] = await Promise.all([
        adminPosService.listEmpresaAdministradores(accessToken, empresaId),
        adminPosService.listEmpresaSucursales(accessToken, empresaId),
      ])
      setAdmins(adm)
      setBranches(br)
    } catch (err) {
      const msg = getApiErrorMessage(err)
      toast.error(msg)
      if (err instanceof ApiError) {
        void handleUnauthorized(err.status, err.message, { endpoint: 'loadAdminsAndBranches', page: 'EmpresasPage' })
      }
    } finally {
      setIsAdminLoading(false)
    }
  }

  const handleCreateBranch = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!accessToken || !selectedId || !canManage) return
    setIsBranchSubmitting(true)
    try {
      await adminPosService.createEmpresaSucursal(accessToken, selectedId, {
        codigo: branchCode.trim().toUpperCase(),
        nombre: branchName.trim(),
        direccion: branchAddress.trim() || null,
        telefono: branchPhone.trim() || null,
        email: branchEmail.trim() || null,
      })
      toast.success('Sucursal creada. Verifica que esté dentro de la cantidad contratada.')
      setBranchDialogOpen(false)
      setBranchCode('')
      setBranchName('')
      setBranchAddress('')
      setBranchPhone('')
      setBranchEmail('')
      await Promise.all([loadAdminsAndBranches(selectedId), reload()])
    } catch (err) {
      toast.error(getApiErrorMessage(err))
    } finally {
      setIsBranchSubmitting(false)
    }
  }

  const handleToggleBranchStatus = async (branch: EmpresaSucursalListItem) => {
    if (!accessToken || !selectedId || !canManage) return
    const nextActive = !branch.activo
    const prompt = nextActive
      ? `¿Activar la sucursal ${branch.nombre}?`
      : `¿Desactivar la sucursal ${branch.nombre}? Los usuarios asignados no podrán operar allí hasta reactivarla.`
    if (!window.confirm(prompt)) return
    try {
      await adminPosService.updateEmpresaSucursal(accessToken, selectedId, branch.id, { activo: nextActive })
      toast.success(nextActive ? 'Sucursal activada.' : 'Sucursal desactivada.')
      await Promise.all([loadAdminsAndBranches(selectedId), reload()])
    } catch (err) {
      toast.error(getApiErrorMessage(err))
    }
  }

  const handleDeleteBranch = async (branch: EmpresaSucursalListItem) => {
    if (!accessToken || !selectedId || !canManage) return
    if (branch.usuariosAsignados > 0) {
      toast.error('Primero quita los usuarios asignados a esta sucursal.')
      return
    }
    if (!window.confirm(`¿Eliminar la sucursal ${branch.nombre}? Se conservará su historial y esta acción no se puede deshacer desde aquí.`)) return
    try {
      await adminPosService.deleteEmpresaSucursal(accessToken, selectedId, branch.id)
      toast.success('Sucursal eliminada; el historial se conserva.')
      await Promise.all([loadAdminsAndBranches(selectedId), reload()])
    } catch (err) {
      toast.error(getApiErrorMessage(err))
    }
  }

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return items
    return items.filter((e) => {
      const tipoNombre = e.tipoEmpresa?.nombre ?? ''
      const tipoCodigo = e.tipoEmpresa?.codigo ?? ''
      return (
        e.razonSocial.toLowerCase().includes(q) ||
        e.numeroDocumento.toLowerCase().includes(q) ||
        tipoNombre.toLowerCase().includes(q) ||
        tipoCodigo.toLowerCase().includes(q)
      )
    })
  }, [items, search])

  const openAdminDrawerCreate = () => {
    setAdminDrawerMode('create')
    setAdminSelectedId(null)
    setAdminDialogVersion((v) => v + 1)
    setAdminUsername('')
    setAdminEmail('')
    setAdminPassword('')
    setAdminNombres('')
    setAdminApellidos('')
    setAdminTelefono('')
    setAdminNumeroDocumento('')
    setAdminActivo(true)
    setCreateBranchInline(branches.length === 0)
    setNewBranchCodigo('PRINCIPAL')
    setNewBranchNombre('Sucursal principal')
    setNewBranchDireccion('')
    setNewBranchTelefono('')
    setNewBranchEmail('')
  }

  const openAdminDrawerEdit = (admin: EmpresaAdminListItem) => {
    setAdminDrawerMode('edit')
    setAdminSelectedId(admin.id)
    setAdminDialogVersion((v) => v + 1)
    setAdminUsername(admin.username)
    setAdminEmail(admin.email ?? '')
    setAdminPassword('')
    setAdminNombres(admin.nombres)
    setAdminApellidos(admin.apellidos)
    setAdminTelefono(admin.telefono ?? '')
    setAdminNumeroDocumento('')
    setAdminActivo(admin.activo)
    setCreateBranchInline(false)
  }

  const closeAdminDrawer = () => {
    setAdminDrawerMode(null)
    setAdminSelectedId(null)
  }

  const handleSubmitAdmin = async () => {
    if (!accessToken) return
    if (!selectedId) return
    if (!authorization.can('administradores.manage')) return

    setIsAdminSubmitting(true)
    try {
      const username = adminUsernameRef.current?.value ?? ''
      const email = adminEmailRef.current?.value ?? ''
      const password = adminPasswordRef.current?.value ?? ''
      const telefono = adminTelefonoRef.current?.value ?? ''
      const nombres = adminNombresRef.current?.value ?? ''
      const apellidos = adminApellidosRef.current?.value ?? ''
      const numeroDocumento = adminNumeroDocumentoRef.current?.value ?? ''

      const branchCodigo = newBranchCodigoRef.current?.value ?? ''
      const branchNombre = newBranchNombreRef.current?.value ?? ''
      const branchDireccion = newBranchDireccionRef.current?.value ?? ''
      const branchTelefono = newBranchTelefonoRef.current?.value ?? ''
      const branchEmail = newBranchEmailRef.current?.value ?? ''

      if (adminDrawerMode === 'create') {
        const payload: CreateEmpresaAdminPayload = {
          username: username.trim(),
          email: email.trim() ? email.trim() : null,
          password,
          nombres,
          apellidos,
          telefono: telefono.trim() ? telefono.trim() : null,
          numeroDocumento: numeroDocumento.trim() ? numeroDocumento.trim() : null,
          activo: adminActivo,
          sucursalId: null,
          sucursal: createBranchInline
            ? {
                codigo: branchCodigo,
                nombre: branchNombre,
                direccion: branchDireccion.trim() ? branchDireccion.trim() : null,
                telefono: branchTelefono.trim() ? branchTelefono.trim() : null,
                email: branchEmail.trim() ? branchEmail.trim() : null,
              }
            : null,
        }
        await adminPosService.createEmpresaAdministrador(accessToken, selectedId, payload)
        toast.success('Administrador creado.')
        await loadAdminsAndBranches(selectedId)
        closeAdminDrawer()
        return
      }

      if (adminDrawerMode === 'edit' && adminSelectedId) {
        const payload: UpdateEmpresaAdminPayload = {
          email: email.trim() ? email.trim() : null,
          password: password.trim() ? password.trim() : null,
          nombres,
          apellidos,
          telefono: telefono.trim() ? telefono.trim() : null,
          numeroDocumento: numeroDocumento.trim() ? numeroDocumento.trim() : null,
          activo: adminActivo,
        }
        await adminPosService.updateEmpresaAdministrador(accessToken, selectedId, adminSelectedId, payload)
        toast.success('Administrador actualizado.')
        await loadAdminsAndBranches(selectedId)
        closeAdminDrawer()
      }
    } catch (err) {
      if (err instanceof ApiError) {
        void handleUnauthorized(err.status, err.message, { endpoint: 'handleSubmitAdmin', page: 'EmpresasPage' })
      } else if (err instanceof ApiNetworkError) {
        void handleUnauthorized(401, err.message, { endpoint: 'handleSubmitAdmin', page: 'EmpresasPage' })
      } else {
        void handleUnauthorized()
      }
      toast.error(getApiErrorMessage(err))
    } finally {
      setIsAdminSubmitting(false)
    }
  }

  function closeDrawer() {
    setDrawerMode(null)
    setSelectedId(null)
    setSelectedIsDemo(false)
    setAdmins([])
    setBranches([])
    setAdminDrawerMode(null)
    setAdminSelectedId(null)
  }

  function openDrawer(mode: DrawerMode, empresa?: EmpresaListItem | EmpresaDetail, asDemo = false) {
    setDrawerMode(mode)
    setSelectedId(empresa?.id ?? null)
    setIsDemoCreation(mode === 'create' && asDemo)
    setSelectedIsDemo(mode !== 'create' && Boolean(empresa?.esDemo))

    if (mode === 'create') {
      const firstTipo = tipos.find((t) => t.activo) ?? tipos[0]
      reset({
        tipoEmpresaId: firstTipo?.id ?? '',
        razonSocial: '',
        nombreComercial: null,
        numeroDocumento: '',
        email: null,
        telefono: null,
        direccion: null,
        activo: true,
        onboarding: true,
        sucursalCodigo: 'PRINCIPAL',
        sucursalNombre: 'Sucursal principal',
        sucursalDireccion: null,
        sucursalTelefono: null,
        sucursalEmail: null,
        adminUsername: '',
        adminEmail: null,
        adminPassword: '',
        adminNombres: '',
        adminApellidos: '',
        adminTelefono: null,
        adminNumeroDocumento: null,
        adminActivo: true,
      })
      setAdmins([])
      setBranches([])
      setAdminDrawerMode(null)
      setAdminSelectedId(null)
      return
    }

    if (!empresa) return
    const detailPromise =
      'tipoDocumento' in empresa
        ? Promise.resolve(empresa as EmpresaDetail)
        : adminPosService.getEmpresa(accessToken, empresa.id)

    detailPromise
      .then((detail) => {
        setSelectedIsDemo(detail.esDemo)
        reset({
          tipoEmpresaId: detail.tipoEmpresaId,
          razonSocial: detail.razonSocial,
          nombreComercial: detail.nombreComercial,
          numeroDocumento: detail.numeroDocumento,
          email: detail.email,
          telefono: detail.telefono,
          direccion: detail.direccion,
          activo: detail.activo,
          onboarding: false,
          sucursalCodigo: 'PRINCIPAL',
          sucursalNombre: 'Sucursal principal',
          sucursalDireccion: null,
          sucursalTelefono: null,
          sucursalEmail: null,
          adminUsername: '',
          adminEmail: null,
          adminPassword: '',
          adminNombres: '',
          adminApellidos: '',
          adminTelefono: null,
          adminNumeroDocumento: null,
          adminActivo: true,
        })
        void loadAdminsAndBranches(detail.id)
      })
      .catch((err) => {
        if (err instanceof ApiError) {
          void handleUnauthorized(err.status, err.message, { endpoint: 'getEmpresa', page: 'EmpresasPage' })
        } else if (err instanceof ApiNetworkError) {
          void handleUnauthorized(401, err.message, { endpoint: 'getEmpresa', page: 'EmpresasPage' })
        } else {
          void handleUnauthorized()
        }
        toast.error(getApiErrorMessage(err))
      })
  }

  async function reload() {
    if (!accessToken) return
    setIsLoading(true)
    setError(null)
    try {
      const empresas = await adminPosService.listEmpresas(accessToken)
      setItems(empresas)
    } catch (err) {
      if (err instanceof ApiError) {
        void handleUnauthorized(err.status, err.message, { endpoint: 'listEmpresas', page: 'EmpresasPage' })
      } else if (err instanceof ApiNetworkError) {
        void handleUnauthorized(401, err.message, { endpoint: 'listEmpresas', page: 'EmpresasPage' })
      } else {
        void handleUnauthorized()
      }
      setError(getApiErrorMessage(err))
    } finally {
      setIsLoading(false)
    }
  }

  async function toggleEstado(empresa: EmpresaListItem) {
    if (!canManage) return
    try {
      await adminPosService.toggleEmpresa(accessToken, empresa.id)
      setItems((prev) => prev.map((e) => (e.id === empresa.id ? { ...e, activo: !e.activo } : e)))
      toast.success(empresa.activo ? 'Empresa desactivada.' : 'Empresa activada.')
    } catch (err) {
      if (err instanceof ApiError) {
        void handleUnauthorized(err.status, err.message, { endpoint: 'toggleEmpresa', page: 'EmpresasPage' })
      } else if (err instanceof ApiNetworkError) {
        void handleUnauthorized(401, err.message, { endpoint: 'toggleEmpresa', page: 'EmpresasPage' })
      } else {
        void handleUnauthorized()
      }
      toast.error(getApiErrorMessage(err))
    }
  }

  async function onSubmit(values: any) {
    const typedValues = values as EmpresaFormValues
    if (!accessToken || readOnly) return
    if (!canManage) return
    setIsSubmitting(true)
    try {
      const payload = {
        tipoEmpresaId: typedValues.tipoEmpresaId,
        razonSocial: typedValues.razonSocial,
        nombreComercial: (typedValues.nombreComercial ?? null) as string | null,
        numeroDocumento: typedValues.numeroDocumento,
        email: (typedValues.email ?? null) as string | null,
        telefono: (typedValues.telefono ?? null) as string | null,
        direccion: (typedValues.direccion ?? null) as string | null,
        activo: typedValues.activo ?? true,
      } as CreateEmpresaPayload & UpdateEmpresaPayload

      if (drawerMode === 'create') {
        const onboarding = Boolean(typedValues.onboarding)
        if (onboarding) {
          await adminPosService.createEmpresaOnboarding(accessToken, {
            esDemo: isDemoCreation,
            empresa: payload,
            sucursal: {
              codigo: (typedValues.sucursalCodigo ?? '').trim(),
              nombre: (typedValues.sucursalNombre ?? '').trim(),
              direccion: (typedValues.sucursalDireccion ?? null) as string | null,
              telefono: (typedValues.sucursalTelefono ?? null) as string | null,
              email: (typedValues.sucursalEmail ?? null) as string | null,
            },
            admin: {
              username: (typedValues.adminUsername ?? '').trim(),
              email: (typedValues.adminEmail ?? null) as string | null,
              password: (typedValues.adminPassword ?? '').trim(),
              nombres: (typedValues.adminNombres ?? '').trim(),
              apellidos: (typedValues.adminApellidos ?? '').trim(),
              numeroDocumento: (typedValues.adminNumeroDocumento ?? null) as string | null,
              telefono: (typedValues.adminTelefono ?? null) as string | null,
              activo: typedValues.adminActivo ?? true,
            },
          })
        } else {
          await adminPosService.createEmpresa(accessToken, payload)
        }
        toast.success(isDemoCreation ? 'Empresa demo y acceso administrador creados. Guarda las credenciales para compartirlas.' : 'Empresa creada correctamente.')
      } else if (drawerMode === 'edit' && selectedId) {
        await adminPosService.updateEmpresa(accessToken, selectedId, payload)
        toast.success('Empresa actualizada correctamente.')
      }

      await reload()
      closeDrawer()
    } catch (err) {
      if (err instanceof ApiError) {
        void handleUnauthorized(err.status, err.message, { endpoint: 'create/updateEmpresa', page: 'EmpresasPage' })
      } else if (err instanceof ApiNetworkError) {
        void handleUnauthorized(401, err.message, { endpoint: 'create/updateEmpresa', page: 'EmpresasPage' })
      } else {
        void handleUnauthorized()
      }
      toast.error(getApiErrorMessage(err))
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-6 px-4 py-6 sm:px-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Building2 className="h-5 w-5 text-muted-foreground" />
            <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Administración POS</p>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">Empresas</h1>
          <p className="text-sm text-muted-foreground">Administra las empresas registradas en la plataforma.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full max-w-sm">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar empresa, RUC o tipo…" className="pl-9" />
          </div>
          <Button variant="outline" onClick={() => void reload()}>
            <RefreshCcw className="h-4 w-4" />
            Actualizar
          </Button>
          <Button onClick={() => openDrawer('create')} disabled={!canManage}>
            <Plus className="h-4 w-4" />
            Nueva empresa
          </Button>
          <Button variant="outline" onClick={() => openDrawer('create', undefined, true)} disabled={!canManage}>
            <Plus className="h-4 w-4" />
            Crear empresa demo
          </Button>
        </div>
      </div>

      <Card className="border-border/70 shadow-sm">
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <CardTitle className="text-base">Entorno de plataforma</CardTitle>
            <CardDescription>Diagnóstico técnico de la instancia para soporte de Admin POS.</CardDescription>
          </div>
          <Button size="sm" variant="outline" onClick={() => void loadPlatformEnvironment()} disabled={environmentLoading}>
            <RefreshCcw className={`mr-2 h-4 w-4 ${environmentLoading ? 'animate-spin' : ''}`} />
            {environmentLoading ? 'Actualizando…' : 'Actualizar entorno'}
          </Button>
        </CardHeader>
        <CardContent>
          {environmentError ? (
            <p className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{environmentError}</p>
          ) : environment ? (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
              <div className="rounded-lg border p-3"><p className="flex items-center gap-2 text-xs font-medium text-muted-foreground"><Globe2 className="h-3.5 w-3.5" />Entorno</p><p className="mt-2 text-sm font-semibold">{getEnvironmentBadge(environment.environment).label}</p></div>
              <div className="rounded-lg border p-3"><p className="flex items-center gap-2 text-xs font-medium text-muted-foreground"><Server className="h-3.5 w-3.5" />API</p><p className="mt-2 break-words text-sm font-semibold">{environment.api}</p></div>
              <div className="rounded-lg border p-3"><p className="flex items-center gap-2 text-xs font-medium text-muted-foreground"><Database className="h-3.5 w-3.5" />Base de datos</p><p className="mt-2 break-words text-sm font-semibold">{environment.database}</p></div>
              <div className="rounded-lg border p-3"><p className="flex items-center gap-2 text-xs font-medium text-muted-foreground"><GitBranch className="h-3.5 w-3.5" />Rama</p><p className="mt-2 break-words text-sm font-semibold">{environment.branch ?? '—'}</p></div>
              <div className="rounded-lg border p-3"><p className="flex items-center gap-2 text-xs font-medium text-muted-foreground"><Database className="h-3.5 w-3.5" />Conexión BD</p><p className={`mt-2 text-sm font-semibold ${environment.databaseConnected ? 'text-emerald-700' : 'text-destructive'}`}>{environment.databaseConnected ? 'Conectada' : 'No conectada'}</p></div>
            </div>
          ) : environmentLoading ? (
            <p className="text-sm text-muted-foreground">Consultando entorno…</p>
          ) : (
            <p className="text-sm text-muted-foreground">No hay información de entorno disponible.</p>
          )}
        </CardContent>
      </Card>

      {isLoading ? (
        <div className="flex items-center justify-center py-24">
          <Loader className="h-8 w-8" />
        </div>
      ) : error ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center gap-2 py-16 text-center">
            <p className="text-sm font-medium text-destructive">No se pudo cargar la información.</p>
            <p className="text-sm text-muted-foreground">{error}</p>
          </CardContent>
        </Card>
      ) : filteredItems.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center gap-2 py-20 text-center">
            <Building2 className="h-10 w-10 text-muted-foreground" />
            <p className="text-sm font-medium">{search.trim() ? 'No hay resultados para tu búsqueda.' : 'Aún no hay empresas.'}</p>
            <p className="text-sm text-muted-foreground">{search.trim() ? 'Prueba con otros términos.' : 'Crea la primera empresa para empezar a operar.'}</p>
            {canManage && !search.trim() ? (
              <Button onClick={() => openDrawer('create')} size="sm" className="mt-2">
                <Plus className="h-4 w-4" />
                Crear empresa
              </Button>
            ) : null}
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {filteredItems.map((empresa) => (
            <Card key={empresa.id} className="overflow-hidden">
              <div className="h-1.5" style={{ backgroundColor: empresa.tipoEmpresa?.color ?? '#6b7280' }} aria-hidden />
              <CardHeader>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <Building2 className="h-4 w-4 text-muted-foreground" />
                      <CardTitle className="truncate text-base">{empresa.razonSocial}</CardTitle>
                      {empresa.esDemo ? <Badge variant="outline" className="shrink-0 border-amber-300 bg-amber-50 text-amber-800">Demo</Badge> : null}
                    </div>
                    <CardDescription className="mt-1">RUC {empresa.numeroDocumento}</CardDescription>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant={empresa.activo ? 'success' : 'outline'}>{empresa.activo ? 'Activa' : 'Inactiva'}</Badge>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon">
                          <MoreHorizontal className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-52">
                        <DropdownMenuLabel>Opciones</DropdownMenuLabel>
                        <DropdownMenuItem onClick={() => openDrawer('view', empresa)}>Ver detalle</DropdownMenuItem>
                        <DropdownMenuItem onClick={() => openDrawer('edit', empresa)} disabled={!canManage}>
                          Editar
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onClick={() => toggleEstado(empresa)} disabled={!canManage}>
                          <ToggleLeft className="mr-2 h-4 w-4 text-muted-foreground" />
                          {empresa.activo ? 'Desactivar' : 'Activar'}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Badge variant="outline" style={{ borderColor: empresa.tipoEmpresa?.color ?? undefined, color: empresa.tipoEmpresa?.color ?? undefined }}>
                    {empresa.tipoEmpresa?.nombre ?? 'Sin tipo'}
                  </Badge>
                  <Badge variant="outline">{empresa.sucursalesCount} sucursales</Badge>
                  <Badge variant="outline">{empresa.usuariosCount} usuarios</Badge>
                      {!empresa.hasAdminEmpresa ? (
                        <Badge variant="destructive">Sin administrador</Badge>
                      ) : null}
                </div>
                <p className="mt-2 text-xs text-muted-foreground">
                  Registro {empresa.createdAt ? new Date(empresa.createdAt).toLocaleDateString('es-PE') : '—'}
                </p>
              </CardHeader>
            </Card>
          ))}
        </div>
      )}

      <SidePanel open={Boolean(drawerMode)} onOpenChange={(open) => !open && closeDrawer()}>
        <SidePanelContent className="max-w-2xl">
          <form key={formKey} onSubmit={handleSubmit(onSubmit)} className="flex min-h-0 flex-1 flex-col">
            <header className="flex shrink-0 items-start justify-between gap-4 border-b px-6 py-4">
              <div className="space-y-1">
                <h2 className="text-xl font-semibold tracking-tight">
                  {drawerMode === 'create' ? (isDemoCreation ? 'Crear empresa demo' : 'Nueva empresa') : drawerMode === 'edit' ? 'Editar empresa' : 'Detalle de empresa'}
                </h2>
                <p className="text-sm text-muted-foreground">
                  {drawerMode === 'create'
                    ? isDemoCreation ? 'Prepara un espacio de demostración reutilizable y sus credenciales de acceso.' : 'Registra una nueva empresa y asigna su tipo.'
                    : drawerMode === 'edit'
                      ? 'Actualiza la información y el tipo de empresa.'
                      : 'Consulta los datos de la empresa.'}
                </p>
              </div>
              <SidePanelClose asChild>
                <Button variant="ghost" size="icon" type="button">
                  <X className="h-4 w-4" />
                </Button>
              </SidePanelClose>
            </header>

            <ScrollArea className="min-h-0 flex-1" viewportClassName="px-6 py-4 pb-32">
              <div className="space-y-5">
                {drawerMode === 'create' && isDemoCreation ? (
                  <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
                    <p className="font-semibold">Entorno de demostración reutilizable</p>
                    <p className="mt-1">Crea una empresa con datos ficticios y entrega las credenciales definidas aquí a un cliente a la vez. Antes de compartirla con otra persona, cambia las credenciales y restablece los datos de prueba. La emisión electrónica en producción quedará bloqueada para esta empresa.</p>
                  </div>
                ) : null}
                <div className="space-y-1.5">
                  <Label>Tipo de empresa <span className="text-destructive">*</span></Label>
                  <Controller
                    control={control}
                    name="tipoEmpresaId"
                    render={({ field }) => (
                      <Select value={field.value} onValueChange={field.onChange} disabled={readOnly}>
                        <SelectTrigger>
                          <SelectValue placeholder="Seleccionar" />
                        </SelectTrigger>
                        <SelectContent>
                          {tipos.map((t) => (
                            <SelectItem key={t.id} value={t.id}>
                              {t.nombre} ({t.codigo})
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  />
                  <FieldError message={errors.tipoEmpresaId?.message} />
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label>Razón social <span className="text-destructive">*</span></Label>
                    <NativeSyncInput
                      name="razonSocial"
                      setValue={nativeSetValue}
                      disabled={readOnly}
                      defaultValue={getValues('razonSocial')}
                      inputRef={companyLegalNameInputRef}
                    />
                    <FieldError message={errors.razonSocial?.message} />
                  </div>

                  <div className="space-y-1.5">
                    <Label>RUC <span className="text-destructive">*</span></Label>
                    <div className="flex gap-2">
                      <NativeSyncInput
                        name="numeroDocumento"
                        setValue={nativeSetValue}
                        disabled={readOnly}
                        defaultValue={getValues('numeroDocumento')}
                        inputMode="numeric"
                        inputRef={companyRucInputRef}
                      />
                      <Button type="button" variant="outline" className="shrink-0" onClick={() => void lookupCompanyRuc()} disabled={readOnly || isSubmitting || isLookingUpCompanyRuc}>
                        {isLookingUpCompanyRuc ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                        {isLookingUpCompanyRuc ? 'Consultando…' : 'Verificar RUC'}
                      </Button>
                    </div>
                    <FieldError message={errors.numeroDocumento?.message} />
                  </div>

                  <div className="space-y-1.5">
                    <Label>Nombre comercial</Label>
                    <NativeSyncInput
                      name="nombreComercial"
                      setValue={nativeSetValue}
                      disabled={readOnly}
                      defaultValue={getValues('nombreComercial') ?? ''}
                    />
                    <FieldError message={errors.nombreComercial?.message} />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label>Email</Label>
                    <NativeSyncInput
                      name="email"
                      setValue={nativeSetValue}
                      disabled={readOnly}
                      defaultValue={getValues('email') ?? ''}
                    />
                    <FieldError message={errors.email?.message} />
                  </div>

                  <div className="space-y-1.5">
                    <Label>Teléfono</Label>
                    <NativeSyncInput
                      name="telefono"
                      setValue={nativeSetValue}
                      disabled={readOnly}
                      defaultValue={getValues('telefono') ?? ''}
                    />
                    <FieldError message={errors.telefono?.message} />
                  </div>

                  <div className="space-y-1.5 sm:col-span-2">
                    <Label>Dirección</Label>
                    <NativeSyncInput
                      name="direccion"
                      setValue={nativeSetValue}
                      disabled={readOnly}
                      defaultValue={getValues('direccion') ?? ''}
                    />
                    <FieldError message={errors.direccion?.message} />
                  </div>
                </div>

                {drawerMode === 'create' ? (
                  <div className="rounded-2xl border p-4">
                    <div className="space-y-4">
                      <div>
                        <p className="text-sm font-semibold text-foreground">Sucursal inicial</p>
                        <p className="text-xs text-muted-foreground">Se creará una sucursal principal para la empresa.</p>
                      </div>

                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <div className="space-y-1.5">
                          <Label>Código <span className="text-destructive">*</span></Label>
                          <NativeSyncInput
                            name="sucursalCodigo"
                            setValue={nativeSetValue}
                            disabled={readOnly}
                            defaultValue={getValues('sucursalCodigo') ?? ''}
                            onNormalize={(value) => value.toUpperCase().replace(/\s+/g, '_')}
                          />
                          <FieldError message={errors.sucursalCodigo?.message} />
                        </div>

                        <div className="space-y-1.5">
                          <Label>Nombre <span className="text-destructive">*</span></Label>
                          <NativeSyncInput
                            name="sucursalNombre"
                            setValue={nativeSetValue}
                            disabled={readOnly}
                            defaultValue={getValues('sucursalNombre') ?? ''}
                          />
                          <FieldError message={errors.sucursalNombre?.message} />
                        </div>

                        <div className="space-y-1.5 sm:col-span-2">
                          <Label>Dirección</Label>
                          <NativeSyncInput
                            name="sucursalDireccion"
                            setValue={nativeSetValue}
                            disabled={readOnly}
                            defaultValue={getValues('sucursalDireccion') ?? ''}
                          />
                          <FieldError message={errors.sucursalDireccion?.message} />
                        </div>

                        <div className="space-y-1.5">
                          <Label>Teléfono</Label>
                          <NativeSyncInput
                            name="sucursalTelefono"
                            setValue={nativeSetValue}
                            disabled={readOnly}
                            defaultValue={getValues('sucursalTelefono') ?? ''}
                          />
                          <FieldError message={errors.sucursalTelefono?.message} />
                        </div>

                        <div className="space-y-1.5">
                          <Label>Email</Label>
                          <NativeSyncInput
                            name="sucursalEmail"
                            setValue={nativeSetValue}
                            disabled={readOnly}
                            defaultValue={getValues('sucursalEmail') ?? ''}
                          />
                          <FieldError message={errors.sucursalEmail?.message} />
                        </div>
                      </div>
                    </div>
                  </div>
                ) : null}

                {drawerMode === 'create' ? (
                  <div className="rounded-2xl border p-4">
                    <div className="space-y-4">
                      <div>
                        <p className="text-sm font-semibold text-foreground">Administrador de empresa</p>
                        <p className="text-xs text-muted-foreground">Se creará el primer administrador asociado a la sucursal principal.</p>
                      </div>

                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <div className="space-y-1.5">
                          <Label>Username <span className="text-destructive">*</span></Label>
                          <NativeSyncInput
                            name="adminUsername"
                            setValue={nativeSetValue}
                            disabled={readOnly}
                            defaultValue={getValues('adminUsername') ?? ''}
                          />
                          <FieldError message={errors.adminUsername?.message} />
                        </div>

                        <div className="space-y-1.5">
                          <Label>Email</Label>
                          <NativeSyncInput
                            name="adminEmail"
                            setValue={nativeSetValue}
                            disabled={readOnly}
                            defaultValue={getValues('adminEmail') ?? ''}
                          />
                          <FieldError message={errors.adminEmail?.message} />
                        </div>

                        <div className="space-y-1.5">
                          <Label>Contraseña <span className="text-destructive">*</span></Label>
                          <NativeSyncInput
                            name="adminPassword"
                            setValue={nativeSetValue}
                            disabled={readOnly}
                            defaultValue={getValues('adminPassword') ?? ''}
                            type="password"
                          />
                          <FieldError message={errors.adminPassword?.message} />
                        </div>

                        <div className="space-y-1.5">
                          <Label>Teléfono</Label>
                          <NativeSyncInput
                            name="adminTelefono"
                            setValue={nativeSetValue}
                            disabled={readOnly}
                            defaultValue={getValues('adminTelefono') ?? ''}
                          />
                          <FieldError message={errors.adminTelefono?.message} />
                        </div>

                        <div className="space-y-1.5">
                          <Label>Nombres <span className="text-destructive">*</span></Label>
                          <NativeSyncInput
                            name="adminNombres"
                            setValue={nativeSetValue}
                            disabled={readOnly}
                            defaultValue={getValues('adminNombres') ?? ''}
                          />
                          <FieldError message={errors.adminNombres?.message} />
                        </div>

                        <div className="space-y-1.5">
                          <Label>Apellidos <span className="text-destructive">*</span></Label>
                          <NativeSyncInput
                            name="adminApellidos"
                            setValue={nativeSetValue}
                            disabled={readOnly}
                            defaultValue={getValues('adminApellidos') ?? ''}
                          />
                          <FieldError message={errors.adminApellidos?.message} />
                        </div>

                        <div className="space-y-1.5 sm:col-span-2">
                          <Label>Documento</Label>
                          <NativeSyncInput
                            name="adminNumeroDocumento"
                            setValue={nativeSetValue}
                            disabled={readOnly}
                            defaultValue={getValues('adminNumeroDocumento') ?? ''}
                          />
                          <FieldError message={errors.adminNumeroDocumento?.message} />
                        </div>
                      </div>
                    </div>
                  </div>
                ) : null}

                {drawerMode !== 'create' ? (
                  <div className="rounded-2xl border p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className="text-sm font-semibold text-foreground">Sucursales ({branches.length})</p>
                        <p className="text-xs text-muted-foreground">Las altas corresponden a Admin POS y deben respetar la cantidad contratada.</p>
                      </div>
                      {canManage ? (
                        <Button type="button" size="sm" variant="outline" onClick={() => setBranchDialogOpen(true)}>
                          <Plus className="h-4 w-4" />
                          Nueva sucursal
                        </Button>
                      ) : null}
                    </div>
                    <div className="mt-4 space-y-2">
                      {branches.map((branch) => (
                        <div key={branch.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2">
                          <div className="flex min-w-0 items-center gap-2">
                            <Building2 className="h-4 w-4 shrink-0 text-muted-foreground" />
                            <div className="min-w-0">
                              <p className="truncate text-sm font-medium">{branch.nombre}</p>
                              <p className="text-xs text-muted-foreground">{branch.codigo}{branch.esPrincipal ? ' · Principal' : ''}</p>
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center justify-end gap-2">
                            <Badge variant={branch.activo ? 'success' : 'outline'}>{branch.activo ? 'Activa' : 'Inactiva'}</Badge>
                            <span className="text-xs text-muted-foreground">{branch.usuariosAsignados} usuario(s)</span>
                            {canManage ? <>
                              <Button type="button" size="sm" variant="outline" onClick={() => void handleToggleBranchStatus(branch)}>
                                {branch.activo ? 'Desactivar' : 'Activar'}
                              </Button>
                              <Button type="button" size="sm" variant="outline" disabled={branch.usuariosAsignados > 0} title={branch.usuariosAsignados > 0 ? 'Quita primero los usuarios asignados' : 'Eliminar sucursal'} onClick={() => void handleDeleteBranch(branch)}>
                                <Trash2 className="h-4 w-4" />Eliminar
                              </Button>
                            </> : null}
                          </div>
                        </div>
                      ))}
                      {branches.length === 0 ? <p className="text-sm text-muted-foreground">Esta empresa aún no tiene sucursales.</p> : null}
                    </div>
                  </div>
                ) : null}

                {drawerMode !== 'create' ? (
                  <div className="rounded-2xl border p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className="text-sm font-semibold text-foreground">Administradores de empresa</p>
                        <p className="text-xs text-muted-foreground">
                          Crea y gestiona los usuarios con rol ADMIN_EMPRESA para esta empresa.
                        </p>
                      </div>
                      {canManageAdmins ? (
                        <Button type="button" size="sm" onClick={openAdminDrawerCreate} disabled={!selectedId}>
                          <Plus className="h-4 w-4" />
                          Agregar administrador
                        </Button>
                      ) : null}
                    </div>

                    <div className="mt-4 space-y-2">
                      {isAdminLoading ? (
                        <div className="flex items-center gap-2 text-sm text-muted-foreground">
                          <Loader2 className="h-4 w-4 animate-spin" />
                          Cargando administradores...
                        </div>
                      ) : admins.length === 0 ? (
                        <p className="text-sm text-muted-foreground">Aún no hay administradores registrados para esta empresa.</p>
                      ) : (
                        <div className="space-y-2">
                          {admins.map((admin) => (
                            <div key={admin.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2">
                              <div className="min-w-0">
                                <p className="truncate text-sm font-medium">
                                  {admin.apellidos} {admin.nombres}
                                </p>
                                <p className="truncate text-xs text-muted-foreground">
                                  {admin.username}
                                  {admin.email ? ` · ${admin.email}` : ''}
                                </p>
                              </div>
                              <div className="flex items-center gap-2">
                                <Badge variant={admin.activo ? 'success' : 'outline'}>
                                  {admin.activo ? 'Activo' : 'Inactivo'}
                                </Badge>
                                {canManageAdmins ? (
                                  <>
                                    {selectedIsDemo ? (
                                      admin.demoAccesoActivo ? (
                                        <Button
                                          type="button"
                                          variant="outline"
                                          size="sm"
                                          onClick={async () => {
                                            if (!selectedId) return
                                            try {
                                              await adminPosService.setDemoAccessUser(accessToken, selectedId, null)
                                              toast.success('Acceso a la demo finalizado. La sesión activa quedará invalidada.')
                                              await loadAdminsAndBranches(selectedId)
                                            } catch (err) {
                                              toast.error(getApiErrorMessage(err))
                                            }
                                          }}
                                        >
                                          Finalizar acceso
                                        </Button>
                                      ) : (
                                        <Button
                                          type="button"
                                          variant="outline"
                                          size="sm"
                                          disabled={!admin.activo}
                                          onClick={async () => {
                                            if (!selectedId) return
                                            try {
                                              await adminPosService.setDemoAccessUser(accessToken, selectedId, admin.id)
                                              toast.success('Acceso a la demo asignado. Cualquier sesión demo anterior quedó invalidada.')
                                              await loadAdminsAndBranches(selectedId)
                                            } catch (err) {
                                              toast.error(getApiErrorMessage(err))
                                            }
                                          }}
                                        >
                                          Dar acceso a demo
                                        </Button>
                                      )
                                    ) : null}
                                    <Button type="button" variant="outline" size="sm" onClick={() => openAdminDrawerEdit(admin)}>
                                      Editar
                                    </Button>
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="sm"
                                      onClick={async () => {
                                        if (!selectedId) return
                                        try {
                                          await adminPosService.toggleEmpresaAdministrador(accessToken, selectedId, admin.id)
                                          toast.success(admin.activo ? 'Administrador desactivado.' : 'Administrador activado.')
                                          await loadAdminsAndBranches(selectedId)
                                        } catch (err) {
                                          toast.error(getApiErrorMessage(err))
                                        }
                                      }}
                                    >
                                      {admin.activo ? 'Desactivar' : 'Activar'}
                                    </Button>
                                  </>
                                ) : null}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                ) : null}

                <div className="rounded-2xl border p-4">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-foreground">Estado</p>
                      <p className="text-xs text-muted-foreground">
                        {watchActivo ? 'Visible y habilitada' : 'Inactiva para nuevas operaciones'}
                      </p>
                    </div>
                    <Switch
                      checked={Boolean(watchActivo)}
                      onCheckedChange={(v) => setValue('activo', v, { shouldDirty: true })}
                      disabled={readOnly}
                    />
                  </div>
                </div>
              </div>
            </ScrollArea>

            <Dialog open={branchDialogOpen} onOpenChange={setBranchDialogOpen}>
              <DialogContent className="max-w-xl">
                <form onSubmit={handleCreateBranch} className="space-y-4">
                  <DialogHeader>
                    <DialogTitle>Nueva sucursal</DialogTitle>
                  </DialogHeader>
                  <p className="text-sm text-muted-foreground">Confirma que la empresa tenga contratada esta sucursal antes de crearla.</p>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="new-branch-code">Código</Label>
                      <Input id="new-branch-code" value={branchCode} onChange={(event) => setBranchCode(event.target.value)} maxLength={20} required disabled={isBranchSubmitting} />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="new-branch-name">Nombre</Label>
                      <Input id="new-branch-name" value={branchName} onChange={(event) => setBranchName(event.target.value)} maxLength={150} required disabled={isBranchSubmitting} />
                    </div>
                    <div className="space-y-1.5 sm:col-span-2">
                      <Label htmlFor="new-branch-address">Dirección</Label>
                      <Input id="new-branch-address" value={branchAddress} onChange={(event) => setBranchAddress(event.target.value)} maxLength={255} disabled={isBranchSubmitting} />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="new-branch-phone">Teléfono</Label>
                      <Input id="new-branch-phone" value={branchPhone} onChange={(event) => setBranchPhone(event.target.value)} maxLength={30} disabled={isBranchSubmitting} />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="new-branch-email">Correo</Label>
                      <Input id="new-branch-email" type="email" value={branchEmail} onChange={(event) => setBranchEmail(event.target.value)} maxLength={150} disabled={isBranchSubmitting} />
                    </div>
                  </div>
                  <DialogFooter>
                    <Button type="button" variant="outline" onClick={() => setBranchDialogOpen(false)} disabled={isBranchSubmitting}>Cancelar</Button>
                    <Button type="submit" disabled={isBranchSubmitting || !branchCode.trim() || !branchName.trim()}>
                      {isBranchSubmitting ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Guardando</> : 'Crear sucursal'}
                    </Button>
                  </DialogFooter>
                </form>
              </DialogContent>
            </Dialog>

            <Dialog open={Boolean(adminDrawerMode)} onOpenChange={(open) => !open && closeAdminDrawer()}>
              <DialogContent key={adminDialogKey} className="max-w-xl">
                <DialogHeader>
                  <DialogTitle>
                    {adminDrawerMode === 'create' ? 'Nuevo administrador de empresa' : 'Editar administrador'}
                  </DialogTitle>
                </DialogHeader>

                <div className="space-y-4">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label>Username <span className="text-destructive">*</span></Label>
                      <Input
                        ref={adminUsernameRef}
                        defaultValue={adminUsername}
                        disabled={adminDrawerMode !== 'create' || isAdminSubmitting}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Email</Label>
                      <Input ref={adminEmailRef} defaultValue={adminEmail} disabled={isAdminSubmitting} />
                    </div>
                    <div className="space-y-1.5">
                      <Label>{adminDrawerMode === 'create' ? 'Contraseña *' : 'Nueva contraseña'}</Label>
                      <Input ref={adminPasswordRef} defaultValue={adminPassword} type="password" disabled={isAdminSubmitting} />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Teléfono</Label>
                      <Input ref={adminTelefonoRef} defaultValue={adminTelefono} disabled={isAdminSubmitting} />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Nombres <span className="text-destructive">*</span></Label>
                      <Input ref={adminNombresRef} defaultValue={adminNombres} disabled={isAdminSubmitting} />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Apellidos <span className="text-destructive">*</span></Label>
                      <Input ref={adminApellidosRef} defaultValue={adminApellidos} disabled={isAdminSubmitting} />
                    </div>
                    <div className="space-y-1.5 sm:col-span-2">
                      <Label>Documento</Label>
                      <Input ref={adminNumeroDocumentoRef} defaultValue={adminNumeroDocumento} disabled={isAdminSubmitting} />
                    </div>
                  </div>

                  <div className="rounded-xl border p-3">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="text-sm font-medium">Estado</p>
                        <p className="text-xs text-muted-foreground">{adminActivo ? 'Activo' : 'Inactivo'}</p>
                      </div>
                      <Switch checked={adminActivo} onCheckedChange={setAdminActivo} />
                    </div>
                  </div>

                  {branches.length === 0 ? (
                    <div className="rounded-xl border p-3">
                      <div className="flex items-start gap-3">
                        <Checkbox checked={createBranchInline} onCheckedChange={(v) => setCreateBranchInline(Boolean(v))} />
                        <div className="space-y-1">
                          <p className="text-sm font-medium">Crear sucursal inicial</p>
                          <p className="text-xs text-muted-foreground">
                            Esta empresa no tiene sucursales. Para crear el administrador se requiere una sucursal.
                          </p>
                        </div>
                      </div>

                      {createBranchInline ? (
                        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <div className="space-y-1.5">
                            <Label>Código <span className="text-destructive">*</span></Label>
                            <Input ref={newBranchCodigoRef} defaultValue={newBranchCodigo} disabled={isAdminSubmitting} />
                          </div>
                          <div className="space-y-1.5">
                            <Label>Nombre <span className="text-destructive">*</span></Label>
                            <Input ref={newBranchNombreRef} defaultValue={newBranchNombre} disabled={isAdminSubmitting} />
                          </div>
                          <div className="space-y-1.5 sm:col-span-2">
                            <Label>Dirección</Label>
                            <Input ref={newBranchDireccionRef} defaultValue={newBranchDireccion} disabled={isAdminSubmitting} />
                          </div>
                          <div className="space-y-1.5">
                            <Label>Teléfono</Label>
                            <Input ref={newBranchTelefonoRef} defaultValue={newBranchTelefono} disabled={isAdminSubmitting} />
                          </div>
                          <div className="space-y-1.5">
                            <Label>Email</Label>
                            <Input ref={newBranchEmailRef} defaultValue={newBranchEmail} disabled={isAdminSubmitting} />
                          </div>
                        </div>
                      ) : null}
                    </div>
                  ) : (
                    <div className="rounded-xl border border-primary/20 bg-primary/5 p-3">
                      <p className="text-sm font-medium">Acceso a todas las sucursales</p>
                      <p className="text-xs text-muted-foreground">
                        El administrador de empresa puede operar en todas las sucursales activas. No necesita una asignación individual.
                      </p>
                    </div>
                  )}
                </div>

                <DialogFooter>
                  <Button type="button" variant="outline" onClick={closeAdminDrawer} disabled={isAdminSubmitting}>
                    Cancelar
                  </Button>
                  <Button type="button" onClick={handleSubmitAdmin} disabled={isAdminSubmitting}>
                    {adminDrawerMode === 'create' ? 'Crear administrador' : 'Guardar cambios'}
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>

            <footer className="flex shrink-0 items-center justify-end gap-2 border-t bg-background px-6 py-4">
              <Button type="button" variant="outline" onClick={closeDrawer} disabled={isSubmitting}>
                Cerrar
              </Button>
              {!readOnly ? (
                <Button type="submit" disabled={isSubmitting || !canManage}>
                  {drawerMode === 'create' ? 'Crear' : 'Guardar'}
                </Button>
              ) : null}
            </footer>
          </form>
        </SidePanelContent>
      </SidePanel>
    </div>
  )
}
