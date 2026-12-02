import { AccionAuditoria, Prisma, TipoDocumentoIdentidad } from '@prisma/client'
import { hash } from 'bcryptjs'
import type { FastifyRequest } from 'fastify'
import type { AuthRole } from '../auth/auth.types.js'
import { prisma } from '../../lib/prisma.js'
import { requirePermission, requirePlatformAdmin } from '../../lib/auth.js'
import { resolveReportPeriod } from '../../lib/reportPeriod.js'
import { assertPlanCapacity } from './plan-capacity.js'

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

export type EmpresaDetail = {
  id: string
  tipoEmpresaId: string
  razonSocial: string
  nombreComercial: string | null
  tipoDocumento: TipoDocumentoIdentidad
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
    tipoDocumento?: TipoDocumentoIdentidad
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
  tipoDocumento?: TipoDocumentoIdentidad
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
  tipoDocumento?: TipoDocumentoIdentidad
  numeroDocumento?: string | null
  telefono?: string | null
  activo?: boolean
  sucursalId?: string | null
}

type CreateTipoEmpresaPayload = {
  codigo: string
  nombre: string
  descripcion?: string | null
  icono?: string | null
  color?: string | null
  orden?: number
  activo?: boolean
  modulosHabilitados?: string[]
}

type UpdateTipoEmpresaPayload = {
  nombre?: string
  descripcion?: string | null
  icono?: string | null
  color?: string | null
  orden?: number
  activo?: boolean
}

type CreateEmpresaPayload = {
  tipoEmpresaId: string
  razonSocial: string
  nombreComercial?: string | null
  tipoDocumento?: TipoDocumentoIdentidad
  numeroDocumento: string
  email?: string | null
  telefono?: string | null
  direccion?: string | null
  ubigeo?: string | null
  monedaBase?: string
  zonaHoraria?: string
  activo?: boolean
}

type UpdateEmpresaPayload = Partial<CreateEmpresaPayload>

function createHttpError(statusCode: number, message: string) {
  const error = new Error(message) as Error & { statusCode: number }
  error.statusCode = statusCode
  return error
}

function normalizeCode(code: string): string {
  return code.trim().toUpperCase().replace(/\s+/g, '_')
}

async function ensureRoleByCodigo(
  tx: Prisma.TransactionClient,
  codigo: string,
  userId: string,
  nombre: string,
  descripcion?: string | null,
): Promise<{ id: string }> {
  const existing = await tx.rol.findFirst({
    where: { codigo, deletedAt: null },
    select: { id: true },
  })
  if (existing) return existing

  const created = await tx.rol.create({
    data: {
      codigo,
      nombre,
      descripcion: descripcion ?? null,
      activo: true,
      createdById: userId,
      updatedById: userId,
    },
    select: { id: true },
  })
  return created
}

async function getPlatformUserId(request: FastifyRequest): Promise<string> {
  const ctx = await requirePlatformAdmin(request)
  return ctx.userId
}

export async function writeAuditTx(
  tx: Prisma.TransactionClient,
  request: FastifyRequest,
  data: {
    userId: string
    action: AccionAuditoria
    table: string
    recordId: string
    previousValue?: unknown
    nextValue?: unknown
  },
) {
    await tx.auditoria.create({
      data: {
        usuarioId: data.userId,
        tabla: data.table,
        registroId: data.recordId,
        accion: data.action,
        valorAnterior: data.previousValue
          ? (data.previousValue as Prisma.InputJsonValue | undefined)
          : undefined,
        valorNuevo: data.nextValue
          ? (data.nextValue as Prisma.InputJsonValue | undefined)
          : undefined,
        direccionIp: request.ip,
        userAgent: request.headers['user-agent'],
      },
    })
}

export async function getPlatformDashboard(
  request: FastifyRequest,
): Promise<PlatformDashboardResponse> {
  await requirePlatformAdmin(request)

  const [empresasRegistradas, empresasActivas, administradoresRegistrados, tipos, auditorias] =
    await Promise.all([
      prisma.empresa.count({ where: { deletedAt: null } }),
      prisma.empresa.count({ where: { deletedAt: null, activo: true } }),
      prisma.usuario.count({
        where: {
          empresaId: { not: null },
          deletedAt: null,
          usuariosRoles: {
            some: {
              activo: true,
              deletedAt: null,
              rol: {
                codigo: { in: ['ADMIN_EMPRESA', 'ADMIN_BOTICA', 'ADMIN_SERVICIO_TECNICO'] },
                activo: true,
                deletedAt: null,
              },
            },
          },
        },
      }),
      prisma.tipoEmpresa.findMany({
        where: { deletedAt: null },
        select: {
          codigo: true,
          nombre: true,
          color: true,
          _count: { select: { empresas: { where: { deletedAt: null } } } },
        },
        orderBy: [{ orden: 'asc' }, { codigo: 'asc' }],
      }),
      prisma.auditoria.findMany({
        where: {
          deletedAt: null,
          tabla: {
            in: ['empresas', 'empresas_onboarding', 'tipo_empresa_modulo', 'tipos_empresa', 'sucursales', 'empresa_administradores'],
          },
        },
        select: {
          id: true,
          tabla: true,
          accion: true,
          fechaEvento: true,
          usuario: { select: { nombres: true, apellidos: true } },
        },
        orderBy: { fechaEvento: 'desc' },
        take: 6,
      }),
    ])

  const labels: Record<string, string> = {
    empresas: 'Empresa',
    empresas_onboarding: 'Alta de empresa',
    tipo_empresa_modulo: 'Módulos del tipo de empresa',
    tipos_empresa: 'Tipo de empresa',
    sucursales: 'Sucursal',
    empresa_administradores: 'Administrador de empresa',
  }
  const actionText: Partial<Record<AccionAuditoria, string>> = {
    INSERT: 'registrado',
    UPDATE: 'actualizado',
    DELETE: 'eliminado',
    RESTORE: 'restaurado',
  }

  return {
    empresasRegistradas,
    empresasActivas,
    administradoresRegistrados,
    tiposEmpresa: tipos.map((tipo) => ({
      codigo: tipo.codigo,
      nombre: tipo.nombre,
      color: tipo.color,
      empresasCount: tipo._count.empresas,
    })),
    recentActivity: auditorias.map((evento) => ({
      id: evento.id,
      createdAt: evento.fechaEvento.toISOString(),
      title: `${labels[evento.tabla] ?? 'Registro'} ${actionText[evento.accion] ?? 'modificado'}`,
      subtitle: evento.usuario
        ? `${evento.usuario.nombres} ${evento.usuario.apellidos}`.trim()
        : 'Usuario de plataforma',
      variant: evento.accion === 'INSERT' ? 'success' : evento.accion === 'DELETE' ? 'warning' : 'info',
    })),
  }
}

export async function getPlatformReport(
  filters: PlatformReportFilters,
  request: FastifyRequest,
): Promise<PlatformReportResponse> {
  await requirePlatformAdmin(request)
  await requirePermission(request, 'empresas.read')
  await getPlatformUserId(request)

  const { from, to } = resolveReportPeriod(filters)
  const companies = await prisma.empresa.findMany({
    where: {
      deletedAt: null,
      ...(filters.empresaId ? { id: filters.empresaId } : {}),
      ...(filters.tipoEmpresaId ? { tipoEmpresaId: filters.tipoEmpresaId } : {}),
      ...(filters.estado === 'ACTIVA' ? { activo: true } : {}),
      ...(filters.estado === 'INACTIVA' ? { activo: false } : {}),
    },
    select: {
      id: true,
      razonSocial: true,
      nombreComercial: true,
      numeroDocumento: true,
      activo: true,
      createdAt: true,
      tipoEmpresa: { select: { nombre: true, color: true } },
      sucursales: {
        where: { deletedAt: null },
        select: { id: true, nombre: true, codigo: true, activo: true },
        orderBy: { nombre: 'asc' },
      },
    },
    orderBy: [{ activo: 'desc' }, { razonSocial: 'asc' }],
  })

  const companyIds = companies.map((company) => company.id)
  const companyAdminRoleIds = await getCompanyAdminRoleIds()
  const [users, adminAssignments] = companyIds.length === 0
    ? [[], []] as const
    : await Promise.all([
      prisma.usuario.findMany({
        where: { empresaId: { in: companyIds }, deletedAt: null },
        select: { id: true, empresaId: true },
      }),
      companyAdminRoleIds.length === 0
        ? Promise.resolve([])
        : prisma.usuarioRol.findMany({
          where: {
            rolId: { in: companyAdminRoleIds },
            activo: true,
            deletedAt: null,
            usuario: { empresaId: { in: companyIds }, deletedAt: null, activo: true },
          },
          select: { usuarioId: true, usuario: { select: { empresaId: true } } },
        }),
    ])

  const usersByCompany = new Map<string, number>()
  users.forEach((user) => {
    if (user.empresaId) usersByCompany.set(user.empresaId, (usersByCompany.get(user.empresaId) ?? 0) + 1)
  })
  const adminsByCompany = new Map<string, Set<string>>()
  adminAssignments.forEach((assignment) => {
    const companyId = assignment.usuario.empresaId
    if (!companyId) return
    const ids = adminsByCompany.get(companyId) ?? new Set<string>()
    ids.add(assignment.usuarioId)
    adminsByCompany.set(companyId, ids)
  })

  const companyNameById = new Map(companies.map((company) => [company.id, company.nombreComercial || company.razonSocial]))
  const companyIdByBranchId = new Map<string, string>()
  companies.forEach((company) => company.sucursales.forEach((branch) => companyIdByBranchId.set(branch.id, company.id)))
  const companyIdByUserId = new Map(users.flatMap((user) => user.empresaId ? [[user.id, user.empresaId] as const] : []))
  const auditableRecordIds = [...companyIds, ...companyIdByBranchId.keys(), ...companyIdByUserId.keys()]
  const audits = auditableRecordIds.length === 0 ? [] : await prisma.auditoria.findMany({
    where: {
      deletedAt: null,
      fechaEvento: { gte: from, lte: to },
      tabla: { in: ['empresas', 'empresas_onboarding', 'sucursales', 'empresa_administradores'] },
      registroId: { in: auditableRecordIds },
    },
    select: {
      id: true,
      tabla: true,
      accion: true,
      fechaEvento: true,
      registroId: true,
      usuario: { select: { nombres: true, apellidos: true, username: true } },
    },
    orderBy: { fechaEvento: 'desc' },
    take: 250,
  })
  const tableLabels: Record<string, string> = {
    empresas: 'Empresa',
    empresas_onboarding: 'Alta de empresa',
    sucursales: 'Sucursal',
    empresa_administradores: 'Administrador de empresa',
  }
  const actionLabels: Record<string, string> = { INSERT: 'registrado', UPDATE: 'actualizado', DELETE: 'eliminado', RESTORE: 'restaurado' }
  const activity = audits.flatMap((audit) => {
    const recordId = audit.registroId ?? ''
    const companyId = audit.tabla === 'sucursales'
      ? companyIdByBranchId.get(recordId)
      : audit.tabla === 'empresa_administradores'
        ? companyIdByUserId.get(recordId)
        : companyNameById.has(recordId) ? recordId : undefined
    if (!companyId) return []
    return [{
      id: audit.id,
      createdAt: audit.fechaEvento.toISOString(),
      action: audit.accion,
      title: `${tableLabels[audit.tabla] ?? 'Registro'} ${actionLabels[audit.accion] ?? 'modificado'}`,
      companyName: companyNameById.get(companyId) ?? 'Empresa',
      actor: audit.usuario
        ? `${audit.usuario.nombres} ${audit.usuario.apellidos ?? ''}`.trim() || audit.usuario.username
        : 'Usuario de plataforma',
    }]
  })

  return {
    period: { from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) },
    summary: {
      companies: companies.length,
      activeCompanies: companies.filter((company) => company.activo).length,
      inactiveCompanies: companies.filter((company) => !company.activo).length,
      branches: companies.reduce((total, company) => total + company.sucursales.length, 0),
      administrators: [...adminsByCompany.values()].reduce((total, ids) => total + ids.size, 0),
      newCompanies: companies.filter((company) => company.createdAt >= from && company.createdAt <= to).length,
    },
    companies: companies.map((company) => ({
      id: company.id,
      name: company.nombreComercial || company.razonSocial,
      document: company.numeroDocumento,
      typeName: company.tipoEmpresa.nombre,
      typeColor: company.tipoEmpresa.color,
      active: company.activo,
      createdAt: company.createdAt.toISOString(),
      branchesCount: company.sucursales.length,
      usersCount: usersByCompany.get(company.id) ?? 0,
      administratorsCount: adminsByCompany.get(company.id)?.size ?? 0,
      branches: company.sucursales.map((branch) => ({
        id: branch.id,
        name: branch.nombre,
        code: branch.codigo,
        active: branch.activo,
      })),
    })),
    activity,
  }
}

