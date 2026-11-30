import * as XLSX from 'xlsx'
import {
  centralCatalogImportSchema,
  centralCatalogWorkbookHeaders,
  MAX_CENTRAL_CATALOG_IMPORT_ROWS,
  normalizeCatalogWorkbookHeader,
  type CentralCatalogImportProduct,
} from '@shared/centralProductWorkbook'

const sheetName = 'Productos'

export function downloadCentralCatalogTemplate() {
  const workbook = XLSX.utils.book_new()
  const instructions = [
    ['RAYEGO POS — CARGA MASIVA DEL CATÁLOGO CENTRAL'],
    ['Una fila representa un producto. Completa las presentaciones en la misma fila; hay espacio para hasta seis.'],
    ['No se asignan precios, stock, lotes ni vencimientos. Los códigos centrales se generan al importar.'],
    ['Obligatorios: Nombre, Categoría, Tipo comercial, Principio activo, Unidad base y Símbolo unidad base.'],
    ['Cada producto debe incluir una presentación con equivalencia 1 (unidad base), al menos una presentación de compra y una de venta.'],
    ['La equivalencia indica cuántas unidades base contiene la presentación. Ejemplo: Caja=100, Blíster=10, Cápsula=1.'],
    ['Para Requiere receta, Controlado, Publicado, Compra y Venta usa SI o NO. Publicado vacío equivale a SI; las demás opciones vacías equivalen a NO.'],
    ['Para campos no aplicables deja las celdas vacías. No cambies el nombre ni el orden de las columnas.'],
    ['No incluyas fórmulas. Máximo 2,000 productos por archivo y 10 MB.'],
    ['Se mostrará una vista previa. Si hay errores, no se guardará ningún producto del lote.'],
  ]
  const helpSheet = XLSX.utils.aoa_to_sheet(instructions)
  helpSheet['!cols'] = [{ wch: 110 }]
  const productSheet = XLSX.utils.aoa_to_sheet([centralCatalogWorkbookHeaders as unknown as string[]])
  productSheet['!cols'] = centralCatalogWorkbookHeaders.map((header) => ({ wch: header.startsWith('Presentacion') ? 22 : header.startsWith('Equivalencia') ? 14 : 24 }))
  productSheet['!autofilter'] = { ref: `A1:${XLSX.utils.encode_col(centralCatalogWorkbookHeaders.length - 1)}1` }
  XLSX.utils.book_append_sheet(workbook, helpSheet, 'Instrucciones')
  XLSX.utils.book_append_sheet(workbook, productSheet, sheetName)
  XLSX.writeFile(workbook, 'rayego-plantilla-catalogo-productos.xlsx')
}

export function downloadCompanyCatalogForAdminPos(products: CentralCatalogImportProduct[]) {
  const workbook = XLSX.utils.book_new()
  const instructions = [
    ['RAYEGO POS — EXPORTACIÓN DEL CATÁLOGO DE LA EMPRESA'],
    ['Este archivo se preparó para importarlo en el catálogo central de Admin POS.'],
    ['Exporta solo datos del producto y sus presentaciones. No incluye precios, costos, stock, lotes ni vencimientos.'],
    ['Los códigos centrales se generan al importar. Revisa la vista previa de Admin POS antes de confirmar.'],
    ['Si una equivalencia aparece vacía, completa ese dato antes de importar.'],
  ]
  const helpSheet = XLSX.utils.aoa_to_sheet(instructions)
  helpSheet['!cols'] = [{ wch: 110 }]

  const rows = products.map((product) => {
    const values: unknown[] = [
      product.nombre,
      product.concentracion,
      product.descripcion,
      product.codigoBarras,
      product.registroSanitario,
      product.categoria,
      product.tipoComercial,
      product.principioActivo,
      product.laboratorio,
      product.unidadBaseNombre,
      product.unidadBaseSimbolo,
      product.requiereReceta ? 'SI' : 'NO',
      product.esControlado ? 'SI' : 'NO',
      product.activo ? 'SI' : 'NO',
    ]
    for (let slot = 0; slot < 6; slot += 1) {
      const presentation = product.presentaciones[slot]
      values.push(
        presentation?.nombre ?? '',
        presentation?.factor || '',
        presentation ? (presentation.permiteCompra ? 'SI' : 'NO') : '',
        presentation ? (presentation.permiteVenta ? 'SI' : 'NO') : '',
      )
    }
    return values
  })
  const productSheet = XLSX.utils.aoa_to_sheet([
    centralCatalogWorkbookHeaders as unknown as string[],
    ...rows,
  ])
  productSheet['!cols'] = centralCatalogWorkbookHeaders.map((header) => ({ wch: header.startsWith('Presentacion') ? 22 : header.startsWith('Equivalencia') ? 14 : 24 }))
  productSheet['!autofilter'] = { ref: `A1:${XLSX.utils.encode_col(centralCatalogWorkbookHeaders.length - 1)}${Math.max(1, rows.length + 1)}` }
  XLSX.utils.book_append_sheet(workbook, helpSheet, 'Instrucciones')
  XLSX.utils.book_append_sheet(workbook, productSheet, sheetName)
  XLSX.writeFile(workbook, 'rayego-productos-empresa-para-catalogo-central.xlsx')
}

