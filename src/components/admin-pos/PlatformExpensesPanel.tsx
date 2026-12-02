import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { LoaderCircle, Plus, Receipt } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useAuth } from '@/hooks/useAuth'
import { adminPosService } from '@/services/adminPosService'
import type { PlatformExpensesResponse } from '@/types/admin-pos'

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date())

export function PlatformExpensesPanel() {
  const token = useAuth().session?.accessToken ?? ''
  const [data, setData] = useState<PlatformExpensesResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [proveedor, setProveedor] = useState('XMLDEV')
  const [otro, setOtro] = useState('')
  const [concepto, setConcepto] = useState('')
  const [monto, setMonto] = useState('')
  const [moneda, setMoneda] = useState<'PEN' | 'USD'>('PEN')
  const [fecha, setFecha] = useState(today)
  const [periodo, setPeriodo] = useState(today().slice(0, 7))
  const [frecuencia, setFrecuencia] = useState<'UNICO' | 'MENSUAL' | 'ANUAL'>('MENSUAL')
  const [referencia, setReferencia] = useState('')
  const [observacion, setObservacion] = useState('')

  const load = useCallback(async () => {
    if (!token) return
    setLoading(true)
    try { setData(await adminPosService.getPlatformExpenses(token, {})) }
    catch (cause) { toast.error(cause instanceof Error ? cause.message : 'No se pudieron cargar los gastos.') }
    finally { setLoading(false) }
  }, [token])
  useEffect(() => { void load() }, [load])

  async function submit(event: FormEvent) {
    event.preventDefault()
    const amount = Number(monto)
    if (!Number.isFinite(amount) || amount <= 0 || !concepto.trim()) { toast.error('Completa el concepto y un monto válido.'); return }
    if (proveedor === 'OTRO' && !otro.trim()) { toast.error('Escribe el nombre del proveedor.'); return }
    setSaving(true)
    try {
      await adminPosService.createPlatformExpense(token, {
        proveedor, nombreServicio: proveedor === 'OTRO' ? otro.trim() : undefined,
        concepto: concepto.trim(), monto: amount, moneda, fecha, periodo: periodo || undefined, frecuencia,
        referencia: referencia.trim() || undefined, observacion: observacion.trim() || undefined,
      })
      toast.success('Gasto de plataforma registrado.')
      setConcepto(''); setMonto(''); setReferencia(''); setObservacion('')
      await load()
    } catch (cause) { toast.error(cause instanceof Error ? cause.message : 'No se pudo registrar el gasto.') }
    finally { setSaving(false) }
  }

  const providerLabel = (value: string, otherName?: string | null) => ({ API_PERU: 'API Perú', RAILWAY: 'Railway', CHATGPT: 'ChatGPT', XMLDEV: 'XmlDev Perú', OTRO: otherName || 'Otro' }[value] || value)
  return <Card className="border-border/70 shadow-sm">
    <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Receipt className="h-4 w-4 text-primary" />Gastos de plataforma</CardTitle><CardDescription>Costos de Rayego POS separados de los fondos y cajas de las boticas.</CardDescription></CardHeader>
    <CardContent className="space-y-4">
      <form onSubmit={submit} className="grid gap-3 rounded-xl border bg-muted/20 p-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="space-y-1"><Label>Proveedor</Label><Select value={proveedor} onValueChange={setProveedor}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="XMLDEV">XmlDev Perú</SelectItem><SelectItem value="API_PERU">API Perú</SelectItem><SelectItem value="RAILWAY">Railway</SelectItem><SelectItem value="CHATGPT">ChatGPT</SelectItem><SelectItem value="OTRO">Otro</SelectItem></SelectContent></Select></div>
        {proveedor === 'OTRO' && <div className="space-y-1"><Label htmlFor="platform-expense-other">Nombre</Label><Input id="platform-expense-other" value={otro} onChange={(e) => setOtro(e.target.value)} required /></div>}
        <div className="space-y-1"><Label htmlFor="platform-expense-concept">Concepto</Label><Input id="platform-expense-concept" value={concepto} onChange={(e) => setConcepto(e.target.value)} placeholder="Ej. paquete de firmas" required /></div>
        <div className="space-y-1"><Label htmlFor="platform-expense-amount">Monto</Label><div className="flex gap-2"><Input id="platform-expense-amount" type="number" min="0.01" step="0.01" value={monto} onChange={(e) => setMonto(e.target.value)} required /><Select value={moneda} onValueChange={(value) => setMoneda(value as 'PEN' | 'USD')}><SelectTrigger className="w-24"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="PEN">PEN</SelectItem><SelectItem value="USD">USD</SelectItem></SelectContent></Select></div></div>
        <div className="space-y-1"><Label htmlFor="platform-expense-date">Fecha</Label><Input id="platform-expense-date" type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} required /></div>
        <div className="space-y-1"><Label htmlFor="platform-expense-period">Período facturado</Label><Input id="platform-expense-period" type="month" value={periodo} onChange={(e) => setPeriodo(e.target.value)} /></div>
        <div className="space-y-1"><Label>Frecuencia</Label><Select value={frecuencia} onValueChange={(value) => setFrecuencia(value as 'UNICO' | 'MENSUAL' | 'ANUAL')}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="UNICO">Único</SelectItem><SelectItem value="MENSUAL">Mensual</SelectItem><SelectItem value="ANUAL">Anual</SelectItem></SelectContent></Select></div>
        <div className="space-y-1"><Label htmlFor="platform-expense-reference">Referencia</Label><Input id="platform-expense-reference" value={referencia} onChange={(e) => setReferencia(e.target.value)} placeholder="Factura o transacción" /></div>
        <div className="space-y-1 sm:col-span-2 xl:col-span-3"><Label htmlFor="platform-expense-note">Observación</Label><Input id="platform-expense-note" value={observacion} onChange={(e) => setObservacion(e.target.value)} placeholder="Nota interna opcional" /></div>
        <Button type="submit" className="border border-primary sm:self-end" disabled={saving}>{saving ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}{saving ? 'Guardando…' : 'Registrar gasto'}</Button>
      </form>
      <div className="flex flex-wrap gap-2">{Object.entries(data?.totales ?? {}).map(([currency, total]) => <Badge key={currency} variant="outline">Total {currency}: {currency === 'USD' ? '$' : 'S/'} {total.toFixed(2)}</Badge>)}</div>
      {loading && !data ? <p className="py-6 text-center text-sm text-muted-foreground">Cargando gastos…</p> : data?.gastos.length ? <div className="space-y-2">{data.gastos.map((row) => <div key={row.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3"><div><div className="flex flex-wrap items-center gap-2"><Badge variant="outline">{providerLabel(row.proveedor, row.nombreServicio)}</Badge><strong>{row.concepto}</strong></div><p className="mt-1 text-xs text-muted-foreground">{row.fecha}{row.periodo ? ` · Período ${row.periodo}` : ''} · {row.frecuencia === 'UNICO' ? 'Único' : row.frecuencia === 'MENSUAL' ? 'Mensual' : 'Anual'}{row.referencia ? ` · ${row.referencia}` : ''}</p>{row.observacion && <p className="text-xs text-muted-foreground">{row.observacion}</p>}</div><strong className="tabular-nums">{row.moneda === 'USD' ? '$' : 'S/'} {row.monto.toFixed(2)}</strong></div>)}</div> : <div className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">No hay gastos de plataforma registrados.</div>}
      {data?.gastos.length === 500 && <p className="text-xs text-muted-foreground">Se muestran los últimos 500 registros.</p>}
    </CardContent>
  </Card>
}
