import { prisma } from '../../lib/prisma.js'

export type PlanResource = 'sucursales' | 'usuarios' | 'cajas'

export async function assertPlanCapacity(empresaId: string, resource: PlanResource) {
  const empresa = await prisma.empresa.findFirst({
    where: { id: empresaId, deletedAt: null },
    select: { planSuscripcion: { select: { nombre: true, maxSucursales: true, maxUsuarios: true, maxCajas: true } } },
  })
  const plan = empresa?.planSuscripcion
  if (!plan) return
  const count = resource === 'sucursales'
    ? await prisma.sucursal.count({ where: { empresaId, activo: true, deletedAt: null } })
    : resource === 'usuarios'
      ? await prisma.usuario.count({ where: { empresaId, activo: true, deletedAt: null } })
      : await prisma.caja.count({ where: { sucursal: { empresaId, deletedAt: null }, estado: 'ACTIVA', deletedAt: null } })
  const limit = resource === 'sucursales' ? plan.maxSucursales : resource === 'usuarios' ? plan.maxUsuarios : plan.maxCajas
  if (resource === 'sucursales' && count >= limit) {
    const companyPlan = await prisma.empresa.findFirst({ where: { id: empresaId, deletedAt: null }, select: { planSuscripcion: { select: { precioSucursalAdicional: true } } } })
    if (Number(companyPlan?.planSuscripcion?.precioSucursalAdicional ?? 0) > 0) return
  }
  if (count >= limit) {
    throw Object.assign(new Error(`La empresa alcanzó el límite de ${resource} del plan ${plan.nombre} (${limit}).`), { statusCode: 409 })
  }
}
