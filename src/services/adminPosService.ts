import { apiRequest } from '@/services/apiClient'
import type {
  AdministradorListItem,
  CreateEmpresaAdminPayload,
  CreateEmpresaPayload,
  CreateEmpresaOnboardingPayload,
  CreateTipoEmpresaPayload,
  EmpresaAdminListItem,
  EmpresaOnboardingResult,
  EmpresaSucursalListItem,
  EmpresaDetail,
  EmpresaListItem,
  ModuloCatalogoItem,
  TipoEmpresaDetail,
  TipoEmpresaListItem,
  PlatformDashboardResponse,
  PlatformReportFilters,
  PlatformReportResponse,
  UpdateEmpresaAdminPayload,
  UpdateEmpresaPayload,
  UpdateTipoEmpresaModulosPayload,
  UpdateTipoEmpresaPayload,
  XmlPeruCreditsResponse,
  XmlPeruCredentialStatus,
  XmlPeruCredentialValidation,
  PlatformExpenseInput,
  PlatformExpensesResponse,
  SubscriptionPlan,
  CompanySubscription,
  CentralCatalogProduct,
  CentralCatalogBulkPreview,
} from '@/types/admin-pos'
import type { CentralCatalogImportProduct } from '@shared/centralProductWorkbook'

const MODULO_CATEGORIA_OPERACIONES = 'Operaciones'
const MODULO_CATEGORIA_SEGURIDAD = 'Seguridad'
const MODULO_CATEGORIA_REPORTES = 'Reportes'
const MODULO_CATEGORIA_PLATAFORMA = 'Plataforma'
const MODULO_CATEGORIA_CONFIGURACION = 'Configuración'
const MODULO_CATEGORIA_LOGISTICA = 'Logística'
const MODULO_CATEGORIA_ATENCION = 'Atención y Servicio'

