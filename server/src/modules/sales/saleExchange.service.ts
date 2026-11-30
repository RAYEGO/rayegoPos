/**
 * Servicio del flujo de CAMBIO DE PRODUCTOS vinculado a una venta emitida.
 *
 * Política (Opción A): la venta original NUNCA se edita ni se anula aquí. El
 * cambio es una operación separada (`CambioVenta`) que:
 *  - Registra los productos que salen (DEVUELTO) y entran (ENTREGADO).
 *  - Devuelve el producto DEVUELTO a CUARENTENA (`Lote.stockBloqueado`), sin
 *    reincorporarlo automáticamente al stock vendible.
 *  - Igual costo  ⇒ COMPLETADO, sin movimiento de caja.
 *  - Mayor costo  ⇒ COMPLETADO, cobra ÚNICAMENTE la diferencia en el turno y la
 *    apertura activos del cajero.
 *  - Devolución sin sustituto ⇒ el cajero entrega el reembolso y registra el
 *    egreso en su turno; ADMIN/SUPERVISOR solo revisa y aprueba después.
 *  - Un sustituto de menor valor no se permite.
 *
 * Las decisiones se delegan a las reglas puras de `saleExchangeRules.ts`; este
 * módulo solo resuelve datos y aplica efectos, siguiendo el patrón de
 * `cancelSale` (transacción + guards + auditoría).
 */

import {
  EstadoAperturaCaja,
  EstadoCambioVenta,
  EstadoLote,
  EstadoTurnoCaja,
  EstadoVenta,
  OperacionCaja,
  OrigenMovimientoInventario,
  Prisma,
  TipoDiferenciaCambio,
  TipoLineaCambio,
  TipoMovimientoCaja,
  TipoMovimientoInventario,
} from '@prisma/client'
import type { FastifyRequest } from 'fastify'
import { prisma } from '../../lib/prisma.js'
import { requireBranchAuthContext, requireCanCancelSales, requirePermission } from '../../lib/auth.js'
import { resolveSaleAttribution } from '../../lib/cashFlowRules.js'
import {
  buildExchangeFingerprint,
  EXCHANGE_IDEMPOTENCY_CONFLICT_CODE,
  resolveExchangeIdempotencyDecision,
  resolveExchangeLiquidation,
  resolveExchangeQuantityValidation,
  resolveExchangeScope,
  resolveExchangeSettlement,
  resolveExchangeTurnRequirement,
  validateExchangeReason,
} from '../../lib/saleExchangeRules.js'
import {
  convertAmountToBaseUnit,
  convertQuantityToBaseUnits,
  resolvePackagingOperationContext,
} from '../../lib/productPackaging.js'

/* -------------------------------------------------------------------------- */
/* Helpers locales (mismo patrón que sales.service.ts)                        */
/* -------------------------------------------------------------------------- */

function createHttpError(statusCode: number, message: string, code?: string) {
  const error = new Error(message) as Error & { statusCode: number; code?: string }
  error.statusCode = statusCode
  if (code) error.code = code
  return error
}

function decimalToNumber(value: Prisma.Decimal | number | null | undefined) {
  if (typeof value === 'number') return value
  return Number(value ?? 0)
}

function toDecimal(value: number, fractionDigits: number) {
  return new Prisma.Decimal(Number(value).toFixed(fractionDigits))
}

function toOptionalString(value?: string | null) {
  const normalized = value?.trim()
  return normalized ? normalized : undefined
}

function round2(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100
}

function buildExchangeCode(index: number) {
  return `CAMB-${String(index).padStart(6, '0')}`
}

function resolveLotStatus({
  expiryDate,
  availableUnits,
  reservedUnits,
  blockedUnits,
}: {
  expiryDate: Date
  availableUnits: number
  reservedUnits: number
  blockedUnits: number
}) {
  const today = new Date()
  today.setHours(0, 0, 0, 0)

  if (expiryDate < today) return EstadoLote.VENCIDO
  if (availableUnits <= 0 && blockedUnits > 0) return EstadoLote.BLOQUEADO
  if (availableUnits <= 0 && reservedUnits <= 0 && blockedUnits <= 0) return EstadoLote.AGOTADO
  return EstadoLote.ACTIVO
}

async function ensureMovementReason(
  tx: Prisma.TransactionClient,
  userId: string,
  {
    code,
    name,
    description,
    type,
  }: {
    code: string
    name: string
    description: string
    type: TipoMovimientoInventario
  },
) {
  return tx.motivoMovimientoInventario.upsert({
    where: { codigo: code },
    update: { nombre: name, descripcion: description, tipo: type, activo: true, updatedById: userId },
    create: {
      codigo: code,
      nombre: name,
      descripcion: description,
      tipo: type,
      activo: true,
      createdById: userId,
      updatedById: userId,
    },
  })
}

/* -------------------------------------------------------------------------- */
/* Tipos de payload                                                           */
/* -------------------------------------------------------------------------- */

export type ExchangeReturnedLinePayload = {
  detalleVentaId: string
  /** Cantidad en unidad base, no puede superar lo vendido y aún no cambiado. */
  cantidad: number
}

export type ExchangeDeliveredLinePayload = {
  productoId: string
  presentacionId: string
  /** Cantidad en unidad base a entregar del producto de reemplazo. */
  cantidad: number
}

