import type { FastifyRequest } from 'fastify'
import { AccionAuditoria, Prisma } from '@prisma/client'
import { prisma } from '../../lib/prisma.js'
import { requirePermission, requirePlatformAdmin } from '../../lib/auth.js'
import { writeAuditTx } from './admin-pos.service.js'

export type PlanInput = {
  codigo: string
  nombre: string
  descripcion?: string | null
  precioMensual: number
  maxSucursales: number
  maxUsuarios: number
  maxCajas: number
  precioSucursalAdicional: number
  activo?: boolean
}

const planSelect = {
  id: true, codigo: true, nombre: true, descripcion: true, precioMensual: true,
  maxSucursales: true, maxUsuarios: true, maxCajas: true,
  precioSucursalAdicional: true, activo: true, createdAt: true,
  _count: { select: { empresas: true } },
} satisfies Prisma.PlanSuscripcionSelect

/** Public commercial view. Never expose internal IDs, assignment counts, or audit metadata. */
export async function listPublishedSubscriptionPlans() {
  const plans = await prisma.planSuscripcion.findMany({
    where: { activo: true },
    orderBy: [{ precioMensual: 'asc' }, { nombre: 'asc' }],
    select: {
      nombre: true,
      descripcion: true,
      precioMensual: true,
      maxSucursales: true,
      maxUsuarios: true,
      maxCajas: true,
      precioSucursalAdicional: true,
    },
  })

  return plans.map((plan) => ({
    nombre: plan.nombre,
    descripcion: plan.descripcion,
    precioMensual: Number(plan.precioMensual),
    maxSucursales: plan.maxSucursales,
    maxUsuarios: plan.maxUsuarios,
    maxCajas: plan.maxCajas,
    precioSucursalAdicional: Number(plan.precioSucursalAdicional),
  }))
}

function toPlan(plan: Prisma.PlanSuscripcionGetPayload<{ select: typeof planSelect }>) {
  return {
    id: plan.id, codigo: plan.codigo, nombre: plan.nombre, descripcion: plan.descripcion,
    precioMensual: Number(plan.precioMensual), maxSucursales: plan.maxSucursales,
    maxUsuarios: plan.maxUsuarios, maxCajas: plan.maxCajas,
    precioSucursalAdicional: Number(plan.precioSucursalAdicional), activo: plan.activo,
    empresasCount: plan._count.empresas, createdAt: plan.createdAt.toISOString(),
  }
}

export async function listSubscriptionPlans(request: FastifyRequest) {
  await requirePlatformAdmin(request)
  await requirePermission(request, 'empresas.read')
  const plans = await prisma.planSuscripcion.findMany({ orderBy: [{ activo: 'desc' }, { precioMensual: 'asc' }, { nombre: 'asc' }], select: planSelect })
  return plans.map(toPlan)
}

export async function createSubscriptionPlan(input: PlanInput, request: FastifyRequest) {
  const auth = await requirePlatformAdmin(request)
  await requirePermission(request, 'empresas.manage')
  const codigo = input.codigo.trim().toUpperCase().replace(/\s+/g, '_')
  try {
    const created = await prisma.planSuscripcion.create({ data: {
      codigo, nombre: input.nombre.trim(), descripcion: input.descripcion?.trim() || null,
      precioMensual: input.precioMensual, maxSucursales: input.maxSucursales,
      maxUsuarios: input.maxUsuarios, maxCajas: input.maxCajas,
      precioSucursalAdicional: input.precioSucursalAdicional, activo: input.activo ?? true,
      creadoPorId: auth.userId, updatedById: auth.userId,
    }, select: { id: true } })
    return getSubscriptionPlan(created.id, request)
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw Object.assign(new Error('Ya existe un plan con ese código.'), { statusCode: 409 })
    }
    throw error
  }
}

