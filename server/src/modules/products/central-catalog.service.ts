import { EstadoProducto, Prisma } from '@prisma/client'
import type { FastifyRequest } from 'fastify'
import { prisma } from '../../lib/prisma.js'
import { requireBranchAuthContext, requirePermission, requirePlatformAdmin } from '../../lib/auth.js'
import { centralCatalogImportSchema, type CentralCatalogImportProduct } from '../../shared/centralProductWorkbook.js'
import { generateNextProductCode } from '../../shared/productCodes.js'

export type CatalogPresentationInput = {
  nombre: string
  factor: number
  permiteCompra: boolean
  permiteVenta: boolean
}

export type CatalogProductInput = {
  codigo?: string
  nombre: string
  descripcion?: string | null
  concentracion?: string | null
  codigoBarras?: string | null
  registroSanitario?: string | null
  categoria: string
  tipoComercial: string
  principioActivo: string
  laboratorio?: string | null
  unidadBaseNombre: string
  unidadBaseSimbolo: string
  presentaciones: CatalogPresentationInput[]
  requiereReceta: boolean
  esControlado: boolean
  activo: boolean
}

function normalizeCatalogProduct(input: CatalogProductInput): CatalogProductInput & { codigo: string } {
  // Excel row numbering is preview metadata, never a Prisma catalog field.
  const { row, ...catalogFields } = input as CatalogProductInput & { row?: number }
  void row
  const normalized = {
    ...catalogFields,
    codigo: input.codigo?.trim().toUpperCase() ?? '',
    nombre: input.nombre.trim(),
    categoria: input.categoria.trim(),
    tipoComercial: input.tipoComercial.trim(),
    principioActivo: input.principioActivo.trim(),
    laboratorio: input.laboratorio?.trim() || null,
    unidadBaseNombre: input.unidadBaseNombre.trim(),
    unidadBaseSimbolo: input.unidadBaseSimbolo.trim(),
    presentaciones: input.presentaciones.map((item) => ({ ...item, nombre: item.nombre.trim() })),
  }
  const names = new Set<string>()
  for (const item of normalized.presentaciones) {
    const key = item.nombre.toLocaleLowerCase('es-PE')
    if (!key || names.has(key)) throw Object.assign(new Error('Las presentaciones deben tener nombres únicos.'), { statusCode: 400 })
    names.add(key)
    if (!Number.isInteger(item.factor) || item.factor < 1) throw Object.assign(new Error('Cada equivalencia debe ser un entero positivo.'), { statusCode: 400 })
  }
  if (!normalized.presentaciones.some((item) => item.factor === 1)) throw Object.assign(new Error('Incluye la unidad base con equivalencia 1.'), { statusCode: 400 })
  if (!normalized.presentaciones.some((item) => item.permiteCompra)) throw Object.assign(new Error('Habilita al menos una presentación de compra.'), { statusCode: 400 })
  if (!normalized.presentaciones.some((item) => item.permiteVenta)) throw Object.assign(new Error('Habilita al menos una presentación de venta.'), { statusCode: 400 })
  const factors = normalized.presentaciones.map((item) => item.factor)
  if (new Set(factors).size !== factors.length) throw Object.assign(new Error('Cada presentación debe tener una equivalencia distinta.'), { statusCode: 400 })
  const orderedFactors = [...factors].sort((a, b) => b - a)
  if (orderedFactors.some((factor, index) => index < orderedFactors.length - 1 && factor % orderedFactors[index + 1] !== 0)) {
    throw Object.assign(new Error('Las equivalencias deben formar una cadena válida hacia la unidad base.'), { statusCode: 400 })
  }
  if (normalized.presentaciones.some((item) => item.nombre.length > 120)) throw Object.assign(new Error('El nombre de presentación admite hasta 120 caracteres.'), { statusCode: 400 })
  return normalized
}