export type CreateSaleExchangePayload = {
  ventaOriginalId: string
  motivo: string
  observaciones?: string
  canalAutorizacion?: string
  idempotencyKey: string
  lineasDevueltas: ExchangeReturnedLinePayload[]
  lineasEntregadas: ExchangeDeliveredLinePayload[]
  /** Requerido cuando hay cobro de diferencia (mayor costo). */
  formaPagoId?: string
}

export type LiquidateSaleExchangePayload = {
  observaciones?: string
}

/* -------------------------------------------------------------------------- */
/* Include / mapeo de respuesta                                               */
/* -------------------------------------------------------------------------- */

const exchangeInclude = {
  lineas: {
    where: { deletedAt: null },
    orderBy: { createdAt: 'asc' },
  },
  notaCredito: { select: { id: true, serie: true, numero: true, estado: true } },
} satisfies Prisma.CambioVentaInclude

type ExchangeWithRelations = Prisma.CambioVentaGetPayload<{ include: typeof exchangeInclude }>

function mapExchange(exchange: ExchangeWithRelations) {
  return {
    id: exchange.id,
    codigo: exchange.codigo,
    ventaOriginalId: exchange.ventaOriginalId,
    estado: exchange.estado,
    tipoDiferencia: exchange.tipoDiferencia,
    totalDevuelto: decimalToNumber(exchange.totalDevuelto),
    totalEntregado: decimalToNumber(exchange.totalEntregado),
    montoDiferencia: decimalToNumber(exchange.montoDiferencia),
    notaCredito: exchange.notaCredito ? {
      id: exchange.notaCredito.id,
      correlativo: `${exchange.notaCredito.serie}-${exchange.notaCredito.numero}`,
      estado: exchange.notaCredito.estado,
    } : null,
    motivo: exchange.motivo,
    observaciones: exchange.observaciones,
    canalAutorizacion: exchange.canalAutorizacion,
    liquidadoPorId: exchange.liquidadoPorId,
    fechaLiquidacion: exchange.fechaLiquidacion ? exchange.fechaLiquidacion.toISOString() : null,
    fecha: exchange.createdAt.toISOString(),
    lineas: exchange.lineas.map((line) => ({
      tipo: line.tipo,
      detalleVentaId: line.detalleVentaId,
      productoId: line.productoId,
      loteId: line.loteId,
      cantidad: line.cantidad,
      precioUnitario: decimalToNumber(line.precioUnitario),
      total: decimalToNumber(line.total),
    })),
  }
}

function isIdempotencyKeyUniqueViolation(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') {
    return false
  }
  const target = error.meta?.target
  if (Array.isArray(target)) {
    return target.some((field) => String(field).toLowerCase().includes('idempotency'))
  }
  if (typeof target === 'string') {
    return target.toLowerCase().includes('idempotency')
  }
  return false
}

/* -------------------------------------------------------------------------- */
/* Planificación de líneas                                                    */
/* -------------------------------------------------------------------------- */

type PlannedReturnedLine = {
  detalleVentaId: string
  productoId: string
  effectiveUnit: number
  cantidad: number
  total: number
  allocations: Array<{ loteId: string; cantidad: number }>
}

type PlannedDeliveredLine = {
  productoId: string
  cantidad: number
  unitPrice: number
  total: number
  allocations: Array<{ loteId: string; loteCodigo: string; cantidad: number; unitCost: Prisma.Decimal }>
}

function resolveTipoDiferencia(
  kind: ReturnType<typeof resolveExchangeSettlement>['kind'],
): TipoDiferenciaCambio {
  if (kind === 'COBRO_DIFERENCIA') return TipoDiferenciaCambio.COBRO_DIFERENCIA
  if (kind === 'REEMBOLSO_PENDIENTE') return TipoDiferenciaCambio.REEMBOLSO_PENDIENTE
  return TipoDiferenciaCambio.SIN_DIFERENCIA
}

/* -------------------------------------------------------------------------- */
/* Registro del cambio                                                        */
/* -------------------------------------------------------------------------- */

