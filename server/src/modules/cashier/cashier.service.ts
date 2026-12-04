import { randomUUID } from 'node:crypto'
import {
  CodigoFormaPago,
  EstadoAperturaCaja,
  EstadoCaja,
  EstadoTurnoCaja,
  EstadoVenta,
  OperacionCaja,
  Prisma,
  TipoMovimientoCaja,
} from '@prisma/client'
import type { FastifyRequest } from 'fastify'
import { prisma } from '../../lib/prisma.js'
import { assertPlanCapacity } from '../admin-pos/plan-capacity.js'
import { cashRegisterAdministrationAccess } from '../../shared/cashRegisterAdministration.js'
import { transferCashDrawerFunds, runFundsTransaction } from '../funds/funds.service.js'
import {
  getAuthContext,
  requireBranchAuthContext,
  requireCanAdminCajasEstructuralmente,
  requireCanCloseCashDrawer,
  requireCanManageCashRegisters,
  requirePermission,
} from '../../lib/auth.js'
import {
  isCashRegisterAvailableForOpening,
  isDuplicateCashRegisterCode,
  nextCashRegisterCode,
  resolveCashRegisterStatusChange,
  resolveOpeningCashRegisterSelection,
  validateCashRegisterInput,
} from '../../lib/cashRegisterRules.js'
import { resolveCashMovementTurnRequirement, resolveOpeningInitialTurnDecision } from '../../lib/cashFlowRules.js'
import { isSameDateInTimeZone } from '../../lib/timeZoneDate.js'
import { classifyPaymentMethod } from '../../shared/payment-catalog.js'
import { isCashOpeningVisibleToUser } from '../../shared/cashDrawerAccess.js'
import {
  assertNoActiveCashTurnForUser,
  resolveTurnoCajaIdForMovement,
  runSerializableTx,
} from './turnos.service.js'

const cashDrawerInclude = {
  caja: {
    select: {
      id: true,
      codigo: true,
      nombre: true,
      sucursal: {
        select: {
          id: true,
          nombre: true,
        },
      },
    },
  },
  usuario: {
    select: {
      id: true,
      nombres: true,
      apellidos: true,
    },
  },
  cierre: true,
} satisfies Prisma.AperturaCajaInclude

type CashierDashboardFilters = {
  branchId?: string
}

function createHttpError(statusCode: number, message: string, code?: string) {
  const error = new Error(message) as Error & { statusCode: number; code?: string }
  error.statusCode = statusCode
  if (code) error.code = code
  return error
}

function decimalToNumber(value: Prisma.Decimal | null | undefined) {
  return Number(value ?? 0)
}

function toDecimal(value: number, fractionDigits: number) {
  return new Prisma.Decimal(value.toFixed(fractionDigits))
}

function toOptionalString(value?: string | null) {
  const normalized = value?.trim()
  return normalized ? normalized : undefined
}

function formatDateTime(value: Date | null | undefined) {
  return value ? value.toISOString() : null
}

function formatFullName(user: { nombres: string; apellidos: string | null }) {
  return `${user.nombres} ${user.apellidos ?? ''}`.trim()
}

/**
 * Traduce la violación del índice único `cajas_sucursal_id_codigo_key` a un
 * error de negocio claro. La unicidad la garantiza la base de datos, por lo que
 * este es el mecanismo real frente a condiciones de carrera al crear/editar
 * códigos; un pre-chequeo por sí solo no sería suficiente.
 */
function isUniqueConstraintError(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002'
  )
}

/**
 * ¿El usuario supervisa los turnos de caja? Solo ADMIN/SUPERVISOR autorizado
 * (o el admin de plataforma) conserva la consulta de todas las aperturas
 * permitidas por sucursal/empresa. Un CAJERO nunca supervisa.
 */
async function canSuperviseCashTurns(request: FastifyRequest): Promise<boolean> {
  const authCtx = await getAuthContext(request)
  return Boolean(
    authCtx.isPlatformAdmin ||
      (Array.isArray(authCtx.permissions) &&
        (authCtx.permissions.includes('*') ||
          authCtx.permissions.includes('caja.turnos.supervisar'))),
  )
}

async function resolveCashBranchScope(request: FastifyRequest, requestedBranchId?: string) {
  const auth = await requireBranchAuthContext(request)
  const isCompanyAdmin = auth.roles.some((role) =>
    ['ADMIN', 'ADMIN_EMPRESA', 'ADMIN_BOTICA', 'ADMIN_SERVICIO_TECNICO'].includes(role),
  )
  const branchId = requestedBranchId ?? auth.branchId
  const branch = await prisma.sucursal.findFirst({
    where: { id: branchId, empresaId: auth.companyId, deletedAt: null, activo: true },
    select: { id: true },
  })
  if (!branch) throw createHttpError(404, 'Sucursal no encontrada o inactiva.')
  if (branchId !== auth.branchId && !isCompanyAdmin) {
    const membership = await prisma.usuarioSucursal.findFirst({
      where: { usuarioId: auth.userId, sucursalId: branchId, deletedAt: null, activo: true },
      select: { id: true },
    })
    if (!membership) throw createHttpError(403, 'No tienes permisos para operar en esta sucursal.')
  }
  return { userId: auth.userId, companyId: auth.companyId, branchId }
}

async function getCashBranchOptions(request: FastifyRequest) {
  const auth = await requireBranchAuthContext(request)
  const isCompanyAdmin = auth.roles.some((role) =>
    ['ADMIN', 'ADMIN_EMPRESA', 'ADMIN_BOTICA', 'ADMIN_SERVICIO_TECNICO'].includes(role),
  )
  const assigned = isCompanyAdmin
    ? await prisma.sucursal.findMany({
        where: { empresaId: auth.companyId, deletedAt: null, activo: true },
        select: { id: true, nombre: true, codigo: true },
        orderBy: { nombre: 'asc' },
      })
    : await prisma.usuarioSucursal.findMany({
        where: {
          usuarioId: auth.userId,
          deletedAt: null,
          activo: true,
          sucursal: { empresaId: auth.companyId, deletedAt: null, activo: true },
        },
        select: { sucursal: { select: { id: true, nombre: true, codigo: true } } },
      }).then((items) => items.map((item) => item.sucursal))
  if (!assigned.some((branch) => branch.id === auth.branchId)) {
    const current = await prisma.sucursal.findFirst({
      where: { id: auth.branchId, empresaId: auth.companyId, deletedAt: null, activo: true },
      select: { id: true, nombre: true, codigo: true },
    })
    if (current) assigned.push(current)
  }
  return assigned
}

/**
 * Aperturas donde el usuario autenticado tiene un turno ACTIVO. Es el único
 * modo en que un no supervisor accede a una apertura que no abrió él (relevo de
 * turno en una caja compartida); nunca habilita el resto de aperturas ajenas.
 */
async function getActiveTurnOpeningIds(input: {
  userId: string
  branchId: string
  companyId: string
}): Promise<Set<string>> {
  const turns = await prisma.turnoCaja.findMany({
    where: {
      deletedAt: null,
      estado: EstadoTurnoCaja.ACTIVO,
      usuarioId: input.userId,
      aperturaCaja: {
        deletedAt: null,
        caja: {
          deletedAt: null,
          sucursalId: input.branchId,
          sucursal: { empresaId: input.companyId },
        },
      },
    },
    select: { aperturaCajaId: true },
  })
  return new Set(turns.map((turn) => turn.aperturaCajaId))
}

/**
 * Guard de lectura de una apertura concreta. Un no supervisor solo puede
 * consultar la apertura que abrió o donde tiene un turno ACTIVO; cualquier otra
 * apertura de la sucursal le queda vedada aunque conozca su identificador.
 */
async function assertCashOpeningReadAccess(
  request: FastifyRequest,
  opening: { id: string; usuarioId: string },
): Promise<void> {
  const { userId, branchId, companyId } = await requireBranchAuthContext(request)
  if (opening.usuarioId === userId) return
  if (await canSuperviseCashTurns(request)) return

  const activeTurnOpeningIds = await getActiveTurnOpeningIds({ userId, branchId, companyId })
  if (
    isCashOpeningVisibleToUser({
      openingId: opening.id,
      ownerUserId: opening.usuarioId,
      currentUserId: userId,
      activeTurnOpeningIds,
      canSupervise: false,
    })
  ) {
    return
  }

  throw createHttpError(
    403,
    'No tienes autorización para consultar esta apertura de caja.',
    'APERTURA_AJENA_NO_AUTORIZADA',
  )
}

