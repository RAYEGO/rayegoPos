import {
  EstadoCambioVenta,
  EstadoLote,
  EstadoVenta,
  EstadoAperturaCaja,
  EstadoTurnoCaja,
  CodigoFormaPago,
  AfectacionIgv,
  TipoMovimientoCaja,
  TipoMovimientoSaldoPrepago,
  OperacionCaja,
  OrigenMovimientoInventario,
  Prisma,
  TipoComprobante,
  TipoMovimientoInventario,
  TipoLineaVenta,
} from '@prisma/client'
import type { FastifyRequest } from 'fastify'
import { prisma } from '../../lib/prisma.js'
import { requireBranchAuthContext, requireCanCancelSales, requirePermission } from '../../lib/auth.js'
import {
  buildSaleCancellationAudit,
  resolveSaleAttribution,
  resolveSaleCancelScope,
  resolveSaleTurnRequirement,
  validateSaleCancelReason,
} from '../../lib/cashFlowRules.js'
import {
  buildSaleFingerprint,
  resolveSaleIdempotencyDecision,
  SALE_IDEMPOTENCY_CONFLICT_CODE,
} from '../../lib/saleIdempotency.js'
import type { AuthRole } from '../../modules/auth/auth.types.js'
import {
  buildPackagingSnapshot,
  convertAmountToBaseUnit,
  convertQuantityToBaseUnits,
  resolvePackagingOperationContext,
} from '../../lib/productPackaging.js'
import { buildEnsureDefaultPaymentMethodsUpsert, classifyPaymentMethod } from '../../shared/payment-catalog.js'
import {
  recordDigitalSummaryAdjustmentForReverseMovement,
  resolveTurnoCajaIdForMovement,
} from '../cashier/turnos.service.js'
import { getXmlPeruSignedXml, refreshXmlPeruSaleStatus, retryXmlPeruSale, sendXmlPeruSale } from './xmlperu-emission.service.js'
import { issueXmlPeruCreditNote, refreshXmlPeruCreditNote } from './xmlperu-credit-note.service.js'
import { awardLoyaltyPoints, reverseLoyaltyPointsForSale } from '../customers/loyalty.service.js'

const ROLE_DISCOUNT_CAP: Readonly<Partial<Record<AuthRole, number>>> = {
  CAJERO: 10,
  CAJERO_BOTICA: 10,
  CAJERO_ST: 10,
  SUPERVISOR: 20,
  SUPERVISOR_BOTICA: 20,
  SUPERVISOR_ST: 20,
}

function resolveMaxDiscountPercentForRoles(userRoles: AuthRole[]): { cap: number; admin: boolean; label: string } {
  if (!userRoles.length) return { cap: 0, admin: false, label: 'Sin rol' }
  const adminRoles: ReadonlySet<AuthRole> = new Set<AuthRole>([
    'ADMIN_POS',
    'ADMIN',
    'ADMIN_EMPRESA',
    'ADMIN_BOTICA',
    'ADMIN_SERVICIO_TECNICO',
  ])
  if (userRoles.some((role) => adminRoles.has(role))) {
    return { cap: 100, admin: true, label: 'Administrador' }
  }
  let effectiveCap = 0
  let effectiveLabel = 'Sin permiso de descuento'
  for (const role of userRoles) {
    const candidate = ROLE_DISCOUNT_CAP[role] ?? null
    if (candidate === null) continue
    if (candidate > effectiveCap) {
      effectiveCap = candidate
      effectiveLabel = role
    }
  }
  return { cap: effectiveCap, admin: false, label: effectiveLabel }
}

const saleInclude = {
  sucursal: {
    select: {
      id: true,
      nombre: true,
    },
  },
  cliente: {
    select: {
      id: true,
      nombres: true,
      apellidos: true,
      razonSocial: true,
      nombreCompleto: true,
      numeroDocumento: true,
    },
  },
  usuarioResponsable: {
    select: {
      id: true,
      nombres: true,
      apellidos: true,
    },
  },
  detalles: {
    where: {
      deletedAt: null,
    },
    include: {
      producto: {
        select: {
          id: true,
          nombre: true,
          sku: true,
          requiereReceta: true,
          esControlado: true,
          unidadMedida: {
            select: {
              simbolo: true,
            },
          },
        },
      },
      presentacion: {
        select: {
          id: true,
          nombre: true,
        },
      },
      lotesAsignados: {
        where: {
          deletedAt: null,
        },
        include: {
          lote: {
            select: {
              id: true,
              numeroLote: true,
              fechaVencimiento: true,
            },
          },
        },
      },
    },
  },
  pagos: {
    where: {
      deletedAt: null,
    },
    include: {
      formaPago: {
        select: {
          codigo: true,
          nombre: true,
          permiteVuelto: true,
        },
      },
    },
  },
  cambiosVenta: {
    where: { deletedAt: null },
    select: { id: true, estado: true, totalEntregado: true },
  },
  notasCredito: {
    orderBy: { createdAt: 'asc' },
    select: { id: true, serie: true, numero: true },
  },
} satisfies Prisma.VentaInclude

type SaleWithRelations = Prisma.VentaGetPayload<{
  include: typeof saleInclude
}>

type SalesDashboardFilters = {
  search?: string
  branchId?: string
  commercialTypeId?: string
  activePrincipleId?: string
  categoryId?: string
  availability?: 'TODOS' | 'CON_STOCK' | 'SIN_STOCK'
}

type CreateSaleItemProductoRegistrado = {
  tipoLinea: 'PRODUCTO_REGISTRADO'
  productoId: string
  cantidad: number
  presentacionId: string
  descuentoTotal?: number
  afectacionIgv?: AfectacionIgv
  porcentajeImpuesto?: number
}

type CreateSaleItemVentaRapida = {
  tipoLinea: 'VENTA_RAPIDA'
  descripcion: string
  simboloUnidad: string
  precioUnitario: number
  cantidad: number
  descuentoTotal?: number
  afectacionIgv?: AfectacionIgv
  porcentajeImpuesto?: number
}

type CreateSaleItem = CreateSaleItemProductoRegistrado | CreateSaleItemVentaRapida

type CreateSalePayload = {
  sucursalId?: string
  clienteId?: string
  clienteSnapshot?: {
    tipoDocumento: 'DNI' | 'RUC'
    numeroDocumento: string
    nombre: string
    direccion?: string | null
  }
  tipoComprobante?: TipoComprobante
  observaciones?: string
  /**
   * Etapa 4: clave de idempotencia por intento de emisiÃ³n, generada en el
   * cliente y reutilizada en cada reintento. Obligatoria (validada en la ruta).
   */
  idempotencyKey: string
  items: CreateSaleItem[]
  payments: Array<{
    formaPagoId: string
    monto: number
    referenciaExterna?: string
    observaciones?: string
  }>
}

type LotCandidate = {
  id: string
  productoId: string
  numeroLote: string
  fechaVencimiento: Date
  costoUnitario: Prisma.Decimal
  stockDisponible: number
  stockReservado: number
  stockBloqueado: number
  estado: EstadoLote
}

function createHttpError(statusCode: number, message: string, code?: string) {
  const error = new Error(message) as Error & { statusCode: number; code?: string }
  error.statusCode = statusCode
  if (code) error.code = code
  return error
}

type ElectronicBillingCompany = {
  razonSocial: string
  numeroDocumento: string
  direccion: string | null
}

type ElectronicBillingBranch = {
  ubigeo: string | null
  departamento: string | null
  provincia: string | null
  distrito: string | null
  direccion: string | null
}

function getElectronicBillingMissingFields(
  company: ElectronicBillingCompany | null,
  branch: ElectronicBillingBranch | null,
): string[] {
  const missing: string[] = []
  if (!company?.razonSocial.trim()) missing.push('razón social de la empresa')
  if (!/^\d{11}$/.test(company?.numeroDocumento ?? '')) missing.push('RUC de 11 dígitos')
  if (!/^\d{6}$/.test(branch?.ubigeo ?? '')) missing.push('ubigeo de la sucursal')
  if (!branch?.departamento?.trim()) missing.push('departamento de la sucursal')
  if (!branch?.provincia?.trim()) missing.push('provincia de la sucursal')
  if (!branch?.distrito?.trim()) missing.push('distrito de la sucursal')
  if (!(branch?.direccion?.trim() || company?.direccion?.trim())) {
    missing.push('dirección fiscal de la empresa o sucursal')
  }
  return missing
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

function toOptionalString(value?: string | null) {
  const normalized = value?.trim()
  return normalized ? normalized : undefined
}

function formatDate(value: Date | null | undefined) {
  return value ? value.toISOString().slice(0, 10) : null
}

function formatDateTime(value: Date | null | undefined) {
  return value ? value.toISOString() : null
}

function formatFullName(user: { nombres: string; apellidos: string | null }) {
  return `${user.nombres} ${user.apellidos ?? ''}`.trim()
}

function getCustomerDisplayName(
  customer:
    | {
        nombreCompleto: string | null
        razonSocial: string | null
        nombres: string | null
        apellidos: string | null
      }
    | null
    | undefined,
  snapshotValue?: Prisma.JsonValue | null,
) {
  const snapshot = readSaleCustomerSnapshot(snapshotValue)
  if (!customer) {
    return snapshot?.nombre ?? 'Venta mostrador'
  }

  return (
    customer.nombreCompleto ??
    customer.razonSocial ??
    `${customer.nombres ?? ''} ${customer.apellidos ?? ''}`.trim() ??
    'Cliente'
  )
}

type SaleCustomerSnapshot = NonNullable<CreateSalePayload['clienteSnapshot']>

function readSaleCustomerSnapshot(value: Prisma.JsonValue | null | undefined): SaleCustomerSnapshot | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const snapshot = value as Prisma.JsonObject
  const tipoDocumento = snapshot.tipoDocumento
  const numeroDocumento = snapshot.numeroDocumento
  const nombre = snapshot.nombre
  const direccion = snapshot.direccion
  if (
    (tipoDocumento !== 'DNI' && tipoDocumento !== 'RUC') ||
    typeof numeroDocumento !== 'string' ||
    typeof nombre !== 'string' ||
    !nombre.trim()
  ) {
    return null
  }
  return {
    tipoDocumento,
    numeroDocumento,
    nombre,
    direccion: typeof direccion === 'string' ? direccion : null,
  }
}

function buildSaleCode(index: number) {
  return `VNT-${String(index).padStart(6, '0')}`
}

type SaleEmissionResult = {
  item: {
    id: string
    code: string
    customerName: string
    cashierName: string
    totalAmount: number
    paidAmount: number
    changeAmount: number
    outstandingAmount: number
    status: EstadoVenta
    electronicStatus: string | null
  }
}

/**
 * Construye la respuesta de emisiÃ³n a partir de la venta persistida. Se usa
 * tanto en la creaciÃ³n real como en la reproducciÃ³n por idempotencia, de modo
 * que un reenvÃ­o devuelva exactamente la misma forma que la emisiÃ³n original.
 */
