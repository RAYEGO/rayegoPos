import { z } from 'zod'

export const masterWorkbookCatalogs = [
  { key: 'categories', sheet: 'Categorias', label: 'Categorías', maxName: 120 },
  { key: 'laboratories', sheet: 'Laboratorios', label: 'Laboratorios', maxName: 150 },
  { key: 'commercialTypes', sheet: 'Tipos comerciales', label: 'Tipos comerciales', maxName: 120 },
  { key: 'activePrinciples', sheet: 'Principios activos', label: 'Principios activos', maxName: 150 },
  { key: 'presentations', sheet: 'Presentaciones', label: 'Presentaciones', maxName: 120 },
  { key: 'units', sheet: 'Unidades de medida', label: 'Unidades de medida', maxName: 80 },
] as const
export type MasterWorkbookKey = typeof masterWorkbookCatalogs[number]['key']
export const MAX_MASTER_WORKBOOK_ROWS = 5000
export const masterWorkbookRowSchema = z.object({
  catalog: z.enum(['categories', 'laboratories', 'commercialTypes', 'activePrinciples', 'presentations', 'units']),
  row: z.number().int().min(2).max(MAX_MASTER_WORKBOOK_ROWS + 1),
  name: z.string().max(300), code: z.string().max(100).default(''),
  description: z.string().max(500).default(''), state: z.string().max(30).default(''),
  symbol: z.string().max(100).default(''), country: z.string().max(150).default(''),
  parentCode: z.string().max(100).default(''), color: z.string().max(30).default(''),
  parentName: z.string().max(120).default(''),
  order: z.string().max(30).default(''),
})
export const masterWorkbookSchema = z.object({ rows: z.array(masterWorkbookRowSchema).min(1).max(MAX_MASTER_WORKBOOK_ROWS) })
export type MasterWorkbookRow = z.infer<typeof masterWorkbookRowSchema>
export type MasterWorkbookRecord = {
  id: string; codigo: string; nombre: string; descripcion: string | null; activo: boolean
  simbolo?: string; pais?: string | null; parentId?: string | null; color?: string | null; orden?: number
  deletedAt?: Date | string | null
}
export type MasterWorkbookSnapshot = Record<MasterWorkbookKey, MasterWorkbookRecord[]>
export type MasterWorkbookPreviewRow = MasterWorkbookRow & {
  status: 'create' | 'skip' | 'error'; message: string; active: boolean; resolvedCode: string
}
export type MasterWorkbookPreview = {
  rows: MasterWorkbookPreviewRow[]
  summary: { create: number; skip: number; error: number; total: number }
}
export function normalizeMasterWorkbookKey(value: string) {
  return value.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').toLowerCase()
}
export function masterWorkbookCode(value: string, length = 30) {
  return value.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, length) || 'MASTER'
}

