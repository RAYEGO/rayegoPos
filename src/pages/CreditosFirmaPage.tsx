import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { AlertTriangle, Building2, CalendarDays, Coins, Download, KeyRound, LoaderCircle, Plus, RefreshCw, ShieldCheck, Signature, Store, Wallet } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useAuth } from '@/hooks/useAuth'
import { PlatformExpensesPanel } from '@/components/admin-pos/PlatformExpensesPanel'
import { adminPosService } from '@/services/adminPosService'
import type { EmpresaListItem, EmpresaSucursalListItem, XmlPeruCreditsResponse, XmlPeruCredentialStatus, XmlPeruCredentialValidation } from '@/types/admin-pos'

function todayKey() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date())
}
function startKey() {
  const date = new Date()
  date.setDate(date.getDate() - 29)
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(date)
}
function dateTime(value: string) {
  return new Date(value).toLocaleString('es-PE', { timeZone: 'America/Lima', dateStyle: 'short', timeStyle: 'short' })
}
const money = (value: number) => `S/ ${value.toFixed(2)}`

export function CreditosFirmaPage() {
  const { session } = useAuth()
  const token = session?.accessToken ?? ''
  const [companies, setCompanies] = useState<EmpresaListItem[]>([])
  const [credentials, setCredentials] = useState<XmlPeruCredentialStatus[]>([])
  const [credentialEmpresaId, setCredentialEmpresaId] = useState('')
  const [credentialToken, setCredentialToken] = useState('')
  const [credentialsLoading, setCredentialsLoading] = useState(false)
  const [credentialSaving, setCredentialSaving] = useState(false)
  const [credentialValidating, setCredentialValidating] = useState(false)
  const [credentialValidation, setCredentialValidation] = useState<XmlPeruCredentialValidation | null>(null)
  const [branches, setBranches] = useState<EmpresaSucursalListItem[]>([])
  const [data, setData] = useState<XmlPeruCreditsResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [empresaId, setEmpresaId] = useState('TODAS')
  const [sucursalId, setSucursalId] = useState('TODAS')
  const [desde, setDesde] = useState(startKey)
  const [hasta, setHasta] = useState(todayKey)
  const [cantidad, setCantidad] = useState('')
  const [costo, setCosto] = useState('')
  const [referencia, setReferencia] = useState('')
  const [observacion, setObservacion] = useState('')
  const selectedCredential = credentials.find((item) => item.empresaId === credentialEmpresaId)

  const loadCredentials = useCallback(async () => {
    if (!token) return
    setCredentialsLoading(true)
    try { setCredentials(await adminPosService.getXmlPeruCredentials(token)) }
    catch (cause) { toast.error(cause instanceof Error ? cause.message : 'No se pudieron cargar las credenciales de XmlPeru.') }
    finally { setCredentialsLoading(false) }
  }, [token])

  const load = useCallback(async () => {
    if (!token) return
    setLoading(true); setError('')
    try {
      setData(await adminPosService.getXmlPeruCredits(token, {
        empresaId: empresaId === 'TODAS' ? undefined : empresaId,
        sucursalId: sucursalId === 'TODAS' ? undefined : sucursalId,
        from: desde || undefined,
        to: hasta || undefined,
      }))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo cargar el registro de créditos.')
    } finally { setLoading(false) }
  }, [token, empresaId, sucursalId, desde, hasta])

  useEffect(() => {
    if (!token) return
    void Promise.all([adminPosService.listEmpresas(token), adminPosService.getXmlPeruCredentials(token)])
      .then(([companyRows, credentialRows]) => { setCompanies(companyRows); setCredentials(credentialRows) })
      .catch((cause) => setError(cause instanceof Error ? cause.message : 'No se pudieron cargar las empresas y credenciales.'))
  }, [token])
  useEffect(() => { void load() }, [load])
  useEffect(() => {
    setSucursalId('TODAS')
    if (empresaId === 'TODAS' || !token) { setBranches([]); return }
    void adminPosService.listEmpresaSucursales(token, empresaId).then(setBranches).catch(() => setBranches([]))
  }, [token, empresaId])

  async function saveMovement(event: FormEvent) {
    event.preventDefault()
    const parsedQuantity = Number(cantidad)
    if (!Number.isInteger(parsedQuantity) || parsedQuantity <= 0) { toast.error('Ingresa una cantidad entera mayor a cero.'); return }
    setSaving(true)
    try {
      await adminPosService.createXmlPeruCreditMovement(token, { cantidad: parsedQuantity, ...(costo ? { costo: Number(costo) } : {}), ...(referencia.trim() ? { referencia: referencia.trim() } : {}), ...(observacion.trim() ? { observacion: observacion.trim() } : {}) })
      toast.success('Recarga registrada.')
      setCantidad(''); setCosto(''); setReferencia(''); setObservacion('')
      await load()
    } catch (cause) { toast.error(cause instanceof Error ? cause.message : 'No se pudo registrar la recarga.') }
    finally { setSaving(false) }
  }

  async function saveCredential(event: FormEvent) {
    event.preventDefault()
    if (!credentialEmpresaId) { toast.error('Selecciona una empresa.'); return }
    if (credentialToken.trim().length < 8) { toast.error('Ingresa el token de XmlPeru.'); return }
    setCredentialSaving(true)
    try {
      await adminPosService.saveXmlPeruCredential(token, credentialEmpresaId, credentialToken.trim())
      setCredentialToken('')
      setCredentialValidation(null)
      toast.success('Token cifrado y guardado. Ahora puedes validar la conexión.')
      await loadCredentials()
    } catch (cause) { toast.error(cause instanceof Error ? cause.message : 'No se pudo guardar el token.') }
    finally { setCredentialSaving(false) }
  }

  async function validateCredential() {
    if (!credentialEmpresaId || !selectedCredential?.configurado) return
    setCredentialValidating(true)
    setCredentialValidation(null)
    try {
      const result = await adminPosService.validateXmlPeruCredential(token, credentialEmpresaId)
      setCredentialValidation(result)
      if (result.entornoCodigo === '01' && result.rucCoincide) toast.success('Token válido y empresa en modo demo. La consulta no firma ni consume créditos.')
      else if (!result.rucCoincide) toast.error('El token pertenece a un RUC distinto al de la empresa seleccionada.')
      else toast.warning(`Token válido, pero XmlPeru indica el entorno ${result.entorno}. No se emitió ningún documento.`)
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'No se pudo validar el token con XmlPeru.')
    } finally { setCredentialValidating(false) }
  }

  function exportCsv() {
    if (!data) return
    const rows = [['Fecha', 'Tipo', 'Créditos', 'Empresa', 'Sucursal', 'Costo (S/)', 'Referencia', 'Observación'], ...data.movimientos.map((row) => [dateTime(row.createdAt), row.tipo, row.cantidad, row.empresa?.nombre ?? 'Bolsa compartida', row.sucursal?.nombre ?? '', row.costo ?? '', row.referencia ?? '', row.observacion ?? ''])]
    const csv = `\uFEFF${rows.map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(';')).join('\r\n')}`
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a'); link.href = url; link.download = `creditos-xmlperu-${desde}-${hasta}.csv`; link.click(); URL.revokeObjectURL(url)
  }

  return <div className="mx-auto w-full max-w-[1500px] space-y-5 px-3 py-4 sm:px-5 lg:px-6">
    <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-card p-4 shadow-sm sm:p-5">
      <div className="flex items-center gap-3"><div className="flex h-11 w-11 items-center justify-center rounded-xl bg-violet-100 text-violet-700"><Signature className="h-5 w-5" /></div><div><h1 className="text-2xl font-bold tracking-tight">Créditos de firma</h1><p className="text-sm text-muted-foreground">Control interno de recargas y consumo de XmlPeru.</p></div></div>
      <div className="flex gap-2"><Button variant="outline" size="sm" onClick={exportCsv} disabled={!data}><Download className="h-4 w-4" />Exportar CSV</Button><Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}><RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />Actualizar</Button></div>
    </header>

        <div role="note" className="flex gap-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950"><AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" /><p><strong>Consumo pendiente de integración.</strong> Registra las recargas manualmente. Los consumos deben provenir de movimientos reales de XmlPeru; no se ingresan a mano ni se calculan desde las ventas.</p></div>

    <Card className="border-border/70 shadow-sm"><CardHeader className="pb-3"><CardTitle className="flex items-center gap-2 text-base"><KeyRound className="h-4 w-4 text-primary" />Credenciales de XmlPeru por empresa</CardTitle><CardDescription>El token se cifra en el servidor y después de guardarlo solo verás su estado, nunca el valor completo. La validación consulta el entorno sin emitir documentos.</CardDescription></CardHeader><CardContent><form onSubmit={saveCredential} className="grid gap-3 md:grid-cols-[minmax(220px,0.8fr)_minmax(260px,1.2fr)_auto_auto] md:items-end"><div className="space-y-1"><Label>Empresa</Label><Select value={credentialEmpresaId} onValueChange={(value) => { setCredentialEmpresaId(value); setCredentialToken(''); setCredentialValidation(null) }}><SelectTrigger><SelectValue placeholder="Selecciona una empresa" /></SelectTrigger><SelectContent>{credentials.map((item) => <SelectItem key={item.empresaId} value={item.empresaId}>{item.empresa}</SelectItem>)}</SelectContent></Select></div><div className="space-y-1"><Label htmlFor="xmlperu-token">Token privado</Label><Input id="xmlperu-token" type="password" autoComplete="new-password" value={credentialToken} onChange={(event) => setCredentialToken(event.target.value)} placeholder={selectedCredential?.configurado ? 'Ingresa un token nuevo para reemplazarlo' : 'Pega el token de XmlPeru'} disabled={!credentialEmpresaId || credentialsLoading} /></div><Button type="submit" className="border border-primary" disabled={!credentialEmpresaId || credentialToken.trim().length < 8 || credentialSaving || credentialsLoading}>{credentialSaving ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}{selectedCredential?.configurado ? 'Reemplazar token' : 'Guardar token'}</Button><Button type="button" variant="outline" onClick={() => void validateCredential()} disabled={!selectedCredential?.configurado || credentialValidating || credentialsLoading}>{credentialValidating ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}{credentialValidating ? 'Validando…' : 'Validar conexión'}</Button></form><div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">{selectedCredential?.configurado ? <><Badge variant="success">Token guardado</Badge><span>{selectedCredential.actualizadoAt ? `Actualizado ${dateTime(selectedCredential.actualizadoAt)}` : 'Configurado'}</span></> : credentialEmpresaId ? <Badge variant="outline">Sin token configurado</Badge> : <span>Selecciona una empresa para revisar su token.</span>}<span>{credentialsLoading ? 'Cargando empresas…' : `${credentials.length} empresa(s)`}</span></div>{credentialValidation ? <div className={`mt-3 rounded-xl border p-3 text-sm ${credentialValidation.entornoCodigo === '01' && credentialValidation.rucCoincide ? 'border-emerald-300 bg-emerald-50 text-emerald-950' : 'border-amber-300 bg-amber-50 text-amber-950'}`}><div className="flex flex-wrap items-center gap-2"><Badge variant={credentialValidation.entornoCodigo === '01' ? 'success' : 'outline'}>Entorno {credentialValidation.entorno}</Badge><strong>{credentialValidation.rucCoincide ? 'RUC coincide' : 'Revisa el RUC antes de emitir'}</strong><span>{credentialValidation.empresaXmlPeru} · {credentialValidation.rucXmlPeru}</span></div>{credentialValidation.saldoBienvenida ? <p className="mt-1">Saldo de bienvenida: {credentialValidation.saldoBienvenida.disponibles ?? '—'} firmas disponibles de {credentialValidation.saldoBienvenida.firmas ?? '—'}.</p> : <p className="mt-1">XmlPeru no devolvió saldo de bienvenida para esta cuenta.</p>}<p className="mt-1 text-xs">Esta comprobación es de solo lectura: no emite documentos ni descuenta firmas.</p></div> : null}</CardContent></Card>

    <Card className="border-border/70 shadow-sm">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base"><Building2 className="h-4 w-4 text-primary" />Estado de credenciales por empresa</CardTitle>
        <CardDescription>Consulta de un vistazo qué empresas tienen un token guardado. Para comprobar que el token sigue conectando con XmlPeru, usa «Validar conexión» arriba.</CardDescription>
      </CardHeader>
      <CardContent>
        {credentialsLoading ? <p className="flex items-center gap-2 py-4 text-sm text-muted-foreground"><LoaderCircle className="h-4 w-4 animate-spin" />Cargando estados…</p> : credentials.length ? <div className="divide-y rounded-xl border">
          {credentials.map((item) => <div key={item.empresaId} className="flex flex-wrap items-center justify-between gap-3 px-3 py-3 sm:px-4">
            <div className="flex min-w-0 items-center gap-3"><span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${item.configurado ? 'bg-emerald-100 text-emerald-700' : 'bg-muted text-muted-foreground'}`}><Building2 className="h-4 w-4" /></span><div className="min-w-0"><p className="truncate text-sm font-medium">{item.empresa}</p><p className="text-xs text-muted-foreground">{item.actualizadoAt ? `Token actualizado ${dateTime(item.actualizadoAt)}` : item.activo ? 'Aún no se guardó un token' : 'Empresa inactiva'}</p></div></div>
            <Badge variant={item.configurado ? 'success' : 'outline'}>{item.configurado ? 'Token guardado' : 'Sin token'}</Badge>
          </div>)}
        </div> : <div className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">No hay empresas registradas.</div>}
      </CardContent>
    </Card>

    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {[
        { label: 'Saldo compartido calculado', value: data?.saldoCalculado ?? '—', icon: Wallet, tint: 'text-violet-700 bg-violet-100' },
        { label: 'Créditos comprados', value: data?.creditosComprados ?? '—', icon: Plus, tint: 'text-sky-700 bg-sky-100' },
        { label: 'Consumo total registrado', value: data?.creditosConsumidos ?? '—', icon: Coins, tint: 'text-amber-700 bg-amber-100' },
        { label: 'Consumo del filtro', value: data?.consumoFiltrado ?? '—', icon: Store, tint: 'text-cyan-700 bg-cyan-100' },
        { label: 'Inversión registrada', value: data ? money(data.inversionRegistrada) : '—', icon: Building2, tint: 'text-emerald-700 bg-emerald-100' },
      ].map(({ label, value, icon: Icon, tint }) => <Card key={label} className="flex min-w-0 items-center gap-3 border-border/70 p-4 shadow-sm"><span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${tint}`}><Icon className="h-5 w-5" /></span><div><p className="text-xl font-bold tabular-nums">{value}</p><p className="text-xs text-muted-foreground">{label}</p></div></Card>)}
    </div>

    <div className="grid gap-5 xl:grid-cols-[minmax(0,1.2fr)_minmax(350px,0.8fr)]">
      <Card className="border-border/70 shadow-sm"><CardHeader><CardTitle className="flex items-center gap-2 text-base"><CalendarDays className="h-4 w-4 text-primary" />Movimientos</CardTitle><CardDescription>La bolsa de firmas es compartida; los filtros de empresa y sucursal solo acotan el consumo atribuido.</CardDescription></CardHeader><CardContent className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><div className="space-y-1"><Label>Empresa</Label><Select value={empresaId} onValueChange={setEmpresaId}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="TODAS">Todas las empresas</SelectItem>{companies.map((c) => <SelectItem key={c.id} value={c.id}>{c.nombreComercial || c.razonSocial}</SelectItem>)}</SelectContent></Select></div><div className="space-y-1"><Label>Sucursal</Label><Select value={sucursalId} onValueChange={setSucursalId} disabled={empresaId === 'TODAS'}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="TODAS">Todas las sucursales</SelectItem>{branches.map((b) => <SelectItem key={b.id} value={b.id}>{b.nombre}</SelectItem>)}</SelectContent></Select></div><div className="space-y-1"><Label>Desde</Label><Input type="date" value={desde} max={hasta} onChange={(e) => setDesde(e.target.value)} /></div><div className="space-y-1"><Label>Hasta</Label><Input type="date" value={hasta} min={desde} onChange={(e) => setHasta(e.target.value)} /></div></div>
        {error ? <p role="alert" className="rounded-lg border border-destructive/40 p-3 text-sm text-destructive">{error}</p> : null}
        {loading && !data ? <p className="flex items-center gap-2 py-8 text-sm text-muted-foreground"><LoaderCircle className="h-4 w-4 animate-spin" />Cargando movimientos…</p> : data?.movimientos.length ? <div className="space-y-2">{data.movimientos.map((row) => <div key={row.id} className="flex flex-wrap items-start justify-between gap-3 rounded-xl border p-3"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><Badge variant={row.tipo === 'RECARGA' ? 'success' : 'outline'}>{row.tipo === 'RECARGA' ? 'Recarga' : 'Consumo'}</Badge><strong className="tabular-nums">{row.tipo === 'CONSUMO' ? '−' : '+'}{row.cantidad.toLocaleString('es-PE')} créditos</strong></div><p className="mt-1 text-sm">{row.empresa?.nombre ?? 'Bolsa compartida'}{row.sucursal ? ` · ${row.sucursal.nombre}` : ''}</p><p className="text-xs text-muted-foreground">{dateTime(row.createdAt)}{row.referencia ? ` · ${row.referencia}` : ''}{row.costo !== null ? ` · ${money(row.costo)}` : ''}</p>{row.observacion ? <p className="mt-1 text-xs text-muted-foreground">{row.observacion}</p> : null}</div><Badge variant="outline">{row.fuente === 'MANUAL' ? (row.tipo === 'RECARGA' ? 'Recarga manual' : 'Registro previo') : 'XmlPeru'}</Badge></div>)}</div> : <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">No hay movimientos con estos filtros.</div>}
        {data && data.movimientos.length === 500 ? <p className="text-xs text-muted-foreground">Se muestran hasta 500 movimientos. Acota el per?odo o la sucursal para consultar menos registros.</p> : null}
      </CardContent></Card>

      <Card className="h-fit border-border/70 shadow-sm"><CardHeader><CardTitle className="text-base">Registrar recarga</CardTitle><CardDescription>Registra una compra de créditos del paquete XmlPeru.</CardDescription></CardHeader><CardContent><form onSubmit={saveMovement} className="space-y-3">
        <div className="rounded-lg bg-sky-50 p-3 text-xs text-sky-900"><Store className="mr-1 inline h-4 w-4" />El consumo se agregará cuando conectemos la consulta real del proveedor.</div>
        <div className="grid gap-3 sm:grid-cols-2"><div className="space-y-1"><Label htmlFor="firma-qty">Cantidad de créditos *</Label><Input id="firma-qty" type="number" min="1" step="1" required value={cantidad} onChange={(e) => setCantidad(e.target.value)} placeholder="Ej. 10 000" /></div><div className="space-y-1"><Label htmlFor="firma-cost">Costo de recarga (S/)</Label><Input id="firma-cost" type="number" min="0" step="0.01" value={costo} onChange={(e) => setCosto(e.target.value)} placeholder="Ej. 49.00" /></div></div>
        <div className="space-y-1"><Label htmlFor="firma-ref">Referencia</Label><Input id="firma-ref" value={referencia} onChange={(e) => setReferencia(e.target.value)} placeholder="Comprobante o referencia del proveedor" /></div>
        <div className="space-y-1"><Label htmlFor="firma-note">Observación</Label><Input id="firma-note" value={observacion} onChange={(e) => setObservacion(e.target.value)} placeholder="Nota interna opcional" /></div>
        <Button type="submit" className="w-full border border-primary" disabled={saving}>{saving ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}{saving ? 'Guardando…' : 'Guardar recarga'}</Button>
      </form></CardContent></Card>
    </div>
    <PlatformExpensesPanel />
  </div>
}

