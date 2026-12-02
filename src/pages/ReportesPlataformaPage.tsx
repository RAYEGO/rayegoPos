import { useCallback, useEffect, useMemo, useState } from 'react'
import { Activity, Building2, CalendarDays, Download, Eye, RefreshCw, ShieldCheck, Store, UsersRound } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { SidePanel, SidePanelClose, SidePanelContent } from '@/components/ui/side-panel'
import { adminPosService } from '@/services/adminPosService'
import type { EmpresaListItem, TipoEmpresaListItem, PlatformReportResponse } from '@/types/admin-pos'
import { useAuth } from '@/hooks/useAuth'
import { toast } from 'sonner'

function dayKey(date: Date) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date)
}

function defaultRange() {
  const to = new Date()
  const from = new Date(to)
  from.setDate(from.getDate() - 29)
  return { from: dayKey(from), to: dayKey(to) }
}

function formatDate(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString('es-PE', { timeZone: 'America/Lima' })
}

function formatDateTime(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('es-PE', { timeZone: 'America/Lima', dateStyle: 'short', timeStyle: 'short' })
}

function escapeCsv(value: unknown) {
  const raw = String(value ?? '')
  const safe = /^[=+@\-]/.test(raw) ? `'${raw}` : raw
  return `"${safe.replace(/"/g, '""')}"`
}