const DEFAULT_MODULOS_CATALOGO: ModuloCatalogoItem[] = [
  { codigo: 'dashboard', nombre: 'Dashboard', descripcion: 'Panel principal con métricas.', icono: 'LayoutDashboard', categoria: MODULO_CATEGORIA_OPERACIONES, orden: 1, activo: true },
  { codigo: 'ventas', nombre: 'Ventas', descripcion: 'Gestión de ventas y comprobantes.', icono: 'ShoppingCart', categoria: MODULO_CATEGORIA_OPERACIONES, orden: 2, activo: true },
  { codigo: 'compras', nombre: 'Compras', descripcion: 'Ordenes de compra a proveedores.', icono: 'PackageOpen', categoria: MODULO_CATEGORIA_OPERACIONES, orden: 3, activo: true },
  { codigo: 'productos', nombre: 'Productos', descripcion: 'Catálogo de productos.', icono: 'Tags', categoria: MODULO_CATEGORIA_OPERACIONES, orden: 4, activo: true },
  { codigo: 'inventario', nombre: 'Inventario', descripcion: 'Control de stock global.', icono: 'Warehouse', categoria: MODULO_CATEGORIA_LOGISTICA, orden: 5, activo: true },
  { codigo: 'lotes', nombre: 'Lotes', descripcion: 'Lotes y vencimientos.', icono: 'Factory', categoria: MODULO_CATEGORIA_LOGISTICA, orden: 6, activo: true },
  { codigo: 'kardex', nombre: 'Kardex', descripcion: 'Movimientos valorizados.', icono: 'BookOpen', categoria: MODULO_CATEGORIA_LOGISTICA, orden: 7, activo: true },
  { codigo: 'clientes', nombre: 'Clientes', descripcion: 'Gestión de clientes.', icono: 'Users', categoria: MODULO_CATEGORIA_ATENCION, orden: 8, activo: true },
  { codigo: 'proveedores', nombre: 'Proveedores', descripcion: 'Gestión de proveedores.', icono: 'Truck', categoria: MODULO_CATEGORIA_LOGISTICA, orden: 9, activo: true },
  { codigo: 'caja', nombre: 'Caja', descripcion: 'Apertura, cierre y movimientos de caja.', icono: 'Banknote', categoria: MODULO_CATEGORIA_OPERACIONES, orden: 10, activo: true },
  { codigo: 'equipos', nombre: 'Equipos', descripcion: 'Equipos de clientes (servicio técnico).', icono: 'MonitorCog', categoria: MODULO_CATEGORIA_ATENCION, orden: 11, activo: true },
  { codigo: 'ordenes_servicio', nombre: 'Órdenes de Servicio', descripcion: 'Gestión de OT.', icono: 'ClipboardList', categoria: MODULO_CATEGORIA_ATENCION, orden: 12, activo: true },
  { codigo: 'diagnostico', nombre: 'Diagnóstico', descripcion: 'Diagnósticos técnicos.', icono: 'SearchCheck', categoria: MODULO_CATEGORIA_ATENCION, orden: 13, activo: true },
  { codigo: 'presupuestos', nombre: 'Presupuestos', descripcion: 'Presupuestos de reparación.', icono: 'Calculator', categoria: MODULO_CATEGORIA_ATENCION, orden: 14, activo: true },
  { codigo: 'reparaciones', nombre: 'Reparaciones', descripcion: 'Reparaciones en curso.', icono: 'Wrench', categoria: MODULO_CATEGORIA_ATENCION, orden: 15, activo: true },
  { codigo: 'entregas', nombre: 'Entregas', descripcion: 'Entrega de equipos reparados.', icono: 'PackageCheck', categoria: MODULO_CATEGORIA_ATENCION, orden: 16, activo: true },
  { codigo: 'usuarios', nombre: 'Usuarios', descripcion: 'Gestión de usuarios y accesos.', icono: 'UserCog', categoria: MODULO_CATEGORIA_SEGURIDAD, orden: 17, activo: true },
  { codigo: 'sesiones', nombre: 'Sesiones', descripcion: 'Sesiones activas de usuarios.', icono: 'KeyRound', categoria: MODULO_CATEGORIA_SEGURIDAD, orden: 18, activo: true },
  { codigo: 'auditoria', nombre: 'Auditoría', descripcion: 'Trazabilidad de cambios.', icono: 'ShieldCheck', categoria: MODULO_CATEGORIA_SEGURIDAD, orden: 19, activo: true },
  { codigo: 'reportes', nombre: 'Reportes', descripcion: 'Reportes operativos.', icono: 'BarChart3', categoria: MODULO_CATEGORIA_REPORTES, orden: 20, activo: true },
  { codigo: 'tipos_empresa', nombre: 'Tipos de Empresa', descripcion: 'Configuración de tipos y módulos.', icono: 'Puzzle', categoria: MODULO_CATEGORIA_PLATAFORMA, orden: 21, activo: true },
  { codigo: 'empresas', nombre: 'Empresas', descripcion: 'Administración de empresas.', icono: 'Building2', categoria: MODULO_CATEGORIA_PLATAFORMA, orden: 22, activo: true },
  { codigo: 'configuracion', nombre: 'Configuración', descripcion: 'Ajustes del sistema.', icono: 'Settings2', categoria: MODULO_CATEGORIA_CONFIGURACION, orden: 23, activo: true },
]

type StoredTipo = {
  id: string
  codigo: string
  nombre: string
  descripcion: string | null
  icono: string | null
  color: string | null
  orden: number
  activo: boolean
  modulosHabilitadosCodigos: string[]
  empresasCount: number
}

const MOCK_STORAGE_KEY = 'rayego.mock.admin-pos.tipos.v1'

function nextUUID(seed?: number): string {
  const n = seed ?? Date.now()
  const pad = (v: number, len = 4) => v.toString(16).padStart(len, '0').slice(0, len)
  return `${pad(n, 8)}-${pad(n + 1)}-${pad(n + 2)}-${pad(n + 3)}-${pad(n + 4, 12)}`
}

