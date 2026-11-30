import * as XLSX from 'xlsx'
import {
  masterWorkbookCatalogs, MAX_MASTER_WORKBOOK_ROWS, masterWorkbookSchema, normalizeMasterWorkbookKey,
  type MasterWorkbookKey, type MasterWorkbookRow, type MasterWorkbookSnapshot,
} from '@shared/productMasterWorkbook'

export function masterWorkbookColumns(key: MasterWorkbookKey, includeCode = false) {
  return [...(includeCode ? ['Codigo'] : []), 'Nombre', 'Descripcion', 'Estado',
    ...(key === 'units' ? ['Simbolo'] : []), ...(key === 'laboratories' ? ['Pais'] : []),
    ...(key === 'categories' ? ['Categoria padre', 'Color', 'Orden'] : []),
  ]
}

function dataSheet(key: MasterWorkbookKey, snapshot?: MasterWorkbookSnapshot) {
  const headers = masterWorkbookColumns(key, Boolean(snapshot))
  const categories = new Map(snapshot?.categories.map((row) => [row.id, row.nombre]) ?? [])
  const data = (snapshot?.[key] ?? []).filter((row) => !row.deletedAt).map((row) => [
    ...(snapshot ? [row.codigo] : []), row.nombre, row.descripcion ?? '', row.activo ? 'ACTIVO' : 'INACTIVO',
    ...(key === 'units' ? [row.simbolo ?? ''] : []), ...(key === 'laboratories' ? [row.pais ?? ''] : []),
    ...(key === 'categories' ? [row.parentId ? categories.get(row.parentId) ?? '' : '', row.color ?? '', row.orden ?? 0] : []),
  ])
  const sheet = XLSX.utils.aoa_to_sheet([headers, ...data])
  if (snapshot) sheet.A1.c = [{ a: 'Rayego POS', t: 'Código generado por el sistema. No modificar. Al importar, los códigos de registros nuevos se generan automáticamente.' }]
  sheet['!cols'] = headers.map((header) => ({ wch: header === 'Descripcion' ? 50 : header === 'Nombre' ? 35 : 20 }))
  sheet['!autofilter'] = { ref: sheet['!ref']! }
  return sheet
}

export function buildMasterWorkbook(snapshot?: MasterWorkbookSnapshot) {
  const book = XLSX.utils.book_new()
  const instructions = [
    ['RAYEGO POS — MAESTROS'],
    ['Completa solo las hojas que necesites. No cambies sus nombres ni encabezados.'],
    ['Nombre es obligatorio. En Unidades de medida también es obligatorio Simbolo.'],
    ['Los códigos se generan automáticamente. La plantilla no incluye la columna Codigo.'],
    ['En la exportación, Codigo es informativo: no modificar. No asigna códigos a registros nuevos al importar.'],
    ['Estado: ACTIVO o INACTIVO. Vacío equivale a ACTIVO.'],
    ['Los registros existentes se omiten por nombre; no se actualizan ni reactivan.'],
    ['No incluyas fórmulas. Máximo 5.000 filas de datos entre todas las hojas.'],
    ['Categorias: Categoria padre es opcional. Escribe su nombre; debe existir o incluirse en esta hoja.'],
    ['Categorias: Color opcional en formato #RRGGBB; Orden opcional como entero no negativo.'],
    ['La exportación conserva códigos, estados y datos opcionales para volver a importar.'],
    ['Solo se guarda después de revisar y confirmar. Un error impide guardar todo el lote.'],
  ]
  const help = XLSX.utils.aoa_to_sheet(instructions)
  help['!cols'] = [{ wch: 110 }]
  XLSX.utils.book_append_sheet(book, help, 'Instrucciones')
  for (const catalog of masterWorkbookCatalogs) XLSX.utils.book_append_sheet(book, dataSheet(catalog.key, snapshot), catalog.sheet)
  return book
}

export function downloadMasterWorkbook(snapshot?: MasterWorkbookSnapshot) {
  XLSX.writeFile(buildMasterWorkbook(snapshot), snapshot ? 'rayego-maestros.xlsx' : 'rayego-plantilla-maestros.xlsx')
}

