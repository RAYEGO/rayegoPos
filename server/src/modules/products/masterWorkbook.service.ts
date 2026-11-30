import { randomUUID } from 'node:crypto'
import { Prisma } from '@prisma/client'
import type { FastifyRequest } from 'fastify'
import { prisma } from '../../lib/prisma.js'
import { requireBranchAuthContext, requirePermission } from '../../lib/auth.js'
import { previewMasterWorkbook, type MasterWorkbookRow, type MasterWorkbookSnapshot } from '../../shared/productMasterWorkbook.js'

async function snapshot(client: Prisma.TransactionClient, companyId: string, includeDeleted = false): Promise<MasterWorkbookSnapshot> {
  const where = { empresaId: companyId, ...(includeDeleted ? {} : { deletedAt: null }) }
  const select = { id: true, codigo: true, nombre: true, descripcion: true, activo: true, deletedAt: true }
  const [categories, laboratories, commercialTypes, activePrinciples, presentations, units] = await Promise.all([
    client.categoria.findMany({ where, select: { ...select, parentId: true, color: true, orden: true }, orderBy: { nombre: 'asc' } }),
    client.laboratorio.findMany({ where, select: { ...select, pais: true }, orderBy: { nombre: 'asc' } }),
    client.tipoComercial.findMany({ where, select, orderBy: { nombre: 'asc' } }),
    client.principioActivo.findMany({ where, select, orderBy: { nombre: 'asc' } }),
    client.presentacion.findMany({ where, select, orderBy: { nombre: 'asc' } }),
    client.unidadMedida.findMany({ where, select: { ...select, simbolo: true }, orderBy: { nombre: 'asc' } }),
  ])
  return { categories, laboratories, commercialTypes, activePrinciples, presentations, units }
}

export async function getMasterWorkbook(request: FastifyRequest) {
  await requirePermission(request, 'productos.read')
  const { companyId } = await requireBranchAuthContext(request)
  return { catalogs: await snapshot(prisma, companyId) }
}

export async function previewMasterWorkbookImport(request: FastifyRequest, rows: MasterWorkbookRow[]) {
  await requirePermission(request, 'productos.manage')
  const { companyId } = await requireBranchAuthContext(request)
  return previewMasterWorkbook(rows, await snapshot(prisma, companyId, true))
}

export async function importMasterWorkbook(request: FastifyRequest, rows: MasterWorkbookRow[]) {
  await requirePermission(request, 'productos.manage')
  const { companyId, userId } = await requireBranchAuthContext(request)
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await prisma.$transaction(async (tx) => {
        const existing = await snapshot(tx, companyId, true)
        const preview = previewMasterWorkbook(rows, existing)
        if (preview.summary.error) return { applied: false, ...preview }
        const creates = preview.rows.filter((row) => row.status === 'create').map((row) => ({ ...row, id: randomUUID() }))
        const common = (row: typeof creates[number]) => ({
          id: row.id, empresaId: companyId, codigo: row.resolvedCode, nombre: row.name,
          descripcion: row.description || null, activo: row.active, createdById: userId, updatedById: userId,
        })
        const categoryIds = new Map(existing.categories.filter((row) => !row.deletedAt).map((row) => [row.codigo, row.id]))
        for (const row of creates.filter((row) => row.catalog === 'categories')) categoryIds.set(row.resolvedCode, row.id)
        const categories = creates.filter((row) => row.catalog === 'categories').map((row) => ({
          ...common(row), parentId: row.parentCode ? categoryIds.get(row.parentCode)! : null,
          color: row.color || null, orden: Number(row.order || 0),
        }))
        const laboratories = creates.filter((row) => row.catalog === 'laboratories').map((row) => ({ ...common(row), pais: row.country || null }))
        const commercialTypes = creates.filter((row) => row.catalog === 'commercialTypes').map(common)
        const activePrinciples = creates.filter((row) => row.catalog === 'activePrinciples').map(common)
        const presentations = creates.filter((row) => row.catalog === 'presentations').map(common)
        const units = creates.filter((row) => row.catalog === 'units').map((row) => ({ ...common(row), simbolo: row.symbol }))
        if (categories.length) await tx.categoria.createMany({ data: categories })
        if (laboratories.length) await tx.laboratorio.createMany({ data: laboratories })
        if (commercialTypes.length) await tx.tipoComercial.createMany({ data: commercialTypes })
        if (activePrinciples.length) await tx.principioActivo.createMany({ data: activePrinciples })
        if (presentations.length) await tx.presentacion.createMany({ data: presentations })
        if (units.length) await tx.unidadMedida.createMany({ data: units })
        return { applied: true, ...preview }
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 30_000 })
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2034', 'P2002'].includes(error.code) && attempt < 2) continue
      if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2034'].includes(error.code)) {
        throw Object.assign(new Error('No se guardó ningún registro. Hay un conflicto de nombres, códigos o símbolos; vuelve a revisar el archivo.'), { statusCode: 409 })
      }
      throw error
    }
  }
  throw new Error('No fue posible completar la importación.')
}