export async function listTiposEmpresa(request: FastifyRequest): Promise<TipoEmpresaListItem[]> {
  await requirePlatformAdmin(request)
  await requirePermission(request, 'tipos_empresa.manage')
  await getPlatformUserId(request)

  const rows = await prisma.tipoEmpresa.findMany({
    where: { deletedAt: null },
    include: {
      _count: {
        select: {
          empresas: true,
          modulos: true,
        },
      },
    },
    orderBy: [
      { activo: 'desc' },
      { orden: 'asc' },
      { codigo: 'asc' },
    ],
  })

  return rows.map((r) => ({
    id: r.id,
    codigo: r.codigo,
    nombre: r.nombre,
    descripcion: r.descripcion,
    icono: r.icono,
    color: r.color,
    orden: r.orden,
    activo: r.activo,
    modulosHabilitadosCount: r._count.modulos,
    empresasCount: r._count.empresas,
  }))
}

export async function getTipoEmpresaDetail(
  tipoId: string,
  request: FastifyRequest,
): Promise<TipoEmpresaDetail> {
  await requirePlatformAdmin(request)
  await requirePermission(request, 'tipos_empresa.manage')
  await getPlatformUserId(request)

  const tipo = await prisma.tipoEmpresa.findFirst({
    where: { id: tipoId, deletedAt: null },
    include: {
      modulos: {
        orderBy: [{ orden: 'asc' }, { moduloCodigo: 'asc' }],
        include: {
          modulo: {
            select: {
              codigo: true,
              nombre: true,
              descripcion: true,
              icono: true,
              categoria: true,
              orden: true,
              activo: true,
            },
          },
        },
      },
    },
  })

  if (!tipo) {
    throw createHttpError(404, 'El tipo de empresa no fue encontrado.')
  }

  return {
    id: tipo.id,
    codigo: tipo.codigo,
    nombre: tipo.nombre,
    descripcion: tipo.descripcion,
    icono: tipo.icono,
    color: tipo.color,
    orden: tipo.orden,
    activo: tipo.activo,
    modulosHabilitados: tipo.modulos.map((m) => ({
      codigo: m.modulo.codigo,
      nombre: m.modulo.nombre,
      descripcion: m.modulo.descripcion,
      icono: m.modulo.icono,
      categoria: m.modulo.categoria,
      orden: m.modulo.orden,
      activo: m.modulo.activo,
    })),
  }
}

export async function listModulosCatalogo(request: FastifyRequest): Promise<ModuloCatalogoItem[]> {
  await requirePlatformAdmin(request)
  await requirePermission(request, 'tipos_empresa.manage')
  await getPlatformUserId(request)

  return prisma.modulo.findMany({
    where: { deletedAt: null, activo: true },
    select: {
      codigo: true,
      nombre: true,
      descripcion: true,
      icono: true,
      categoria: true,
      orden: true,
      activo: true,
    },
    orderBy: [
      { categoria: 'asc' },
      { orden: 'asc' },
      { nombre: 'asc' },
    ],
  })
}

export async function createTipoEmpresa(
  payload: CreateTipoEmpresaPayload,
  request: FastifyRequest,
): Promise<TipoEmpresaDetail> {
  await requirePlatformAdmin(request)
  await requirePermission(request, 'tipos_empresa.manage')
  const userId = await getPlatformUserId(request)

  const codigo = normalizeCode(payload.codigo)
  const nombre = payload.nombre.trim()

  if (!codigo) {
    throw createHttpError(400, 'El código del tipo de empresa es obligatorio.')
  }
  if (!nombre) {
    throw createHttpError(400, 'El nombre del tipo de empresa es obligatorio.')
  }

  const conflicting = await prisma.tipoEmpresa.findFirst({
    where: { codigo, deletedAt: null },
    select: { id: true },
  })
  if (conflicting) {
    throw createHttpError(409, 'Ya existe un tipo de empresa con este código.')
  }

  const todosModulos = await prisma.modulo.findMany({
    where: { deletedAt: null, activo: true },
    select: { codigo: true },
  })
  const codigosValidos = new Set(todosModulos.map((m) => m.codigo))
  const modulosSeleccionados = (payload.modulosHabilitados ?? []).filter((c) => codigosValidos.has(c))

  const created = await prisma.$transaction(async (tx) => {
    const created = await tx.tipoEmpresa.create({
    data: {
      codigo,
      nombre,
      descripcion: payload.descripcion?.trim() || null,
      icono: payload.icono?.trim() || null,
      color: payload.color?.trim() || null,
      orden: payload.orden ?? 0,
      activo: payload.activo ?? true,
      createdById: userId,
      updatedById: userId,
      modulos: {
        create: modulosSeleccionados.map((codigo, idx) => ({
          moduloCodigo: codigo,
          orden: idx,
          activo: true,
        })),
      },
    },
    include: {
      modulos: {
        orderBy: [{ orden: 'asc' }, { moduloCodigo: 'asc' }],
        include: {
          modulo: {
            select: {
              codigo: true,
              nombre: true,
              descripcion: true,
              icono: true,
              categoria: true,
              orden: true,
              activo: true,
            },
          },
        },
      },
    },
    })
    await writeAuditTx(tx, request, {
      userId,
      action: AccionAuditoria.INSERT,
      table: 'tipos_empresa',
      recordId: created.id,
      nextValue: { codigo, nombre, modulosHabilitados: modulosSeleccionados },
    })
    return created
  })

  const out: TipoEmpresaDetail = {
    id: created.id,
    codigo: created.codigo,
    nombre: created.nombre,
    descripcion: created.descripcion,
    icono: created.icono,
    color: created.color,
    orden: created.orden,
    activo: created.activo,
    modulosHabilitados: created.modulos.map((m) => ({
      codigo: m.modulo.codigo,
      nombre: m.modulo.nombre,
      descripcion: m.modulo.descripcion,
      icono: m.modulo.icono,
      categoria: m.modulo.categoria,
      orden: m.modulo.orden,
      activo: m.modulo.activo,
    })),
  }

  return out
}