export async function createSaleExchange(payload: CreateSaleExchangePayload, request: FastifyRequest) {
  await requirePermission(request, 'ventas.manage')
  const authCtx = await requireBranchAuthContext(request)
  const { userId, branchId } = authCtx

  const reasonDecision = validateExchangeReason(payload.motivo)
  if (!reasonDecision.ok) {
    throw createHttpError(400, reasonDecision.message, reasonDecision.code)
  }

  const today = new Date()
  today.setHours(0, 0, 0, 0)

  try {
    return await prisma.$transaction(
      async (tx) => {
        const sale = await tx.venta.findFirst({
          where: { id: payload.ventaOriginalId, deletedAt: null },
          include: {
            detalles: {
              where: { deletedAt: null },
              include: {
                lotesAsignados: { where: { deletedAt: null } },
              },
            },
          },
        })

        if (!sale) {
          throw createHttpError(404, 'La venta no fue encontrada.')
        }

        // Alcance: la venta debe pertenecer a la MISMA sucursal activa. Como la
        // sucursal activa ya fue validada contra la empresa activa, esto cubre
        // también el alcance de empresa. Fuera de alcance ⇒ 404 (no se revela).
        const scopeDecision = resolveExchangeScope({
          saleSucursalId: sale.sucursalId,
          authBranchId: branchId,
        })
        if (!scopeDecision.allowed) {
          throw createHttpError(404, 'La venta no fue encontrada.', scopeDecision.code)
        }

        if (sale.estado === EstadoVenta.ANULADA) {
          throw createHttpError(
            400,
            'No puedes cambiar productos de una venta anulada.',
            'CAMBIO_VENTA_ANULADA',
          )
        }

        // Una devolución ya fue pagada por caja y espera revisión. No se debe
        // permitir otra operación sobre la venta hasta que ADMIN/SUPERVISOR
        // apruebe esa devolución.
        const pendingRefund = await tx.cambioVenta.findFirst({
          where: {
            ventaOriginalId: sale.id,
            deletedAt: null,
            estado: EstadoCambioVenta.PENDIENTE_REEMBOLSO,
          },
          select: { id: true },
        })
        if (pendingRefund) {
          throw createHttpError(
            409,
            'Esta venta tiene una devolución con reembolso pendiente de aprobación. Aprueba la operación antes de registrar otro cambio.',
            'CAMBIO_REEMBOLSO_PENDIENTE',
          )
        }

        // Turno activo obligatorio: la diferencia se imputa al turno y apertura
        // activos del usuario. El control vive en el servidor.
        const activeTurn = await tx.turnoCaja.findFirst({
          where: {
            usuarioId: userId,
            deletedAt: null,
            estado: EstadoTurnoCaja.ACTIVO,
            aperturaCaja: {
              deletedAt: null,
              estado: EstadoAperturaCaja.ABIERTA,
              caja: {
                deletedAt: null,
                estado: 'ACTIVA',
                sucursalId: sale.sucursalId,
                sucursal: { empresaId: authCtx.companyId },
              },
            },
          },
          orderBy: [{ fechaInicio: 'desc' }],
          select: { id: true, aperturaCajaId: true },
        })

        const turnRequirement = resolveExchangeTurnRequirement({
          hasActiveTurn: Boolean(activeTurn),
        })
        if (!turnRequirement.allowed) {
          throw createHttpError(409, turnRequirement.message, turnRequirement.code)
        }

        const registeredDetails = sale.detalles.filter(
          (detail) => detail.tipoLinea === 'PRODUCTO_REGISTRADO' && detail.productoId,
        )
        const detailById = new Map(registeredDetails.map((detail) => [detail.id, detail]))

        // Acumulado ya cambiado por línea (para permitir cambios parciales sin
        // sobrepasar lo vendido). Se consultan los DEVUELTO previos de esta venta.
        const priorReturnedLines = await tx.cambioVentaLinea.findMany({
          where: {
            deletedAt: null,
            tipo: TipoLineaCambio.DEVUELTO,
            detalleVentaId: { in: registeredDetails.map((detail) => detail.id) },
            cambioVenta: { deletedAt: null, ventaOriginalId: sale.id },
          },
          select: { detalleVentaId: true, loteId: true, cantidad: true },
        })

        const alreadyExchangedByDetail: Record<string, number> = {}
        const alreadyReturnedByDetailLot = new Map<string, number>()
        for (const line of priorReturnedLines) {
          if (!line.detalleVentaId) continue
          alreadyExchangedByDetail[line.detalleVentaId] =
            (alreadyExchangedByDetail[line.detalleVentaId] ?? 0) + line.cantidad
          if (line.loteId) {
            const key = `${line.detalleVentaId}:${line.loteId}`
            alreadyReturnedByDetailLot.set(key, (alreadyReturnedByDetailLot.get(key) ?? 0) + line.cantidad)
          }
        }

        const quantityDecision = resolveExchangeQuantityValidation({
          lines: [
            ...payload.lineasDevueltas.map((line) => ({
              tipo: 'DEVUELTO' as const,
              detalleVentaId: line.detalleVentaId,
              cantidad: line.cantidad,
            })),
            ...payload.lineasEntregadas.map((line) => ({
              tipo: 'ENTREGADO' as const,
              cantidad: line.cantidad,
            })),
          ],
          originalLines: registeredDetails.map((detail) => ({
            id: detail.id,
            cantidad: detail.cantidad,
          })),
          alreadyExchangedByDetail,
        })
        if (!quantityDecision.ok) {
          throw createHttpError(400, quantityDecision.message, quantityDecision.code)
        }

        /* -------------------------- Líneas DEVUELTO -------------------------- */

        const plannedReturned: PlannedReturnedLine[] = []

        for (const line of payload.lineasDevueltas) {
          const detail = detailById.get(line.detalleVentaId)
          if (!detail || !detail.productoId) {
            throw createHttpError(400, 'Una línea devuelta no pertenece a la venta original.', 'LINEA_INVALIDA')
          }

          const effectiveUnit =
            detail.cantidad > 0
              ? decimalToNumber(detail.total) / detail.cantidad
              : decimalToNumber(detail.precioUnitario)

          // Distribución determinista de lo devuelto entre los lotes que la
          // venta consumió, respetando lo ya devuelto por (detalle, lote).
          let remaining = line.cantidad
          const allocations: Array<{ loteId: string; cantidad: number }> = []
          for (const assignment of detail.lotesAsignados) {
            if (remaining <= 0) break
            const key = `${detail.id}:${assignment.loteId}`
            const available = assignment.cantidad - (alreadyReturnedByDetailLot.get(key) ?? 0)
            if (available <= 0) continue
            const allocated = Math.min(available, remaining)
            allocations.push({ loteId: assignment.loteId, cantidad: allocated })
            alreadyReturnedByDetailLot.set(key, (alreadyReturnedByDetailLot.get(key) ?? 0) + allocated)
            remaining -= allocated
          }
          if (remaining > 0) {
            throw createHttpError(
              400,
              'No hay lotes suficientes para registrar el producto devuelto.',
              'CAMBIO_LOTES_INSUFICIENTES',
            )
          }

          plannedReturned.push({
            detalleVentaId: detail.id,
            productoId: detail.productoId,
            effectiveUnit,
            cantidad: line.cantidad,
            total: round2(effectiveUnit * line.cantidad),
            allocations,
          })
        }

        /* ------------------------- Líneas ENTREGADO -------------------------- */

        const deliveredProductIds = [...new Set(payload.lineasEntregadas.map((line) => line.productoId))]
        const products = await tx.producto.findMany({
          where: { id: { in: deliveredProductIds }, deletedAt: null, estado: 'ACTIVO' },
          select: {
            id: true,
            nombre: true,
            costoReferencia: true,
            presentacionesEmpaque: {
              where: { deletedAt: null },
              select: {
                esBase: true,
                permiteCompra: true,
                permiteVenta: true,
                precioVenta: true,
                presentacion: { select: { id: true, nombre: true } },
              },
            },
            conversionesEmpaque: {
              where: { deletedAt: null },
              select: { desdePresentacionId: true, haciaPresentacionId: true, cantidad: true },
            },
          },
        })
        if (products.length !== deliveredProductIds.length) {
          throw createHttpError(404, 'Uno o más productos entregados ya no están disponibles.')
        }
        const productMap = new Map(products.map((product) => [product.id, product]))

        const deliveredLots = await tx.lote.findMany({
          where: {
            deletedAt: null,
            sucursalId: sale.sucursalId,
            productoId: { in: deliveredProductIds },
            stockDisponible: { gt: 0 },
          },
          select: {
            id: true,
            productoId: true,
            numeroLote: true,
            fechaVencimiento: true,
            costoUnitario: true,
            stockDisponible: true,
            stockReservado: true,
            stockBloqueado: true,
            estado: true,
          },
          orderBy: [{ fechaVencimiento: 'asc' }, { createdAt: 'asc' }],
        })

        const availabilityByLot = new Map(
          deliveredLots.map((lot) => [
            lot.id,
            {
              id: lot.id,
              productId: lot.productoId,
              lotCode: lot.numeroLote,
              expiryDate: lot.fechaVencimiento,
              unitCost: lot.costoUnitario,
              availableUnits: decimalToNumber(lot.stockDisponible),
              reservedUnits: decimalToNumber(lot.stockReservado),
              blockedUnits: decimalToNumber(lot.stockBloqueado),
              estado: lot.estado,
            },
          ]),
        )
        const lotsByProduct = deliveredLots.reduce((map, lot) => {
          const current = map.get(lot.productoId) ?? []
          current.push(lot.id)
          map.set(lot.productoId, current)
          return map
        }, new Map<string, string[]>())

        const plannedDelivered: PlannedDeliveredLine[] = []

        for (const line of payload.lineasEntregadas) {
          const product = productMap.get(line.productoId)
          if (!product) {
            throw createHttpError(404, 'Uno o más productos entregados ya no están disponibles.')
          }

          const packagingContext = resolvePackagingOperationContext({
            operation: 'SALE',
            presentationId: line.presentacionId,
            presentations: product.presentacionesEmpaque ?? [],
            conversions: product.conversionesEmpaque ?? [],
          })
          if (!packagingContext.ok) {
            throw createHttpError(400, packagingContext.error)
          }

          const quantity = convertQuantityToBaseUnits({
            quantity: line.cantidad,
            factorToBase: packagingContext.factorToBase,
          })
          if (quantity === null) {
            throw createHttpError(400, 'No fue posible calcular la cantidad en unidad base.')
          }

          const presentationPrice =
            packagingContext.selectedPresentation.precioVenta === null ||
            packagingContext.selectedPresentation.precioVenta === undefined
              ? null
              : decimalToNumber(packagingContext.selectedPresentation.precioVenta)
          if (presentationPrice === null) {
            throw createHttpError(
              400,
              'La presentación seleccionada no tiene un precio de venta configurado.',
            )
          }

          const unitPrice = convertAmountToBaseUnit({
            amount: presentationPrice,
            factorToBase: packagingContext.factorToBase,
          })
          if (unitPrice === null) {
            throw createHttpError(400, 'No fue posible calcular el precio unitario en base.')
          }

          // Asignación FEFO entre lotes vendibles del producto entregado.
          const candidates = (lotsByProduct.get(line.productoId) ?? []).filter((lotId) => {
            const availability = availabilityByLot.get(lotId)
            return (
              !!availability &&
              availability.availableUnits > 0 &&
              availability.estado !== EstadoLote.BLOQUEADO &&
              availability.estado !== EstadoLote.VENCIDO &&
              availability.expiryDate >= today
            )
          })

          const totalAvailable = candidates.reduce(
            (sum, lotId) => sum + (availabilityByLot.get(lotId)?.availableUnits ?? 0),
            0,
          )
          if (totalAvailable + 0.0001 < quantity) {
            throw createHttpError(
              400,
              `No hay stock suficiente por lotes para ${product.nombre}. Disponible: ${totalAvailable.toFixed(2)}.`,
              'CAMBIO_STOCK_INSUFICIENTE',
            )
          }

          let remaining = quantity
          const allocations: PlannedDeliveredLine['allocations'] = []
          for (const lotId of candidates) {
            if (remaining <= 0) break
            const availability = availabilityByLot.get(lotId)
            if (!availability || availability.availableUnits <= 0) continue
            const allocated = Math.min(availability.availableUnits, remaining)
            allocations.push({
              loteId: lotId,
              loteCodigo: availability.lotCode,
              cantidad: allocated,
              unitCost: availability.unitCost,
            })
            availability.availableUnits -= allocated
            remaining -= allocated
          }

          plannedDelivered.push({
            productoId: line.productoId,
            cantidad: quantity,
            unitPrice,
            total: round2(unitPrice * quantity),
            allocations,
          })
        }

        /* ----------------------------- Totales ------------------------------ */

        const totalDevuelto = round2(plannedReturned.reduce((sum, line) => sum + line.total, 0))
        const totalEntregado = round2(plannedDelivered.reduce((sum, line) => sum + line.total, 0))
        const settlement = resolveExchangeSettlement({ totalDevuelto, totalEntregado })

        if (plannedDelivered.length > 0 && settlement.kind === 'REEMBOLSO_PENDIENTE') {
          throw createHttpError(
            400,
            'No se permite cambiar por un producto de menor valor. Registra la devolución y reembolsa el dinero.',
            'CAMBIO_SUSTITUTO_MENOR_VALOR',
          )
        }

        if (settlement.kind !== 'SIN_DIFERENCIA' && !payload.formaPagoId) {
          throw createHttpError(
            400,
            'Debes indicar la forma de pago del cobro o reembolso.',
            'CAMBIO_FORMA_PAGO_REQUERIDA',
          )
        }

        /* --------------------------- Idempotencia --------------------------- */

        const incomingFingerprint = buildExchangeFingerprint({
          ventaOriginalId: sale.id,
          motivo: reasonDecision.motivo,
          lines: [
            ...plannedReturned.map((line) => ({
              tipo: 'DEVUELTO' as const,
              detalleVentaId: line.detalleVentaId,
              productoId: line.productoId,
              cantidad: line.cantidad,
              total: line.total,
            })),
            ...plannedDelivered.map((line) => ({
              tipo: 'ENTREGADO' as const,
              detalleVentaId: null,
              productoId: line.productoId,
              cantidad: line.cantidad,
              total: line.total,
            })),
          ],
        })

        const existingExchange = await tx.cambioVenta.findUnique({
          where: { idempotencyKey: payload.idempotencyKey },
          include: exchangeInclude,
        })
        const idempotencyDecision = resolveExchangeIdempotencyDecision({
          existing: existingExchange
            ? {
                fingerprint: existingExchange.idempotencyFingerprint,
                sucursalId: existingExchange.sucursalId,
                usuarioId: existingExchange.usuarioId,
              }
            : null,
          incomingFingerprint,
          userId,
          branchId,
        })
        if (idempotencyDecision.action === 'CONFLICT') {
          throw createHttpError(
            409,
            'Ya existe un cambio con la misma clave de idempotencia pero con datos diferentes.',
            EXCHANGE_IDEMPOTENCY_CONFLICT_CODE,
          )
        }
        if (idempotencyDecision.action === 'REPLAY') {
          return { item: mapExchange(existingExchange!) }
        }

        /* --------------------------- Registro ------------------------------- */

        const formaPago = payload.formaPagoId
          ? await tx.formaPago.findFirst({
              where: { id: payload.formaPagoId, deletedAt: null, activo: true },
            })
          : null
        if (settlement.kind !== 'SIN_DIFERENCIA' && !formaPago) {
          throw createHttpError(404, 'La forma de pago seleccionada no está disponible.')
        }

        const codigo = buildExchangeCode((await tx.cambioVenta.count()) + 1)

        const exchange = await tx.cambioVenta.create({
          data: {
            codigo,
            ventaOriginalId: sale.id,
            sucursalId: sale.sucursalId,
            usuarioId: userId,
            turnoCajaId: activeTurn!.id,
            aperturaCajaId: activeTurn!.aperturaCajaId,
            estado: settlement.estado as EstadoCambioVenta,
            tipoDiferencia: resolveTipoDiferencia(settlement.kind),
            totalDevuelto: toDecimal(totalDevuelto, 2),
            totalEntregado: toDecimal(totalEntregado, 2),
            montoDiferencia: toDecimal(settlement.montoDiferencia, 2),
            motivo: reasonDecision.motivo,
            observaciones: toOptionalString(payload.observaciones),
            formaPagoLiquidacionId: settlement.kind === 'REEMBOLSO_PENDIENTE' ? formaPago?.id : null,
            canalAutorizacion: toOptionalString(payload.canalAutorizacion),
            idempotencyKey: payload.idempotencyKey,
            idempotencyFingerprint: incomingFingerprint,
            createdById: userId,
            updatedById: userId,
            lineas: {
              create: [
                ...plannedReturned.flatMap((line) =>
                  line.allocations.map((allocation) => ({
                    tipo: TipoLineaCambio.DEVUELTO,
                    detalleVentaId: line.detalleVentaId,
                    productoId: line.productoId,
                    loteId: allocation.loteId,
                    cantidad: allocation.cantidad,
                    precioUnitario: toDecimal(line.effectiveUnit, 6),
                    total: toDecimal(line.effectiveUnit * allocation.cantidad, 2),
                    createdById: userId,
                    updatedById: userId,
                  })),
                ),
                ...plannedDelivered.flatMap((line) =>
                  line.allocations.map((allocation) => ({
                    tipo: TipoLineaCambio.ENTREGADO,
                    productoId: line.productoId,
                    loteId: allocation.loteId,
                    cantidad: allocation.cantidad,
                    precioUnitario: toDecimal(line.unitPrice, 6),
                    total: toDecimal(line.unitPrice * allocation.cantidad, 2),
                    createdById: userId,
                    updatedById: userId,
                  })),
                ),
              ],
            },
          },
          include: exchangeInclude,
        })

        const entradaReason = await ensureMovementReason(tx, userId, {
          code: 'CAMBIO_DEVOLUCION',
          name: 'Devolución por cambio de producto',
          description: 'Ingreso a cuarentena de un producto devuelto en un cambio.',
          type: TipoMovimientoInventario.ENTRADA,
        })
        const salidaReason = await ensureMovementReason(tx, userId, {
          code: 'CAMBIO_ENTREGA',
          name: 'Entrega por cambio de producto',
          description: 'Salida de inventario del producto entregado en un cambio.',
          type: TipoMovimientoInventario.SALIDA,
        })

        /* ------------------- Inventario: devuelto a cuarentena -------------- */
        // No se reincorpora al stock vendible: se incrementa `stockBloqueado`.
        for (const line of plannedReturned) {
          for (const allocation of line.allocations) {
            const lot = await tx.lote.findFirst({ where: { id: allocation.loteId, deletedAt: null } })
            if (!lot) continue

            const available = decimalToNumber(lot.stockDisponible)
            const nextBlocked = decimalToNumber(lot.stockBloqueado) + allocation.cantidad
            const nextStatus = resolveLotStatus({
              expiryDate: lot.fechaVencimiento,
              availableUnits: available,
              reservedUnits: decimalToNumber(lot.stockReservado),
              blockedUnits: nextBlocked,
            })

            await tx.lote.update({
              where: { id: lot.id },
              data: { stockBloqueado: nextBlocked, estado: nextStatus, updatedById: userId },
            })

            await tx.movimientoInventario.create({
              data: {
                sucursalId: sale.sucursalId,
                productoId: line.productoId,
                loteId: lot.id,
                motivoId: entradaReason.id,
                detalleVentaId: line.detalleVentaId,
                tipo: TipoMovimientoInventario.ENTRADA,
                origen: OrigenMovimientoInventario.CAMBIO_PRODUCTO,
                cantidad: allocation.cantidad,
                stockResultante: available,
                referencia: `Cambio ${codigo} cuarentena lote ${lot.numeroLote}`,
                observaciones: toOptionalString(payload.observaciones),
                createdById: userId,
                updatedById: userId,
              },
            })
          }
        }

        /* -------------------- Inventario: producto entregado ---------------- */
        for (const line of plannedDelivered) {
          for (const allocation of line.allocations) {
            const lot = await tx.lote.findFirst({ where: { id: allocation.loteId, deletedAt: null } })
            if (!lot) continue

            const nextAvailable = decimalToNumber(lot.stockDisponible) - allocation.cantidad
            if (nextAvailable < 0) {
              throw createHttpError(
                400,
                'Stock insuficiente por lote para entregar el producto.',
                'CAMBIO_STOCK_INSUFICIENTE',
              )
            }
            const nextStatus = resolveLotStatus({
              expiryDate: lot.fechaVencimiento,
              availableUnits: nextAvailable,
              reservedUnits: decimalToNumber(lot.stockReservado),
              blockedUnits: decimalToNumber(lot.stockBloqueado),
            })

            await tx.lote.update({
              where: { id: lot.id },
              data: { stockDisponible: nextAvailable, estado: nextStatus, updatedById: userId },
            })

            await tx.movimientoInventario.create({
              data: {
                sucursalId: sale.sucursalId,
                productoId: line.productoId,
                loteId: lot.id,
                motivoId: salidaReason.id,
                tipo: TipoMovimientoInventario.SALIDA,
                origen: OrigenMovimientoInventario.CAMBIO_PRODUCTO,
                cantidad: -allocation.cantidad,
                costoUnitario: allocation.unitCost,
                stockResultante: nextAvailable,
                referencia: `Cambio ${codigo} entrega lote ${allocation.loteCodigo}`,
                observaciones: toOptionalString(payload.observaciones),
                createdById: userId,
                updatedById: userId,
              },
            })
          }
        }

        /* ------------------------------- Caja ------------------------------- */
        // Igual costo ⇒ sin movimiento. Mayor costo ⇒ INGRESO por diferencia.
        // Devolución sin sustituto ⇒ EGRESO inmediato del turno del cajero.
        if (settlement.kind === 'COBRO_DIFERENCIA') {
          const attribution = resolveSaleAttribution({ turn: activeTurn! })
          await tx.movimientoCaja.create({
            data: {
              aperturaCajaId: attribution.aperturaCajaId,
              turnoCajaId: attribution.turnoCajaId,
              tipo: TipoMovimientoCaja.INGRESO,
              operacion: OperacionCaja.INGRESO,
              monto: toDecimal(settlement.cobro, 2),
              formaPagoId: formaPago!.id,
              referencia: `Cobro diferencia cambio ${codigo}`,
              observaciones: toOptionalString(payload.observaciones),
              createdById: userId,
              updatedById: userId,
            },
          })
        } else if (settlement.kind === 'REEMBOLSO_PENDIENTE') {
          const attribution = resolveSaleAttribution({ turn: activeTurn! })
          await tx.movimientoCaja.create({
            data: {
              aperturaCajaId: attribution.aperturaCajaId,
              turnoCajaId: attribution.turnoCajaId,
              tipo: TipoMovimientoCaja.EGRESO,
              operacion: OperacionCaja.EGRESO,
              monto: toDecimal(settlement.reembolsoPendiente!, 2),
              formaPagoId: formaPago!.id,
              referencia: `Reembolso devolución ${codigo}`,
              observaciones: toOptionalString(payload.observaciones),
              createdById: userId,
              updatedById: userId,
            },
          })
        }

        /* ---------------------------- Auditoría ----------------------------- */
        await tx.auditoria.create({
          data: {
            usuarioId: userId,
            tabla: 'cambio_venta',
            registroId: exchange.id,
            accion: 'INSERT',
            valorNuevo: {
              codigo,
              ventaOriginalId: sale.id,
              empresaId: authCtx.companyId,
              sucursalId: sale.sucursalId,
              estado: settlement.estado,
              tipoDiferencia: resolveTipoDiferencia(settlement.kind),
              montoDiferencia: settlement.montoDiferencia,
              motivo: reasonDecision.motivo,
              canalAutorizacion: toOptionalString(payload.canalAutorizacion) ?? null,
            },
            direccionIp: request.ip ?? null,
            userAgent: request.headers['user-agent'] ?? null,
            createdById: userId,
            updatedById: userId,
          },
        })

        // Solo enlazamos notas por devoluciÃ³n total: una devoluciÃ³n parcial no
        // debe quedar asociada a un comprobante que revierte el total de venta.
        const returnedQuantityByDetail = new Map<string, number>()
        for (const line of plannedReturned) {
          returnedQuantityByDetail.set(
            line.detalleVentaId,
            (returnedQuantityByDetail.get(line.detalleVentaId) ?? 0) + line.cantidad,
          )
        }
        const isFullOperationalReturn =
          plannedDelivered.length === 0 &&
          registeredDetails.length > 0 &&
          registeredDetails.length === sale.detalles.length &&
          Math.abs(totalDevuelto - decimalToNumber(sale.total)) < 0.01 &&
          registeredDetails.every(
            (detail) =>
              (alreadyExchangedByDetail[detail.id] ?? 0) === 0 &&
              returnedQuantityByDetail.get(detail.id) === detail.cantidad,
          )
        if (isFullOperationalReturn) {
          const note = await tx.xmlPeruNotaCredito.findFirst({
            where: {
              ventaId: sale.id,
              codigoMotivo: '06',
              cambioVentaId: null,
              estado: { notIn: ['ERROR_VALIDACION', 'RECHAZADO'] },
            },
            orderBy: { createdAt: 'desc' },
            select: { id: true },
          })
          if (note) {
            await tx.xmlPeruNotaCredito.update({
              where: { id: note.id },
              data: { cambioVentaId: exchange.id },
            })
          }
        }

        return { item: mapExchange(exchange) }
      },
      { maxWait: 10_000, timeout: 20_000 },
    )
  } catch (error) {
    if (isIdempotencyKeyUniqueViolation(error)) {
      throw createHttpError(
        409,
        'Ya existe un cambio con la misma clave de idempotencia pero con datos diferentes.',
        EXCHANGE_IDEMPOTENCY_CONFLICT_CODE,
      )
    }
    throw error
  }
}

