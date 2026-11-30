import { Prisma } from '@prisma/client'
import type { FastifyRequest } from 'fastify'
import { prisma } from '../../lib/prisma.js'
import { getDateKeyInTimeZone } from '../../lib/timeZoneDate.js'
import type { ReportWorkspaceFilters, WorkspaceReport, ReportColumn, ReportDetail } from '../../shared/reportWorkspace.js'
import { getWorkspaceContext } from './reportWorkspaceContext.js'
import { buildExpectedCashByTurnId } from '../cashier/turnos.service.js'

const n = (value: Prisma.Decimal | number | null | undefined) => Number(value ?? 0)
const r = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100
const named = (user: { nombres: string; apellidos: string | null }) => `${user.nombres} ${user.apellidos ?? ''}`.trim()
const col = (key: string, label: string, format: ReportColumn['format'] = 'text', secondary = false): ReportColumn => ({ key, label, format, secondary })
const detail = (label: string, value: ReportDetail['value'], format: ReportDetail['format'] = 'text'): ReportDetail => ({ label, value, format })

export async function getWorkspaceReport(filters: ReportWorkspaceFilters, request: FastifyRequest): Promise<WorkspaceReport> {
  const ctx = await getWorkspaceContext(request, filters)
  if ((filters.userId || filters.turnId) && !['VENTAS', 'CAJA'].includes(filters.section)) {
    throw Object.assign(new Error('Usuario y turno solo aplican a Ventas y Caja.'), { statusCode: 400 })
  }
  const page = filters.page ?? 1
  const paging = { skip: (page - 1) * 25, take: 25 }
  const branchScope = { sucursal: { empresaId: ctx.companyId }, ...(ctx.branchId ? { sucursalId: ctx.branchId } : {}) }
  const period = { gte: ctx.from, lte: ctx.to }
  const salesWhere: Prisma.VentaWhereInput = {
    ...branchScope, deletedAt: null, fechaEmision: period, estado: { notIn: ['ANULADA', 'BORRADOR'] },
    ...(ctx.userId ? { usuarioResponsableId: ctx.userId } : {}), ...(ctx.turnId ? { turnoCajaId: ctx.turnId } : {}),
  }
  const changesWhere: Prisma.CambioVentaWhereInput = {
    ...branchScope, deletedAt: null, createdAt: period,
    ...(ctx.userId ? { usuarioId: ctx.userId } : {}), ...(ctx.turnId ? { turnoCajaId: ctx.turnId } : {}),
  }
  const purchaseWhere: Prisma.CompraWhereInput = {
    ...branchScope, deletedAt: null, fechaEmision: period, estado: { notIn: ['ANULADA', 'BORRADOR'] },
  }
  const paymentWhere: Prisma.CompraPagoWhereInput = {
    deletedAt: null, fechaPago: period, compra: { ...branchScope, deletedAt: null, estado: { not: 'ANULADA' } },
  }
  const output: WorkspaceReport = {
    section: filters.section, period: { from: getDateKeyInTimeZone(ctx.from), to: getDateKeyInTimeZone(ctx.to) },
    metrics: [], title: '', columns: [], rows: [], total: 0, page, pages: 1, notes: [],
  }
  const metric = (label: string, value: number, format: 'money' | 'number' = 'money', help?: string) => output.metrics.push({ label, value: r(value), format, help })
  const done = () => { output.pages = Math.max(1, Math.ceil(output.total / 25)); return output }

  if (filters.section === 'VENTAS' || filters.section === 'RESUMEN') {
    const [gross, operations, units, adjustments] = await Promise.all([
      prisma.venta.aggregate({ where: salesWhere, _sum: { total: true, vuelto: true } }),
      prisma.venta.count({ where: salesWhere }),
      prisma.detalleVenta.aggregate({ where: { deletedAt: null, venta: salesWhere }, _sum: { cantidad: true } }),
      prisma.cambioVenta.groupBy({ by: ['tipoDiferencia'], where: changesWhere, _sum: { montoDiferencia: true }, _count: true }),
    ])
    const refunds = n(adjustments.find((row) => row.tipoDiferencia === 'REEMBOLSO_PENDIENTE')?._sum.montoDiferencia)
    const extra = n(adjustments.find((row) => row.tipoDiferencia === 'COBRO_DIFERENCIA')?._sum.montoDiferencia)
    metric('Venta neta del período', n(gross._sum.total) + extra - refunds, 'money', 'Ventas emitidas + diferencias cobradas − reembolsos registrados.')
    metric('Ventas emitidas', operations, 'number', `Ticket promedio original: S/ ${(operations ? n(gross._sum.total) / operations : 0).toFixed(2)}`)
    metric('Reembolsos registrados', refunds)
    metric('Unidades base vendidas', n(units._sum.cantidad), 'number', 'Unidades de las ventas originales; los cambios se consultan por separado.')
    output.notes.push('El reembolso se descuenta cuando el cajero lo registra; su aprobación posterior no vuelve a descontarlo.')
    output.notes.push(`Ventas originales: S/ ${n(gross._sum.total).toFixed(2)} · Diferencias cobradas: S/ ${extra.toFixed(2)}.`)
    if (filters.section === 'RESUMEN') {
      const [purchases, paid, balances] = await Promise.all([
        prisma.compra.aggregate({ where: purchaseWhere, _sum: { total: true, saldoPendiente: true } }),
        prisma.compraPago.aggregate({ where: paymentWhere, _sum: { monto: true } }),
        prisma.saldoFondo.groupBy({ by: ['formaPagoId'], where: { fondo: { empresaId: ctx.companyId, ...(ctx.admin ? (ctx.branchId ? { sucursalId: ctx.branchId } : {}) : { sucursalId: ctx.branchId }) } }, _sum: { saldo: true } }),
      ])
      const methods = await prisma.formaPago.findMany({ where: { id: { in: balances.map((row) => row.formaPagoId) } }, select: { id: true, nombre: true } })
      output.title = 'Estado general'
      output.columns = [col('indicator', 'Indicador'), col('amount', 'Importe', 'money')]
      output.rows = [
        { id: 'purchases', values: { indicator: 'Compras emitidas en el período', amount: n(purchases._sum.total) } },
        { id: 'pending', values: { indicator: 'Saldo actual de esas compras', amount: n(purchases._sum.saldoPendiente) } },
        { id: 'paid', values: { indicator: 'Pagos a proveedores en el período', amount: n(paid._sum.monto) } },
        ...balances.map((row) => ({ id: row.formaPagoId, values: { indicator: `Saldo actual de fondos · ${methods.find((method) => method.id === row.formaPagoId)?.nombre ?? 'Medio de pago'}`, amount: n(row._sum.saldo) } })),
      ]
      output.notes.push('Los saldos de fondos son actuales. Las transferencias internas no representan ventas ni ganancias.')
      output.total = output.rows.length
      return done()
    }
    const paymentGroups = await prisma.ventaPago.groupBy({
      by: ['formaPagoId'], where: { deletedAt: null, venta: salesWhere }, _sum: { monto: true },
    })
    const paymentMethods = await prisma.formaPago.findMany({ where: { id: { in: paymentGroups.map((row) => row.formaPagoId) } }, select: { id: true, codigo: true, nombre: true } })
    output.breakdown = paymentGroups.map((row) => {
      const method = paymentMethods.find((item) => item.id === row.formaPagoId)
      return { label: method?.nombre ?? 'Medio de pago', amount: r(n(row._sum.monto) - (method?.codigo === 'EFECTIVO' ? n(gross._sum.vuelto) : 0)) }
    })
    output.notes.push('El desglose de medios corresponde a los pagos registrados de las ventas originales, con el vuelto descontado una sola vez; cambios y reembolsos se muestran aparte.')
    if (filters.view === 'changes') {
      const [rows, count] = await Promise.all([
        prisma.cambioVenta.findMany({ where: changesWhere, ...paging, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          include: { usuario: { select: { nombres: true, apellidos: true } }, sucursal: { select: { nombre: true } }, lineas: { where: { deletedAt: null }, select: { descripcion: true, cantidad: true, total: true, tipo: true } } },
        }), prisma.cambioVenta.count({ where: changesWhere }),
      ])
      output.title = 'Cambios y devoluciones registrados'
      output.columns = [col('code', 'Operación'), col('date', 'Fecha', 'date'), col('branch', 'Sucursal', 'text', true), col('user', 'Usuario', 'text', true), col('status', 'Revisión', 'status'), col('amount', 'Diferencia', 'money')]
      output.rows = rows.map((row) => ({ id: row.id, values: { code: row.codigo, date: row.createdAt.toISOString(), branch: row.sucursal.nombre, user: named(row.usuario), status: row.estado, amount: row.tipoDiferencia === 'REEMBOLSO_PENDIENTE' ? -n(row.montoDiferencia) : n(row.montoDiferencia) }, details: [
        detail('Motivo', row.motivo), detail('Valor recibido en devolución', n(row.totalDevuelto), 'money'), detail('Valor del sustituto', n(row.totalEntregado), 'money'),
        ...row.lineas.map((line) => detail(`${line.tipo === 'DEVUELTO' ? 'Devuelto' : 'Entregado'} · ${line.descripcion ?? 'Producto'} · ${line.cantidad} unidades`, n(line.total), 'money')),
      ] }))
      output.total = count
    } else {
      const rows = await prisma.venta.findMany({ where: salesWhere, ...paging, orderBy: [{ fechaEmision: 'desc' }, { id: 'desc' }], include: {
        cliente: { select: { nombreCompleto: true, razonSocial: true } }, sucursal: { select: { nombre: true } }, usuarioResponsable: { select: { nombres: true, apellidos: true } },
        turnoCaja: { select: { fechaInicio: true, aperturaCaja: { select: { caja: { select: { nombre: true, codigo: true } } } } } },
        pagos: { where: { deletedAt: null }, include: { formaPago: { select: { nombre: true } } } },
        detalles: { where: { deletedAt: null }, select: { descripcion: true, cantidad: true, total: true, producto: { select: { nombre: true } } } },
      } })
      output.title = 'Ventas emitidas'
      output.columns = [col('document', 'Comprobante'), col('date', 'Fecha', 'date'), col('client', 'Cliente', 'text', true), col('user', 'Usuario', 'text', true), col('branch', 'Sucursal', 'text', true), col('amount', 'Total', 'money')]
      output.rows = rows.map((row) => ({ id: row.id, values: { document: [row.serie, row.numero].filter(Boolean).join('-') || row.tipoComprobante, date: row.fechaEmision.toISOString(), client: row.cliente?.nombreCompleto ?? row.cliente?.razonSocial ?? 'Venta mostrador', user: named(row.usuarioResponsable), branch: row.sucursal.nombre, amount: n(row.total) }, details: [
        detail('Tipo', row.tipoComprobante), detail('Saldo pendiente', n(row.saldoPendiente), 'money'), detail('Vuelto', n(row.vuelto), 'money'),
        detail('Caja del turno', row.turnoCaja ? `${row.turnoCaja.aperturaCaja.caja.nombre} · ${row.turnoCaja.aperturaCaja.caja.codigo}` : 'Sin turno registrado (histórico)'),
        detail('Inicio del turno', row.turnoCaja?.fechaInicio.toISOString() ?? null, 'date'),
        ...row.pagos.map((payment) => detail(`Pago · ${payment.formaPago.nombre}`, n(payment.monto), 'money')),
        ...row.detalles.map((line) => detail(`${line.producto?.nombre ?? line.descripcion ?? 'Producto'} · ${line.cantidad} unidades base`, n(line.total), 'money')),
      ] }))
      output.total = operations
    }
    return done()
  }

  if (filters.section === 'COMPRAS') {
    const [aggregate, count, paid, paymentCount] = await Promise.all([
      prisma.compra.aggregate({ where: purchaseWhere, _sum: { total: true, saldoPendiente: true } }), prisma.compra.count({ where: purchaseWhere }),
      prisma.compraPago.aggregate({ where: paymentWhere, _sum: { monto: true } }), prisma.compraPago.count({ where: paymentWhere }),
    ])
    metric('Compras del período', n(aggregate._sum.total))
    metric('Órdenes emitidas', count, 'number')
    metric('Saldo de esas compras', n(aggregate._sum.saldoPendiente), 'money', 'Saldo pendiente actual de órdenes emitidas en el período.')
    metric('Pagos del período', n(paid._sum.monto), 'money', 'Pagos por fecha de pago, incluso de compras anteriores.')
    if (filters.view === 'payments') {
      const rows = await prisma.compraPago.findMany({ where: paymentWhere, ...paging, orderBy: [{ fechaPago: 'desc' }, { id: 'desc' }], include: {
        compra: { include: { proveedor: { select: { razonSocial: true } }, sucursal: { select: { nombre: true } } } },
        fondo: { include: { sucursal: { select: { nombre: true } } } }, formaPago: { select: { nombre: true } }, createdBy: { select: { nombres: true, apellidos: true } },
      } })
      output.title = 'Pagos a proveedores'
      output.columns = [col('supplier', 'Proveedor'), col('date', 'Fecha de pago', 'date'), col('fund', 'Origen del dinero'), col('method', 'Medio', 'text', true), col('amount', 'Pago', 'money')]
      output.rows = rows.map((row) => ({ id: row.id, values: { supplier: row.compra.proveedor?.razonSocial ?? row.compra.proveedorNombre ?? 'Proveedor ocasional', date: row.fechaPago.toISOString(), fund: row.fondo ? row.fondo.sucursal ? `Caja chica · ${row.fondo.sucursal.nombre}` : row.fondo.nombre : 'Caja de ventas (histórico)', method: row.formaPago.nombre, amount: n(row.monto) }, details: [detail('Sucursal de la compra', row.compra.sucursal.nombre), detail('Registrado por', row.createdBy ? named(row.createdBy) : 'Sin registro'), detail('Referencia', row.referenciaExterna), detail('Observaciones', row.observaciones)] }))
      output.total = paymentCount
    } else {
      const rows = await prisma.compra.findMany({ where: purchaseWhere, ...paging, orderBy: [{ fechaEmision: 'desc' }, { id: 'desc' }], include: {
        proveedor: { select: { razonSocial: true } }, sucursal: { select: { nombre: true } }, usuarioResponsable: { select: { nombres: true, apellidos: true } }, detalles: { where: { deletedAt: null }, include: { producto: { select: { nombre: true } }, lotes: { where: { deletedAt: null }, select: { stockInicial: true } } } },
      } })
      output.title = 'Órdenes de compra'
      output.columns = [col('supplier', 'Proveedor'), col('date', 'Fecha', 'date'), col('branch', 'Sucursal', 'text', true), col('status', 'Recepción', 'status'), col('amount', 'Total', 'money'), col('pending', 'Pendiente', 'money', true)]
      output.rows = rows.map((row) => ({ id: row.id, values: { supplier: row.proveedor?.razonSocial ?? row.proveedorNombre ?? 'Proveedor ocasional', date: row.fechaEmision.toISOString(), branch: row.sucursal.nombre, status: row.estadoLogistico, amount: n(row.total), pending: n(row.saldoPendiente) }, details: [detail('Responsable', named(row.usuarioResponsable)), detail('Estado financiero', row.estadoFinanciero, 'status'), detail('Documento', [row.serieComprobante, row.numeroComprobante].filter(Boolean).join('-')), ...row.detalles.map((line) => detail(line.producto.nombre, `${line.cantidad} unidades ordenadas · ${line.lotes.reduce((sum, lot) => sum + n(lot.stockInicial), 0)} recibidas`))] }))
      output.total = count
    }
    output.notes.push('Las órdenes se filtran por fecha de emisión; los pagos, por fecha del pago. Recibir mercadería no vuelve a descontar fondos.')
    return done()
  }

  if (filters.section === 'CAJA') {
    const turnWhere: Prisma.TurnoCajaWhereInput = { ...ctx.turnScope, ...(ctx.turnId ? { id: ctx.turnId } : {}) }
    const movementWhere: Prisma.MovimientoCajaWhereInput = {
      deletedAt: null, fechaMovimiento: period, aperturaCaja: { caja: branchScope },
      ...(ctx.turnId ? { turnoCajaId: ctx.turnId } : {}), ...(ctx.userId ? { turnoCaja: { usuarioId: ctx.userId } } : {}),
      tipo: { notIn: ['APERTURA', 'CIERRE'] },
    }
    const [byMovement, turnCount, validationCount, movementCount] = await Promise.all([
      prisma.movimientoCaja.groupBy({ by: ['operacion', 'formaPagoId'], where: movementWhere, _sum: { monto: true } }),
      prisma.turnoCaja.count({ where: turnWhere }), prisma.turnoCaja.count({ where: { ...turnWhere, estado: 'PENDIENTE_VALIDACION' } }),
      prisma.movimientoCaja.count({ where: movementWhere }),
    ])
    const income = byMovement.filter((row) => row.operacion === 'INGRESO').reduce((sum, row) => sum + n(row._sum.monto), 0)
    const expense = byMovement.filter((row) => row.operacion === 'EGRESO').reduce((sum, row) => sum + n(row._sum.monto), 0)
    metric('Ingresos operativos', income, 'money', 'Todos los medios. Excluye el fondo de apertura.')
    metric('Egresos operativos', expense, 'money', 'Incluye vueltos y devoluciones; excluye el retiro de cierre.')
    metric('Movimiento neto', income - expense)
    metric('Turnos por validar', validationCount, 'number')
    if (filters.view === 'movements') {
      const rows = await prisma.movimientoCaja.findMany({ where: movementWhere, ...paging, orderBy: [{ fechaMovimiento: 'desc' }, { id: 'desc' }], include: {
        aperturaCaja: { include: { caja: { include: { sucursal: { select: { nombre: true } } } } } }, formaPago: { select: { nombre: true } }, createdBy: { select: { nombres: true, apellidos: true } }, turnoCaja: { include: { usuario: { select: { nombres: true, apellidos: true } } } },
      } })
      output.title = 'Movimientos operativos de caja'
      output.columns = [col('date', 'Fecha', 'date'), col('cashRegister', 'Caja'), col('user', 'Cajero', 'text', true), col('type', 'Tipo', 'status'), col('method', 'Medio', 'text', true), col('amount', 'Monto', 'money')]
      output.rows = rows.map((row) => ({ id: row.id, values: { date: row.fechaMovimiento.toISOString(), cashRegister: row.aperturaCaja.caja.nombre, user: row.turnoCaja ? named(row.turnoCaja.usuario) : 'Sin turno (histórico)', type: row.tipo, method: row.formaPago?.nombre ?? 'Efectivo', amount: row.operacion === 'INGRESO' ? n(row.monto) : -n(row.monto) }, details: [detail('Sucursal', row.aperturaCaja.caja.sucursal.nombre), detail('Código de caja', row.aperturaCaja.caja.codigo), detail('Registrado por', row.createdBy ? named(row.createdBy) : 'Sin registro'), detail('Concepto', row.observaciones), detail('Referencia', row.referencia)] }))
      output.total = movementCount
    } else {
      const rows = await prisma.turnoCaja.findMany({ where: turnWhere, ...paging, orderBy: [{ fechaInicio: 'desc' }, { id: 'desc' }], include: {
        usuario: { select: { nombres: true, apellidos: true } }, aperturaCaja: { include: { caja: { include: { sucursal: { select: { nombre: true } } } } } }, validadoPor: { select: { nombres: true, apellidos: true } },
      } })
      const expectedByTurn = await buildExpectedCashByTurnId(rows)
      output.title = 'Turnos de caja'
      output.columns = [col('user', 'Cajero'), col('cashRegister', 'Caja'), col('date', 'Inicio', 'date', true), col('status', 'Estado', 'status'), col('counted', 'Contado / entregado', 'money'), col('difference', 'Diferencia', 'money', true)]
      output.rows = rows.map((row) => {
        const expected = expectedByTurn.get(row.id) ?? null
        const counted = row.montoEntregado != null ? n(row.montoEntregado) : row.montoContadoFinalizacion != null ? n(row.montoContadoFinalizacion) : null
        return { id: row.id, values: { user: named(row.usuario), cashRegister: row.aperturaCaja.caja.nombre, date: row.fechaInicio.toISOString(), status: row.estado, counted, difference: counted == null || expected == null ? null : r(counted - expected) }, details: [detail('Sucursal', row.aperturaCaja.caja.sucursal.nombre), detail('Código', row.aperturaCaja.caja.codigo), detail('Fin del turno', row.fechaFin?.toISOString() ?? null, 'date'), detail('Efectivo recibido al iniciar', row.montoRecibido == null ? null : n(row.montoRecibido), 'money'), detail('Efectivo esperado del turno completo', expected, 'money'), detail('Contado por supervisor / administrador', row.montoValidado == null ? null : n(row.montoValidado), 'money'), detail('Validado por', row.validadoPor ? named(row.validadoPor) : null), detail('Fecha de validación', row.fechaValidacion?.toISOString() ?? null, 'date'), detail('Observaciones', row.observaciones)] }
      })
      output.total = turnCount
      output.notes.push('El contado, esperado y diferencia de cada fila corresponden al turno completo, aunque el rango elegido cubra solo parte de ese turno.')
    }
    output.notes.push('Las fechas filtran los movimientos realizados en el período y los turnos que coinciden con ese período. Un turno que cruza medianoche puede aparecer en varios días.')
    output.notes.push('Usuario identifica al cajero del turno; el detalle muestra además quién registró cada operación. Los registros históricos sin turno no se atribuyen a uno por aproximación.')
    return done()
  }

  if (filters.section === 'FONDOS') {
    const fundScope: Prisma.FondoWhereInput = { empresaId: ctx.companyId, ...(ctx.branchId ? { sucursalId: ctx.branchId } : {}) }
    const fundWhere: Prisma.MovimientoFondoWhereInput = { fondo: fundScope, createdAt: period }
    const [balances, moves, count] = await Promise.all([
      prisma.saldoFondo.aggregate({ where: { fondo: fundScope }, _sum: { saldo: true } }),
      prisma.movimientoFondo.groupBy({ by: ['tipo'], where: fundWhere, _sum: { monto: true } }),
      prisma.movimientoFondo.count({ where: fundWhere }),
    ])
    const income = n(moves.find((row) => row.tipo === 'INGRESO')?._sum.monto)
    const expense = n(moves.find((row) => row.tipo === 'EGRESO')?._sum.monto)
    metric('Saldo actual de fondos', n(balances._sum.saldo))
    metric('Entradas del período', income)
    metric('Salidas del período', expense)
    metric('Flujo neto del período', income - expense)
    if (filters.view === 'balances') {
      const [rows, total] = await Promise.all([
        prisma.fondo.findMany({ where: fundScope, ...paging, orderBy: { codigo: 'asc' }, include: { sucursal: { select: { nombre: true } }, saldos: { include: { formaPago: { select: { nombre: true } } } } } }),
        prisma.fondo.count({ where: fundScope }),
      ])
      output.title = 'Saldos actuales por fondo'
      output.columns = [col('fund', 'Fondo'), col('amount', 'Saldo actual', 'money')]
      output.rows = rows.map((row) => ({ id: row.id, values: { fund: row.sucursal ? `Caja chica · ${row.sucursal.nombre}` : row.nombre, amount: row.saldos.reduce((sum, balance) => sum + n(balance.saldo), 0) }, details: row.saldos.map((balance) => detail(balance.formaPago.nombre, n(balance.saldo), 'money')) }))
      output.total = total
    } else {
      const rows = await prisma.movimientoFondo.findMany({ where: fundWhere, ...paging, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], include: { fondo: { include: { sucursal: { select: { nombre: true } } } }, formaPago: { select: { nombre: true } }, usuario: { select: { nombres: true, apellidos: true } } } })
      output.title = 'Movimientos de fondos'
      output.columns = [col('date', 'Fecha', 'date'), col('fund', 'Fondo'), col('concept', 'Concepto'), col('method', 'Medio', 'text', true), col('amount', 'Movimiento', 'money')]
      output.rows = rows.map((row) => ({ id: row.id, values: { date: row.createdAt.toISOString(), fund: row.fondo.sucursal ? `Caja chica · ${row.fondo.sucursal.nombre}` : row.fondo.nombre, concept: row.concepto, method: row.formaPago.nombre, amount: row.tipo === 'INGRESO' ? n(row.monto) : -n(row.monto) }, details: [detail('Registrado por', named(row.usuario)), detail('Saldo después del movimiento', n(row.saldoDespues), 'money'), detail('Referencia', row.referencia)] }))
      output.total = count
    }
    output.notes.push('El saldo disponible es actual; las entradas y salidas corresponden al período. Una transferencia entre fondos figura como salida y entrada, no como gasto ni venta.')
    output.notes.push('El filtro de usuario y turno pertenece a Caja de ventas; los fondos tienen su propio responsable y origen en el detalle.')
    return done()
  }

  if (filters.section === 'INVENTARIO') {
    const lotWhere: Prisma.LoteWhereInput = { ...branchScope, deletedAt: null, stockDisponible: { gt: 0 } }
    const until = new Date(ctx.to.getTime() + 30 * 86400000)
    const [stock, count, expiring, expired, rows] = await Promise.all([
      prisma.lote.aggregate({ where: lotWhere, _sum: { stockDisponible: true } }), prisma.lote.count({ where: lotWhere }),
      prisma.lote.count({ where: { ...lotWhere, fechaVencimiento: { gt: ctx.to, lte: until } } }),
      prisma.lote.count({ where: { ...lotWhere, fechaVencimiento: { lte: ctx.to } } }),
      prisma.lote.findMany({ where: lotWhere, ...paging, orderBy: [{ fechaVencimiento: 'asc' }, { id: 'asc' }], include: { producto: { select: { nombre: true, sku: true, unidadMedida: { select: { simbolo: true } } } }, sucursal: { select: { nombre: true } } } }),
    ])
    metric('Unidades disponibles actuales', n(stock._sum.stockDisponible), 'number')
    metric('Lotes disponibles', count, 'number')
    metric('Vencen en 30 días', expiring, 'number')
    metric('Vencidos a la fecha elegida', expired, 'number')
    if (filters.view === 'lowstock') {
      const [rules, quantities] = await Promise.all([
        prisma.inventario.findMany({ where: { ...branchScope, deletedAt: null, stockMinimo: { not: null }, producto: { empresaId: ctx.companyId, deletedAt: null, estado: 'ACTIVO' } }, include: { producto: { select: { nombre: true, sku: true, unidadMedida: { select: { simbolo: true } } } }, sucursal: { select: { nombre: true } } }, orderBy: [{ sucursalId: 'asc' }, { productoId: 'asc' }] }),
        prisma.lote.groupBy({ by: ['productoId', 'sucursalId'], where: lotWhere, _sum: { stockDisponible: true } }),
      ])
      const quantitiesByProduct = new Map(quantities.map((row) => [`${row.sucursalId}:${row.productoId}`, n(row._sum.stockDisponible)]))
      const low = rules.map((rule) => ({ rule, quantity: quantitiesByProduct.get(`${rule.sucursalId}:${rule.productoId}`) ?? 0 }))
        .filter(({ rule, quantity }) => quantity <= (rule.stockMinimo ?? 0))
        .sort((a, b) => a.quantity - b.quantity)
      output.title = 'Productos en mínimo o por debajo'
      output.columns = [col('product', 'Producto'), col('branch', 'Sucursal'), col('quantity', 'Disponible', 'number'), col('minimum', 'Mínimo', 'number')]
      output.rows = low.slice(paging.skip, paging.skip + paging.take).map(({ rule, quantity }) => ({ id: rule.id, values: { product: rule.producto.nombre, branch: rule.sucursal.nombre, quantity, minimum: rule.stockMinimo }, details: [detail('SKU', rule.producto.sku), detail('Unidad base', rule.producto.unidadMedida.simbolo)] }))
      output.total = low.length
      output.notes.push('Stock actual por producto y sucursal. Solo se comparan productos con un mínimo configurado; no se inventa un umbral para los demás.')
      return done()
    }
    output.title = 'Stock actual por lote'
    output.columns = [col('product', 'Producto'), col('lot', 'Lote'), col('expiry', 'Vencimiento', 'date'), col('branch', 'Sucursal', 'text', true), col('quantity', 'Disponible', 'number')]
    output.rows = rows.map((row) => ({ id: row.id, values: { product: row.producto.nombre, lot: row.numeroLote, expiry: row.fechaVencimiento.toISOString().slice(0, 10), branch: row.sucursal.nombre, quantity: n(row.stockDisponible) }, details: [detail('SKU', row.producto.sku), detail('Unidad base', row.producto.unidadMedida.simbolo), detail('Reservado', n(row.stockReservado), 'number'), detail('Bloqueado', n(row.stockBloqueado), 'number'), detail('Estado del lote', row.estado, 'status')] }))
    output.total = count
    output.notes.push('Stock actual, no reconstrucción histórica. «Hasta» es la fecha de referencia para los vencimientos; «Desde» no altera las existencias.')
    return done()
  }

  if (filters.section === 'CLIENTES') {
    const customerWhere: Prisma.VentaWhereInput = { ...salesWhere, clienteId: { not: null } }
    const [customers, aggregate, allGroups] = await Promise.all([
      prisma.venta.groupBy({ by: ['clienteId'], where: customerWhere, _sum: { total: true, saldoPendiente: true }, _count: true, orderBy: { _sum: { total: 'desc' } }, ...paging }),
      prisma.venta.aggregate({ where: customerWhere, _sum: { total: true, saldoPendiente: true } }),
      prisma.venta.groupBy({ by: ['clienteId'], where: customerWhere }),
    ])
    const records = await prisma.cliente.findMany({ where: { empresaId: ctx.companyId, id: { in: customers.flatMap((row) => row.clienteId ? [row.clienteId] : []) } }, select: { id: true, nombreCompleto: true, razonSocial: true, numeroDocumento: true } })
    metric('Clientes que compraron', allGroups.length, 'number')
    metric('Compras de clientes', n(aggregate._sum.total))
    metric('Saldo actual de esas ventas', n(aggregate._sum.saldoPendiente))
    metric('Clientes con deuda', allGroups.length ? await prisma.venta.groupBy({ by: ['clienteId'], where: { ...customerWhere, saldoPendiente: { gt: 0 } } }).then((rows) => rows.length) : 0, 'number')
    output.title = 'Clientes con ventas en el período'
    output.columns = [col('client', 'Cliente'), col('document', 'Documento', 'text', true), col('operations', 'Ventas', 'number'), col('amount', 'Compras', 'money'), col('pending', 'Saldo pendiente', 'money')]
    output.rows = customers.map((row) => { const client = records.find((record) => record.id === row.clienteId); return { id: row.clienteId!, values: { client: client?.nombreCompleto ?? client?.razonSocial ?? 'Cliente histórico', document: client?.numeroDocumento ?? null, operations: row._count, amount: n(row._sum.total), pending: n(row._sum.saldoPendiente) } } })
    output.total = allGroups.length
    output.notes.push('Incluye clientes registrados con ventas en el período. El saldo es el pendiente actual de esas ventas; las ventas de mostrador quedan en Ventas.')
    return done()
  }

  if (filters.section === 'PRODUCTOS' || filters.section === 'UTILIDADES') {
    const lineWhere: Prisma.DetalleVentaWhereInput = { deletedAt: null, venta: salesWhere }
    if (filters.section === 'PRODUCTOS') {
      const [rows, groups, aggregate] = await Promise.all([
        prisma.detalleVenta.groupBy({ by: ['productoId'], where: lineWhere, _sum: { cantidad: true, total: true }, _count: true, orderBy: { _sum: { total: 'desc' } }, ...paging }),
        prisma.detalleVenta.groupBy({ by: ['productoId'], where: lineWhere }), prisma.detalleVenta.aggregate({ where: lineWhere, _sum: { cantidad: true, total: true } }),
      ])
      const products = await prisma.producto.findMany({ where: { empresaId: ctx.companyId, id: { in: rows.flatMap((row) => row.productoId ? [row.productoId] : []) } }, select: { id: true, nombre: true, sku: true, unidadMedida: { select: { simbolo: true } } } })
      metric('Productos con ventas', groups.filter((row) => row.productoId).length, 'number')
      metric('Unidades base vendidas', n(aggregate._sum.cantidad), 'number')
      metric('Importe de líneas vendidas', n(aggregate._sum.total))
      metric('Líneas manuales', await prisma.detalleVenta.count({ where: { ...lineWhere, productoId: null } }), 'number')
      output.title = 'Productos vendidos'
      output.columns = [col('product', 'Producto'), col('sku', 'SKU', 'text', true), col('quantity', 'Unidades base', 'number'), col('unit', 'Unidad', 'text', true), col('amount', 'Vendido', 'money')]
      output.rows = rows.map((row) => { const product = products.find((item) => item.id === row.productoId); return { id: row.productoId ?? 'manual', values: { product: product?.nombre ?? (row.productoId ? 'Producto histórico' : 'Líneas manuales'), sku: product?.sku ?? null, quantity: n(row._sum.cantidad), unit: product?.unidadMedida.simbolo ?? 'Según línea', amount: n(row._sum.total) } } })
      output.total = groups.length
      output.notes.push('Unidades base e importes de ventas originales del período. Los cambios y devoluciones se consultan en Ventas para no mezclarlos con unidades emitidas.')
      return done()
    }
    // Lectura por lotes sin truncar totales ni usar el costo actual del catálogo.
    let cursor: string | undefined
    let revenue = new Prisma.Decimal(0)
    let cost = new Prisma.Decimal(0)
    let unknown = 0
    let lines = 0
    const selected: Array<{ id: string; values: Record<string, string | number | null>; details: ReportDetail[] }> = []
    while (true) {
      const batch = await prisma.detalleVenta.findMany({ where: lineWhere, orderBy: { id: 'asc' }, take: 1000, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}), include: { producto: { select: { nombre: true } }, venta: { select: { fechaEmision: true, serie: true, numero: true } } } })
      if (!batch.length) break
      for (const line of batch) {
        const netRevenue = line.total.minus(line.impuestoTotal)
        const lineCost = line.costoReferencia == null ? null : line.costoReferencia.times(line.cantidad)
        if (lineCost == null) unknown++
        else { revenue = revenue.plus(netRevenue); cost = cost.plus(lineCost) }
        if (lines >= paging.skip && selected.length < paging.take) selected.push({ id: line.id, values: {
          product: line.producto?.nombre ?? line.descripcion ?? 'Línea manual', date: line.venta.fechaEmision.toISOString(), revenue: n(netRevenue), cost: lineCost == null ? null : n(lineCost), margin: lineCost == null ? null : n(netRevenue.minus(lineCost)),
        }, details: [detail('Comprobante', [line.venta.serie, line.venta.numero].filter(Boolean).join('-')), detail('Unidades base', line.cantidad, 'number'), detail('Costo unitario guardado en la venta', line.costoReferencia == null ? null : n(line.costoReferencia), 'money')] })
        lines++
      }
      cursor = batch[batch.length - 1].id
    }
    metric('Ventas sin impuesto con costo', n(revenue))
    metric('Costo registrado de esas líneas', n(cost))
    metric('Margen bruto estimado', n(revenue.minus(cost)), 'money', 'No es utilidad neta ni incluye los gastos operativos.')
    metric('Líneas sin costo registrado', unknown, 'number')
    output.title = 'Margen de las ventas originales'
    output.columns = [col('product', 'Producto'), col('date', 'Fecha', 'date', true), col('revenue', 'Venta sin impuesto', 'money'), col('cost', 'Costo registrado', 'money'), col('margin', 'Margen', 'money')]
    output.rows = selected
    output.total = lines
    output.notes.push('Estimación con el costo guardado al vender. Las líneas sin costo quedan fuera del margen total, no se asumen con costo cero.')
    output.notes.push('No representa utilidad neta: no descuenta gastos operativos ni incorpora la corrección de costos e impuestos por cambios y devoluciones. Consulta estos movimientos en Ventas.')
    return done()
  }
  return done()
}