function defaultInitialTipos(): StoredTipo[] {
  const botica = DEFAULT_MODULOS_CATALOGO.filter((m) =>
    ['dashboard','ventas','compras','productos','inventario','lotes','kardex','clientes','proveedores','caja','usuarios','sesiones','auditoria','reportes','configuracion'].includes(m.codigo),
  ).map((m) => m.codigo)

  const servicio = DEFAULT_MODULOS_CATALOGO.filter((m) =>
    ['dashboard','clientes','equipos','ordenes_servicio','diagnostico','presupuestos','reparaciones','entregas','caja','reportes','configuracion','usuarios','sesiones','auditoria'].includes(m.codigo),
  ).map((m) => m.codigo)

  return [
    {
      id: '00000000-0000-0000-0000-000000000001',
      codigo: 'BOTICA',
      nombre: 'Botica / Farmacia',
      descripcion: 'Negocio de venta de medicamentos y productos de salud.',
      icono: 'Pill',
      color: '#2563eb',
      orden: 1,
      activo: true,
      modulosHabilitadosCodigos: botica,
      empresasCount: 1,
    },
    {
      id: '00000000-0000-0000-0000-000000000002',
      codigo: 'SERVICIO_TECNICO',
      nombre: 'Servicio Técnico',
      descripcion: 'Taller de reparación y mantenimiento de equipos electrónicos.',
      icono: 'Wrench',
      color: '#16a34a',
      orden: 2,
      activo: true,
      modulosHabilitadosCodigos: servicio,
      empresasCount: 0,
    },
  ]
}

function loadTipos(): StoredTipo[] {
  if (typeof window === 'undefined') return defaultInitialTipos()
  try {
    const raw = window.localStorage.getItem(MOCK_STORAGE_KEY)
    if (!raw) {
      const init = defaultInitialTipos()
      window.localStorage.setItem(MOCK_STORAGE_KEY, JSON.stringify(init))
      return init
    }
    return JSON.parse(raw) as StoredTipo[]
  } catch {
    return defaultInitialTipos()
  }
}

function saveTipos(tipos: StoredTipo[]): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(MOCK_STORAGE_KEY, JSON.stringify(tipos))
  } catch {
    // ignore
  }
}

function toListItem(t: StoredTipo): TipoEmpresaListItem {
  return {
    id: t.id,
    codigo: t.codigo,
    nombre: t.nombre,
    descripcion: t.descripcion ?? null,
    icono: t.icono ?? null,
    color: t.color ?? null,
    orden: t.orden,
    activo: t.activo,
    modulosHabilitadosCount: t.modulosHabilitadosCodigos.length,
    empresasCount: t.empresasCount,
  }
}

function toDetail(t: StoredTipo): TipoEmpresaDetail {
  const map = new Map(DEFAULT_MODULOS_CATALOGO.map((m) => [m.codigo, m]))
  const modulos = t.modulosHabilitadosCodigos
    .map((c) => map.get(c))
    .filter((m): m is ModuloCatalogoItem => Boolean(m))
  return {
    id: t.id,
    codigo: t.codigo,
    nombre: t.nombre,
    descripcion: t.descripcion ?? null,
    icono: t.icono ?? null,
    color: t.color ?? null,
    orden: t.orden,
    activo: t.activo,
    modulosHabilitados: modulos,
  }
}

function shouldMockFallback(error: unknown): boolean {
  void error
  return false
}

