import { z } from 'zod'

export const MAX_CENTRAL_CATALOG_IMPORT_ROWS = 2000
export const CENTRAL_CATALOG_PRESENTATION_SLOTS = 6

export const centralCatalogImportProductSchema = z.object({
  row: z.number().int().min(2).max(MAX_CENTRAL_CATALOG_IMPORT_ROWS + 1),
  nombre: z.string().trim().min(3).max(180),
  descripcion: z.string().max(500).default(''),
  concentracion: z.string().max(120).default(''),
  codigoBarras: z.string().max(50).default(''),
  registroSanitario: z.string().max(100).default(''),
  categoria: z.string().trim().min(2).max(120),
  tipoComercial: z.string().trim().min(2).max(120),
  principioActivo: z.string().trim().min(2).max(150),
  laboratorio: z.string().max(150).default(''),
  unidadBaseNombre: z.string().trim().min(1).max(80),
  unidadBaseSimbolo: z.string().trim().min(1).max(20),
  requiereReceta: z.boolean(),
  esControlado: z.boolean(),
  activo: z.boolean(),
  presentaciones: z.array(z.object({
    nombre: z.string().trim().min(1).max(120),
    factor: z.number().int().positive(),
    permiteCompra: z.boolean(),
    permiteVenta: z.boolean(),
  }).strict()).min(1).max(CENTRAL_CATALOG_PRESENTATION_SLOTS),
}).strict()

export const centralCatalogImportSchema = z.object({ products: z.array(centralCatalogImportProductSchema).min(1).max(MAX_CENTRAL_CATALOG_IMPORT_ROWS) }).strict()
export type CentralCatalogImportProduct = z.infer<typeof centralCatalogImportProductSchema>

export const centralCatalogWorkbookHeaders = [
  'Nombre', 'Concentracion', 'Descripcion', 'Codigo de barras', 'Registro sanitario', 'Categoria', 'Tipo comercial',
  'Principio activo', 'Laboratorio', 'Unidad base', 'Simbolo unidad base', 'Requiere receta', 'Controlado', 'Publicado',
  ...Array.from({ length: CENTRAL_CATALOG_PRESENTATION_SLOTS }, (_, index) => [`Presentacion ${index + 1}`, `Equivalencia ${index + 1}`, `Compra ${index + 1}`, `Venta ${index + 1}`]).flat(),
] as const

export function normalizeCatalogWorkbookHeader(value: string) {
  return value.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').toLowerCase()
}