function buildSaleEmissionResult(sale: SaleWithRelations): SaleEmissionResult {
  const totalAmount = decimalToNumber(sale.total)
  const outstandingAmount = decimalToNumber(sale.saldoPendiente)
  const changeAmount = decimalToNumber(sale.vuelto)

  return {
    item: {
      id: sale.id,
      code:
        formatDocumentNumber({ serie: sale.serie, numero: sale.numero }) ??
        `VNT-${sale.id.slice(0, 6).toUpperCase()}`,
        customerName: getCustomerDisplayName(sale.cliente, sale.clienteSnapshot),
      cashierName: formatFullName(sale.usuarioResponsable),
      totalAmount,
      // Los pagos no se guardan como suma aparte; se derivan de los importes
      // persistidos: paid = total - saldoPendiente + vuelto.
      paidAmount: Number((totalAmount - outstandingAmount + changeAmount).toFixed(2)),
      changeAmount,
      outstandingAmount,
      status: sale.estado,
      electronicStatus: sale.xmlPeruEstado,
    },
  }
}

/**
 * Detecta la violaciÃ³n de unicidad de `idempotency_key` (Prisma P2002). Si el
 * motor no informa el campo, se asume posible y se confirma con una relectura.
 */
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

  return true
}

/** Traduce un conflicto de idempotencia a un error HTTP 409 claro. */
function throwIdempotencyConflict(): never {
  throw createHttpError(
    409,
    'Ya existe una venta con la misma clave de idempotencia pero con datos diferentes. Inicia una nueva venta.',
    SALE_IDEMPOTENCY_CONFLICT_CODE,
  )
}

/**
 * Resuelve una solicitud para una clave de idempotencia ya persistida: devuelve
 * la venta existente (mismo intento del MISMO usuario) o lanza 409 (clave
 * reutilizada por otro usuario, en otra sucursal o con datos distintos). El 409
 * es genÃ©rico: no revela la existencia ni los datos de una venta ajena. No
 * repite ningÃºn efecto secundario.
 */
function resolveIdempotentSaleReplay(
  sale: SaleWithRelations,
  incomingFingerprint: string,
  userId: string,
  branchId: string,
): SaleEmissionResult {
  const decision = resolveSaleIdempotencyDecision({
    existing: {
      fingerprint: sale.idempotencyFingerprint,
      sucursalId: sale.sucursalId,
      usuarioResponsableId: sale.usuarioResponsableId,
    },
    incomingFingerprint,
    userId,
    branchId,
  })

  if (decision.action === 'CONFLICT') {
    throwIdempotencyConflict()
  }

  return buildSaleEmissionResult(sale)
}

function resolveDefaultDocumentSerie(tipoComprobante: TipoComprobante) {
  if (tipoComprobante === TipoComprobante.FACTURA) return 'F001'
  if (tipoComprobante === TipoComprobante.BOLETA) return 'B001'
  return 'T001'
}

function formatDocumentNumber({
  serie,
  numero,
}: {
  serie: string | null | undefined
  numero: string | null | undefined
}) {
  if (serie && numero) return `${serie}-${numero}`
  return null
}

function isColdChainProduct(productName: string) {
  return /insulina|vacuna|refriger|cadena de frio/i.test(productName)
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

  if (expiryDate < today) {
    return EstadoLote.VENCIDO
  }

  if (availableUnits <= 0 && blockedUnits > 0) {
    return EstadoLote.BLOQUEADO
  }

  if (availableUnits <= 0 && reservedUnits <= 0 && blockedUnits <= 0) {
    return EstadoLote.AGOTADO
  }

  return EstadoLote.ACTIVO
}

async function getAuthenticatedUserId(request: FastifyRequest) {
  const { userId } = await requireBranchAuthContext(request)
  return userId
}

