import {
  CodigoFormaPago,
  EstadoAperturaCaja,
  EstadoTurnoCaja,
  Prisma,
  TipoMovimientoCaja,
} from '@prisma/client'
import type { FastifyRequest } from 'fastify'
import {
  resolveTurnAperturaSelection,
  resolveTurnStartEligibility,
} from '../../lib/cashRegisterRules.js'
import {
  normalizeDeclaredAmount,
  resolveDeclaredDifference,
  resolveIncomingTurnRule,
  resolveTurnExpectedCash,
  type TurnLedgerMovement,
} from '../../lib/cashTurnCustody.js'
import {
  buildTurnDigitalSummary,
  isDigitalPaymentCode,
  resolveAdjustedDigitalSummary,
  resolveFinalizeTurnActorRule,
  type DigitalSummaryRow,
} from '../../lib/cashTurnDigitalSummary.js'
import { prisma } from '../../lib/prisma.js'
import {
  getAuthContext,
  requireBranchAuthContext,
  requireCanValidateCashTurns,
  requirePermission,
  type PlatformAuthContext,
} from '../../lib/auth.js'
import { isCashOpeningVisibleToUser } from '../../shared/cashDrawerAccess.js'

export type { TurnoCaja } from '@prisma/client'

function createHttpError(statusCode: number, message: string, code?: string) {
  const error = new Error(message) as Error & { statusCode: number; code?: string }
  error.statusCode = statusCode
  if (code) error.code = code
  return error
}

function decimalToNumber(value: Prisma.Decimal | null | undefined) {
  return Number(value ?? 0)
}

function toOptionalString(value?: string | null) {
  const normalized = value?.trim()
  return normalized ? normalized : undefined
}

function toDecimal14_2(value: number | null | undefined) {
  if (value == null || Number.isNaN(value)) return undefined
  return new Prisma.Decimal(Number(value).toFixed(2))
}

