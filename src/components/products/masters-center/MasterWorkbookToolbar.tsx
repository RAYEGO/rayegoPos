import { useRef, useState } from 'react'
import { Download, Upload, FileSpreadsheet, MoreVertical, Loader2, CheckCircle2, AlertTriangle } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableHeader, TableHead, TableBody, TableRow, TableCell } from '@/components/ui/table'
import { productsService } from '@/services/productsService'
import { downloadMasterWorkbook, downloadMasterCsv, parseMasterWorkbook } from '@/utils/productMasterWorkbook'
import { masterWorkbookCatalogs, type MasterWorkbookKey, type MasterWorkbookRow, type MasterWorkbookPreview } from '@shared/productMasterWorkbook'

export function MasterWorkbookToolbar({ accessToken, canManage, onImported }: {
  accessToken: string; canManage: boolean; onImported: () => void
}) {
  const excelInput = useRef<HTMLInputElement>(null)
  const csvInput = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState(false)
  const [csvOpen, setCsvOpen] = useState(false)
  const [csvCatalog, setCsvCatalog] = useState<MasterWorkbookKey>('categories')
  const [fileName, setFileName] = useState('')
  const [rows, setRows] = useState<MasterWorkbookRow[]>([])
  const [preview, setPreview] = useState<MasterWorkbookPreview | null>(null)
  const [applied, setApplied] = useState(false)
  const [onlyErrors, setOnlyErrors] = useState(false)
  const [page, setPage] = useState(1)
  const filtered = preview?.rows.filter((row) => !onlyErrors || row.status === 'error') ?? []
  const pageCount = Math.max(1, Math.ceil(filtered.length / 50))
  const currentPage = Math.min(page, pageCount)

  async function exportData(key?: MasterWorkbookKey) {
    setBusy(true)
    try {
      const data = await productsService.getMasterWorkbook(accessToken)
      if (key) downloadMasterCsv(key, data.catalogs)
      else downloadMasterWorkbook(data.catalogs)
      toast.success('Exportación preparada con los datos actuales.')
    } catch (error) { toast.error(error instanceof Error ? error.message : 'No se pudo exportar.') }
    finally { setBusy(false) }
  }

  async function readFile(file: File, key?: MasterWorkbookKey) {
    setBusy(true)
    setCsvOpen(false)
    setFileName(file.name)
    setPreview(null)
    setRows([])
    setApplied(false)
    setOnlyErrors(false)
    setPage(1)
    setOpen(true)
    try {
      const parsed = await parseMasterWorkbook(file, key)
      const response = await productsService.previewMasterWorkbook(accessToken, parsed)
      setRows(parsed)
      setPreview(response)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo leer el archivo.')
      setOpen(false)
    } finally { setBusy(false) }
  }

  async function confirm() {
    if (busy || !canManage || !preview || preview.summary.error || !preview.summary.create || applied) return
    setBusy(true)
    try {
      const response = await productsService.importMasterWorkbook(accessToken, rows)
      setPreview(response)
      if (!response.applied) { toast.error('El archivo necesita correcciones. No se guardó ningún registro.'); return }
      setApplied(true)
      toast.success(`${response.summary.create} registros importados; ${response.summary.skip} existentes omitidos.`)
      onImported()
    } catch (error) { toast.error(error instanceof Error ? error.message : 'No se pudo importar. Vuelve a revisar el archivo.') }
    finally { setBusy(false) }
  }

  return <>
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="outline" className="min-h-11" disabled={busy} onClick={() => downloadMasterWorkbook()}><Download />Descargar plantilla</Button>
      <Button className="min-h-11" disabled={busy || !canManage} onClick={() => excelInput.current?.click()}><Upload />Importar Excel</Button>
      <Button variant="outline" className="min-h-11" disabled={busy} onClick={() => void exportData()}><FileSpreadsheet />Exportar maestros</Button>
      <Button variant="outline" className="min-h-11" disabled={busy} onClick={() => setCsvOpen(true)}><MoreVertical />Opciones CSV</Button>
    </div>
    <input ref={excelInput} type="file" accept=".xlsx" className="sr-only" aria-label="Archivo Excel de maestros" onChange={(event) => {
      const file = event.target.files?.[0]; event.target.value = ''; if (file) void readFile(file)
    }} />
    <input ref={csvInput} type="file" accept=".csv" className="sr-only" aria-label="Archivo CSV de un maestro" onChange={(event) => {
      const file = event.target.files?.[0]; event.target.value = ''; if (file) void readFile(file, csvCatalog)
    }} />

    <Dialog open={csvOpen} onOpenChange={(value) => { if (!busy) setCsvOpen(value) }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader><DialogTitle>CSV por maestro</DialogTitle><DialogDescription>Para un solo catálogo. Los códigos se generan automáticamente; en las exportaciones son informativos y no deben modificarse.</DialogDescription></DialogHeader>
        <Select value={csvCatalog} onValueChange={(value) => setCsvCatalog(value as MasterWorkbookKey)} disabled={busy}>
          <SelectTrigger aria-label="Maestro para CSV"><SelectValue /></SelectTrigger>
          <SelectContent>{masterWorkbookCatalogs.map((item) => <SelectItem key={item.key} value={item.key}>{item.label}</SelectItem>)}</SelectContent>
        </Select>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" disabled={busy} onClick={() => downloadMasterCsv(csvCatalog)}><Download />Plantilla CSV</Button>
          <Button disabled={busy || !canManage} onClick={() => csvInput.current?.click()}><Upload />Importar CSV</Button>
          <Button variant="outline" disabled={busy} onClick={() => void exportData(csvCatalog)}><FileSpreadsheet />Exportar CSV</Button>
        </div>
      </DialogContent>
    </Dialog>

    <Dialog open={open} onOpenChange={(value) => { if (!busy) setOpen(value) }}>
      <DialogContent className="flex max-h-[90dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-5xl" onInteractOutside={(event) => { if (busy) event.preventDefault() }}>
        <DialogHeader className="shrink-0 border-b p-5 pr-12">
          <DialogTitle className="flex items-center gap-2"><FileSpreadsheet className="h-5 w-5 text-primary" />{applied ? 'Importación completada' : 'Revisar importación'}</DialogTitle>
          <DialogDescription className="break-all">{fileName}</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5" aria-busy={busy}>
          {busy ? <p role="status" className="flex items-center gap-2 text-sm"><Loader2 className="h-4 w-4 animate-spin" />{preview ? 'Guardando todos los maestros…' : 'Leyendo y validando el archivo…'}</p> : null}
          {preview ? <>
            <div className={`flex items-start gap-2 rounded-lg border p-3 text-sm ${applied ? 'border-emerald-500/40 bg-emerald-500/5' : preview.summary.error ? 'border-destructive/40 bg-destructive/5' : 'border-primary/30 bg-primary/5'}`}>
              {preview.summary.error ? <AlertTriangle className="h-5 w-5 shrink-0 text-destructive" /> : <CheckCircle2 className="h-5 w-5 shrink-0 text-primary" />}
              <p>{applied ? 'Los registros nuevos se guardaron. Los existentes se conservaron sin cambios.' : preview.summary.error ? 'Corrige los errores y vuelve a subir el archivo. No se ha guardado nada.' : 'Revisa el resumen antes de confirmar. Los registros existentes se omiten.'}</p>
            </div>
            <Table>
              <TableHeader><TableRow><TableHead>Hoja</TableHead><TableHead className="text-right">{applied ? 'Importados' : 'Nuevos'}</TableHead><TableHead className="text-right">Existentes</TableHead><TableHead className="text-right">Errores</TableHead></TableRow></TableHeader>
              <TableBody>{masterWorkbookCatalogs.map((catalog) => {
                const items = preview.rows.filter((row) => row.catalog === catalog.key)
                return <TableRow key={catalog.key}><TableCell>{catalog.label}</TableCell><TableCell className="text-right tabular-nums">{items.filter((row) => row.status === 'create').length}</TableCell><TableCell className="text-right tabular-nums">{items.filter((row) => row.status === 'skip').length}</TableCell><TableCell className="text-right tabular-nums">{items.filter((row) => row.status === 'error').length}</TableCell></TableRow>
              })}</TableBody>
            </Table>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium">Detalle · {preview.summary.total} registros</p>
              <Button variant="outline" aria-pressed={onlyErrors} disabled={busy} onClick={() => { setOnlyErrors(!onlyErrors); setPage(1) }}>{onlyErrors ? 'Ver todos' : `Solo errores (${preview.summary.error})`}</Button>
            </div>
            <Table>
              <TableHeader><TableRow><TableHead>Hoja / fila</TableHead><TableHead>Nombre / código</TableHead><TableHead>Estado</TableHead><TableHead>Detalle</TableHead></TableRow></TableHeader>
              <TableBody>{filtered.slice((currentPage - 1) * 50, currentPage * 50).map((row) => <TableRow key={`${row.catalog}-${row.row}`}>
                <TableCell className="text-xs">{masterWorkbookCatalogs.find((item) => item.key === row.catalog)?.label}<span className="block text-muted-foreground">Fila {row.row}</span></TableCell>
                <TableCell className="max-w-[260px] break-words font-medium">{row.name || 'Sin nombre'}<span className="block text-xs text-muted-foreground">{row.resolvedCode || row.code || 'Sin código'}</span></TableCell>
                <TableCell><Badge variant={row.status === 'error' ? 'destructive' : row.status === 'skip' ? 'outline' : 'success'}>{row.status === 'error' ? 'Error' : row.status === 'skip' ? 'Omitir' : applied ? 'Importado' : 'Nuevo'}</Badge></TableCell>
                <TableCell className="max-w-[300px] text-sm text-muted-foreground">{applied && row.status === 'create' ? 'Guardado correctamente.' : row.message}</TableCell>
              </TableRow>)}</TableBody>
            </Table>
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span>Página {currentPage} de {pageCount}</span><div className="flex gap-2"><Button variant="outline" disabled={busy || currentPage <= 1} onClick={() => setPage(currentPage - 1)}>Anterior</Button><Button variant="outline" disabled={busy || currentPage >= pageCount} onClick={() => setPage(currentPage + 1)}>Siguiente</Button></div>
            </div>
          </> : null}
        </div>
        <DialogFooter className="shrink-0 border-t p-4">
          <Button variant="outline" disabled={busy} onClick={() => setOpen(false)}>{applied ? 'Cerrar' : 'Cancelar'}</Button>
          {!applied ? <Button variant="success" disabled={busy || !canManage || !preview?.summary.create || Boolean(preview.summary.error)} onClick={() => void confirm()}><Upload />Confirmar importación ({preview?.summary.create ?? 0})</Button> : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </>
}