export function previewMasterWorkbook(rows: MasterWorkbookRow[], snapshot: MasterWorkbookSnapshot): MasterWorkbookPreview {
  const result: MasterWorkbookPreviewRow[] = []
  for (const config of masterWorkbookCatalogs) {
    const existing = snapshot[config.key]
    const names = new Map(existing.map((item) => [normalizeMasterWorkbookKey(item.nombre), item]))
    const codes = new Set(existing.map((item) => item.codigo))
    const symbols = new Set(existing.map((item) => item.simbolo?.toLowerCase()).filter(Boolean))
    const localNames = new Set<string>()
    for (const input of rows.filter((row) => row.catalog === config.key)) {
      const row: MasterWorkbookPreviewRow = { ...input, name: input.name.trim(), code: input.code.trim(),
        description: input.description.trim(), symbol: input.symbol.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, ''),
        country: input.country.trim(), parentCode: input.parentCode.trim(), parentName: input.parentName.trim(), color: input.color.trim(),
        status: 'create', message: 'Listo para crear.', active: true, resolvedCode: '' }
      const key = normalizeMasterWorkbookKey(row.name)
      const fail = (message: string) => { row.status = 'error'; row.message = message }
      const maxCode = config.key === 'units' ? 20 : 30
      const state = normalizeMasterWorkbookKey(row.state)
      if (row.name.length < 2 || row.name.length > config.maxName) fail(`Nombre: entre 2 y ${config.maxName} caracteres.`)
      else if (row.description.length > 255) fail('Descripción: máximo 255 caracteres.')
      else if (localNames.has(key)) fail('Nombre repetido en la misma hoja.')
      else if (state && !['activo', 'inactivo', 'si', 'no', '1', '0', 'true', 'false'].includes(state)) fail('Estado inválido: usa ACTIVO o INACTIVO.')
      else if (config.key === 'units' && (!row.symbol || row.symbol.length > 20)) fail('Símbolo requerido: máximo 20 letras o números.')
      else if (config.key === 'laboratories' && row.country.length > 80) fail('País: máximo 80 caracteres.')
      else if (config.key === 'categories' && row.color && !/^#[0-9a-f]{6}$/i.test(row.color)) fail('Color inválido: usa #RRGGBB.')
      else if (config.key === 'categories' && row.order && (!/^\d+$/.test(row.order) || Number(row.order) > 2147483647)) fail('Orden: ingresa un entero mayor o igual a cero.')
      else {
        const matched = names.get(key)
        if (matched) {
          row.status = matched.deletedAt ? 'error' : 'skip'
          row.message = matched.deletedAt ? 'Coincide con un registro eliminado. Revisa el nombre antes de importar.' : 'Ya existe; se conserva sin cambios.'
          row.resolvedCode = matched.codigo
        } else if (config.key === 'units' && symbols.has(row.symbol)) fail('El símbolo ya pertenece a otra unidad.')
        else {
          const base = masterWorkbookCode(row.name, maxCode)
          let code = base
          let suffix = 2
          while (codes.has(code)) { const tail = `_${suffix++}`; code = base.slice(0, maxCode - tail.length) + tail }
          row.resolvedCode = code
          codes.add(code)
          if (config.key === 'units') symbols.add(row.symbol)
        }
      }
      row.active = !['inactivo', 'no', '0', 'false'].includes(state)
      localNames.add(key)
      result.push(row)
    }
  }
  const categories = result.filter((row) => row.catalog === 'categories' && row.status === 'create')
  const byName = new Map(snapshot.categories.filter((row) => !row.deletedAt).map((row) => [normalizeMasterWorkbookKey(row.nombre), row.codigo]))
  const aliases = new Map<string, Set<string>>()
  const addAlias = (alias: string, code: string) => {
    if (!alias) return
    const codes = aliases.get(alias) ?? new Set<string>()
    codes.add(code)
    aliases.set(alias, codes)
  }
  for (const row of snapshot.categories.filter((row) => !row.deletedAt)) addAlias(row.codigo, row.codigo)
  for (const row of result.filter((row) => row.catalog === 'categories' && row.status !== 'error')) {
    byName.set(normalizeMasterWorkbookKey(row.name), row.resolvedCode)
    addAlias(row.code, row.resolvedCode)
    addAlias(row.resolvedCode, row.resolvedCode)
  }
  for (const row of categories) {
    if (row.parentName) {
      const parent = byName.get(normalizeMasterWorkbookKey(row.parentName))
      if (!parent) { row.status = 'error'; row.message = 'Categoría padre inexistente. Inclúyela en esta hoja o corrige su nombre.' }
      else row.parentCode = parent
    } else if (row.parentCode) {
      const matches = aliases.get(row.parentCode)
      if (!matches || matches.size !== 1) { row.status = 'error'; row.message = 'Categoría padre inexistente o ambigua. Indícala por nombre.' }
      else row.parentCode = [...matches][0]
    }
  }
  const parents = new Map(categories.map((row) => [row.resolvedCode, row.parentCode]))
  const existingCategoryCodes = new Set(snapshot.categories.filter((row) => !row.deletedAt).map((row) => row.codigo))
  for (const row of categories) {
    if (row.status === 'error') continue
    let code = row.parentCode
    const visited = new Set([row.resolvedCode])
    while (code) {
      if (visited.has(code)) { row.status = 'error'; row.message = 'La jerarquía de categorías contiene un ciclo.'; break }
      visited.add(code)
      if (existingCategoryCodes.has(code)) break
      if (!parents.has(code)) { row.status = 'error'; row.message = 'Código padre inexistente. Incluye la categoría padre o corrige su código.'; break }
      code = parents.get(code) ?? ''
    }
  }
  return { rows: result, summary: {
    create: result.filter((row) => row.status === 'create').length,
    skip: result.filter((row) => row.status === 'skip').length,
    error: result.filter((row) => row.status === 'error').length, total: result.length,
  } }
}
