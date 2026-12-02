import { Prisma } from '@prisma/client'
import type { FastifyRequest } from 'fastify'
import { prisma } from '../../lib/prisma.js'
import { requireBranchAuthContext } from '../../lib/auth.js'
import type { PlatformAuthContext } from '../../lib/auth.js'

function httpError(statusCode: number, message: string) {
  return Object.assign(new Error(message), { statusCode })
}

export async function requireFundsAccess(request: FastifyRequest, write = false) {
  const ctx = await requireBranchAuthContext(request)
  const isAdmin = ctx.roles.some((role) =>
    ['ADMIN', 'ADMIN_EMPRESA', 'ADMIN_BOTICA', 'ADMIN_SERVICIO_TECNICO'].includes(role),
  )
  const isSupervisor = ctx.roles.some((role) =>
    ['SUPERVISOR', 'SUPERVISOR_BOTICA', 'SUPERVISOR_ST'].includes(role),
  )
  if (!isAdmin && (write || !isSupervisor)) {
    throw httpError(403, 'No tienes autorización para esta operación de fondos.')
  }
  return { ...ctx, isAdmin }
}

export async function ensureCompanyFunds(ctx: PlatformAuthContext) {
  const branches = await prisma.sucursal.findMany({
    where: { empresaId: ctx.companyId, activo: true, deletedAt: null },
    select: { id: true, nombre: true },
  })
  await prisma.$transaction([
    prisma.fondo.upsert({
      where: { empresaId_codigo: { empresaId: ctx.companyId, codigo: 'GENERAL' } },
      create: { empresaId: ctx.companyId, codigo: 'GENERAL', nombre: 'Fondo general' },
      update: {},
    }),
    ...branches.map((branch) => prisma.fondo.upsert({
      where: { empresaId_codigo: { empresaId: ctx.companyId, codigo: branch.id } },
      create: {
        empresaId: ctx.companyId, sucursalId: branch.id,
        codigo: branch.id, nombre: 'Caja chica',
      },
      update: {},
    })),
  ])
}

export async function getFunds(request: FastifyRequest) {
  const ctx = await requireFundsAccess(request)
  await ensureCompanyFunds(ctx)
  const funds = await prisma.fondo.findMany({
    where: {
      empresaId: ctx.companyId,
      ...(ctx.isAdmin ? {} : { sucursalId: ctx.branchId }),
      OR: [{ sucursalId: null }, { sucursal: { activo: true, deletedAt: null } }],
    },
    include: {
      sucursal: { select: { nombre: true } },
      saldos: { include: { formaPago: { select: { nombre: true, codigo: true } } } },
    },
    orderBy: [{ codigo: 'asc' }],
  })
  const methods = await prisma.formaPago.findMany({
    where: { activo: true, deletedAt: null },
    select: { id: true, codigo: true, nombre: true, requiereReferencia: true },
    orderBy: { orden: 'asc' },
  })
  return {
    canManage: ctx.isAdmin,
    funds: funds.map((fund) => ({
      id: fund.id, branchId: fund.sucursalId,
      name: fund.sucursal ? 'Caja chica · ' + fund.sucursal.nombre : fund.nombre,
      balance: Number(fund.saldos.reduce((sum, row) => sum.plus(row.saldo), new Prisma.Decimal(0))),
      balances: fund.saldos.map((row) => ({
        paymentMethodId: row.formaPagoId, name: row.formaPago.nombre, amount: Number(row.saldo),
      })),
    })).sort((left, right) =>
      Number(Boolean(left.branchId)) - Number(Boolean(right.branchId)) ||
      left.name.localeCompare(right.name, 'es'),
    ),
    methods: methods.map((method) => ({
      id: method.id, code: method.codigo, name: method.nombre, requiresReference: method.requiereReferencia,
    })),
  }
}