/* -------------------------------------------------------------------------- */
/* Aprobación posterior del reembolso ya efectuado por caja                    */
/* -------------------------------------------------------------------------- */

export async function liquidateSaleExchange(
  exchangeId: string,
  payload: LiquidateSaleExchangePayload,
  request: FastifyRequest,
) {
  await requirePermission(request, 'ventas.manage')
  const authCtx = await requireBranchAuthContext(request)
  const { userId, branchId } = authCtx
  // La gestión posterior de un caso pendiente es una acción de supervisión:
  // solo ADMIN/SUPERVISOR autorizado del vertical.
  await requireCanCancelSales(request)

  return prisma.$transaction(
    async (tx) => {
      const exchange = await tx.cambioVenta.findFirst({
        where: { id: exchangeId, deletedAt: null },
        include: exchangeInclude,
      })
      if (!exchange) {
        throw createHttpError(404, 'El cambio no fue encontrado.')
      }

      const scopeDecision = resolveExchangeScope({
        saleSucursalId: exchange.sucursalId,
        authBranchId: branchId,
      })
      if (!scopeDecision.allowed) {
        throw createHttpError(404, 'El cambio no fue encontrado.', scopeDecision.code)
      }

      const liquidation = resolveExchangeLiquidation({
        estado: exchange.estado,
        montoDiferencia: decimalToNumber(exchange.montoDiferencia),
      })
      if (!liquidation.allowed) {
        throw createHttpError(
          400,
          'El cambio no está pendiente de liquidación.',
          liquidation.code,
        )
      }

      // Reclama el caso pendiente para evitar doble aprobación concurrente.
      const claimed = await tx.cambioVenta.updateMany({
        where: {
          id: exchange.id,
          deletedAt: null,
          estado: EstadoCambioVenta.PENDIENTE_REEMBOLSO,
        },
        data: {
          estado: EstadoCambioVenta.LIQUIDADO,
          liquidadoPorId: userId,
          fechaLiquidacion: new Date(),
          observaciones: toOptionalString(payload.observaciones) ?? exchange.observaciones,
          updatedById: userId,
        },
      })
      if (claimed.count !== 1) {
        throw createHttpError(
          409,
          'El reembolso ya fue liquidado por otra operación.',
          'CAMBIO_LIQUIDACION_CONFLICTO',
        )
      }

      const updated = await tx.cambioVenta.findUniqueOrThrow({
        where: { id: exchange.id },
        include: exchangeInclude,
      })

      await tx.auditoria.create({
        data: {
          usuarioId: userId,
          tabla: 'cambio_venta',
          registroId: exchange.id,
          accion: 'UPDATE',
          valorAnterior: { estado: exchange.estado },
          valorNuevo: {
            estado: EstadoCambioVenta.LIQUIDADO,
            montoDiferencia: decimalToNumber(exchange.montoDiferencia),
            reembolsoYaRegistradoEnCaja: true,
          },
          direccionIp: request.ip ?? null,
          userAgent: request.headers['user-agent'] ?? null,
          createdById: userId,
          updatedById: userId,
        },
      })

      return { item: mapExchange(updated) }
    },
    { maxWait: 10_000, timeout: 20_000 },
  )
}