export async function getActiveCashDrawer(
  request: FastifyRequest,
  params?: {
    paymentMethodId?: string
  },
) {
  const { branchId, companyId, userId } = await requireBranchAuthContext(request)

  const opening = await prisma.aperturaCaja.findFirst({
    where: {
      deletedAt: null,
      estado: EstadoAperturaCaja.ABIERTA,
      usuarioId: userId,
      caja: {
        deletedAt: null,
        sucursalId: branchId,
      },
    },
    select: {
      id: true,
      fechaApertura: true,
      montoAperturaEfectivo: true,
    },
  })

  if (!opening) {
    throw createHttpError(
      404,
      [
        'No existe una caja activa para la sesión.',
        'Abra la Caja para registrar ingresos, egresos o pagos.',
      ].join('\n\n'),
    )
  }

  const activeTurn = await prisma.turnoCaja.findFirst({
    where: {
      deletedAt: null,
      estado: 'ACTIVO',
      usuarioId: userId,
      aperturaCajaId: opening.id,
      aperturaCaja: {
        deletedAt: null,
        caja: {
          deletedAt: null,
          sucursalId: branchId,
          sucursal: { empresaId: companyId },
        },
      },
    },
    orderBy: [{ fechaInicio: 'desc' }],
    take: 1,
    select: {
      id: true,
      fechaInicio: true,
      montoRecibido: true,
      turnoAnteriorId: true,
    },
  })

  const selectedPaymentMethodId = params?.paymentMethodId
  const selectedPaymentMethod = selectedPaymentMethodId
    ? await prisma.formaPago.findFirst({
        where: {
          id: selectedPaymentMethodId,
          deletedAt: null,
          activo: true,
        },
        select: {
          id: true,
          codigo: true,
        },
      })
    : null

  if (selectedPaymentMethodId && !selectedPaymentMethod) {
    throw createHttpError(404, 'La forma de pago seleccionada no está disponible.')
  }

  const isCashScope =
    !selectedPaymentMethod ||
    selectedPaymentMethod.codigo === CodigoFormaPago.EFECTIVO

  const cashScopeOr = [{ formaPagoId: null }, { formaPago: { codigo: CodigoFormaPago.EFECTIVO } }]
  const movementScope = selectedPaymentMethod
    ? selectedPaymentMethod.codigo === CodigoFormaPago.EFECTIVO
      ? { OR: cashScopeOr }
      : { formaPagoId: selectedPaymentMethod.id }
    : { OR: cashScopeOr }

  const [incomeAggregate, expenseAggregate] = await Promise.all([
    prisma.movimientoCaja.aggregate({
      where: {
        deletedAt: null,
        aperturaCajaId: opening.id,
        ...movementScope,
        tipo: {
          notIn: [TipoMovimientoCaja.APERTURA, TipoMovimientoCaja.CIERRE],
        },
        operacion: OperacionCaja.INGRESO,
      },
      _sum: {
        monto: true,
      },
    }),
    prisma.movimientoCaja.aggregate({
      where: {
        deletedAt: null,
        aperturaCajaId: opening.id,
        ...movementScope,
        tipo: {
          notIn: [TipoMovimientoCaja.APERTURA, TipoMovimientoCaja.CIERRE],
        },
        operacion: OperacionCaja.EGRESO,
      },
      _sum: {
        monto: true,
      },
    }),
  ])

  const openingAmount = isCashScope ? decimalToNumber(opening.montoAperturaEfectivo) : 0
  const expectedAmount = Number(
    (
      openingAmount +
      decimalToNumber(incomeAggregate._sum?.monto) -
      decimalToNumber(expenseAggregate._sum?.monto)
    ).toFixed(2),
  )

  return {
    openingId: opening.id,
    openedAt: formatDateTime(opening.fechaApertura),
    openingAmount,
    expectedAmount,
    turnoActivo: activeTurn
      ? {
          id: activeTurn.id,
          fechaInicio: formatDateTime(activeTurn.fechaInicio),
          montoRecibido: activeTurn.montoRecibido != null ? decimalToNumber(activeTurn.montoRecibido) : null,
          turnoAnteriorId: activeTurn.turnoAnteriorId ?? null,
        }
      : null,
  }
}