export async function getFundMovements(request: FastifyRequest, fundId: string, page: number) {
  const ctx = await requireFundsAccess(request)
  const fund = await prisma.fondo.findFirst({
    where: {
      id: fundId, empresaId: ctx.companyId,
      ...(ctx.isAdmin ? {} : { sucursalId: ctx.branchId }),
    },
    select: { id: true },
  })
  if (!fund) throw httpError(404, 'El fondo no está disponible.')
  const where = { fondoId: fund.id }
  const [rows, count] = await prisma.$transaction([
    prisma.movimientoFondo.findMany({
      where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (page - 1) * 25, take: 25,
      include: {
        usuario: { select: { nombres: true, apellidos: true } },
        formaPago: { select: { nombre: true } },
        compraPago: { select: { compraId: true } },
      },
    }),
    prisma.movimientoFondo.count({ where }),
  ])
  return {
    totalPages: Math.max(1, Math.ceil(count / 25)),
    items: rows.map((row) => ({
      id: row.id, type: row.tipo, amount: Number(row.monto), balanceAfter: Number(row.saldoDespues),
      concept: row.concepto, reference: row.referencia,
      createdAt: row.createdAt.toISOString(), paymentMethod: row.formaPago.nombre,
      actor: [row.usuario.nombres, row.usuario.apellidos].filter(Boolean).join(' '),
      purchaseId: row.compraPago?.compraId ?? null,
    })),
  }
}

export async function changeFundBalance(tx: Prisma.TransactionClient, input: {
  fundId: string; paymentMethodId: string; amount: number; debit: boolean
}) {
  const amount = new Prisma.Decimal(input.amount.toFixed(2))
  const key = { fondoId: input.fundId, formaPagoId: input.paymentMethodId }
  if (input.debit) {
    const changed = await tx.saldoFondo.updateMany({
      where: { ...key, saldo: { gte: amount } }, data: { saldo: { decrement: amount } },
    })
    if (changed.count !== 1) {
      throw httpError(409, 'El fondo no tiene saldo suficiente en el medio de pago elegido.')
    }
  } else {
    await tx.saldoFondo.upsert({
      where: { fondoId_formaPagoId: key },
      create: { ...key, saldo: amount }, update: { saldo: { increment: amount } },
    })
  }
  return tx.saldoFondo.findUniqueOrThrow({ where: { fondoId_formaPagoId: key } })
}

export async function runFundsTransaction<T>(work: (tx: Prisma.TransactionClient) => Promise<T>, conflictMessage = 'Los fondos cambiaron mientras se registraba la operación. Actualiza e inténtalo nuevamente.') {
  for (let attempt = 0; ; attempt++) {
    try {
      return await prisma.$transaction(work, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        maxWait: 15000, timeout: 30000,
      })
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError &&
          ['P2034', 'P2002'].includes(error.code)) {
        if (attempt < 2) continue
        throw httpError(409, conflictMessage)
      }
      throw error
    }
  }
}

/** Traslada efectivo entre la apertura física y el fondo de su sucursal dentro de una transacción. */
export async function transferCashDrawerFunds(tx: Prisma.TransactionClient, input: {
  companyId: string; branchId: string; userId: string; operationId: string; openingId: string
  paymentMethodId: string; amount: number; direction: 'APERTURA' | 'CIERRE'
}) {
  if (!Number.isFinite(input.amount) || input.amount < 0) {
    throw httpError(400, 'El efectivo debe ser un monto válido mayor o igual a cero.')
  }
  if (input.amount === 0) return
  const previous = await tx.operacionFondo.findUnique({
    where: { idempotencyKey: input.operationId },
  })
  const signature = JSON.stringify(input)
  if (previous) {
    if (previous.empresaId !== input.companyId || previous.firma !== signature) {
      throw httpError(409, 'La operación de caja ya tiene un movimiento registrado con otros datos.')
    }
    return
  }
  const branch = await tx.sucursal.findFirst({
    where: { id: input.branchId, empresaId: input.companyId, activo: true, deletedAt: null },
    select: { id: true },
  })
  if (!branch) throw httpError(404, 'La sucursal del fondo no está disponible.')
  const debit = input.direction === 'APERTURA'
  const fund = await tx.fondo.upsert({
    where: { empresaId_codigo: { empresaId: input.companyId, codigo: input.branchId } },
    create: { empresaId: input.companyId, codigo: input.branchId, nombre: 'Caja chica', sucursalId: input.branchId },
    update: {},
  })
  const operation = await tx.operacionFondo.create({
    data: { empresaId: input.companyId, idempotencyKey: input.operationId, firma: signature },
  })
  const balance = await changeFundBalance(tx, {
    fundId: fund.id, paymentMethodId: input.paymentMethodId, amount: input.amount, debit,
  })
  await tx.movimientoFondo.create({
    data: {
      fondoId: fund.id, formaPagoId: input.paymentMethodId, operacionId: operation.id,
      usuarioId: input.userId, tipo: debit ? 'EGRESO' : 'INGRESO', monto: new Prisma.Decimal(input.amount.toFixed(2)),
      saldoDespues: balance.saldo, concepto: debit ? 'Asignación para apertura de caja' : 'Ingreso por cierre de caja',
      referencia: input.openingId,
    },
  })
}