export async function updateTipoEmpresa(
  tipoId: string,
  payload: UpdateTipoEmpresaPayload,
  request: FastifyRequest,
): Promise<TipoEmpresaDetail> {
  await requirePlatformAdmin(request)
  await requirePermission(request, 'tipos_empresa.manage')
  const userId = await getPlatformUserId(request)

  const existing = await prisma.tipoEmpresa.findFirst({
    where: { id: tipoId, deletedAt: null },
    include: {
      modulos: {
        include: {
          modulo: {
            select: {
              codigo: true,
              nombre: true,
              descripcion: true,
              icono: true,
              categoria: true,
              orden: true,
              activo: true,
            },
          },
        },
      },
    },
  })
  if (!existing) {
    throw createHttpError(404, 'El tipo de empresa no fue encontrado.')
  }

  const next: Record<string, unknown> = {
    updatedById: userId,
  }

  if (Object.prototype.hasOwnProperty.call(payload, 'nombre') && payload.nombre !== undefined) {
    const nombre = payload.nombre.trim()
    if (!nombre) {
      throw createHttpError(400, 'El nombre del tipo de empresa es obligatorio.')
    }
    next.nombre = nombre
  }
  if (Object.prototype.hasOwnProperty.call(payload, 'descripcion')) {
    next.descripcion = payload.descripcion?.trim() || null
  }
  if (Object.prototype.hasOwnProperty.call(payload, 'icono')) {
    next.icono = payload.icono?.trim() || null
  }
  if (Object.prototype.hasOwnProperty.call(payload, 'color')) {
    next.color = payload.color?.trim() || null
  }
  if (typeof payload.orden === 'number') {
    next.orden = payload.orden
  }
  if (typeof payload.activo === 'boolean') {
    next.activo = payload.activo
  }

  if (Object.keys(next).filter((k) => k !== 'updatedById').length === 0) {
    return {
      id: existing.id,
      codigo: existing.codigo,
      nombre: existing.nombre,
      descripcion: existing.descripcion,
      icono: existing.icono,
      color: existing.color,
      orden: existing.orden,
      activo: existing.activo,
      modulosHabilitados: existing.modulos.map((m) => ({
        codigo: m.modulo.codigo,
        nombre: m.modulo.nombre,
        descripcion: m.modulo.descripcion,
        icono: m.modulo.icono,
        categoria: m.modulo.categoria,
        orden: m.modulo.orden,
        activo: m.modulo.activo,
      })),
    }
  }

  const prev: TipoEmpresaDetail = {
    id: existing.id,
    codigo: existing.codigo,
    nombre: existing.nombre,
    descripcion: existing.descripcion,
    icono: existing.icono,
    color: existing.color,
    orden: existing.orden,
    activo: existing.activo,
    modulosHabilitados: existing.modulos.map((m) => ({
      codigo: m.modulo.codigo,
      nombre: m.modulo.nombre,
      descripcion: m.modulo.descripcion,
      icono: m.modulo.icono,
      categoria: m.modulo.categoria,
      orden: m.modulo.orden,
      activo: m.modulo.activo,
    })),
  }

  const updated = await prisma.$transaction(async (tx) => {
    const updated = await tx.tipoEmpresa.update({
    where: { id: existing.id },
    data: next,
    include: {
      modulos: {
        include: {
          modulo: {
            select: {
              codigo: true,
              nombre: true,
              descripcion: true,
              icono: true,
              categoria: true,
              orden: true,
              activo: true,
            },
          },
        },
      },
    },
    })
    await writeAuditTx(tx, request, {
      userId,
      action: AccionAuditoria.UPDATE,
      table: 'tipos_empresa',
      recordId: updated.id,
      previousValue: prev,
      nextValue: next,
    })
    return updated
  })

  const out: TipoEmpresaDetail = {
    id: updated.id,
    codigo: updated.codigo,
    nombre: updated.nombre,
    descripcion: updated.descripcion,
    icono: updated.icono,
    color: updated.color,
    orden: updated.orden,
    activo: updated.activo,
    modulosHabilitados: updated.modulos.map((m) => ({
      codigo: m.modulo.codigo,
      nombre: m.modulo.nombre,
      descripcion: m.modulo.descripcion,
      icono: m.modulo.icono,
      categoria: m.modulo.categoria,
      orden: m.modulo.orden,
      activo: m.modulo.activo,
    })),
  }

  return out
}

export async function toggleTipoEmpresaStatus(
  tipoId: string,
  _activo: boolean,
  request: FastifyRequest,
): Promise<TipoEmpresaDetail> {
  await requirePlatformAdmin(request)
  await requirePermission(request, 'tipos_empresa.manage')
  const existing = await prisma.tipoEmpresa.findFirst({
    where: { id: tipoId, deletedAt: null },
    select: { id: true, activo: true },
  })
  if (!existing) {
    throw createHttpError(404, 'El tipo de empresa no fue encontrado.')
  }

  return updateTipoEmpresa(tipoId, { activo: !existing.activo }, request)
}

export async function getTipoEmpresaModulos(
  tipoId: string,
  request: FastifyRequest,
): Promise<ModuloCatalogoItem[]> {
  await requirePlatformAdmin(request)
  await requirePermission(request, 'tipos_empresa.manage')
  await getPlatformUserId(request)

  const tipo = await prisma.tipoEmpresa.findFirst({
    where: { id: tipoId, deletedAt: null },
    include: {
      modulos: {
        orderBy: [{ orden: 'asc' }, { moduloCodigo: 'asc' }],
        include: {
          modulo: {
            select: {
              codigo: true,
              nombre: true,
              descripcion: true,
              icono: true,
              categoria: true,
              orden: true,
              activo: true,
            },
          },
        },
      },
    },
  })
  if (!tipo) {
    throw createHttpError(404, 'El tipo de empresa no fue encontrado.')
  }

  return tipo.modulos.map((m) => ({
    codigo: m.modulo.codigo,
    nombre: m.modulo.nombre,
    descripcion: m.modulo.descripcion,
    icono: m.modulo.icono,
    categoria: m.modulo.categoria,
    orden: m.modulo.orden,
    activo: m.modulo.activo,
  }))
}

type UpdateModulosPayload = {
  modulosHabilitados: string[]
}

export async function updateTipoEmpresaModulos(
  tipoId: string,
  payload: UpdateModulosPayload,
  request: FastifyRequest,
): Promise<ModuloCatalogoItem[]> {
  await requirePlatformAdmin(request)
  await requirePermission(request, 'tipos_empresa.manage')
  const userId = await getPlatformUserId(request)

  const existing = await prisma.tipoEmpresa.findFirst({
    where: { id: tipoId, deletedAt: null },
    include: {
      modulos: {
        select: { moduloCodigo: true },
      },
    },
  })
  if (!existing) {
    throw createHttpError(404, 'El tipo de empresa no fue encontrado.')
  }

  const todosModulos = await prisma.modulo.findMany({
    where: { deletedAt: null, activo: true },
    select: { codigo: true },
  })
  const codigosValidos = new Set(todosModulos.map((m) => m.codigo))
  const codigosSolicitados = Array.from(new Set((payload.modulosHabilitados ?? []).filter((c) => codigosValidos.has(c))))

  const anteriores = existing.modulos.map((m) => m.moduloCodigo)
  const siguientesSet = new Set(codigosSolicitados)
  const paraRemover = anteriores.filter((c) => !siguientesSet.has(c))
  await prisma.$transaction(async (tx) => {
      if (paraRemover.length > 0) {
        await tx.tipoEmpresaModulo.updateMany({
          where: {
            tipoEmpresaId: tipoId,
            moduloCodigo: { in: paraRemover },
          },
          data: {
            activo: false,
          },
        })
      }
      for (let i = 0; i < codigosSolicitados.length; i++) {
        const codigo = codigosSolicitados[i]
        await tx.tipoEmpresaModulo.upsert({
          where: {
            tipoEmpresaId_moduloCodigo: {
              tipoEmpresaId: tipoId,
              moduloCodigo: codigo,
            },
          },
          create: {
            tipoEmpresaId: tipoId,
            moduloCodigo: codigo,
            orden: i,
            activo: true,
          },
          update: {
            activo: true,
            orden: i,
          },
        })
      }
      await writeAuditTx(tx, request, {
        userId,
        action: AccionAuditoria.UPDATE,
        table: 'tipo_empresa_modulo',
        recordId: tipoId,
        previousValue: { anteriores },
        nextValue: { siguientes: codigosSolicitados },
      })
    })

  const final = await prisma.tipoEmpresa.findFirstOrThrow({
    where: { id: tipoId, deletedAt: null },
    include: {
      modulos: {
        orderBy: [{ orden: 'asc' }, { moduloCodigo: 'asc' }],
        include: {
          modulo: {
            select: {
              codigo: true,
              nombre: true,
              descripcion: true,
              icono: true,
              categoria: true,
              orden: true,
              activo: true,
            },
          },
        },
      },
    },
  })

  const out: ModuloCatalogoItem[] = final.modulos.map((m) => ({
    codigo: m.modulo.codigo,
    nombre: m.modulo.nombre,
    descripcion: m.modulo.descripcion,
    icono: m.modulo.icono,
    categoria: m.modulo.categoria,
    orden: m.modulo.orden,
    activo: m.modulo.activo,
  }))

  return out
}

export async function listEmpresas(request: FastifyRequest): Promise<EmpresaListItem[]> {
  await requirePlatformAdmin(request)
  await requirePermission(request, 'empresas.read')
  await getPlatformUserId(request)

  const rows = await prisma.empresa.findMany({
    where: { deletedAt: null },
    include: {
      tipoEmpresa: {
        select: {
          id: true,
          codigo: true,
          nombre: true,
          color: true,
          activo: true,
        },
      },
      _count: {
        select: {
          sucursales: { where: { activo: true, deletedAt: null } },
          usuarios: {
            where: {
              activo: true,
              deletedAt: null,
              archivedAt: null,
              usuariosRoles: {
                none: {
                  activo: true,
                  deletedAt: null,
                  rol: { codigo: 'ADMIN_POS' },
                },
              },
            },
          },
        },
      },
    },
    orderBy: [{ activo: 'desc' }, { razonSocial: 'asc' }],
  })

  const empresaIds = rows.map((r) => r.id)
  const companyAdminRoleIds = await getCompanyAdminRoleIds()

  const empresasConAdmin = new Set<string>()
  if (companyAdminRoleIds.length > 0 && empresaIds.length > 0) {
    const assignments = await prisma.usuarioRol.findMany({
      where: {
        rolId: { in: companyAdminRoleIds },
        activo: true,
        deletedAt: null,
        usuario: {
          activo: true,
          deletedAt: null,
          archivedAt: null,
          empresaId: { in: empresaIds },
        },
      },
      select: {
        usuario: {
          select: {
            empresaId: true,
          },
        },
      },
    })
    assignments.forEach((entry) => {
      if (entry.usuario.empresaId) {
        empresasConAdmin.add(entry.usuario.empresaId)
      }
    })
  }

  return rows.map((r) => ({
    id: r.id,
    razonSocial: r.razonSocial,
    nombreComercial: r.nombreComercial,
    numeroDocumento: r.numeroDocumento,
    hasAdminEmpresa: empresasConAdmin.has(r.id),
    tipoEmpresa: {
      id: r.tipoEmpresa.id,
      codigo: r.tipoEmpresa.codigo,
      nombre: r.tipoEmpresa.nombre,
      color: r.tipoEmpresa.color,
      activo: r.tipoEmpresa.activo,
    },
    sucursalesCount: r._count.sucursales,
    usuariosCount: r._count.usuarios,
    activo: r.activo,
    esDemo: r.esDemo,
    createdAt: r.createdAt ? r.createdAt.toISOString() : null,
  }))
}