/* -------------------------------------------------------------------------- */
/* Casos pendientes de gestión                                                */
/* -------------------------------------------------------------------------- */

export async function listPendingSaleExchanges(request: FastifyRequest) {
  await requirePermission(request, 'ventas.manage')
  const { branchId } = await requireBranchAuthContext(request)

  const items = await prisma.cambioVenta.findMany({
    where: {
      deletedAt: null,
      sucursalId: branchId,
      estado: EstadoCambioVenta.PENDIENTE_REEMBOLSO,
    },
    include: exchangeInclude,
    orderBy: { createdAt: 'desc' },
  })

  return { items: items.map(mapExchange) }
}

/* -------------------------------------------------------------------------- */
/* Líneas cambiables de una venta                                             */
/* -------------------------------------------------------------------------- */

/**
 * Devuelve las líneas de la venta original que aún pueden cambiarse (vendidas
 * menos las ya devueltas en cambios previos). Permite construir el selector del
 * cambio sin exponer la venta completa ni confiar en datos del cliente.
 */
export async function getSaleExchangeable(saleId: string, request: FastifyRequest) {
  await requirePermission(request, 'ventas.manage')
  const { branchId } = await requireBranchAuthContext(request)

  const sale = await prisma.venta.findFirst({
    where: { id: saleId, deletedAt: null },
    include: {
      detalles: {
        where: { deletedAt: null },
        include: {
          producto: { select: { id: true, nombre: true, sku: true } },
          presentacion: { select: { id: true, nombre: true } },
        },
      },
    },
  })
  if (!sale) {
    throw createHttpError(404, 'La venta no fue encontrada.')
  }

  const scopeDecision = resolveExchangeScope({
    saleSucursalId: sale.sucursalId,
    authBranchId: branchId,
  })
  if (!scopeDecision.allowed) {
    throw createHttpError(404, 'La venta no fue encontrada.', scopeDecision.code)
  }

  const pendingRefund = await prisma.cambioVenta.findFirst({
    where: {
      ventaOriginalId: sale.id,
      deletedAt: null,
      estado: EstadoCambioVenta.PENDIENTE_REEMBOLSO,
    },
    select: { codigo: true },
  })

  const registeredDetails = sale.detalles.filter(
    (detail) => detail.tipoLinea === 'PRODUCTO_REGISTRADO' && detail.productoId,
  )

  const priorReturnedLines = await prisma.cambioVentaLinea.findMany({
    where: {
      deletedAt: null,
      tipo: TipoLineaCambio.DEVUELTO,
      detalleVentaId: { in: registeredDetails.map((detail) => detail.id) },
      cambioVenta: { deletedAt: null, ventaOriginalId: sale.id },
    },
    select: { detalleVentaId: true, cantidad: true },
  })
  const exchangedByDetail: Record<string, number> = {}
  for (const line of priorReturnedLines) {
    if (!line.detalleVentaId) continue
    exchangedByDetail[line.detalleVentaId] =
      (exchangedByDetail[line.detalleVentaId] ?? 0) + line.cantidad
  }

  return {
    saleId: sale.id,
    estado: sale.estado,
    totalVenta: decimalToNumber(sale.total),
    bloqueadoPorReembolsoPendiente: Boolean(pendingRefund),
    reembolsoPendienteCodigo: pendingRefund?.codigo ?? null,
    lineas: registeredDetails.map((detail) => {
      const changed = exchangedByDetail[detail.id] ?? 0
      return {
        detalleVentaId: detail.id,
        productoId: detail.productoId,
        presentacionId: detail.presentacionId,
        presentacionNombre: detail.presentacion?.nombre ?? null,
        nombre: detail.producto?.nombre ?? 'Producto',
        sku: detail.producto?.sku ?? null,
        cantidadVendida: detail.cantidad,
        cantidadCambiada: changed,
        cantidadDisponible: Math.max(0, detail.cantidad - changed),
        // Precio efectivo por unidad: incluye descuentos y debe coincidir con
        // el importe que el servidor usará al registrar la devolución.
        precioUnitario: detail.cantidad > 0
          ? decimalToNumber(detail.total) / detail.cantidad
          : decimalToNumber(detail.precioUnitario),
      }
    }),
  }
}

