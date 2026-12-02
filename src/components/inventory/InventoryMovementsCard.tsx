import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, History, Loader2, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { SearchableSelect } from '@/components/ui/searchable-select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { inventoryService } from '@/services/inventoryService'
import { ApiError } from '@/services/apiClient'
import { useHandleUnauthorized } from '@/hooks/useHandleUnauthorized'
import type { InventoryMovementsFilters, InventoryMovementsResponse } from '@/types/inventory'

const types = [
  ['TODOS', 'Todos los tipos'], ['ENTRADA', 'Entrada'], ['SALIDA', 'Salida'], ['AJUSTE', 'Ajuste'],
  ['RESERVA', 'Reserva'], ['LIBERACION', 'Liberación'], ['TRANSFERENCIA', 'Transferencia'], ['INVENTARIO_INICIAL', 'Carga inicial'],
] as const
const initial = { search: '', from: '', to: '', productId: 'TODOS', userId: 'TODOS', type: 'TODOS' }
const date = (value: string | null) => value ? new Intl.DateTimeFormat('es-PE', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Lima' }).format(new Date(value)) : '—'
const quantity = (value: number) => new Intl.NumberFormat('es-PE', { maximumFractionDigits: 2 }).format(value)

export function InventoryMovementsCard({ accessToken, branchId, refreshKey }: { accessToken: string; branchId: string; refreshKey: number }) {
  const [draft, setDraft] = useState(initial)
  const [filters, setFilters] = useState(initial)
  const [page, setPage] = useState(1)
  const [revision, setRevision] = useState(0)
  const [data, setData] = useState<InventoryMovementsResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const handleUnauthorized = useHandleUnauthorized('InventoryMovementsCard')
  const set = (key: keyof typeof initial, value: string) => setDraft((current) => ({ ...current, [key]: value }))

  useEffect(() => {
    if (!accessToken) return
    let cancelled = false
    setLoading(true)
    setError('')
    const query: InventoryMovementsFilters = {
      branchId: branchId || undefined, page, pageSize: 25, search: filters.search.trim() || undefined,
      from: filters.from || undefined, to: filters.to || undefined,
      userId: filters.userId === 'TODOS' ? undefined : filters.userId,
      productId: filters.productId === 'TODOS' ? undefined : filters.productId,
      type: filters.type === 'TODOS' ? undefined : filters.type as InventoryMovementsFilters['type'],
    }
    void inventoryService.getMovements(accessToken, query).then((response) => {
      if (!cancelled) setData(response)
    }).catch(async (nextError: unknown) => {
      if (cancelled) return
      if (nextError instanceof ApiError && nextError.status === 401) await handleUnauthorized()
      setError(nextError instanceof Error ? nextError.message : 'No se pudo consultar el kardex.')
    }).finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [accessToken, branchId, filters, page, revision, refreshKey, handleUnauthorized])

  return <Card>
    <CardHeader className="border-b p-4">
      <CardTitle className="flex items-center gap-2"><History className="h-5 w-5 text-primary" />Kardex operativo</CardTitle>
      <CardDescription>Consulta el historial completo. Las fechas corresponden al día de operación de Perú.</CardDescription>
    </CardHeader>
    <CardContent className="space-y-4 p-4">
      <form className="space-y-3" onSubmit={(event) => {
        event.preventDefault()
        if (draft.from && draft.to && draft.from > draft.to) { setError('La fecha inicial no puede ser posterior a la final.'); return }
        setPage(1); setFilters({ ...draft }); setRevision((value) => value + 1)
      }}>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          <label className="space-y-1 text-sm"><span>Buscar</span><div className="relative"><Search className="absolute left-3 top-3.5 h-4 w-4 text-muted-foreground" /><Input className="h-11 pl-9" value={draft.search} maxLength={200} placeholder="Producto, SKU, lote o motivo" onChange={(event) => set('search', event.target.value)} /></div></label>
          <label className="space-y-1 text-sm"><span>Desde</span><Input className="h-11" type="date" value={draft.from} max={draft.to || undefined} onChange={(event) => set('from', event.target.value)} /></label>
          <label className="space-y-1 text-sm"><span>Hasta</span><Input className="h-11" type="date" value={draft.to} min={draft.from || undefined} onChange={(event) => set('to', event.target.value)} /></label>
          <div className="space-y-1 text-sm"><p>Producto</p><SearchableSelect className="min-h-11" value={draft.productId} onValueChange={(value) => set('productId', value || 'TODOS')} options={[{ value: 'TODOS', title: 'Todos los productos' }, ...(data?.options.products ?? []).map((item) => ({ value: item.id, title: item.name, subtitle: item.sku }))]} placeholder="Todos los productos" /></div>
          <div className="space-y-1 text-sm"><p>Responsable</p><SearchableSelect className="min-h-11" value={draft.userId} onValueChange={(value) => set('userId', value || 'TODOS')} options={[{ value: 'TODOS', title: 'Todos los responsables' }, ...(data?.options.users ?? []).map((item) => ({ value: item.id, title: item.name }))]} placeholder="Todos los responsables" /></div>
          <div className="space-y-1 text-sm"><p>Tipo de movimiento</p><Select value={draft.type} onValueChange={(value) => set('type', value)}><SelectTrigger className="h-11" aria-label="Tipo de movimiento"><SelectValue /></SelectTrigger><SelectContent>{types.map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent></Select></div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" className="min-h-11" disabled={loading}>{loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search />}Consultar</Button>
          <Button type="button" variant="outline" className="min-h-11" disabled={loading} onClick={() => { setDraft(initial); setFilters(initial); setPage(1); setRevision((value) => value + 1) }}>Limpiar filtros</Button>
          <span className="text-xs text-muted-foreground">Sin fechas, se consulta todo el historial.</span>
        </div>
      </form>
      {error ? <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">{error}</div> : null}
      {loading ? <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Consultando movimientos…</p> : null}
      {!loading && !error && !data?.movements.length ? <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">No hay movimientos con estos filtros.</div> : null}
      {data && !error ? <div aria-busy={loading} className={loading ? 'opacity-60' : ''}>
        <Table>
          <TableHeader><TableRow><TableHead>Fecha</TableHead><TableHead>Tipo</TableHead><TableHead>Producto / lote</TableHead><TableHead className="text-right">Cantidad</TableHead><TableHead className="text-right">Disponible después</TableHead><TableHead>Responsable / motivo</TableHead></TableRow></TableHeader>
          <TableBody>{data.movements.map((movement) => <TableRow key={movement.id}>
            <TableCell className="text-xs text-muted-foreground">{date(movement.createdAt)}</TableCell>
            <TableCell><Badge variant={movement.quantity < 0 ? 'warning' : 'info'}>{movement.origin === 'INVENTARIO_INICIAL' ? 'CARGA INICIAL' : movement.type.replaceAll('_', ' ')}</Badge></TableCell>
            <TableCell className="max-w-[260px] break-words"><p className="font-medium">{movement.productName}</p><p className="text-xs text-muted-foreground">{movement.sku} · Lote {movement.lotCode}</p><p className="text-xs text-muted-foreground">{movement.branchName}</p>{movement.reference ? <p className="mt-1 text-xs text-muted-foreground">{movement.reference}</p> : null}</TableCell>
            <TableCell className={`text-right font-semibold tabular-nums ${movement.quantity < 0 ? 'text-destructive' : 'text-emerald-700 dark:text-emerald-400'}`}>{movement.quantity > 0 ? '+' : ''}{quantity(movement.quantity)}</TableCell>
            <TableCell className="text-right tabular-nums">{quantity(movement.stockAfter)}</TableCell>
            <TableCell className="max-w-[240px] break-words"><p className="text-sm">{movement.actorName}</p>{movement.observations ? <p className="mt-1 text-xs text-muted-foreground">{movement.observations}</p> : null}</TableCell>
          </TableRow>)}</TableBody>
        </Table>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t pt-3 text-sm">
          <span className="text-muted-foreground">{data.pagination.total} movimientos · Página {data.pagination.page} de {data.pagination.pages}</span>
          <div className="flex gap-2"><Button variant="outline" disabled={loading || data.pagination.page <= 1} onClick={() => setPage(data.pagination.page - 1)}><ChevronLeft />Anterior</Button><Button variant="outline" disabled={loading || data.pagination.page >= data.pagination.pages} onClick={() => setPage(data.pagination.page + 1)}>Siguiente<ChevronRight /></Button></div>
        </div>
      </div> : null}
    </CardContent>
  </Card>
}