export async function getEmpresaDetail(
  empresaId: string,
  request: FastifyRequest,
): Promise<EmpresaDetail> {
  await requirePlatformAdmin(request)
  await requirePermission(request, 'empresas.read')
  await getPlatformUserId(request)

  const empresa = await prisma.empresa.findFirst({
    where: { id: empresaId, deletedAt: null },
    include: {
      tipoEmpresa: {
        select: {
          id: true,
          codigo: true,
          nombre: true,
          color: true,
          activo: true,
        },
      },
      _count: {
        select: {
          sucursales: { where: { activo: true, deletedAt: null } },
          usuarios: {
            where: {
              activo: true,
              deletedAt: null,
              archivedAt: null,
              usuariosRoles: {
                none: {
                  activo: true,
                  deletedAt: null,
                  rol: { codigo: 'ADMIN_POS' },
                },
              },
            },
          },
        },
      },
    },
  })
  if (!empresa) {
    throw createHttpError(404, 'La empresa no fue encontrada.')
  }

  const companyAdminRoleIds = await getCompanyAdminRoleIds()

  const hasAdminEmpresa = companyAdminRoleIds.length > 0
    ? Boolean(
        await prisma.usuarioRol.findFirst({
          where: {
            rolId: { in: companyAdminRoleIds },
            activo: true,
            deletedAt: null,
            usuario: {
              empresaId,
              activo: true,
              deletedAt: null,
              archivedAt: null,
            },
          },
          select: { id: true },
        }),
      )
    : false

  return {
    id: empresa.id,
    tipoEmpresaId: empresa.tipoEmpresaId,
    razonSocial: empresa.razonSocial,
    nombreComercial: empresa.nombreComercial,
    tipoDocumento: empresa.tipoDocumento,
    numeroDocumento: empresa.numeroDocumento,
    hasAdminEmpresa,
    email: empresa.email,
    telefono: empresa.telefono,
    direccion: empresa.direccion,
    ubigeo: empresa.ubigeo,
    monedaBase: empresa.monedaBase,
    zonaHoraria: empresa.zonaHoraria,
    activo: empresa.activo,
    esDemo: empresa.esDemo,
    demoUsuarioActivoId: empresa.demoUsuarioActivoId,
    createdAt: empresa.createdAt ? empresa.createdAt.toISOString() : null,
    tipoEmpresa: {
      id: empresa.tipoEmpresa.id,
      codigo: empresa.tipoEmpresa.codigo,
      nombre: empresa.tipoEmpresa.nombre,
      color: empresa.tipoEmpresa.color,
      activo: empresa.tipoEmpresa.activo,
    },
    sucursalesCount: empresa._count.sucursales,
    usuariosCount: empresa._count.usuarios,
  }
}

export async function createEmpresa(
  payload: CreateEmpresaPayload,
  request: FastifyRequest,
): Promise<EmpresaDetail> {
  await requirePlatformAdmin(request)
  await requirePermission(request, 'empresas.manage')
  const userId = await getPlatformUserId(request)

  const razonSocial = payload.razonSocial.trim()
  const numeroDocumento = payload.numeroDocumento.trim()
  const tipoEmpresaId = payload.tipoEmpresaId

  if (!razonSocial) {
    throw createHttpError(400, 'La razón social es obligatoria.')
  }
  if (!numeroDocumento) {
    throw createHttpError(400, 'El número de documento es obligatorio.')
  }
  if (!tipoEmpresaId) {
    throw createHttpError(400, 'El tipo de empresa es obligatorio.')
  }

  const tipoEmpresa = await prisma.tipoEmpresa.findFirst({
    where: { id: tipoEmpresaId, deletedAt: null },
    select: { id: true, codigo: true, nombre: true, color: true, activo: true },
  })
  if (!tipoEmpresa) {
    throw createHttpError(400, 'El tipo de empresa seleccionado no es válido.')
  }

  const existing = await prisma.empresa.findFirst({
    where: { numeroDocumento, deletedAt: null },
    select: { id: true },
  })
  if (existing) {
    throw createHttpError(409, 'Ya existe una empresa con ese número de documento.')
  }

  const created = await prisma.$transaction(async (tx) => {
    const created = await tx.empresa.create({
    data: {
      tipoEmpresaId,
      razonSocial,
      nombreComercial: payload.nombreComercial?.trim() || null,
      tipoDocumento: payload.tipoDocumento ?? TipoDocumentoIdentidad.RUC,
      numeroDocumento,
      email: payload.email?.trim() || null,
      telefono: payload.telefono?.trim() || null,
      direccion: payload.direccion?.trim() || null,
      ubigeo: payload.ubigeo?.trim() || null,
      monedaBase: payload.monedaBase?.trim() || 'PEN',
      zonaHoraria: payload.zonaHoraria?.trim() || 'America/Lima',
      activo: payload.activo ?? true,
      createdById: userId,
      updatedById: userId,
    },
    include: {
      tipoEmpresa: {
        select: {
          id: true,
          codigo: true,
          nombre: true,
          color: true,
          activo: true,
        },
      },
      _count: {
        select: {
          sucursales: { where: { activo: true, deletedAt: null } },
          usuarios: {
            where: {
              activo: true,
              deletedAt: null,
              archivedAt: null,
              usuariosRoles: {
                none: {
                  activo: true,
                  deletedAt: null,
                  rol: { codigo: 'ADMIN_POS' },
                },
              },
            },
          },
        },
      },
    },
    })
    await writeAuditTx(tx, request, {
      userId,
      action: AccionAuditoria.INSERT,
      table: 'empresas',
      recordId: created.id,
      nextValue: {
        razonSocial,
        nombreComercial: payload.nombreComercial?.trim() || null,
        tipoDocumento: payload.tipoDocumento ?? TipoDocumentoIdentidad.RUC,
        numeroDocumento,
        tipoEmpresaId,
        activo: payload.activo ?? true,
      },
    })
    return created
  })

  const out: EmpresaDetail = {
    id: created.id,
    tipoEmpresaId: created.tipoEmpresaId,
    razonSocial: created.razonSocial,
    nombreComercial: created.nombreComercial,
    tipoDocumento: created.tipoDocumento,
    numeroDocumento: created.numeroDocumento,
    hasAdminEmpresa: false,
    email: created.email,
    telefono: created.telefono,
    direccion: created.direccion,
    ubigeo: created.ubigeo,
    monedaBase: created.monedaBase,
    zonaHoraria: created.zonaHoraria,
    activo: created.activo,
    esDemo: created.esDemo,
    demoUsuarioActivoId: created.demoUsuarioActivoId ?? null,
    createdAt: created.createdAt ? created.createdAt.toISOString() : null,
    tipoEmpresa: {
      id: created.tipoEmpresa.id,
      codigo: created.tipoEmpresa.codigo,
      nombre: created.tipoEmpresa.nombre,
      color: created.tipoEmpresa.color,
      activo: created.tipoEmpresa.activo,
    },
    sucursalesCount: created._count.sucursales,
    usuariosCount: created._count.usuarios,
  }

  return out
}

const SALT_ROUNDS = 10
const COMPANY_ADMIN_ROLE_CODES = ['ADMIN_EMPRESA', 'ADMIN_BOTICA', 'ADMIN_SERVICIO_TECNICO'] as const

async function getCompanyAdminRoleIds() {
  const roles = await prisma.rol.findMany({
    where: { codigo: { in: [...COMPANY_ADMIN_ROLE_CODES] }, deletedAt: null, activo: true },
    select: { id: true },
  })
  return roles.map((role) => role.id)
}

function normalizeSucursalCode(input: string) {
  return input.trim().toUpperCase().replace(/\s+/g, '_')
}

