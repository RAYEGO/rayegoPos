import type { FastifyRequest } from 'fastify'
import { prisma } from '../../lib/prisma.js'
import { requireBranchAuthContext, requirePermission } from '../../lib/auth.js'
import { resolveReportPeriod } from '../../lib/reportPeriod.js'
import { canViewCompanyReports } from '../../shared/reportAccess.js'
import type { ReportWorkspaceFilters, ReportFilterOptions } from '../../shared/reportWorkspace.js'

const denied = (message: string) => Object.assign(new Error(message), { statusCode: 403 })

export async function getWorkspaceContext(request: FastifyRequest, filters: Omit<ReportWorkspaceFilters, 'section'>) {
  await requirePermission(request, 'reportes.read')
  const ctx = await requireBranchAuthContext(request)
  const admin = canViewCompanyReports(ctx.roles)
  const branchId = admin ? filters.branchId : ctx.branchId
  if (!admin && filters.branchId && filters.branchId !== ctx.branchId) throw denied('Solo puedes consultar tu sucursal.')
  const period = resolveReportPeriod(filters)
  const branchWhere = { empresaId: ctx.companyId, ...(branchId ? { id: branchId } : {}) }
  if (branchId && !await prisma.sucursal.findFirst({ where: branchWhere, select: { id: true } })) {
    throw denied('La sucursal no pertenece a tu empresa.')
  }
  if (filters.userId && !await prisma.usuario.findFirst({
    where: { id: filters.userId, empresaId: ctx.companyId }, select: { id: true },
  })) throw denied('El usuario no pertenece a tu empresa.')
  const turnScope = {
    deletedAt: null,
    aperturaCaja: { deletedAt: null, caja: { sucursal: { empresaId: ctx.companyId }, ...(branchId ? { sucursalId: branchId } : {}) } },
    ...(filters.userId ? { usuarioId: filters.userId } : {}),
    fechaInicio: { lte: period.to }, OR: [{ fechaFin: null }, { fechaFin: { gte: period.from } }],
  }
  if (filters.turnId && !await prisma.turnoCaja.findFirst({ where: { ...turnScope, id: filters.turnId }, select: { id: true } })) {
    throw denied('El turno no corresponde a la sucursal, usuario o fechas seleccionadas.')
  }
  return { ...ctx, admin, branchId, ...period, turnScope, userId: filters.userId, turnId: filters.turnId }
}

export async function getWorkspaceFilterOptions(request: FastifyRequest, filters: Omit<ReportWorkspaceFilters, 'section'>): Promise<ReportFilterOptions> {
  const ctx = await getWorkspaceContext(request, filters)
  const [branches, users, turns] = await Promise.all([
    prisma.sucursal.findMany({ where: { empresaId: ctx.companyId, deletedAt: null, ...(ctx.admin ? {} : { id: ctx.branchId }) }, select: { id: true, nombre: true, codigo: true }, orderBy: { nombre: 'asc' } }),
    prisma.usuario.findMany({
      where: { empresaId: ctx.companyId, ...(ctx.branchId ? { OR: [
        { sucursalId: ctx.branchId }, { usuarioSucursales: { some: { sucursalId: ctx.branchId, deletedAt: null } } },
        { turnosCaja: { some: { aperturaCaja: { caja: { sucursalId: ctx.branchId } } } } },
      ] } : {}) }, select: { id: true, nombres: true, apellidos: true }, orderBy: { nombres: 'asc' },
    }),
    prisma.turnoCaja.findMany({ where: ctx.turnScope, orderBy: { fechaInicio: 'desc' }, take: 501,
      select: { id: true, usuarioId: true, estado: true, fechaInicio: true, fechaFin: true,
        usuario: { select: { nombres: true, apellidos: true } },
        aperturaCaja: { select: { caja: { select: { codigo: true, nombre: true, sucursal: { select: { nombre: true } } } } } },
      },
    }),
  ])
  return {
    canConsolidate: ctx.admin,
    branches: branches.map((branch) => ({ id: branch.id, name: branch.nombre, code: branch.codigo })),
    users: users.map((user) => ({ id: user.id, name: `${user.nombres} ${user.apellidos ?? ''}`.trim() })),
    turns: turns.slice(0, 500).map((turn) => ({ id: turn.id, userId: turn.usuarioId,
      userName: `${turn.usuario.nombres} ${turn.usuario.apellidos ?? ''}`.trim(),
      branchName: turn.aperturaCaja.caja.sucursal.nombre, cashRegister: `${turn.aperturaCaja.caja.nombre} · ${turn.aperturaCaja.caja.codigo}`,
      startedAt: turn.fechaInicio.toISOString(), endedAt: turn.fechaFin?.toISOString() ?? null, status: turn.estado,
    })), turnsLimited: turns.length > 500,
  }
}