export async function updateSubscriptionPlan(planId: string, input: Partial<PlanInput>, request: FastifyRequest) {
  const auth = await requirePlatformAdmin(request)
  await requirePermission(request, 'empresas.manage')
  const current = await prisma.planSuscripcion.findUnique({ where: { id: planId } })
  if (!current) throw Object.assign(new Error('Plan no encontrado.'), { statusCode: 404 })
  const next = {
    ...(input.nombre !== undefined ? { nombre: input.nombre.trim() } : {}),
    ...(input.descripcion !== undefined ? { descripcion: input.descripcion?.trim() || null } : {}),
    ...(input.precioMensual !== undefined ? { precioMensual: input.precioMensual } : {}),
    ...(input.maxSucursales !== undefined ? { maxSucursales: input.maxSucursales } : {}),
    ...(input.maxUsuarios !== undefined ? { maxUsuarios: input.maxUsuarios } : {}),
    ...(input.maxCajas !== undefined ? { maxCajas: input.maxCajas } : {}),
    ...(input.precioSucursalAdicional !== undefined ? { precioSucursalAdicional: input.precioSucursalAdicional } : {}),
    ...(input.activo !== undefined ? { activo: input.activo } : {}),
    updatedById: auth.userId,
  }
  const prospective = { ...current, ...next }
  const assigned = await prisma.empresa.findMany({ where: { planSuscripcionId: planId, deletedAt: null }, select: { id: true, razonSocial: true } })
  for (const company of assigned) {
    const [branches, users, registers] = await Promise.all([
      prisma.sucursal.count({ where: { empresaId: company.id, activo: true, deletedAt: null } }),
      prisma.usuario.count({ where: { empresaId: company.id, activo: true, deletedAt: null, archivedAt: null } }),
      prisma.caja.count({ where: { sucursal: { empresaId: company.id, deletedAt: null }, estado: 'ACTIVA', deletedAt: null } }),
    ])
    if (branches > prospective.maxSucursales || users > prospective.maxUsuarios || registers > prospective.maxCajas) {
      throw Object.assign(new Error(`No se pueden reducir los límites: ${company.razonSocial} ya usa ${branches} sucursales, ${users} usuarios y ${registers} cajas.`), { statusCode: 409 })
    }
  }
  await prisma.$transaction(async (tx) => {
    const updated = await tx.planSuscripcion.update({ where: { id: planId }, data: next })
    await writeAuditTx(tx, request, { userId: auth.userId, action: AccionAuditoria.UPDATE, table: 'planes_suscripcion', recordId: planId, previousValue: current, nextValue: updated })
  })
  return getSubscriptionPlan(planId, request)
}

async function getSubscriptionPlan(planId: string, request: FastifyRequest) {
  await requirePlatformAdmin(request)
  await requirePermission(request, 'empresas.read')
  const plan = await prisma.planSuscripcion.findUnique({ where: { id: planId }, select: planSelect })
  if (!plan) throw Object.assign(new Error('Plan no encontrado.'), { statusCode: 404 })
  return toPlan(plan)
}

export async function getCompanySubscription(empresaId: string, request: FastifyRequest) {
  await requirePlatformAdmin(request)
  await requirePermission(request, 'empresas.read')
  const empresa = await prisma.empresa.findFirst({ where: { id: empresaId, deletedAt: null }, select: { id: true, planSuscripcionId: true, planSuscripcion: { select: planSelect } } })
  if (!empresa) throw Object.assign(new Error('Empresa no encontrada.'), { statusCode: 404 })
  const [sucursales, usuarios, cajas] = await Promise.all([
    prisma.sucursal.count({ where: { empresaId, activo: true, deletedAt: null } }),
    prisma.usuario.count({ where: { empresaId, activo: true, deletedAt: null, archivedAt: null } }),
    prisma.caja.count({ where: { sucursal: { empresaId, deletedAt: null }, estado: 'ACTIVA', deletedAt: null } }),
  ])
  return { empresaId, planId: empresa.planSuscripcionId, plan: empresa.planSuscripcion ? toPlan(empresa.planSuscripcion) : null, uso: { sucursales, usuarios, cajas } }
}

export async function assignCompanySubscription(empresaId: string, planId: string | null, request: FastifyRequest) {
  const auth = await requirePlatformAdmin(request)
  await requirePermission(request, 'empresas.manage')
  const empresa = await prisma.empresa.findFirst({ where: { id: empresaId, deletedAt: null }, select: { id: true, planSuscripcionId: true } })
  if (!empresa) throw Object.assign(new Error('Empresa no encontrada.'), { statusCode: 404 })
  if (planId) {
    const plan = await prisma.planSuscripcion.findUnique({ where: { id: planId } })
    if (!plan || !plan.activo) throw Object.assign(new Error('Selecciona un plan activo.'), { statusCode: 400 })
    const [sucursales, usuarios, cajas] = await Promise.all([
      prisma.sucursal.count({ where: { empresaId, activo: true, deletedAt: null } }),
      prisma.usuario.count({ where: { empresaId, activo: true, deletedAt: null, archivedAt: null } }),
      prisma.caja.count({ where: { sucursal: { empresaId, deletedAt: null }, estado: 'ACTIVA', deletedAt: null } }),
    ])
    if (sucursales > plan.maxSucursales || usuarios > plan.maxUsuarios || cajas > plan.maxCajas) {
      throw Object.assign(new Error(`El uso actual (${sucursales} sucursales, ${usuarios} usuarios, ${cajas} cajas) supera los límites del plan seleccionado.`), { statusCode: 409 })
    }
  }
  await prisma.$transaction(async (tx) => {
    const updated = await tx.empresa.update({ where: { id: empresaId }, data: { planSuscripcionId: planId, updatedById: auth.userId }, select: { planSuscripcionId: true } })
    await writeAuditTx(tx, request, { userId: auth.userId, action: AccionAuditoria.UPDATE, table: 'empresas', recordId: empresaId, previousValue: empresa, nextValue: updated })
  })
  return getCompanySubscription(empresaId, request)
}