export async function createEmpresaOnboarding(
  payload: CreateEmpresaOnboardingPayload,
  request: FastifyRequest,
): Promise<EmpresaOnboardingResult> {
  await requirePlatformAdmin(request)
  await requirePermission(request, 'empresas.manage')
  await requirePermission(request, 'administradores.manage')
  await requirePermission(request, 'usuarios.manage')
  const userId = await getPlatformUserId(request)

  const empresaPayload = payload.empresa
  const sucursalPayload = payload.sucursal
  const adminPayload = payload.admin

  const razonSocial = empresaPayload.razonSocial.trim()
  const numeroDocumento = empresaPayload.numeroDocumento.trim()
  const tipoEmpresaId = empresaPayload.tipoEmpresaId

  if (!razonSocial) {
    throw createHttpError(400, 'La razón social es obligatoria.')
  }
  if (!numeroDocumento) {
    throw createHttpError(400, 'El número de documento es obligatorio.')
  }
  if (!tipoEmpresaId) {
    throw createHttpError(400, 'El tipo de empresa es obligatorio.')
  }

  const sucursalCodigo = normalizeSucursalCode(sucursalPayload.codigo)
  const sucursalNombre = sucursalPayload.nombre.trim()

  if (!sucursalCodigo) {
    throw createHttpError(400, 'El código de la sucursal es obligatorio.')
  }
  if (!sucursalNombre) {
    throw createHttpError(400, 'El nombre de la sucursal es obligatorio.')
  }

  const adminUsername = adminPayload.username.trim()
  const adminNombres = adminPayload.nombres.trim()
  const adminApellidos = adminPayload.apellidos.trim()
  const adminPassword = adminPayload.password.trim()

  if (!adminUsername) {
    throw createHttpError(400, 'El username del administrador es obligatorio.')
  }
  if (!adminPassword) {
    throw createHttpError(400, 'La contraseña del administrador es obligatoria.')
  }
  if (!adminNombres) {
    throw createHttpError(400, 'Los nombres del administrador son obligatorios.')
  }
  if (!adminApellidos) {
    throw createHttpError(400, 'Los apellidos del administrador son obligatorios.')
  }

  const tipoEmpresa = await prisma.tipoEmpresa.findFirst({
    where: { id: tipoEmpresaId, deletedAt: null },
    select: { id: true, codigo: true },
  })
  if (!tipoEmpresa) {
    throw createHttpError(400, 'El tipo de empresa seleccionado no es válido.')
  }

  const existingEmpresa = await prisma.empresa.findFirst({
    where: { numeroDocumento, deletedAt: null },
    select: { id: true },
  })
  if (existingEmpresa) {
    throw createHttpError(409, 'Ya existe una empresa con ese número de documento.')
  }

  if (payload.esDemo) {
    const existingDemo = await prisma.empresa.findFirst({
      where: { esDemo: true, deletedAt: null },
      select: { id: true },
    })
    if (existingDemo) {
      throw createHttpError(409, 'Ya existe una empresa demo. Reutiliza esa empresa para las demostraciones.')
    }
  }

  const existingUsername = await prisma.usuario.findFirst({
    where: { username: adminUsername, deletedAt: null },
    select: { id: true },
  })
  if (existingUsername) {
    throw createHttpError(409, 'Ya existe un usuario con este nombre de usuario.')
  }

  const adminEmail = adminPayload.email?.trim() || null
  if (adminEmail) {
    const existingEmail = await prisma.usuario.findFirst({
      where: { email: adminEmail, deletedAt: null },
      select: { id: true },
    })
    if (existingEmail) {
      throw createHttpError(409, 'Ya existe un usuario con este correo.')
    }
  }

  const tipoCodigo = (tipoEmpresa.codigo ?? '').trim().toUpperCase()
  const isTipoServicioTecnico = tipoCodigo === 'SERVICIO_TECNICO'
  const rolAdminCodigo: AuthRole = isTipoServicioTecnico
    ? 'ADMIN_SERVICIO_TECNICO'
    : tipoCodigo === 'PLATAFORMA'
      ? 'ADMIN_EMPRESA'
      : 'ADMIN_BOTICA'
  const rolAdminNombre = rolAdminCodigo === 'ADMIN_SERVICIO_TECNICO'
    ? 'Administrador Servicio Técnico'
    : rolAdminCodigo === 'ADMIN_BOTICA'
      ? 'Administrador de Botica'
      : 'Administrador Empresa'
  const rolAdminDescripcion = rolAdminCodigo === 'ADMIN_SERVICIO_TECNICO'
    ? 'Administrador de una empresa de servicio técnico'
    : rolAdminCodigo === 'ADMIN_BOTICA'
      ? 'Administrador de una botica o farmacia'
      : 'Administrador de una empresa'

  const onboarding = await prisma.$transaction(async (tx) => {
    const rolAdmin = await ensureRoleByCodigo(
      tx,
      rolAdminCodigo,
      userId,
      rolAdminNombre,
      rolAdminDescripcion,
    )

    const empresa = await tx.empresa.create({
      data: {
        tipoEmpresaId,
        razonSocial,
        nombreComercial: empresaPayload.nombreComercial?.trim() || null,
        tipoDocumento: empresaPayload.tipoDocumento ?? TipoDocumentoIdentidad.RUC,
        numeroDocumento,
        email: empresaPayload.email?.trim() || null,
        telefono: empresaPayload.telefono?.trim() || null,
        direccion: empresaPayload.direccion?.trim() || null,
        ubigeo: empresaPayload.ubigeo?.trim() || null,
        monedaBase: empresaPayload.monedaBase?.trim() || 'PEN',
        zonaHoraria: empresaPayload.zonaHoraria?.trim() || 'America/Lima',
        esDemo: payload.esDemo ?? false,
        activo: empresaPayload.activo ?? true,
        createdById: userId,
        updatedById: userId,
      },
      select: { id: true, esDemo: true },
    })

    const sucursal = await tx.sucursal.create({
      data: {
        empresaId: empresa.id,
        codigo: sucursalCodigo,
        nombre: sucursalNombre,
        direccion: sucursalPayload.direccion?.trim() || null,
        telefono: sucursalPayload.telefono?.trim() || null,
        email: sucursalPayload.email?.trim() || null,
        ubigeo: sucursalPayload.ubigeo?.trim() || null,
        esPrincipal: true,
        activo: true,
        createdById: userId,
        updatedById: userId,
      },
      select: { id: true },
    })

    const passwordHash = await hash(adminPassword, SALT_ROUNDS)

    const usuario = await tx.usuario.create({
      data: {
        empresaId: empresa.id,
        sucursalId: sucursal.id,
        username: adminUsername,
        email: adminEmail,
        passwordHash,
        nombres: adminNombres,
        apellidos: adminApellidos,
        tipoDocumento: adminPayload.tipoDocumento,
        numeroDocumento: adminPayload.numeroDocumento?.trim() || null,
        telefono: adminPayload.telefono?.trim() || null,
        activo: adminPayload.activo ?? true,
        createdById: userId,
        updatedById: userId,
      },
      select: { id: true, username: true, email: true },
    })

    await tx.usuarioRol.create({
      data: {
        usuarioId: usuario.id,
        rolId: rolAdmin.id,
        activo: true,
        createdById: userId,
        updatedById: userId,
      },
    })

    await tx.usuarioSucursal.create({
      data: {
        usuarioId: usuario.id,
        sucursalId: sucursal.id,
        rolId: rolAdmin.id,
        activo: true,
        createdById: userId,
        updatedById: userId,
      },
    })

    if (payload.esDemo) {
      await tx.empresa.update({
        where: { id: empresa.id },
        data: { demoUsuarioActivoId: usuario.id },
      })
    }

    await writeAuditTx(tx, request, {
      userId,
      action: AccionAuditoria.INSERT,
      table: 'empresas_onboarding',
      recordId: empresa.id,
      nextValue: {
        empresaId: empresa.id,
        sucursalId: sucursal.id,
        adminUsuarioId: usuario.id,
        esDemo: empresa.esDemo,
      },
    })

    return {
      empresaId: empresa.id,
      sucursalId: sucursal.id,
      adminUsuario: usuario,
    }
  })

  const empresaDetail = await getEmpresaDetail(onboarding.empresaId, request)

  return {
    empresa: empresaDetail,
    sucursalId: onboarding.sucursalId,
    adminUsuario: onboarding.adminUsuario,
  }
}

export async function updateEmpresa(
  empresaId: string,
  payload: UpdateEmpresaPayload,
  request: FastifyRequest,
): Promise<EmpresaDetail> {
  await requirePlatformAdmin(request)
  await requirePermission(request, 'empresas.manage')
  const userId = await getPlatformUserId(request)

  const existing = await prisma.empresa.findFirst({
    where: { id: empresaId, deletedAt: null },
    include: {
      tipoEmpresa: {
        select: {
          id: true,
          codigo: true,
          nombre: true,
          color: true,
          activo: true,
        },
      },
      _count: {
        select: {
          sucursales: { where: { activo: true, deletedAt: null } },
          usuarios: {
            where: {
              activo: true,
              deletedAt: null,
              archivedAt: null,
              usuariosRoles: {
                none: {
                  activo: true,
                  deletedAt: null,
                  rol: { codigo: 'ADMIN_POS' },
                },
              },
            },
          },
        },
      },
    },
  })
  if (!existing) {
    throw createHttpError(404, 'La empresa no fue encontrada.')
  }

  const companyAdminRoleIds = await getCompanyAdminRoleIds()

  const hasAdminEmpresa = companyAdminRoleIds.length > 0
    ? Boolean(
        await prisma.usuarioRol.findFirst({
          where: {
            rolId: { in: companyAdminRoleIds },
            activo: true,
            deletedAt: null,
            usuario: { empresaId, deletedAt: null },
          },
          select: { id: true },
        }),
      )
    : false

  const prev: EmpresaDetail = {
    id: existing.id,
    tipoEmpresaId: existing.tipoEmpresaId,
    razonSocial: existing.razonSocial,
    nombreComercial: existing.nombreComercial,
    tipoDocumento: existing.tipoDocumento,
    numeroDocumento: existing.numeroDocumento,
    hasAdminEmpresa,
    email: existing.email,
    telefono: existing.telefono,
    direccion: existing.direccion,
    ubigeo: existing.ubigeo,
    monedaBase: existing.monedaBase,
    zonaHoraria: existing.zonaHoraria,
    activo: existing.activo,
    esDemo: existing.esDemo,
    demoUsuarioActivoId: existing.demoUsuarioActivoId,
    createdAt: existing.createdAt ? existing.createdAt.toISOString() : null,
    tipoEmpresa: {
      id: existing.tipoEmpresa.id,
      codigo: existing.tipoEmpresa.codigo,
      nombre: existing.tipoEmpresa.nombre,
      color: existing.tipoEmpresa.color,
      activo: existing.tipoEmpresa.activo,
    },
    sucursalesCount: existing._count.sucursales,
    usuariosCount: existing._count.usuarios,
  }

  const next: Prisma.EmpresaUncheckedUpdateInput = {
    updatedById: userId,
  }

  if (payload.tipoEmpresaId) {
    const tipo = await prisma.tipoEmpresa.findFirst({
      where: { id: payload.tipoEmpresaId, deletedAt: null },
      select: { id: true },
    })
    if (!tipo) {
      throw createHttpError(400, 'El tipo de empresa seleccionado no es válido.')
    }
    next.tipoEmpresaId = payload.tipoEmpresaId
  }

  if (Object.prototype.hasOwnProperty.call(payload, 'razonSocial') && payload.razonSocial !== undefined) {
    const value = payload.razonSocial.trim()
    if (!value) {
      throw createHttpError(400, 'La razón social es obligatoria.')
    }
    next.razonSocial = value
  }

  if (Object.prototype.hasOwnProperty.call(payload, 'nombreComercial')) {
    next.nombreComercial = payload.nombreComercial?.trim() || null
  }

  if (Object.prototype.hasOwnProperty.call(payload, 'tipoDocumento') && payload.tipoDocumento !== undefined) {
    next.tipoDocumento = payload.tipoDocumento
  }

  if (Object.prototype.hasOwnProperty.call(payload, 'numeroDocumento') && payload.numeroDocumento !== undefined) {
    const value = payload.numeroDocumento.trim()
    if (!value) {
      throw createHttpError(400, 'El número de documento es obligatorio.')
    }
    const conflict = await prisma.empresa.findFirst({
      where: { numeroDocumento: value, deletedAt: null, NOT: { id: existing.id } },
      select: { id: true },
    })
    if (conflict) {
      throw createHttpError(409, 'Ya existe una empresa con ese número de documento.')
    }
    next.numeroDocumento = value
  }

  if (Object.prototype.hasOwnProperty.call(payload, 'email')) {
    next.email = payload.email?.trim() || null
  }

  if (Object.prototype.hasOwnProperty.call(payload, 'telefono')) {
    next.telefono = payload.telefono?.trim() || null
  }

  if (Object.prototype.hasOwnProperty.call(payload, 'direccion')) {
    next.direccion = payload.direccion?.trim() || null
  }

  if (Object.prototype.hasOwnProperty.call(payload, 'ubigeo')) {
    next.ubigeo = payload.ubigeo?.trim() || null
  }

  if (Object.prototype.hasOwnProperty.call(payload, 'monedaBase') && payload.monedaBase !== undefined) {
    next.monedaBase = payload.monedaBase.trim()
  }

  if (Object.prototype.hasOwnProperty.call(payload, 'zonaHoraria') && payload.zonaHoraria !== undefined) {
    next.zonaHoraria = payload.zonaHoraria.trim()
  }

  if (typeof payload.activo === 'boolean') {
    next.activo = payload.activo
  }

  const updated = await prisma.$transaction(async (tx) => {
    const updated = await tx.empresa.update({
    where: { id: existing.id },
    data: next,
    include: {
      tipoEmpresa: {
        select: {
          id: true,
          codigo: true,
          nombre: true,
          color: true,
          activo: true,
        },
      },
      _count: {
        select: {
          sucursales: { where: { activo: true, deletedAt: null } },
          usuarios: {
            where: {
              activo: true,
              deletedAt: null,
              archivedAt: null,
              usuariosRoles: {
                none: {
                  activo: true,
                  deletedAt: null,
                  rol: { codigo: 'ADMIN_POS' },
                },
              },
            },
          },
        },
      },
    },
    })
    await writeAuditTx(tx, request, {
      userId,
      action: AccionAuditoria.UPDATE,
      table: 'empresas',
      recordId: updated.id,
      previousValue: prev,
      nextValue: next,
    })
    return updated
  })

  const out: EmpresaDetail = {
    id: updated.id,
    tipoEmpresaId: updated.tipoEmpresaId,
    razonSocial: updated.razonSocial,
    nombreComercial: updated.nombreComercial,
    tipoDocumento: updated.tipoDocumento,
    numeroDocumento: updated.numeroDocumento,
    hasAdminEmpresa,
    email: updated.email,
    telefono: updated.telefono,
    direccion: updated.direccion,
    ubigeo: updated.ubigeo,
    monedaBase: updated.monedaBase,
    zonaHoraria: updated.zonaHoraria,
    activo: updated.activo,
    esDemo: updated.esDemo,
    demoUsuarioActivoId: updated.demoUsuarioActivoId ?? null,
    createdAt: updated.createdAt ? updated.createdAt.toISOString() : null,
    tipoEmpresa: {
      id: updated.tipoEmpresa.id,
      codigo: updated.tipoEmpresa.codigo,
      nombre: updated.tipoEmpresa.nombre,
      color: updated.tipoEmpresa.color,
      activo: updated.tipoEmpresa.activo,
    },
    sucursalesCount: updated._count.sucursales,
    usuariosCount: updated._count.usuarios,
  }

  return out
}

