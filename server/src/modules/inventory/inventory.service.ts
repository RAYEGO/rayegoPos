import {
  AccionAuditoria,
  EstadoLote,
  OrigenMovimientoInventario,
  Prisma,
  TipoMovimientoInventario,
} from '@prisma/client'
import type { FastifyRequest } from 'fastify'
import { prisma } from '../../lib/prisma.js'
import { requireBranchAuthContext, requirePermission } from '../../lib/auth.js'
import { canViewCompanyInventory } from '../../shared/inventoryAccess.js'
import { resolveInventoryScope } from './inventoryScope.js'
import { getDateKeyInTimeZone } from '../../lib/timeZoneDate.js'
import {
  buildPackagingSnapshot,
  convertQuantityToBaseUnits,
  resolvePackagingOperationContext,
} from '../../lib/productPackaging.js'

type InventoryDashboardFilters = {
  search?: string
  status?: EstadoLote
  branchId?: string
  productId?: string
}

type CreateInventoryLotPayload = {
  sucursalId?: string
  productoId: string
  proveedorId?: string
  numeroLote: string
  fechaFabricacion?: string
  fechaVencimiento: string
  costoUnitario: number
  stockInicial: number
  stockReservado?: number
  stockBloqueado?: number
  almacen?: string
  observaciones?: string
}

type AdjustInventoryLotPayload = {
  lotId: string
  presentacionId: string
  target: 'DISPONIBLE' | 'RESERVADO' | 'BLOQUEADO'
  operation: 'SUMAR' | 'RESTAR'
  quantity: number
  observaciones?: string
}

type TransferInventoryLotPayload = {
  lotId: string
  destinationBranchId: string
  presentacionId: string
  quantity: number
  destinationWarehouse?: string
  observaciones?: string
}

type RetireExpiredLotPayload = { lotId: string; quantity: number; reason: string }
type ResolveExpiredLotPayload = { managementId: string; disposition: 'DEVUELTO' | 'DESTRUIDO'; constancia?: string }

type InventoryTransaction = Prisma.TransactionClient
type PrismaQueryable = typeof prisma | InventoryTransaction

function createHttpError(statusCode: number, message: string) {
  const error = new Error(message) as Error & { statusCode: number }
  error.statusCode = statusCode
  return error
}

function decimalToNumber(value: Prisma.Decimal | number | null | undefined) {
  if (typeof value === 'number') {
    return value
  }

  return Number(value ?? 0)
}

function toDecimal(value: number, fractionDigits: number) {
  return new Prisma.Decimal(value.toFixed(fractionDigits))
}

function formatDate(value: Date | null | undefined) {
  return value ? value.toISOString().slice(0, 10) : null
}

function formatDateTime(value: Date | null | undefined) {
  return value ? value.toISOString() : null
}

function toOptionalString(value?: string | null) {
  const normalized = value?.trim()
  return normalized ? normalized : undefined
}

function isExpiringSoon(value: Date) {
  const today = new Date()
  today.setHours(0, 0, 0, 0)

  const limit = new Date(today)
  limit.setDate(limit.getDate() + 45)

  return value >= today && value <= limit
}

function resolveLotStatus({
  expiryDate,
  availableUnits,
  blockedUnits,
}: {
  expiryDate: Date
  availableUnits: number
  reservedUnits: number
  blockedUnits: number
}) {
  if (availableUnits <= 0) {
    return blockedUnits > 0 ? EstadoLote.BLOQUEADO : EstadoLote.AGOTADO
  }

  if (formatDate(expiryDate)! < getDateKeyInTimeZone(new Date())) {
    return EstadoLote.VENCIDO
  }

  return EstadoLote.ACTIVO
}

function buildInventoryWarehouseMap(
  inventories: Array<{
    sucursalId: string
    productoId: string
    ubicacion: string | null
  }>,
) {
  return new Map(
    inventories.map((inventory) => [
      `${inventory.sucursalId}:${inventory.productoId}`,
      inventory.ubicacion,
    ]),
  )
}

