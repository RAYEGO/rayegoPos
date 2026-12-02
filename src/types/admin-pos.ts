export type TipoEmpresaListItem = {
  id: string
  codigo: string
  nombre: string
  descripcion: string | null
  icono: string | null
  color: string | null
  orden: number
  activo: boolean
  modulosHabilitadosCount: number
  empresasCount: number
}

export type ModuloCatalogoItem = {
  codigo: string
  nombre: string
  descripcion: string | null
  icono: string | null
  categoria: string | null
  orden: number
  activo: boolean
}

export type PlatformDashboardResponse = {
  empresasRegistradas: number
  empresasActivas: number
  administradoresRegistrados: number
  tiposEmpresa: Array<{ codigo: string; nombre: string; color: string | null; empresasCount: number }>
  recentActivity: Array<{
    id: string
    createdAt: string
    title: string
    subtitle: string
    variant: 'info' | 'success' | 'warning'
  }>
}

export type PlatformReportFilters = {
  from: string
  to: string
  empresaId?: string
  tipoEmpresaId?: string
  estado?: 'TODOS' | 'ACTIVA' | 'INACTIVA'
}

export type PlatformReportResponse = {
  period: { from: string; to: string }
  summary: {
    companies: number
    activeCompanies: number
    inactiveCompanies: number
    branches: number
    administrators: number
    newCompanies: number
  }
  companies: Array<{
    id: string
    name: string
    document: string
    typeName: string
    typeColor: string | null
    active: boolean
    createdAt: string
    branchesCount: number
    usersCount: number
    administratorsCount: number
    branches: Array<{ id: string; name: string; code: string; active: boolean }>
  }>
  activity: Array<{
    id: string
    createdAt: string
    action: string
    title: string
    companyName: string
    actor: string
  }>
}

export type TipoEmpresaDetail = {
  id: string
  codigo: string
  nombre: string
  descripcion: string | null
  icono: string | null
  color: string | null
  orden: number
  activo: boolean
  modulosHabilitados: ModuloCatalogoItem[]
}

export type CreateTipoEmpresaPayload = {
  codigo: string
  nombre: string
  descripcion?: string | null
  icono?: string | null
  color?: string | null
  orden?: number
  activo?: boolean
  modulosHabilitados?: string[]
}

export type UpdateTipoEmpresaPayload = {
  nombre?: string
  descripcion?: string | null
  icono?: string | null
  color?: string | null
  orden?: number
  activo?: boolean
}

export type UpdateTipoEmpresaModulosPayload = {
  modulosHabilitados: string[]
}

export type EmpresaListItem = {
  id: string
  razonSocial: string
  nombreComercial: string | null
  numeroDocumento: string
  hasAdminEmpresa: boolean
  tipoEmpresa: {
    id: string
    codigo: string
    nombre: string
    color: string | null
    activo: boolean
  }
  sucursalesCount: number
  usuariosCount: number
  activo: boolean
  esDemo: boolean
  createdAt: string | null
}

export type XmlPeruCreditMovement = {
  id: string
  tipo: 'RECARGA' | 'CONSUMO'
  cantidad: number
  costo: number | null
  referencia: string | null
  observacion: string | null
  fuente: string
  createdAt: string
  empresa: { id: string; nombre: string } | null
  sucursal: { id: string; nombre: string; codigo: string } | null
}

export type XmlPeruCreditsResponse = {
  saldoCalculado: number
  creditosComprados: number
  creditosConsumidos: number
  consumoFiltrado: number
  inversionRegistrada: number
  movimientos: XmlPeruCreditMovement[]
}

export type PlatformExpense = {
  id: string; proveedor: string; nombreServicio: string | null; concepto: string; monto: number; moneda: 'PEN' | 'USD'
  fecha: string; periodo: string | null; frecuencia: 'UNICO' | 'MENSUAL' | 'ANUAL'; referencia: string | null
  observacion: string | null; creadoPorId: string | null; createdAt: string
}
export type PlatformExpensesResponse = { totales: Record<string, number>; gastos: PlatformExpense[] }
export type PlatformExpenseInput = {
  proveedor: string; nombreServicio?: string; concepto: string; monto: number; moneda: 'PEN' | 'USD'
  fecha: string; periodo?: string; frecuencia: 'UNICO' | 'MENSUAL' | 'ANUAL'; referencia?: string; observacion?: string
}

export type XmlPeruCredentialStatus = {
  empresaId: string
  empresa: string
  activo: boolean
  configurado: boolean
  actualizadoAt: string | null
}

export type XmlPeruCredentialValidation = {
  conectado: true
  empresaXmlPeru: string
  rucXmlPeru: string
  rucCoincide: boolean
  entorno: string
  entornoCodigo: string
  planTipo: string
  activo: boolean
  saldoBienvenida: { firmas: number | null; usadas: number | null; disponibles: number | null } | null
  comprobacionSoloLectura: true
}

export type CentralCatalogPresentation = {
  nombre: string
  factor: number
  permiteCompra: boolean
  permiteVenta: boolean
}

