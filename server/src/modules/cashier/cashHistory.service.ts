import type { FastifyRequest } from 'fastify'
import type { Prisma } from '@prisma/client'
import { prisma } from '../../lib/prisma.js'
import { requireBranchAuthContext, requireCanCloseCashDrawer, requirePermission } from '../../lib/auth.js'
import { cashRegisterAdministrationAccess } from '../../shared/cashRegisterAdministration.js'

export async function getCashHistory(request: FastifyRequest, filters: {
  page: number; search?: string; branchId?: string; registerId?: string; from?: string; to?: string
}) {
  await requirePermission(request, 'caja.read')
  await requireCanCloseCashDrawer(request)
  const ctx = await requireBranchAuthContext(request)
  const admin = cashRegisterAdministrationAccess(ctx.roles, ctx.companyTypeCode).canManage
  if (!admin && filters.branchId && filters.branchId !== ctx.branchId) {
    throw Object.assign(new Error('Solo puedes consultar el historial de tu sucursal.'), { statusCode: 403 })
  }
  if (filters.from && filters.to && filters.from > filters.to) {
    throw Object.assign(new Error('La fecha inicial no puede ser posterior a la final.'), { statusCode: 400 })
  }
  const branchId = admin ? filters.branchId : ctx.branchId
  const registerWhere: Prisma.CajaWhereInput = {
    deletedAt: null, sucursal: { empresaId: ctx.companyId },
    ...(branchId ? { sucursalId: branchId } : {}),
  }
  const until = filters.to ? new Date(`${filters.to}T00:00:00-05:00`) : null
  if (until) until.setUTCDate(until.getUTCDate() + 1)
  const search = filters.search?.trim()
  const where: Prisma.CierreCajaWhereInput = {
    deletedAt: null,
    aperturaCaja: {
      deletedAt: null, estado: 'CERRADA',
      caja: {
        ...registerWhere,
        ...(filters.registerId ? { id: filters.registerId } : {}),
        ...(search ? { OR: [
          { nombre: { contains: search, mode: 'insensitive' } },
          { codigo: { contains: search, mode: 'insensitive' } },
          { sucursal: { nombre: { contains: search, mode: 'insensitive' } } },
        ] } : {}),
      },
    },
    ...(filters.from || until ? { fechaCierre: {
      ...(filters.from ? { gte: new Date(`${filters.from}T00:00:00-05:00`) } : {}),
      ...(until ? { lt: until } : {}),
    } } : {}),
  }
  const [rows, total, registers] = await prisma.$transaction([
    prisma.cierreCaja.findMany({
      where, orderBy: [{ fechaCierre: 'desc' }, { id: 'desc' }], skip: (filters.page - 1) * 20, take: 20,
      include: {
        usuario: { select: { nombres: true, apellidos: true } },
        aperturaCaja: { include: {
          usuario: { select: { nombres: true, apellidos: true } },
          caja: { include: { sucursal: { select: { id: true, nombre: true } } } },
        } },
      },
    }),
    prisma.cierreCaja.count({ where }),
    prisma.caja.findMany({ where: registerWhere, select: { id: true, nombre: true, codigo: true }, orderBy: { codigo: 'asc' } }),
  ])
  return {
    total, totalPages: Math.max(1, Math.ceil(total / 20)), registers,
    items: rows.map((row) => ({
      id: row.id, name: row.aperturaCaja.caja.nombre, code: row.aperturaCaja.caja.codigo,
      branchId: row.aperturaCaja.caja.sucursal.id, branchName: row.aperturaCaja.caja.sucursal.nombre,
      openedAt: row.aperturaCaja.fechaApertura.toISOString(), closedAt: row.fechaCierre.toISOString(),
      openedBy: `${row.aperturaCaja.usuario.nombres} ${row.aperturaCaja.usuario.apellidos}`.trim(),
      closedBy: `${row.usuario.nombres} ${row.usuario.apellidos}`.trim(),
      expected: Number(row.montoSistemaEfectivo), counted: Number(row.montoDeclaradoEfectivo),
      difference: Number(row.diferenciaEfectivo), observations: row.observaciones,
    })),
  }
}
