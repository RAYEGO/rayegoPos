import type { FastifyRequest } from 'fastify'
import { Prisma, TipoMovimientoInventario, OrigenMovimientoInventario } from '@prisma/client'
import { prisma } from '../../lib/prisma.js'
import { resolveReportPeriod } from '../../lib/reportPeriod.js'
import { resolveInventoryScope } from './inventoryScope.js'

export type InventoryMovementsFilters = {
  branchId?: string; from?: string; to?: string; userId?: string; productId?: string; search?: string
  type?: TipoMovimientoInventario | 'INVENTARIO_INICIAL'; page?: number; pageSize?: number
}

export async function getInventoryMovements(filters: InventoryMovementsFilters, request: FastifyRequest) {
  const { branchId, companyId } = await resolveInventoryScope(request, filters.branchId)
  const scope = { deletedAt: null, sucursalId: branchId, sucursal: { empresaId: companyId, deletedAt: null } }
  const from = filters.from ? resolveReportPeriod({ from: filters.from, to: filters.from }).from : undefined
  const to = filters.to ? resolveReportPeriod({ from: filters.to, to: filters.to }).to : undefined
  if (from && to && from > to) throw Object.assign(new Error('La fecha inicial no puede ser posterior a la final.'), { statusCode: 400 })
  const actorWhere: Prisma.UsuarioWhereInput = {
    empresaId: companyId,
    ...(branchId ? { OR: [{ sucursalId: branchId }, { usuarioSucursales: { some: { sucursalId: branchId, deletedAt: null } } },
      { movimientosInventarioCreados: { some: scope } }] } : {}),
  }
  if (filters.userId && !await prisma.usuario.findFirst({ where: { ...actorWhere, id: filters.userId }, select: { id: true } })) {
    throw Object.assign(new Error('El responsable no corresponde a la sucursal consultada.'), { statusCode: 403 })
  }
  if (filters.productId && !await prisma.producto.findFirst({ where: { id: filters.productId, empresaId: companyId }, select: { id: true } })) {
    throw Object.assign(new Error('El producto no pertenece a tu empresa.'), { statusCode: 403 })
  }
  const search = filters.search?.trim()
  const where: Prisma.MovimientoInventarioWhereInput = {
    ...scope,
    ...(from || to ? { fechaMovimiento: { gte: from, lte: to } } : {}),
    ...(filters.userId ? { createdById: filters.userId } : {}),
    ...(filters.productId ? { productoId: filters.productId } : {}),
    ...(filters.type === 'INVENTARIO_INICIAL' ? { origen: OrigenMovimientoInventario.INVENTARIO_INICIAL } : filters.type ? { tipo: filters.type } : {}),
    ...(search ? { OR: [
      { referencia: { contains: search, mode: 'insensitive' } }, { observaciones: { contains: search, mode: 'insensitive' } },
      { producto: { nombre: { contains: search, mode: 'insensitive' } } }, { producto: { sku: { contains: search, mode: 'insensitive' } } },
      { lote: { numeroLote: { contains: search, mode: 'insensitive' } } },
    ] } : {}),
  }
  const pageSize = Math.min(100, Math.max(1, filters.pageSize ?? 25))
  return prisma.$transaction(async (tx) => {
    const total = await tx.movimientoInventario.count({ where })
    const pages = Math.max(1, Math.ceil(total / pageSize))
    const page = Math.min(pages, Math.max(1, filters.page ?? 1))
    const [movements, users, products] = await Promise.all([
      tx.movimientoInventario.findMany({ where, skip: (page - 1) * pageSize, take: pageSize,
        orderBy: [{ fechaMovimiento: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
        include: { sucursal: { select: { nombre: true } }, producto: { select: { nombre: true, sku: true } },
          lote: { select: { numeroLote: true } }, createdBy: { select: { nombres: true, apellidos: true } } },
      }),
      tx.usuario.findMany({ where: actorWhere, select: { id: true, nombres: true, apellidos: true }, orderBy: { nombres: 'asc' } }),
      tx.producto.findMany({ where: { empresaId: companyId, MovimientoInventario: { some: scope } }, select: { id: true, nombre: true, sku: true }, orderBy: { nombre: 'asc' } }),
    ])
    return {
      movements: movements.map((movement) => ({ id: movement.id, createdAt: movement.fechaMovimiento.toISOString(),
        type: movement.tipo, origin: movement.origen, productName: movement.producto.nombre, sku: movement.producto.sku,
        branchName: movement.sucursal.nombre, lotCode: movement.lote?.numeroLote ?? 'Sin lote', quantity: Number(movement.cantidad),
        stockAfter: Number(movement.stockResultante), unitCost: Number(movement.costoUnitario), reference: movement.referencia,
        observations: movement.observaciones, actorName: movement.createdBy ? `${movement.createdBy.nombres} ${movement.createdBy.apellidos ?? ''}`.trim() : 'Sistema',
      })),
      pagination: { total, page, pages, pageSize },
      options: { users: users.map((user) => ({ id: user.id, name: `${user.nombres} ${user.apellidos ?? ''}`.trim() })),
        products: products.map((product) => ({ id: product.id, name: product.nombre, sku: product.sku })) },
    }
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead })
}