export async function getCashierDashboard(
  filters: CashierDashboardFilters,
  request: FastifyRequest,
) {
  const { branchId, companyId, userId } = await resolveCashBranchScope(request, filters.branchId)

  // Visibilidad del historial de aperturas. Quien supervisa turnos (ADMIN/
  // SUPERVISOR autorizado) ve todas las aperturas de la sucursal; un CAJERO solo
  // ve su propio trabajo y las aperturas donde tiene un turno ACTIVO (relevo en
  // una caja compartida). Nunca se exponen las aperturas de otro cajero.
  const canSuperviseCashHistory = await canSuperviseCashTurns(request)
  const activeTurnOpeningIds = canSuperviseCashHistory
    ? new Set<string>()
    : await getActiveTurnOpeningIds({ userId, branchId, companyId })
  const today = new Date()
  today.setHours(0, 0, 0, 0)

  // Get options (branches, payment methods, etc.)
  // Las sucursales se acotan a la empresa autenticada para no exponer el resto del sistema.
  const branches = await getCashBranchOptions(request)

  const paymentMethods = await prisma.formaPago.findMany({
    where: {
      deletedAt: null,
      activo: true,
      codigo: { not: CodigoFormaPago.SALDO_CLIENTE },
    },
    select: {
      id: true,
      codigo: true,
      nombre: true,
      orden: true,
    },
    orderBy: [{ orden: 'asc' }, { codigo: 'asc' }],
  })

  // Cajas físicas de la sucursal. Se incluyen tanto activas como inactivas para
  // que el administrador pueda gestionarlas; el selector de apertura filtra las
  // ACTIVAS en el cliente. `aperturasActivas` evita ofrecer desactivar una caja
  // que aún tiene una apertura abierta.
  const cashRegisters = await prisma.caja.findMany({
    where: {
      deletedAt: null,
      sucursalId: branchId,
      sucursal: { empresaId: companyId },
    },
    orderBy: [{ estado: 'asc' }, { codigo: 'asc' }],
    select: {
      id: true,
      codigo: true,
      nombre: true,
      descripcion: true,
      estado: true,
      _count: {
        select: {
          aperturas: {
            where: { deletedAt: null, estado: EstadoAperturaCaja.ABIERTA },
          },
        },
      },
    },
  })

  // Get all cash drawers (aperturas)
  const cashDrawers = await prisma.aperturaCaja.findMany({
    where: {
      deletedAt: null,
      caja: { sucursalId: branchId },
    },
    include: cashDrawerInclude,
    orderBy: {
      fechaApertura: 'desc',
    },
  })

  // Get cash movements
  const cashMovements = await prisma.movimientoCaja.findMany({
    where: {
      deletedAt: null,
      aperturaCaja: { caja: { sucursalId: branchId } },
    },
    include: {
      aperturaCaja: {
        include: {
          usuario: true,
        },
      },
      formaPago: true,
      ventaPago: {
        include: {
          venta: true,
        },
      },
      createdBy: {
        select: {
          nombres: true,
          apellidos: true,
        },
      },
    },
    orderBy: {
      fechaMovimiento: 'desc',
    },
  })

  // Filtrado de visibilidad de la apertura: un no supervisor solo ve las
  // aperturas que abrió él o donde tiene un turno activo. El supervisor conserva
  // el historial completo de la sucursal.
  const visibleCashDrawers = cashDrawers.filter((drawer) =>
    isCashOpeningVisibleToUser({
      openingId: drawer.id,
      ownerUserId: drawer.usuarioId,
      currentUserId: userId,
      activeTurnOpeningIds,
      canSupervise: canSuperviseCashHistory,
    }),
  )
  const visibleDrawerIds = new Set(visibleCashDrawers.map((drawer) => drawer.id))
  const openDrawerIds = canSuperviseCashHistory
    ? visibleCashDrawers
        .filter((drawer) => drawer.estado === EstadoAperturaCaja.ABIERTA)
        .map((drawer) => drawer.id)
    : []
  const activeTurns = openDrawerIds.length
    ? await prisma.turnoCaja.findMany({
        where: {
          aperturaCajaId: { in: openDrawerIds },
          estado: EstadoTurnoCaja.ACTIVO,
          deletedAt: null,
        },
        select: { aperturaCajaId: true, usuario: { select: { nombres: true, apellidos: true } } },
      })
    : []
  const activeCashiersByOpening = new Map(
    activeTurns.map((turn) => [turn.aperturaCajaId, formatFullName(turn.usuario)]),
  )
  const visibleCashMovements = canSuperviseCashHistory
    ? cashMovements
    : cashMovements.filter((movement) => visibleDrawerIds.has(movement.aperturaCajaId))

  // Get recent sales for cash calculation
  const recentSales = await prisma.venta.findMany({
    where: {
      deletedAt: null,
      fechaEmision: {
        gte: today,
      },
      sucursalId: branchId,
    },
    include: {
      pagos: {
        where: {
          deletedAt: null,
        },
        include: {
          formaPago: true,
        },
      },
    },
    orderBy: {
      fechaEmision: 'desc',
    },
    take: 50,
  })

  // Calculate payment summary
  const paymentSummaryMap = new Map<
    string,
    {
      method: CodigoFormaPago
      salesAmount: number
      collectedAmount: number
      operations: number
    }
  >()

  // Initialize with all payment methods
  const allPaymentMethods = await prisma.formaPago.findMany({
    where: {
      deletedAt: null,
      activo: true,
      codigo: { not: CodigoFormaPago.SALDO_CLIENTE },
    },
  })

  for (const method of allPaymentMethods) {
    paymentSummaryMap.set(method.codigo, {
      method: method.codigo,
      salesAmount: 0,
      collectedAmount: 0,
      operations: 0,
    })
  }

  // Calculate from sales
  for (const sale of recentSales) {
    for (const payment of sale.pagos) {
      const summary = paymentSummaryMap.get(payment.formaPago.codigo)
      if (summary) {
        summary.salesAmount += decimalToNumber(payment.monto)
        summary.collectedAmount += decimalToNumber(payment.monto)
        summary.operations += 1
      }
    }
  }

  const cashPaymentSummary = Array.from(paymentSummaryMap.values())

  // Map cash drawers to frontend format
  const mappedCashDrawers = visibleCashDrawers.map((drawer) => {
    const status =
      drawer.estado === 'ABIERTA'
        ? ('ABIERTA' as const)
        : drawer.estado === 'CERRADA'
          ? ('CERRADA' as const)
          : ('EN_CIERRE' as const)

    const openingAmount = decimalToNumber(drawer.montoAperturaEfectivo)
    const movementsForDrawer = visibleCashMovements.filter(
      (m) => m.aperturaCajaId === drawer.id,
    )
    let expectedAmount = openingAmount
    for (const movement of movementsForDrawer) {
      if (movement.tipo === TipoMovimientoCaja.APERTURA) continue
      if (movement.tipo === TipoMovimientoCaja.CIERRE) continue
      if (
        movement.formaPagoId !== null &&
        movement.formaPago?.codigo !== CodigoFormaPago.EFECTIVO
      ) {
        continue
      }
      if (movement.operacion === 'INGRESO') {
        expectedAmount += decimalToNumber(movement.monto)
      } else {
        expectedAmount -= decimalToNumber(movement.monto)
      }
    }

    const countedAmount = drawer.cierre
      ? decimalToNumber(drawer.cierre.montoDeclaradoEfectivo)
      : expectedAmount
    const differenceAmount = drawer.cierre
      ? decimalToNumber(drawer.cierre.diferenciaEfectivo)
      : 0

    const balancesMap = new Map<
      string,
      {
        methodId: string
        code: string
        name: string
        openingBase: number
        income: number
        expense: number
      }
    >()
    for (const method of allPaymentMethods) {
      balancesMap.set(method.id, {
        methodId: method.id,
        code: method.codigo,
        name: method.nombre,
        openingBase: method.codigo === CodigoFormaPago.EFECTIVO ? openingAmount : 0,
        income: 0,
        expense: 0,
      })
    }
    const cashMethod = allPaymentMethods.find(
      (m) => m.codigo === CodigoFormaPago.EFECTIVO,
    )
    for (const movement of movementsForDrawer) {
      if (movement.tipo === TipoMovimientoCaja.APERTURA) continue
      if (movement.tipo === TipoMovimientoCaja.CIERRE) continue
      const methodId = movement.formaPagoId ?? cashMethod?.id ?? ''
      if (!methodId) continue
      const bucket = balancesMap.get(methodId)
      if (!bucket) continue
      const amount = decimalToNumber(movement.monto)
      if (movement.operacion === OperacionCaja.INGRESO) {
        bucket.income += amount
      } else {
        bucket.expense += amount
      }
    }

    const balances = Array.from(balancesMap.values()).map((row) => ({
      paymentMethodId: row.methodId,
      code: row.code,
      name: row.name,
      openingBase: Number(row.openingBase.toFixed(2)),
      income: Number(row.income.toFixed(2)),
      expense: Number(row.expense.toFixed(2)),
      expectedAmount: Number((row.openingBase + row.income - row.expense).toFixed(2)),
    }))

    return {
      id: drawer.id,
      cashRegisterId: drawer.caja.id,
      name: drawer.caja.nombre,
      code: drawer.caja.codigo,
      branchName: drawer.caja.sucursal.nombre,
      branchId: drawer.caja.sucursal.id,
      cashierName: formatFullName(drawer.usuario),
      activeCashierName: activeCashiersByOpening.get(drawer.id) ?? null,
      openedAt: formatDateTime(drawer.fechaApertura),
      openingAmount,
      expectedAmount,
      countedAmount,
      differenceAmount,
      status,
      // Marca de propiedad para que el frontend pueda seleccionar por defecto la
      // apertura del propio cajero y no la de otro usuario de la sucursal.
      isOwnedByCurrentUser: drawer.usuarioId === userId,
      balances,
    }
  })

  // Map cash movements to frontend format
  const mappedCashMovements = visibleCashMovements.map((movement) => {
    let type: 'VENTA' | 'INGRESO_MANUAL' | 'EGRESO' | 'RETIRO' | 'CUADRE'
    switch (movement.tipo) {
      case TipoMovimientoCaja.APERTURA:
        type = 'INGRESO_MANUAL'
        break
      case TipoMovimientoCaja.VENTA:
        type = 'VENTA'
        break
      case TipoMovimientoCaja.INGRESO:
        type = 'INGRESO_MANUAL'
        break
      case TipoMovimientoCaja.EGRESO:
        type = 'EGRESO'
        break
      case TipoMovimientoCaja.CIERRE:
      case TipoMovimientoCaja.AJUSTE:
        type = 'CUADRE'
        break
      default:
        type = 'EGRESO'
    }

    let description = movement.observaciones || 'Movimiento de caja'
    if (movement.tipo === TipoMovimientoCaja.APERTURA) {
      description = 'Apertura de caja'
    }
    if (movement.ventaPago) {
      description = 'Cobro de venta mostrador'
    }

    return {
      id: movement.id,
      openingId: movement.aperturaCajaId,
      createdAt: formatDateTime(movement.fechaMovimiento),
      type,
      description,
      reference: movement.referencia || '',
      paymentMethod: movement.formaPago
        ? (movement.formaPago.codigo as any)
        : 'INTERNO',
      amount:
        movement.operacion === OperacionCaja.INGRESO
          ? decimalToNumber(movement.monto)
          : -decimalToNumber(movement.monto),
      actorName: movement.createdBy
        ? formatFullName(movement.createdBy)
        : 'Sistema',
    }
  })

  // Calculate totals for dashboard
  const totalSales = recentSales
    .filter((sale) => sale.estado !== EstadoVenta.ANULADA)
    .reduce((sum, sale) => sum + decimalToNumber(sale.total), 0)

  const totalInternalMovements = visibleCashMovements
    .filter(
      (m) =>
        !m.formaPago &&
        m.tipo !== TipoMovimientoCaja.VENTA &&
        m.tipo !== TipoMovimientoCaja.APERTURA &&
        m.tipo !== TipoMovimientoCaja.CIERRE,
    )
    .reduce(
      (sum, m) =>
        sum +
        (m.operacion === OperacionCaja.INGRESO
          ? decimalToNumber(m.monto)
          : -decimalToNumber(m.monto)),
      0,
    )

  const pendingCollections = recentSales
    .filter((sale) => sale.estado === EstadoVenta.EMITIDA)
    .reduce((sum, sale) => sum + decimalToNumber(sale.saldoPendiente), 0)

  return {
    cashDrawers: mappedCashDrawers,
    cashMovements: mappedCashMovements,
    cashPaymentSummary,
    dashboardTotals: {
      totalSales,
      totalInternalMovements,
      pendingCollections,
    },
    options: {
      branches,
      paymentMethods: paymentMethods.map((method) => {
        const classification = classifyPaymentMethod(method.codigo)
        return {
          id: method.id,
          code: method.codigo,
          name: method.nombre,
          category: classification.category,
          digitalSubmethod: classification.digitalSubmethod,
        }
      }),
      cashRegisters: cashRegisters.map((register) => ({
        id: register.id,
        codigo: register.codigo,
        nombre: register.nombre,
        descripcion: register.descripcion,
        estado: register.estado,
        aperturasActivas: register._count.aperturas,
        // Disponibilidad por caja física: activa y sin apertura abierta. Varias
        // cajas de la sucursal pueden recibir aperturas en paralelo.
        disponibleParaApertura: isCashRegisterAvailableForOpening({
          estado: register.estado,
          aperturasActivas: register._count.aperturas,
        }),
      })),
    },
  }
}

