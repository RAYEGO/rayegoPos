import type { FastifyRequest } from 'fastify'
import { prisma } from '../../lib/prisma.js'
import { requireBranchAuthContext, requirePermission } from '../../lib/auth.js'
import { canViewCompanyInventory } from '../../shared/inventoryAccess.js'

export async function resolveInventoryScope(request: FastifyRequest, requestedBranch?: string) {
  await requirePermission(request, 'inventario.read')
  const ctx = await requireBranchAuthContext(request)
  const canConsolidate = canViewCompanyInventory(ctx.roles)
  if (!canConsolidate && requestedBranch && requestedBranch !== ctx.branchId) {
    throw Object.assign(new Error('Solo puedes consultar el inventario de tu sucursal.'), { statusCode: 403 })
  }
  const branchId = canConsolidate && requestedBranch === 'ALL' ? undefined : requestedBranch || ctx.branchId
  if (branchId && !await prisma.sucursal.findFirst({ where: { id: branchId, empresaId: ctx.companyId, deletedAt: null }, select: { id: true } })) {
    throw Object.assign(new Error('La sucursal no pertenece a tu empresa.'), { statusCode: 403 })
  }
  return { ...ctx, branchId, activeBranchId: ctx.branchId, canConsolidate }
}
