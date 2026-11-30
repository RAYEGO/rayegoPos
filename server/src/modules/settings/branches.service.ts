import { AccionAuditoria, Prisma } from '@prisma/client'
import type { FastifyRequest } from 'fastify'
import { prisma } from '../../lib/prisma.js'
import { requireBranchAuthContext, requirePermission } from '../../lib/auth.js'

type BranchListItem = {
  id: string
  nombre: string
  codigo: string
  direccion: string | null
  ubigeo: string | null
  departamento: string | null
  provincia: string | null
  distrito: string | null
  codigoLocalSunat: string
  telefono: string | null
  email: string | null
  activo: boolean
}

type BranchDetail = BranchListItem

type CreateBranchPayload = {
  nombre: string
  codigo: string
  direccion?: string | null
  ubigeo?: string | null
  departamento?: string | null
  provincia?: string | null
  distrito?: string | null
  codigoLocalSunat?: string
  telefono?: string | null
  email?: string | null
  activo?: boolean
}

type UpdateBranchPayload = {
  nombre?: string
  direccion?: string | null
  ubigeo?: string | null
  departamento?: string | null
  provincia?: string | null
  distrito?: string | null
  codigoLocalSunat?: string
  telefono?: string | null
  email?: string | null
  activo?: boolean
}

function createHttpError(statusCode: number, message: string) {
  const error = new Error(message) as Error & { statusCode: number }
  error.statusCode = statusCode
  return error
}

async function writeAudit(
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
  try {
    await prisma.auditoria.create({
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
  } catch {
    // auditoría no debe romper el flujo operativo principal
  }
}

export async function listBranchesForCompany(request: FastifyRequest): Promise<BranchListItem[]> {
  await requirePermission(request, 'configuracion.read')
  const { companyId } = await requireBranchAuthContext(request)
  return prisma.sucursal.findMany({
    where: {
      empresaId: companyId,
      deletedAt: null,
    },
    select: {
      id: true,
      nombre: true,
      codigo: true,
      direccion: true,
      ubigeo: true,
      departamento: true,
      provincia: true,
      distrito: true,
      codigoLocalSunat: true,
      telefono: true,
      email: true,
      activo: true,
    },
    orderBy: [
      { activo: 'desc' },
      { codigo: 'asc' },
      { nombre: 'asc' },
    ],
  })
}

export async function getBranchDetail(
  branchId: string,
  request: FastifyRequest,
): Promise<BranchDetail> {
  await requirePermission(request, 'configuracion.read')
  const { companyId } = await requireBranchAuthContext(request)
  const branch = await prisma.sucursal.findFirst({
    where: {
      id: branchId,
      empresaId: companyId,
      deletedAt: null,
    },
    select: {
      id: true,
      nombre: true,
      codigo: true,
      direccion: true,
      ubigeo: true,
      departamento: true,
      provincia: true,
      distrito: true,
      codigoLocalSunat: true,
      telefono: true,
      email: true,
      activo: true,
    },
  })

  if (!branch) {
    throw createHttpError(404, 'La sucursal no fue encontrada.')
  }
  return branch
}

export async function createBranch(
  _payload: CreateBranchPayload,
  request: FastifyRequest,
): Promise<BranchDetail> {
  await requirePermission(request, 'configuracion.read')
  throw createHttpError(403, 'Solo el administrador POS puede crear sucursales.')
}

export async function updateBranch(
  branchId: string,
  payload: UpdateBranchPayload,
  request: FastifyRequest,
): Promise<BranchDetail> {
  const auth = await requirePermission(request, 'configuracion.read')
  if (!auth.roles.some((role) => ['ADMIN_BOTICA', 'ADMIN_EMPRESA', 'ADMIN', 'ADMIN_SERVICIO_TECNICO'].includes(role))) {
    throw createHttpError(403, 'Solo el administrador de la empresa puede editar los datos de la sucursal.')
  }
  if (payload.activo !== undefined) {
    throw createHttpError(403, 'El estado de la sucursal solo puede gestionarlo el administrador POS.')
  }
  const { companyId, userId } = await requireBranchAuthContext(request)

  const existing = await prisma.sucursal.findFirst({
    where: {
      id: branchId,
      empresaId: companyId,
      deletedAt: null,
    },
    select: {
      id: true,
      nombre: true,
      codigo: true,
      direccion: true,
      ubigeo: true,
      departamento: true,
      provincia: true,
      distrito: true,
      codigoLocalSunat: true,
      telefono: true,
      email: true,
      activo: true,
    },
  })

  if (!existing) {
    throw createHttpError(404, 'La sucursal no fue encontrada.')
  }

  const next: Record<string, unknown> = {
    updatedById: userId,
  }

  if (Object.prototype.hasOwnProperty.call(payload, 'nombre') && payload.nombre !== undefined) {
    const nombre = payload.nombre.trim()
    if (!nombre) {
      throw createHttpError(400, 'El nombre de la sucursal es obligatorio.')
    }
    next.nombre = nombre
  }

  if (Object.prototype.hasOwnProperty.call(payload, 'direccion')) {
    next.direccion = payload.direccion?.trim() || null
  }
  for (const field of ['ubigeo', 'departamento', 'provincia', 'distrito'] as const) {
    if (Object.prototype.hasOwnProperty.call(payload, field)) next[field] = payload[field]?.trim() || null
  }
  if (Object.prototype.hasOwnProperty.call(payload, 'codigoLocalSunat')) {
    next.codigoLocalSunat = payload.codigoLocalSunat?.trim() || '0000'
  }
  if (Object.prototype.hasOwnProperty.call(payload, 'telefono')) {
    next.telefono = payload.telefono?.trim() || null
  }
  if (Object.prototype.hasOwnProperty.call(payload, 'email')) {
    next.email = payload.email?.trim() || null
  }
  if (typeof payload.activo === 'boolean') {
    next.activo = payload.activo
  }

  if (Object.keys(next).filter((k) => k !== 'updatedById').length === 0) {
    return existing
  }

  const updated = await prisma.sucursal.update({
    where: { id: existing.id },
    data: next,
    select: {
      id: true,
      nombre: true,
      codigo: true,
      direccion: true,
      ubigeo: true,
      departamento: true,
      provincia: true,
      distrito: true,
      codigoLocalSunat: true,
      telefono: true,
      email: true,
      activo: true,
    },
  })

  await writeAudit(request, {
    userId,
    action: AccionAuditoria.UPDATE,
    table: 'sucursales',
    recordId: updated.id,
    previousValue: existing,
    nextValue: updated,
  })

  return updated
}

export async function toggleBranchStatus(
  _branchId: string,
  request: FastifyRequest,
): Promise<BranchDetail> {
  await requirePermission(request, 'configuracion.read')
  throw createHttpError(403, 'El estado de la sucursal solo puede gestionarlo el administrador POS.')
}
