import { useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, LoaderCircle, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { adminPosService } from '@/services/adminPosService'
import type { CentralCatalogBulkPreview } from '@/types/admin-pos'
import { downloadCentralCatalogTemplate, parseCentralCatalogWorkbook } from '@/utils/centralProductWorkbook'
import type { CentralCatalogImportProduct } from '@shared/centralProductWorkbook'

export function CentralCatalogBulkImport({ accessToken, onImported }: { accessToken: string; onImported: () => void }) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [applied, setApplied] = useState(false)
  const [fileName, setFileName] = useState('')
  const [products, setProducts] = useState<CentralCatalogImportProduct[]>([])
  const [preview, setPreview] = useState<CentralCatalogBulkPreview | null>(null)
  const [page, setPage] = useState(1)
  const pageSize = 50
  const pageCount = Math.max(1, Math.ceil((preview?.rows.length ?? 0) / pageSize))
  const currentPage = Math.min(page, pageCount)

  async function readFile(file: File) {
    setOpen(true)
    setBusy(true)
    setApplied(false)
    setFileName(file.name)
    setPreview(null)
    setProducts([])
    setPage(1)
    try {
      const parsed = await parseCentralCatalogWorkbook(file)
      const response = await adminPosService.previewCentralCatalogImport(accessToken, parsed)
      setProducts(parsed)
      setPreview(response)
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'No se pudo revisar el archivo Excel.')
      setOpen(false)
    } finally {
      setBusy(false)
    }
  }

  async function confirmImport() {
    if (!preview || preview.summary.create < 1 || preview.summary.error > 0 || busy || applied) return
    setBusy(true)
    try {
      const response = await adminPosService.importCentralCatalogProducts(accessToken, products)
      setPreview(response)
      if (!response.applied) {
        toast.error('El archivo cambió o tiene errores. No se guardó ningún producto; revisa el detalle.')
        return
      }
      setApplied(true)
      toast.success(`${response.summary.create} productos agregados; ${response.summary.skip} existentes omitidos.`)
      onImported()
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'No se pudo importar. No se confirmó ningún producto.')
    } finally {
      setBusy(false)
    }
  }

  const visibleRows = preview?.rows.slice((currentPage - 1) * pageSize, currentPage * pageSize) ?? []

  return <>
    <div className="flex flex-wrap gap-2">
      <Button type="button" variant="outline" onClick={downloadCentralCatalogTemplate} disabled={busy}><Download />Descargar plantilla Excel</Button>
      <Button type="button" onClick={() => inputRef.current?.click()} disabled={busy}><Upload />Cargar varios productos</Button>
    </div>
    <input ref={inputRef} type="file" accept=".xlsx" className="sr-only" aria-label="Archivo Excel del catálogo central" onChange={(event) => {
      const file = event.currentTarget.files?.[0]
      event.currentTarget.value = ''
      if (file) void readFile(file)
    }} />

    <Dialog open={open} onOpenChange={(value) => { if (!busy) setOpen(value) }}>
      <DialogContent className="flex max-h-[90dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-5xl" onInteractOutside={(event) => { if (busy) event.preventDefault() }}>
        <DialogHeader className="shrink-0 border-b p-5 pr-12">
          <DialogTitle className="flex items-center gap-2"><FileSpreadsheet className="h-5 w-5 text-primary" />{applied ? 'Carga masiva completada' : 'Revisar carga masiva'}</DialogTitle>
          <DialogDescription className="break-all">{fileName}</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5" aria-busy={busy}>
          {busy ? <p role="status" className="flex items-center gap-2 text-sm"><LoaderCircle className="h-4 w-4 animate-spin" />{preview ? 'Guardando el lote completo…' : 'Leyendo y validando el archivo…'}</p> : null}
          {preview ? <>
            <div className={`flex items-start gap-2 rounded-lg border p-3 text-sm ${applied ? 'border-emerald-500/40 bg-emerald-500/5' : preview.summary.error ? 'border-destructive/40 bg-destructive/5' : 'border-primary/30 bg-primary/5'}`}>
              {preview.summary.error ? <AlertTriangle className="h-5 w-5 shrink-0 text-destructive" /> : <CheckCircle2 className="h-5 w-5 shrink-0 text-primary" />}
              <p>{applied ? 'Los productos nuevos se guardaron. Los ya existentes se conservaron sin cambios.' : preview.summary.error ? 'Hay errores que debes corregir en Excel. No se guardará ningún producto mientras haya errores.' : 'Revisa los códigos asignados y el resumen. Los productos existentes se omitirán.'}</p>
            </div>
            <div className="grid gap-3 sm:grid-cols-4">
              <div className="rounded-lg border p-3"><p className="text-2xl font-semibold tabular-nums">{preview.summary.total}</p><p className="text-xs text-muted-foreground">Filas leídas</p></div>
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3"><p className="text-2xl font-semibold tabular-nums">{applied ? preview.summary.create : preview.summary.create}</p><p className="text-xs text-muted-foreground">{applied ? 'Productos agregados' : 'Productos nuevos'}</p></div>
              <div className="rounded-lg border p-3"><p className="text-2xl font-semibold tabular-nums">{preview.summary.skip}</p><p className="text-xs text-muted-foreground">Existentes omitidos</p></div>
              <div className="rounded-lg border border-destructive/30 p-3"><p className="text-2xl font-semibold tabular-nums">{preview.summary.error}</p><p className="text-xs text-muted-foreground">Errores</p></div>
            </div>
            <div className="overflow-x-auto rounded-lg border">
              <Table>
                <TableHeader><TableRow><TableHead>Fila Excel</TableHead><TableHead>Producto</TableHead><TableHead>Código asignado</TableHead><TableHead>Resultado</TableHead><TableHead>Detalle</TableHead></TableRow></TableHeader>
                <TableBody>{visibleRows.map((row) => <TableRow key={row.row}>
                  <TableCell className="tabular-nums">{row.row}</TableCell>
                  <TableCell className="min-w-48 font-medium">{row.nombre}{row.concentracion ? <span className="block text-xs text-muted-foreground">{row.concentracion}</span> : null}{row.laboratorio ? <span className="block text-xs text-muted-foreground">Laboratorio: {row.laboratorio}</span> : null}</TableCell>
                  <TableCell className="font-mono text-xs">{row.codigo || '—'}</TableCell>
                  <TableCell><Badge variant={row.status === 'error' ? 'destructive' : row.status === 'skip' ? 'outline' : applied ? 'success' : 'default'}>{row.status === 'error' ? 'Error' : row.status === 'skip' ? 'Omitido' : applied ? 'Agregado' : 'Nuevo'}</Badge></TableCell>
                  <TableCell className="min-w-56 text-sm text-muted-foreground">{applied && row.status === 'create' ? 'Guardado correctamente.' : row.message}</TableCell>
                </TableRow>)}</TableBody>
              </Table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span>Página {currentPage} de {pageCount}</span>
              <div className="flex gap-2"><Button type="button" variant="outline" disabled={busy || currentPage <= 1} onClick={() => setPage(currentPage - 1)}>Anterior</Button><Button type="button" variant="outline" disabled={busy || currentPage >= pageCount} onClick={() => setPage(currentPage + 1)}>Siguiente</Button></div>
            </div>
          </> : null}
        </div>
        <DialogFooter className="shrink-0 border-t p-4">
          <Button type="button" variant="outline" disabled={busy} onClick={() => setOpen(false)}>{applied ? 'Cerrar' : 'Cancelar'}</Button>
          {!applied ? <Button type="button" variant="success" disabled={busy || !preview?.summary.create || Boolean(preview.summary.error)} onClick={() => void confirmImport()}><Upload />Confirmar carga ({preview?.summary.create ?? 0})</Button> : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </>
}