async function ensureMovementReason(
  tx: InventoryTransaction,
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
    where: {
      codigo: code,
    },
    update: {
      nombre: name,
      descripcion: description,
      tipo: type,
      activo: true,
      updatedById: userId,
    },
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

async function getLotForOperation(tx: InventoryTransaction, lotId: string, lock = false) {
  if (lock) await tx.$queryRaw(Prisma.sql`SELECT id FROM lotes WHERE id = ${lotId}::uuid FOR UPDATE`)
  const lot = await tx.lote.findFirst({
    where: {
      id: lotId,
      deletedAt: null,
    },
    include: {
      sucursal: {
        select: {
          id: true,
          nombre: true,
          empresaId: true,
        },
      },
      producto: {
        select: {
          id: true,
          nombre: true,
          sku: true,
          presentacionesEmpaque: {
            where: { deletedAt: null },
            select: {
              esBase: true,
              permiteCompra: true,
              permiteVenta: true,
              precioVenta: true,
              presentacion: {
                select: {
                  id: true,
                  nombre: true,
                },
              },
            },
          },
          conversionesEmpaque: {
            where: { deletedAt: null },
            select: {
              desdePresentacionId: true,
              haciaPresentacionId: true,
              cantidad: true,
            },
          },
          unidadMedida: {
            select: {
              simbolo: true,
            },
          },
        },
      },
      proveedor: {
        select: {
          razonSocial: true,
        },
      },
    },
  })

  if (!lot) {
    throw createHttpError(404, 'El lote seleccionado no está disponible.')
  }

  return lot
}

async function upsertInventoryWarehouse(
  tx: InventoryTransaction,
  {
    branchId,
    productId,
    userId,
    warehouseName,
  }: {
    branchId: string
    productId: string
    userId: string
    warehouseName?: string
  },
) {
  return tx.inventario.upsert({
    where: {
      sucursalId_productoId: {
        sucursalId: branchId,
        productoId: productId,
      },
    },
    update: {
      ubicacion: toOptionalString(warehouseName),
      updatedById: userId,
    },
    create: {
      sucursalId: branchId,
      productoId: productId,
      ubicacion: toOptionalString(warehouseName),
      createdById: userId,
      updatedById: userId,
    },
  })
}

async function buildLotResponse(client: PrismaQueryable, lotId: string) {
  const lot = await client.lote.findFirst({
    where: {
      id: lotId,
      deletedAt: null,
    },
    include: {
      sucursal: {
        select: {
          id: true,
          nombre: true,
        },
      },
      producto: {
        select: {
          id: true,
          nombre: true,
          sku: true,
          compraPresentacionId: true,
          unidadMedida: {
            select: {
              simbolo: true,
            },
          },
        },
      },
      proveedor: {
        select: {
          razonSocial: true,
        },
      },
    },
  })

  if (!lot) {
    throw createHttpError(404, 'No fue posible reconstruir el lote actualizado.')
  }

  const inventory = await client.inventario.findUnique({
    where: {
      sucursalId_productoId: {
        sucursalId: lot.sucursalId,
        productoId: lot.productoId,
      },
    },
    select: {
      ubicacion: true,
    },
  })

  return {
    id: lot.id,
    productId: lot.productoId,
    productName: lot.producto.nombre,
    sku: lot.producto.sku,
    unitSymbol: lot.producto.unidadMedida.simbolo,
    branchId: lot.sucursalId,
    branchName: lot.sucursal.nombre,
    warehouseName: inventory?.ubicacion ?? 'Mostrador principal',
    supplierName: lot.proveedor?.razonSocial ?? 'Sin proveedor',
    lotCode: lot.numeroLote,
    manufacturedAt: formatDate(lot.fechaFabricacion),
    expiryDate: formatDate(lot.fechaVencimiento),
    receivedAt: formatDate(lot.createdAt),
    unitCost: decimalToNumber(lot.costoUnitario),
    initialUnits: decimalToNumber(lot.stockInicial),
    availableUnits: decimalToNumber(lot.stockDisponible),
    reservedUnits: decimalToNumber(lot.stockReservado),
    blockedUnits: decimalToNumber(lot.stockBloqueado),
    status: resolveLotStatus({
      expiryDate: lot.fechaVencimiento,
      availableUnits: decimalToNumber(lot.stockDisponible),
      reservedUnits: decimalToNumber(lot.stockReservado),
      blockedUnits: decimalToNumber(lot.stockBloqueado),
    }),
    observations: lot.observaciones,
    expiresSoon: decimalToNumber(lot.stockDisponible) > 0 && isExpiringSoon(lot.fechaVencimiento),
  }
}

export async function getInventoryDashboard(
  filters: InventoryDashboardFilters,
  request: FastifyRequest,
) {
  const search = filters.search?.trim()
  const { branchId, companyId, canConsolidate } = await resolveInventoryScope(request, filters.branchId)

  const lotWhere: Prisma.LoteWhereInput = {
    deletedAt: null,
    sucursal: { empresaId: companyId, deletedAt: null },
    sucursalId: branchId,
    ...(filters.productId ? { productoId: filters.productId } : {}),
    ...(search
      ? {
          OR: [
            {
              numeroLote: {
                contains: search,
                mode: 'insensitive',
              },
            },
            {
              producto: {
                nombre: {
                  contains: search,
                  mode: 'insensitive',
                },
              },
            },
            {
              producto: {
                sku: {
                  contains: search,
                  mode: 'insensitive',
                },
              },
            },
            {
              proveedor: {
                razonSocial: {
                  contains: search,
                  mode: 'insensitive',
                },
              },
            },
          ],
        }
      : {}),
  }

  const movementWhere: Prisma.MovimientoInventarioWhereInput = {
    deletedAt: null,
    sucursal: { empresaId: companyId, deletedAt: null },
    sucursalId: branchId,
    ...(filters.productId ? { productoId: filters.productId } : {}),
    ...(search
      ? {
          OR: [
            {
              referencia: {
                contains: search,
                mode: 'insensitive',
              },
            },
            {
              producto: {
                nombre: {
                  contains: search,
                  mode: 'insensitive',
                },
              },
            },
            {
              lote: {
                numeroLote: {
                  contains: search,
                  mode: 'insensitive',
                },
              },
            },
          ],
        }
      : {}),
  }

  const [branches, products, suppliers, inventories, lots, movements] =
    await Promise.all([
      prisma.sucursal.findMany({
        where: {
          deletedAt: null,
          activo: true,
          empresaId: companyId,
          ...(canConsolidate ? {} : { id: branchId }),
        },
        orderBy: {
          nombre: 'asc',
        },
      }),
      prisma.producto.findMany({
        where: {
          deletedAt: null,
          estado: 'ACTIVO',
          empresaId: companyId,
        },
        orderBy: {
          nombre: 'asc',
        },
        select: {
          id: true,
          nombre: true,
          sku: true,
          usoServicioTecnico: true,
          compraPresentacionId: true,
          unidadMedida: {
            select: {
              simbolo: true,
            },
          },
          presentacionesEmpaque: {
            where: { deletedAt: null },
            select: {
              esBase: true,
              permiteCompra: true,
              permiteVenta: true,
              precioVenta: true,
              presentacion: {
                select: {
                  id: true,
                  nombre: true,
                },
              },
            },
          },
          conversionesEmpaque: {
            where: { deletedAt: null },
            select: {
              desdePresentacionId: true,
              haciaPresentacionId: true,
              cantidad: true,
            },
          },
        },
      }),
      prisma.proveedor.findMany({
        where: {
          deletedAt: null,
          activo: true,
          empresaId: companyId,
        },
        orderBy: {
          razonSocial: 'asc',
        },
        select: {
          id: true,
          razonSocial: true,
        },
      }),
      prisma.inventario.findMany({
        where: {
          deletedAt: null,
          sucursalId: branchId,
          sucursal: { empresaId: companyId },
        },
        select: {
          sucursalId: true,
          productoId: true,
          ubicacion: true,
        },
      }),
      prisma.lote.findMany({
        where: lotWhere,
        include: {
          sucursal: {
            select: {
              id: true,
              nombre: true,
            },
          },
          producto: {
            select: {
              id: true,
              nombre: true,
              sku: true,
              usoServicioTecnico: true,
              unidadMedida: {
                select: {
                  simbolo: true,
                },
              },
            },
          },
          proveedor: {
            select: {
              razonSocial: true,
            },
          },
          gestionesVencimiento: {
            orderBy: { retiradoAt: 'desc' },
            take: 10,
          },
        },
        orderBy: [{ fechaVencimiento: 'asc' }, { createdAt: 'asc' }],
      }),
      prisma.movimientoInventario.findMany({
        where: movementWhere,
        include: {
          sucursal: {
            select: {
              nombre: true,
            },
          },
          producto: {
            select: {
              nombre: true,
              sku: true,
            },
          },
          lote: {
            select: {
              numeroLote: true,
              productoId: true,
              sucursalId: true,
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
        take: 20,
      }),
    ])

  const warehouseMap = buildInventoryWarehouseMap(inventories)

  const mappedLots = lots.map((lot) => {
    const warehouseName =
      warehouseMap.get(`${lot.sucursalId}:${lot.productoId}`) ?? 'Mostrador principal'

    return {
      id: lot.id,
      productId: lot.productoId,
      productName: lot.producto.nombre,
      productoUsoServicioTecnico: lot.producto.usoServicioTecnico,
      sku: lot.producto.sku,
      unitSymbol: lot.producto.unidadMedida.simbolo,
      branchId: lot.sucursalId,
      branchName: lot.sucursal.nombre,
      warehouseName,
      supplierName: lot.proveedor?.razonSocial ?? 'Sin proveedor',
      lotCode: lot.numeroLote,
      manufacturedAt: formatDate(lot.fechaFabricacion),
      expiryDate: formatDate(lot.fechaVencimiento),
      receivedAt: formatDate(lot.createdAt),
      unitCost: decimalToNumber(lot.costoUnitario),
      initialUnits: decimalToNumber(lot.stockInicial),
      availableUnits: decimalToNumber(lot.stockDisponible),
      reservedUnits: decimalToNumber(lot.stockReservado),
      blockedUnits: decimalToNumber(lot.stockBloqueado),
      status: resolveLotStatus({
        expiryDate: lot.fechaVencimiento,
        availableUnits: decimalToNumber(lot.stockDisponible),
        reservedUnits: decimalToNumber(lot.stockReservado),
        blockedUnits: decimalToNumber(lot.stockBloqueado),
      }),
      observations: lot.observaciones,
      expiredHandling: lot.gestionesVencimiento.map((handling) => ({
        id: handling.id,
        quantity: handling.cantidad,
        status: handling.estado,
        reason: handling.motivoRetiro,
        proof: handling.constancia,
        retiredAt: handling.retiradoAt.toISOString(),
        resolvedAt: handling.resueltoAt?.toISOString() ?? null,
      })),
      expiresSoon: decimalToNumber(lot.stockDisponible) > 0 && isExpiringSoon(lot.fechaVencimiento),
    }
  })

  const visibleLots = filters.status
    ? mappedLots.filter((lot) => lot.status === filters.status)
    : mappedLots

  const branchSummary = Array.from(
    visibleLots.reduce((summaryMap, lot) => {
      const current = summaryMap.get(lot.branchId) ?? {
        id: lot.branchId,
        name: lot.branchName,
        warehouses: new Set<string>(),
        productIds: new Set<string>(),
        lotCount: 0,
        availableUnits: 0,
        reservedUnits: 0,
        blockedUnits: 0,
        expiringSoonCount: 0,
      }

      current.warehouses.add(lot.warehouseName)
      current.productIds.add(lot.productId)
      current.lotCount += 1
      current.availableUnits += lot.availableUnits
      current.reservedUnits += lot.reservedUnits
      current.blockedUnits += lot.blockedUnits
      current.expiringSoonCount += lot.expiresSoon ? 1 : 0

      summaryMap.set(lot.branchId, current)
      return summaryMap
    }, new Map<string, {
      id: string
      name: string
      warehouses: Set<string>
      productIds: Set<string>
      lotCount: number
      availableUnits: number
      reservedUnits: number
      blockedUnits: number
      expiringSoonCount: number
    }>()),
  ).map(([, branch]) => ({
    id: branch.id,
    name: branch.name,
    warehouseNames: Array.from(branch.warehouses),
    skuCount: branch.productIds.size,
    lotCount: branch.lotCount,
    availableUnits: Number(branch.availableUnits.toFixed(2)),
    reservedUnits: Number(branch.reservedUnits.toFixed(2)),
    blockedUnits: Number(branch.blockedUnits.toFixed(2)),
    expiringSoonCount: branch.expiringSoonCount,
  }))

  const fifoCandidates = [...visibleLots]
    .filter(
      (lot) =>
        lot.availableUnits > 0 &&
        (!lot.expiryDate || lot.expiryDate >= getDateKeyInTimeZone(new Date())) &&
        lot.status !== EstadoLote.VENCIDO &&
        lot.status !== EstadoLote.BLOQUEADO,
    )
    .sort((left, right) => {
      return (left.expiryDate ?? '9999-12-31').localeCompare(right.expiryDate ?? '9999-12-31') ||
        (left.receivedAt ?? '').localeCompare(right.receivedAt ?? '') || left.id.localeCompare(right.id)
    })
    .slice(0, 5)

  const alerts = visibleLots
    .filter(
      (lot) =>
        lot.status === EstadoLote.BLOQUEADO ||
        lot.status === EstadoLote.VENCIDO ||
        lot.expiresSoon ||
        lot.availableUnits <= 0,
    )
    .slice(0, 8)
    .map((lot) => ({
      ...lot,
      alertType:
        lot.status === EstadoLote.BLOQUEADO
          ? 'BLOQUEADO'
          : lot.status === EstadoLote.VENCIDO
            ? 'VENCIDO'
            : lot.availableUnits <= 0
              ? 'SIN_STOCK'
              : 'POR_VENCER',
    }))

  const mappedMovements = movements.map((movement) => {
    const warehouseName = movement.lote
      ? warehouseMap.get(`${movement.lote.sucursalId}:${movement.lote.productoId}`)
      : null

    return {
      id: movement.id,
      createdAt: formatDateTime(movement.fechaMovimiento),
      type: movement.tipo,
      origin: movement.origen,
      productName: movement.producto.nombre,
      sku: movement.producto.sku,
      branchName: movement.sucursal.nombre,
      warehouseName: warehouseName ?? 'Mostrador principal',
      lotCode: movement.lote?.numeroLote ?? 'Sin lote',
      quantity: decimalToNumber(movement.cantidad),
      stockAfter: decimalToNumber(movement.stockResultante),
      unitCost: decimalToNumber(movement.costoUnitario),
      reference: movement.referencia,
      actorName: movement.createdBy
        ? `${movement.createdBy.nombres} ${movement.createdBy.apellidos}`.trim()
        : 'Sistema',
    }
  })

  return {
    scope: { canConsolidate, branchId: branchId ?? null },
    summary: {
      totalAvailableUnits: Number(
        visibleLots.reduce((sum, lot) => sum + lot.availableUnits, 0).toFixed(2),
      ),
      totalReservedUnits: Number(
        visibleLots.reduce((sum, lot) => sum + lot.reservedUnits, 0).toFixed(2),
      ),
      totalBlockedUnits: Number(
        visibleLots.reduce((sum, lot) => sum + lot.blockedUnits, 0).toFixed(2),
      ),
      expiringSoonCount: visibleLots.filter((lot) => lot.expiresSoon).length,
      branchCount: new Set(visibleLots.map((lot) => lot.branchId)).size,
      lotCount: visibleLots.length,
    },
    branchSummary,
    lots: visibleLots,
    movements: mappedMovements,
    alerts,
    fifoCandidates,
    options: {
      branches: branches.map((branch) => ({
        id: branch.id,
        name: branch.nombre,
      })),
      products: products.map((product) => ({
        id: product.id,
        name: product.nombre,
        sku: product.sku,
        usoServicioTecnico: product.usoServicioTecnico,
        unitSymbol: product.unidadMedida.simbolo,
        packaging: buildPackagingSnapshot({
          presentations: product.presentacionesEmpaque ?? [],
          conversions: product.conversionesEmpaque ?? [],
          purchasePresentationId: product.compraPresentacionId,
        }),
      })),
      suppliers: suppliers.map((supplier) => ({
        id: supplier.id,
        name: supplier.razonSocial,
      })),
      warehouses: Array.from(
        inventories.reduce((warehouseMap, inventory) => {
          const warehouseName = toOptionalString(inventory.ubicacion)

          if (!warehouseName) {
            return warehouseMap
          }

          const key = `${inventory.sucursalId}:${warehouseName}`

          if (!warehouseMap.has(key)) {
            warehouseMap.set(key, {
              branchId: inventory.sucursalId,
              name: warehouseName,
            })
          }

          return warehouseMap
        }, new Map<string, { branchId: string; name: string }>()),
      ).map(([, warehouse]) => warehouse),
    },
  }
}

export async function retireExpiredLot(payload: RetireExpiredLotPayload, request: FastifyRequest) {
  await requirePermission(request, 'inventario.manage')
  const { userId, branchId, companyId, roles } = await requireBranchAuthContext(request)
  const reasonText = payload.reason.trim()
  if (reasonText.length < 3 || reasonText.length > 255) throw createHttpError(400, 'Indica un motivo de retiro (3 a 255 caracteres).')
  if (!Number.isInteger(payload.quantity) || payload.quantity <= 0) throw createHttpError(400, 'La cantidad debe ser mayor a cero.')

  return prisma.$transaction(async (tx) => {
    const lot = await getLotForOperation(tx, payload.lotId, true)
    if (lot.sucursal.empresaId !== companyId || (!canViewCompanyInventory(roles) && lot.sucursalId !== branchId)) {
      throw createHttpError(403, 'No tienes permiso para gestionar lotes de otra sucursal.')
    }
    if (formatDate(lot.fechaVencimiento)! >= getDateKeyInTimeZone(new Date())) throw createHttpError(400, 'Solo se pueden retirar lotes vencidos.')
    const available = decimalToNumber(lot.stockDisponible)
    const blocked = decimalToNumber(lot.stockBloqueado)
    if (payload.quantity > available) throw createHttpError(400, 'La cantidad supera el stock disponible. Retira únicamente unidades disponibles; las reservadas requieren revisión.')

    const nextAvailable = available - payload.quantity
    await tx.lote.update({ where: { id: lot.id }, data: { stockDisponible: nextAvailable, stockBloqueado: blocked + payload.quantity, estado: resolveLotStatus({ expiryDate: lot.fechaVencimiento, availableUnits: nextAvailable, reservedUnits: decimalToNumber(lot.stockReservado), blockedUnits: blocked + payload.quantity }), updatedById: userId } })
    const handling = await tx.gestionLoteVencido.create({ data: { loteId: lot.id, cantidad: payload.quantity, motivoRetiro: reasonText, retiradoPorId: userId } })
    const reason = await ensureMovementReason(tx, userId, { code: 'RETIRO_LOTE_VENCIDO', name: 'Retiro de lote vencido', description: 'Retiro de unidades vencidas del stock disponible a stock bloqueado.', type: TipoMovimientoInventario.AJUSTE })
    await tx.movimientoInventario.create({ data: { sucursalId: lot.sucursalId, productoId: lot.productoId, loteId: lot.id, motivoId: reason.id, tipo: TipoMovimientoInventario.AJUSTE, origen: OrigenMovimientoInventario.REGULARIZACION, cantidad: -payload.quantity, costoUnitario: lot.costoUnitario, stockResultante: nextAvailable, referencia: `Retiro vencido ${lot.numeroLote}`, observaciones: reasonText, createdById: userId, updatedById: userId } })
    return { item: { id: handling.id, status: handling.estado, quantity: handling.cantidad } }
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead })
}

export async function resolveExpiredLot(payload: ResolveExpiredLotPayload, request: FastifyRequest) {
  await requirePermission(request, 'inventario.manage')
  const { userId, branchId, companyId, roles } = await requireBranchAuthContext(request)
  const proof = payload.constancia?.trim() || null
  if (proof && proof.length > 255) throw createHttpError(400, 'La constancia no puede superar 255 caracteres.')

  return prisma.$transaction(async (tx) => {
    const handling = await tx.gestionLoteVencido.findUnique({ where: { id: payload.managementId }, include: { lote: { select: { id: true } } } })
    if (!handling) throw createHttpError(404, 'No se encontró el retiro del lote vencido.')
    const lot = await getLotForOperation(tx, handling.loteId, true)
    if (lot.sucursal.empresaId !== companyId || (!canViewCompanyInventory(roles) && lot.sucursalId !== branchId)) throw createHttpError(403, 'No tienes permiso para gestionar lotes de otra sucursal.')
    if (handling.estado !== 'RETIRADO') throw createHttpError(409, 'Este retiro ya fue resuelto.')
    const blocked = decimalToNumber(lot.stockBloqueado)
    if (blocked < handling.cantidad) throw createHttpError(409, 'El stock bloqueado cambió y ya no alcanza para cerrar este retiro.')
    const changed = await tx.gestionLoteVencido.updateMany({ where: { id: handling.id, estado: 'RETIRADO' }, data: { estado: payload.disposition, constancia: proof, resueltoAt: new Date(), resueltoPorId: userId } })
    if (changed.count !== 1) throw createHttpError(409, 'Este retiro ya fue resuelto por otro usuario.')
    const nextBlocked = blocked - handling.cantidad
    await tx.lote.update({ where: { id: lot.id }, data: { stockBloqueado: nextBlocked, estado: resolveLotStatus({ expiryDate: lot.fechaVencimiento, availableUnits: decimalToNumber(lot.stockDisponible), reservedUnits: decimalToNumber(lot.stockReservado), blockedUnits: nextBlocked }), updatedById: userId } })
    const reason = await ensureMovementReason(tx, userId, { code: payload.disposition === 'DEVUELTO' ? 'DEVOLUCION_LOTE_VENCIDO' : 'DESTRUCCION_LOTE_VENCIDO', name: payload.disposition === 'DEVUELTO' ? 'Devolución de lote vencido' : 'Destrucción de lote vencido', description: 'Salida definitiva de unidades previamente retiradas por vencimiento.', type: TipoMovimientoInventario.SALIDA })
    await tx.movimientoInventario.create({ data: { sucursalId: lot.sucursalId, productoId: lot.productoId, loteId: lot.id, motivoId: reason.id, tipo: TipoMovimientoInventario.SALIDA, origen: OrigenMovimientoInventario.REGULARIZACION, cantidad: -handling.cantidad, costoUnitario: lot.costoUnitario, stockResultante: decimalToNumber(lot.stockDisponible), referencia: `${payload.disposition === 'DEVUELTO' ? 'Devuelto' : 'Destruido'} lote ${lot.numeroLote}`, observaciones: proof ?? `Retiro vencido ${handling.id}`, createdById: userId, updatedById: userId } })
    return { item: { id: handling.id, status: payload.disposition, quantity: handling.cantidad, proof } }
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead })
}

export async function createInventoryLot(
  payload: CreateInventoryLotPayload,
  request: FastifyRequest,
) {
  const { userId, branchId } = await requireBranchAuthContext(request)
  const isManualLotEnabled = false
  if (!isManualLotEnabled) {
    throw createHttpError(
      409,
      'En Rayego POS v1.0 los lotes se crean únicamente desde Compras o desde la Carga Inicial de Inventario.',
    )
  }
  const targetBranchId = payload.sucursalId ?? branchId

  if (payload.sucursalId && payload.sucursalId !== branchId) {
    throw createHttpError(403, 'No tienes permisos para registrar lotes en otra sucursal.')
  }
  const stockInitial = Number(payload.stockInicial)
  const reservedUnits = Number(payload.stockReservado ?? 0)
  const blockedUnits = Number(payload.stockBloqueado ?? 0)
  const availableUnits = stockInitial - reservedUnits - blockedUnits
  const expiryDate = new Date(`${payload.fechaVencimiento}T00:00:00`)
  const manufacturedAt = payload.fechaFabricacion
    ? new Date(`${payload.fechaFabricacion}T00:00:00`)
    : null

  if (!Number.isFinite(stockInitial) || stockInitial <= 0) {
    throw createHttpError(400, 'El stock inicial debe ser mayor a 0.')
  }

  if (reservedUnits < 0 || blockedUnits < 0) {
    throw createHttpError(400, 'El stock reservado y bloqueado no puede ser negativo.')
  }

  if (availableUnits < 0) {
    throw createHttpError(
      400,
      'La suma de stock reservado y bloqueado no puede superar el stock inicial.',
    )
  }

  if (Number(payload.costoUnitario) < 0) {
    throw createHttpError(400, 'El costo unitario no puede ser negativo.')
  }

  if (Number.isNaN(expiryDate.getTime())) {
    throw createHttpError(400, 'La fecha de vencimiento no es válida.')
  }

  if (manufacturedAt && Number.isNaN(manufacturedAt.getTime())) {
    throw createHttpError(400, 'La fecha de fabricación no es válida.')
  }

  if (manufacturedAt && manufacturedAt > expiryDate) {
    throw createHttpError(
      400,
      'La fecha de fabricación no puede ser posterior al vencimiento.',
    )
  }

  try {
    const result = await prisma.$transaction(async (tx) => {
      const [branch, product] = await Promise.all([
        tx.sucursal.findFirst({
          where: {
            id: targetBranchId,
            deletedAt: null,
            activo: true,
          },
        }),
        tx.producto.findFirst({
          where: {
            id: payload.productoId,
            deletedAt: null,
            estado: 'ACTIVO',
          },
          select: {
            id: true,
            nombre: true,
            sku: true,
          },
        }),
      ])

      if (!branch) {
        throw createHttpError(404, 'La sucursal seleccionada no está disponible.')
      }

      if (!product) {
        throw createHttpError(404, 'El producto seleccionado no está disponible.')
      }

      if (payload.proveedorId) {
        const supplier = await tx.proveedor.findFirst({
          where: {
            id: payload.proveedorId,
            deletedAt: null,
            activo: true,
          },
        })

        if (!supplier) {
          throw createHttpError(404, 'El proveedor seleccionado no está disponible.')
        }
      }

      const openingReason = await tx.motivoMovimientoInventario.upsert({
        where: {
          codigo: 'APERTURA_LOTE',
        },
        update: {
          nombre: 'Apertura de lote',
          tipo: TipoMovimientoInventario.ENTRADA,
          activo: true,
          updatedById: userId,
        },
        create: {
          codigo: 'APERTURA_LOTE',
          nombre: 'Apertura de lote',
          descripcion: 'Ingreso inicial de un lote al inventario.',
          tipo: TipoMovimientoInventario.ENTRADA,
          activo: true,
          createdById: userId,
          updatedById: userId,
        },
      })

      const reserveReason = await tx.motivoMovimientoInventario.upsert({
        where: {
          codigo: 'RESERVA_INICIAL',
        },
        update: {
          nombre: 'Reserva inicial',
          tipo: TipoMovimientoInventario.RESERVA,
          activo: true,
          updatedById: userId,
        },
        create: {
          codigo: 'RESERVA_INICIAL',
          nombre: 'Reserva inicial',
          descripcion: 'Reserva registrada durante la apertura del lote.',
          tipo: TipoMovimientoInventario.RESERVA,
          activo: true,
          createdById: userId,
          updatedById: userId,
        },
      })

      const blockReason = await tx.motivoMovimientoInventario.upsert({
        where: {
          codigo: 'BLOQUEO_INICIAL',
        },
        update: {
          nombre: 'Bloqueo inicial',
          tipo: TipoMovimientoInventario.AJUSTE,
          activo: true,
          updatedById: userId,
        },
        create: {
          codigo: 'BLOQUEO_INICIAL',
          nombre: 'Bloqueo inicial',
          descripcion: 'Bloqueo registrado durante la apertura del lote.',
          tipo: TipoMovimientoInventario.AJUSTE,
          activo: true,
          createdById: userId,
          updatedById: userId,
        },
      })

      await tx.inventario.upsert({
        where: {
          sucursalId_productoId: {
            sucursalId: targetBranchId,
            productoId: payload.productoId,
          },
        },
        update: {
          ubicacion: toOptionalString(payload.almacen),
          updatedById: userId,
        },
        create: {
          sucursalId: targetBranchId,
          productoId: payload.productoId,
          ubicacion: toOptionalString(payload.almacen),
          createdById: userId,
          updatedById: userId,
        },
      })

      const lot = await tx.lote.create({
        data: {
          sucursalId: targetBranchId,
          productoId: payload.productoId,
          proveedorId: toOptionalString(payload.proveedorId),
          numeroLote: payload.numeroLote.trim().toUpperCase(),
          fechaFabricacion: manufacturedAt ?? undefined,
          fechaVencimiento: expiryDate,
          costoUnitario: toDecimal(Number(payload.costoUnitario), 6),
          stockInicial: stockInitial,
          stockDisponible: availableUnits,
          stockReservado: reservedUnits,
          stockBloqueado: blockedUnits,
          estado: resolveLotStatus({
            expiryDate,
            availableUnits,
            reservedUnits,
            blockedUnits,
          }),
          observaciones: toOptionalString(payload.observaciones),
          createdById: userId,
          updatedById: userId,
        },
        include: {
          sucursal: {
            select: {
              nombre: true,
            },
          },
          producto: {
            select: {
              nombre: true,
              sku: true,
            },
          },
          proveedor: {
            select: {
              razonSocial: true,
            },
          },
        },
      })

      await tx.movimientoInventario.create({
        data: {
          sucursalId: targetBranchId,
          productoId: payload.productoId,
          loteId: lot.id,
          motivoId: openingReason.id,
          tipo: TipoMovimientoInventario.ENTRADA,
          origen: OrigenMovimientoInventario.APERTURA,
          cantidad: stockInitial,
          costoUnitario: toDecimal(Number(payload.costoUnitario), 6),
          stockResultante: stockInitial,
          referencia: `Alta inicial lote ${lot.numeroLote}`,
          observaciones: toOptionalString(payload.observaciones),
          createdById: userId,
          updatedById: userId,
        },
      })

      if (reservedUnits > 0) {
        await tx.movimientoInventario.create({
          data: {
            sucursalId: targetBranchId,
            productoId: payload.productoId,
            loteId: lot.id,
            motivoId: reserveReason.id,
            tipo: TipoMovimientoInventario.RESERVA,
            origen: OrigenMovimientoInventario.APERTURA,
            cantidad: -reservedUnits,
            costoUnitario: toDecimal(Number(payload.costoUnitario), 6),
            stockResultante: stockInitial - reservedUnits,
            referencia: `Reserva inicial lote ${lot.numeroLote}`,
            createdById: userId,
            updatedById: userId,
          },
        })
      }

      if (blockedUnits > 0) {
        await tx.movimientoInventario.create({
          data: {
            sucursalId: targetBranchId,
            productoId: payload.productoId,
            loteId: lot.id,
            motivoId: blockReason.id,
            tipo: TipoMovimientoInventario.AJUSTE,
            origen: OrigenMovimientoInventario.APERTURA,
            cantidad: -blockedUnits,
            costoUnitario: toDecimal(Number(payload.costoUnitario), 6),
            stockResultante: availableUnits,
            referencia: `Bloqueo inicial lote ${lot.numeroLote}`,
            createdById: userId,
            updatedById: userId,
          },
        })
      }

      return {
        id: lot.id,
        productName: lot.producto.nombre,
        sku: lot.producto.sku,
        branchName: lot.sucursal.nombre,
        supplierName: lot.proveedor?.razonSocial ?? 'Sin proveedor',
        lotCode: lot.numeroLote,
        expiryDate: formatDate(lot.fechaVencimiento),
        availableUnits,
        reservedUnits,
        blockedUnits,
        unitCost: Number(payload.costoUnitario),
        status: lot.estado,
      }
    })

    return {
      item: result,
    }
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      throw createHttpError(
        409,
        'Ya existe un lote con ese número para el producto y sucursal seleccionados.',
      )
    }

    throw error
  }
}

export async function adjustInventoryLot(
  payload: AdjustInventoryLotPayload,
  request: FastifyRequest,
) {
  await requirePermission(request, 'inventario.manage')
  const { userId, branchId, companyId, roles } = await requireBranchAuthContext(request)
  const reason = payload.observaciones?.trim() ?? ''
  if (reason.length < 3 || reason.length > 255) throw createHttpError(400, 'Explica el motivo del ajuste (entre 3 y 255 caracteres).')
  payload = { ...payload, observaciones: reason }
  const requestedQuantity = Number(payload.quantity)

  if (
    !Number.isFinite(requestedQuantity) ||
    !Number.isInteger(requestedQuantity) ||
    requestedQuantity <= 0
  ) {
    throw createHttpError(400, 'La cantidad del ajuste debe ser mayor a 0.')
  }

  const auditBefore = {
    lotId: payload.lotId,
    target: payload.target,
    operation: payload.operation,
    requestedQuantity,
    snapshot: null as unknown,
  }

  const lotId = await prisma.$transaction(
    async (tx) => {
      const lot = await getLotForOperation(tx, payload.lotId, true)
      if (lot.sucursal.empresaId !== companyId || (!canViewCompanyInventory(roles) && lot.sucursalId !== branchId)) {
        throw createHttpError(
          403,
          'No tienes permisos para ajustar lotes de otra sucursal.',
        )
      }

      const packagingContext = resolvePackagingOperationContext({
        operation: 'INVENTORY',
        presentationId: payload.presentacionId,
        presentations: lot.producto.presentacionesEmpaque ?? [],
        conversions: lot.producto.conversionesEmpaque ?? [],
      })

      if (!packagingContext.ok) {
        throw createHttpError(400, packagingContext.error)
      }

      const quantity = convertQuantityToBaseUnits({
        quantity: requestedQuantity,
        factorToBase: packagingContext.factorToBase,
      })
      if (quantity === null) {
        throw createHttpError(400, 'No fue posible calcular la cantidad en unidad base.')
      }
      const currentAvailable = decimalToNumber(lot.stockDisponible)
      const currentReserved = decimalToNumber(lot.stockReservado)
      const currentBlocked = decimalToNumber(lot.stockBloqueado)

      auditBefore.snapshot = {
        lotNumber: lot.numeroLote,
        productId: lot.productoId,
        productName: lot.producto?.nombre ?? null,
        sku: lot.producto?.sku ?? null,
        availableBefore: currentAvailable,
        reservedBefore: currentReserved,
        blockedBefore: currentBlocked,
      }

      let nextAvailable = currentAvailable
      let nextReserved = currentReserved
      let nextBlocked = currentBlocked
      let movementType: TipoMovimientoInventario = TipoMovimientoInventario.AJUSTE
      let signedQuantity: number = payload.operation === 'SUMAR' ? quantity : -quantity
      let reference: string = 'Ajuste manual de inventario'
      let auditAction = ''
      let auditAfterDescription = ''

      if (payload.target === 'DISPONIBLE') {
        nextAvailable =
          payload.operation === 'SUMAR'
            ? currentAvailable + quantity
            : currentAvailable - quantity

        if (nextAvailable < 0) {
          throw createHttpError(
            400,
            'No puedes restar una cantidad mayor al stock disponible.',
          )
        }

        if (payload.operation === 'SUMAR') {
          movementType = TipoMovimientoInventario.ENTRADA
          auditAction = 'Ajuste disponible (sumar)'
          auditAfterDescription = `Sumaron ${quantity} unidad(es) base a disponible.`
          reference = `Ingreso manual lote ${lot.numeroLote}`
        } else {
          movementType = TipoMovimientoInventario.AJUSTE
          auditAction = 'Ajuste disponible (restar)'
          auditAfterDescription = `Restaron ${quantity} unidad(es) base a disponible.`
          reference = `Salida por ajuste lote ${lot.numeroLote}`
        }
      }

      if (payload.target === 'RESERVADO') {
        if (payload.operation === 'SUMAR') {
          if (currentAvailable < quantity) {
            throw createHttpError(
              400,
              'No puedes reservar más de lo disponible en stock.',
            )
          }

          nextAvailable = currentAvailable - quantity
          nextReserved = currentReserved + quantity
          movementType = TipoMovimientoInventario.RESERVA
          signedQuantity = -quantity
          auditAction = 'Ajuste reservado (sumar)'
          auditAfterDescription = `Pasaron ${quantity} unidad(es) base de disponible a reservado.`
          reference = `Reserva operativa lote ${lot.numeroLote}`
        } else {
          if (currentReserved < quantity) {
            throw createHttpError(
              400,
              'No puedes liberar más de lo reservado actualmente.',
            )
          }

          nextReserved = currentReserved - quantity
          nextAvailable = currentAvailable + quantity
          movementType = TipoMovimientoInventario.LIBERACION
          signedQuantity = quantity
          auditAction = 'Ajuste reservado (restar)'
          auditAfterDescription = `Liberaron ${quantity} unidad(es) base de reservado a disponible.`
          reference = `Liberación de reserva lote ${lot.numeroLote}`
        }
      }

      if (payload.target === 'BLOQUEADO') {
        if (payload.operation === 'SUMAR') {
          if (currentAvailable < quantity) {
            throw createHttpError(
              400,
              'No puedes bloquear más de lo disponible en stock.',
            )
          }

          nextAvailable = currentAvailable - quantity
          nextBlocked = currentBlocked + quantity
          movementType = TipoMovimientoInventario.AJUSTE
          signedQuantity = -quantity
          auditAction = 'Ajuste bloqueado (sumar)'
          auditAfterDescription = `Pasaron ${quantity} unidad(es) base de disponible a bloqueado.`
          reference = `Bloqueo operativo lote ${lot.numeroLote}`
        } else {
          if (currentBlocked < quantity) {
            throw createHttpError(
              400,
              'No puedes liberar más de lo bloqueado actualmente.',
            )
          }

          nextBlocked = currentBlocked - quantity
          nextAvailable = currentAvailable + quantity
          movementType = TipoMovimientoInventario.LIBERACION
          signedQuantity = quantity
          auditAction = 'Ajuste bloqueado (restar)'
          auditAfterDescription = `Liberaron ${quantity} unidad(es) base de bloqueado a disponible.`
          reference = `Liberación de bloqueo lote ${lot.numeroLote}`
        }
      }

      const reason = await ensureMovementReason(tx, userId, {
        code: `AJUSTE_${payload.target}_${payload.operation}`,
        name: `Ajuste ${payload.target.toLowerCase()} ${payload.operation.toLowerCase()}`,
        description: 'Movimiento operativo manual registrado desde el módulo de inventario.',
        type: movementType,
      })

      const status = resolveLotStatus({
        expiryDate: lot.fechaVencimiento,
        availableUnits: nextAvailable,
        reservedUnits: nextReserved,
        blockedUnits: nextBlocked,
      })

      await tx.lote.update({
        where: {
          id: lot.id,
        },
        data: {
          stockDisponible: nextAvailable,
          stockReservado: nextReserved,
          stockBloqueado: nextBlocked,
          estado: status,
          observaciones: toOptionalString(payload.observaciones) ?? lot.observaciones ?? undefined,
          updatedById: userId,
        },
      })

      await tx.movimientoInventario.create({
        data: {
          sucursalId: lot.sucursalId,
          productoId: lot.productoId,
          loteId: lot.id,
          motivoId: reason.id,
          tipo: movementType,
          origen: OrigenMovimientoInventario.AJUSTE,
          cantidad: signedQuantity,
          costoUnitario: lot.costoUnitario,
          stockResultante: nextAvailable,
          referencia: reference,
          observaciones: toOptionalString(payload.observaciones),
          createdById: userId,
          updatedById: userId,
        },
      })

      await tx.auditoria.create({
        data: {
          usuarioId: userId,
          tabla: 'lote',
          registroId: lot.id,
          accion: AccionAuditoria.UPDATE,
          fechaEvento: new Date(),
          valorAnterior: {
            ...auditBefore,
            resumen: auditAction || 'Ajuste operativo de lote',
            detalles: auditAfterDescription || null,
          } as unknown as Prisma.InputJsonValue,
          valorNuevo: {
            lotId: payload.lotId,
            target: payload.target,
            operation: payload.operation,
            requestedQuantity,
            observaciones: toOptionalString(payload.observaciones) ?? null,
            resumen: auditAction || 'Ajuste operativo de lote',
            detalles: auditAfterDescription || null,
            snapshot: {
              lotNumber: lot.numeroLote,
              productId: lot.productoId,
              productName: lot.producto?.nombre ?? null,
              sku: lot.producto?.sku ?? null,
              availableAfter: nextAvailable,
              reservedAfter: nextReserved,
              blockedAfter: nextBlocked,
              newStatus: status,
            },
          } as unknown as Prisma.InputJsonValue,
          createdById: userId,
          updatedById: userId,
        },
      })

      return lot.id
    },
    {
      timeout: 20000,
      maxWait: 25000,
    },
  )

  const item = await buildLotResponse(prisma, lotId)

  return {
    item,
  }
}

export async function transferInventoryLot(
  payload: TransferInventoryLotPayload,
  request: FastifyRequest,
) {
  await requirePermission(request, 'inventario.manage')
  const { userId, branchId, companyId, roles } = await requireBranchAuthContext(request)
  const requestedQuantity = Number(payload.quantity)

  if (
    !Number.isFinite(requestedQuantity) ||
    !Number.isInteger(requestedQuantity) ||
    requestedQuantity <= 0
  ) {
    throw createHttpError(400, 'La cantidad a transferir debe ser mayor a 0.')
  }

  const sourceLotId = await prisma.$transaction(
    async (tx) => {
      const sourceLot = await getLotForOperation(tx, payload.lotId, true)
    if (sourceLot.sucursal.empresaId !== companyId || (!canViewCompanyInventory(roles) && sourceLot.sucursalId !== branchId)) {
      throw createHttpError(
        403,
        'No tienes permisos para transferir lotes de otra sucursal.',
      )
    }
    if (sourceLot.estado !== EstadoLote.ACTIVO || sourceLot.fechaVencimiento.toISOString().slice(0, 10) < getDateKeyInTimeZone(new Date())) {
      throw createHttpError(400, 'Solo puedes transferir stock de lotes activos y no vencidos.')
    }
    const sourceAvailable = decimalToNumber(sourceLot.stockDisponible)

    const packagingContext = resolvePackagingOperationContext({
      operation: 'INVENTORY',
      presentationId: payload.presentacionId,
      presentations: sourceLot.producto.presentacionesEmpaque ?? [],
      conversions: sourceLot.producto.conversionesEmpaque ?? [],
    })

    if (!packagingContext.ok) {
      throw createHttpError(400, packagingContext.error)
    }

    const quantity = convertQuantityToBaseUnits({
      quantity: requestedQuantity,
      factorToBase: packagingContext.factorToBase,
    })
    if (quantity === null) {
      throw createHttpError(400, 'No fue posible calcular la cantidad en unidad base.')
    }

    if (payload.destinationBranchId === sourceLot.sucursalId) {
      throw createHttpError(
        400,
        'La sucursal destino debe ser distinta de la sucursal origen.',
      )
    }

    if (sourceAvailable < quantity) {
      throw createHttpError(
        400,
        'No hay stock disponible suficiente en el lote para transferir esa cantidad.',
      )
    }

    const destinationBranch = await tx.sucursal.findFirst({
      where: {
        id: payload.destinationBranchId,
        empresaId: companyId,
        deletedAt: null,
        activo: true,
      },
      select: {
        id: true,
        nombre: true,
      },
    })

    if (!destinationBranch) {
      throw createHttpError(404, 'La sucursal destino no está disponible.')
    }

    const transferReason = await ensureMovementReason(tx, userId, {
      code: 'TRANSFERENCIA_LOTE',
      name: 'Transferencia de lote',
      description: 'Movimiento entre sucursales registrado desde el módulo de inventario.',
      type: TipoMovimientoInventario.TRANSFERENCIA,
    })

    const nextSourceAvailable = sourceAvailable - quantity
    const sourceStatus = resolveLotStatus({
      expiryDate: sourceLot.fechaVencimiento,
      availableUnits: nextSourceAvailable,
      reservedUnits: decimalToNumber(sourceLot.stockReservado),
      blockedUnits: decimalToNumber(sourceLot.stockBloqueado),
    })

    await tx.lote.update({
      where: {
        id: sourceLot.id,
      },
      data: {
        stockDisponible: nextSourceAvailable,
        estado: sourceStatus,
        updatedById: userId,
      },
    })

    await upsertInventoryWarehouse(tx, {
      branchId: payload.destinationBranchId,
      productId: sourceLot.productoId,
      userId,
      warehouseName: payload.destinationWarehouse,
    })

    const destinationLot = await tx.lote.upsert({
      where: {
        sucursalId_productoId_numeroLote: {
          sucursalId: payload.destinationBranchId,
          productoId: sourceLot.productoId,
          numeroLote: sourceLot.numeroLote,
        },
      },
      update: {
        proveedorId: sourceLot.proveedorId ?? undefined,
        fechaFabricacion: sourceLot.fechaFabricacion ?? undefined,
        fechaVencimiento: sourceLot.fechaVencimiento,
        costoUnitario: sourceLot.costoUnitario,
        stockInicial: {
          increment: quantity,
        },
        stockDisponible: {
          increment: quantity,
        },
        estado: resolveLotStatus({
          expiryDate: sourceLot.fechaVencimiento,
          availableUnits: quantity,
          reservedUnits: 0,
          blockedUnits: 0,
        }),
        observaciones:
          toOptionalString(payload.observaciones) ?? sourceLot.observaciones ?? undefined,
        updatedById: userId,
      },
      create: {
        sucursalId: payload.destinationBranchId,
        productoId: sourceLot.productoId,
        proveedorId: sourceLot.proveedorId ?? undefined,
        numeroLote: sourceLot.numeroLote,
        fechaFabricacion: sourceLot.fechaFabricacion ?? undefined,
        fechaVencimiento: sourceLot.fechaVencimiento,
        costoUnitario: sourceLot.costoUnitario,
        stockInicial: quantity,
        stockDisponible: quantity,
        stockReservado: 0,
        stockBloqueado: 0,
        estado: resolveLotStatus({
          expiryDate: sourceLot.fechaVencimiento,
          availableUnits: quantity,
          reservedUnits: 0,
          blockedUnits: 0,
        }),
        observaciones:
          toOptionalString(payload.observaciones) ?? sourceLot.observaciones ?? undefined,
        createdById: userId,
        updatedById: userId,
      },
      select: {
        id: true,
      },
    })

    const updatedDestinationLot = await tx.lote.findUniqueOrThrow({
      where: {
        id: destinationLot.id,
      },
      select: {
        stockDisponible: true,
        stockReservado: true,
        stockBloqueado: true,
        fechaVencimiento: true,
      },
    })

    const destinationStatus = resolveLotStatus({
      expiryDate: updatedDestinationLot.fechaVencimiento,
      availableUnits: decimalToNumber(updatedDestinationLot.stockDisponible),
      reservedUnits: decimalToNumber(updatedDestinationLot.stockReservado),
      blockedUnits: decimalToNumber(updatedDestinationLot.stockBloqueado),
    })

    await tx.lote.update({
      where: {
        id: destinationLot.id,
      },
      data: {
        estado: destinationStatus,
        updatedById: userId,
      },
    })

    const transferReference = `Transferencia ${sourceLot.numeroLote} a ${destinationBranch.nombre}`

    await tx.movimientoInventario.createMany({
      data: [
        {
          sucursalId: sourceLot.sucursalId,
          productoId: sourceLot.productoId,
          loteId: sourceLot.id,
          motivoId: transferReason.id,
          tipo: TipoMovimientoInventario.TRANSFERENCIA,
          origen: OrigenMovimientoInventario.TRANSFERENCIA,
          cantidad: -quantity,
          costoUnitario: sourceLot.costoUnitario,
          stockResultante: nextSourceAvailable,
          referencia: transferReference,
          observaciones: toOptionalString(payload.observaciones),
          createdById: userId,
          updatedById: userId,
        },
        {
          sucursalId: payload.destinationBranchId,
          productoId: sourceLot.productoId,
          loteId: destinationLot.id,
          motivoId: transferReason.id,
          tipo: TipoMovimientoInventario.TRANSFERENCIA,
          origen: OrigenMovimientoInventario.TRANSFERENCIA,
          cantidad: quantity,
          costoUnitario: sourceLot.costoUnitario,
          stockResultante: updatedDestinationLot.stockDisponible,
          referencia: `Transferencia ${sourceLot.numeroLote} desde ${sourceLot.sucursal.nombre}`,
          observaciones: toOptionalString(payload.observaciones),
          createdById: userId,
          updatedById: userId,
        },
      ],
    })

    return sourceLot.id
  },
  {
    timeout: 20000,
    maxWait: 25000,
  },
)

  const item = await buildLotResponse(prisma, sourceLotId)

  return {
    item,
  }
}