async function buildSaleCodeMap() {
  const orderedSales = await prisma.venta.findMany({
    where: {
      deletedAt: null,
    },
    select: {
      id: true,
    },
    orderBy: [{ fechaEmision: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
  })

  return new Map(orderedSales.map((sale, index) => [sale.id, buildSaleCode(index + 1)]))
}

async function ensureDefaultPaymentMethods(
  db: Prisma.TransactionClient | typeof prisma,
  userId?: string,
) {
  const upserts = buildEnsureDefaultPaymentMethodsUpsert(userId)
  await Promise.all(
    upserts.map((upsert) =>
      db.formaPago.upsert({
        where: upsert.where,
        update: upsert.update,
        create: upsert.create,
      }),
    ),
  )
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

function mapRecentSale(sale: SaleWithRelations, codeMap: Map<string, string>) {
  const persistedDocumentNumber = formatDocumentNumber({ serie: sale.serie, numero: sale.numero })
  const code =
    persistedDocumentNumber ?? codeMap.get(sale.id) ?? `VNT-${sale.id.slice(0, 6).toUpperCase()}`

  return {
    id: sale.id,
    code,
    customerName: getCustomerDisplayName(sale.cliente, sale.clienteSnapshot),
    cashierName: formatFullName(sale.usuarioResponsable),
    branchId: sale.sucursalId,
    branchName: sale.sucursal.nombre,
    turnoCajaId: sale.turnoCajaId,
    aperturaCajaId: sale.aperturaCajaId,
    createdAt: formatDateTime(sale.fechaEmision),
    totalAmount: decimalToNumber(sale.total),
    outstandingAmount: decimalToNumber(sale.saldoPendiente),
    paymentMethods: sale.pagos.map((payment) => payment.formaPago.codigo),
    itemCount: sale.detalles.length,
    creditNotes: sale.notasCredito.map((note) => `${note.serie}-${note.numero}`),
    exchangeCount: sale.cambiosVenta.length,
    pendingReturnCount: sale.cambiosVenta.filter(
      (exchange) => exchange.estado === EstadoCambioVenta.PENDIENTE_REEMBOLSO &&
        decimalToNumber(exchange.totalEntregado) === 0,
    ).length,
    approvedReturnCount: sale.cambiosVenta.filter(
      (exchange) => exchange.estado === EstadoCambioVenta.LIQUIDADO &&
        decimalToNumber(exchange.totalEntregado) === 0,
    ).length,
    pendingRefundCount: sale.cambiosVenta.filter(
      (exchange) => exchange.estado === EstadoCambioVenta.PENDIENTE_REEMBOLSO &&
        decimalToNumber(exchange.totalEntregado) > 0,
    ).length,
    completedExchangeCount: sale.cambiosVenta.filter(
      (exchange) => decimalToNumber(exchange.totalEntregado) > 0 &&
        exchange.estado !== EstadoCambioVenta.PENDIENTE_REEMBOLSO,
    ).length,
    status: sale.estado,
  }
}

function mapDispensations(sales: SaleWithRelations[], codeMap: Map<string, string>) {
  return sales.flatMap((sale) =>
    sale.detalles
      .filter((detail) =>
        detail.tipoLinea === 'PRODUCTO_REGISTRADO' &&
        detail.producto &&
        (detail.producto.requiereReceta || detail.producto.esControlado),
      )
      .map((detail) => ({
        id: detail.id,
        saleId: sale.id,
        saleCode:
          formatDocumentNumber({ serie: sale.serie, numero: sale.numero }) ??
          codeMap.get(sale.id) ??
          `VNT-${sale.id.slice(0, 6).toUpperCase()}`,
        productName: detail.producto!.nombre,
        customerName: getCustomerDisplayName(sale.cliente, sale.clienteSnapshot),
        cashierName: formatFullName(sale.usuarioResponsable),
        dispensedAt: formatDateTime(sale.fechaEmision),
        lotCodes: detail.lotesAsignados.map((item) => item.lote.numeroLote),
        requiresPrescription: detail.producto!.requiereReceta,
        isControlled: detail.producto!.esControlado,
        status: 'VALIDADA' as const,
      })),
  )
}

export async function getSalesDashboard(
  filters: SalesDashboardFilters,
  request: FastifyRequest,
) {
  await ensureDefaultPaymentMethods(prisma)
  await requirePermission(request, 'ventas.read')
  const { branchId, companyId } = await requireBranchAuthContext(request)
  const salesTaxConfig = await prisma.empresa.findFirst({
    where: { id: companyId, deletedAt: null },
    select: {
      razonSocial: true,
      numeroDocumento: true,
      direccion: true,
      afectacionIgvVentasPorDefecto: true,
      igvPorDefecto: true,
    },
  })
  const billingBranch = await prisma.sucursal.findFirst({
    where: { id: branchId, empresaId: companyId, deletedAt: null, activo: true },
    select: { ubigeo: true, departamento: true, provincia: true, distrito: true, direccion: true },
  })
  const billingMissingFields = getElectronicBillingMissingFields(salesTaxConfig, billingBranch)

  if (filters.branchId && filters.branchId !== branchId) {
    throw createHttpError(403, 'No tienes permisos para acceder a otra sucursal.')
  }

  const search = filters.search?.trim().toLowerCase()
  const today = new Date()
  today.setHours(0, 0, 0, 0)

  const productWhere: Prisma.ProductoWhereInput = {
    deletedAt: null,
    empresaId: companyId,
    estado: 'ACTIVO',
    ...(filters.categoryId ? { categoriaId: filters.categoryId } : {}),
    ...(filters.commercialTypeId ? { tipoComercialId: filters.commercialTypeId } : {}),
    ...(filters.activePrincipleId
      ? {
          OR: [
            { principioActivoId: filters.activePrincipleId },
            {
              principiosActivos: {
                some: {
                  principioActivoId: filters.activePrincipleId,
                  deletedAt: null,
                },
              },
            },
          ],
        }
      : {}),
    ...(search
      ? {
          AND: [
            {
              OR: [
                {
                  nombre: {
                    contains: search,
                    mode: 'insensitive',
                  },
                },
                {
                  sku: {
                    contains: search,
                    mode: 'insensitive',
                  },
                },
                {
                  codigoBarras: {
                    contains: search,
                    mode: 'insensitive',
                  },
                },
                {
                  principioActivo: {
                    nombre: {
                      contains: search,
                      mode: 'insensitive',
                    },
                  },
                },
                {
                  principiosActivos: {
                    some: {
                      deletedAt: null,
                      principioActivo: {
                        nombre: {
                          contains: search,
                          mode: 'insensitive',
                        },
                      },
                    },
                  },
                },
                {
                  tipoComercial: {
                    nombre: {
                      contains: search,
                      mode: 'insensitive',
                    },
                  },
                },
              ],
            },
          ],
        }
      : {}),
  }

  const saleWhere: Prisma.VentaWhereInput = {
    deletedAt: null,
    sucursalId: branchId,
    ...(search
      ? {
          OR: [
            {
              numero: {
                contains: search,
                mode: 'insensitive',
              },
            },
            {
              cliente: {
                nombreCompleto: {
                  contains: search,
                  mode: 'insensitive',
                },
              },
            },
            {
              cliente: {
                razonSocial: {
                  contains: search,
                  mode: 'insensitive',
                },
              },
            },
            {
              detalles: {
                some: {
                  OR: [
                    {
                      producto: {
                        nombre: {
                          contains: search,
                          mode: 'insensitive',
                        },
                      },
                    },
                    {
                      descripcion: {
                        contains: search,
                        mode: 'insensitive',
                      },
                    },
                  ],
                },
              },
            },
          ],
        }
      : {}),
  }

  const [codeMap, branches, customers, paymentMethods, commercialTypes, categories, products, sales] = await Promise.all([
    buildSaleCodeMap(),
    prisma.sucursal.findMany({
      where: {
        deletedAt: null,
        activo: true,
        empresaId: companyId,
      },
      orderBy: {
        nombre: 'asc',
      },
      select: {
        id: true,
        nombre: true,
      },
    }),
    prisma.cliente.findMany({
      where: {
        deletedAt: null,
        activo: true,
        empresaId: companyId,
      },
      orderBy: [{ nombreCompleto: 'asc' }, { razonSocial: 'asc' }],
      select: {
        id: true,
        nombreCompleto: true,
        razonSocial: true,
        tipoDocumento: true,
        numeroDocumento: true,
        permitirCredito: true,
        limiteCredito: true,
        saldoPendiente: true,
        saldoPrepago: true,
      },
    }),
    prisma.formaPago.findMany({
      where: {
        deletedAt: null,
        activo: true,
      },
      orderBy: [{ orden: 'asc' }, { nombre: 'asc' }],
      select: {
        id: true,
        codigo: true,
        nombre: true,
        requiereReferencia: true,
        permiteVuelto: true,
      },
    }),
    prisma.tipoComercial.findMany({
      where: {
        deletedAt: null,
        activo: true,
        empresaId: companyId,
      },
      orderBy: [{ nombre: 'asc' }],
      select: {
        id: true,
        nombre: true,
      },
    }),
    prisma.categoria.findMany({
      where: {
        deletedAt: null,
        activo: true,
        empresaId: companyId,
      },
      orderBy: [{ nombre: 'asc' }],
      select: {
        id: true,
        nombre: true,
      },
    }),
    prisma.producto.findMany({
      where: productWhere,
      include: {
        categoria: {
          select: {
            nombre: true,
          },
        },
        tipoComercial: {
          select: {
            id: true,
            nombre: true,
          },
        },
        principioActivo: {
          select: {
            id: true,
            nombre: true,
          },
        },
        presentacion: {
          select: {
            nombre: true,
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
        lotes: {
          where: {
            deletedAt: null,
            sucursalId: branchId,
            stockDisponible: {
              gt: 0,
            },
            ...(filters.branchId ? { sucursalId: filters.branchId } : {}),
          },
          select: {
            id: true,
            sucursalId: true,
            numeroLote: true,
            fechaVencimiento: true,
            stockDisponible: true,
            stockReservado: true,
            stockBloqueado: true,
            estado: true,
            createdAt: true,
          },
          orderBy: [{ fechaVencimiento: 'asc' }, { createdAt: 'asc' }],
        },
        unidadMedida: {
          select: {
            simbolo: true,
          },
        },
      },
      orderBy: {
        nombre: 'asc',
      },
    }),
    prisma.venta.findMany({
      where: saleWhere,
      include: saleInclude,
      orderBy: [{ fechaEmision: 'desc' }, { createdAt: 'desc' }],
      take: 30,
    }),
  ])

  const rawProducts = products
    .map((product) => {
      const sellableLots = product.lotes.filter(
        (lot) =>
          lot.estado !== EstadoLote.BLOQUEADO &&
          lot.estado !== EstadoLote.VENCIDO &&
          lot.fechaVencimiento >= today,
      )
      const suggestedLot = sellableLots[0] ?? null
      const availableUnits = sellableLots.reduce(
        (sum, lot) => sum + decimalToNumber(lot.stockDisponible),
        0,
      )

      const packaging = buildPackagingSnapshot({
        presentations: product.presentacionesEmpaque ?? [],
        conversions: product.conversionesEmpaque ?? [],
        purchasePresentationId: product.compraPresentacionId,
      })

      return {
        id: product.id,
        name: product.nombre,
        sku: product.sku,
        barcode: product.codigoBarras,
        categoryName: product.categoria.nombre,
        commercialTypeName: product.tipoComercial?.nombre ?? null,
        commercialTypeId: product.tipoComercial?.id ?? null,
        medicationTypeName: product.tipoComercial?.nombre ?? null,
        medicationTypeId: product.tipoComercial?.id ?? null,
        activePrincipleName: product.principioActivo?.nombre ?? null,
        activePrincipleId: product.principioActivo?.id ?? null,
        presentationName: product.presentacion?.nombre ?? 'PresentaciÃ³n general',
        unitSymbol: product.unidadMedida.simbolo,
        salePrice: decimalToNumber(product.precioVenta),
        packaging,
        availableUnits: Number(availableUnits.toFixed(2)),
        requiresPrescription: product.requiereReceta,
        isControlled: product.esControlado,
        coldChain: isColdChainProduct(product.nombre),
        suggestedLot: suggestedLot
          ? {
              id: suggestedLot.id,
              branchId: suggestedLot.sucursalId,
              lotCode: suggestedLot.numeroLote,
              expiryDate: formatDate(suggestedLot.fechaVencimiento),
              availableUnits: decimalToNumber(suggestedLot.stockDisponible),
              reservedUnits: decimalToNumber(suggestedLot.stockReservado),
              blockedUnits: decimalToNumber(suggestedLot.stockBloqueado),
            }
          : null,
      }
    })
    .filter((product) => product.suggestedLot !== null)

  const mappedProducts = rawProducts.filter((product) => {
    if (!filters.availability) return true
    if (filters.availability === 'TODOS') return true
    if (filters.availability === 'CON_STOCK') return product.availableUnits > 0
    if (filters.availability === 'SIN_STOCK') return product.availableUnits <= 0
    return true
  })

  const mappedSales = sales.map((sale) => mapRecentSale(sale, codeMap))
  const dispensations = mapDispensations(sales, codeMap).slice(0, 20)

  return {
    summary: {
      recentSalesCount: mappedSales.length,
      issuedSalesCount: mappedSales.filter((sale) => sale.status !== EstadoVenta.ANULADA).length,
      paidSalesCount: mappedSales.filter((sale) => sale.status === EstadoVenta.COBRADA).length,
      pendingSalesCount: mappedSales.filter((sale) => sale.outstandingAmount > 0).length,
      totalBilledAmount: Number(
        mappedSales
          .filter((sale) => sale.status !== EstadoVenta.ANULADA)
          .reduce((sum, sale) => sum + sale.totalAmount, 0)
          .toFixed(2),
      ),
      totalOutstandingAmount: Number(
        mappedSales
          .filter((sale) => sale.status !== EstadoVenta.ANULADA)
          .reduce((sum, sale) => sum + sale.outstandingAmount, 0)
          .toFixed(2),
      ),
      prescriptionItemsCount: dispensations.filter((item) => item.requiresPrescription)
        .length,
      controlledItemsCount: dispensations.filter((item) => item.isControlled).length,
    },
    products: mappedProducts,
    recentSales: mappedSales,
    dispensations,
    options: {
      salesTax: {
        afectacionPorDefecto: salesTaxConfig?.afectacionIgvVentasPorDefecto ?? AfectacionIgv.GRAVADO,
        porcentajePorDefecto: decimalToNumber(salesTaxConfig?.igvPorDefecto ?? 18),
      },
      billingSetup: {
        ready: billingMissingFields.length === 0,
        missingFields: billingMissingFields,
      },
      branches: branches.map((branch) => ({
        id: branch.id,
        name: branch.nombre,
      })),
      commercialTypes: commercialTypes.map((commercialType) => ({
        id: commercialType.id,
        name: commercialType.nombre,
      })),
      categories: categories.map((category) => ({
        id: category.id,
        name: category.nombre,
      })),
      medicationTypes: commercialTypes.map((commercialType) => ({
        id: commercialType.id,
        name: commercialType.nombre,
      })),
      customers: customers.map((customer) => ({
        id: customer.id,
        name: customer.nombreCompleto ?? customer.razonSocial ?? 'Cliente',
        tipoDocumento: customer.tipoDocumento,
        documentNumber: customer.numeroDocumento,
        permitirCredito: customer.permitirCredito,
        limiteCredito: decimalToNumber(customer.limiteCredito),
        saldoPendiente: decimalToNumber(customer.saldoPendiente),
        saldoPrepago: decimalToNumber(customer.saldoPrepago),
      })),
      paymentMethods: paymentMethods.map((method) => {
        const classification = classifyPaymentMethod(method.codigo)
        return {
          id: method.id,
          code: method.codigo,
          name: method.nombre,
          category: classification.category,
          digitalSubmethod: classification.digitalSubmethod,
          requiresReference: method.requiereReferencia,
          allowsChange: method.permiteVuelto,
        }
      }),
    },
  }
}

export async function createSale(payload: CreateSalePayload, request: FastifyRequest) {
  await requirePermission(request, 'ventas.manage')
  const authCtx = await requireBranchAuthContext(request)
  const { userId, branchId, roles: authRoles } = authCtx
  const targetBranchId = payload.sucursalId ?? branchId

  const discountRule = resolveMaxDiscountPercentForRoles(authRoles)

  if (payload.sucursalId && payload.sucursalId !== branchId) {
    throw createHttpError(403, 'No tienes permisos para crear ventas en otra sucursal.')
  }

  // Etapa 4: idempotencia de emisiÃ³n. La clave la genera el cliente por intento
  // (no se deriva del carrito) y se reutiliza en cada reintento del mismo
  // intento. La huella del payload normalizado permite detectar reutilizaciÃ³n de
  // la clave con datos distintos. Si ya existe una venta con esta clave, se
  // devuelve la ya creada sin repetir efectos secundarios; si el payload no
  // coincide, se responde 409 sin alterar la venta existente.
  const incomingFingerprint = buildSaleFingerprint({
    sucursalId: targetBranchId,
    clienteId: payload.clienteId ?? null,
    clienteSnapshot: payload.clienteSnapshot ?? null,
    tipoComprobante: payload.tipoComprobante ?? null,
    // `observaciones` de la venta y `referenciaExterna`/`observaciones` de cada
    // pago se persisten, por lo que forman parte de la huella: reutilizar la
    // clave con esos valores distintos debe producir conflicto, no reproducir la
    // venta anterior. Solo se persiste el digest, nunca el texto en claro.
    observaciones: payload.observaciones ?? null,
    items: payload.items,
    payments: payload.payments.map((payment) => ({
      formaPagoId: payment.formaPagoId,
      monto: Number(payment.monto),
      referenciaExterna: payment.referenciaExterna ?? null,
      observaciones: payment.observaciones ?? null,
    })),
  })

  const existingIdempotentSale = await prisma.venta.findUnique({
    where: { idempotencyKey: payload.idempotencyKey },
    include: saleInclude,
  })

  if (existingIdempotentSale) {
    return resolveIdempotentSaleReplay(
      existingIdempotentSale,
      incomingFingerprint,
      userId,
      targetBranchId,
    )
  }

  const requestedDocumentType = payload.tipoComprobante ?? TipoComprobante.TICKET
  if (
    requestedDocumentType === TipoComprobante.BOLETA ||
    requestedDocumentType === TipoComprobante.FACTURA
  ) {
    const [billingCompany, billingBranch] = await Promise.all([
      prisma.empresa.findFirst({
        where: { id: authCtx.companyId, deletedAt: null, activo: true },
        select: { razonSocial: true, numeroDocumento: true, direccion: true },
      }),
      prisma.sucursal.findFirst({
        where: {
          id: targetBranchId,
          empresaId: authCtx.companyId,
          deletedAt: null,
          activo: true,
        },
        select: { ubigeo: true, departamento: true, provincia: true, distrito: true, direccion: true },
      }),
    ])
    const missingFields = getElectronicBillingMissingFields(billingCompany, billingBranch)
    if (missingFields.length > 0) {
      throw createHttpError(
        409,
        `No se puede registrar la venta con comprobante electrónico. Completa en Configuración: ${missingFields.join(', ')}. Puedes usar Ticket mientras tanto.`,
        'EMISOR_FISCAL_INCOMPLETO',
      )
    }
  }

  const today = new Date()
  today.setHours(0, 0, 0, 0)

  if (!payload.items.length) {
    throw createHttpError(400, 'La venta debe contener al menos un producto.')
  }

  const registeredProductItems = payload.items.filter(
    (item): item is CreateSaleItemProductoRegistrado =>
      item.tipoLinea === 'PRODUCTO_REGISTRADO',
  )
  const quickSaleItems = payload.items.filter(
    (item): item is CreateSaleItemVentaRapida => item.tipoLinea === 'VENTA_RAPIDA',
  )

  const duplicatedProducts = registeredProductItems.reduce((map, item) => {
    map.set(item.productoId, (map.get(item.productoId) ?? 0) + 1)
    return map
  }, new Map<string, number>())

  if ([...duplicatedProducts.values()].some((count) => count > 1)) {
    throw createHttpError(400, 'No repitas el mismo producto dentro de la misma venta.')
  }

  const duplicatedQuickSaleDescriptions = quickSaleItems.reduce((map, item) => {
    const key = `${item.descripcion.trim().toLowerCase()}|${item.precioUnitario}|${item.simboloUnidad.trim().toLowerCase()}`
    map.set(key, (map.get(key) ?? 0) + 1)
    return map
  }, new Map<string, number>())

  if ([...duplicatedQuickSaleDescriptions.values()].some((count) => count > 1)) {
    throw createHttpError(400, 'No repitas el mismo artÃ­culo rÃ¡pido dentro de la misma venta.')
  }

  const result = await prisma.$transaction(async (tx) => {
    await ensureDefaultPaymentMethods(tx, userId)

    const paymentFormIds = Array.from(
      new Set(
        payload.payments
          .filter((payment) => Number.isFinite(payment.monto) && Number(payment.monto) > 0)
          .map((payment) => payment.formaPagoId),
      ),
    )

    const [branch, responsibleUser, customer, products, paymentMethods, activeTurn, companyTaxConfig] = await Promise.all([
      tx.sucursal.findFirst({
        where: {
          id: targetBranchId,
          deletedAt: null,
          activo: true,
        },
      }),
      tx.usuario.findFirst({
        where: {
          id: userId,
          deletedAt: null,
          activo: true,
        },
      }),
      payload.clienteId
        ? tx.cliente.findFirst({
            where: {
              id: payload.clienteId,
              deletedAt: null,
              activo: true,
            },
          })
        : Promise.resolve(null),
      registeredProductItems.length > 0
        ? tx.producto.findMany({
            where: {
              id: {
                in: registeredProductItems.map((item) => item.productoId),
              },
              deletedAt: null,
              estado: 'ACTIVO',
            },
            select: {
              id: true,
              nombre: true,
              sku: true,
              precioVenta: true,
              costoReferencia: true,
              requiereReceta: true,
              esControlado: true,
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
          })
        : Promise.resolve([]),
      tx.formaPago.findMany({
        where: {
          id: {
            in: paymentFormIds,
          },
          deletedAt: null,
          activo: true,
        },
      }),
      tx.turnoCaja.findFirst({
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
              sucursalId: targetBranchId,
              sucursal: {
                empresaId: authCtx.companyId,
              },
            },
          },
        },
        orderBy: [{ fechaInicio: 'desc' }],
        select: { id: true, aperturaCajaId: true },
      }),
      tx.empresa.findFirst({
        where: { id: authCtx.companyId, deletedAt: null },
        select: { afectacionIgvVentasPorDefecto: true, igvPorDefecto: true },
      }),
    ])

    if (!branch) {
      throw createHttpError(404, 'La sucursal seleccionada no estÃ¡ disponible.')
    }

    if (!responsibleUser) {
      throw createHttpError(404, 'El usuario responsable no estÃ¡ disponible.')
    }

    if (payload.clienteId && !customer) {
      throw createHttpError(404, 'El cliente seleccionado no estÃ¡ disponible.')
    }

    const recipientDocumentType = payload.clienteSnapshot?.tipoDocumento ?? customer?.tipoDocumento ?? null
    const recipientDocumentNumber = (
      payload.clienteSnapshot?.numeroDocumento ?? customer?.numeroDocumento ?? ''
    ).replace(/\D/g, '')
    const recipientHasDni = recipientDocumentType === 'DNI' && /^\d{8}$/.test(recipientDocumentNumber)
    const recipientHasRuc = recipientDocumentType === 'RUC' && /^\d{11}$/.test(recipientDocumentNumber)
    if (requestedDocumentType === TipoComprobante.BOLETA && !recipientHasDni && !recipientHasRuc) {
      throw createHttpError(409, 'Para emitir una boleta, selecciona un cliente con DNI o RUC vÃ¡lido.')
    }
    if (requestedDocumentType === TipoComprobante.FACTURA && !recipientHasRuc) {
      throw createHttpError(409, 'Para emitir una factura, selecciona un cliente con RUC vÃ¡lido.')
    }

    if (products.length !== registeredProductItems.length) {
      throw createHttpError(
        404,
        'Uno o mÃ¡s productos seleccionados ya no estÃ¡n disponibles para la venta.',
      )
    }

    if (paymentMethods.length !== payload.payments.length) {
    throw createHttpError(404, 'Una o mÃ¡s formas de pago seleccionadas no estÃ¡n disponibles.')
  }

  // Un usuario sin turno de caja ACTIVO no puede emitir ventas. El control vive
  // en el servidor (no basta ocultar botones en el frontend) y aplica a todos
  // los roles: la polÃ­tica actual no define ninguna autorizaciÃ³n para vender sin
  // turno. La venta se imputa al turno y a la apertura fÃ­sica de ese turno.
  const turnRequirement = resolveSaleTurnRequirement({ hasActiveTurn: Boolean(activeTurn) })
  if (!turnRequirement.allowed) {
    throw createHttpError(409, turnRequirement.message, turnRequirement.code)
  }

  // AtribuciÃ³n directa de la venta al turno y a la apertura ACTIVOS. Se deriva
  // del turno resuelto en el servidor (IDs de cliente ignorados); aplica tambiÃ©n
  // a las ventas a crÃ©dito sin pagos, que antes quedaban sin vÃ­nculo.
  const saleAttribution = resolveSaleAttribution({ turn: activeTurn! })

  const effectiveOpening = { id: activeTurn!.aperturaCajaId }

    const tipoComprobante = payload.tipoComprobante ?? TipoComprobante.TICKET

    const activeSerie = await (async () => {
      const existing = await tx.serieDocumento.findFirst({
        where: {
          deletedAt: null,
          activo: true,
          empresaId: branch.empresaId,
          sucursalId: branch.id,
          tipoComprobante,
        },
        orderBy: [{ createdAt: 'asc' }],
        select: {
          id: true,
        },
      })

      if (existing) {
        return existing
      }

      const defaultSerie = resolveDefaultDocumentSerie(tipoComprobante)

      return tx.serieDocumento.upsert({
        where: {
          empresaId_sucursalId_tipoComprobante_serie: {
            empresaId: branch.empresaId,
            sucursalId: branch.id,
            tipoComprobante,
            serie: defaultSerie,
          },
        },
        update: {
          activo: true,
          deletedAt: null,
          updatedById: userId,
        },
        create: {
          empresaId: branch.empresaId,
          sucursalId: branch.id,
          tipoComprobante,
          serie: defaultSerie,
          activo: true,
          createdById: userId,
          updatedById: userId,
        },
        select: {
          id: true,
        },
      })
    })()

    const serieUpdate = await tx.serieDocumento.update({
      where: {
        id: activeSerie.id,
      },
      data: {
        siguienteNumero: {
          increment: 1,
        },
        updatedById: userId,
      },
      select: {
        id: true,
        serie: true,
        longitudNumero: true,
        siguienteNumero: true,
      },
    })

    const numeroDocumento = String(serieUpdate.siguienteNumero - 1).padStart(
      serieUpdate.longitudNumero,
      '0',
    )

    const productMap = new Map(products.map((product) => [product.id, product]))
    const paymentMethodMap = new Map(paymentMethods.map((method) => [method.id, method]))

    type ProcessedLineBase = {
      tipoLinea: TipoLineaVenta
      quantity: number
      discountTotal: number
      afectacionIgv: AfectacionIgv
      porcentajeImpuesto: number
      impuestoTotal: number
      unitPrice: number
      subtotal: number
      total: number
      presentacion?: {
        id: string
        name: string
        quantity: number
        factor: number
      } | null
      simboloUnidad?: string | null
      descripcion?: string | null
      producto?: any | null
      productoId?: string | null
    }

    const lineItems: ProcessedLineBase[] = payload.items.map((item) => {
      const requestedQuantity = Number(item.cantidad)
      const discountTotal = Number(item.descuentoTotal ?? 0)
      const afectacionIgv = item.afectacionIgv ?? companyTaxConfig?.afectacionIgvVentasPorDefecto ?? AfectacionIgv.GRAVADO
      const porcentajeImpuesto = afectacionIgv === AfectacionIgv.GRAVADO
        ? Number(item.porcentajeImpuesto ?? companyTaxConfig?.igvPorDefecto ?? 18)
        : 0
      if (!Number.isFinite(porcentajeImpuesto) || porcentajeImpuesto < 0 || porcentajeImpuesto > 100) {
        throw createHttpError(400, 'El porcentaje de IGV debe estar entre 0 y 100.')
      }
      const taxFields = (taxInclusiveTotal: number) => {
        const impuestoTotal = afectacionIgv === AfectacionIgv.GRAVADO && porcentajeImpuesto > 0
          ? Number((taxInclusiveTotal * porcentajeImpuesto / (100 + porcentajeImpuesto)).toFixed(2))
          : 0
        return {
          afectacionIgv,
          porcentajeImpuesto,
          impuestoTotal,
          subtotal: Number((taxInclusiveTotal - impuestoTotal).toFixed(2)),
          total: taxInclusiveTotal,
        }
      }

      if (!Number.isFinite(requestedQuantity) || requestedQuantity <= 0) {
        throw createHttpError(400, 'La cantidad de cada lÃ­nea debe ser mayor a 0.')
      }

      if (!Number.isInteger(requestedQuantity)) {
        throw createHttpError(400, 'La cantidad debe ser un entero positivo.')
      }

      if (item.tipoLinea === 'PRODUCTO_REGISTRADO') {
        const product = productMap.get(item.productoId)!
        const packagingContext = resolvePackagingOperationContext({
          operation: 'SALE',
          presentationId: item.presentacionId,
          presentations: product.presentacionesEmpaque ?? [],
          conversions: product.conversionesEmpaque ?? [],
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

        const presentationPrice =
          packagingContext.selectedPresentation.precioVenta === null ||
          packagingContext.selectedPresentation.precioVenta === undefined
            ? null
            : decimalToNumber(packagingContext.selectedPresentation.precioVenta)

        if (presentationPrice === null) {
          throw createHttpError(400, 'La presentaciÃ³n seleccionada no tiene un precio de venta configurado.')
        }

        const unitPrice = convertAmountToBaseUnit({
          amount: presentationPrice,
          factorToBase: packagingContext.factorToBase,
        })
        if (unitPrice === null) {
          throw createHttpError(400, 'No fue posible calcular el precio unitario en base.')
        }
        const grossAmount = quantity * unitPrice

        if (!Number.isFinite(discountTotal) || discountTotal < 0 || discountTotal > grossAmount) {
          throw createHttpError(
            400,
            'El descuento de una lÃ­nea no puede ser negativo ni superar el total bruto.',
          )
        }

        if (discountTotal > 0 && grossAmount > 0) {
          const appliedPercent = Number(((discountTotal / grossAmount) * 100).toFixed(4))
          if (!discountRule.admin && appliedPercent - discountRule.cap > 1e-4) {
            const safeCapLabel = Number.isFinite(discountRule.cap) ? discountRule.cap.toFixed(2) : String(discountRule.cap)
            throw createHttpError(
              400,
              `El descuento aplicado (${appliedPercent.toFixed(2)}%) excede el lÃ­mite mÃ¡ximo permitido para tu rol (${safeCapLabel}%).`,
            )
          }
        }

        return {
          tipoLinea: 'PRODUCTO_REGISTRADO' as const,
          productoId: item.productoId,
          producto: product,
          descripcion: null,
          simboloUnidad: null,
          quantity,
          discountTotal,
          unitPrice,
          ...taxFields(Number((grossAmount - discountTotal).toFixed(2))),
          presentacion: {
            id: item.presentacionId,
            name: packagingContext.selectedPresentation.presentacion.nombre,
            quantity: requestedQuantity,
            factor: packagingContext.factorToBase,
          },
        }
      }

      const vrItem = item as CreateSaleItemVentaRapida
      const precioUnitarioVR = Number(vrItem.precioUnitario)
      if (!Number.isFinite(precioUnitarioVR) || precioUnitarioVR <= 0) {
        throw createHttpError(400, 'El precio unitario del artÃ­culo rÃ¡pido debe ser mayor a 0.')
      }

      const descripcionVR = vrItem.descripcion.trim()
      if (!descripcionVR || descripcionVR.length > 255) {
        throw createHttpError(400, 'La descripciÃ³n del artÃ­culo rÃ¡pido es invÃ¡lida.')
      }

      const simboloUnidadVR = vrItem.simboloUnidad.trim()
      if (!simboloUnidadVR || simboloUnidadVR.length > 20) {
        throw createHttpError(400, 'El sÃ­mbolo de unidad del artÃ­culo rÃ¡pido es invÃ¡lido.')
      }

      const grossAmount = requestedQuantity * precioUnitarioVR

      if (!Number.isFinite(discountTotal) || discountTotal < 0 || discountTotal > grossAmount) {
        throw createHttpError(
          400,
          'El descuento de una lÃ­nea no puede ser negativo ni superar el total bruto.',
        )
      }

      if (discountTotal > 0 && grossAmount > 0) {
        const appliedPercent = Number(((discountTotal / grossAmount) * 100).toFixed(4))
        if (!discountRule.admin && appliedPercent - discountRule.cap > 1e-4) {
          const safeCapLabel = Number.isFinite(discountRule.cap) ? discountRule.cap.toFixed(2) : String(discountRule.cap)
          throw createHttpError(
            400,
            `El descuento aplicado (${appliedPercent.toFixed(2)}%) excede el lÃ­mite mÃ¡ximo permitido para tu rol (${safeCapLabel}%).`,
          )
        }
      }

      return {
        tipoLinea: 'VENTA_RAPIDA' as const,
        productoId: null,
        producto: null,
        descripcion: descripcionVR,
        simboloUnidad: simboloUnidadVR,
        quantity: requestedQuantity,
        discountTotal,
        unitPrice: precioUnitarioVR,
        ...taxFields(Number((grossAmount - discountTotal).toFixed(2))),
        presentacion: null,
      }
    })

    const totalAmount = Number(lineItems.reduce((sum, item) => sum + item.total, 0).toFixed(2))
    const discountAmount = Number(
      lineItems.reduce((sum, item) => sum + item.discountTotal, 0).toFixed(2),
    )
    const subtotalAmount = Number(
      lineItems.reduce((sum, item) => sum + item.subtotal, 0).toFixed(2),
    )
    const taxAmount = Number(lineItems.reduce((sum, item) => sum + item.impuestoTotal, 0).toFixed(2))

    const paymentsAll = payload.payments.flatMap((payment) => {
      const amount = Number(payment.monto)
      if (!Number.isFinite(amount) || amount < 0) {
        throw createHttpError(400, 'Cada pago debe tener un monto no negativo.')
      }
      const paymentMethod = paymentMethodMap.get(payment.formaPagoId)
      if (!paymentMethod) {
        throw createHttpError(404, 'Una o mÃ¡s formas de pago seleccionadas no estÃ¡n disponibles.')
      }
      if (amount > 0) {
        return [{
          ...payment,
          amount,
          paymentMethod,
        }]
      }
      return []
    })
    const payments = paymentsAll

    const walletPayments = payments.filter(
      (payment) => payment.paymentMethod.codigo === CodigoFormaPago.SALDO_CLIENTE,
    )
    if (walletPayments.length > 1) {
      throw createHttpError(400, 'Usa una sola línea de saldo a favor por venta.')
    }
    const walletAmount = Number(walletPayments.reduce((sum, payment) => sum + payment.amount, 0).toFixed(2))
    if (walletAmount > 0 && (!payload.clienteId || !customer)) {
      throw createHttpError(400, 'El saldo a favor solo se puede usar con un cliente registrado.')
    }
    if (walletAmount > 0 && customer && walletAmount > decimalToNumber(customer.saldoPrepago) + 0.0001) {
      throw createHttpError(409, 'El saldo a favor disponible del cliente no alcanza para este pago.')
    }

    const paidAmount = Number(payments.reduce((sum, payment) => sum + payment.amount, 0).toFixed(2))
    if (walletAmount > 0 && paidAmount > totalAmount + 0.0001) {
      throw createHttpError(400, 'Los pagos y el saldo a favor no pueden superar el total de la venta.')
    }
    const balanceAmount = Number(Math.max(0, totalAmount - paidAmount).toFixed(2))
    const changeAmount = Number(Math.max(0, paidAmount - totalAmount).toFixed(2))

    if (changeAmount > 0) {
      if (payments.length !== 1 || !payments[0].paymentMethod.permiteVuelto) {
        throw createHttpError(
          400,
          'Solo un pago Ãºnico con efectivo puede generar vuelto en esta versiÃ³n.',
        )
      }
    }

    const customerAllowsCredit = customer?.permitirCredito ?? false

    if (balanceAmount > 0 && (!customer || !customerAllowsCredit)) {
      if (!customer) {
        throw createHttpError(400, 'Las ventas de mostrador deben quedar completamente pagadas.')
      }

      throw createHttpError(
        400,
        'El cliente seleccionado no tiene crÃ©dito habilitado. La venta debe quedar completamente pagada.',
      )
    }

    if (balanceAmount > 0 && customer && customerAllowsCredit) {
      const customerOutstandingAmount = decimalToNumber(customer.saldoPendiente)
      const customerCreditLimit = decimalToNumber(customer.limiteCredito)
      const availableCreditAmount = Number(
        Math.max(0, customerCreditLimit - customerOutstandingAmount).toFixed(2),
      )

      if (balanceAmount > availableCreditAmount) {
        throw createHttpError(
          400,
          'El saldo pendiente supera el lÃ­mite de crÃ©dito disponible del cliente.',
        )
      }
    }

    let walletBalanceAfter: number | null = null
    if (walletAmount > 0 && payload.clienteId) {
      const debited = await tx.cliente.updateMany({
        where: {
          id: payload.clienteId,
          empresaId: authCtx.companyId,
          deletedAt: null,
          activo: true,
          saldoPrepago: { gte: toDecimal(walletAmount, 2) },
        },
        data: {
          saldoPrepago: { decrement: toDecimal(walletAmount, 2) },
          updatedById: userId,
        },
      })
      if (debited.count !== 1) {
        throw createHttpError(409, 'El saldo a favor cambió y ya no alcanza. Actualiza el cliente e inténtalo otra vez.')
      }
      const refreshedCustomer = await tx.cliente.findUnique({
        where: { id: payload.clienteId },
        select: { saldoPrepago: true },
      })
      walletBalanceAfter = decimalToNumber(refreshedCustomer?.saldoPrepago)
    }

    const lots = registeredProductItems.length > 0
      ? await tx.lote.findMany({
          where: {
            deletedAt: null,
            sucursalId: targetBranchId,
            productoId: {
              in: registeredProductItems.map((item) => item.productoId),
            },
            stockDisponible: {
              gt: 0,
            },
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
      : []

    const availableLotsByProduct = lots.reduce((map, lot) => {
      const current = map.get(lot.productoId) ?? []
      current.push(lot)
      map.set(lot.productoId, current)
      return map
    }, new Map<string, LotCandidate[]>())

    const saleReason = await ensureMovementReason(tx, userId, {
      code: 'VENTA_LOTE',
      name: 'Venta por lote',
      description: 'Salida de inventario registrada desde el mÃ³dulo de ventas.',
      type: TipoMovimientoInventario.SALIDA,
    })

    const sale = await tx.venta.create({
      data: {
        sucursalId: targetBranchId,
        clienteId: payload.clienteId,
        clienteSnapshot: payload.clienteSnapshot
          ? (payload.clienteSnapshot as Prisma.InputJsonValue)
          : undefined,
        usuarioResponsableId: userId,
        serieDocumentoId: serieUpdate.id,
        tipoComprobante,
        ...(tipoComprobante === TipoComprobante.BOLETA || tipoComprobante === TipoComprobante.FACTURA
          ? { xmlPeruEstado: 'PENDIENTE_FIRMA' }
          : {}),
        serie: serieUpdate.serie,
        numero: numeroDocumento,
        fechaEmision: new Date(),
        turnoCajaId: saleAttribution.turnoCajaId,
        aperturaCajaId: saleAttribution.aperturaCajaId,
        // Etapa 4: se persiste la clave del intento junto a la huella del
        // payload. El Ã­ndice Ãºnico sobre `idempotency_key` garantiza que dos
        // solicitudes concurrentes con la misma clave solo creen una venta.
        idempotencyKey: payload.idempotencyKey,
        idempotencyFingerprint: incomingFingerprint,
        estado: balanceAmount <= 0 ? EstadoVenta.COBRADA : EstadoVenta.EMITIDA,
        subtotal: toDecimal(subtotalAmount, 2),
        descuentoTotal: toDecimal(discountAmount, 2),
        impuestoTotal: toDecimal(taxAmount, 2),
        total: toDecimal(totalAmount, 2),
        vuelto: toDecimal(changeAmount, 2),
        saldoPendiente: toDecimal(balanceAmount, 2),
        observaciones: toOptionalString(payload.observaciones),
        createdById: userId,
        updatedById: userId,
        detalles: {
          create: lineItems.map((item) => ({
            tipoLinea: item.tipoLinea,
            productoId: item.productoId ?? null,
            descripcion: item.descripcion ?? null,
            simboloUnidad: item.simboloUnidad ?? null,
            cantidad: item.quantity,
            presentacionId: item.presentacion?.id ?? null,
            cantidadPresentacion:
              item.presentacion?.quantity === null || item.presentacion?.quantity === undefined
                ? undefined
                : Math.trunc(item.presentacion.quantity),
            factorPresentacion: item.presentacion ? Math.trunc(item.presentacion.factor) : undefined,
            precioUnitario: toDecimal(item.unitPrice, 6),
            descuentoTotal: toDecimal(item.discountTotal, 2),
            afectacionIgv: item.afectacionIgv,
            porcentajeImpuesto: toDecimal(item.porcentajeImpuesto, 4),
            impuestoTotal: toDecimal(item.impuestoTotal, 2),
            subtotal: toDecimal(item.subtotal, 2),
            total: toDecimal(item.total, 2),
            costoReferencia: item.producto?.costoReferencia ?? null,
            createdById: userId,
            updatedById: userId,
          })),
        },
        pagos: {
          create: payments.map((payment) => ({
            formaPagoId: payment.formaPagoId,
            monto: toDecimal(payment.amount, 2),
            referenciaExterna: toOptionalString(payment.referenciaExterna),
            observaciones: toOptionalString(payment.observaciones),
            createdById: userId,
            updatedById: userId,
          })),
        },
      },
      include: saleInclude,
    })

    if (balanceAmount <= 0.0001 && payload.clienteId) {
      await awardLoyaltyPoints(tx, {
        empresaId: authCtx.companyId,
        sucursalId: targetBranchId,
        clienteId: payload.clienteId,
        ventaId: sale.id,
        usuarioId: userId,
        total: totalAmount,
      })
    }

    if (walletAmount > 0 && payload.clienteId && walletBalanceAfter !== null) {
      const walletPayment = walletPayments[0]
      await tx.saldoPrepagoMovimiento.create({
        data: {
          clienteId: payload.clienteId,
          empresaId: authCtx.companyId,
          sucursalId: targetBranchId,
          formaPagoId: walletPayment.formaPagoId,
          ventaId: sale.id,
          usuarioId: userId,
          tipo: TipoMovimientoSaldoPrepago.CONSUMO,
          monto: toDecimal(-walletAmount, 2),
          saldoDespues: toDecimal(walletBalanceAfter, 2),
          referencia: `Venta ${sale.id.slice(0, 8).toUpperCase()}`,
          observaciones: 'Consumo de saldo prepago en venta.',
        },
      })
    }

    if (balanceAmount > 0 && payload.clienteId && customer && customerAllowsCredit) {
      await tx.cliente.update({
        where: { id: payload.clienteId },
        data: {
          saldoPendiente: {
            increment: toDecimal(balanceAmount, 2),
          },
          updatedById: userId,
        },
      })
    }

    const detailMap = new Map(
      sale.detalles
        .filter((detail) => detail.tipoLinea === 'PRODUCTO_REGISTRADO' && detail.productoId)
        .map((detail) => [detail.productoId!, detail]),
    )
    const lotAvailabilityMap = new Map(
      lots.map((lot) => [
        lot.id,
        {
          availableUnits: decimalToNumber(lot.stockDisponible),
          reservedUnits: decimalToNumber(lot.stockReservado),
          blockedUnits: decimalToNumber(lot.stockBloqueado),
          expiryDate: lot.fechaVencimiento,
          unitCost: lot.costoUnitario,
          productId: lot.productoId,
          lotCode: lot.numeroLote,
        },
      ]),
    )

    const registeredLineItems = lineItems.filter(
      (item): item is ProcessedLineBase & { tipoLinea: 'PRODUCTO_REGISTRADO'; productoId: string; producto: { nombre: string } } =>
        item.tipoLinea === 'PRODUCTO_REGISTRADO' && Boolean(item.producto) && Boolean(item.productoId),
    )

    for (const item of registeredLineItems) {
      const detail = detailMap.get(item.productoId)

      if (!detail) {
        throw createHttpError(500, 'No fue posible enlazar los detalles de la venta creada.')
      }

      const candidates = (availableLotsByProduct.get(item.productoId) ?? []).filter((lot) => {
        const availability = lotAvailabilityMap.get(lot.id)

        return (
          !!availability &&
          availability.availableUnits > 0 &&
          lot.estado !== EstadoLote.BLOQUEADO &&
          lot.estado !== EstadoLote.VENCIDO &&
          availability.expiryDate >= today
        )
      })

      const totalAvailable = candidates.reduce((sum, lot) => {
        const availability = lotAvailabilityMap.get(lot.id)
        return sum + (availability?.availableUnits ?? 0)
      }, 0)

      if (totalAvailable + 0.0001 < item.quantity) {
        throw createHttpError(
          400,
          `No hay stock suficiente por lotes para ${item.producto.nombre}. Disponible: ${totalAvailable.toFixed(2)}.`,
        )
      }

      let remaining = item.quantity

      for (const candidate of candidates) {
        if (remaining <= 0) {
          break
        }

        const availability = lotAvailabilityMap.get(candidate.id)

        if (!availability || availability.availableUnits <= 0) {
          continue
        }

        const allocated = Math.min(availability.availableUnits, remaining)
        const nextAvailable = availability.availableUnits - allocated
        const nextStatus = resolveLotStatus({
          expiryDate: availability.expiryDate,
          availableUnits: nextAvailable,
          reservedUnits: availability.reservedUnits,
          blockedUnits: availability.blockedUnits,
        })

        await tx.lote.update({
          where: {
            id: candidate.id,
          },
          data: {
            stockDisponible: nextAvailable,
            estado: nextStatus,
            updatedById: userId,
          },
        })

        const detailSaleLot = await tx.detalleVentaLote.create({
          data: {
            detalleVentaId: detail.id,
            loteId: candidate.id,
            cantidad: allocated,
            costoUnitario: availability.unitCost,
            createdById: userId,
            updatedById: userId,
          },
        })

        await tx.movimientoInventario.create({
          data: {
            sucursalId: targetBranchId,
            productoId: item.productoId,
            loteId: candidate.id,
            motivoId: saleReason.id,
            detalleVentaId: detail.id,
            detalleVentaLoteId: detailSaleLot.id,
            tipo: TipoMovimientoInventario.SALIDA,
            origen: OrigenMovimientoInventario.VENTA,
            cantidad: -allocated,
            costoUnitario: availability.unitCost,
            stockResultante: nextAvailable,
            referencia: `Venta ${sale.id.slice(0, 8).toUpperCase()} lote ${availability.lotCode}`,
            observaciones: toOptionalString(payload.observaciones),
            createdById: userId,
            updatedById: userId,
          },
        })

        availability.availableUnits = nextAvailable
        remaining -= allocated
      }
    }

    // La venta se imputa siempre al turno activo del cajero (obligatorio), de
    // modo que el efectivo esperado del turno contabilice la venta una sola vez.
    const turnoCajaIdVenta = activeTurn!.id

    // Create cash movements for each payment
    for (const [index, payment] of payments.entries()) {
      const ventaPago = sale.pagos[index] // get the created VentaPago
      if (payment.paymentMethod.codigo === CodigoFormaPago.SALDO_CLIENTE) {
        continue
      }
      await tx.movimientoCaja.create({
        data: {
          aperturaCajaId: effectiveOpening.id,
          tipo: TipoMovimientoCaja.VENTA,
          operacion: OperacionCaja.INGRESO,
          monto: toDecimal(payment.amount, 2),
          referencia: `Venta ${sale.id.slice(0, 8).toUpperCase()}`,
          formaPagoId: payment.formaPagoId,
          ventaPagoId: ventaPago.id,
          observaciones: toOptionalString(payment.observaciones),
          turnoCajaId: turnoCajaIdVenta,
          createdById: userId,
          updatedById: userId,
        },
      })
    }

    // If there's change, create an egreso movement
    if (changeAmount > 0) {
      await tx.movimientoCaja.create({
        data: {
          aperturaCajaId: effectiveOpening.id,
          tipo: TipoMovimientoCaja.VENTA,
          operacion: OperacionCaja.EGRESO,
          monto: toDecimal(changeAmount, 2),
          referencia: `Vuelto venta ${sale.id.slice(0, 8).toUpperCase()}`,
          formaPagoId: payments[0].formaPagoId,
          observaciones: 'Vuelto a cliente',
          turnoCajaId: turnoCajaIdVenta,
          createdById: userId,
          updatedById: userId,
        },
      })
    }

    // La respuesta se construye a partir de la venta persistida para que tanto
    // la emisiÃ³n real como la reproducciÃ³n por idempotencia compartan forma.
    return buildSaleEmissionResult(sale)
  }, {
    maxWait: 10_000,
    timeout: 20_000,
  }).catch(async (error: unknown) => {
    // Concurrencia: dos solicitudes con la misma clave pueden superar el
    // pre-chequeo a la vez. El Ã­ndice Ãºnico sobre `idempotency_key` garantiza
    // que solo una confirme la venta; la otra choca con P2002 y su transacciÃ³n
    // se revierte por completo (sin inventario, pagos, movimientos ni
    // correlativo duplicados). Se relee la venta ganadora y se reproduce.
    if (isIdempotencyKeyUniqueViolation(error)) {
      const concurrentSale = await prisma.venta.findUnique({
        where: { idempotencyKey: payload.idempotencyKey },
        include: saleInclude,
      })
      if (concurrentSale) {
        return resolveIdempotentSaleReplay(
          concurrentSale,
          incomingFingerprint,
          userId,
          targetBranchId,
        )
      }
    }
    throw error
  })

  return result
}

export async function getSaleReceipt(saleId: string, request: FastifyRequest) {
  await getAuthenticatedUserId(request)
  await requirePermission(request, 'ventas.read')
  const { companyId } = await requireBranchAuthContext(request)

  const sale = await prisma.venta.findFirst({
    where: {
      id: saleId,
      deletedAt: null,
      sucursal: {
        empresaId: companyId,
      },
    },
    select: {
      id: true,
      tipoComprobante: true,
      serie: true,
      numero: true,
      fechaEmision: true,
      subtotal: true,
      descuentoTotal: true,
      impuestoTotal: true,
      total: true,
      vuelto: true,
      saldoPendiente: true,
      xmlPeruEstado: true,
      xmlPeruExternalId: true,
      xmlPeruEnvironment: true,
      xmlPeruFilename: true,
      xmlPeruHash: true,
      xmlPeruMensaje: true,
      xmlPeruEmitidoAt: true,
      clienteSnapshot: true,
      notasCredito: { orderBy: { createdAt: 'asc' }, select: { id: true, serie: true, numero: true, codigoMotivo: true, descripcionMotivo: true, estado: true, externalId: true, environment: true, filename: true, mensaje: true, emitidoAt: true, cambioVenta: { select: { id: true, codigo: true, estado: true, totalDevuelto: true } } } },
      observaciones: true,
      sucursal: {
        select: {
          id: true,
          nombre: true,
          direccion: true,
          telefono: true,
          empresa: {
            select: {
              razonSocial: true,
              nombreComercial: true,
              numeroDocumento: true,
              direccion: true,
              telefono: true,
              email: true,
              logoUrl: true,
            },
          },
        },
      },
      cliente: {
        select: {
          id: true,
          tipoDocumento: true,
          numeroDocumento: true,
          nombreCompleto: true,
          razonSocial: true,
          nombres: true,
          apellidos: true,
          direccion: true,
          telefono: true,
        },
      },
      usuarioResponsable: {
        select: {
          nombres: true,
          apellidos: true,
        },
      },
      detalles: {
        where: { deletedAt: null },
        orderBy: [{ createdAt: 'asc' }],
        select: {
          id: true,
          tipoLinea: true,
          descripcion: true,
          simboloUnidad: true,
          cantidad: true,
          empaque: true,
          cantidadEmpaque: true,
          factorEmpaque: true,
          presentacionId: true,
          cantidadPresentacion: true,
          factorPresentacion: true,
          precioUnitario: true,
          descuentoTotal: true,
          subtotal: true,
          total: true,
          producto: {
            select: {
              nombre: true,
              sku: true,
              unidadMedida: {
                select: {
                  simbolo: true,
                },
              },
            },
          },
          presentacion: {
            select: {
              nombre: true,
            },
          },
        },
      },
      pagos: {
        where: { deletedAt: null },
        orderBy: [{ fechaPago: 'asc' }, { createdAt: 'asc' }],
        select: {
          id: true,
          monto: true,
          referenciaExterna: true,
          observaciones: true,
          formaPago: {
            select: {
              codigo: true,
              nombre: true,
            },
          },
        },
      },
    },
  })

  if (!sale) {
    throw createHttpError(404, 'La venta no fue encontrada.')
  }

  const documentNumber =
    formatDocumentNumber({ serie: sale.serie, numero: sale.numero }) ??
    `VNT-${sale.id.slice(0, 8).toUpperCase()}`
  const customerSnapshot = readSaleCustomerSnapshot(sale.clienteSnapshot)

  return {
    document: {
      tipoComprobante: sale.tipoComprobante,
      correlativo: documentNumber,
      electronicStatus: sale.xmlPeruEstado,
      electronicExternalId: sale.xmlPeruExternalId,
      electronicEnvironment: sale.xmlPeruEnvironment,
      electronicFilename: sale.xmlPeruFilename,
      electronicHash: sale.xmlPeruHash,
      electronicMessage: sale.xmlPeruMensaje,
      electronicIssuedAt: sale.xmlPeruEmitidoAt?.toISOString() ?? null,
      creditNotes: sale.notasCredito.map((note) => ({ id: note.id, correlativo: `${note.serie}-${note.numero}`, codigoMotivo: note.codigoMotivo, descripcionMotivo: note.descripcionMotivo, estado: note.estado, externalId: note.externalId, environment: note.environment, filename: note.filename, mensaje: note.mensaje, issuedAt: note.emitidoAt?.toISOString() ?? null, operationalReturn: note.cambioVenta ? { id: note.cambioVenta.id, codigo: note.cambioVenta.codigo, estado: note.cambioVenta.estado, refundAmount: decimalToNumber(note.cambioVenta.totalDevuelto) } : null })),
    },
    issuedAt: formatDateTime(sale.fechaEmision),
    company: {
      razonSocial: sale.sucursal.empresa.razonSocial,
      nombreComercial: sale.sucursal.empresa.nombreComercial,
      ruc: sale.sucursal.empresa.numeroDocumento,
      direccion: sale.sucursal.empresa.direccion,
      telefono: sale.sucursal.empresa.telefono,
      email: sale.sucursal.empresa.email,
      logoUrl: sale.sucursal.empresa.logoUrl,
    },
    branch: {
      id: sale.sucursal.id,
      nombre: sale.sucursal.nombre,
      direccion: sale.sucursal.direccion,
      telefono: sale.sucursal.telefono,
    },
    customer: sale.cliente
      ? {
          id: sale.cliente.id,
          nombre:
            sale.cliente.nombreCompleto ??
            sale.cliente.razonSocial ??
            `${sale.cliente.nombres ?? ''} ${sale.cliente.apellidos ?? ''}`.trim(),
          tipoDocumento: sale.cliente.tipoDocumento,
          numeroDocumento: sale.cliente.numeroDocumento,
          direccion: sale.cliente.direccion,
          telefono: sale.cliente.telefono,
        }
      : customerSnapshot
        ? {
            id: null,
            nombre: customerSnapshot.nombre,
            tipoDocumento: customerSnapshot.tipoDocumento,
            numeroDocumento: customerSnapshot.numeroDocumento,
            direccion: customerSnapshot.direccion ?? null,
            telefono: null,
          }
        : null,
    cashierName: formatFullName(sale.usuarioResponsable),
    items: sale.detalles.map((detail) => {
      const baseQuantity = decimalToNumber(detail.cantidad)
      const baseUnitPrice = decimalToNumber(detail.precioUnitario)
      const factor = detail.factorPresentacion ?? detail.factorEmpaque ?? 1
      const packQuantity = detail.cantidadPresentacion ?? detail.cantidadEmpaque ?? baseQuantity
      const productoName = detail.producto?.nombre ?? null
      const productoSku = detail.producto?.sku ?? null
      const productoUnitSymbol = detail.producto?.unidadMedida?.simbolo ?? null
      const presentationName = detail.presentacion?.nombre ?? null
      const itemName = productoName ?? detail.descripcion ?? 'ArtÃ­culo'
      const itemUnitSymbol =
        presentationName ?? productoUnitSymbol ?? detail.simboloUnidad ?? 'u'
      const unitPrice = baseUnitPrice * factor

      return {
        id: detail.id,
        sku: productoSku,
        name: itemName,
        unitSymbol: itemUnitSymbol,
        quantity: packQuantity,
        unitPrice,
        discountAmount: decimalToNumber(detail.descuentoTotal),
        subtotal: decimalToNumber(detail.subtotal),
        total: decimalToNumber(detail.total),
      }
    }),
    totals: {
      subtotal: decimalToNumber(sale.subtotal),
      discountTotal: decimalToNumber(sale.descuentoTotal),
      taxTotal: decimalToNumber(sale.impuestoTotal),
      total: decimalToNumber(sale.total),
      changeAmount: decimalToNumber(sale.vuelto),
      outstandingAmount: decimalToNumber(sale.saldoPendiente),
    },
    payments: sale.pagos.map((payment) => ({
      id: payment.id,
      methodCode: payment.formaPago.codigo,
      methodName: payment.formaPago.nombre,
      amount: decimalToNumber(payment.monto),
      reference: payment.referenciaExterna,
      observations: payment.observaciones,
    })),
    observations: sale.observaciones,
  }
}

export async function retrySaleElectronicEmission(saleId: string, request: FastifyRequest) {
  await requirePermission(request, 'ventas.manage')
  const { companyId } = await requireBranchAuthContext(request)
  return retryXmlPeruSale(saleId, companyId)
}

export async function getSaleSignedXml(saleId: string, request: FastifyRequest) {
  await requirePermission(request, 'ventas.read')
  const { companyId } = await requireBranchAuthContext(request)
  return getXmlPeruSignedXml(saleId, companyId)
}

export async function refreshSaleElectronicStatus(saleId: string, request: FastifyRequest) {
  await requirePermission(request, 'ventas.read')
  const { companyId } = await requireBranchAuthContext(request)
  return refreshXmlPeruSaleStatus(saleId, companyId)
}

export async function sendSaleElectronicDocument(saleId: string, request: FastifyRequest) {
  await requirePermission(request, 'ventas.manage')
  const { companyId } = await requireBranchAuthContext(request)
  return sendXmlPeruSale(saleId, companyId)
}

export async function issueSaleCreditNote(saleId: string, request: FastifyRequest, payload: { codigoMotivo: '01' | '06'; descripcion?: string }) {
  await requirePermission(request, 'ventas.manage')
  const { companyId, branchId, userId } = await requireBranchAuthContext(request)
  return issueXmlPeruCreditNote(saleId, companyId, branchId, userId, payload.codigoMotivo, payload.descripcion)
}

export async function refreshSaleCreditNote(noteId: string, request: FastifyRequest) {
  await requirePermission(request, 'ventas.read')
  const { companyId } = await requireBranchAuthContext(request)
  return refreshXmlPeruCreditNote(noteId, companyId)
}

export async function cancelSale(
  saleId: string,
  request: FastifyRequest,
  payload: { motivo: string; observaciones?: string },
) {
  await requirePermission(request, 'ventas.manage')
  const authCtx = await requireBranchAuthContext(request)
  // Anular una venta es una acciÃ³n de supervisiÃ³n: solo ADMIN/SUPERVISOR
  // autorizado del vertical. El CAJERO conserva `ventas.manage` para emitir,
  // pero no puede anular. Se comprueba antes de cualquier lectura/efecto.
  await requireCanCancelSales(request)

  // El motivo de anulaciÃ³n es obligatorio: se valida (no vacÃ­o + longitud) antes
  // de tocar la venta.
  const reasonDecision = validateSaleCancelReason(payload.motivo)
  if (!reasonDecision.ok) {
    throw createHttpError(400, reasonDecision.message, reasonDecision.code)
  }

  const { userId, branchId, companyId } = authCtx
  const today = new Date()
  today.setHours(0, 0, 0, 0)

  const result = await prisma.$transaction(async (tx) => {
    const sale = await tx.venta.findFirst({
      where: {
        id: saleId,
        deletedAt: null,
      },
      include: {
        detalles: {
          where: { deletedAt: null },
          include: {
            lotesAsignados: {
              where: { deletedAt: null },
            },
          },
        },
        pagos: { 
          where: { deletedAt: null },
          include: {
            movimientosCaja: {
              // Se incluye la forma de pago para poder registrar el ajuste del
              // resumen digital del turno cuando la venta anulada fue digital.
              include: {
                formaPago: { select: { codigo: true } },
              },
            },
          },
        },
      },
    })

    if (!sale) {
      throw createHttpError(404, 'La venta no fue encontrada.')
    }

    // La venta debe caer dentro del alcance autorizado (misma empresa/sucursal
    // activa de la sesiÃ³n). Si no, se trata como no encontrada para no revelar
    // la existencia de ventas de otra empresa/sucursal. Se resuelve con una
    // regla pura y se comprueba ANTES de tocar estado, inventario, pagos o caja.
    const scopeDecision = resolveSaleCancelScope({
      saleSucursalId: sale.sucursalId,
      authBranchId: branchId,
    })
    if (!scopeDecision.allowed) {
      throw createHttpError(404, 'La venta no fue encontrada.', scopeDecision.code)
    }

    const [existingExchange, existingCreditNote] = await Promise.all([
      tx.cambioVenta.findFirst({
        where: {
          ventaOriginalId: sale.id,
          deletedAt: null,
        },
        select: { id: true },
      }),
      tx.xmlPeruNotaCredito.findFirst({
        where: { ventaId: sale.id },
        select: { id: true },
      }),
    ])
    if (existingExchange || existingCreditNote) {
      throw createHttpError(
        409,
        'No se puede anular: esta venta ya tiene un cambio o una nota de credito vinculada. Continua el proceso existente para evitar duplicar la devolucion.',
        'VENTA_CON_PROCESO_ACTIVO',
      )
    }

    if (sale.tipoComprobante === TipoComprobante.BOLETA || sale.tipoComprobante === TipoComprobante.FACTURA) {
      throw createHttpError(409, 'Las boletas y facturas electrÃ³nicas no se anulan desde esta acciÃ³n. Emite primero una nota de crÃ©dito desde el comprobante; el reembolso y la devoluciÃ³n de inventario se gestionan por separado.')
    }

    if (sale.estado === EstadoVenta.ANULADA) {
      throw createHttpError(400, 'La venta ya estÃ¡ anulada.')
    }

    // Reclama el estado antes de los efectos para impedir anulaciones
    // simultÃ¡neas desde pestaÃ±as distintas. Si un paso falla, la transacciÃ³n
    // revierte esta marca junto con el resto de cambios.
    const claimed = await tx.venta.updateMany({
      where: {
        id: sale.id,
        sucursalId: sale.sucursalId,
        deletedAt: null,
        estado: sale.estado,
      },
      data: { estado: EstadoVenta.ANULADA, updatedById: userId },
    })
    if (claimed.count !== 1) {
      throw createHttpError(409, 'La venta ya fue anulada o cambiÃ³ durante la operaciÃ³n.')
    }

    await reverseLoyaltyPointsForSale(tx, {
      ventaId: sale.id,
      usuarioId: userId,
      referencia: `Reverso de puntos por anulación de venta ${sale.serie ?? ''}-${sale.numero ?? ''}`,
    })

    // El saldo prepago no forma parte de la caja. Si se anula la venta,
    // devolverlo al cliente en el mismo libro y transacciÃ³n evita perder saldo
    // o duplicar la reposiciÃ³n ante reintentos.
    const walletConsumptions = await tx.saldoPrepagoMovimiento.findMany({
      where: {
        ventaId: sale.id,
        tipo: TipoMovimientoSaldoPrepago.CONSUMO,
      },
      orderBy: { createdAt: 'asc' },
      select: { clienteId: true, formaPagoId: true, monto: true },
    })
    for (const consumption of walletConsumptions) {
      const amount = Math.abs(decimalToNumber(consumption.monto))
      if (amount <= 0) continue
      const restoredCustomer = await tx.cliente.update({
        where: { id: consumption.clienteId },
        data: { saldoPrepago: { increment: toDecimal(amount, 2) }, updatedById: userId },
        select: { saldoPrepago: true },
      })
      await tx.saldoPrepagoMovimiento.create({
        data: {
          clienteId: consumption.clienteId,
          empresaId: companyId,
          sucursalId: sale.sucursalId,
          formaPagoId: consumption.formaPagoId,
          ventaId: sale.id,
          usuarioId: userId,
          tipo: TipoMovimientoSaldoPrepago.DEVOLUCION,
          monto: toDecimal(amount, 2),
          saldoDespues: restoredCustomer.saldoPrepago,
          referencia: `AnulaciÃ³n venta ${sale.id.slice(0, 8).toUpperCase()}`,
          observaciones: 'DevoluciÃ³n de saldo prepago por anulaciÃ³n de venta.',
        },
      })
    }

    const saleOutstandingAmount = decimalToNumber(sale.saldoPendiente)

    if (sale.clienteId && saleOutstandingAmount > 0) {
      const customer = await tx.cliente.findFirst({
        where: {
          id: sale.clienteId,
          deletedAt: null,
        },
        select: {
          id: true,
          saldoPendiente: true,
        },
      })

      if (customer) {
        const nextOutstanding = Number(
          Math.max(0, decimalToNumber(customer.saldoPendiente) - saleOutstandingAmount).toFixed(2),
        )

        await tx.cliente.update({
          where: { id: customer.id },
          data: {
            saldoPendiente: toDecimal(nextOutstanding, 2),
            updatedById: userId,
          },
        })
      }
    }

    const returnReason = await ensureMovementReason(tx, userId, {
      code: 'DEVOLUCION_VENTA',
      name: 'Devolucion por anulacion de venta (cuarentena)',
      description: 'Producto recibido por anulacion; queda bloqueado hasta su revision.',
      type: TipoMovimientoInventario.ENTRADA,
    })

    for (const detail of sale.detalles) {
      if (
        detail.tipoLinea !== 'PRODUCTO_REGISTRADO' ||
        !detail.productoId
      ) {
        continue
      }

      for (const lotAssignment of detail.lotesAsignados) {
        const lot = await tx.lote.findFirst({
          where: { id: lotAssignment.loteId, deletedAt: null },
        })
        if (!lot) continue

        const allocatedAmount = decimalToNumber(lotAssignment.cantidad)
        const available = decimalToNumber(lot.stockDisponible)
        const nextBlocked = decimalToNumber(lot.stockBloqueado) + allocatedAmount
        const nextStatus = resolveLotStatus({
          expiryDate: lot.fechaVencimiento,
          availableUnits: available,
          reservedUnits: decimalToNumber(lot.stockReservado),
          blockedUnits: nextBlocked,
        })

        await tx.lote.update({
          where: { id: lot.id },
          data: {
            stockBloqueado: nextBlocked,
            estado: nextStatus,
            updatedById: userId,
          },
        })

        await tx.movimientoInventario.create({
          data: {
            sucursalId: sale.sucursalId,
            productoId: detail.productoId,
            loteId: lot.id,
            motivoId: returnReason.id,
            detalleVentaId: detail.id,
            detalleVentaLoteId: lotAssignment.id,
            tipo: TipoMovimientoInventario.ENTRADA,
            origen: OrigenMovimientoInventario.DEVOLUCION_VENTA,
            cantidad: allocatedAmount,
            costoUnitario: lotAssignment.costoUnitario,
            stockResultante: available,
            referencia: `AnulaciÃ³n venta ${saleId.slice(0, 8).toUpperCase()} lote ${lot.numeroLote}`,
            observaciones: toOptionalString(payload.observaciones),
            createdById: userId,
            updatedById: userId,
          },
        })
      }
    }

    // Reverse all cash movements from this sale
    for (const pago of sale.pagos) {
      for (const movimiento of pago.movimientosCaja) {
        const reverseOperacion = movimiento.operacion === OperacionCaja.INGRESO 
          ? OperacionCaja.EGRESO 
          : OperacionCaja.INGRESO

        const turnoCajaIdAjuste = await resolveTurnoCajaIdForMovement(tx, {
          userId,
          branchId: sale.sucursalId ?? branchId,
          companyId,
          aperturaCajaId: movimiento.aperturaCajaId,
        })

        await tx.movimientoCaja.create({
          data: {
            aperturaCajaId: movimiento.aperturaCajaId,
            tipo: TipoMovimientoCaja.AJUSTE,
            operacion: reverseOperacion,
            monto: movimiento.monto,
            referencia: `ReversiÃ³n anulaciÃ³n venta ${saleId.slice(0, 8).toUpperCase()}`,
            formaPagoId: movimiento.formaPagoId,
            observaciones: toOptionalString(payload.observaciones),
            turnoCajaId: turnoCajaIdAjuste,
            createdById: userId,
            updatedById: userId,
          },
        })

        // Trazabilidad del resumen digital: si el pago original era digital y su
        // turno ya fue cerrado (tiene snapshot), se registra el ajuste posterior
        // sin sobrescribir el resumen del cierre. Si el turno sigue activo o el
        // medio es efectivo, no se crea nada (la reversiÃ³n ya vive en el libro).
        await recordDigitalSummaryAdjustmentForReverseMovement(tx, {
          turnoCajaId: movimiento.turnoCajaId,
          formaPagoId: movimiento.formaPagoId,
          codigoFormaPago: movimiento.formaPago?.codigo ?? null,
          monto: decimalToNumber(movimiento.monto),
          ventaId: saleId,
          usuarioId: userId,
          tipo: 'ANULACION',
          motivo: `AnulaciÃ³n venta ${saleId.slice(0, 8).toUpperCase()}`,
        })
      }
    }

    const updatedSale = await tx.venta.update({
      where: { id: saleId },
      data: {
        estado: EstadoVenta.ANULADA,
        observaciones: toOptionalString(payload.observaciones),
        updatedById: userId,
      },
      include: saleInclude,
    })

    // Trazabilidad de la anulaciÃ³n: mismo `transaction` que el cambio de estado
    // y los efectos (inventario, pagos, caja y resumen digital). Si la auditorÃ­a
    // falla, se revierte toda la anulaciÃ³n. Registra actor, venta, alcance
    // (empresa/sucursal), estado anterior y nuevo, y motivo. El identificador de
    // la acciÃ³n es el `id` de esta fila; se fija la fecha/hora con `fechaEvento`.
    await tx.auditoria.create({
      data: {
        ...buildSaleCancellationAudit({
          saleId,
          usuarioId: userId,
          empresaId: companyId,
          sucursalId: sale.sucursalId,
          estadoAnterior: sale.estado,
          estadoNuevo: EstadoVenta.ANULADA,
          motivo: reasonDecision.motivo,
          direccionIp: request.ip ?? null,
          userAgent: request.headers['user-agent'] ?? null,
        }),
        fechaEvento: new Date(),
      },
    })

    const codeMap = await buildSaleCodeMap()

    return {
      item: mapRecentSale(updatedSale, codeMap),
    }
  }, {
    maxWait: 10_000,
    timeout: 20_000,
  })

  return result
}