export type FundOperationInput = {
  idempotencyKey: string; type: 'INGRESO' | 'GASTO' | 'TRANSFERENCIA'
  fundId: string; destinationId?: string; paymentMethodId: string
  amount: number; concept: string; reference?: string
}

export async function createFundOperation(request: FastifyRequest, input: FundOperationInput) {
  const ctx = await requireFundsAccess(request, true)
  const signature = JSON.stringify({ ...input, userId: ctx.userId })
  return runFundsTransaction(async (tx) => {
    const previous = await tx.operacionFondo.findUnique({ where: { idempotencyKey: input.idempotencyKey } })
    if (previous) {
      if (previous.empresaId !== ctx.companyId || previous.firma !== signature) {
        throw httpError(409, 'La solicitud ya se utilizó con otros datos.')
      }
      return { id: previous.id }
    }
    const fund = await tx.fondo.findFirst({
      where: { id: input.fundId, empresaId: ctx.companyId,
        OR: [{ sucursalId: null }, { sucursal: { activo: true, deletedAt: null } }] },
      include: { sucursal: { select: { nombre: true } } },
    })
    if (!fund) throw httpError(404, 'El fondo de origen no está disponible.')
    if (input.type === 'INGRESO' && fund.sucursalId) {
      throw httpError(400, 'Repón caja chica mediante una transferencia desde el fondo general.')
    }
    const method = await tx.formaPago.findFirst({
      where: { id: input.paymentMethodId, activo: true, deletedAt: null },
    })
    if (!method) throw httpError(400, 'Selecciona un medio de pago disponible.')
    if (method.requiereReferencia && !input.reference?.trim()) {
      throw httpError(400, 'Este medio de pago requiere un comprobante o código de operación.')
    }
    let destination = null
    if (input.type === 'TRANSFERENCIA') {
      destination = await tx.fondo.findFirst({
        where: { id: input.destinationId, empresaId: ctx.companyId,
          OR: [{ sucursalId: null }, { sucursal: { activo: true, deletedAt: null } }] },
        include: { sucursal: { select: { nombre: true } } },
      })
      if (!input.destinationId || !destination || destination.id === fund.id ||
          Boolean(destination.sucursalId) === Boolean(fund.sucursalId)) {
        throw httpError(400, 'La transferencia debe realizarse entre fondo general y caja chica.')
      }
    }
    const operation = await tx.operacionFondo.create({
      data: { empresaId: ctx.companyId, idempotencyKey: input.idempotencyKey, firma: signature },
    })
    const debit = input.type !== 'INGRESO'
    const balance = await changeFundBalance(tx, {
      fundId: fund.id, paymentMethodId: method.id, amount: input.amount, debit,
    })
    const shared = {
      formaPagoId: method.id, operacionId: operation.id, usuarioId: ctx.userId,
      monto: new Prisma.Decimal(input.amount.toFixed(2)), referencia: input.reference?.trim() || null,
    }
    await tx.movimientoFondo.create({
      data: {
        ...shared, fondoId: fund.id, tipo: debit ? 'EGRESO' : 'INGRESO',
        saldoDespues: balance.saldo,
        concepto: destination
          ? (input.concept + ' · a ' + (destination.sucursal ? 'Caja chica ' + destination.sucursal.nombre : 'Fondo general')).slice(0, 255)
          : input.concept,
      },
    })
    if (destination) {
      const credited = await changeFundBalance(tx, {
        fundId: destination.id, paymentMethodId: method.id, amount: input.amount, debit: false,
      })
      await tx.movimientoFondo.create({
        data: { ...shared, fondoId: destination.id, tipo: 'INGRESO', saldoDespues: credited.saldo,
          concepto: (input.concept + ' · desde ' + (fund.sucursal ? 'Caja chica ' + fund.sucursal.nombre : 'Fondo general')).slice(0, 255) },
      })
    }
    return { id: operation.id }
  })
}