export async function toggleEmpresaStatus(
  empresaId: string,
  request: FastifyRequest,
): Promise<EmpresaDetail> {
  await requirePlatformAdmin(request)
  await requirePermission(request, 'empresas.manage')
  const existing = await prisma.empresa.findFirst({
    where: { id: empresaId, deletedAt: null },
    select: { id: true, activo: true },
  })
  if (!existing) {
    throw createHttpError(404, 'La empresa no fue encontrada.')
  }

  return updateEmpresa(empresaId, { activo: !existing.activo }, request)
}

export async function listEmpresaSucursales(
  empresaId: string,
  request: FastifyRequest,
): Promise<EmpresaSucursalListItem[]> {
  await requirePlatformAdmin(request)
  await requirePermission(request, 'empresas.read')
  await getPlatformUserId(request)

  const empresa = await prisma.empresa.findFirst({
    where: { id: empresaId, deletedAt: null },
    select: { id: true },
  })
  if (!empresa) {
    throw createHttpError(404, 'La empresa no fue encontrada.')
  }

  const branches = await prisma.sucursal.findMany({
    where: {
      empresaId,
      deletedAt: null,
    },
    select: {
      id: true,
      codigo: true,
      nombre: true,
      direccion: true,
      telefono: true,
      email: true,
      activo: true,
      esPrincipal: true,
    },
    orderBy: [{ esPrincipal: 'desc' }, { activo: 'desc' }, { codigo: 'asc' }],
  })

  const branchIds = branches.map((branch) => branch.id)
  if (branchIds.length === 0) return []
  const users = await prisma.usuario.findMany({
    where: {
      empresaId,
      deletedAt: null,
      OR: [
        { sucursalId: { in: branchIds } },
        { usuarioSucursales: { some: { sucursalId: { in: branchIds }, deletedAt: null } } },
      ],
    },
    select: {
      id: true,
      sucursalId: true,
      usuarioSucursales: {
        where: { sucursalId: { in: branchIds }, deletedAt: null },
        select: { sucursalId: true },
      },
    },
  })
  const usersByBranch = new Map<string, Set<string>>()
  for (const branchId of branchIds) usersByBranch.set(branchId, new Set())
  for (const user of users) {
    if (user.sucursalId) usersByBranch.get(user.sucursalId)?.add(user.id)
    for (const membership of user.usuarioSucursales) {
      usersByBranch.get(membership.sucursalId)?.add(user.id)
    }
  }

  return branches.map((branch) => ({
    ...branch,
    usuariosAsignados: usersByBranch.get(branch.id)?.size ?? 0,
  }))
}

export async function createEmpresaSucursal(
  empresaId: string,
  payload: { codigo: string; nombre: string; direccion?: string | null; telefono?: string | null; email?: string | null },
  request: FastifyRequest,
): Promise<EmpresaSucursalListItem> {
  await requirePlatformAdmin(request)
  await requirePermission(request, 'empresas.manage')
  const userId = await getPlatformUserId(request)
  const empresa = await prisma.empresa.findFirst({ where: { id: empresaId, deletedAt: null }, select: { id: true } })
  if (!empresa) throw createHttpError(404, 'La empresa no fue encontrada.')

  await assertPlanCapacity(empresaId, 'sucursales')

  const codigo = payload.codigo.trim().toUpperCase()
  const nombre = payload.nombre.trim()
  if (!codigo || !nombre) throw createHttpError(400, 'El código y el nombre de la sucursal son obligatorios.')
  const duplicate = await prisma.sucursal.findFirst({
    where: { empresaId, codigo, deletedAt: null },
    select: { id: true },
  })
  if (duplicate) throw createHttpError(409, 'Ya existe una sucursal con ese código en esta empresa.')

  const created = await prisma.$transaction(async (tx) => {
    const created = await tx.sucursal.create({
    data: {
      empresaId,
      codigo,
      nombre,
      direccion: payload.direccion?.trim() || null,
      telefono: payload.telefono?.trim() || null,
      email: payload.email?.trim() || null,
      esPrincipal: false,
      createdById: userId,
      updatedById: userId,
    },
    select: { id: true, codigo: true, nombre: true, direccion: true, telefono: true, email: true, activo: true, esPrincipal: true },
    })
    await writeAuditTx(tx, request, {
      userId,
      action: AccionAuditoria.INSERT,
      table: 'sucursales',
      recordId: created.id,
      nextValue: created,
    })
    return created
  })
  return { ...created, usuariosAsignados: 0 }
}

export async function updateEmpresaSucursal(
  empresaId: string,
  sucursalId: string,
  payload: { codigo?: string; nombre?: string; direccion?: string | null; telefono?: string | null; email?: string | null; activo?: boolean },
  request: FastifyRequest,
): Promise<EmpresaSucursalListItem> {
  await requirePlatformAdmin(request)
  await requirePermission(request, 'empresas.manage')
  const userId = await getPlatformUserId(request)
  const existing = await prisma.sucursal.findFirst({ where: { id: sucursalId, empresaId, deletedAt: null } })
  if (!existing) throw createHttpError(404, 'La sucursal no fue encontrada en esta empresa.')

  if (payload.activo === false && existing.activo) {
    const [otherActiveBranches, openApertures] = await Promise.all([
      prisma.sucursal.count({ where: { empresaId, deletedAt: null, activo: true, id: { not: sucursalId } } }),
      prisma.aperturaCaja.count({
        where: { deletedAt: null, estado: 'ABIERTA', caja: { sucursalId, deletedAt: null } },
      }),
    ])
    if (otherActiveBranches === 0) throw createHttpError(409, 'No puedes desactivar la única sucursal activa de la empresa.')
    if (openApertures > 0) throw createHttpError(409, 'No puedes desactivar una sucursal con turnos de caja abiertos. Cierra primero sus turnos y cajas.')
  }

  const next: Prisma.SucursalUncheckedUpdateInput = { updatedById: userId }
  if (payload.codigo !== undefined) {
    const codigo = payload.codigo.trim().toUpperCase()
    if (!codigo) throw createHttpError(400, 'El código de sucursal es obligatorio.')
    const duplicate = await prisma.sucursal.findFirst({ where: { empresaId, codigo, deletedAt: null, NOT: { id: sucursalId } }, select: { id: true } })
    if (duplicate) throw createHttpError(409, 'Ya existe una sucursal con ese código en esta empresa.')
    next.codigo = codigo
  }
  if (payload.nombre !== undefined) {
    const nombre = payload.nombre.trim()
    if (!nombre) throw createHttpError(400, 'El nombre de sucursal es obligatorio.')
    next.nombre = nombre
  }
  if (payload.direccion !== undefined) next.direccion = payload.direccion?.trim() || null
  if (payload.telefono !== undefined) next.telefono = payload.telefono?.trim() || null
  if (payload.email !== undefined) next.email = payload.email?.trim() || null
  if (payload.activo !== undefined) next.activo = payload.activo

  const updated = await prisma.$transaction(async (tx) => {
    const updated = await tx.sucursal.update({
      where: { id: sucursalId },
      data: next,
      select: { id: true, codigo: true, nombre: true, direccion: true, telefono: true, email: true, activo: true, esPrincipal: true },
    })
    await writeAuditTx(tx, request, {
      userId,
      action: AccionAuditoria.UPDATE,
      table: 'sucursales',
      recordId: updated.id,
      previousValue: existing,
      nextValue: next,
    })
    return updated
  })
  const usuariosAsignados = await prisma.usuario.count({
    where: {
      empresaId,
      deletedAt: null,
      OR: [
        { sucursalId },
        { usuarioSucursales: { some: { sucursalId, deletedAt: null } } },
      ],
    },
  })
  return { ...updated, usuariosAsignados }
}

