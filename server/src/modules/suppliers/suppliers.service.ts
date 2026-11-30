import { EstadoCompra, EstadoCompraLogistico, Prisma, TipoDocumentoIdentidad, TipoPersona } from '@prisma/client'
import type { FastifyRequest } from 'fastify'
import { getSupplierDocumentError, isSupplierDocumentAllowed } from '../../shared/supplierIdentity.js'
import { prisma } from '../../lib/prisma.js'
import { requireBranchAuthContext, requirePermission } from '../../lib/auth.js'
import { getDateKeyInTimeZone } from '../../lib/timeZoneDate.js'
import { resolveReportPeriod } from '../../lib/reportPeriod.js'
import { canViewCompanyReports } from '../../shared/reportAccess.js'
import { buildPurchaseCodeMap } from '../purchases/purchases.service.js'

function createHttpError(statusCode: number, message: string) {
  const error = new Error(message) as Error & { statusCode: number }
  error.statusCode = statusCode
  return error
}

function toOptionalString(value?: string | null) {
  const normalized = value?.trim()
  return normalized ? normalized : undefined
}

const supplierInclude = {
  createdBy: {
    select: {
      nombres: true,
      apellidos: true,
    },
  },
  updatedBy: {
    select: {
      nombres: true,
      apellidos: true,
    },
  },
} satisfies Prisma.ProveedorInclude

type SupplierWithRelations = Prisma.ProveedorGetPayload<{ include: typeof supplierInclude }>

type CreateSupplierPayload = {
  tipoPersona?: TipoPersona
  tipoDocumento?: TipoDocumentoIdentidad
  numeroDocumento: string
  razonSocial: string
  nombreComercial?: string
  contactoNombre?: string
  contactoTelefono?: string
  email?: string
  direccion?: string
  ubigeo?: string
  observaciones?: string
}

type UpdateSupplierPayload = Partial<CreateSupplierPayload> & { activo?: boolean }

type GetSuppliersFilters = {
  search?: string
  status?: 'activo' | 'inactivo'
}

function mapSupplier(supplier: SupplierWithRelations) {
  return {
    id: supplier.id,
    tipoPersona: supplier.tipoPersona,
    tipoDocumento: supplier.tipoDocumento,
    numeroDocumento: supplier.numeroDocumento,
    razonSocial: supplier.razonSocial,
    nombreComercial: supplier.nombreComercial,
    contactoNombre: supplier.contactoNombre,
    contactoTelefono: supplier.contactoTelefono,
    email: supplier.email,
    direccion: supplier.direccion,
    ubigeo: supplier.ubigeo,
    activo: supplier.activo,
    observaciones: supplier.observaciones,
    createdAt: supplier.createdAt.toISOString(),
    updatedAt: supplier.updatedAt.toISOString(),
    createdByName: supplier.createdBy
      ? `${supplier.createdBy.nombres} ${supplier.createdBy.apellidos}`.trim()
      : null,
    updatedByName: supplier.updatedBy
      ? `${supplier.updatedBy.nombres} ${supplier.updatedBy.apellidos}`.trim()
      : null,
  }
}

export async function getSuppliersDashboard(
  filters: GetSuppliersFilters = {},
  request: FastifyRequest,
) {
  const { companyId } = await requireBranchAuthContext(request)
  const search = filters.search?.trim().toLowerCase()
  const isActive =
    filters.status === 'activo' ? true : filters.status === 'inactivo' ? false : undefined

  const where: Prisma.ProveedorWhereInput = {
    deletedAt: null,
    empresaId: companyId,
    ...(isActive !== undefined ? { activo: isActive } : {}),
  }

  const suppliers = await prisma.proveedor.findMany({
    where,
    include: supplierInclude,
    orderBy: [{ razonSocial: 'asc' }, { createdAt: 'desc' }],
  })

  const filteredSuppliers = search
    ? suppliers.filter((supplier) =>
        [
          supplier.razonSocial,
          supplier.nombreComercial,
          supplier.numeroDocumento,
          supplier.contactoNombre,
          supplier.email,
          supplier.contactoTelefono,
        ]
          .join(' ')
          .toLowerCase()
          .includes(search)
      )
    : suppliers

  const mappedSuppliers = filteredSuppliers.map(mapSupplier)

  const totalSuppliers = mappedSuppliers.length
  const activeSuppliers = mappedSuppliers.filter((s) => s.activo).length
  const inactiveSuppliers = mappedSuppliers.filter((s) => !s.activo).length

  return {
    summary: {
      totalSuppliers,
      activeSuppliers,
      inactiveSuppliers,
    },
    suppliers: mappedSuppliers,
    options: {
      tiposPersona: Object.values(TipoPersona),
      tiposDocumento: Object.values(TipoDocumentoIdentidad),
    },
  }
}