export async function openCashDrawer(
  request: FastifyRequest,
  data: {
    branchId?: string
    cajaId?: string
    openingAmount: number
    observations?: string
  },
) {
  await requirePermission(request, 'caja.manage')
  const { userId, branchId, companyId } = await requireBranchAuthContext(request)
  const targetBranchId = data.branchId ?? branchId

  if (data.branchId && data.branchId !== branchId) {
    throw createHttpError(403, 'No tienes permisos para abrir caja en otra sucursal.')
  }

  const turnScope = { userId, branchId: targetBranchId, companyId }
  await assertNoActiveCashTurnForUser(prisma, turnScope)

  const existingOpenDrawerForUser = await prisma.aperturaCaja.findFirst({
    where: {
      usuarioId: userId,
      estado: EstadoAperturaCaja.ABIERTA,
      deletedAt: null,
    },
    include: cashDrawerInclude,
  })

  if (existingOpenDrawerForUser) {
    throw createHttpError(
      400,
      `Ya tienes una caja abierta en ${existingOpenDrawerForUser.caja.sucursal.nombre}. Cierra esa apertura antes de abrir una nueva caja.`,
    )
  }

  // Selección de la caja física que se abre. Se resuelve de forma explícita
  // para no elegir silenciosamente la primera caja ni reutilizar «Caja
  // Principal» cuando la sucursal ya tiene varias: con una sola caja activa se
  // usa esa; con ninguna se informa; con varias se exige una selección.
  const activeRegisters = await prisma.caja.findMany({
    where: {
      sucursalId: targetBranchId,
      deletedAt: null,
      estado: EstadoCaja.ACTIVA,
    },
    orderBy: { codigo: 'asc' },
    select: { id: true },
  })

  const selection = resolveOpeningCashRegisterSelection({
    requestedRegisterId: data.cajaId ?? null,
    activeRegisters,
  })

  let cashDrawer: { id: string } | null = null

  if (selection.ok) {
    // Revalidación acotada a la sucursal para no confiar en el id del cliente.
    cashDrawer = await prisma.caja.findFirst({
      where: {
        id: selection.registerId,
        sucursalId: targetBranchId,
        deletedAt: null,
        estado: EstadoCaja.ACTIVA,
      },
      select: { id: true },
    })
    if (!cashDrawer) {
      throw createHttpError(404, 'La caja seleccionada ya no está disponible.')
    }
  } else if (selection.reason === 'NONE_AVAILABLE') {
    // Compatibilidad: sucursal sin cajas. El administrador autorizado puede
    // crearla en el momento (no se reutiliza una ya existente: no hay ninguna).
    await requireCanAdminCajasEstructuralmente(request)
    const created = await createCashRegister(request, {
      branchId: targetBranchId, nombre: 'Caja Principal',
    })
    cashDrawer = { id: created.register.id }
  } else {
    throw createHttpError(400, selection.message)
  }

  // Una apertura por CAJA FÍSICA (no por sucursal): varias cajas activas de la
  // misma sucursal pueden tener su propia apertura abierta en simultáneo. Solo
  // se bloquea si la caja física elegida ya tiene una apertura abierta.
  const existingOpenDrawerForRegister = await prisma.aperturaCaja.findFirst({
    where: {
      cajaId: cashDrawer.id,
      estado: EstadoAperturaCaja.ABIERTA,
      deletedAt: null,
    },
    include: cashDrawerInclude,
  })

  if (existingOpenDrawerForRegister) {
    throw createHttpError(
      400,
      `${existingOpenDrawerForRegister.caja.nombre} ya tiene una apertura abierta (responsable: ${formatFullName(existingOpenDrawerForRegister.usuario)}). Cierra esa apertura o elige otra caja física.`,
    )
  }

  const registerId = cashDrawer.id

  // Apertura física + primer turno del cajero en una sola transacción: si algo
  // falla, no queda una caja abierta sin turno. El turno arranca con el mismo
  // efectivo inicial declarado (`montoRecibido`). El cálculo de saldos no lo
  // duplica porque el esperado de la apertura ignora su propio movimiento
  // `APERTURA` y el esperado del turno parte de esa única declaración.
  const result = await runSerializableTx(async (tx) => {
    await assertNoActiveCashTurnForUser(tx, turnScope)

    // Revalidación dentro de la transacción: otra petición concurrente pudo
    // abrir esta misma caja física entre la lectura previa y este punto.
    const concurrentOpening = await tx.aperturaCaja.findFirst({
      where: {
        cajaId: registerId,
        estado: EstadoAperturaCaja.ABIERTA,
        deletedAt: null,
      },
      select: { id: true },
    })

    const decision = resolveOpeningInitialTurnDecision({
      registerAlreadyOpen: Boolean(concurrentOpening),
      openingAmount: data.openingAmount,
    })
    if (!decision.ok) {
      throw createHttpError(400, decision.message, decision.code)
    }

    const montoInicial = toDecimal(decision.turnoMontoRecibido, 2)

    const opening = await tx.aperturaCaja.create({
      data: {
        cajaId: registerId,
        usuarioId: userId,
        montoAperturaEfectivo: montoInicial,
        observaciones: toOptionalString(data.observations),
        createdById: userId,
        updatedById: userId,
      },
      select: { id: true },
    })

    await tx.movimientoCaja.create({
      data: {
        aperturaCajaId: opening.id,
        tipo: TipoMovimientoCaja.APERTURA,
        operacion: OperacionCaja.INGRESO,
        monto: montoInicial,
        observaciones: 'Apertura de caja',
        createdById: userId,
        updatedById: userId,
      },
    })

    const cashMethod = await tx.formaPago.findFirst({
      where: { codigo: CodigoFormaPago.EFECTIVO, activo: true, deletedAt: null },
      select: { id: true },
    })
    if (!cashMethod) throw createHttpError(400, 'No existe un medio de pago efectivo disponible.')
    await transferCashDrawerFunds(tx, {
      companyId, branchId: targetBranchId, userId, operationId: opening.id,
      openingId: opening.id, direction: 'APERTURA',
      paymentMethodId: cashMethod.id, amount: decision.turnoMontoRecibido,
    })

    // Inicio automático del turno del cajero con el efectivo inicial declarado.
    const turno = await tx.turnoCaja.create({
      data: {
        aperturaCajaId: opening.id,
        usuarioId: userId,
        estado: EstadoTurnoCaja.ACTIVO,
        montoRecibido: montoInicial,
        observaciones: toOptionalString(data.observations),
      },
      select: { id: true },
    })

    return { openingId: opening.id, turnoId: turno.id }
  }, 'La caja o el turno cambió mientras se procesaba la apertura. Actualiza Caja e inténtalo de nuevo.')

  return {
    success: true,
    openingId: result.openingId,
    turnoId: result.turnoId,
  }
}

// ============================================================================
// Gestión de cajas físicas (`Caja`)
//
// La estructura de cajas (código, nombre, descripción, estado) solo la
// administra el ADMIN autorizado del vertical; los cajeros únicamente pueden
// elegir una caja activa al abrir. Nunca se borra físicamente una caja: se
// desactiva, conservando intactas todas sus aperturas y su historial.
// ============================================================================

type CashRegisterWriteData = {
  branchId?: string
  codigo?: string
  nombre: string
  descripcion?: string | null
}