export async function deleteEmpresaSucursal(
  empresaId: string,
  sucursalId: string,
  request: FastifyRequest,
): Promise<{ id: string; deleted: true }> {
  await requirePlatformAdmin(request)
  await requirePermission(request, 'empresas.manage')
  const userId = await getPlatformUserId(request)
  const existing = await prisma.sucursal.findFirst({
    where: { id: sucursalId, empresaId, deletedAt: null },
  })
  if (!existing) throw createHttpError(404, 'La sucursal no fue encontrada en esta empresa.')

  const [users, otherActiveBranches, openApertures] = await Promise.all([
    prisma.usuario.count({
      where: {
        empresaId,
        deletedAt: null,
        OR: [
          { sucursalId },
          { usuarioSucursales: { some: { sucursalId, deletedAt: null } } },
        ],
      },
    }),
    prisma.sucursal.count({ where: { empresaId, deletedAt: null, activo: true, id: { not: sucursalId } } }),
    prisma.aperturaCaja.count({
      where: { deletedAt: null, estado: 'ABIERTA', caja: { sucursalId, deletedAt: null } },
    }),
  ])
  if (users > 0) throw createHttpError(409, `No se puede eliminar: ${users} usuario(s) tienen acceso asignado a esta sucursal.`)
  if (otherActiveBranches === 0) throw createHttpError(409, 'No puedes eliminar la única sucursal activa de la empresa.')
  if (openApertures > 0) throw createHttpError(409, 'No puedes eliminar una sucursal con turnos de caja abiertos. Cierra primero sus turnos y cajas.')

  await prisma.$transaction(async (tx) => {
    if (existing.esPrincipal) {
      await tx.sucursal.updateMany({ where: { empresaId, deletedAt: null, esPrincipal: true }, data: { esPrincipal: false, updatedById: userId } })
      const nextPrincipal = await tx.sucursal.findFirst({
        where: { empresaId, id: { not: sucursalId }, deletedAt: null, activo: true },
        orderBy: [{ createdAt: 'asc' }, { codigo: 'asc' }],
        select: { id: true },
      })
      if (nextPrincipal) await tx.sucursal.update({ where: { id: nextPrincipal.id }, data: { esPrincipal: true, updatedById: userId } })
    }
    const deleted = await tx.sucursal.update({
      where: { id: sucursalId },
      data: { activo: false, deletedAt: new Date(), updatedById: userId },
      select: { id: true },
    })
    await writeAuditTx(tx, request, {
      userId,
      action: AccionAuditoria.DELETE,
      table: 'sucursales',
      recordId: deleted.id,
      previousValue: existing,
      nextValue: { deletedAt: new Date(), retainedForHistory: true },
    })
  })
  return { id: sucursalId, deleted: true }
}

export async function listEmpresaAdministradores(
  empresaId: string,
  request: FastifyRequest,
): Promise<EmpresaAdminListItem[]> {
  await requirePlatformAdmin(request)
  await requirePermission(request, 'administradores.manage')
  await getPlatformUserId(request)

  const empresa = await prisma.empresa.findFirst({
    where: { id: empresaId, deletedAt: null },
    select: { id: true, esDemo: true, demoUsuarioActivoId: true },
  })
  if (!empresa) {
    throw createHttpError(404, 'La empresa no fue encontrada.')
  }

  const companyAdminRoleIds = await getCompanyAdminRoleIds()
  if (companyAdminRoleIds.length === 0) {
    return []
  }

  const admins = await prisma.usuario.findMany({
    where: {
      empresaId,
      deletedAt: null,
      usuariosRoles: {
        some: {
          rolId: { in: companyAdminRoleIds },
          deletedAt: null,
          activo: true,
        },
      },
    },
    select: {
      id: true,
      username: true,
      email: true,
      nombres: true,
      apellidos: true,
      telefono: true,
      activo: true,
      usuarioSucursales: {
        where: { deletedAt: null, activo: true },
        select: { sucursalId: true },
      },
    },
    orderBy: [{ activo: 'desc' }, { apellidos: 'asc' }, { nombres: 'asc' }],
  })

  const activeBranchIds = await prisma.sucursal.findMany({
    where: { empresaId, deletedAt: null, activo: true },
    select: { id: true },
  })
  const allCompanyBranchIds = activeBranchIds.map((branch) => branch.id)

  return admins.map((admin) => ({
    id: admin.id,
    username: admin.username,
    email: admin.email,
    nombres: admin.nombres,
    apellidos: admin.apellidos,
    telefono: admin.telefono,
    activo: admin.activo,
    demoAccesoActivo: empresa.esDemo && empresa.demoUsuarioActivoId === admin.id,
    sucursalIds: allCompanyBranchIds,
  }))
}

export async function setDemoAccessUser(
  empresaId: string,
  usuarioId: string | null,
  request: FastifyRequest,
): Promise<{ demoUsuarioActivoId: string | null }> {
  await requirePlatformAdmin(request)
  await requirePermission(request, 'empresas.manage')
  await requirePermission(request, 'administradores.manage')
  const actorId = await getPlatformUserId(request)
  const empresa = await prisma.empresa.findFirst({
    where: { id: empresaId, deletedAt: null },
    select: { id: true, esDemo: true, demoUsuarioActivoId: true },
  })
  if (!empresa) throw createHttpError(404, 'La empresa no fue encontrada.')
  if (!empresa.esDemo) throw createHttpError(409, 'El acceso exclusivo solo aplica a la empresa demo.')

  if (usuarioId) {
    const roleIds = await getCompanyAdminRoleIds()
    const user = roleIds.length
      ? await prisma.usuario.findFirst({
          where: {
            id: usuarioId,
            empresaId,
            activo: true,
            deletedAt: null,
            usuariosRoles: { some: { rolId: { in: roleIds }, activo: true, deletedAt: null } },
          },
          select: { id: true },
        })
      : null
    if (!user) throw createHttpError(400, 'Selecciona un administrador activo de la empresa demo.')
  }

  await prisma.$transaction(async (tx) => {
    await tx.empresa.update({
      where: { id: empresaId },
      data: { demoUsuarioActivoId: usuarioId, updatedById: actorId },
    })
    await writeAuditTx(tx, request, {
      userId: actorId,
      action: AccionAuditoria.UPDATE,
      table: 'empresas_demo_acceso',
      recordId: empresaId,
      previousValue: { demoUsuarioActivoId: empresa.demoUsuarioActivoId },
      nextValue: { demoUsuarioActivoId: usuarioId },
    })
  })
  return { demoUsuarioActivoId: usuarioId }
}

export async function listAdministradores(
  request: FastifyRequest,
): Promise<AdministradorListItem[]> {
  await requirePlatformAdmin(request)
  await requirePermission(request, 'administradores.manage')
  await getPlatformUserId(request)

  const companyAdminRoleIds = await getCompanyAdminRoleIds()
  if (companyAdminRoleIds.length === 0) return []

  const admins = await prisma.usuario.findMany({
    where: {
      deletedAt: null,
      empresaId: { not: null },
      usuariosRoles: {
        some: {
          rolId: { in: companyAdminRoleIds },
          deletedAt: null,
          activo: true,
        },
      },
    },
    select: {
      id: true,
      username: true,
      email: true,
      nombres: true,
      apellidos: true,
      telefono: true,
      activo: true,
      createdAt: true,
      empresaId: true,
      empresa: {
        select: {
          id: true,
          razonSocial: true,
          nombreComercial: true,
          numeroDocumento: true,
          tipoEmpresa: {
            select: {
              id: true,
              codigo: true,
              nombre: true,
              color: true,
            },
          },
        },
      },
      usuarioSucursales: {
        where: { deletedAt: null, activo: true },
        select: {
          sucursal: {
            select: {
              id: true,
              codigo: true,
              nombre: true,
              esPrincipal: true,
            },
          },
        },
      },
    },
    orderBy: [{ activo: 'desc' }, { createdAt: 'desc' }, { apellidos: 'asc' }, { nombres: 'asc' }],
  })

  return admins.map((admin) => ({
    id: admin.id,
    username: admin.username,
    email: admin.email,
    nombres: admin.nombres,
    apellidos: admin.apellidos,
    telefono: admin.telefono,
    activo: admin.activo,
    asignadoAt: admin.createdAt ? new Date(admin.createdAt).toISOString() : null,
    empresa: {
      id: admin.empresaId as string,
      razonSocial: admin.empresa?.razonSocial ?? '',
      nombreComercial: admin.empresa?.nombreComercial ?? null,
      numeroDocumento: admin.empresa?.numeroDocumento ?? '',
      color: admin.empresa?.tipoEmpresa?.color ?? null,
      tipoCodigo: admin.empresa?.tipoEmpresa?.codigo ?? '',
      tipoNombre: admin.empresa?.tipoEmpresa?.nombre ?? '',
    },
    sucursales: admin.usuarioSucursales
      .map((entry) => entry.sucursal)
      .filter(Boolean)
      .map((suc) => ({
        id: suc.id,
        codigo: suc.codigo,
        nombre: suc.nombre,
        esPrincipal: suc.esPrincipal,
      })),
  }))
}