export async function getSupplierFollowUp(request: FastifyRequest) {
  await requirePermission(request, 'compras.read')
  const ctx = await requireBranchAuthContext(request)
  const companyId = ctx.companyId
  if (!companyId) throw createHttpError(409, 'No hay una empresa activa en la sesión.')

  const canViewAllBranches = canViewCompanyReports(ctx.roles)
  const todayKey = getDateKeyInTimeZone(new Date())
  const { to: todayEnd } = resolveReportPeriod({ from: todayKey, to: todayKey })
  const purchases = await prisma.compra.findMany({
    where: {
      deletedAt: null,
      sucursal: { empresaId: companyId, deletedAt: null },
      proveedorId: { not: null },
      estado: { notIn: [EstadoCompra.BORRADOR, EstadoCompra.ANULADA] },
      OR: [
        {
          fechaRecepcion: { not: null, lte: todayEnd },
          estadoLogistico: { notIn: [EstadoCompraLogistico.RECEPCION_COMPLETA, EstadoCompraLogistico.CANCELADA] },
        },
        { estadoLogistico: EstadoCompraLogistico.RECEPCION_PARCIAL },
      ],
      ...(!canViewAllBranches ? { sucursalId: ctx.branchId } : {}),
    },
    select: {
      id: true,
      proveedorId: true,
      proveedor: { select: { razonSocial: true } },
      sucursalId: true,
      sucursal: { select: { nombre: true } },
      fechaRecepcion: true,
      estadoLogistico: true,
    },
    orderBy: [{ fechaRecepcion: 'asc' }, { createdAt: 'asc' }],
    take: 200,
  })
  const purchaseCodes = await buildPurchaseCodeMap()
  const items = purchases.flatMap((purchase) => {
    if (!purchase.fechaRecepcion || !purchase.proveedorId) return []
    const expectedAt = getDateKeyInTimeZone(purchase.fechaRecepcion)
    const daysUntilExpected = Math.floor(
      (Date.parse(`${expectedAt}T00:00:00Z`) - Date.parse(`${todayKey}T00:00:00Z`)) / 86_400_000,
    )
    const daysOverdue = Math.max(0, -daysUntilExpected)
    return [{
      id: purchase.id,
      purchaseCode: purchaseCodes.get(purchase.id) ?? `CMP-${purchase.id.slice(0, 6).toUpperCase()}`,
      supplierId: purchase.proveedorId,
      supplierName: purchase.proveedor?.razonSocial ?? 'Proveedor registrado',
      branchId: purchase.sucursalId,
      branchName: purchase.sucursal.nombre,
      expectedAt,
      daysOverdue,
      daysUntilExpected,
      logisticsStatus: purchase.estadoLogistico,
      kind: purchase.estadoLogistico === EstadoCompraLogistico.RECEPCION_PARCIAL
        ? 'RECEPCION_PARCIAL' as const
        : 'PENDIENTE_RECEPCION' as const,
    }]
  })

  return {
    summary: {
      overdue: items.filter((item) => item.daysOverdue > 0).length,
      dueToday: items.filter((item) => item.daysUntilExpected === 0).length,
      partial: items.filter((item) => item.kind === 'RECEPCION_PARCIAL').length,
    },
    items,
  }
}

export async function createSupplier(payload: CreateSupplierPayload, request: FastifyRequest) {
  await requirePermission(request, 'proveedores.manage')
  const { userId, companyId } = await requireBranchAuthContext(request)

  if (!payload.razonSocial.trim()) {
    throw createHttpError(400, 'La razón social es obligatoria.')
  }
  if (!payload.numeroDocumento.trim()) {
    throw createHttpError(400, 'El número de documento es obligatorio.')
  }
  if (!isSupplierDocumentAllowed(
    payload.tipoPersona ?? TipoPersona.JURIDICA,
    payload.tipoDocumento ?? TipoDocumentoIdentidad.RUC,
  )) {
    throw createHttpError(400, 'Una persona jurídica debe identificarse con RUC.')
  }

  const documentError = getSupplierDocumentError(
    payload.tipoDocumento ?? TipoDocumentoIdentidad.RUC,
    payload.numeroDocumento,
  )
  if (documentError) throw createHttpError(400, documentError)

  const existingSupplier = await prisma.proveedor.findFirst({
    where: {
      empresaId: companyId,
      numeroDocumento: payload.numeroDocumento.trim(),
      deletedAt: null,
    },
  })
  if (existingSupplier) {
    throw createHttpError(409, 'Ya existe un proveedor con ese número de documento.')
  }

  const supplier = await prisma.proveedor.create({
    data: {
      empresaId: companyId,
      tipoPersona: payload.tipoPersona ?? TipoPersona.JURIDICA,
      tipoDocumento: payload.tipoDocumento ?? TipoDocumentoIdentidad.RUC,
      numeroDocumento: payload.numeroDocumento.trim(),
      razonSocial: payload.razonSocial.trim(),
      nombreComercial: toOptionalString(payload.nombreComercial),
      contactoNombre: toOptionalString(payload.contactoNombre),
      contactoTelefono: toOptionalString(payload.contactoTelefono),
      email: toOptionalString(payload.email),
      direccion: toOptionalString(payload.direccion),
      ubigeo: toOptionalString(payload.ubigeo),
      observaciones: toOptionalString(payload.observaciones),
      activo: true,
      createdById: userId,
      updatedById: userId,
    },
    include: supplierInclude,
  })

  return {
    item: mapSupplier(supplier),
  }
}

