import type { FastifyRequest } from 'fastify'
import { prisma } from '../../lib/prisma.js'
import {
  buildPackagingEdges,
  resolvePresentationFactors,
} from '../../lib/productPackaging.js'
import { requireBranchAuthContext, requirePermission } from '../../lib/auth.js'

const MAX_CENTRAL_IMPORT_PRODUCTS = 2000

/** Read-only, tenant-scoped export for moving a company's product definitions into Admin POS. */
export async function exportCompanyCatalogForAdminPos(request: FastifyRequest) {
  await requirePermission(request, 'productos.manage')
  const { companyId } = await requireBranchAuthContext(request)

  const products = await prisma.producto.findMany({
    where: { empresaId: companyId, deletedAt: null },
    orderBy: { nombre: 'asc' },
    select: {
      nombre: true,
      descripcion: true,
      concentracion: true,
      codigoBarras: true,
      registroSanitario: true,
      requiereReceta: true,
      esControlado: true,
      estado: true,
      categoria: { select: { nombre: true } },
      tipoComercial: { select: { nombre: true } },
      principioActivo: { select: { nombre: true } },
      principiosActivos: {
        where: { deletedAt: null },
        orderBy: { createdAt: 'asc' },
        select: { principioActivo: { select: { nombre: true } } },
      },
      laboratorio: { select: { nombre: true } },
      unidadMedida: { select: { nombre: true, simbolo: true } },
      presentacionesEmpaque: {
        where: { deletedAt: null },
        select: {
          esBase: true,
          permiteCompra: true,
          permiteVenta: true,
          presentacion: { select: { id: true, nombre: true } },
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
  })

  if (products.length > MAX_CENTRAL_IMPORT_PRODUCTS) {
    throw Object.assign(
      new Error(`La empresa tiene ${products.length} productos. La importación central admite hasta ${MAX_CENTRAL_IMPORT_PRODUCTS} por archivo.`),
      { statusCode: 400 },
    )
  }

  const productsWithTooManyPresentations = products.filter((product) => product.presentacionesEmpaque.length > 6)
  if (productsWithTooManyPresentations.length) {
    const names = productsWithTooManyPresentations.slice(0, 5).map((product) => product.nombre).join(', ')
    throw Object.assign(
      new Error(`Admin POS admite hasta 6 presentaciones por producto. Revisa: ${names}${productsWithTooManyPresentations.length > 5 ? ' y otros' : ''}.`),
      { statusCode: 400 },
    )
  }

  return {
    products: products.map((product, index) => {
      const base = product.presentacionesEmpaque.find((item) => item.esBase) ?? null
      const edges = buildPackagingEdges(product.conversionesEmpaque)
      const factors = base
        ? resolvePresentationFactors({
            basePresentationId: base.presentacion.id,
            presentationIds: product.presentacionesEmpaque.map((item) => item.presentacion.id),
            edges,
          })
        : new Map<string, number | null>()
      const activePrincipleNames = [...new Set([
        ...(product.principioActivo ? [product.principioActivo.nombre] : []),
        ...product.principiosActivos.map((item) => item.principioActivo.nombre),
      ])]

      return {
        row: index + 2,
        nombre: product.nombre,
        descripcion: product.descripcion ?? '',
        concentracion: product.concentracion ?? '',
        codigoBarras: product.codigoBarras ?? '',
        registroSanitario: product.registroSanitario ?? '',
        categoria: product.categoria.nombre,
        tipoComercial: product.tipoComercial?.nombre ?? '',
        principioActivo: activePrincipleNames.join(', '),
        laboratorio: product.laboratorio?.nombre ?? '',
        unidadBaseNombre: base?.presentacion.nombre ?? product.unidadMedida.nombre,
        unidadBaseSimbolo: product.unidadMedida.simbolo,
        requiereReceta: product.requiereReceta,
        esControlado: product.esControlado,
        activo: product.estado === 'ACTIVO',
        presentaciones: product.presentacionesEmpaque.map((item) => ({
          nombre: item.presentacion.nombre,
          factor: factors.get(item.presentacion.id) ?? (item.esBase ? 1 : 0),
          permiteCompra: item.permiteCompra,
          permiteVenta: item.permiteVenta,
        })),
      }
    }),
  }
}