export async function createEmpresaAdministrador(
  empresaId: string,
  payload: CreateEmpresaAdminPayload,
  request: FastifyRequest,
): Promise<EmpresaAdminListItem> {
  await requirePlatformAdmin(request)
  await requirePermission(request, 'empresas.manage')
  await requirePermission(request, 'administradores.manage')
  await requirePermission(request, 'usuarios.manage')
  const userId = await getPlatformUserId(request)

  const empresa = await prisma.empresa.findFirst({
    where: { id: empresaId, deletedAt: null },
    select: {
      id: true,
      tipoEmpresa: { select: { id: true, codigo: true } },
    },
  })
  if (!empresa) {
    throw createHttpError(404, 'La empresa no fue encontrada.')
  }

  await assertPlanCapacity(empresaId, 'usuarios')

  const username = payload.username.trim()
  const nombres = payload.nombres.trim()
  const apellidos = payload.apellidos.trim()
  const password = payload.password.trim()

  if (!username) throw createHttpError(400, 'El username del administrador es obligatorio.')
  if (!password || password.length < 8) {
    throw createHttpError(400, 'La contraseña del administrador es obligatoria (mínimo 8 caracteres).')
  }
  if (!nombres) throw createHttpError(400, 'Los nombres del administrador son obligatorios.')
  if (!apellidos) throw createHttpError(400, 'Los apellidos del administrador son obligatorios.')

  const existingUsername = await prisma.usuario.findFirst({
    where: { username, deletedAt: null },
    select: { id: true },
  })
  if (existingUsername) {
    throw createHttpError(409, 'Ya existe un usuario con este nombre de usuario.')
  }

  const email = payload.email?.trim() || null
  if (email) {
    const existingEmail = await prisma.usuario.findFirst({
      where: { email, deletedAt: null },
      select: { id: true },
    })
    if (existingEmail) {
      throw createHttpError(409, 'Ya existe un usuario con este correo.')
    }
  }

  const branches = await prisma.sucursal.findMany({
    where: { empresaId, deletedAt: null },
    select: { id: true, activo: true, esPrincipal: true },
  })

  const onboardingBranchPayload = payload.sucursal ?? null
  const requestedBranchId = payload.sucursalId ?? null

  if (branches.length === 0) {
    if (!onboardingBranchPayload) {
      throw createHttpError(
        409,
        'La empresa no tiene sucursales. Crea la sucursal inicial para poder crear el administrador.',
      )
    }
  } else {
    const selected = requestedBranchId
      ? branches.find((b) => b.id === requestedBranchId)
      : branches.find((branch) => branch.activo && branch.esPrincipal) ?? branches.find((branch) => branch.activo)
    if (!selected) throw createHttpError(409, 'La empresa no tiene sucursales activas. Activa una para crear el administrador.')
    if (!selected) {
      throw createHttpError(400, 'La sucursal seleccionada no es válida para esta empresa.')
    }
    if (!selected.activo) {
      throw createHttpError(400, 'No puedes asignar una sucursal inactiva. Actívala primero.')
    }
  }

  const passwordHash = await hash(password, SALT_ROUNDS)

  const tipoCodigo = (empresa.tipoEmpresa?.codigo ?? '').trim().toUpperCase()
  const isTipoServicioTecnico = tipoCodigo === 'SERVICIO_TECNICO'
  const rolAdminCodigo: AuthRole = isTipoServicioTecnico
    ? 'ADMIN_SERVICIO_TECNICO'
    : tipoCodigo === 'PLATAFORMA'
      ? 'ADMIN_EMPRESA'
      : 'ADMIN_BOTICA'
  const rolAdminNombre = rolAdminCodigo === 'ADMIN_SERVICIO_TECNICO'
    ? 'Administrador Servicio Técnico'
    : rolAdminCodigo === 'ADMIN_BOTICA'
      ? 'Administrador de Botica'
      : 'Administrador Empresa'
  const rolAdminDescripcion = rolAdminCodigo === 'ADMIN_SERVICIO_TECNICO'
    ? 'Administrador de una empresa de servicio técnico'
    : rolAdminCodigo === 'ADMIN_BOTICA'
      ? 'Administrador de una botica o farmacia'
      : 'Administrador de una empresa'

  const created = await prisma.$transaction(async (tx) => {
    const rolAdmin = await ensureRoleByCodigo(
      tx,
      rolAdminCodigo,
      userId,
      rolAdminNombre,
      rolAdminDescripcion,
    )

    let sucursalId: string
    if (branches.length === 0) {
      const codigo = normalizeSucursalCode(onboardingBranchPayload?.codigo ?? '')
      const nombre = onboardingBranchPayload?.nombre?.trim() ?? ''
      if (!codigo) throw createHttpError(400, 'El código de la sucursal es obligatorio.')
      if (!nombre) throw createHttpError(400, 'El nombre de la sucursal es obligatorio.')
      const branch = await tx.sucursal.create({
        data: {
          empresaId,
          codigo,
          nombre,
          direccion: onboardingBranchPayload?.direccion?.trim() || null,
          telefono: onboardingBranchPayload?.telefono?.trim() || null,
          email: onboardingBranchPayload?.email?.trim() || null,
          ubigeo: onboardingBranchPayload?.ubigeo?.trim() || null,
          esPrincipal: true,
          activo: true,
          createdById: userId,
          updatedById: userId,
        },
        select: { id: true },
      })
      sucursalId = branch.id
    } else {
      const defaultBranch = requestedBranchId
        ? branches.find((branch) => branch.id === requestedBranchId)
        : branches.find((branch) => branch.activo && branch.esPrincipal) ?? branches.find((branch) => branch.activo)
      if (!defaultBranch) throw createHttpError(409, 'La empresa no tiene sucursales activas.')
      sucursalId = defaultBranch.id
    }

    const usuario = await tx.usuario.create({
      data: {
        empresaId,
        sucursalId,
        username,
        email,
        passwordHash,
        nombres,
        apellidos,
        tipoDocumento: payload.tipoDocumento,
        numeroDocumento: payload.numeroDocumento?.trim() || null,
        telefono: payload.telefono?.trim() || null,
        activo: payload.activo ?? true,
        createdById: userId,
        updatedById: userId,
      },
      select: {
        id: true,
        username: true,
        email: true,
        nombres: true,
        apellidos: true,
        telefono: true,
        activo: true,
      },
    })

    await tx.usuarioRol.create({
      data: {
        usuarioId: usuario.id,
        rolId: rolAdmin.id,
        activo: true,
        createdById: userId,
        updatedById: userId,
      },
    })

    await tx.usuarioSucursal.create({
      data: {
        usuarioId: usuario.id,
        sucursalId,
        rolId: rolAdmin.id,
        activo: true,
        createdById: userId,
        updatedById: userId,
      },
    })

    await writeAuditTx(tx, request, {
      userId,
      action: AccionAuditoria.INSERT,
      table: 'empresa_administradores',
      recordId: usuario.id,
      nextValue: { empresaId, rol: rolAdminCodigo, sucursalId },
    })

    return { usuario, sucursalId }
  })

  return {
    id: created.usuario.id,
    username: created.usuario.username,
    email: created.usuario.email,
    nombres: created.usuario.nombres,
    apellidos: created.usuario.apellidos,
    telefono: created.usuario.telefono,
    activo: created.usuario.activo,
    demoAccesoActivo: false,
    sucursalIds: branches.length > 0
      ? branches.filter((branch) => branch.activo).map((branch) => branch.id)
      : [created.sucursalId],
  }
}

export async function updateEmpresaAdministrador(
  empresaId: string,
  adminUserId: string,
  payload: UpdateEmpresaAdminPayload,
  request: FastifyRequest,
): Promise<EmpresaAdminListItem> {
  await requirePlatformAdmin(request)
  await requirePermission(request, 'administradores.manage')
  await requirePermission(request, 'usuarios.manage')
  const userId = await getPlatformUserId(request)

  const empresa = await prisma.empresa.findFirst({
    where: { id: empresaId, deletedAt: null },
    select: { id: true },
  })
  if (!empresa) {
    throw createHttpError(404, 'La empresa no fue encontrada.')
  }

  const companyAdminRoleIds = await getCompanyAdminRoleIds()
  if (companyAdminRoleIds.length === 0) throw createHttpError(400, 'No hay roles de administrador de empresa disponibles.')

  const existing = await prisma.usuario.findFirst({
    where: {
      id: adminUserId,
      empresaId,
      deletedAt: null,
      usuariosRoles: {
        some: { rolId: { in: companyAdminRoleIds }, deletedAt: null, activo: true },
      },
    },
    select: {
      id: true,
      email: true,
      username: true,
      activo: true,
      usuarioSucursales: {
        where: { deletedAt: null, activo: true },
        select: { sucursalId: true },
      },
      usuariosRoles: {
        where: { rolId: { in: companyAdminRoleIds }, deletedAt: null, activo: true },
        select: { rolId: true },
        take: 1,
      },
    },
  })
  if (!existing) {
    throw createHttpError(404, 'Administrador no encontrado en la empresa.')
  }

  const nextEmail =
    typeof payload.email === 'string' ? payload.email.trim() || null : undefined
  if (nextEmail && nextEmail !== existing.email) {
    const collision = await prisma.usuario.findFirst({
      where: {
        email: nextEmail,
        deletedAt: null,
        NOT: { id: adminUserId },
      },
      select: { id: true },
    })
    if (collision) {
      throw createHttpError(409, 'Ya existe un usuario con este correo.')
    }
  }

  const passwordUpdate =
    payload.password && payload.password.trim().length >= 8
      ? { passwordHash: await hash(payload.password.trim(), SALT_ROUNDS) }
      : {}

  // Company admins inherit access to every active branch. Ignore legacy branch selections.

  await prisma.$transaction(async (tx) => {
    await tx.usuario.update({
      where: { id: adminUserId },
      data: {
        nombres: payload.nombres?.trim(),
        apellidos: payload.apellidos?.trim(),
        tipoDocumento: payload.tipoDocumento,
        numeroDocumento: typeof payload.numeroDocumento === 'string' ? payload.numeroDocumento.trim() || null : undefined,
        telefono: typeof payload.telefono === 'string' ? payload.telefono.trim() || null : undefined,
        email: nextEmail,
        activo: typeof payload.activo === 'boolean' ? payload.activo : undefined,
        updatedById: userId,
        ...passwordUpdate,
      },
    })

    await writeAuditTx(tx, request, {
      userId,
      action: AccionAuditoria.UPDATE,
      table: 'empresa_administradores',
      recordId: adminUserId,
      previousValue: {
        empresaId,
        activo: existing.activo,
        sucursalIds: existing.usuarioSucursales.map((entry) => entry.sucursalId),
      },
      nextValue: {
        empresaId,
        sucursalIds: existing.usuarioSucursales.map((entry) => entry.sucursalId),
        activo: typeof payload.activo === 'boolean' ? payload.activo : existing.activo,
        email: nextEmail === undefined ? existing.email : nextEmail,
      },
    })
  })

  const updated = await prisma.usuario.findFirstOrThrow({
    where: { id: adminUserId, empresaId, deletedAt: null },
    select: {
      id: true,
      username: true,
      email: true,
      nombres: true,
      apellidos: true,
      telefono: true,
      activo: true,
      usuarioSucursales: {
        where: { deletedAt: null, activo: true },
        select: { sucursalId: true },
      },
    },
  })

  const activeCompanyBranches = await prisma.sucursal.findMany({
    where: { empresaId, deletedAt: null, activo: true },
    select: { id: true },
  })

  return {
    id: updated.id,
    username: updated.username,
    email: updated.email,
    nombres: updated.nombres,
    apellidos: updated.apellidos,
    telefono: updated.telefono,
    activo: updated.activo,
    demoAccesoActivo: false,
    sucursalIds: activeCompanyBranches.map((branch) => branch.id),
  }
}

export async function toggleEmpresaAdministradorStatus(
  empresaId: string,
  adminUserId: string,
  request: FastifyRequest,
): Promise<EmpresaAdminListItem> {
  await requirePlatformAdmin(request)
  await requirePermission(request, 'administradores.manage')
  await requirePermission(request, 'usuarios.manage')
  await getPlatformUserId(request)

  const companyAdminRoleIds = await getCompanyAdminRoleIds()
  if (companyAdminRoleIds.length === 0) throw createHttpError(400, 'No hay roles de administrador de empresa disponibles.')

  const existing = await prisma.usuario.findFirst({
    where: {
      id: adminUserId,
      empresaId,
      deletedAt: null,
      usuariosRoles: {
        some: { rolId: { in: companyAdminRoleIds }, deletedAt: null, activo: true },
      },
    },
    select: {
      id: true,
      activo: true,
    },
  })
  if (!existing) {
    throw createHttpError(404, 'Administrador no encontrado en la empresa.')
  }

  return updateEmpresaAdministrador(
    empresaId,
    adminUserId,
    { activo: !existing.activo },
    request,
  )
}