export const adminPosService = {
  async previewCentralCatalogImport(accessToken: string, products: CentralCatalogImportProduct[]): Promise<CentralCatalogBulkPreview> {
    return apiRequest<CentralCatalogBulkPreview>('/api/admin-pos/catalog/products/import/preview', { method: 'POST', accessToken, body: { products } })
  },
  async importCentralCatalogProducts(accessToken: string, products: CentralCatalogImportProduct[]): Promise<CentralCatalogBulkPreview & { applied: boolean; imported?: CentralCatalogBulkPreview['rows'] }> {
    return apiRequest<CentralCatalogBulkPreview & { applied: boolean; imported?: CentralCatalogBulkPreview['rows'] }>('/api/admin-pos/catalog/products/import', { method: 'POST', accessToken, body: { products } })
  },
  async getCentralCatalog(accessToken: string): Promise<CentralCatalogProduct[]> {
    return apiRequest<CentralCatalogProduct[]>('/api/admin-pos/catalog/products', { accessToken })
  },
  async createCentralCatalogProduct(accessToken: string, payload: Omit<CentralCatalogProduct, 'id' | 'createdAt' | 'updatedAt' | 'descargado' | 'codigo'> & { codigo?: string }): Promise<CentralCatalogProduct> {
    return apiRequest<CentralCatalogProduct>('/api/admin-pos/catalog/products', { method: 'POST', accessToken, body: payload })
  },
  async updateCentralCatalogProduct(accessToken: string, id: string, payload: Omit<CentralCatalogProduct, 'id' | 'createdAt' | 'updatedAt' | 'descargado' | 'codigo'> & { codigo?: string }): Promise<CentralCatalogProduct> {
    return apiRequest<CentralCatalogProduct>(`/api/admin-pos/catalog/products/${id}`, { method: 'PATCH', accessToken, body: payload })
  },
  async listSubscriptionPlans(accessToken: string): Promise<SubscriptionPlan[]> {
    return apiRequest<SubscriptionPlan[]>('/api/admin-pos/plans', { accessToken })
  },

  async createSubscriptionPlan(accessToken: string, payload: Omit<SubscriptionPlan, 'id' | 'empresasCount' | 'createdAt'>): Promise<SubscriptionPlan> {
    return apiRequest<SubscriptionPlan>('/api/admin-pos/plans', { method: 'POST', accessToken, body: payload })
  },

  async updateSubscriptionPlan(accessToken: string, planId: string, payload: Partial<Omit<SubscriptionPlan, 'id' | 'codigo' | 'empresasCount' | 'createdAt'>>): Promise<SubscriptionPlan> {
    return apiRequest<SubscriptionPlan>(`/api/admin-pos/plans/${planId}`, { method: 'PUT', accessToken, body: payload })
  },

  async getCompanySubscription(accessToken: string, empresaId: string): Promise<CompanySubscription> {
    return apiRequest<CompanySubscription>(`/api/admin-pos/plans/empresa/${empresaId}`, { accessToken })
  },

  async assignCompanyPlan(accessToken: string, empresaId: string, planId: string | null): Promise<CompanySubscription> {
    return apiRequest<CompanySubscription>(`/api/admin-pos/empresas/${empresaId}/plan`, { method: 'PATCH', accessToken, body: { planId } })
  },

  async getXmlPeruCredits(accessToken: string, filters: { empresaId?: string; sucursalId?: string; from?: string; to?: string }): Promise<XmlPeruCreditsResponse> {
    const query = new URLSearchParams()
    Object.entries(filters).forEach(([key, value]) => { if (value) query.set(key, value) })
    return apiRequest<XmlPeruCreditsResponse>(`/api/admin-pos/xmlperu-credits${query.size ? `?${query}` : ''}`, { accessToken })
  },

  async createXmlPeruCreditMovement(accessToken: string, payload: { cantidad: number; costo?: number; referencia?: string; observacion?: string }): Promise<void> {
    await apiRequest('/api/admin-pos/xmlperu-credits', { method: 'POST', accessToken, body: payload })
  },

  async getXmlPeruCredentials(accessToken: string): Promise<XmlPeruCredentialStatus[]> {
    return apiRequest<XmlPeruCredentialStatus[]>('/api/admin-pos/xmlperu-credentials', { accessToken })
  },

  async saveXmlPeruCredential(accessToken: string, empresaId: string, token: string): Promise<void> {
    await apiRequest(`/api/admin-pos/xmlperu-credentials/${empresaId}`, { method: 'PUT', accessToken, body: { token } })
  },

  async validateXmlPeruCredential(accessToken: string, empresaId: string): Promise<XmlPeruCredentialValidation> {
    return apiRequest<XmlPeruCredentialValidation>(`/api/admin-pos/xmlperu-credentials/${empresaId}/validate`, { method: 'POST', accessToken })
  },

  async getPlatformSupportContact(accessToken: string): Promise<{ countryId: string; localNumber: string; updatedAt: string | null }> {
    return apiRequest('/api/admin-pos/platform-settings/support-whatsapp', { accessToken })
  },

  async savePlatformSupportContact(accessToken: string, countryId: string, localNumber: string): Promise<void> {
    await apiRequest('/api/admin-pos/platform-settings/support-whatsapp', { method: 'PUT', accessToken, body: { countryId, localNumber } })
  },

  async getPlatformExpenses(accessToken: string, filters: { from?: string; to?: string; proveedor?: string }): Promise<PlatformExpensesResponse> {
    const query = new URLSearchParams()
    Object.entries(filters).forEach(([key, value]) => { if (value) query.set(key, value) })
    return apiRequest<PlatformExpensesResponse>(`/api/admin-pos/platform-expenses${query.size ? `?${query}` : ''}`, { accessToken })
  },

  async createPlatformExpense(accessToken: string, payload: PlatformExpenseInput): Promise<void> {
    await apiRequest('/api/admin-pos/platform-expenses', { method: 'POST', accessToken, body: payload })
  },

  async getPlatformDashboard(accessToken: string): Promise<PlatformDashboardResponse> {
    return apiRequest<PlatformDashboardResponse>('/api/admin-pos/dashboard', { accessToken })
  },

  async getPlatformReport(accessToken: string, filters: PlatformReportFilters): Promise<PlatformReportResponse> {
    const query = new URLSearchParams({ from: filters.from, to: filters.to, estado: filters.estado ?? 'TODOS' })
    if (filters.empresaId) query.set('empresaId', filters.empresaId)
    if (filters.tipoEmpresaId) query.set('tipoEmpresaId', filters.tipoEmpresaId)
    return apiRequest<PlatformReportResponse>(`/api/admin-pos/reports?${query.toString()}`, { accessToken })
  },

  async listTiposEmpresa(accessToken: string): Promise<TipoEmpresaListItem[]> {
    try {
      return await apiRequest<TipoEmpresaListItem[]>('/api/admin-pos/tipos-empresa', { accessToken })
    } catch (error) {
      if (!shouldMockFallback(error)) throw error
      return loadTipos()
        .slice()
        .sort((a, b) => Number(b.activo) - Number(a.activo) || a.orden - b.orden || a.codigo.localeCompare(b.codigo))
        .map(toListItem)
    }
  },

  async createTipoEmpresa(accessToken: string, payload: CreateTipoEmpresaPayload): Promise<TipoEmpresaDetail> {
    try {
      return await apiRequest<TipoEmpresaDetail>('/api/admin-pos/tipos-empresa', {
        method: 'POST',
        accessToken,
        body: payload,
      })
    } catch (error) {
      if (!shouldMockFallback(error)) throw error
      const tipos = loadTipos()
      const codigo = (payload.codigo || '').trim().toUpperCase().replace(/\s+/g, '_')
      if (!codigo) throw new Error('El código es obligatorio.')
      if (tipos.some((t) => t.codigo === codigo)) {
        throw new Error('El código ya está en uso por otro tipo de empresa.')
      }
      const nuevo: StoredTipo = {
        id: nextUUID(),
        codigo,
        nombre: (payload.nombre || '').trim() || codigo,
        descripcion: payload.descripcion ?? null,
        icono: payload.icono ?? null,
        color: payload.color ?? null,
        orden: typeof payload.orden === 'number' ? payload.orden : tipos.length + 1,
        activo: payload.activo ?? true,
        modulosHabilitadosCodigos: Array.isArray(payload.modulosHabilitados) ? payload.modulosHabilitados.slice() : [],
        empresasCount: 0,
      }
      tipos.push(nuevo)
      saveTipos(tipos)
      return toDetail(nuevo)
    }
  },

  async getTipoEmpresa(accessToken: string, tipoId: string): Promise<TipoEmpresaDetail> {
    try {
      return await apiRequest<TipoEmpresaDetail>(`/api/admin-pos/tipos-empresa/${tipoId}`, { accessToken })
    } catch (error) {
      if (!shouldMockFallback(error)) throw error
      const tipos = loadTipos()
      const found = tipos.find((t) => t.id === tipoId)
      if (!found) throw new Error('El tipo de empresa no fue encontrado.')
      return toDetail(found)
    }
  },

  async updateTipoEmpresa(
    accessToken: string,
    tipoId: string,
    payload: UpdateTipoEmpresaPayload,
  ): Promise<TipoEmpresaDetail> {
    try {
      return await apiRequest<TipoEmpresaDetail>(`/api/admin-pos/tipos-empresa/${tipoId}`, {
        method: 'PUT',
        accessToken,
        body: payload,
      })
    } catch (error) {
      if (!shouldMockFallback(error)) throw error
      const tipos = loadTipos()
      const idx = tipos.findIndex((t) => t.id === tipoId)
      if (idx < 0) throw new Error('El tipo de empresa no fue encontrado.')
      const next = { ...tipos[idx] } as StoredTipo
      if (payload.nombre !== undefined) next.nombre = payload.nombre.trim()
      if (payload.descripcion !== undefined) next.descripcion = payload.descripcion
      if (payload.icono !== undefined) next.icono = payload.icono
      if (payload.color !== undefined) next.color = payload.color
      if (typeof payload.orden === 'number') next.orden = payload.orden
      if (typeof payload.activo === 'boolean') next.activo = payload.activo
      tipos[idx] = next
      saveTipos(tipos)
      return toDetail(next)
    }
  },

  async toggleTipoEmpresa(accessToken: string, tipoId: string): Promise<TipoEmpresaDetail> {
    try {
      return await apiRequest<TipoEmpresaDetail>(
        `/api/admin-pos/tipos-empresa/${tipoId}/toggle-status`,
        { method: 'PATCH', accessToken },
      )
    } catch (error) {
      if (!shouldMockFallback(error)) throw error
      const tipos = loadTipos()
      const idx = tipos.findIndex((t) => t.id === tipoId)
      if (idx < 0) throw new Error('El tipo de empresa no fue encontrado.')
      const next = { ...tipos[idx], activo: !tipos[idx].activo } as StoredTipo
      tipos[idx] = next
      saveTipos(tipos)
      return toDetail(next)
    }
  },

  async listModulos(accessToken: string): Promise<ModuloCatalogoItem[]> {
    try {
      return await apiRequest<ModuloCatalogoItem[]>('/api/admin-pos/modulos', { accessToken })
    } catch (error) {
      if (!shouldMockFallback(error)) throw error
      return DEFAULT_MODULOS_CATALOGO.slice().sort((a, b) => a.orden - b.orden || a.codigo.localeCompare(b.codigo))
    }
  },

  async getTipoEmpresaModulos(accessToken: string, tipoId: string): Promise<ModuloCatalogoItem[]> {
    try {
      return await apiRequest<ModuloCatalogoItem[]>(
        `/api/admin-pos/tipos-empresa/${tipoId}/modulos`,
        { accessToken },
      )
    } catch (error) {
      if (!shouldMockFallback(error)) throw error
      const tipos = loadTipos()
      const found = tipos.find((t) => t.id === tipoId)
      if (!found) throw new Error('El tipo de empresa no fue encontrado.')
      const map = new Map(DEFAULT_MODULOS_CATALOGO.map((m) => [m.codigo, m]))
      return found.modulosHabilitadosCodigos
        .map((c) => map.get(c))
        .filter((m): m is ModuloCatalogoItem => Boolean(m))
    }
  },

  async updateTipoEmpresaModulos(
    accessToken: string,
    tipoId: string,
    payload: UpdateTipoEmpresaModulosPayload,
  ): Promise<ModuloCatalogoItem[]> {
    try {
      return await apiRequest<ModuloCatalogoItem[]>(
        `/api/admin-pos/tipos-empresa/${tipoId}/modulos`,
        { method: 'PUT', accessToken, body: payload },
      )
    } catch (error) {
      if (!shouldMockFallback(error)) throw error
      const tipos = loadTipos()
      const idx = tipos.findIndex((t) => t.id === tipoId)
      if (idx < 0) throw new Error('El tipo de empresa no fue encontrado.')
      const validCodes = new Set(DEFAULT_MODULOS_CATALOGO.map((m) => m.codigo))
      const codigos = Array.from(new Set((payload.modulosHabilitados ?? []).filter((c) => validCodes.has(c))))
      const next = { ...tipos[idx], modulosHabilitadosCodigos: codigos } as StoredTipo
      tipos[idx] = next
      saveTipos(tipos)
      const map = new Map(DEFAULT_MODULOS_CATALOGO.map((m) => [m.codigo, m]))
      return codigos
        .map((c) => map.get(c))
        .filter((m): m is ModuloCatalogoItem => Boolean(m))
    }
  },

  async listAdministradores(accessToken: string): Promise<AdministradorListItem[]> {
    return apiRequest<AdministradorListItem[]>('/api/admin-pos/administradores', { accessToken })
  },

  async listEmpresas(accessToken: string): Promise<EmpresaListItem[]> {
    return apiRequest<EmpresaListItem[]>('/api/admin-pos/empresas', { accessToken })
  },

  async createEmpresa(accessToken: string, payload: CreateEmpresaPayload): Promise<EmpresaDetail> {
    return apiRequest<EmpresaDetail>('/api/admin-pos/empresas', {
      method: 'POST',
      accessToken,
      body: payload,
    })
  },

  async createEmpresaOnboarding(
    accessToken: string,
    payload: CreateEmpresaOnboardingPayload,
  ): Promise<EmpresaOnboardingResult> {
    return apiRequest<EmpresaOnboardingResult>('/api/admin-pos/empresas/onboarding', {
      method: 'POST',
      accessToken,
      body: payload,
    })
  },

  async getEmpresa(accessToken: string, empresaId: string): Promise<EmpresaDetail> {
    return apiRequest<EmpresaDetail>(`/api/admin-pos/empresas/${empresaId}`, { accessToken })
  },

  async listEmpresaSucursales(accessToken: string, empresaId: string): Promise<EmpresaSucursalListItem[]> {
    return apiRequest<EmpresaSucursalListItem[]>(`/api/admin-pos/empresas/${empresaId}/sucursales`, {
      accessToken,
    })
  },

  async createEmpresaSucursal(
    accessToken: string,
    empresaId: string,
    payload: { codigo: string; nombre: string; direccion?: string | null; telefono?: string | null; email?: string | null },
  ): Promise<EmpresaSucursalListItem> {
    return apiRequest<EmpresaSucursalListItem>(`/api/admin-pos/empresas/${empresaId}/sucursales`, {
      method: 'POST',
      accessToken,
      body: payload,
    })
  },

  async updateEmpresaSucursal(
    accessToken: string,
    empresaId: string,
    sucursalId: string,
    payload: { codigo?: string; nombre?: string; direccion?: string | null; telefono?: string | null; email?: string | null; activo?: boolean },
  ): Promise<EmpresaSucursalListItem> {
    return apiRequest<EmpresaSucursalListItem>(`/api/admin-pos/empresas/${empresaId}/sucursales/${sucursalId}`, {
      method: 'PUT', accessToken, body: payload,
    })
  },

  async deleteEmpresaSucursal(accessToken: string, empresaId: string, sucursalId: string): Promise<{ id: string; deleted: true }> {
    return apiRequest<{ id: string; deleted: true }>(`/api/admin-pos/empresas/${empresaId}/sucursales/${sucursalId}`, {
      method: 'DELETE', accessToken,
    })
  },

  async listEmpresaAdministradores(accessToken: string, empresaId: string): Promise<EmpresaAdminListItem[]> {
    return apiRequest<EmpresaAdminListItem[]>(`/api/admin-pos/empresas/${empresaId}/administradores`, {
      accessToken,
    })
  },

  async setDemoAccessUser(accessToken: string, empresaId: string, usuarioId: string | null): Promise<{ demoUsuarioActivoId: string | null }> {
    return apiRequest<{ demoUsuarioActivoId: string | null }>(`/api/admin-pos/empresas/${empresaId}/demo-access`, {
      method: 'PATCH', accessToken, body: { usuarioId },
    })
  },

  async createEmpresaAdministrador(
    accessToken: string,
    empresaId: string,
    payload: CreateEmpresaAdminPayload,
  ): Promise<EmpresaAdminListItem> {
    return apiRequest<EmpresaAdminListItem>(`/api/admin-pos/empresas/${empresaId}/administradores`, {
      method: 'POST',
      accessToken,
      body: payload,
    })
  },

  async updateEmpresaAdministrador(
    accessToken: string,
    empresaId: string,
    adminId: string,
    payload: UpdateEmpresaAdminPayload,
  ): Promise<EmpresaAdminListItem> {
    return apiRequest<EmpresaAdminListItem>(`/api/admin-pos/empresas/${empresaId}/administradores/${adminId}`, {
      method: 'PUT',
      accessToken,
      body: payload,
    })
  },

  async toggleEmpresaAdministrador(
    accessToken: string,
    empresaId: string,
    adminId: string,
  ): Promise<EmpresaAdminListItem> {
    return apiRequest<EmpresaAdminListItem>(
      `/api/admin-pos/empresas/${empresaId}/administradores/${adminId}/toggle-status`,
      { method: 'PATCH', accessToken },
    )
  },

  async updateEmpresa(accessToken: string, empresaId: string, payload: UpdateEmpresaPayload): Promise<EmpresaDetail> {
    return apiRequest<EmpresaDetail>(`/api/admin-pos/empresas/${empresaId}`, {
      method: 'PUT',
      accessToken,
      body: payload,
    })
  },

  async toggleEmpresa(accessToken: string, empresaId: string): Promise<EmpresaDetail> {
    return apiRequest<EmpresaDetail>(`/api/admin-pos/empresas/${empresaId}/toggle-status`, {
      method: 'PATCH',
      accessToken,
    })
  },
}