function mapProduct(row: any, downloaded = false) {
  return {
    id: row.id,
    codigo: row.codigo,
    nombre: row.nombre,
    descripcion: row.descripcion,
    concentracion: row.concentracion,
    codigoBarras: row.codigoBarras,
    registroSanitario: row.registroSanitario,
    categoria: row.categoria,
    tipoComercial: row.tipoComercial,
    principioActivo: row.principioActivo,
    laboratorio: row.laboratorio,
    unidadBaseNombre: row.unidadBaseNombre,
    unidadBaseSimbolo: row.unidadBaseSimbolo,
    presentaciones: row.presentaciones as CatalogPresentationInput[],
    requiereReceta: row.requiereReceta,
    esControlado: row.esControlado,
    activo: row.activo,
    descargado: downloaded,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

export async function listAdminCentralCatalog(request: FastifyRequest) {
  await requirePlatformAdmin(request)
  await requirePermission(request, 'empresas.read')
  const rows = await prisma.catalogoProducto.findMany({ orderBy: [{ activo: 'desc' }, { nombre: 'asc' }] })
  return rows.map((row) => mapProduct(row))
}

export async function saveCentralCatalogProduct(id: string | null, input: CatalogProductInput, request: FastifyRequest) {
  await requirePlatformAdmin(request)
  await requirePermission(request, 'empresas.manage')
  const data = normalizeCatalogProduct(input)
  try {
    const row = id
      ? await prisma.$transaction(async (tx) => {
          const existing = await tx.catalogoProducto.findUnique({ where: { id }, select: { codigo: true } })
          if (!existing) throw Object.assign(new Error('El producto del catálogo ya no existe.'), { statusCode: 404 })
          data.codigo = input.codigo?.trim().toUpperCase() || existing.codigo
          return tx.catalogoProducto.update({ where: { id }, data: { ...data, presentaciones: data.presentaciones as Prisma.InputJsonValue } })
        })
      : await prisma.$transaction(async (tx) => {
          const existingCodes = await tx.catalogoProducto.findMany({ select: { codigo: true } })
          data.codigo = input.codigo?.trim().toUpperCase() || generateNextProductCode(data.categoria, existingCodes.map((item) => item.codigo))
          return tx.catalogoProducto.create({ data: { ...data, presentaciones: data.presentaciones as Prisma.InputJsonValue } })
        }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable })
    return mapProduct(row)
  } catch (cause) {
    if (cause instanceof Prisma.PrismaClientKnownRequestError && cause.code === 'P2002') {
      throw Object.assign(new Error('Ya existe un producto central con ese código.'), { statusCode: 409 })
    }
    throw cause
  }
}

type CentralCatalogImportPreviewRow = {
  row: number
  nombre: string
  concentracion: string
  laboratorio: string
  codigo: string
  status: 'create' | 'skip' | 'error'
  message: string
}

function catalogIdentity(nombre: string, concentracion: string, laboratorio: string | null | undefined) {
  return [nombre, concentracion, laboratorio ?? '']
    .map((part) => part.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase())
    .join('|')
}

function previewCatalogImport(products: CentralCatalogImportProduct[], existing: Array<{ codigo: string; nombre: string; concentracion: string | null; laboratorio: string | null; codigoBarras: string | null }>) {
  const existingCodes = new Set(existing.map((item) => item.codigo.toUpperCase()))
  const existingIdentities = new Set(existing.map((item) => catalogIdentity(item.nombre, item.concentracion ?? '', item.laboratorio)))
  const existingBarcodes = new Map(existing.filter((item) => item.codigoBarras).map((item) => [item.codigoBarras!, item]))
  const seenIdentities = new Set<string>()
  const seenBarcodes = new Set<string>()
  const rows: CentralCatalogImportPreviewRow[] = products.map((input) => {
    const row: CentralCatalogImportPreviewRow = { row: input.row, nombre: input.nombre, concentracion: input.concentracion, laboratorio: input.laboratorio, codigo: '', status: 'create', message: 'Listo para agregar.' }
    const identity = catalogIdentity(input.nombre, input.concentracion, input.laboratorio)
    const barcode = input.codigoBarras.trim()
    const fail = (message: string) => { row.status = 'error'; row.message = message }
    if (seenIdentities.has(identity)) fail('El producto está repetido dentro del archivo.')
    else if (identity && existingIdentities.has(identity)) { row.status = 'skip'; row.message = 'Ya existe en el catálogo; se conservará sin cambios.' }
    else if (barcode && seenBarcodes.has(barcode)) fail('El código de barras se repite dentro del archivo.')
    else if (barcode && existingBarcodes.has(barcode)) fail(`El código de barras ya pertenece a ${existingBarcodes.get(barcode)?.nombre}.`)
    else {
      const code = generateNextProductCode(input.categoria, existingCodes)
      row.codigo = code
      existingCodes.add(code)
    }
    seenIdentities.add(identity)
    if (barcode) seenBarcodes.add(barcode)
    return row
  })
  return { rows, summary: {
    create: rows.filter((row) => row.status === 'create').length,
    skip: rows.filter((row) => row.status === 'skip').length,
    error: rows.filter((row) => row.status === 'error').length,
    total: rows.length,
  } }
}

async function requireCatalogManager(request: FastifyRequest) {
  await requirePlatformAdmin(request)
  await requirePermission(request, 'empresas.manage')
}

export async function previewCentralCatalogImport(products: CentralCatalogImportProduct[], request: FastifyRequest) {
  await requireCatalogManager(request)
  const parsed = centralCatalogImportSchema.safeParse({ products })
  if (!parsed.success) throw Object.assign(new Error('El archivo contiene filas inválidas. Vuelve a descargar la plantilla y corrige sus datos.'), { statusCode: 400 })
  const validationByRow = new Map<number, string>()
  for (const product of parsed.data.products) {
    try { normalizeCatalogProduct({ ...product, codigo: 'PREV-' + product.row }) }
    catch (cause) { validationByRow.set(product.row, cause instanceof Error ? cause.message : 'Fila inválida') }
  }
  const existing = await prisma.catalogoProducto.findMany({ select: { codigo: true, nombre: true, concentracion: true, laboratorio: true, codigoBarras: true } })
  const preview = previewCatalogImport(parsed.data.products, existing)
  for (const row of preview.rows) {
    const message = validationByRow.get(row.row)
    if (message) { row.status = 'error'; row.message = message }
  }
  preview.summary.create = preview.rows.filter((row) => row.status === 'create').length
  preview.summary.skip = preview.rows.filter((row) => row.status === 'skip').length
  preview.summary.error = preview.rows.filter((row) => row.status === 'error').length
  return preview
}

export async function importCentralCatalogBatch(products: CentralCatalogImportProduct[], request: FastifyRequest) {
  await requireCatalogManager(request)
  const parsed = centralCatalogImportSchema.safeParse({ products })
  if (!parsed.success) throw Object.assign(new Error('El archivo contiene filas inválidas. Vuelve a descargar la plantilla y corrige sus datos.'), { statusCode: 400 })
  return prisma.$transaction(async (tx) => {
    const existing = await tx.catalogoProducto.findMany({ select: { codigo: true, nombre: true, concentracion: true, laboratorio: true, codigoBarras: true } })
    const preview = previewCatalogImport(parsed.data.products, existing)
    for (const product of parsed.data.products) {
      try { normalizeCatalogProduct({ ...product, codigo: 'PREV-' + product.row }) }
      catch (cause) {
        const row = preview.rows.find((item) => item.row === product.row)!
        row.status = 'error'; row.message = cause instanceof Error ? cause.message : 'Fila inválida.'
      }
    }
    preview.summary.create = preview.rows.filter((row) => row.status === 'create').length
    preview.summary.skip = preview.rows.filter((row) => row.status === 'skip').length
    preview.summary.error = preview.rows.filter((row) => row.status === 'error').length
    if (preview.summary.error > 0) return { applied: false, ...preview }
    const imported: CentralCatalogImportPreviewRow[] = []
    for (const product of parsed.data.products) {
      const plan = preview.rows.find((row) => row.row === product.row)!
      if (plan.status !== 'create') continue
      const normalized = normalizeCatalogProduct({
        ...product,
        codigo: plan.codigo,
        descripcion: product.descripcion || null,
        concentracion: product.concentracion || null,
        codigoBarras: product.codigoBarras || null,
        registroSanitario: product.registroSanitario || null,
        laboratorio: product.laboratorio || null,
      })
      await tx.catalogoProducto.create({ data: { ...normalized, presentaciones: normalized.presentaciones as Prisma.InputJsonValue } })
      imported.push(plan)
    }
    return { applied: true, ...preview, imported }
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 30_000 })
}

export async function listCompanyCentralCatalog(request: FastifyRequest) {
  await requirePermission(request, 'productos.read')
  const auth = await requireBranchAuthContext(request)
  if (!auth.roles.some((role) => ['ADMIN_EMPRESA', 'ADMIN_BOTICA', 'ADMIN'].includes(role))) {
    throw Object.assign(new Error('Solo el administrador de la empresa puede descargar productos del catálogo.'), { statusCode: 403 })
  }
  const rows = await prisma.catalogoProducto.findMany({
    where: { activo: true },
    orderBy: { nombre: 'asc' },
    include: { productos: { where: { empresaId: auth.companyId }, select: { id: true } } },
  })
  return rows.map((row) => mapProduct(row, row.productos.length > 0))
}

function normalizeName(value: string) { return value.trim().replace(/\s+/g, ' ') }
function toCode(value: string, max: number) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, max) || 'CATALOGO'
}

