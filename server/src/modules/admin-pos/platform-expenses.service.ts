import type { FastifyRequest } from 'fastify'
import { AccionAuditoria } from '@prisma/client'
import { prisma } from '../../lib/prisma.js'
import { requirePlatformAdmin } from '../../lib/auth.js'
import { writeAuditTx } from './admin-pos.service.js'

export type PlatformExpenseFilters = { from?: string; to?: string; proveedor?: string }
export type PlatformExpenseInput = {
  proveedor: string; nombreServicio?: string; concepto: string; monto: number; moneda: 'PEN' | 'USD'
  fecha: string; periodo?: string; frecuencia: 'UNICO' | 'MENSUAL' | 'ANUAL'; referencia?: string; observacion?: string
}
const dateBounds = (from?: string, to?: string) => ({
  ...(from ? { gte: new Date(`${from}T00:00:00.000-05:00`) } : {}),
  ...(to ? { lte: new Date(`${to}T23:59:59.999-05:00`) } : {}),
})

export async function listPlatformExpenses(filters: PlatformExpenseFilters, request: FastifyRequest) {
  await requirePlatformAdmin(request)
  const where = {
    ...(filters.proveedor ? { proveedor: filters.proveedor } : {}),
    ...(filters.from || filters.to ? { fecha: dateBounds(filters.from, filters.to) } : {}),
  }
  const [rows, sums] = await Promise.all([
    prisma.gastoPlataforma.findMany({ where, orderBy: [{ fecha: 'desc' }, { createdAt: 'desc' }], take: 500 }),
    prisma.gastoPlataforma.groupBy({ by: ['moneda'], where, _sum: { monto: true } }),
  ])
  const totals = Object.fromEntries(sums.map((row) => [row.moneda, Number(row._sum.monto ?? 0)]))
  return {
    totales: totals,
    gastos: rows.map((row) => ({ ...row, monto: Number(row.monto), fecha: row.fecha.toISOString().slice(0, 10), createdAt: row.createdAt.toISOString() })),
  }
}

export async function createPlatformExpense(input: PlatformExpenseInput, request: FastifyRequest) {
  const auth = await requirePlatformAdmin(request)
  const expense = await prisma.$transaction(async (tx) => {
    const created = await tx.gastoPlataforma.create({ data: {
      proveedor: input.proveedor, nombreServicio: input.nombreServicio || null, concepto: input.concepto,
      monto: input.monto, moneda: input.moneda, fecha: new Date(`${input.fecha}T12:00:00.000-05:00`),
      periodo: input.periodo || null, frecuencia: input.frecuencia, referencia: input.referencia || null,
      observacion: input.observacion || null, creadoPorId: auth.userId,
    } })
    await writeAuditTx(tx, request, {
      userId: auth.userId, action: AccionAuditoria.INSERT, table: 'gastos_plataforma', recordId: created.id,
      nextValue: { proveedor: created.proveedor, concepto: created.concepto, monto: Number(created.monto), moneda: created.moneda, fecha: created.fecha.toISOString(), periodo: created.periodo },
    })
    return created
  })
  return { id: expense.id }
}