export type CentralCatalogProduct = {
  id: string
  codigo: string
  nombre: string
  descripcion: string | null
  concentracion: string | null
  codigoBarras: string | null
  registroSanitario: string | null
  categoria: string
  tipoComercial: string
  principioActivo: string
  laboratorio: string | null
  unidadBaseNombre: string
  unidadBaseSimbolo: string
  presentaciones: CentralCatalogPresentation[]
  requiereReceta: boolean
  esControlado: boolean
  activo: boolean
  descargado?: boolean
  createdAt: string
  updatedAt: string
}

export type CentralCatalogBulkPreviewRow = {
  row: number
  nombre: string
  concentracion: string
  laboratorio: string
  codigo: string
  status: 'create' | 'skip' | 'error'
  message: string
}
export type CentralCatalogBulkPreview = {
  rows: CentralCatalogBulkPreviewRow[]
  summary: { create: number; skip: number; error: number; total: number }
}

export type SubscriptionPlan = {
  id: string
  codigo: string
  nombre: string
  descripcion: string | null
  precioMensual: number
  maxSucursales: number
  maxUsuarios: number
  maxCajas: number
  precioSucursalAdicional: number
  activo: boolean
  empresasCount: number
  createdAt: string
}

export type CompanySubscription = {
  empresaId: string
  planId: string | null
  plan: SubscriptionPlan | null
  uso: { sucursales: number; usuarios: number; cajas: number }
}

export type EmpresaDetail = {
  id: string
  tipoEmpresaId: string
  razonSocial: string
  nombreComercial: string | null
  tipoDocumento: 'DNI' | 'RUC' | 'CE' | 'PASAPORTE' | 'OTRO'
  numeroDocumento: string
  hasAdminEmpresa: boolean
  email: string | null
  telefono: string | null
  direccion: string | null
  ubigeo: string | null
  monedaBase: string
  zonaHoraria: string
  activo: boolean
  esDemo: boolean
  demoUsuarioActivoId: string | null
  createdAt: string | null
  tipoEmpresa: {
    id: string
    codigo: string
    nombre: string
    color: string | null
    activo: boolean
  }
  sucursalesCount: number
  usuariosCount: number
}

export type CreateEmpresaPayload = {
  tipoEmpresaId: string
  razonSocial: string
  nombreComercial?: string | null
  tipoDocumento?: EmpresaDetail['tipoDocumento']
  numeroDocumento: string
  email?: string | null
  telefono?: string | null
  direccion?: string | null
  ubigeo?: string | null
  monedaBase?: string
  zonaHoraria?: string
  activo?: boolean
}

export type UpdateEmpresaPayload = Partial<CreateEmpresaPayload>

export type CreateEmpresaOnboardingPayload = {
  esDemo?: boolean
  empresa: CreateEmpresaPayload
  sucursal: {
    codigo: string
    nombre: string
    direccion?: string | null
    telefono?: string | null
    email?: string | null
    ubigeo?: string | null
  }
  admin: {
    username: string
    email?: string | null
    password: string
    nombres: string
    apellidos: string
    tipoDocumento?: EmpresaDetail['tipoDocumento']
    numeroDocumento?: string | null
    telefono?: string | null
    activo?: boolean
  }
}

export type EmpresaOnboardingResult = {
  empresa: EmpresaDetail
  sucursalId: string
  adminUsuario: {
    id: string
    username: string
    email: string | null
  }
}

export type EmpresaSucursalListItem = {
  id: string
  codigo: string
  nombre: string
  direccion: string | null
  telefono: string | null
  email: string | null
  activo: boolean
  esPrincipal: boolean
  usuariosAsignados: number
}

export type EmpresaAdminListItem = {
  id: string
  username: string
  email: string | null
  nombres: string
  apellidos: string
  telefono: string | null
  activo: boolean
  demoAccesoActivo: boolean
  sucursalIds: string[]
}

export type AdministradorListItem = {
  id: string
  username: string
  email: string | null
  nombres: string
  apellidos: string
  telefono: string | null
  activo: boolean
  empresa: {
    id: string
    razonSocial: string
    nombreComercial: string | null
    numeroDocumento: string
    color: string | null
    tipoCodigo: string
    tipoNombre: string
  }
  sucursales: {
    id: string
    codigo: string
    nombre: string
    esPrincipal: boolean
  }[]
  asignadoAt: string | null
}

export type CreateEmpresaAdminPayload = {
  username: string
  email?: string | null
  password: string
  nombres: string
  apellidos: string
  tipoDocumento?: EmpresaDetail['tipoDocumento']
  numeroDocumento?: string | null
  telefono?: string | null
  activo?: boolean
  sucursalId?: string | null
  sucursal?: {
    codigo: string
    nombre: string
    direccion?: string | null
    telefono?: string | null
    email?: string | null
    ubigeo?: string | null
  } | null
}

export type UpdateEmpresaAdminPayload = {
  email?: string | null
  password?: string | null
  nombres?: string
  apellidos?: string
  tipoDocumento?: EmpresaDetail['tipoDocumento']
  numeroDocumento?: string | null
  telefono?: string | null
  activo?: boolean
  sucursalId?: string | null
}