const cashRegisterSelect = {
  id: true,
  codigo: true,
  nombre: true,
  descripcion: true,
  estado: true,
  createdAt: true,
  updatedAt: true,
  _count: {
    select: {
      aperturas: {
        where: { deletedAt: null, estado: EstadoAperturaCaja.ABIERTA },
      },
    },
  },
} satisfies Prisma.CajaSelect

type CashRegisterRow = {
  id: string
  codigo: string
  nombre: string
  descripcion: string | null
  estado: EstadoCaja
  createdAt: Date
  updatedAt: Date
  _count: { aperturas: number }
}

function toCashRegisterPayload(register: CashRegisterRow) {
  return {
    id: register.id,
    codigo: register.codigo,
    nombre: register.nombre,
    descripcion: register.descripcion,
    estado: register.estado,
    aperturasActivas: register._count.aperturas,
    disponibleParaApertura: isCashRegisterAvailableForOpening({
      estado: register.estado,
      aperturasActivas: register._count.aperturas,
    }),
    createdAt: formatDateTime(register.createdAt),
    updatedAt: formatDateTime(register.updatedAt),
  }
}

/** Lista las cajas físicas de la sucursal (activas e inactivas). */
async function resolveRegisterBranch(request: FastifyRequest, requestedBranchId?: string) {
  const ctx = await requireBranchAuthContext(request)
  const access = cashRegisterAdministrationAccess(ctx.roles, ctx.companyTypeCode)
  const branchId = requestedBranchId ?? ctx.branchId
  if (branchId !== ctx.branchId && !access.canManage) {
    throw createHttpError(403, 'Solo puedes gestionar cajas de tu sucursal.')
  }
  const branch = await prisma.sucursal.findFirst({
    where: { id: branchId, empresaId: ctx.companyId, activo: true, deletedAt: null },
    select: { id: true, codigo: true },
  })
  if (!branch) throw createHttpError(404, 'Sucursal no disponible en tu empresa.')
  return { ...ctx, branchId, branchCode: branch.codigo, registerAccess: access }
}

export async function listCashRegisters(request: FastifyRequest, requestedBranchId?: string) {
  await requirePermission(request, 'caja.read')
  const { branchId, companyId } = await resolveRegisterBranch(request, requestedBranchId)

  const registers = await prisma.caja.findMany({
    where: {
      deletedAt: null,
      sucursalId: branchId,
      sucursal: { empresaId: companyId },
    },
    orderBy: [{ estado: 'asc' }, { codigo: 'asc' }],
    select: cashRegisterSelect,
  })

  return { registers: registers.map(toCashRegisterPayload) }
}

export async function createCashRegister(
  request: FastifyRequest,
  data: CashRegisterWriteData,
) {
  await requirePermission(request, 'caja.manage')
  const { userId, branchId, branchCode, companyId, registerAccess } = await resolveRegisterBranch(request, data.branchId)
  if (!registerAccess.canCreate) {
    throw createHttpError(403, 'Solo el administrador o supervisor autorizado puede crear cajas.')
  }

  await assertPlanCapacity(companyId, 'cajas')

  return runFundsTransaction(async (tx) => {
    const existing = await tx.caja.findMany({
      where: { sucursalId: branchId }, select: { codigo: true },
    })
    const codigo = nextCashRegisterCode(existing.map((row) => row.codigo), branchCode)
    const validation = validateCashRegisterInput({ ...data, codigo })
    if (!validation.ok) throw createHttpError(400, validation.errors.join(' '))
    const created = await tx.caja.create({
      data: { sucursalId: branchId, ...validation.value, createdById: userId, updatedById: userId },
      select: cashRegisterSelect,
    })
    return { register: toCashRegisterPayload(created) }
  }, 'Otra persona está creando una caja. Inténtalo nuevamente para asignar el siguiente código.')
}

/**
 * Edita nombre y descripción de una caja; conserva su código asignado. No toca las aperturas
 * históricas: los importes y movimientos pasados permanecen intactos.
 */
export async function updateCashRegister(
  request: FastifyRequest,
  registerId: string,
  data: CashRegisterWriteData,
) {
  await requirePermission(request, 'caja.manage')
  await requireCanManageCashRegisters(request)
  const { userId, branchId, companyId } = await resolveRegisterBranch(request, data.branchId)

  const register = await prisma.caja.findFirst({
    where: {
      id: registerId,
      deletedAt: null,
      sucursalId: branchId,
      sucursal: { empresaId: companyId },
    },
    select: { id: true, codigo: true },
  })
  if (!register) {
    throw createHttpError(404, 'Caja no encontrada.')
  }

  const validation = validateCashRegisterInput({ ...data, codigo: register.codigo })
  if (!validation.ok) {
    throw createHttpError(400, validation.errors.join(' '))
  }
  const { codigo, nombre, descripcion } = validation.value


  const siblings = await prisma.caja.findMany({
    where: { sucursalId: branchId, deletedAt: null },
    select: { id: true, codigo: true },
  })
  if (isDuplicateCashRegisterCode(codigo, siblings, register.id)) {
    throw createHttpError(
      409,
      `Ya existe una caja con el código ${codigo} en esta sucursal.`,
    )
  }

  try {
    const updated = await prisma.caja.update({
      where: { id: register.id },
      data: { codigo, nombre, descripcion, updatedById: userId },
      select: cashRegisterSelect,
    })
    return { register: toCashRegisterPayload(updated) }
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      throw createHttpError(
        409,
        `Ya existe una caja con el código ${codigo} en esta sucursal.`,
      )
    }
    throw error
  }
}

/**
 * Activa o desactiva una caja. No se permite desactivar una caja con una
 * apertura activa: debe cerrarse primero.
 */
export async function setCashRegisterStatus(
  request: FastifyRequest,
  registerId: string,
  data: { estado: CashRegisterEstadoInput; branchId?: string },
) {
  await requirePermission(request, 'caja.manage')
  await requireCanManageCashRegisters(request)
  const { userId, branchId, companyId } = await resolveRegisterBranch(request, data.branchId)

  const register = await prisma.caja.findFirst({
    where: {
      id: registerId,
      deletedAt: null,
      sucursalId: branchId,
      sucursal: { empresaId: companyId },
    },
    select: { id: true, estado: true },
  })
  if (!register) {
    throw createHttpError(404, 'Caja no encontrada.')
  }

  const activeOpenings = await prisma.aperturaCaja.count({
    where: {
      cajaId: register.id,
      deletedAt: null,
      estado: EstadoAperturaCaja.ABIERTA,
    },
  })

  const decision = resolveCashRegisterStatusChange({
    estadoActual: register.estado,
    estadoDeseado: data.estado,
    tieneAperturaActiva: activeOpenings > 0,
  })
  if (!decision.ok) {
    throw createHttpError(409, decision.message)
  }

  if (!decision.cambiado) {
    const current = await prisma.caja.findUniqueOrThrow({
      where: { id: register.id },
      select: cashRegisterSelect,
    })
    return { register: toCashRegisterPayload(current), changed: false }
  }

  if (decision.estado === 'ACTIVA') await assertPlanCapacity(companyId, 'cajas')

  const updated = await prisma.caja.update({
    where: { id: register.id },
    data: { estado: decision.estado, updatedById: userId },
    select: cashRegisterSelect,
  })
  return { register: toCashRegisterPayload(updated), changed: true }
}

type CashRegisterEstadoInput = 'ACTIVA' | 'INACTIVA'