function parseFlag(value: unknown, label: string, row: number, defaultValue = false): boolean {
  const clean = String(value ?? '').trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  if (!clean) return defaultValue
  if (['si', 's', 'yes', 'y', '1', 'true', 'activo'].includes(clean)) return true
  if (['no', 'n', '0', 'false', 'inactivo'].includes(clean)) return false
  throw new Error(`Fila ${row}: ${label} debe ser SI o NO.`)
}

export async function parseCentralCatalogWorkbook(file: Pick<File, 'name' | 'size' | 'arrayBuffer'>): Promise<CentralCatalogImportProduct[]> {
  if (file.size > 10 * 1024 * 1024) throw new Error('El archivo supera el máximo de 10 MB.')
  if (file.name.split('.').pop()?.toLowerCase() !== 'xlsx') throw new Error('Selecciona un archivo Excel .xlsx.')
  const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array', raw: true, cellFormula: true, sheetRows: MAX_CENTRAL_CATALOG_IMPORT_ROWS + 2 })
  const productsSheetName = workbook.SheetNames.find((name) => normalizeCatalogWorkbookHeader(name) === 'productos')
  if (!productsSheetName) throw new Error('Falta la hoja Productos. Descarga y usa la plantilla del catálogo.')
  const sheet = workbook.Sheets[productsSheetName]
  const grid = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '', blankrows: true, raw: false })
  const range = sheet['!fullref'] ?? sheet['!ref']
  if (range && XLSX.utils.decode_range(range).s.r !== 0) throw new Error('Los encabezados de Productos deben comenzar en la fila 1.')
  if (range && XLSX.utils.decode_range(range).e.r > MAX_CENTRAL_CATALOG_IMPORT_ROWS) throw new Error('La hoja supera el máximo de 2,000 productos.')
  const headers = (grid[0] ?? []).map((value) => normalizeCatalogWorkbookHeader(String(value)))
  const expected = centralCatalogWorkbookHeaders.map(normalizeCatalogWorkbookHeader)
  if (new Set(headers.filter(Boolean)).size !== headers.filter(Boolean).length || headers.length < expected.length || expected.some((header) => !headers.includes(header)) || headers.some((header) => header && !expected.includes(header))) {
    throw new Error('La hoja Productos tiene columnas faltantes, repetidas o desconocidas. Descarga y usa la plantilla actual.')
  }
  const products: CentralCatalogImportProduct[] = []
  for (const [index, values] of grid.entries()) {
    if (index === 0 || values.every((value) => !String(value).trim())) continue
    const excelRow = index + 1
    for (let column = 0; column < values.length; column++) {
      if (sheet[XLSX.utils.encode_cell({ r: index, c: column })]?.f) throw new Error(`Fila ${excelRow}: reemplaza las fórmulas por valores.`)
      if (String(values[column] ?? '').trim() && !headers[column]) throw new Error(`Fila ${excelRow}: hay datos sin encabezado.`)
    }
    const get = (label: string) => {
      const column = headers.indexOf(normalizeCatalogWorkbookHeader(label))
      return column < 0 ? '' : String(values[column] ?? '').trim()
    }
    const presentaciones = Array.from({ length: 6 }, (_, slot) => {
      const number = slot + 1
      const nombre = get(`Presentacion ${number}`)
      const factorText = get(`Equivalencia ${number}`)
      const compra = get(`Compra ${number}`)
      const venta = get(`Venta ${number}`)
      if (!nombre && !factorText && !compra && !venta) return null
      if (!nombre) throw new Error(`Fila ${excelRow}: falta el nombre de la presentación ${number}.`)
      const factor = Number(factorText)
      if (!factorText || !Number.isInteger(factor) || factor < 1) throw new Error(`Fila ${excelRow}: la equivalencia ${number} debe ser un entero positivo.`)
      return { nombre, factor, permiteCompra: parseFlag(compra, `Compra ${number}`, excelRow), permiteVenta: parseFlag(venta, `Venta ${number}`, excelRow) }
    }).filter((item): item is NonNullable<typeof item> => item !== null)
    const parsed = centralCatalogImportSchema.shape.products.element.safeParse({
      row: excelRow,
      nombre: get('Nombre'),
      concentracion: get('Concentracion'),
      descripcion: get('Descripcion'),
      codigoBarras: get('Codigo de barras'),
      registroSanitario: get('Registro sanitario'),
      categoria: get('Categoria'),
      tipoComercial: get('Tipo comercial'),
      principioActivo: get('Principio activo'),
      laboratorio: get('Laboratorio'),
      unidadBaseNombre: get('Unidad base'),
      unidadBaseSimbolo: get('Simbolo unidad base'),
      requiereReceta: parseFlag(get('Requiere receta'), 'Requiere receta', excelRow),
      esControlado: parseFlag(get('Controlado'), 'Controlado', excelRow),
      activo: parseFlag(get('Publicado'), 'Publicado', excelRow, true),
      presentaciones,
    })
    if (!parsed.success) throw new Error(`Fila ${excelRow}: revisa los campos obligatorios y sus longitudes.`)
    products.push(parsed.data)
    if (products.length > MAX_CENTRAL_CATALOG_IMPORT_ROWS) throw new Error('El archivo supera el máximo de 2,000 productos.')
  }
  if (!products.length) throw new Error('La hoja Productos no contiene registros.')
  return products
}