export function ReportesPlataformaPage() {
  const { session } = useAuth()
  const token = session?.accessToken ?? ''
  const [companies, setCompanies] = useState<EmpresaListItem[]>([])
  const [types, setTypes] = useState<TipoEmpresaListItem[]>([])
  const [report, setReport] = useState<PlatformReportResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const initial = useMemo(defaultRange, [])
  const [from, setFrom] = useState(initial.from)
  const [to, setTo] = useState(initial.to)
  const [empresaId, setEmpresaId] = useState('TODAS')
  const [tipoEmpresaId, setTipoEmpresaId] = useState('TODOS')
  const [estado, setEstado] = useState<'TODOS' | 'ACTIVA' | 'INACTIVA'>('TODOS')
  const [selectedCompanyId, setSelectedCompanyId] = useState<string | null>(null)

  const loadOptions = useCallback(async () => {
    if (!token) return
    try {
      const [companyRows, typeRows] = await Promise.all([
        adminPosService.listEmpresas(token),
        adminPosService.listTiposEmpresa(token),
      ])
      setCompanies(companyRows)
      setTypes(typeRows)
    } catch (nextError) {
      toast.error('No se pudieron cargar los filtros de plataforma.', {
        description: nextError instanceof Error ? nextError.message : 'Inténtalo de nuevo.',
      })
    }
  }, [token])

  const loadReport = useCallback(async () => {
    if (!token || !from || !to || from > to) return
    setLoading(true)
    setError('')
    try {
      const result = await adminPosService.getPlatformReport(token, {
        from,
        to,
        empresaId: empresaId === 'TODAS' ? undefined : empresaId,
        tipoEmpresaId: tipoEmpresaId === 'TODOS' ? undefined : tipoEmpresaId,
        estado,
      })
      setReport(result)
    } catch (nextError) {
      setReport(null)
      setError(nextError instanceof Error ? nextError.message : 'No se pudo cargar el reporte.')
    } finally {
      setLoading(false)
    }
  }, [token, from, to, empresaId, tipoEmpresaId, estado])

  useEffect(() => { void loadOptions() }, [loadOptions])
  useEffect(() => { void loadReport() }, [loadReport])

  const selectedCompany = useMemo(
    () => report?.companies.find((company) => company.id === selectedCompanyId) ?? null,
    [report, selectedCompanyId],
  )

  function exportCsv() {
    if (!report) return
    const rows = [
      ['Empresa', 'Documento', 'Tipo', 'Estado', 'Registrada', 'Sucursales', 'Usuarios', 'Administradores'],
      ...report.companies.map((company) => [company.name, company.document, company.typeName, company.active ? 'Activa' : 'Inactiva', formatDate(company.createdAt), company.branchesCount, company.usersCount, company.administratorsCount]),
    ]
    const csv = `\uFEFF${rows.map((row) => row.map(escapeCsv).join(';')).join('\r\n')}`
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `reporte-plataforma-${from}-${to}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  const summary = report?.summary

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-5 px-3 py-4 sm:px-5 lg:px-6">
      <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-card p-4 shadow-sm sm:p-5">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#1A4B6E]/10 text-[#1A4B6E]"><Activity className="h-5 w-5" /></div>
          <div><h1 className="text-2xl font-bold tracking-tight">Reportes de plataforma</h1><p className="text-sm text-muted-foreground">Empresas, sucursales y actividad administrativa.</p></div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" disabled={!report || loading} onClick={exportCsv}><Download className="h-4 w-4" />Exportar CSV</Button>
          <Button variant="outline" size="sm" disabled={loading} onClick={() => { void loadOptions(); void loadReport() }}><RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />Actualizar</Button>
        </div>
      </header>

      <Card className="border-border/70 shadow-sm">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base"><CalendarDays className="h-4 w-4 text-primary" />Filtros del reporte</CardTitle>
          <CardDescription>El período filtra las altas y los eventos; los demás filtros acotan el directorio de empresas.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="space-y-1"><Label htmlFor="platform-report-from">Desde</Label><Input id="platform-report-from" type="date" value={from} max={to} onChange={(event) => setFrom(event.target.value)} /></div>
          <div className="space-y-1"><Label htmlFor="platform-report-to">Hasta</Label><Input id="platform-report-to" type="date" value={to} min={from} onChange={(event) => setTo(event.target.value)} /></div>
          <div className="space-y-1"><Label>Empresa</Label><Select value={empresaId} onValueChange={setEmpresaId}><SelectTrigger><SelectValue placeholder="Todas las empresas" /></SelectTrigger><SelectContent><SelectItem value="TODAS">Todas las empresas</SelectItem>{companies.map((company) => <SelectItem key={company.id} value={company.id}>{company.nombreComercial || company.razonSocial}</SelectItem>)}</SelectContent></Select></div>
          <div className="space-y-1"><Label>Tipo de empresa</Label><Select value={tipoEmpresaId} onValueChange={setTipoEmpresaId}><SelectTrigger><SelectValue placeholder="Todos los tipos" /></SelectTrigger><SelectContent><SelectItem value="TODOS">Todos los tipos</SelectItem>{types.map((type) => <SelectItem key={type.id} value={type.id}>{type.nombre}</SelectItem>)}</SelectContent></Select></div>
          <div className="space-y-1"><Label>Estado</Label><Select value={estado} onValueChange={(value) => setEstado(value as typeof estado)}><SelectTrigger><SelectValue placeholder="Todos los estados" /></SelectTrigger><SelectContent><SelectItem value="TODOS">Todos los estados</SelectItem><SelectItem value="ACTIVA">Activas</SelectItem><SelectItem value="INACTIVA">Inactivas</SelectItem></SelectContent></Select></div>
        </CardContent>
      </Card>

      {!from || !to || from > to ? <p role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800">Revisa el rango de fechas seleccionado.</p> : null}
      {error ? <Card role="alert" className="border-destructive/40 p-4"><p className="font-semibold">No se pudo consultar el reporte</p><p className="mt-1 text-sm text-destructive">{error}</p><Button className="mt-3" variant="outline" size="sm" onClick={() => void loadReport()}>Reintentar</Button></Card> : null}
      {loading && !report ? <p role="status" className="text-sm text-muted-foreground">Consultando datos de plataforma…</p> : null}

      {report && summary ? <div className={loading ? 'space-y-5 opacity-60' : 'space-y-5'} aria-busy={loading}>
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-3">
          {[
            { label: 'Empresas', value: summary.companies, icon: Building2, color: 'text-[#1A4B6E]', bg: 'bg-[#1A4B6E]/10' },
            { label: 'Activas', value: summary.activeCompanies, icon: ShieldCheck, color: 'text-emerald-700', bg: 'bg-emerald-100' },
            { label: 'Inactivas', value: summary.inactiveCompanies, icon: Building2, color: 'text-amber-700', bg: 'bg-amber-100' },
            { label: 'Sucursales', value: summary.branches, icon: Store, color: 'text-sky-700', bg: 'bg-sky-100' },
            { label: 'Administradores de empresa', value: summary.administrators, icon: UsersRound, color: 'text-violet-700', bg: 'bg-violet-100' },
            { label: 'Altas en el período', value: summary.newCompanies, icon: Activity, color: 'text-indigo-700', bg: 'bg-indigo-100' },
          ].map(({ label, value, icon: Icon, color, bg }) => <Card key={label} className="flex min-w-0 items-center gap-3 border-border/70 p-4 shadow-sm"><div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${bg} ${color}`}><Icon className="h-5 w-5" /></div><div className="min-w-0"><p className="text-xl font-bold tabular-nums">{value.toLocaleString('es-PE')}</p><p className="text-xs text-muted-foreground">{label}</p></div></Card>)}
        </div>

        <Card className="overflow-hidden border-border/70 shadow-sm">
          <CardHeader className="pb-3"><CardTitle>Directorio de empresas</CardTitle><CardDescription>{report.companies.length} empresas con sucursales y administradores asociados. Selecciona una fila para ver detalle.</CardDescription></CardHeader>
          {report.companies.length === 0 ? <div className="p-10 text-center text-sm text-muted-foreground">No hay empresas con los filtros seleccionados.</div> : <>
            <div className="space-y-2 px-4 pb-4 sm:hidden">{report.companies.map((company) => <button key={company.id} type="button" onClick={() => setSelectedCompanyId(company.id)} className="w-full rounded-xl border p-3 text-left transition-colors hover:bg-muted/30"><div className="flex items-start justify-between gap-2"><div className="min-w-0"><p className="truncate font-semibold">{company.name}</p><p className="text-xs text-muted-foreground">{company.typeName} · {company.document}</p></div><Badge variant={company.active ? 'success' : 'warning'}>{company.active ? 'Activa' : 'Inactiva'}</Badge></div><div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground"><span>{company.branchesCount} sucursales</span><span>{company.administratorsCount} administradores</span><span>Alta: {formatDate(company.createdAt)}</span></div></button>)}</div>
            <div className="hidden overflow-x-auto sm:block"><table className="w-full min-w-[860px] text-left text-sm"><thead className="border-y bg-muted/40 text-xs text-muted-foreground"><tr><th className="px-4 py-3">Empresa</th><th className="px-4 py-3">Tipo</th><th className="px-4 py-3">Estado</th><th className="px-4 py-3">Alta</th><th className="px-4 py-3 text-right">Sucursales</th><th className="px-4 py-3 text-right">Administradores</th><th className="px-4 py-3 text-right">Usuarios</th><th className="px-4 py-3"><span className="sr-only">Detalle</span></th></tr></thead><tbody className="divide-y">{report.companies.map((company) => <tr key={company.id} className="hover:bg-muted/20"><td className="px-4 py-3"><p className="font-medium">{company.name}</p><p className="text-xs text-muted-foreground">{company.document}</p></td><td className="px-4 py-3"><Badge variant="outline" style={company.typeColor ? { borderColor: company.typeColor, color: company.typeColor } : undefined}>{company.typeName}</Badge></td><td className="px-4 py-3"><Badge variant={company.active ? 'success' : 'warning'}>{company.active ? 'Activa' : 'Inactiva'}</Badge></td><td className="px-4 py-3">{formatDate(company.createdAt)}</td><td className="px-4 py-3 text-right tabular-nums">{company.branchesCount}</td><td className="px-4 py-3 text-right tabular-nums">{company.administratorsCount}</td><td className="px-4 py-3 text-right tabular-nums">{company.usersCount}</td><td className="px-4 py-3"><Button size="sm" variant="outline" onClick={() => setSelectedCompanyId(company.id)}><Eye className="h-4 w-4" />Detalle</Button></td></tr>)}</tbody></table></div>
          </>}
        </Card>

        <Card className="border-border/70 shadow-sm">
          <CardHeader className="pb-3"><CardTitle className="flex items-center gap-2"><Activity className="h-4 w-4 text-primary" />Actividad administrativa</CardTitle><CardDescription>Altas y cambios de empresas, sucursales y administradores dentro del período.</CardDescription></CardHeader>
          <CardContent className="space-y-2">{report.activity.length ? report.activity.map((event) => <div key={event.id} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 rounded-xl border p-3"><div className="min-w-0"><p className="font-medium">{event.title}</p><p className="text-sm text-muted-foreground">{event.companyName} · {event.actor}</p></div><time className="text-xs text-muted-foreground">{formatDateTime(event.createdAt)}</time></div>) : <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">No hay eventos administrativos en este período.</p>}</CardContent>
        </Card>
      </div> : null}

      <SidePanel open={!!selectedCompany} onOpenChange={(open) => { if (!open) setSelectedCompanyId(null) }}>
        <SidePanelContent className="flex h-full w-full flex-col sm:max-w-xl">
          <div className="flex items-start justify-between gap-3 border-b px-5 py-4"><div><h2 className="font-semibold">Detalle de empresa</h2><p className="text-xs text-muted-foreground">Estado y sucursales registradas</p></div><SidePanelClose asChild><Button variant="outline" size="sm">Cerrar</Button></SidePanelClose></div>
          {selectedCompany ? <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5"><div className="rounded-xl border p-4"><div className="flex flex-wrap items-start justify-between gap-2"><div><h3 className="text-lg font-semibold">{selectedCompany.name}</h3><p className="text-sm text-muted-foreground">{selectedCompany.document} · {selectedCompany.typeName}</p></div><Badge variant={selectedCompany.active ? 'success' : 'warning'}>{selectedCompany.active ? 'Activa' : 'Inactiva'}</Badge></div><div className="mt-4 grid grid-cols-2 gap-3 text-sm"><div><p className="text-xs text-muted-foreground">Registrada</p><p className="font-medium">{formatDate(selectedCompany.createdAt)}</p></div><div><p className="text-xs text-muted-foreground">Usuarios</p><p className="font-medium">{selectedCompany.usersCount}</p></div><div><p className="text-xs text-muted-foreground">Administradores</p><p className="font-medium">{selectedCompany.administratorsCount}</p></div><div><p className="text-xs text-muted-foreground">Sucursales</p><p className="font-medium">{selectedCompany.branchesCount}</p></div></div></div><section className="space-y-2"><h3 className="text-sm font-semibold">Sucursales</h3>{selectedCompany.branches.length ? selectedCompany.branches.map((branch) => <div key={branch.id} className="flex items-center justify-between gap-3 rounded-xl border p-3"><div className="min-w-0"><p className="truncate font-medium">{branch.name}</p><p className="text-xs text-muted-foreground">{branch.code}</p></div><Badge variant={branch.active ? 'success' : 'outline'}>{branch.active ? 'Activa' : 'Inactiva'}</Badge></div>) : <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">No tiene sucursales registradas.</p>}</section></div> : null}
        </SidePanelContent>
      </SidePanel>
    </div>
  )
}