export async function closeCashDrawer(
  request: FastifyRequest,
  data: {
    openingId: string
    branchId?: string
    countedAmount: number
    observations?: string
  },
) {
  await requirePermission(request, 'caja.cierre.manage')
  await requireCanCloseCashDrawer(request)
  const { userId, branchId, companyId } = await resolveCashBranchScope(request, data.branchId)

  return runFundsTransaction(async (tx) => {
    const opening = await tx.aperturaCaja.findFirst({
      where: {
        id: data.openingId,
        deletedAt: null,
        caja: {
          deletedAt: null,
          sucursalId: branchId,
          sucursal: { empresaId: companyId },
        },
      },
      include: {
        conciliaciones: {
          where: { deletedAt: null },
          orderBy: { fechaConciliacion: 'desc' },
          take: 1,
          include: {
            detalles: {
              where: { deletedAt: null },
            },
          },
        },
        movimientos: true,
      },
    })

    if (!opening) {
      throw createHttpError(404, 'Apertura de caja no encontrada.')
    }

    // Regla 3: el cierre físico ya está restringido por permiso
    // (`caja.cierre.manage`) y por rol (`requireCanCloseCashDrawer`), y la
    // consulta está acotada a la sucursal y empresa de la sesión. Por eso un
    // administrador o supervisor autorizado puede cerrar aperturas ajenas de su
    // sucursal/empresa; se registra a quien cierra (`usuarioId`).
    if (opening.estado !== EstadoAperturaCaja.ABIERTA) {
      throw createHttpError(400, 'La caja ya está cerrada.')
    }

    const latestReconciliation = opening.conciliaciones[0] ?? null

    // Calculate expected by payment method (universal)
    const { expectedMap, cashMethodId } = await buildExpectedByPaymentMethod(opening.id, tx)

    let autoReconciliationId: string | null = null

    // If user did NOT save an explicit reconciliation before closing → auto-generate one now using counted cash only (for EFECTIVO) and system=declared for digital methods
    if (!latestReconciliation) {
      const paymentMethods = await tx.formaPago.findMany({
        where: {
          deletedAt: null,
          activo: true,
          codigo: { not: CodigoFormaPago.SALDO_CLIENTE },
        },
        select: { id: true, codigo: true },
      })

      let totalExpected = 0
      let totalCounted = 0

      const detailsData: Array<{
        formaPagoId: string
        montoSistema: number
        montoDeclarado: number
        diferencia: number
      }> = []

      for (const method of paymentMethods) {
        const expectedAmount = roundMoney(expectedMap.get(method.id) ?? 0)
        const countedAmount =
          method.id === cashMethodId
            ? roundMoney(data.countedAmount)
            : expectedAmount // digitales: no hay contado manual, usamos sistema
        totalExpected += expectedAmount
        totalCounted += countedAmount
        detailsData.push({
          formaPagoId: method.id,
          montoSistema: expectedAmount,
          montoDeclarado: countedAmount,
          diferencia: roundMoney(countedAmount - expectedAmount),
        })
      }

      const totalDifference = roundMoney(totalCounted - totalExpected)
      const observationsForReconciliation = toOptionalString(data.observations)
      if (totalDifference !== 0 && !observationsForReconciliation) {
        throw createHttpError(
          400,
          'Debes registrar observaciones en el cierre cuando exista diferencia en la conciliación.',
        )
      }

      const auto = await tx.conciliacionCaja.create({
        data: {
          aperturaCajaId: opening.id,
          usuarioId: userId,
          montoSistemaTotal: toDecimal(totalExpected, 2),
          montoDeclaradoTotal: toDecimal(totalCounted, 2),
          diferenciaTotal: toDecimal(totalDifference, 2),
          observaciones: observationsForReconciliation,
          createdById: userId,
          updatedById: userId,
          detalles: {
            createMany: {
              data: detailsData.map((d) => ({
                formaPagoId: d.formaPagoId,
                montoSistema: toDecimal(d.montoSistema, 2),
                montoDeclarado: toDecimal(d.montoDeclarado, 2),
                diferencia: toDecimal(d.diferencia, 2),
                createdById: userId,
                updatedById: userId,
              })),
            },
          },
        },
      })
      autoReconciliationId = auto.id
    }

    const reconciliationToUse = latestReconciliation ?? autoReconciliationId
      ? await tx.conciliacionCaja.findFirst({
          where: {
            id: latestReconciliation?.id ?? autoReconciliationId ?? '',
            deletedAt: null,
          },
          select: {
            id: true,
            diferenciaTotal: true,
            observaciones: true,
            detalles: {
              where: { deletedAt: null },
              select: { formaPagoId: true, montoDeclarado: true },
            },
          },
        })
      : null

    const reconciliationDifference = reconciliationToUse
      ? decimalToNumber(reconciliationToUse.diferenciaTotal)
      : 0
    const reconciliationObservations = reconciliationToUse?.observaciones?.trim() ?? ''

    if (reconciliationDifference !== 0 && reconciliationObservations.length === 0) {
      throw createHttpError(
        400,
        'Debes registrar observaciones en la conciliación cuando exista diferencia.',
      )
    }

    const expectedCashAmount = roundMoney(expectedMap.get(cashMethodId) ?? 0)
    const differenceAmount = roundMoney(data.countedAmount - expectedCashAmount)

    // Create the closing
    const closing = await tx.cierreCaja.create({
      data: {
        aperturaCajaId: opening.id,
        usuarioId: userId,
        montoSistemaEfectivo: toDecimal(expectedCashAmount, 2),
        montoDeclaradoEfectivo: toDecimal(data.countedAmount, 2),
        diferenciaEfectivo: toDecimal(differenceAmount, 2),
        observaciones: toOptionalString(data.observations),
        createdById: userId,
        updatedById: userId,
      },
    })

    // Update the opening status
    await tx.aperturaCaja.update({
      where: { id: opening.id },
      data: {
        estado: EstadoAperturaCaja.CERRADA,
        updatedById: userId,
      },
    })

    const isLateClose = !isSameDateInTimeZone(opening.fechaApertura, closing.fechaCierre)
    const closingObservation = isLateClose ? 'Cierre tardío' : 'Cierre de caja'

    // Create the closing movement
    await tx.movimientoCaja.create({
      data: {
        aperturaCajaId: opening.id,
        tipo: TipoMovimientoCaja.CIERRE,
        operacion: OperacionCaja.EGRESO,
        monto: toDecimal(data.countedAmount, 2),
        observaciones: closingObservation,
        createdById: userId,
        updatedById: userId,
      },
    })

    for (const detail of reconciliationToUse?.detalles ?? []) {
      const amount = roundMoney(decimalToNumber(detail.montoDeclarado))
      if (amount <= 0) continue

      await transferCashDrawerFunds(tx, {
        companyId,
        branchId,
        userId,
        // Keep the existing close idempotency key for cash. Each additional
        // payment method gets its own key so one close can create multiple
        // fund movements without colliding on the unique key.
        operationId: detail.formaPagoId === cashMethodId ? closing.id : randomUUID(),
        openingId: opening.id,
        direction: 'CIERRE',
        paymentMethodId: detail.formaPagoId,
        amount,
      })
    }

    return {
      success: true,
      closingId: closing.id,
    }
  })
}

type CreateCashMovementData = {
  openingId: string
  type: 'INGRESO' | 'EGRESO'
  amount: number
  paymentMethodId?: string
  concept: string
  reference?: string
  observations?: string
}