async function ensureTenantMaster(delegate: any, companyId: string, userId: string, name: string, kind: 'category' | 'type' | 'principle' | 'laboratory' | 'presentation' | 'unit', symbol?: string) {
  const normalized = normalizeName(name)
  const existing = kind === 'unit'
    ? await delegate.findFirst({ where: { empresaId: companyId, OR: [{ nombre: { equals: normalized, mode: 'insensitive' } }, { simbolo: { equals: symbol, mode: 'insensitive' } }], deletedAt: null }, select: { id: true } })
    : await delegate.findFirst({ where: { empresaId: companyId, nombre: { equals: normalized, mode: 'insensitive' }, deletedAt: null }, select: { id: true } })
  if (existing) return existing.id as string

  const maxCode = kind === 'unit' ? 20 : 30
  const baseCode = toCode(kind === 'unit' ? symbol || normalized : normalized, maxCode)
  let code = baseCode
  for (let suffix = 2; await delegate.findFirst({ where: { empresaId: companyId, codigo: code, deletedAt: null }, select: { id: true } }); suffix += 1) {
    code = `${baseCode.slice(0, maxCode - String(suffix).length - 1)}_${suffix}`
  }
  const data: Record<string, unknown> = { empresaId: companyId, nombre: normalized, codigo: code, createdById: userId, updatedById: userId }
  if (kind === 'unit') Object.assign(data, { simbolo: symbol || normalized.slice(0, 20) })
  if (kind === 'category') Object.assign(data, { orden: 0 })
  if (kind === 'laboratory') Object.assign(data, { pais: null, descripcion: null })
  return (await delegate.create({ data, select: { id: true } })).id as string
}

