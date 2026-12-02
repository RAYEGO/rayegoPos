import type { FastifyRequest } from 'fastify'
import { prisma } from '../../lib/prisma.js'
import { requirePlatformAdmin } from '../../lib/auth.js'

type Filters = { empresaId?: string; sucursalId?: string; from?: string; to?: string }
type RefillInput = { cantidad: number; costo?: number; referencia?: string; observacion?: string }
const dateBounds = (from?: string, to?: string) => ({
  ...(from ? { gte: new Date(`${from}T00:00:00.000-05:00`) } : {}),
  ...(to ? { lte: new Date(`${to}T23:59:59.999-05:00`) } : {}),
})

export async function listXmlPeruCreditMovements(filters: Filters, request: FastifyRequest) {
  await requirePlatformAdmin(request)
  if (filters.sucursalId && !filters.empresaId) {
    const branch = await prisma.sucursal.findFirst({ where: { id: filters.sucursalId, deletedAt: null }, select: { empresaId: true } })
    if (!branch) throw Object.assign(new Error('Sucursal no encontrada.'), { statusCode: 404 })
    filters.empresaId = branch.empresaId
  }
  const where = {
    ...(filters.empresaId ? { empresaId: filters.empresaId } : {}),
    ...(filters.sucursalId ? { sucursalId: filters.sucursalId } : {}),
    ...(filters.from || filters.to ? { createdAt: dateBounds(filters.from, filters.to) } : {}),
  }
  const [movements, refills, consumption, filteredConsumption] = await Promise.all([
    prisma.xmlPeruCreditoMovimiento.findMany({ where, orderBy: { createdAt: 'desc' }, take: 500,
      include: { empresa: { select: { id: true, razonSocial: true, nombreComercial: true } }, sucursal: { select: { id: true, nombre: true, codigo: true } } } }),
    prisma.xmlPeruCreditoMovimiento.aggregate({ where: { tipo: 'RECARGA' }, _sum: { cantidad: true, costo: true } }),
    prisma.xmlPeruCreditoMovimiento.aggregate({ where: { tipo: 'CONSUMO' }, _sum: { cantidad: true } }),
    prisma.xmlPeruCreditoMovimiento.aggregate({ where: { ...where, tipo: 'CONSUMO' }, _sum: { cantidad: true } }),
  ])
  const creditsPurchased = refills._sum.cantidad ?? 0
  const creditsConsumed = consumption._sum.cantidad ?? 0
  return {
    saldoCalculado: Number(creditsPurchased) - Number(creditsConsumed),
    creditosComprados: Number(creditsPurchased),
    creditosConsumidos: Number(creditsConsumed),
    consumoFiltrado: Number(filteredConsumption._sum.cantidad ?? 0),
    inversionRegistrada: Number(refills._sum.costo ?? 0),
    movimientos: movements.map((movement) => ({
      id: movement.id, tipo: movement.tipo, cantidad: Number(movement.cantidad),
      costo: movement.costo === null ? null : Number(movement.costo), referencia: movement.referencia,
      observacion: movement.observacion, fuente: movement.fuente, createdAt: movement.createdAt.toISOString(),
      empresa: movement.empresa ? { id: movement.empresa.id, nombre: movement.empresa.nombreComercial || movement.empresa.razonSocial } : null,
      sucursal: movement.sucursal,
    })),
  }
}

export async function createXmlPeruCreditMovement(input: RefillInput, request: FastifyRequest) {
  const auth = await requirePlatformAdmin(request)
  return prisma.xmlPeruCreditoMovimiento.create({ data: {
    tipo: 'RECARGA', cantidad: input.cantidad, costo: input.costo,
    referencia: input.referencia || null, observacion: input.observacion || null,
    fuente: 'MANUAL', creadoPorId: auth.userId,
  } })
}

/** Internal provider hook: persist actual usage returned by XmlPeru, never user-entered consumption. */
export async function recordXmlPeruConsumption(input: { empresaId: string; sucursalId: string; ventaId?: string; notaCreditoId?: string; cantidad: number; referencia?: string; observacion?: string }) {
  if (!Number.isFinite(input.cantidad) || input.cantidad <= 0 || input.cantidad > 1_000_000 || Math.round(input.cantidad * 10_000) !== input.cantidad * 10_000) throw new Error('La cantidad consumida debe ser positiva y tener hasta cuatro decimales.')
  const branch = await prisma.sucursal.findFirst({ where: { id: input.sucursalId, empresaId: input.empresaId, deletedAt: null }, select: { id: true } })
  if (!branch) throw Object.assign(new Error('La sucursal no pertenece a la empresa indicada.'), { statusCode: 400 })
  if (!input.ventaId && !input.notaCreditoId) throw new Error('Se requiere una venta o nota de crédito para vincular el consumo.')
  if (input.notaCreditoId) {
    return prisma.xmlPeruCreditoMovimiento.upsert({
      where: { notaCreditoId: input.notaCreditoId },
      update: {},
      create: {
        tipo: 'CONSUMO', cantidad: input.cantidad, fuente: 'XMLPERU_API', empresaId: input.empresaId,
        sucursalId: input.sucursalId, notaCreditoId: input.notaCreditoId, referencia: input.referencia ?? null,
        observacion: input.observacion ?? null,
      },
    })
  }
  return prisma.xmlPeruCreditoMovimiento.upsert({
    where: { ventaId: input.ventaId! },
    update: {},
    create: {
      tipo: 'CONSUMO', cantidad: input.cantidad, fuente: 'XMLPERU_API', empresaId: input.empresaId,
      sucursalId: input.sucursalId, ventaId: input.ventaId, referencia: input.referencia ?? null, observacion: input.observacion ?? null,
    },
  })
}