export async function createCashMovement(
  request: FastifyRequest,
  data: CreateCashMovementData,
) {
  await requirePermission(request, 'caja.manage')
  const { userId, branchId, companyId } = await requireBranchAuthContext(request)

  const opening = await prisma.aperturaCaja.findFirst({
    where: {
      id: data.openingId,
      deletedAt: null,
      caja: {
        deletedAt: null,
        sucursalId: branchId,
        sucursal: { empresaId: companyId },
      },
    },
  })

  if (!opening) {
    throw createHttpError(404, 'Apertura de caja no encontrada.')
  }

  // Registrar movimientos exige un turno ACTIVO del usuario en ESTA apertura.
  // Ya no basta con ser quien abrió la caja: tras finalizar su turno (de forma
  // normal o EXCEPCIONAL por un ADMIN/SUPERVISOR) el cajero queda sin turno y no
  // puede seguir operando la caja. El permiso `caja.manage` por sí solo no
  // habilita el alta de movimientos. El alcance de sucursal y empresa ya quedó
  // acotado en la consulta anterior, de modo que no se confía en identificadores
  // enviados por el cliente.
  const activeTurnForUser = await prisma.turnoCaja.findFirst({
    where: {
      aperturaCajaId: opening.id,
      usuarioId: userId,
      deletedAt: null,
      estado: EstadoTurnoCaja.ACTIVO,
    },
    select: { id: true },
  })
  const movementRequirement = resolveCashMovementTurnRequirement({
    hasActiveTurn: Boolean(activeTurnForUser),
  })
  if (!movementRequirement.allowed) {
    throw createHttpError(403, movementRequirement.message, movementRequirement.code)
  }

  if (opening.estado !== EstadoAperturaCaja.ABIERTA) {
    throw createHttpError(400, 'La caja no está abierta.')
  }

  let paymentMethodId: string | null = null
  if (data.paymentMethodId) {
    const method = await prisma.formaPago.findFirst({
      where: {
        id: data.paymentMethodId,
        deletedAt: null,
        activo: true,
      },
      select: { id: true },
    })
    if (!method) {
      throw createHttpError(400, 'La forma de pago seleccionada no está disponible.')
    }
    paymentMethodId = method.id
  } else {
    const defaultCash = await prisma.formaPago.findFirst({
      where: {
        codigo: CodigoFormaPago.EFECTIVO,
        deletedAt: null,
        activo: true,
      },
      select: { id: true },
    })
    paymentMethodId = defaultCash?.id ?? null
  }

  const turnoCajaId = await resolveTurnoCajaIdForMovement(prisma, {
    userId,
    branchId,
    companyId,
    aperturaCajaId: opening.id,
  })

  const movement = await prisma.movimientoCaja.create({
    data: {
      aperturaCajaId: opening.id,
      tipo:
        data.type === 'INGRESO'
          ? TipoMovimientoCaja.INGRESO
          : TipoMovimientoCaja.EGRESO,
      operacion:
        data.type === 'INGRESO' ? OperacionCaja.INGRESO : OperacionCaja.EGRESO,
      monto: toDecimal(data.amount, 2),
      formaPagoId: paymentMethodId,
      referencia: toOptionalString(data.reference),
      observaciones: toOptionalString(
        data.observations || data.concept || 'Movimiento manual',
      ),
      turnoCajaId,
      createdById: userId,
      updatedById: userId,
    },
  })

  // Create Ingreso or Egreso record if needed
  if (data.type === 'INGRESO') {
    await prisma.ingreso.create({
      data: {
        movimientoCajaId: movement.id,
        concepto: data.concept,
        referencia: toOptionalString(data.reference),
        observaciones: toOptionalString(data.observations),
        createdById: userId,
        updatedById: userId,
      },
    })
  } else {
    await prisma.egreso.create({
      data: {
        movimientoCajaId: movement.id,
        concepto: data.concept,
        referencia: toOptionalString(data.reference),
        observaciones: toOptionalString(data.observations),
        createdById: userId,
        updatedById: userId,
      },
    })
  }

  return {
    success: true,
    movementId: movement.id,
  }
}

type CashReconciliationPreviewQuery = {
  openingId: string
  branchId?: string
}

type CashReconciliationPayload = {
  openingId: string
  branchId?: string
  counted: Record<string, number>
  observations?: string
}

function roundMoney(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100
}

async function buildExpectedByPaymentMethod(openingId: string, db: Prisma.TransactionClient = prisma) {
  const paymentMethods = await db.formaPago.findMany({
    where: {
      deletedAt: null,
      activo: true,
      codigo: { not: CodigoFormaPago.SALDO_CLIENTE },
    },
    select: {
      id: true,
      codigo: true,
      nombre: true,
      orden: true,
    },
    orderBy: [{ orden: 'asc' }, { codigo: 'asc' }],
  })

  const cashMethod = paymentMethods.find((method) => method.codigo === CodigoFormaPago.EFECTIVO)
  if (!cashMethod) {
    throw createHttpError(500, 'No existe la forma de pago EFECTIVO.')
  }

  const opening = await db.aperturaCaja.findFirst({
    where: {
      id: openingId,
      deletedAt: null,
    },
    select: {
      montoAperturaEfectivo: true,
      movimientos: {
        where: { deletedAt: null },
        select: {
          tipo: true,
          operacion: true,
          monto: true,
          formaPagoId: true,
        },
      },
    },
  })

  if (!opening) {
    throw createHttpError(404, 'Apertura de caja no encontrada.')
  }

  const expectedMap = new Map<string, number>()
  for (const method of paymentMethods) {
    expectedMap.set(method.id, 0)
  }

  expectedMap.set(
    cashMethod.id,
    roundMoney(decimalToNumber(opening.montoAperturaEfectivo)),
  )

  for (const movement of opening.movimientos) {
    if (movement.tipo === TipoMovimientoCaja.APERTURA) continue
    if (movement.tipo === TipoMovimientoCaja.CIERRE) continue

    const methodId = movement.formaPagoId ?? cashMethod.id
    const amount = decimalToNumber(movement.monto)
    const signed = movement.operacion === OperacionCaja.INGRESO ? amount : -amount
    expectedMap.set(methodId, roundMoney((expectedMap.get(methodId) ?? 0) + signed))
  }

  return { paymentMethods, expectedMap, cashMethodId: cashMethod.id }
}

export async function getCashReconciliationPreview(
  request: FastifyRequest,
  query: CashReconciliationPreviewQuery,
) {
  await requirePermission(request, 'caja.read')
  const { branchId, companyId } = await resolveCashBranchScope(request, query.branchId)

  const opening = await prisma.aperturaCaja.findFirst({
    where: {
      id: query.openingId,
      deletedAt: null,
      caja: {
        deletedAt: null,
        sucursalId: branchId,
        sucursal: { empresaId: companyId },
      },
    },
    include: {
      caja: {
        include: {
          sucursal: true,
        },
      },
      conciliaciones: {
        where: { deletedAt: null },
        orderBy: { fechaConciliacion: 'desc' },
        take: 1,
        include: {
          detalles: {
            where: { deletedAt: null },
          },
        },
      },
    },
  })

  if (!opening) {
    throw createHttpError(404, 'Apertura de caja no encontrada.')
  }

  // Un cajero no puede consultar la vista previa de conciliación de la apertura
  // de otro cajero de la misma sucursal.
  await assertCashOpeningReadAccess(request, opening)

  if (opening.estado !== EstadoAperturaCaja.ABIERTA) {
    throw createHttpError(400, 'La caja no está abierta.')
  }

  const { paymentMethods, expectedMap } = await buildExpectedByPaymentMethod(opening.id)

  const existingReconciliation = opening.conciliaciones[0] ?? null

  const history = await prisma.conciliacionCaja.findMany({
    where: {
      deletedAt: null,
      aperturaCajaId: opening.id,
    },
    orderBy: { fechaConciliacion: 'desc' },
    take: 10,
    select: {
      id: true,
      fechaConciliacion: true,
      montoSistemaTotal: true,
      montoDeclaradoTotal: true,
      diferenciaTotal: true,
      observaciones: true,
      createdBy: { select: { nombres: true, apellidos: true } },
    },
  })

  const rows = paymentMethods.map((method) => {
    const expectedAmount = roundMoney(expectedMap.get(method.id) ?? 0)
    const existingDetail = existingReconciliation?.detalles.find(
      (detail) => detail.formaPagoId === method.id,
    )
    const countedAmount = existingDetail
      ? roundMoney(decimalToNumber(existingDetail.montoDeclarado))
      : expectedAmount
    const differenceAmount = roundMoney(countedAmount - expectedAmount)

    return {
      paymentMethodId: method.id,
      code: method.codigo,
      name: method.nombre,
      expectedAmount,
      countedAmount,
      differenceAmount,
    }
  })

  const totalExpected = roundMoney(rows.reduce((sum, row) => sum + row.expectedAmount, 0))
  const totalCounted = roundMoney(rows.reduce((sum, row) => sum + row.countedAmount, 0))
  const totalDifference = roundMoney(totalCounted - totalExpected)

  return {
    opening: {
      id: opening.id,
      branchName: opening.caja.sucursal.nombre,
      cashDrawerCode: opening.caja.codigo,
      openedAt: formatDateTime(opening.fechaApertura),
    },
    rows,
    totals: {
      expectedAmount: totalExpected,
      countedAmount: totalCounted,
      differenceAmount: totalDifference,
    },
    lastSaved: existingReconciliation
      ? {
          id: existingReconciliation.id,
          createdAt: formatDateTime(existingReconciliation.fechaConciliacion),
          observations: existingReconciliation.observaciones ?? null,
        }
      : null,
    history: history.map((entry) => ({
      id: entry.id,
      createdAt: formatDateTime(entry.fechaConciliacion),
      expectedAmount: decimalToNumber(entry.montoSistemaTotal),
      countedAmount: decimalToNumber(entry.montoDeclaradoTotal),
      differenceAmount: decimalToNumber(entry.diferenciaTotal),
      observations: entry.observaciones ?? null,
      actorName: entry.createdBy ? formatFullName(entry.createdBy) : 'Sistema',
    })),
  }
}