export async function importCentralCatalogProduct(catalogId: string, request: FastifyRequest) {
  await requirePermission(request, 'productos.read')
  const auth = await requireBranchAuthContext(request)
  if (!auth.roles.some((role) => ['ADMIN_EMPRESA', 'ADMIN_BOTICA', 'ADMIN'].includes(role))) {
    throw Object.assign(new Error('Solo el administrador de la empresa puede descargar productos del catálogo.'), { statusCode: 403 })
  }
  const catalog = await prisma.catalogoProducto.findFirst({ where: { id: catalogId, activo: true } })
  if (!catalog) throw Object.assign(new Error('El producto no existe o ya no está publicado.'), { statusCode: 404 })

  const existing = await prisma.producto.findFirst({ where: { empresaId: auth.companyId, catalogoCentralId: catalogId }, select: { id: true } })
  if (existing) throw Object.assign(new Error('Este producto ya fue incorporado a la empresa.'), { statusCode: 409 })

  const definitions = normalizeCatalogProduct({
    ...catalog,
    presentaciones: catalog.presentaciones as CatalogPresentationInput[],
  })
  const { userId, companyId } = auth
  try {
    const item = await prisma.$transaction(async (tx) => {
      const categoriaId = await ensureTenantMaster(tx.categoria, companyId, userId, definitions.categoria, 'category')
      const tipoComercialId = await ensureTenantMaster(tx.tipoComercial, companyId, userId, definitions.tipoComercial, 'type')
      const principioActivoId = await ensureTenantMaster(tx.principioActivo, companyId, userId, definitions.principioActivo, 'principle')
      const laboratorioId = definitions.laboratorio ? await ensureTenantMaster(tx.laboratorio, companyId, userId, definitions.laboratorio, 'laboratory') : null
      const unidadMedidaId = await ensureTenantMaster(tx.unidadMedida, companyId, userId, definitions.unidadBaseNombre, 'unit', definitions.unidadBaseSimbolo)
      const presentationRows: Array<{ def: CatalogPresentationInput; id: string }> = []
      for (const def of [...definitions.presentaciones].sort((a, b) => b.factor - a.factor)) {
        const id = await ensureTenantMaster(tx.presentacion, companyId, userId, def.nombre, 'presentation')
        presentationRows.push({ def, id })
      }
      const base = presentationRows.find((item) => item.def.factor === 1)!
      const purchase = presentationRows.find((item) => item.def.permiteCompra)!
      const existingSkus = await tx.producto.findMany({ where: { empresaId: companyId }, select: { sku: true } })
      const sku = generateNextProductCode(definitions.categoria, existingSkus.map((row) => row.sku))
      let codigoInterno = `INT-CAT-${definitions.codigo}`.slice(0, 50)
      for (let suffix = 2; await tx.producto.findFirst({ where: { empresaId: companyId, codigoInterno }, select: { id: true } }); suffix += 1) codigoInterno = `INT-CAT-${definitions.codigo}-${suffix}`.slice(0, 50)
      const product = await tx.producto.create({
        data: {
          empresaId: companyId,
          catalogoCentralId: catalogId,
          categoriaId,
          tipoComercialId,
          principioActivoId,
          laboratorioId,
          presentacionId: base.id,
          compraPresentacionId: purchase.id,
          unidadMedidaId,
          sku,
          codigoInterno,
          codigoBarras: definitions.codigoBarras || null,
          nombre: definitions.nombre,
          descripcion: definitions.descripcion || null,
          concentracion: definitions.concentracion || null,
          registroSanitario: definitions.registroSanitario || null,
          requiereReceta: definitions.requiereReceta,
          esControlado: definitions.esControlado,
          precioVenta: new Prisma.Decimal(0),
          costoReferencia: new Prisma.Decimal(0),
          estado: EstadoProducto.INACTIVO,
          createdById: userId,
          updatedById: userId,
          principiosActivos: { create: [{ principioActivoId, concentracion: definitions.concentracion || null, createdById: userId, updatedById: userId }] },
          presentacionesEmpaque: { create: presentationRows.map(({ def, id }) => ({
            presentacionId: id,
            esBase: def.factor === 1,
            permiteCompra: def.permiteCompra,
            permiteVenta: def.permiteVenta,
            precioVenta: null,
            createdById: userId,
            updatedById: userId,
          })) },
          conversionesEmpaque: { create: presentationRows.slice(0, -1).map((item, index) => {
            const next = presentationRows[index + 1]
            const ratio = item.def.factor / next.def.factor
            if (!Number.isInteger(ratio) || ratio < 1) throw Object.assign(new Error('Las equivalencias de presentaciones no forman una cadena válida.'), { statusCode: 400 })
            return { desdePresentacionId: item.id, haciaPresentacionId: next.id, cantidad: ratio, createdById: userId, updatedById: userId }
          }) },
        },
        select: { id: true, nombre: true, sku: true, codigoInterno: true, estado: true },
      })
      return product
    }, { timeout: 20000 })
    return { item, requiereConfigurarPrecio: true }
  } catch (cause) {
    if (cause instanceof Prisma.PrismaClientKnownRequestError && cause.code === 'P2002') {
      throw Object.assign(new Error('El producto ya existe en la empresa o su código de barras está en uso.'), { statusCode: 409 })
    }
    throw cause
  }
}