export async function updateSupplier(
  supplierId: string,
  payload: UpdateSupplierPayload,
  request: FastifyRequest,
) {
  await requirePermission(request, 'proveedores.manage')
  const { userId, companyId } = await requireBranchAuthContext(request)

  const existingSupplier = await prisma.proveedor.findFirst({
    where: {
      id: supplierId,
      deletedAt: null,
      empresaId: companyId,
    },
  })

  if (!existingSupplier) {
    throw createHttpError(404, 'El proveedor no fue encontrado.')
  }
  const changesIdentity = payload.tipoPersona !== undefined ||
    payload.tipoDocumento !== undefined || payload.numeroDocumento !== undefined
  if (changesIdentity &&
      !isSupplierDocumentAllowed(
        payload.tipoPersona ?? existingSupplier.tipoPersona,
        payload.tipoDocumento ?? existingSupplier.tipoDocumento,
      )) {
    throw createHttpError(400, 'Una persona jurídica debe identificarse con RUC.')
  }

  if (changesIdentity) {
    const documentError = getSupplierDocumentError(
      payload.tipoDocumento ?? existingSupplier.tipoDocumento,
      payload.numeroDocumento ?? existingSupplier.numeroDocumento,
    )
    if (documentError) throw createHttpError(400, documentError)
  }

  if (payload.razonSocial !== undefined && !payload.razonSocial.trim()) {
    throw createHttpError(400, 'La razón social es obligatoria.')
  }

  if (payload.numeroDocumento !== undefined && !payload.numeroDocumento.trim()) {
    throw createHttpError(400, 'El número de documento es obligatorio.')
  }

  if (
    payload.numeroDocumento &&
    payload.numeroDocumento.trim() !== existingSupplier.numeroDocumento
  ) {
    const duplicateSupplier = await prisma.proveedor.findFirst({
      where: {
        empresaId: companyId,
        numeroDocumento: payload.numeroDocumento.trim(),
        deletedAt: null,
      },
    })
    if (duplicateSupplier && duplicateSupplier.id !== supplierId) {
      throw createHttpError(
        409,
        'Ya existe otro proveedor con ese número de documento.',
      )
    }
  }

  const updateData: Prisma.ProveedorUncheckedUpdateInput = {
    ...(payload.tipoPersona !== undefined ? { tipoPersona: payload.tipoPersona } : {}),
    ...(payload.tipoDocumento !== undefined ? { tipoDocumento: payload.tipoDocumento } : {}),
    ...(payload.numeroDocumento !== undefined
      ? { numeroDocumento: payload.numeroDocumento.trim() }
      : {}),
    ...(payload.razonSocial !== undefined ? { razonSocial: payload.razonSocial.trim() } : {}),
    ...(payload.nombreComercial !== undefined
      ? { nombreComercial: toOptionalString(payload.nombreComercial) }
      : {}),
    ...(payload.contactoNombre !== undefined
      ? { contactoNombre: toOptionalString(payload.contactoNombre) }
      : {}),
    ...(payload.contactoTelefono !== undefined
      ? { contactoTelefono: toOptionalString(payload.contactoTelefono) }
      : {}),
    ...(payload.email !== undefined ? { email: toOptionalString(payload.email) } : {}),
    ...(payload.direccion !== undefined
      ? { direccion: toOptionalString(payload.direccion) }
      : {}),
    ...(payload.ubigeo !== undefined ? { ubigeo: toOptionalString(payload.ubigeo) } : {}),
    ...(payload.observaciones !== undefined
      ? { observaciones: toOptionalString(payload.observaciones) }
      : {}),
    ...(payload.activo !== undefined ? { activo: payload.activo } : {}),
    updatedById: userId,
  }

  const updatedSupplier = await prisma.proveedor.update({
    where: { id: supplierId },
    data: updateData,
    include: supplierInclude,
  })

  return { item: mapSupplier(updatedSupplier) }
}

export async function deleteSupplier(supplierId: string, request: FastifyRequest) {
  await requirePermission(request, 'proveedores.manage')
  const { userId, companyId } = await requireBranchAuthContext(request)

  const supplier = await prisma.proveedor.findFirst({
    where: { id: supplierId, deletedAt: null, empresaId: companyId },
  })

  if (!supplier) {
    throw createHttpError(404, 'El proveedor no fue encontrado.')
  }

  await prisma.proveedor.update({
    where: { id: supplierId },
    data: {
      deletedAt: new Date(),
      activo: false,
      updatedById: userId,
    },
  })

  return { success: true }
}