export async function saveCashReconciliation(
  request: FastifyRequest,
  payload: CashReconciliationPayload,
) {
  // Reglas 2 y 3: la conciliación es una tarea de supervisión. Un cajero no la
  // realiza; solo administradores y supervisores autorizados de la sucursal.
  await requirePermission(request, 'caja.cierre.manage')
  await requireCanCloseCashDrawer(request)
  const { userId, branchId, companyId } = await resolveCashBranchScope(request, payload.branchId)

  const opening = await prisma.aperturaCaja.findFirst({
    where: {
      id: payload.openingId,
      deletedAt: null,
      caja: {
        deletedAt: null,
        sucursalId: branchId,
        sucursal: { empresaId: companyId },
      },
    },
    select: {
      id: true,
      usuarioId: true,
      estado: true,
      fechaApertura: true,
    },
  })

  if (!opening) {
    throw createHttpError(404, 'Apertura de caja no encontrada.')
  }

  if (opening.estado !== EstadoAperturaCaja.ABIERTA) {
    throw createHttpError(400, 'La caja no está abierta.')
  }

  const { paymentMethods, expectedMap } = await buildExpectedByPaymentMethod(opening.id)

  const rows = paymentMethods.map((method) => {
    const expectedAmount = roundMoney(expectedMap.get(method.id) ?? 0)
    const countedAmount = roundMoney(payload.counted[method.id] ?? expectedAmount)
    return {
      paymentMethodId: method.id,
      expectedAmount,
      countedAmount,
      differenceAmount: roundMoney(countedAmount - expectedAmount),
    }
  })

  const totalExpected = roundMoney(rows.reduce((sum, row) => sum + row.expectedAmount, 0))
  const totalCounted = roundMoney(rows.reduce((sum, row) => sum + row.countedAmount, 0))
  const totalDifference = roundMoney(totalCounted - totalExpected)

  const observations = toOptionalString(payload.observations)
  if (totalDifference !== 0 && !observations) {
    throw createHttpError(
      400,
      'Debes registrar observaciones cuando exista diferencia en la conciliación.',
    )
  }

  const result = await prisma.$transaction(async (tx) => {
    const existing = await tx.conciliacionCaja.findFirst({
      where: {
        aperturaCajaId: opening.id,
        deletedAt: null,
      },
      select: { id: true },
    })
    if (existing) {
      throw createHttpError(
        409,
        'Esta apertura ya tiene una conciliación guardada. Continúa con el cierre de caja.',
        'CONCILIACION_CAJA_YA_GUARDADA',
      )
    }

    const created = await tx.conciliacionCaja.create({
      data: {
        aperturaCajaId: opening.id,
        usuarioId: userId,
        montoSistemaTotal: toDecimal(totalExpected, 2),
        montoDeclaradoTotal: toDecimal(totalCounted, 2),
        diferenciaTotal: toDecimal(totalDifference, 2),
        observaciones: observations,
        createdById: userId,
        updatedById: userId,
      },
    })

    for (const row of rows) {
      await tx.conciliacionCajaDetalle.create({
        data: {
          conciliacionCajaId: created.id,
          formaPagoId: row.paymentMethodId,
          montoSistema: toDecimal(row.expectedAmount, 2),
          montoDeclarado: toDecimal(row.countedAmount, 2),
          diferencia: toDecimal(row.differenceAmount, 2),
          createdById: userId,
          updatedById: userId,
        },
      })
    }

    return created.id
  }, {
    isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
    timeout: 15000,
  })

  return {
    success: true,
    reconciliationId: result,
    totals: {
      expectedAmount: totalExpected,
      countedAmount: totalCounted,
      differenceAmount: totalDifference,
    },
  }
}

type CashCountPayload = {
  openingId: string
  branchId?: string
  countedCashAmount: number
  observations?: string
}

type CashCountsQuery = {
  openingId: string
  branchId?: string
}

export async function createCashCount(request: FastifyRequest, payload: CashCountPayload) {
  // Reglas 2 y 3: el arqueo es una tarea de supervisión. Un cajero no lo
  // realiza; solo administradores y supervisores autorizados de la sucursal.
  await requirePermission(request, 'caja.cierre.manage')
  await requireCanCloseCashDrawer(request)
  const { userId, branchId, companyId } = await resolveCashBranchScope(request, payload.branchId)

  const opening = await prisma.aperturaCaja.findFirst({
    where: {
      id: payload.openingId,
      deletedAt: null,
      caja: {
        deletedAt: null,
        sucursalId: branchId,
        sucursal: { empresaId: companyId },
      },
    },
    select: {
      id: true,
      usuarioId: true,
      estado: true,
      fechaApertura: true,
    },
  })

  if (!opening) {
    throw createHttpError(404, 'Apertura de caja no encontrada.')
  }

  if (opening.estado !== EstadoAperturaCaja.ABIERTA) {
    throw createHttpError(400, 'La caja no está abierta.')
  }

  const { expectedMap, cashMethodId } = await buildExpectedByPaymentMethod(opening.id)
  const expectedCashAmount = roundMoney(expectedMap.get(cashMethodId) ?? 0)
  const countedCashAmount = roundMoney(payload.countedCashAmount)
  const differenceCashAmount = roundMoney(countedCashAmount - expectedCashAmount)

  const observations = toOptionalString(payload.observations)
  if (differenceCashAmount !== 0 && !observations) {
    throw createHttpError(
      400,
      'Debes registrar observaciones cuando exista diferencia en el arqueo.',
    )
  }

  const cashCount = await runSerializableTx(async (tx) => {
    const existing = await tx.arqueoCaja.findFirst({
      where: { aperturaCajaId: opening.id, deletedAt: null },
      select: { id: true },
    })
    if (existing) {
      throw createHttpError(
        409,
        'Esta apertura ya tiene un arqueo guardado. Revisa el historial y continúa con el cierre de caja.',
        'ARQUEO_CAJA_YA_REGISTRADO',
      )
    }

    return tx.arqueoCaja.create({
      data: {
        aperturaCajaId: opening.id,
        usuarioId: userId,
        montoSistemaEfectivo: toDecimal(expectedCashAmount, 2),
        montoDeclaradoEfectivo: toDecimal(countedCashAmount, 2),
        diferenciaEfectivo: toDecimal(differenceCashAmount, 2),
        observaciones: observations,
        createdById: userId,
        updatedById: userId,
      },
    })
  }, 'Esta apertura ya tiene un arqueo guardado. Revisa el historial y continúa con el cierre de caja.')

  return {
    success: true,
    cashCountId: cashCount.id,
    createdAt: formatDateTime(cashCount.fechaArqueo),
    expectedCashAmount,
    countedCashAmount,
    differenceCashAmount,
  }
}

export async function getCashCounts(request: FastifyRequest, query: CashCountsQuery) {
  await requirePermission(request, 'caja.read')
  const { branchId, companyId } = await resolveCashBranchScope(request, query.branchId)

  const opening = await prisma.aperturaCaja.findFirst({
    where: {
      id: query.openingId,
      deletedAt: null,
      caja: {
        deletedAt: null,
        sucursalId: branchId,
        sucursal: { empresaId: companyId },
      },
    },
    select: {
      id: true,
      usuarioId: true,
    },
  })

  if (!opening) {
    throw createHttpError(404, 'Apertura de caja no encontrada.')
  }

  // Un cajero no puede consultar los arqueos de la apertura de otro cajero de la
  // misma sucursal.
  await assertCashOpeningReadAccess(request, opening)

  const rows = await prisma.arqueoCaja.findMany({
    where: {
      deletedAt: null,
      aperturaCajaId: opening.id,
    },
    orderBy: { fechaArqueo: 'desc' },
    take: 20,
    select: {
      id: true,
      fechaArqueo: true,
      montoSistemaEfectivo: true,
      montoDeclaradoEfectivo: true,
      diferenciaEfectivo: true,
      observaciones: true,
      createdBy: { select: { nombres: true, apellidos: true } },
    },
  })

  return {
    openingId: opening.id,
    rows: rows.map((row) => ({
      id: row.id,
      createdAt: formatDateTime(row.fechaArqueo),
      expectedCashAmount: decimalToNumber(row.montoSistemaEfectivo),
      countedCashAmount: decimalToNumber(row.montoDeclaradoEfectivo),
      differenceCashAmount: decimalToNumber(row.diferenciaEfectivo),
      observations: row.observaciones ?? null,
      actorName: row.createdBy ? formatFullName(row.createdBy) : 'Sistema',
    })),
  }
}
