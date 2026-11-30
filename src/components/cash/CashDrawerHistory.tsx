import { useEffect, useState } from 'react'
import { RefreshCw, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { useAuth } from '@/hooks/useAuth'
import { useHandleUnauthorized } from '@/hooks/useHandleUnauthorized'
import { cashierService } from '@/services/cashierService'
import { ApiError } from '@/services/apiClient'
import type { CashHistoryResponse } from '@/types/cashier'
import { BranchBadge } from './BranchBadge'

const money = (amount: number) => new Intl.NumberFormat('es-PE', { style: 'currency', currency: 'PEN' }).format(amount)
const dateTime = (value: string) => new Date(value).toLocaleString('es-PE', { timeZone: 'America/Lima', dateStyle: 'short', timeStyle: 'short' })

export function CashDrawerHistory({ branches, isAdmin }: { branches: Array<{ id: string; nombre: string }>; isAdmin: boolean }) {
  const { session } = useAuth()
  const token = session?.accessToken ?? ''
  const unauthorized = useHandleUnauthorized('Historial de cajas')
  const [search, setSearch] = useState('')
  const [branchId, setBranchId] = useState('ALL')
  const [registerId, setRegisterId] = useState('ALL')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [page, setPage] = useState(1)
  const [refresh, setRefresh] = useState(0)
  const [data, setData] = useState<CashHistoryResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState<CashHistoryResponse['items'][number] | null>(null)
  useEffect(() => {
    let current = true
    setLoading(true)
    setError('')
    const timeout = setTimeout(() => {
      if (!token) { setLoading(false); return }
      void cashierService.getHistory(token, {
        page, search: search || undefined, branchId: isAdmin && branchId !== 'ALL' ? branchId : undefined,
        registerId: registerId !== 'ALL' ? registerId : undefined, from: from || undefined, to: to || undefined,
      }).then((result) => { if (current) setData(result) }).catch((err: unknown) => {
        if (!current) return
        if (err instanceof ApiError && err.status === 401) void unauthorized()
        setError(err instanceof Error ? err.message : 'No se pudo consultar el historial.')
      }).finally(() => { if (current) setLoading(false) })
    }, 250)
    return () => { current = false; clearTimeout(timeout) }
  }, [token, page, search, branchId, registerId, from, to, refresh, isAdmin, unauthorized])
  return <div className="space-y-4">
    <div className="flex items-center justify-between gap-3">
      <div><h2 className="font-semibold">Historial de cajas</h2><p className="text-sm text-muted-foreground">Consulta de cierres definitivos.</p></div>
      <Button variant="outline" size="sm" disabled={loading} onClick={() => setRefresh((value) => value + 1)}><RefreshCw className="h-4 w-4" />Actualizar</Button>
    </div>
    <div className="grid gap-3 rounded-xl border bg-background p-4 sm:grid-cols-2 xl:grid-cols-5">
      <div className="space-y-1"><Label htmlFor="history-search">Buscar</Label><div className="relative"><Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" /><Input id="history-search" className="pl-9" value={search} maxLength={100} placeholder="Nombre o código" onChange={(e) => { setSearch(e.target.value); setPage(1) }} /></div></div>
      {isAdmin ? <div className="space-y-1"><Label htmlFor="history-branch">Sucursal</Label><Select value={branchId} onValueChange={(value) => { setBranchId(value); setRegisterId('ALL'); setPage(1) }}><SelectTrigger id="history-branch"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="ALL">Todas las sucursales</SelectItem>{branches.map((branch) => <SelectItem key={branch.id} value={branch.id}>{branch.nombre}</SelectItem>)}</SelectContent></Select></div> : null}
      <div className="space-y-1"><Label htmlFor="history-register">Caja</Label><Select value={registerId} disabled={loading} onValueChange={(value) => { setRegisterId(value); setPage(1) }}><SelectTrigger id="history-register"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="ALL">Todas las cajas</SelectItem>{data?.registers.map((register) => <SelectItem key={register.id} value={register.id}>{register.nombre} · {register.codigo}</SelectItem>)}</SelectContent></Select></div>
      <div className="space-y-1"><Label htmlFor="history-from">Cierre desde</Label><Input id="history-from" type="date" value={from} max={to || undefined} onChange={(e) => { setFrom(e.target.value); setPage(1) }} /></div>
      <div className="space-y-1"><Label htmlFor="history-to">Cierre hasta</Label><Input id="history-to" type="date" value={to} min={from || undefined} onChange={(e) => { setTo(e.target.value); setPage(1) }} /></div>
    </div>
    {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : loading ? <p className="text-sm text-muted-foreground">Consultando cierres…</p> : !data?.items.length ? <p className="rounded-xl border p-6 text-sm text-muted-foreground">No hay cierres que coincidan con los filtros.</p> : <>
      <div className="overflow-x-auto rounded-xl border bg-background"><table className="w-full text-left text-sm"><thead className="bg-muted/40"><tr><th className="p-3">Caja</th><th className="p-3">Cierre</th><th className="p-3 text-right">Efectivo contado</th><th className="p-3 text-right">Diferencia</th><th className="p-3"><span className="sr-only">Acciones</span></th></tr></thead><tbody className="divide-y">{data.items.map((row) => <tr key={row.id}>
        <td className="space-y-1 p-3"><p className="font-medium">{row.name}</p><p className="text-xs text-muted-foreground">{row.code}</p>{isAdmin ? <BranchBadge branchId={row.branchId} name={row.branchName} /> : null}</td>
        <td className="p-3"><p>{dateTime(row.closedAt)}</p><p className="text-xs text-muted-foreground">{row.closedBy}</p></td><td className="p-3 text-right">{money(row.counted)}</td><td className={`p-3 text-right ${row.difference ? 'text-amber-700 dark:text-amber-300' : ''}`}>{money(row.difference)}</td><td className="p-3"><Button size="sm" variant="outline" onClick={() => setSelected(row)}>Ver cierre</Button></td>
      </tr>)}</tbody></table></div>
      <div className="flex items-center justify-between gap-2"><p className="text-sm text-muted-foreground">{data.total} cierres · Página {page} de {data.totalPages}</p><div className="flex gap-2"><Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>Anterior</Button><Button size="sm" variant="outline" disabled={page >= data.totalPages} onClick={() => setPage(page + 1)}>Siguiente</Button></div></div>
    </>}
    <Dialog open={!!selected} onOpenChange={(open) => { if (!open) setSelected(null) }}><DialogContent className="sm:max-w-lg"><DialogHeader><DialogTitle>Cierre de caja</DialogTitle><DialogDescription>{selected?.name} · {selected?.code}</DialogDescription></DialogHeader>{selected ? <div className="space-y-4 text-sm">
      {isAdmin ? <BranchBadge branchId={selected.branchId} name={selected.branchName} /> : null}
      <div><p>Apertura: {dateTime(selected.openedAt)}</p><p className="text-muted-foreground">Abierta por {selected.openedBy}</p></div>
      <div><p>Cierre: {dateTime(selected.closedAt)}</p><p className="text-muted-foreground">Cerrada por {selected.closedBy}</p></div>
      <dl className="grid grid-cols-2 gap-2 rounded-lg border p-3"><dt>Efectivo esperado</dt><dd className="text-right">{money(selected.expected)}</dd><dt>Efectivo contado</dt><dd className="text-right">{money(selected.counted)}</dd><dt>Diferencia</dt><dd className="text-right">{money(selected.difference)}</dd></dl>
      {selected.observations ? <p className="whitespace-pre-wrap break-words">{selected.observations}</p> : null}
    </div> : null}</DialogContent></Dialog>
  </div>
}