const turnoInclude = {
  aperturaCaja: {
    include: {
      caja: {
        select: {
          id: true,
          codigo: true,
          nombre: true,
          sucursalId: true,
          sucursal: {
            select: {
              id: true,
              nombre: true,
              empresaId: true,
            },
          },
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
  validadoPor: {
    select: {
      id: true,
      nombres: true,
      apellidos: true,
    },
  },
  finalizadoPor: {
    select: {
      id: true,
      nombres: true,
      apellidos: true,
    },
  },
  turnoAnterior: {
    select: {
      id: true,
      fechaInicio: true,
      fechaFin: true,
      estado: true,
      usuario: {
        select: {
          id: true,
          nombres: true,
          apellidos: true,
        },
      },
    },
  },
} satisfies Prisma.TurnoCajaInclude

export type TurnoCajaConRelaciones = Prisma.TurnoCajaGetPayload<{
  include: typeof turnoInclude
}>

function mapTurnoToResponse(
  t: TurnoCajaConRelaciones,
  expectedCash: number | null = null,
) {
  const montoValidado = t.montoValidado == null ? null : decimalToNumber(t.montoValidado)

  return {
    id: t.id,
    aperturaCajaId: t.aperturaCajaId,
    usuarioId: t.usuarioId,
    turnoAnteriorId: t.turnoAnteriorId,
    fechaInicio: t.fechaInicio.toISOString(),
    fechaFin: t.fechaFin ? t.fechaFin.toISOString() : null,
    estado: t.estado,
    montoRecibido: t.montoRecibido == null ? null : decimalToNumber(t.montoRecibido),
    montoEntregado: t.montoEntregado == null ? null : decimalToNumber(t.montoEntregado),
    diferenciaRelevo: t.diferenciaRelevo == null ? null : decimalToNumber(t.diferenciaRelevo),
    /**
     * Etapa 3C.7.3 (regla 7): efectivo esperado de ESTE turno. Es `null` cuando
     * no hay declaración inicial registrada (turnos históricos) porque no se
     * inventa un esperado sobre datos que nunca se capturaron.
     */
    expectedCash,
    /**
     * Regla 6 (Etapa 3C.7.3): importe contado/validado por ADMIN/SUPERVISOR.
     * Es independiente de `montoRecibido` y `montoEntregado`; nunca los
     * sobrescribe. `diferenciaValidacion` es `montoValidado - expectedCash`
     * y solo se calcula cuando ambos valores están disponibles.
     */
    montoValidado,
    diferenciaValidacion:
      montoValidado != null && expectedCash != null
        ? resolveDeclaredDifference({ declarado: montoValidado, esperado: expectedCash }).diferencia
        : null,
    observaciones: t.observaciones ?? null,
    validadoPorId: t.validadoPorId ?? null,
    fechaValidacion: t.fechaValidacion ? t.fechaValidacion.toISOString() : null,
    /**
     * Etapa 3C.7.3: auditoría de la finalización. `finalizacionExcepcional` es
     * `true` cuando un ADMIN/SUPERVISOR autorizado finalizó el turno de un
     * cajero que se retiró sin finalizar. En ese caso `montoContadoFinalizacion`
     * conserva el conteo del responsable y `montoEntregado` permanece nulo
     * (no se atribuye al cajero una declaración que no hizo).
     */
    finalizadoPorId: t.finalizadoPorId ?? null,
    finalizacionExcepcional: t.finalizacionExcepcional,
    motivoFinalizacionExcepcional: t.motivoFinalizacionExcepcional ?? null,
    montoContadoFinalizacion:
      t.montoContadoFinalizacion == null ? null : decimalToNumber(t.montoContadoFinalizacion),
    apertura: t.aperturaCaja
      ? {
          id: t.aperturaCaja.id,
          estado: t.aperturaCaja.estado,
          fechaApertura: t.aperturaCaja.fechaApertura.toISOString(),
          caja: t.aperturaCaja.caja,
        }
      : null,
    usuario: t.usuario,
    validadoPor: t.validadoPor ?? null,
    finalizadoPor: t.finalizadoPor ?? null,
    turnoAnterior: t.turnoAnterior,
  }
}

async function getLastTurnoForApertura(
  tx: Prisma.TransactionClient,
  aperturaCajaId: string,
) {
  return tx.turnoCaja.findFirst({
    where: {
      aperturaCajaId,
      deletedAt: null,
      estado: {
        not: EstadoTurnoCaja.ANULADO,
      },
    },
    orderBy: [{ fechaInicio: 'desc' }, { createdAt: 'desc' }],
    take: 1,
  })
}

/**
 * Etapa 3C.7.3 (regla 7) — Efectivo esperado por turno, resuelto en lote.
 *
 * El esperado de un turno parte del efectivo que el cajero entrante declaró al
 * iniciarlo (`montoRecibido`) y solo considera los movimientos en efectivo de
 * ESE turno (`turnoCajaId`). Los movimientos `APERTURA`/`CIERRE` se ignoran para
 * no duplicar el efectivo preexistente en la apertura física, y los medios
 * digitales se excluyen porque se concilian aparte.
 *
 * Se resuelve con una sola consulta de movimientos para todos los turnos del
 * lote, evitando N+1. Devuelve `null` para un turno sin declaración inicial
 * (turnos históricos previos a la captura obligatoria): no se inventa un
 * esperado sobre datos que nunca se registraron.
 */
export async function buildExpectedCashByTurnId(
  turnos: Array<{ id: string; montoRecibido: Prisma.Decimal | null }>,
): Promise<Map<string, number | null>> {
  const expectedByTurnId = new Map<string, number | null>()
  if (turnos.length === 0) return expectedByTurnId

  const turnoIds = turnos.map((turno) => turno.id)

  const [cashMethods, movements] = await Promise.all([
    prisma.formaPago.findMany({
      where: {
        deletedAt: null,
        activo: true,
        codigo: CodigoFormaPago.EFECTIVO,
      },
      select: { id: true },
    }),
    prisma.movimientoCaja.findMany({
      where: {
        deletedAt: null,
        turnoCajaId: { in: turnoIds },
      },
      select: {
        turnoCajaId: true,
        tipo: true,
        operacion: true,
        monto: true,
        formaPagoId: true,
      },
    }),
  ])

  const cashMethodIds = new Set(cashMethods.map((method) => method.id))
  const movementsByTurn = new Map<string, TurnLedgerMovement[]>()

  for (const movement of movements) {
    if (!movement.turnoCajaId) continue
    const ledger = movementsByTurn.get(movement.turnoCajaId) ?? []
    ledger.push({
      tipo: movement.tipo,
      operacion: movement.operacion,
      monto: decimalToNumber(movement.monto),
      // Mismo criterio que el resto del módulo de caja: sin forma de pago se
      // asume efectivo; los medios digitales se concilian aparte.
      esEfectivo: movement.formaPagoId == null || cashMethodIds.has(movement.formaPagoId),
    })
    movementsByTurn.set(movement.turnoCajaId, ledger)
  }

  for (const turno of turnos) {
    if (turno.montoRecibido == null) {
      expectedByTurnId.set(turno.id, null)
      continue
    }
    expectedByTurnId.set(
      turno.id,
      resolveTurnExpectedCash({
        montoInicialDeclarado: decimalToNumber(turno.montoRecibido),
        movimientos: movementsByTurn.get(turno.id) ?? [],
      }),
    )
  }

  return expectedByTurnId
}

/** Resuelve el esperado de un único turno ya cargado con `turnoInclude`. */
async function resolveExpectedCashForTurno(turno: {
  id: string
  montoRecibido: Prisma.Decimal | null
}): Promise<number | null> {
  const expectedByTurnId = await buildExpectedCashByTurnId([turno])
  return expectedByTurnId.get(turno.id) ?? null
}

function isSerializationError(err: unknown) {
  if (!err || typeof err !== 'object') return false
  const e = err as Record<string, unknown>
  if (e.code === 'P2034') return true
  const msg = String(e.message ?? '')
  return /(?:22023|25P02|40001|serialization failure|could not serialize)/i.test(msg)
}

export async function runSerializableTx<T>(
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
  onConflictMessage = 'Conflicto de concurrencia al procesar el turno de caja. Reinténtalo.',
): Promise<T> {
  try {
    return await prisma.$transaction(fn, {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      timeout: 15000,
    })
  } catch (err) {
    if (isSerializationError(err)) {
      throw createHttpError(
        409,
        onConflictMessage,
        'TURNO_SERIALIZATION_CONFLICT',
      )
    }
    throw err
  }
}

export async function assertNoActiveCashTurnForUser(
  db: Prisma.TransactionClient,
  { userId, branchId, companyId }: { userId: string; branchId: string; companyId: string },
) {
  const activeTurn = await db.turnoCaja.findFirst({
    where: {
      usuarioId: userId,
      deletedAt: null,
      estado: EstadoTurnoCaja.ACTIVO,
      aperturaCaja: {
        deletedAt: null,
        // Un turno solo cuenta como activo para bloquear nuevas operaciones si
        // su apertura sigue abierta. Si la apertura ya se cerró, un turno
        // inconsistente/histórico no debe bloquear una caja nueva.
        estado: EstadoAperturaCaja.ABIERTA,
        caja: {
          deletedAt: null,
          estado: 'ACTIVA',
          sucursalId: branchId,
          sucursal: { empresaId: companyId },
        },
      },
    },
    select: { id: true },
  })
  if (activeTurn) {
    throw createHttpError(
      409,
      'Ya tienes un turno de caja activo en esta sucursal. Finaliza tu turno actual antes de iniciar uno nuevo.',
      'TURNO_ACTIVO_DUPLICADO_POR_USUARIO',
    )
  }
}

export type StartTurnPayload = {
  aperturaCajaId?: string
  /** Regla 5: declaración obligatoria del efectivo que el entrante recibe. */
  montoRecibido: number
  observaciones?: string | null
}

export async function startTurn(request: FastifyRequest, payload: StartTurnPayload) {
  await requirePermission(request, 'caja.manage')
  const { userId, branchId, companyId } = await requireBranchAuthContext(request)

  // Cajas físicas con apertura abierta en la sucursal. El turno solo puede
  // iniciarse sobre una caja física que ya tenga apertura ABIERTA y NO tenga
  // otro turno activo. Si la apertura está abierta pero el turno anterior ya
  // finalizó (o quedó pendiente de validación), el siguiente turno SÍ puede
  // iniciarse según las reglas de continuidad del efectivo. El alcance siempre
  // se deduce en el servidor: nunca se acepta una caja de otra sucursal enviada
  // por el cliente.
  const candidateAperturas = await prisma.aperturaCaja.findMany({
    where: {
      deletedAt: null,
      estado: EstadoAperturaCaja.ABIERTA,
      caja: {
        deletedAt: null,
        estado: 'ACTIVA',
        sucursalId: branchId,
        sucursal: {
          empresaId: companyId,
        },
      },
    },
    orderBy: [{ fechaApertura: 'asc' }, { createdAt: 'asc' }],
    select: {
      id: true,
      fechaApertura: true,
      caja: { select: { estado: true } },
    },
  })

  const candidateAperturaIds = candidateAperturas.map((apertura) => apertura.id)
  const activeTurnsOnCandidates = candidateAperturaIds.length
    ? await prisma.turnoCaja.findMany({
        where: {
          aperturaCajaId: { in: candidateAperturaIds },
          deletedAt: null,
          estado: EstadoTurnoCaja.ACTIVO,
        },
        select: { aperturaCajaId: true, usuarioId: true },
      })
    : []
  const activeTurnUserByApertura = new Map(
    activeTurnsOnCandidates.map((turno) => [turno.aperturaCajaId, turno.usuarioId]),
  )

  const eligibleAperturas = candidateAperturas.filter(
    (apertura) =>
      resolveTurnStartEligibility({
        aperturaEstado: 'ABIERTA',
        cajaActiva: apertura.caja.estado === 'ACTIVA',
        turnoActivoUsuarioId: activeTurnUserByApertura.get(apertura.id) ?? null,
        requestingUserId: userId,
      }).eligible,
  )

  const selection = resolveTurnAperturaSelection({
    requestedAperturaId: payload.aperturaCajaId,
    eligibleAperturas,
  })

  if (!selection.ok) {
    const statusCode = selection.reason === 'SELECTION_REQUIRED' ? 400 : 409
    const code =
      selection.reason === 'NONE_ELIGIBLE'
        ? 'TURNO_SIN_CAJA_ELEGIBLE'
        : selection.reason === 'SELECTION_REQUIRED'
          ? 'TURNO_CAJA_SELECCION_REQUERIDA'
          : 'TURNO_CAJA_NO_ELEGIBLE'
    throw createHttpError(statusCode, selection.message, code)
  }

  const apertura = candidateAperturas.find((a) => a.id === selection.aperturaCajaId)
  if (!apertura) {
    throw createHttpError(
      409,
      'La caja física seleccionada dejó de estar disponible para iniciar turno.',
      'TURNO_CAJA_NO_ELEGIBLE',
    )
  }

  // El cambio de día no bloquea la apertura: se puede iniciar un turno sobre una
  // apertura abierta aunque sea de un día anterior. El cierre físico queda
  // supeditado exclusivamente a la acción explícita de un ADMIN/SUPERVISOR.
  const result = await runSerializableTx(async (tx) => {
    await assertNoActiveCashTurnForUser(tx, { userId, branchId, companyId })

    const anyActiveOnOpening = await tx.turnoCaja.findFirst({
      where: {
        aperturaCajaId: apertura.id,
        deletedAt: null,
        estado: EstadoTurnoCaja.ACTIVO,
      },
    })
    if (anyActiveOnOpening && anyActiveOnOpening.usuarioId !== userId) {
      throw createHttpError(
        409,
        'Existe otro turno activo para la misma apertura. Finaliza el turno en curso antes de iniciar un relevo.',
        'TURNO_ACTIVO_DUPLICADO_POR_APERTURA',
      )
    }

    const previousTurn = await getLastTurnoForApertura(tx, apertura.id)
    const turnoAnteriorId = previousTurn ? previousTurn.id : null

    // Regla 5: el cajero entrante debe declarar obligatoriamente cuánto efectivo
    // encuentra, incluso si el turno anterior sigue pendiente de validación o
    // terminó horas antes. La declaración queda inmutable una vez registrada.
    const montoRecibidoNum = normalizeDeclaredAmount(payload.montoRecibido)
    if (montoRecibidoNum === null) {
      throw createHttpError(
        400,
        'Debes declarar el efectivo que recibes al iniciar el turno.',
        'TURNO_DECLARACION_ENTRANTE_REQUERIDA',
      )
    }

    const observaciones = toOptionalString(payload.observaciones)

    // Regla de inicio del turno entrante: solo se compara como relevo directo
    // cuando el turno anterior sigue PENDIENTE_VALIDACION y tiene monto
    // declarado. Si difiere, se exigen observaciones que expliquen la
    // diferencia. Si el turno anterior ya fue validado, el importe declarado por
    // el entrante se maneja con ADMIN/SUPERVISOR y NO se compara ni se re-valida
    // el turno previo.
    const rule = resolveIncomingTurnRule({
      previousEstado: previousTurn?.estado ?? null,
      montoEntregado:
        previousTurn?.montoEntregado == null ? null : decimalToNumber(previousTurn.montoEntregado),
      montoRecibido: montoRecibidoNum,
    })

    if (rule.requiereObservaciones && !observaciones) {
      throw createHttpError(
        400,
        'Los montos declarados difieren. Registra observaciones que expliquen la diferencia antes de iniciar el turno.',
        'TURNO_OBSERVACIONES_DIFERENCIA_REQUERIDAS',
      )
    }

    // Reglas 6 y 9: la diferencia de relevo solo compara las declaraciones del
    // saliente (`montoEntregado`) y del entrante (`montoRecibido`). No crea
    // efectivo, no duplica el contable y no sobrescribe ninguna declaración.
    const diferenciaRelevo =
      rule.compararConSaliente && rule.diferenciaRelevo != null
        ? toDecimal14_2(rule.diferenciaRelevo)
        : undefined

    const created = await tx.turnoCaja.create({
      data: {
        aperturaCajaId: apertura.id,
        usuarioId: userId,
        turnoAnteriorId,
        estado: EstadoTurnoCaja.ACTIVO,
        montoRecibido: toDecimal14_2(montoRecibidoNum),
        diferenciaRelevo,
        observaciones,
      },
      include: turnoInclude,
    })

    return created
  }, 'Conflicto de concurrencia al iniciar el turno. Reinténtalo.')

  const created = result as TurnoCajaConRelaciones
  return mapTurnoToResponse(created, await resolveExpectedCashForTurno(created))
}

export type GetActiveTurnForUserPayload = {
  aperturaCajaId?: string
}

export async function getActiveTurnForUser(request: FastifyRequest, payload?: GetActiveTurnForUserPayload) {
  await requirePermission(request, 'caja.read')
  const { userId, branchId, companyId } = await requireBranchAuthContext(request)

  const where: Prisma.TurnoCajaWhereInput = {
    usuarioId: userId,
    deletedAt: null,
    estado: EstadoTurnoCaja.ACTIVO,
    aperturaCaja: {
      deletedAt: null,
      estado: EstadoAperturaCaja.ABIERTA,
      caja: {
        deletedAt: null,
        estado: 'ACTIVA',
        sucursalId: branchId,
        sucursal: {
          empresaId: companyId,
        },
      },
    },
  }

  if (payload?.aperturaCajaId) {
    where.aperturaCajaId = payload.aperturaCajaId
  }

  const turno = await prisma.turnoCaja.findFirst({
    where,
    include: turnoInclude,
    orderBy: [{ fechaInicio: 'desc' }, { createdAt: 'desc' }],
  })

  if (!turno) {
    return null
  }

  const mapped = turno as TurnoCajaConRelaciones
  return mapTurnoToResponse(mapped, await resolveExpectedCashForTurno(mapped))
}

export type GetLastTurnForOpeningPayload = {
  aperturaCajaId: string
}

/**
 * Último turno (no anulado) de una apertura física, para que el cajero entrante
 * vea cuánto declaró el saliente antes de iniciar su propio turno (Etapa
 * 3C.7.3). Es solo lectura: no valida, no libera ni modifica el turno previo.
 */
export async function getLastTurnForOpening(
  request: FastifyRequest,
  payload: GetLastTurnForOpeningPayload,
) {
  await requirePermission(request, 'caja.read')
  const { branchId, companyId } = await requireBranchAuthContext(request)

  const aperturaCajaId = payload.aperturaCajaId?.trim()
  if (!aperturaCajaId) {
    throw createHttpError(
      400,
      'El identificador de la apertura de caja es obligatorio.',
      'TURNO_APERTURA_ID_REQUERIDO',
    )
  }

  // La apertura debe pertenecer a la sucursal/empresa del usuario autenticado.
  const apertura = await prisma.aperturaCaja.findFirst({
    where: {
      id: aperturaCajaId,
      deletedAt: null,
      caja: {
        deletedAt: null,
        estado: 'ACTIVA',
        sucursalId: branchId,
        sucursal: {
          empresaId: companyId,
        },
      },
    },
    select: { id: true },
  })

  if (!apertura) {
    throw createHttpError(
      404,
      'No existe una apertura de caja válida para la sucursal con el identificador indicado.',
      'TURNO_APERTURA_INVALIDA',
    )
  }

  const turno = await getLastTurnoForApertura(prisma, aperturaCajaId)
  if (!turno) {
    return { turno: null }
  }

  const mapped = turno as TurnoCajaConRelaciones
  return { turno: mapTurnoToResponse(mapped, await resolveExpectedCashForTurno(mapped)) }
}

export type TurnStartOption = {
  aperturaCajaId: string
  caja: { id: string; codigo: string; nombre: string }
  sucursal: { id: string; nombre: string }
  fechaApertura: string
  /** Contexto mínimo del turno anterior para continuar una caja compartida. */
  turnoAnterior: {
    id: string
    estado: EstadoTurnoCaja
    montoEntregado: number | null
    fechaFin: string | null
  } | null
}

export type TurnStartOptionsResponse = {
  options: TurnStartOption[]
}

/**
 * Cajas físicas en las que el cajero autenticado puede iniciar un turno:
 * apertura ABIERTA, caja activa y sin otro turno activo. La visibilidad se
 * limita a las cajas de la sucursal/empresa del usuario (calculadas en el
 * servidor) y solo se expone el contexto mínimo del turno anterior: su estado y
 * el efectivo que declaró al finalizar. No se listan aperturas históricas ni
 * otras sucursales.
 */
export async function getTurnStartOptions(
  request: FastifyRequest,
): Promise<TurnStartOptionsResponse> {
  await requirePermission(request, 'caja.read')
  const { userId, branchId, companyId } = await requireBranchAuthContext(request)

  const aperturas = await prisma.aperturaCaja.findMany({
    where: {
      deletedAt: null,
      estado: EstadoAperturaCaja.ABIERTA,
      caja: {
        deletedAt: null,
        estado: 'ACTIVA',
        sucursalId: branchId,
        sucursal: { deletedAt: null, empresaId: companyId },
      },
    },
    orderBy: [{ fechaApertura: 'asc' }, { createdAt: 'asc' }],
    select: {
      id: true,
      fechaApertura: true,
      caja: {
        select: {
          id: true,
          codigo: true,
          nombre: true,
          estado: true,
          sucursal: { select: { id: true, nombre: true } },
        },
      },
    },
  })

  const aperturaIds = aperturas.map((apertura) => apertura.id)

  const activeTurns = aperturaIds.length
    ? await prisma.turnoCaja.findMany({
        where: {
          aperturaCajaId: { in: aperturaIds },
          deletedAt: null,
          estado: EstadoTurnoCaja.ACTIVO,
        },
        select: { aperturaCajaId: true, usuarioId: true },
      })
    : []

  const previousTurns = aperturaIds.length
    ? await prisma.turnoCaja.findMany({
        where: {
          aperturaCajaId: { in: aperturaIds },
          deletedAt: null,
          estado: { not: EstadoTurnoCaja.ANULADO },
        },
        orderBy: [{ fechaInicio: 'desc' }, { createdAt: 'desc' }],
        select: {
          id: true,
          aperturaCajaId: true,
          estado: true,
          montoEntregado: true,
          fechaFin: true,
        },
      })
    : []

  const activeTurnUserByApertura = new Map(
    activeTurns.map((turno) => [turno.aperturaCajaId, turno.usuarioId]),
  )

  const lastTurnByApertura = new Map<string, (typeof previousTurns)[number]>()
  for (const turno of previousTurns) {
    if (!lastTurnByApertura.has(turno.aperturaCajaId)) {
      lastTurnByApertura.set(turno.aperturaCajaId, turno)
    }
  }

  const options: TurnStartOption[] = aperturas
    .filter(
      (apertura) =>
        resolveTurnStartEligibility({
          aperturaEstado: 'ABIERTA',
          cajaActiva: apertura.caja.estado === 'ACTIVA',
          turnoActivoUsuarioId: activeTurnUserByApertura.get(apertura.id) ?? null,
          requestingUserId: userId,
        }).eligible,
    )
    .map((apertura) => {
      const last = lastTurnByApertura.get(apertura.id)
      return {
        aperturaCajaId: apertura.id,
        caja: {
          id: apertura.caja.id,
          codigo: apertura.caja.codigo,
          nombre: apertura.caja.nombre,
        },
        sucursal: {
          id: apertura.caja.sucursal.id,
          nombre: apertura.caja.sucursal.nombre,
        },
        fechaApertura: apertura.fechaApertura.toISOString(),
        turnoAnterior: last
          ? {
              id: last.id,
              estado: last.estado,
              montoEntregado:
                last.montoEntregado == null ? null : decimalToNumber(last.montoEntregado),
              fechaFin: last.fechaFin ? last.fechaFin.toISOString() : null,
            }
          : null,
      }
    })

  return { options }
}

export type FinalizeTurnPayload = {
  turnoId: string
  /** Sucursal de un turno ajeno que un responsable finaliza excepcionalmente. */
  sucursalId?: string
  /**
   * Efectivo que el cajero declara que deja en la caja al finalizar SU turno.
   * Obligatorio en la finalización normal; se omite en la finalización
   * excepcional porque el cajero no declaró nada.
   */
  montoEntregado?: number | null
  /**
   * Motivo obligatorio en la finalización excepcional por ADMIN/SUPERVISOR:
   * deja constancia de por qué el responsable finalizó un turno ajeno.
   */
  motivo?: string | null
  /**
   * Conteo del efectivo realizado por el responsable en la finalización
   * excepcional. NO es la declaración del cajero (`montoEntregado`), que
   * permanece nula en ese caso.
   */
  montoContadoResponsable?: number | null
  observaciones?: string | null
}

/**
 * Congela el resumen digital del turno al cierre (snapshot inmutable).
 *
 * Se calcula desde los movimientos VENTA/INGRESO del turno con medio de pago
 * digital, excluyendo el efectivo y el vuelto (que es VENTA/EGRESO). No crea
 * movimientos, ventas ni ingresos: es meramente informativo. Solo se invoca
 * dentro de la transacción serializable que finaliza un turno ACTIVO, por lo que
 * no puede duplicarse.
 */
async function persistTurnDigitalSummary(
  tx: Prisma.TransactionClient,
  turnoCajaId: string,
  fechaCierre: Date,
) {
  const movimientos = await tx.movimientoCaja.findMany({
    where: {
      deletedAt: null,
      turnoCajaId,
      tipo: { in: [TipoMovimientoCaja.VENTA, TipoMovimientoCaja.INGRESO] },
    },
    select: {
      tipo: true,
      operacion: true,
      monto: true,
      formaPagoId: true,
      formaPago: { select: { codigo: true, nombre: true } },
    },
  })

  const summary = buildTurnDigitalSummary({
    movimientos: movimientos.map((movement) => ({
      tipo: movement.tipo,
      operacion: movement.operacion,
      monto: decimalToNumber(movement.monto),
      formaPagoId: movement.formaPagoId,
      codigoFormaPago: movement.formaPago?.codigo ?? null,
      nombreFormaPago: movement.formaPago?.nombre ?? null,
    })),
  })

  if (summary.rows.length > 0) {
    await tx.turnoCajaResumenDigital.createMany({
      data: summary.rows.map((row) => ({
        turnoCajaId,
        formaPagoId: row.formaPagoId,
        codigoFormaPago: row.codigoFormaPago as CodigoFormaPago,
        nombreFormaPago: row.nombreFormaPago,
        monto: toDecimal14_2(row.monto) ?? new Prisma.Decimal(0),
        operaciones: row.operaciones,
        fechaCierre,
      })),
    })
  }

  return summary
}

export async function finalizeTurn(request: FastifyRequest, payload: FinalizeTurnPayload) {
  await requirePermission(request, 'caja.manage')
  const auth = await requireBranchAuthContext(request)
  const { userId, branchId, companyId } = auth

  const turnoId = payload.turnoId?.trim()
  if (!turnoId) {
    throw createHttpError(400, 'El identificador del turno es obligatorio.', 'TURNO_ID_REQUERIDO')
  }

  const observaciones = toOptionalString(payload.observaciones)
  const targetBranchId = payload.sucursalId?.trim() || branchId
  if (targetBranchId !== branchId) {
    await requirePermission(request, 'caja.cierre.manage')
    await requireCanValidateCashTurns(request)
    const authorizedBranchIds = await getSupervisionBranchIds(auth, 'operate')
    if (!authorizedBranchIds.includes(targetBranchId)) {
      throw createHttpError(403, 'No tienes acceso para gestionar turnos de esta sucursal.', 'SUCURSAL_FUERA_DE_ALCANCE')
    }
  }

  const updated = await runSerializableTx(async (tx) => {
    const turno = await tx.turnoCaja.findFirst({
      where: {
        id: turnoId,
        deletedAt: null,
        aperturaCaja: {
          deletedAt: null,
          estado: EstadoAperturaCaja.ABIERTA,
          caja: {
            deletedAt: null,
            estado: 'ACTIVA',
            sucursalId: targetBranchId,
            sucursal: {
              empresaId: companyId,
            },
          },
        },
      },
    })
    if (!turno) {
      throw createHttpError(
        409,
        'El turno no existe, no pertenece a la sucursal activa o la apertura de caja ya está cerrada definitivamente.',
        'TURNO_INEXISTENTE_O_APERTURA_CERRADA',
      )
    }
    // Doble finalización: solo se puede finalizar un turno ACTIVO. La transacción
    // serializable garantiza que dos intentos concurrentes no lo finalicen dos veces.
    if (turno.estado !== EstadoTurnoCaja.ACTIVO) {
      throw createHttpError(
        409,
        `No se puede finalizar un turno en estado ${turno.estado}.`,
        'TURNO_NO_ACTIVO',
      )
    }

    // Regla de actor: el cajero finaliza su propio turno. Un actor distinto solo
    // puede hacerlo EXCEPCIONALMENTE y requiere permiso de validación de turnos
    // (ADMIN/SUPERVISOR autorizado). En ese caso NO se le atribuye al cajero una
    // declaración que no hizo.
    let actorCanFinalizeOthers = false
    if (turno.usuarioId !== userId) {
      await requirePermission(request, 'caja.cierre.manage')
      await requireCanValidateCashTurns(request)
      actorCanFinalizeOthers = true
    }

    const actorRule = resolveFinalizeTurnActorRule({
      actorUserId: userId,
      ownerUserId: turno.usuarioId,
      actorCanFinalizeOthers,
    })
    if (!actorRule.permitido) {
      throw createHttpError(
        403,
        'Solo puedes finalizar tu propio turno de caja.',
        'TURNO_AJENO_NO_FINALIZABLE',
      )
    }

    const now = new Date()
    let data: Prisma.TurnoCajaUncheckedUpdateInput

    if (!actorRule.excepcional) {
      const montoEntregadoNum = Number(payload.montoEntregado)
      if (
        payload.montoEntregado == null ||
        Number.isNaN(montoEntregadoNum) ||
        montoEntregadoNum < 0
      ) {
        throw createHttpError(
          400,
          'El monto entregado es obligatorio y no puede ser negativo.',
          'TURNO_MONTO_ENTREGADO_INVALIDO',
        )
      }
      data = {
        fechaFin: now,
        estado: EstadoTurnoCaja.PENDIENTE_VALIDACION,
        montoEntregado: toDecimal14_2(montoEntregadoNum),
        finalizadoPorId: userId,
        finalizacionExcepcional: false,
        observaciones,
      }
    } else {
      const motivo = toOptionalString(payload.motivo)
      if (!motivo) {
        throw createHttpError(
          400,
          'Debes registrar el motivo de la finalización excepcional del turno.',
          'TURNO_MOTIVO_EXCEPCIONAL_REQUERIDO',
        )
      }

      let montoContado: Prisma.Decimal | undefined
      if (payload.montoContadoResponsable != null) {
        const contadoNum = normalizeDeclaredAmount(payload.montoContadoResponsable)
        if (contadoNum === null) {
          throw createHttpError(
            400,
            'El efectivo contado por el responsable no puede ser negativo.',
            'TURNO_MONTO_CONTADO_INVALIDO',
          )
        }
        montoContado = toDecimal14_2(contadoNum)
      }

      // Constancia: quién, cuándo y por qué. `montoEntregado` NO se escribe: el
      // cajero no declaró y no se le atribuye una declaración inexistente.
      const constancia = [
        '[Finalización excepcional]',
        `Responsable: ${userId}.`,
        `Cajero del turno: ${turno.usuarioId}.`,
        `Fecha: ${now.toISOString()}.`,
        `Motivo: ${motivo}.`,
      ].join(' ')

      data = {
        fechaFin: now,
        estado: EstadoTurnoCaja.PENDIENTE_VALIDACION,
        finalizadoPorId: userId,
        finalizacionExcepcional: true,
        motivoFinalizacionExcepcional: motivo,
        ...(montoContado ? { montoContadoFinalizacion: montoContado } : {}),
        observaciones: observaciones ? `${constancia}\n${observaciones}` : constancia,
      }
    }

    const updatedTurno = await tx.turnoCaja.update({
      where: { id: turno.id },
      data,
      include: turnoInclude,
    })

    // Resumen digital informativo, congelado al cierre. No crea movimientos.
    await persistTurnDigitalSummary(tx, updatedTurno.id, now)

    return updatedTurno
  }, 'Conflicto de concurrencia al finalizar el turno. Reinténtalo.')

  const finalized = updated as TurnoCajaConRelaciones
  return {
    turno: mapTurnoToResponse(finalized, await resolveExpectedCashForTurno(finalized)),
    digitalSummary: await getDigitalSummaryForTurn(finalized.id),
  }
}

export type TurnDigitalSummaryAdjustmentItem = {
  id: string
  formaPagoId: string | null
  codigoFormaPago: string | null
  ventaId: string | null
  tipo: string
  monto: number
  motivo: string | null
  usuarioId: string
  fechaAjuste: string
}

export type TurnDigitalSummaryResponse = {
  turnoId: string
  /** Resumen congelado al cierre (sin ajustes posteriores). */
  alCierre: DigitalSummaryRow[]
  totalAlCierre: number
  /** Desglose vigente = al cierre + ajustes posteriores. */
  rowsActuales: DigitalSummaryRow[]
  totalActual: number
  ajustes: TurnDigitalSummaryAdjustmentItem[]
  totalAjustes: number
  fechaCierre: string | null
}

/**
 * Resumen digital de un turno: valor congelado al cierre + ajustes posteriores.
 *
 * Es solo lectura. No valida, no concilia y no crea movimientos. El cajero puede
 * consultarlo; la conciliación queda reservada a ADMIN/SUPERVISOR autorizado.
 */
async function getDigitalSummaryForTurn(turnoCajaId: string): Promise<TurnDigitalSummaryResponse> {
  const [snapshot, ajustes, turno] = await Promise.all([
    prisma.turnoCajaResumenDigital.findMany({
      where: { turnoCajaId, deletedAt: null },
      orderBy: [{ codigoFormaPago: 'asc' }, { formaPagoId: 'asc' }],
    }),
    prisma.turnoCajaAjusteDigital.findMany({
      where: { turnoCajaId },
      orderBy: [{ fechaAjuste: 'asc' }, { createdAt: 'asc' }],
    }),
    prisma.turnoCaja.findUnique({
      where: { id: turnoCajaId },
      select: { fechaFin: true, fechaValidacion: true },
    }),
  ])

  const alCierre: DigitalSummaryRow[] = snapshot.map((row) => ({
    formaPagoId: row.formaPagoId,
    codigoFormaPago: row.codigoFormaPago as string,
    nombreFormaPago: row.nombreFormaPago,
    monto: decimalToNumber(row.monto),
    operaciones: row.operaciones,
  }))

  const ajustesItems: TurnDigitalSummaryAdjustmentItem[] = ajustes.map((row) => ({
    id: row.id,
    formaPagoId: row.formaPagoId ?? null,
    codigoFormaPago: row.codigoFormaPago ?? null,
    ventaId: row.ventaId ?? null,
    tipo: row.tipo,
    monto: decimalToNumber(row.monto),
    motivo: row.motivo ?? null,
    usuarioId: row.usuarioId,
    fechaAjuste: row.fechaAjuste.toISOString(),
  }))

  const adjusted = resolveAdjustedDigitalSummary({
    alCierre,
    ajustes: ajustesItems.map((item) => ({
      formaPagoId: item.formaPagoId,
      codigoFormaPago: item.codigoFormaPago,
      monto: item.monto,
    })),
  })

  return {
    turnoId: turnoCajaId,
    alCierre,
    totalAlCierre: adjusted.totalAlCierre,
    rowsActuales: adjusted.rows,
    totalActual: adjusted.totalActual,
    ajustes: ajustesItems,
    totalAjustes: adjusted.totalAjustes,
    fechaCierre: turno?.fechaFin ? turno.fechaFin.toISOString() : null,
  }
}

export type GetTurnDigitalSummaryPayload = {
  turnoId: string
}

/**
 * Guard de lectura de un turno concreto. Un no supervisor solo puede consultar
 * el resumen digital de sus propios turnos o de la apertura donde tiene un turno
 * ACTIVO (relevo en una caja compartida). No habilita consultar el resumen de
 * turnos ajenos de la misma sucursal.
 */
async function assertTurnReadAccess(
  request: FastifyRequest,
  turno: { usuarioId: string; aperturaCajaId: string },
): Promise<void> {
  const { userId } = await requireBranchAuthContext(request)
  if (turno.usuarioId === userId) return

  const authCtx = await getAuthContext(request)
  const canSupervise = Boolean(
    authCtx.isPlatformAdmin ||
      (Array.isArray(authCtx.permissions) &&
        (authCtx.permissions.includes('*') ||
          authCtx.permissions.includes('caja.turnos.supervisar'))),
  )
  if (canSupervise) return

  const ownActiveTurn = await prisma.turnoCaja.findFirst({
    where: {
      aperturaCajaId: turno.aperturaCajaId,
      usuarioId: userId,
      deletedAt: null,
      estado: EstadoTurnoCaja.ACTIVO,
    },
    select: { id: true },
  })

  if (
    isCashOpeningVisibleToUser({
      openingId: turno.aperturaCajaId,
      ownerUserId: turno.usuarioId,
      currentUserId: userId,
      activeTurnOpeningIds: new Set(ownActiveTurn ? [turno.aperturaCajaId] : []),
      canSupervise: false,
    })
  ) {
    return
  }

  throw createHttpError(
    403,
    'No tienes autorización para consultar el resumen de este turno.',
    'TURNO_AJENO_NO_AUTORIZADO',
  )
}

/**
 * Consulta informativa del resumen digital de un turno (solo lectura).
 *
 * Valida que el turno pertenezca a la sucursal/empresa del usuario autenticado y
 * que el usuario pueda verlo: un CAJERO solo accede a sus propios turnos o a la
 * apertura donde tiene un turno ACTIVO; el resumen de turnos ajenos queda
 * reservado a la supervisión. No modifica ni concilia nada.
 */
export async function getTurnDigitalSummary(
  request: FastifyRequest,
  payload: GetTurnDigitalSummaryPayload,
): Promise<TurnDigitalSummaryResponse> {
  await requirePermission(request, 'caja.read')
  const { branchId, companyId } = await requireBranchAuthContext(request)

  const turnoId = payload.turnoId?.trim()
  if (!turnoId) {
    throw createHttpError(400, 'El identificador del turno es obligatorio.', 'TURNO_ID_REQUERIDO')
  }

  const turno = await prisma.turnoCaja.findFirst({
    where: {
      id: turnoId,
      deletedAt: null,
      aperturaCaja: {
        deletedAt: null,
        caja: {
          deletedAt: null,
          estado: 'ACTIVA',
          sucursalId: branchId,
          sucursal: { empresaId: companyId },
        },
      },
    },
    select: { id: true, usuarioId: true, aperturaCajaId: true },
  })
  if (!turno) {
    throw createHttpError(
      404,
      'El turno no existe o no pertenece a la sucursal activa.',
      'TURNO_INEXISTENTE_O_SUCURSAL_INVALIDA',
    )
  }

  await assertTurnReadAccess(request, turno)

  return getDigitalSummaryForTurn(turno.id)
}

export type RegisterDigitalAdjustmentPayload = {
  turnoId: string
  formaPagoId?: string | null
  codigoFormaPago?: string | null
  ventaId?: string | null
  tipo: 'ANULACION' | 'EDICION'
  /** Delta con signo aplicado al resumen (negativo reduce el total digital). */
  monto: number
  motivo?: string | null
}

/**
 * Registra un ajuste posterior al cierre del resumen digital de un turno.
 *
 * Reservado a ADMIN/SUPERVISOR autorizado. No sobrescribe el snapshot original
 * ni crea movimientos de caja: solo deja trazabilidad del cambio.
 */
export async function registerTurnDigitalAdjustment(
  request: FastifyRequest,
  payload: RegisterDigitalAdjustmentPayload,
) {
  await requirePermission(request, 'caja.turnos.supervisar')
  await requireCanValidateCashTurns(request)
  const auth = await requireBranchAuthContext(request)
  const { userId, companyId } = auth

  const turnoId = payload.turnoId?.trim()
  if (!turnoId) {
    throw createHttpError(400, 'El identificador del turno es obligatorio.', 'TURNO_ID_REQUERIDO')
  }

  const monto = Number(payload.monto)
  if (!Number.isFinite(monto) || monto === 0) {
    throw createHttpError(
      400,
      'El monto del ajuste debe ser un número distinto de cero.',
      'TURNO_AJUSTE_MONTO_INVALIDO',
    )
  }
  if (!payload.formaPagoId) {
    throw createHttpError(
      400,
      'El ajuste debe indicar la forma de pago afectada.',
      'TURNO_AJUSTE_FORMA_PAGO_REQUERIDA',
    )
  }

  const authorizedBranchIds = await getSupervisionBranchIds(auth, 'operate')

  const turno = await prisma.turnoCaja.findFirst({
    where: {
      id: turnoId,
      deletedAt: null,
      aperturaCaja: {
        deletedAt: null,
        caja: {
          deletedAt: null,
          estado: 'ACTIVA',
          sucursal: {
            deletedAt: null,
            activo: true,
            empresaId: companyId,
          },
        },
      },
    },
    include: {
      aperturaCaja: { select: { caja: { select: { sucursalId: true } } } },
    },
  })
  if (!turno) {
    throw createHttpError(
      404,
      'El turno no existe o pertenece a otra empresa.',
      'TURNO_INEXISTENTE_O_EMPRESA_INVALIDA',
    )
  }

  const turnoSucursalId = turno.aperturaCaja?.caja?.sucursalId ?? null
  if (!turnoSucursalId || !authorizedBranchIds.includes(turnoSucursalId)) {
    throw createHttpError(
      403,
      'No tienes autorización para ajustar el resumen digital de turnos de esa sucursal.',
      'AJUSTE_DIGITAL_SUCURSAL_NO_AUTORIZADA',
    )
  }

  const codigoFormaPago =
    payload.codigoFormaPago != null && isDigitalPaymentCode(payload.codigoFormaPago)
      ? (payload.codigoFormaPago as CodigoFormaPago)
      : undefined

  const created = await prisma.turnoCajaAjusteDigital.create({
    data: {
      turnoCajaId: turno.id,
      formaPagoId: payload.formaPagoId,
      codigoFormaPago,
      ventaId: toOptionalString(payload.ventaId) ?? null,
      tipo: payload.tipo,
      monto: toDecimal14_2(monto) ?? new Prisma.Decimal(0),
      motivo: toOptionalString(payload.motivo) ?? null,
      usuarioId: userId,
    },
  })

  return {
    id: created.id,
    turnoId: created.turnoCajaId,
    formaPagoId: created.formaPagoId ?? null,
    tipo: created.tipo,
    monto: decimalToNumber(created.monto),
    fechaAjuste: created.fechaAjuste.toISOString(),
  }
}

/**
 * Registra, de forma automática, un ajuste posterior al cierre cuando una venta
 * ya resumida en un turno se anula o edita.
 *
 * Solo aplica a pagos digitales cuyo movimiento original quedó asociado a un
 * turno YA finalizado (con snapshot). Si el turno aún está activo, la reversión
 * ya vive en el libro de caja y no se crea ningún ajuste de resumen. No crea
 * movimientos de caja.
 */
export async function recordDigitalSummaryAdjustmentForReverseMovement(
  tx: Prisma.TransactionClient,
  input: {
    turnoCajaId: string | null | undefined
    formaPagoId: string | null | undefined
    codigoFormaPago: string | null | undefined
    monto: number
    ventaId: string
    usuarioId: string
    tipo?: 'ANULACION' | 'EDICION'
    motivo?: string | null
  },
): Promise<void> {
  if (!input.turnoCajaId || !input.formaPagoId) return
  if (!isDigitalPaymentCode(input.codigoFormaPago)) return

  const snapshot = await tx.turnoCajaResumenDigital.findFirst({
    where: {
      turnoCajaId: input.turnoCajaId,
      formaPagoId: input.formaPagoId,
      deletedAt: null,
    },
    select: { id: true },
  })
  if (!snapshot) return

  const monto = Math.abs(Number(input.monto))
  if (!Number.isFinite(monto) || monto <= 0) return

  await tx.turnoCajaAjusteDigital.create({
    data: {
      turnoCajaId: input.turnoCajaId,
      formaPagoId: input.formaPagoId,
      codigoFormaPago: input.codigoFormaPago as CodigoFormaPago,
      ventaId: input.ventaId,
      tipo: input.tipo ?? 'ANULACION',
      monto: toDecimal14_2(-monto) ?? new Prisma.Decimal(0),
      motivo: toOptionalString(input.motivo) ?? 'Anulación de venta',
      usuarioId: input.usuarioId,
    },
  })
}

/**
 * Sucursales autorizadas del usuario dentro de la empresa autenticada.
 *
 * Los supervisores se limitan a la sucursal de su sesión. Los administradores
 * consultan las sucursales activas de su empresa y operan en las que tengan asignadas.
 */
async function getSupervisionBranchIds(
  { userId, companyId, roles }: PlatformAuthContext,
  _mode: 'read' | 'operate',
): Promise<string[]> {
  const isCompanyAdmin = roles.some(
    (role) => role === 'ADMIN_BOTICA' || role === 'ADMIN_SERVICIO_TECNICO' ||
      role === 'ADMIN_EMPRESA' || role === 'ADMIN',
  )
  if (isCompanyAdmin) {
    const branches = await prisma.sucursal.findMany({
      where: { empresaId: companyId, activo: true, deletedAt: null },
      select: { id: true },
    })
    return branches.map((branch) => branch.id)
  }

  const memberships = await prisma.usuarioSucursal.findMany({
    where: {
      usuarioId: userId,
      activo: true,
      deletedAt: null,
      sucursal: {
        deletedAt: null,
        activo: true,
        empresaId: companyId,
      },
    },
    select: { sucursalId: true },
  })

  return Array.from(new Set(memberships.map((membership) => membership.sucursalId)))
}

export type GetPendingTurnsPayload = {
  sucursalId?: string
  page?: number
  pageSize?: number
}

export type PendingTurnItem = ReturnType<typeof mapTurnoToResponse>

export type PendingTurnsResult = {
  items: PendingTurnItem[]
  pagination: {
    page: number
    pageSize: number
    totalItems: number
    totalPages: number
  }
}

/**
 * Lista los turnos pendientes de validación de las sucursales que el usuario
 * tiene autorizadas dentro de la empresa autenticada.
 *
 * El servidor valida cualquier sucursal solicitada contra el alcance de
 * supervisión del usuario en la empresa.
 */
export async function getPendingTurns(
  request: FastifyRequest,
  payload: GetPendingTurnsPayload = {},
): Promise<PendingTurnsResult> {
  await requirePermission(request, 'caja.turnos.supervisar')
  const auth = await requireBranchAuthContext(request)
  const { companyId } = auth
  const authorizedBranchIds = await getSupervisionBranchIds(auth, 'read')

  const requestedBranchId = payload.sucursalId?.trim() || undefined
  if (requestedBranchId && !authorizedBranchIds.includes(requestedBranchId)) {
    throw createHttpError(
      403,
      'No tienes autorización para consultar turnos de la sucursal indicada.',
      'TURNO_SUCURSAL_NO_AUTORIZADA',
    )
  }

  const page = Math.max(1, payload.page ?? 1)
  const pageSize = Math.min(100, Math.max(1, payload.pageSize ?? 20))
  const skip = (page - 1) * pageSize
  const branchScope = requestedBranchId ? [requestedBranchId] : authorizedBranchIds

  const where: Prisma.TurnoCajaWhereInput = {
    deletedAt: null,
    estado: EstadoTurnoCaja.PENDIENTE_VALIDACION,
    aperturaCaja: {
      deletedAt: null,
      caja: {
        deletedAt: null,
        sucursalId: { in: branchScope },
        sucursal: {
          deletedAt: null,
          activo: true,
          empresaId: companyId,
        },
      },
    },
  }

  const [totalItems, turnos] = await Promise.all([
    prisma.turnoCaja.count({ where }),
    prisma.turnoCaja.findMany({
      where,
      include: turnoInclude,
      orderBy: [{ fechaFin: 'asc' }, { createdAt: 'asc' }],
      skip,
      take: pageSize,
    }),
  ])

  const expectedByTurnId = await buildExpectedCashByTurnId(turnos)

  return {
    items: turnos.map((turno) =>
      mapTurnoToResponse(
        turno as TurnoCajaConRelaciones,
        expectedByTurnId.get(turno.id) ?? null,
      ),
    ),
    pagination: {
      page,
      pageSize,
      totalItems,
      totalPages: Math.max(1, Math.ceil(totalItems / pageSize)),
    },
  }
}

/**
 * Lista los turnos ACTIVOS (sin finalizar) de las sucursales que el usuario
 * tiene autorizadas dentro de la empresa autenticada.
 *
 * Permite a un ADMIN/SUPERVISOR detectar turnos abandonados por un cajero que se
 * retiró sin finalizar ni declarar, para poder finalizarlos excepcionalmente y
 * luego validarlos. El alcance se calcula en el servidor: nunca se acepta un
 * `sucursalId` del cliente que no pertenezca a las sucursales autorizadas.
 */
export async function getActiveTurnsForSupervision(
  request: FastifyRequest,
  payload: GetPendingTurnsPayload = {},
): Promise<PendingTurnsResult> {
  await requirePermission(request, 'caja.turnos.supervisar')
  const auth = await requireBranchAuthContext(request)
  const { companyId } = auth
  const authorizedBranchIds = await getSupervisionBranchIds(auth, 'read')

  const requestedBranchId = payload.sucursalId?.trim() || undefined
  if (requestedBranchId && !authorizedBranchIds.includes(requestedBranchId)) {
    throw createHttpError(
      403,
      'No tienes autorización para consultar turnos de la sucursal indicada.',
      'TURNO_SUCURSAL_NO_AUTORIZADA',
    )
  }

  const page = Math.max(1, payload.page ?? 1)
  const pageSize = Math.min(100, Math.max(1, payload.pageSize ?? 20))
  const skip = (page - 1) * pageSize
  const branchScope = requestedBranchId ? [requestedBranchId] : authorizedBranchIds

  const where: Prisma.TurnoCajaWhereInput = {
    deletedAt: null,
    estado: EstadoTurnoCaja.ACTIVO,
    aperturaCaja: {
      deletedAt: null,
      estado: EstadoAperturaCaja.ABIERTA,
      caja: {
        deletedAt: null,
        sucursalId: { in: branchScope },
        sucursal: {
          deletedAt: null,
          activo: true,
          empresaId: companyId,
        },
      },
    },
  }

  const [totalItems, turnos] = await Promise.all([
    prisma.turnoCaja.count({ where }),
    prisma.turnoCaja.findMany({
      where,
      include: turnoInclude,
      orderBy: [{ fechaInicio: 'asc' }, { createdAt: 'asc' }],
      skip,
      take: pageSize,
    }),
  ])

  const expectedByTurnId = await buildExpectedCashByTurnId(turnos)

  return {
    items: turnos.map((turno) =>
      mapTurnoToResponse(
        turno as TurnoCajaConRelaciones,
        expectedByTurnId.get(turno.id) ?? null,
      ),
    ),
    pagination: {
      page,
      pageSize,
      totalItems,
      totalPages: Math.max(1, Math.ceil(totalItems / pageSize)),
    },
  }
}

export type ValidateTurnPayload = {
  turnoId: string
  /**
   * Regla 6 (Etapa 3C.7.3): importe contado/validado por ADMIN/SUPERVISOR.
   * Obligatorio: no se valida un turno sin registrar el efectivo contado. Se
   * conserva aparte de las declaraciones del saliente y del entrante, sin
   * sobrescribir `montoRecibido` ni `montoEntregado`.
   */
  montoValidado: number
  observaciones?: string | null
}

export async function validateTurn(request: FastifyRequest, payload: ValidateTurnPayload) {
  await requirePermission(request, 'caja.cierre.manage')
  await requireCanValidateCashTurns(request)
  const auth = await requireBranchAuthContext(request)
  const { userId, companyId } = auth

  const turnoId = payload.turnoId?.trim()
  if (!turnoId) {
    throw createHttpError(400, 'El identificador del turno es obligatorio.', 'TURNO_ID_REQUERIDO')
  }

  // Regla 6: validar exige registrar el efectivo contado. Es obligatorio y debe
  // ser un número mayor o igual a 0. Nunca se escribe sobre `montoRecibido` ni
  // `montoEntregado`: la validación se conserva como un importe aparte, junto
  // con quién y cuándo la realizó.
  const montoValidadoNum = normalizeDeclaredAmount(payload.montoValidado)
  if (montoValidadoNum === null) {
    throw createHttpError(
      400,
      'Debes registrar el efectivo contado para validar el turno.',
      'TURNO_MONTO_VALIDADO_REQUERIDO',
    )
  }
  const montoValidadoDecimal = toDecimal14_2(montoValidadoNum)

  const authorizedBranchIds = await getSupervisionBranchIds(auth, 'operate')

  const updated = await runSerializableTx(async (tx) => {
    const turno = await tx.turnoCaja.findFirst({
      where: {
        id: turnoId,
        deletedAt: null,
        aperturaCaja: {
          deletedAt: null,
          estado: EstadoAperturaCaja.ABIERTA,
          caja: {
            deletedAt: null,
            estado: 'ACTIVA',
            sucursal: {
              deletedAt: null,
              activo: true,
              empresaId: companyId,
            },
          },
        },
      },
      include: {
        aperturaCaja: { select: { caja: { select: { sucursalId: true } } } },
      },
    })
    if (!turno) {
      throw createHttpError(
        409,
        'El turno no existe, pertenece a otra empresa o la apertura de caja ya está cerrada definitivamente.',
        'TURNO_INEXISTENTE_O_APERTURA_CERRADA',
      )
    }

    // La sucursal se deduce del propio turno y se contrasta con las autorizadas:
    // nunca se acepta un `sucursalId` enviado por el cliente.
    const turnoSucursalId = turno.aperturaCaja?.caja?.sucursalId ?? null
    if (!turnoSucursalId || !authorizedBranchIds.includes(turnoSucursalId)) {
      throw createHttpError(
        403,
        'No tienes autorización para validar turnos de la sucursal a la que pertenece este turno.',
        'VALIDACION_TURNOS_SUCURSAL_NO_AUTORIZADA',
      )
    }

    if (turno.estado !== EstadoTurnoCaja.PENDIENTE_VALIDACION) {
      throw createHttpError(
        409,
        `Solo se pueden validar turnos en estado PENDIENTE_VALIDACION. Estado actual: ${turno.estado}.`,
        'TURNO_NO_PENDIENTE_VALIDACION',
      )
    }

    const turnoActualObservaciones = turno.observaciones ?? null
    const supervisorObservaciones = toOptionalString(payload.observaciones)
    const mergedObservaciones = supervisorObservaciones != null
      ? turnoActualObservaciones != null
        ? `${turnoActualObservaciones}\n[Validación] ${supervisorObservaciones}`
        : `[Validación] ${supervisorObservaciones}`
      : turnoActualObservaciones

    const now = new Date()
    return tx.turnoCaja.update({
      where: { id: turno.id },
      data: {
        estado: EstadoTurnoCaja.FINALIZADO,
        validadoPorId: userId,
        fechaValidacion: now,
        montoValidado: montoValidadoDecimal,
        observaciones: mergedObservaciones ?? undefined,
      },
      include: turnoInclude,
    })
  }, 'Conflicto de concurrencia al validar el turno. Reinténtalo.')

  const validated = updated as TurnoCajaConRelaciones
  return mapTurnoToResponse(validated, await resolveExpectedCashForTurno(validated))
}

export type ResolveTurnoContext = {
  userId: string
  branchId: string
  companyId: string
  aperturaCajaId?: string | null
}

export async function resolveTurnoCajaIdForMovement(
  tx: Prisma.TransactionClient | typeof prisma,
  ctx: ResolveTurnoContext,
): Promise<string | undefined> {
  if (!ctx.userId || !ctx.branchId || !ctx.companyId) return undefined
  const whereApertura: Record<string, unknown> = {
    deletedAt: null,
    estado: EstadoAperturaCaja.ABIERTA,
    caja: {
      deletedAt: null,
      estado: 'ACTIVA',
      sucursalId: ctx.branchId,
      sucursal: {
        empresaId: ctx.companyId,
      },
    },
  }
  if (ctx.aperturaCajaId) {
    whereApertura.id = ctx.aperturaCajaId
  }

  const turn = await tx.turnoCaja.findFirst({
    where: {
      deletedAt: null,
      estado: EstadoTurnoCaja.ACTIVO,
      usuarioId: ctx.userId,
      aperturaCaja: whereApertura,
    },
    orderBy: [{ fechaInicio: 'desc' }],
    take: 1,
    select: { id: true },
  })
  return turn?.id ?? undefined
}