export function downloadMasterCsv(key: MasterWorkbookKey, snapshot?: MasterWorkbookSnapshot) {
  const sheet = dataSheet(key, snapshot)
  // CSV is opened directly by spreadsheet apps: prevent user text from becoming formulas.
  for (const [address, cell] of Object.entries(sheet)) {
    if (address.startsWith('!') || !cell || typeof cell !== 'object' || !('v' in cell)) continue
    if (typeof cell.v === 'string' && /^[\s]*[=+\-@]/.test(cell.v)) cell.v = `'${cell.v}`
  }
  const blob = new Blob(['\uFEFF', XLSX.utils.sheet_to_csv(sheet)], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `rayego-${key}${snapshot ? '' : '-plantilla'}.csv`
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export async function parseMasterWorkbook(file: Pick<File, 'name' | 'size' | 'arrayBuffer'>, csvCatalog?: MasterWorkbookKey): Promise<MasterWorkbookRow[]> {
  if (file.size > 10 * 1024 * 1024) throw new Error('El archivo supera el máximo de 10 MB.')
  const extension = file.name.split('.').pop()?.toLowerCase()
  if (extension !== (csvCatalog ? 'csv' : 'xlsx')) throw new Error(csvCatalog ? 'Selecciona un archivo CSV.' : 'Selecciona un archivo Excel .xlsx.')
  const book = XLSX.read(await file.arrayBuffer(), { type: 'array', raw: true, cellFormula: true, sheetRows: MAX_MASTER_WORKBOOK_ROWS + 2 })
  const rows: MasterWorkbookRow[] = []
  const seen = new Set<string>()
  for (const name of book.SheetNames) {
    if (normalizeMasterWorkbookKey(name) === 'instrucciones') continue
    const sheet = book.Sheets[name]
    const grid = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '', blankrows: true, raw: false })
    if (!grid.some((row) => row.some((cell) => String(cell).trim()))) continue
    const catalog = masterWorkbookCatalogs.find((item) => csvCatalog ? item.key === csvCatalog : normalizeMasterWorkbookKey(item.sheet) === normalizeMasterWorkbookKey(name))
    if (!catalog) throw new Error(`Hoja desconocida: ${name}. Usa los nombres de la plantilla.`)
    if (seen.has(catalog.key)) throw new Error(`Hay más de una hoja para ${catalog.label}.`)
    seen.add(catalog.key)
    const ref = sheet['!fullref'] ?? sheet['!ref']
    if (ref && (XLSX.utils.decode_range(ref).s.r !== 0 || XLSX.utils.decode_range(ref).s.c !== 0)) throw new Error(`${name}: los encabezados deben comenzar en A1.`)
    if (ref && XLSX.utils.decode_range(ref).e.r > MAX_MASTER_WORKBOOK_ROWS) throw new Error(`La hoja ${name} supera el máximo de filas.`)
    const headers = (grid[0] ?? []).map((cell) => normalizeMasterWorkbookKey(String(cell)))
    const allowed = [...masterWorkbookColumns(catalog.key, true), ...(catalog.key === 'categories' ? ['Codigo padre'] : [])].map(normalizeMasterWorkbookKey)
    const nonemptyHeaders = headers.filter(Boolean)
    if (!headers.includes('nombre') || (catalog.key === 'units' && !headers.includes('simbolo'))) throw new Error(`${name}: faltan Nombre o Simbolo. Usa la plantilla.`)
    if (new Set(nonemptyHeaders).size !== nonemptyHeaders.length || nonemptyHeaders.some((header) => !allowed.includes(header))) throw new Error(`${name}: hay columnas repetidas o desconocidas. Usa la plantilla.`)
    for (const [index, values] of grid.entries()) {
      if (index === 0 || values.every((value) => !String(value).trim())) continue
      if (values.some((value, column) => String(value).trim() && !headers[column])) throw new Error(`${name}, fila ${index + 1}: hay datos sin encabezado.`)
      for (let column = 0; column < values.length; column++) {
        if (sheet[XLSX.utils.encode_cell({ r: index, c: column })]?.f) throw new Error(`${name}, fila ${index + 1}: reemplaza las fórmulas por valores.`)
      }
      const get = (header: string) => { const column = headers.indexOf(header); return column < 0 ? '' : String(values[column] ?? '').trim() }
      rows.push({ catalog: catalog.key, row: index + 1, name: get('nombre'), code: get('codigo'), description: get('descripcion'), state: get('estado'),
        symbol: get('simbolo'), country: get('pais'), parentCode: get('codigo padre'), parentName: get('categoria padre'), color: get('color'), order: get('orden') })
      if (rows.length > MAX_MASTER_WORKBOOK_ROWS) throw new Error('El archivo supera las 5.000 filas de datos.')
    }
  }
  if (!rows.length) throw new Error('El archivo no contiene registros. Completa al menos una hoja.')
  const parsed = masterWorkbookSchema.safeParse({ rows })
  if (!parsed.success) throw new Error('Hay celdas demasiado largas o filas inválidas. Revisa el archivo y vuelve a subirlo.')
  return parsed.data.rows
}
