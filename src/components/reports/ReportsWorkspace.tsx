import { useEffect, useMemo, useRef, useState } from 'react'
import { BarChart3, Boxes, CalendarDays, ChevronLeft, ChevronRight, Download, Eye, FileSpreadsheet, LayoutDashboard, RefreshCw, ShoppingCart, SlidersHorizontal, Truck, Users, Wallet, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { SidePanel, SidePanelContent, SidePanelClose } from '@/components/ui/side-panel'
import { useAuth } from '@/hooks/useAuth'
import { useHandleUnauthorized } from '@/hooks/useHandleUnauthorized'
import { ApiError } from '@/services/apiClient'
import { reportWorkspaceService } from '@/services/reportWorkspaceService'
import { companyService } from '@/services/companyService'
import { toast } from 'sonner'
import type { ReportFilterOptions, ReportFormat, ReportRow, ReportSection, ReportValue, ReportWorkspaceFilters, WorkspaceReport } from '@shared/reportWorkspace'

const tabs = [
  { key: 'RESUMEN', label: 'Resumen', icon: LayoutDashboard },
  { key: 'VENTAS', label: 'Ventas', icon: ShoppingCart },
  { key: 'CAJA', label: 'Caja y fondos', icon: Wallet },
  { key: 'COMPRAS', label: 'Compras', icon: Truck },
  { key: 'INVENTARIO', label: 'Inventario', icon: Boxes },
  { key: 'CLIENTES', label: 'Clientes', icon: Users },
  { key: 'PRODUCTOS', label: 'Productos', icon: Boxes },
  { key: 'UTILIDADES', label: 'Utilidades', icon: BarChart3 },
] as const
type MainSection = typeof tabs[number]['key']
type Draft = { from: string; to: string; branchId: string; userId: string; turnId: string }
const dayKey = (date = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date)
const todayDraft = (): Draft => ({ from: dayKey(), to: dayKey(), branchId: 'all', userId: 'all', turnId: 'all' })
const day = (value: string) => { const [year, month, date] = value.split('-'); return `${date}/${month}/${year}` }
function display(value: ReportValue, format: ReportFormat = 'text'): string {
  if (value === null || value === undefined || value === '') return 'Sin dato'
  if (format === 'money') return new Intl.NumberFormat('es-PE', { style: 'currency', currency: 'PEN' }).format(Number(value))
  if (format === 'number') return new Intl.NumberFormat('es-PE', { maximumFractionDigits: 2 }).format(Number(value))
  if (format === 'date') {
    const text = String(value)
    if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return day(text)
    const date = new Date(text)
    return Number.isNaN(date.getTime()) ? 'Sin fecha válida' : date.toLocaleString('es-PE', { timeZone: 'America/Lima', dateStyle: 'short', timeStyle: 'short' })
  }
  if (format === 'status') {
    const text = String(value).toLowerCase().replace(/_/g, ' ')
    return text.charAt(0).toUpperCase() + text.slice(1)
  }
  return String(value)
}
function toFilters(draft: Draft, section: ReportSection): Omit<ReportWorkspaceFilters, 'section' | 'page' | 'view'> {
  const turnFilters = section === 'VENTAS' || section === 'CAJA'
  return { from: draft.from, to: draft.to, branchId: draft.branchId === 'all' ? undefined : draft.branchId,
    userId: turnFilters && draft.userId !== 'all' ? draft.userId : undefined,
    turnId: turnFilters && draft.turnId !== 'all' ? draft.turnId : undefined }
}
const defaultView = (section: ReportSection) => section === 'CAJA' ? 'turns' : section === 'FONDOS' ? 'balances' : section === 'COMPRAS' ? 'orders' : section === 'INVENTARIO' ? 'lots' : 'sales'

export function ReportsWorkspace() {
  const { session } = useAuth()
  const token = session?.accessToken ?? ''
  const unauthorized = useHandleUnauthorized('Reportes')
  const [section, setSection] = useState<MainSection>('RESUMEN')
  const [funds, setFunds] = useState(false)
  const effectiveSection: ReportSection = section === 'CAJA' && funds ? 'FONDOS' : section
  const [draft, setDraft] = useState<Draft>(todayDraft)
  const [applied, setApplied] = useState(() => toFilters(todayDraft(), 'RESUMEN'))
  const [view, setView] = useState('sales')
  const [page, setPage] = useState(1)
  const [refresh, setRefresh] = useState(0)
  const [optionsRefresh, setOptionsRefresh] = useState(0)
  const [options, setOptions] = useState<ReportFilterOptions | null>(null)
  const [optionsLoading, setOptionsLoading] = useState(false)
  const [optionsError, setOptionsError] = useState('')
  const [report, setReport] = useState<WorkspaceReport | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState<ReportRow | null>(null)
  const [pdfAction, setPdfAction] = useState<'preview' | 'download' | null>(null)
  const [csvLoading, setCsvLoading] = useState(false)
  const requestNumber = useRef(0)
  const [preset, setPreset] = useState('TODAY')
  const hasTurnFilters = effectiveSection === 'VENTAS' || effectiveSection === 'CAJA'
  const dirty = JSON.stringify(toFilters(draft, effectiveSection)) !== JSON.stringify(applied)
  const validRange = !!draft.from && !!draft.to && draft.from <= draft.to

  useEffect(() => {
    if (!token || !validRange) return
    let current = true
    setOptionsLoading(true)
    setOptionsError('')
    const timer = setTimeout(() => {
      void reportWorkspaceService.options(token, {
        from: draft.from, to: draft.to, branchId: draft.branchId === 'all' ? undefined : draft.branchId,
        userId: draft.userId === 'all' ? undefined : draft.userId,
      }).then((result) => {
        if (!current) return
        setOptions(result)
        setDraft((previous) => previous.turnId !== 'all' && !result.turns.some((turn) => turn.id === previous.turnId)
          ? { ...previous, turnId: 'all' } : previous)
      }).catch((err: unknown) => {
        if (!current) return
        if (err instanceof ApiError && err.status === 401) void unauthorized()
        setOptionsError(err instanceof Error ? err.message : 'No se pudieron cargar los filtros.')
      }).finally(() => { if (current) setOptionsLoading(false) })
    }, 200)
    return () => { current = false; clearTimeout(timer) }
  }, [token, draft.from, draft.to, draft.branchId, draft.userId, validRange, optionsRefresh, unauthorized])

  useEffect(() => {
    if (!token) return
    let current = true
    const request = ++requestNumber.current
    setLoading(true)
    setError('')
    setSelected(null)
    void reportWorkspaceService.report(token, { ...applied, section: effectiveSection, view, page }).then((result) => {
      if (!current || request !== requestNumber.current) return
      if (page > result.pages) { setPage(result.pages); return }
      setReport(result)
    }).catch((err: unknown) => {
      if (!current) return
      if (err instanceof ApiError && err.status === 401) void unauthorized()
      setError(err instanceof Error ? err.message : 'No se pudo consultar el reporte.')
    }).finally(() => { if (current) setLoading(false) })
    return () => { current = false }
  }, [token, applied, effectiveSection, view, page, refresh, unauthorized])

  const activeOptions = useMemo(() => section === 'VENTAS'
    ? [{ key: 'sales', label: 'Ventas emitidas' }, { key: 'changes', label: 'Cambios y devoluciones' }]
    : section === 'COMPRAS' ? [{ key: 'orders', label: 'Órdenes' }, { key: 'payments', label: 'Pagos a proveedores' }]
    : section === 'CAJA' ? funds
      ? [{ key: 'balances', label: 'Saldos actuales' }, { key: 'movements', label: 'Movimientos de fondos' }]
      : [{ key: 'turns', label: 'Turnos' }, { key: 'movements', label: 'Movimientos de caja' }]
    : section === 'INVENTARIO' ? [{ key: 'lots', label: 'Lotes y vencimientos' }, { key: 'lowstock', label: 'Bajo stock' }]
    : [], [section, funds])

  function navigate(next: MainSection) {
    setSection(next); setFunds(false); setView(defaultView(next)); setPage(1)
    setApplied(scopeForNavigation(next))
  }
  function scopeForNavigation(next: ReportSection) {
    return toFilters(validRange ? draft : {
      ...draft, from: applied.from ?? dayKey(), to: applied.to ?? dayKey(),
      userId: applied.userId ?? 'all', turnId: applied.turnId ?? 'all',
    }, next)
  }
  function consult() {
    if (!validRange) return
    setPage(1); setApplied(toFilters(draft, effectiveSection)); setRefresh((value) => value + 1)
  }
  function periodPreset(value: string) {
    setPreset(value)
    const today = dayKey()
    const end = new Date(`${today}T12:00:00-05:00`)
    const start = new Date(end)
    if (value === 'YESTERDAY') { start.setUTCDate(start.getUTCDate() - 1); end.setUTCDate(end.getUTCDate() - 1) }
    if (value === 'WEEK') start.setUTCDate(start.getUTCDate() - 6)
    if (value === 'MONTH') start.setUTCDate(1)
    setDraft((previous) => ({ ...previous, from: dayKey(start), to: dayKey(end), turnId: 'all' }))
  }
  const current = report?.section === effectiveSection ? report : null
  const turn = options?.turns.find((entry) => entry.id === draft.turnId)
  const selectedColumns = current?.columns ?? []

  async function makePdf(action: 'preview' | 'download') {
    if (!current || !token) return
    const previewWindow = action === 'preview' ? window.open('about:blank', '_blank') : null
    if (action === 'preview' && !previewWindow) {
      toast.error('El navegador bloqueó la vista previa. Permite las ventanas emergentes para este sitio.')
      return
    }
    setPdfAction(action)
    try {
      const firstPage = current.page === 1
        ? current
        : await reportWorkspaceService.report(token, { ...applied, section: effectiveSection, view, page: 1 })
      if (firstPage.total > 5000) {
        throw new Error('Este reporte supera 5,000 filas. Reduce el período o filtra por sucursal, usuario o turno y vuelve a generarlo.')
      }
      const allRows = [...firstPage.rows]
      for (let pageNumber = 2; pageNumber <= firstPage.pages; pageNumber += 1) {
        const pageResult = await reportWorkspaceService.report(token, {
          ...applied,
          section: effectiveSection,
          view,
          page: pageNumber,
        })
        allRows.push(...pageResult.rows)
      }
      const reportForPdf = { ...firstPage, rows: allRows }
      const branchName = applied.branchId
        ? options?.branches.find((branch) => branch.id === applied.branchId)?.name ?? 'Sucursal seleccionada'
        : options?.canConsolidate ? 'Todas las sucursales' : session?.user.branchName ?? 'Mi sucursal'
      const userName = applied.userId
        ? options?.users.find((user) => user.id === applied.userId)?.name
        : undefined
      const turnName = applied.turnId
        ? options?.turns.find((entry) => entry.id === applied.turnId)
        : undefined
      const { createReportPdf } = await import('@/utils/reportPdf')
      const companyProfile = await companyService.getProfile(token).catch(() => null)
      const pdf = await createReportPdf(reportForPdf, {
        from: applied.from ?? firstPage.period.from,
        to: applied.to ?? firstPage.period.to,
        branch: branchName,
        user: userName,
        companyName: companyProfile?.company.nombreComercial || companyProfile?.company.razonSocial || session?.user.companyName,
        logoUrl: companyProfile?.company.logoUrl,
        turn: turnName ? `${turnName.cashRegister} · ${turnName.userName} · ${display(turnName.startedAt, 'date')}` : undefined,
      })
      const slug = current.title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'reporte'
      const filename = `${slug}-${applied.from ?? firstPage.period.from}-${applied.to ?? firstPage.period.to}.pdf`
      if (action === 'download') {
        pdf.save(filename)
        toast.success('PDF descargado', { description: `${allRows.length} registros incluidos.` })
      } else if (previewWindow) {
        const url = URL.createObjectURL(pdf.output('blob'))
        previewWindow.location.replace(url)
        window.setTimeout(() => URL.revokeObjectURL(url), 5 * 60 * 1000)
      }
    } catch (pdfError) {
      previewWindow?.close()
      toast.error('No se pudo generar el PDF', {
        description: pdfError instanceof Error ? pdfError.message : 'Inténtalo de nuevo.',
      })
    } finally {
      setPdfAction(null)
    }
  }

  async function exportCsv() {
    if (!current || !token || csvLoading) return
    setCsvLoading(true)
    try {
      const firstPage = current.page === 1
        ? current
        : await reportWorkspaceService.report(token, { ...applied, section: effectiveSection, view, page: 1 })
      if (firstPage.total > 10000) {
        throw new Error('El reporte supera 10,000 filas. Reduce el período o filtra por sucursal, usuario o turno.')
      }
      const allRows = [...firstPage.rows]
      for (let pageNumber = 2; pageNumber <= firstPage.pages; pageNumber += 1) {
        const result = await reportWorkspaceService.report(token, { ...applied, section: effectiveSection, view, page: pageNumber })
        allRows.push(...result.rows)
      }
      const escape = (value: unknown) => `"${String(value ?? '').replaceAll('"', '""')}"`
      const lines = [
        firstPage.columns.map((column) => escape(column.label)).join(','),
        ...allRows.map((row) => firstPage.columns.map((column) => escape(row.values[column.key])).join(',')),
      ]
      const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      const slug = current.title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'reporte'
      link.href = url
      link.download = `${slug}-${applied.from ?? firstPage.period.from}-${applied.to ?? firstPage.period.to}.csv`
      document.body.append(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
      toast.success('CSV descargado', { description: `${allRows.length} registros incluidos.` })
    } catch (error) {
      toast.error('No se pudo exportar el CSV', { description: error instanceof Error ? error.message : 'Inténtalo de nuevo.' })
    } finally {
      setCsvLoading(false)
    }
  }

  return <div className="mx-auto min-w-0 w-full max-w-[1600px] space-y-5 px-3 py-4 sm:px-5 lg:px-6">
    <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/70 bg-card p-4 shadow-sm sm:p-5">
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#1A4B6E]/10 text-[#1A4B6E]"><BarChart3 className="h-5 w-5" /></div>
        <div className="min-w-0"><h1 className="text-2xl font-bold tracking-tight text-foreground">Reportes</h1><p className="text-sm text-muted-foreground">Consulta la operación por período, sucursal y turno.</p></div>
      </div>
      <div className="flex flex-wrap gap-2">
        {current ? <>
          <Button variant="outline" size="sm" disabled={loading || csvLoading || pdfAction !== null} onClick={() => void exportCsv()}><FileSpreadsheet className="h-4 w-4" />{csvLoading ? 'Preparando CSV…' : 'Exportar CSV'}</Button>
          <Button variant="outline" size="sm" disabled={loading || pdfAction !== null} onClick={() => void makePdf('preview')}><Eye className="h-4 w-4" />{pdfAction === 'preview' ? 'Preparando vista…' : 'Ver / imprimir PDF'}</Button>
          <Button variant="primary" size="sm" disabled={loading || pdfAction !== null} onClick={() => void makePdf('download')}><Download className="h-4 w-4" />{pdfAction === 'download' ? 'Generando PDF…' : 'Descargar PDF'}</Button>
        </> : null}
        <Button variant="outline" size="sm" disabled={loading || pdfAction !== null} onClick={() => { setRefresh((value) => value + 1); setOptionsRefresh((value) => value + 1) }}><RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />Actualizar</Button>
      </div>
    </header>
    <nav aria-label="Secciones de reportes" className="flex gap-2 overflow-x-auto rounded-xl border border-border/70 bg-muted/30 p-2">
      {tabs.map(({ key, label, icon: Icon }) => <Button key={key} size="sm" variant={section === key ? 'primary' : 'outline'} className="min-h-10 shrink-0 gap-2 rounded-lg" aria-current={section === key ? 'page' : undefined} onClick={() => navigate(key)}><Icon className="h-4 w-4" />{label}</Button>)}
    </nav>
    <Card className="space-y-4 border-border/70 p-4 shadow-sm sm:p-5">
      <div className="flex items-start gap-3">
        <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground"><SlidersHorizontal className="h-4 w-4" /></div>
        <div><h2 className="text-sm font-semibold">Filtros del reporte</h2><p className="text-xs text-muted-foreground">Elige el período y el alcance antes de consultar.</p></div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2"><CalendarDays className="mr-1 h-4 w-4 text-muted-foreground" />{[
          ['TODAY', 'Hoy'], ['YESTERDAY', 'Ayer'], ['WEEK', 'Últimos 7 días'], ['MONTH', 'Este mes'],
        ].map(([key, label]) => <Button size="sm" className="rounded-lg" key={key} variant={preset === key ? 'primary' : 'outline'} onClick={() => periodPreset(key)}>{label}</Button>)}</div>
        {dirty ? <Badge variant="warning" className="min-h-7">Filtros sin aplicar</Badge> : <Badge variant="outline" className="min-h-7 bg-background">{applied.from ? day(applied.from) : ''} — {applied.to ? day(applied.to) : ''}</Badge>}
      </div>
      <div className={`grid gap-3 sm:grid-cols-2 min-[1000px]:grid-cols-3 ${hasTurnFilters ? 'min-[1700px]:grid-cols-5' : ''}`}>
        <div className="min-w-0 space-y-1"><Label htmlFor="report-branch">Sucursal</Label>
          {options?.canConsolidate ? <Select value={draft.branchId} onValueChange={(value) => setDraft((previous) => ({ ...previous, branchId: value, userId: 'all', turnId: 'all' }))}>
            <SelectTrigger id="report-branch" className="[&>span]:truncate"><SelectValue placeholder="Sucursal" /></SelectTrigger><SelectContent><SelectItem value="all">Todas las sucursales</SelectItem>{options.branches.map((branch) => <SelectItem key={branch.id} value={branch.id}>{branch.name}</SelectItem>)}</SelectContent>
          </Select> : <div id="report-branch" className="flex h-10 items-center rounded-md border bg-muted/30 px-3 text-sm">{session?.user.branchName ?? 'Mi sucursal'}</div>}
        </div>
        <div className="space-y-1"><Label htmlFor="report-from">Desde</Label><Input id="report-from" type="date" value={draft.from} max={draft.to} onChange={(event) => { setPreset('CUSTOM'); setDraft((previous) => ({ ...previous, from: event.target.value, turnId: 'all' })) }} /></div>
        <div className="space-y-1"><Label htmlFor="report-to">Hasta</Label><Input id="report-to" type="date" value={draft.to} min={draft.from} onChange={(event) => { setPreset('CUSTOM'); setDraft((previous) => ({ ...previous, to: event.target.value, turnId: 'all' })) }} /></div>
        {hasTurnFilters ? <>
          <div className="min-w-0 space-y-1"><Label htmlFor="report-user">Usuario / cajero</Label><Select value={draft.userId} disabled={optionsLoading} onValueChange={(value) => setDraft((previous) => ({ ...previous, userId: value, turnId: 'all' }))}><SelectTrigger id="report-user" className="[&>span]:truncate"><SelectValue placeholder="Todos los usuarios" /></SelectTrigger><SelectContent><SelectItem value="all">Todos los usuarios</SelectItem>{options?.users.map((user) => <SelectItem key={user.id} value={user.id}>{user.name}</SelectItem>)}</SelectContent></Select></div>
          <div className="min-w-0 space-y-1"><Label htmlFor="report-turn">Turno</Label><Select value={draft.turnId} disabled={optionsLoading} onValueChange={(value) => setDraft((previous) => ({ ...previous, turnId: value }))}><SelectTrigger id="report-turn" className="[&>span]:truncate"><SelectValue placeholder="Todos los turnos">{turn ? `${turn.cashRegister} · ${display(turn.startedAt, 'date')}` : 'Todos los turnos'}</SelectValue></SelectTrigger><SelectContent className="max-w-[min(38rem,90vw)]"><SelectItem value="all">Todos los turnos</SelectItem>{options?.turns.map((entry) => <SelectItem key={entry.id} value={entry.id}><span className="block font-medium">{entry.userName} · {entry.cashRegister}</span><span className="block text-xs text-muted-foreground">{display(entry.startedAt, 'date')} · {entry.branchName} · {display(entry.status, 'status')}</span></SelectItem>)}</SelectContent></Select></div>
        </> : null}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">{!validRange ? 'Revisa las fechas del período.' : optionsLoading ? 'Actualizando opciones de consulta…' : hasTurnFilters ? 'Los turnos corresponden al usuario, sucursal y fechas elegidos.' : effectiveSection === 'FONDOS' ? 'Los saldos son actuales; las fechas filtran los movimientos.' : effectiveSection === 'INVENTARIO' ? 'Stock actual. La fecha final es la referencia de vencimientos.' : 'Selecciona el alcance y pulsa Consultar.'}</p>
        <Button disabled={!validRange || optionsLoading || !!optionsError || loading} onClick={consult}>Consultar</Button>
      </div>
      {options?.turnsLimited && hasTurnFilters ? <p className="text-xs text-amber-700 dark:text-amber-300">Hay más de 500 turnos. Reduce el período o selecciona un usuario para encontrar el turno.</p> : null}
      {optionsError ? <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-destructive"><p>{optionsError}</p><Button size="sm" variant="outline" onClick={() => setOptionsRefresh((value) => value + 1)}>Reintentar filtros</Button></div> : null}
    </Card>

    {section === 'CAJA' ? <div className="flex flex-wrap gap-2">
      {[{ label: 'Cajas y turnos', value: false }, { label: 'Fondos por sucursal', value: true }].map((entry) => <Button key={entry.label} size="sm" variant={funds === entry.value ? 'primary' : 'outline'} onClick={() => {
        setFunds(entry.value); const target = entry.value ? 'FONDOS' : 'CAJA'; setView(defaultView(target)); setApplied(scopeForNavigation(target)); setPage(1)
      }}>{entry.label}</Button>)}
    </div> : null}
    {error ? <Card role="alert" className="space-y-3 border-destructive/40 p-4"><p className="font-medium">No se pudo consultar el reporte</p><p className="text-sm text-destructive">{error}</p><Button size="sm" variant="outline" onClick={() => setRefresh((value) => value + 1)}>Reintentar</Button></Card> : null}
    {loading ? <p role="status" className="text-sm text-muted-foreground">Consultando datos…</p> : null}
    {current && !error ? <div className={loading ? 'space-y-4 opacity-60' : 'space-y-4'} aria-busy={loading}>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">{current.metrics.map((metric, index) => <Card key={metric.label} className={`min-w-0 space-y-2 border-border/70 border-l-4 p-4 shadow-sm ${index % 4 === 0 ? 'border-l-[#1A4B6E]' : index % 4 === 1 ? 'border-l-emerald-500' : index % 4 === 2 ? 'border-l-violet-500' : 'border-l-amber-500'}`}><p className="text-xs font-medium leading-snug text-muted-foreground">{metric.label}</p><p className="break-words text-xl font-bold tabular-nums text-foreground sm:text-2xl">{display(metric.value, metric.format)}</p>{metric.help ? <p className="text-xs leading-relaxed text-muted-foreground">{metric.help}</p> : null}</Card>)}</div>
      {current.notes.length ? <details className="rounded-xl border bg-muted/20 px-4 py-3"><summary className="cursor-pointer text-sm font-medium">Cómo se calcula este reporte</summary><div className="mt-2 space-y-1">{current.notes.map((note) => <p key={note} className="text-xs leading-relaxed text-muted-foreground">{note}</p>)}</div></details> : null}
      {current.breakdown?.length ? <Card className="space-y-3 p-4"><h2 className="text-sm font-semibold">Pagos de las ventas originales</h2><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{current.breakdown.map((entry) => <div key={entry.label} className="flex items-center justify-between gap-3 rounded-lg border p-3 text-sm"><span>{entry.label}</span><span className="font-semibold tabular-nums">{display(entry.amount, 'money')}</span></div>)}</div></Card> : null}
      <Card className="min-w-0 overflow-hidden border-border/70 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b p-4"><h2 className="font-semibold">{current.title}</h2>{activeOptions.length ? <div className="flex flex-wrap gap-2">{activeOptions.map((entry) => <Button key={entry.key} size="sm" variant={view === entry.key ? 'primary' : 'outline'} disabled={loading} onClick={() => { setView(entry.key); setPage(1) }}>{entry.label}</Button>)}</div> : null}</div>
        {!current.rows.length ? <div className="space-y-1 p-8 text-center"><p className="font-medium">Sin resultados</p><p className="text-sm text-muted-foreground">No hay registros para los filtros aplicados.</p></div> : <div className="overflow-x-auto"><table className="w-full min-w-[680px] text-left text-sm"><thead className="sticky top-0 border-b bg-muted/50"><tr>{current.columns.map((column) => <th key={column.key} className={`px-4 py-3 text-xs font-semibold text-muted-foreground ${column.secondary ? 'hidden xl:table-cell' : ''} ${column.format === 'money' || column.format === 'number' ? 'text-right' : ''}`}>{column.label}</th>)}<th className="w-16 px-4 py-3"><span className="sr-only">Detalle</span></th></tr></thead><tbody className="divide-y">{current.rows.map((row) => <tr key={row.id} className="transition-colors hover:bg-muted/30">{current.columns.map((column) => <td key={column.key} className={`px-4 py-3 align-top ${column.secondary ? 'hidden xl:table-cell' : ''} ${column.format === 'money' || column.format === 'number' ? 'whitespace-nowrap text-right tabular-nums' : 'max-w-[18rem] break-words'}`}>{column.format === 'status' ? <Badge variant="outline">{display(row.values[column.key], column.format)}</Badge> : display(row.values[column.key], column.format)}</td>)}<td className="px-3 py-2"><Button size="sm" variant="outline" disabled={loading} aria-label={`Ver detalle de ${String(Object.values(row.values)[0] ?? 'registro')}`} onClick={() => setSelected(row)}><Eye className="h-4 w-4" /><span className="hidden sm:inline">Detalle</span></Button></td></tr>)}</tbody></table></div>}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3"><p className="text-xs text-muted-foreground">{current.total} registros · Página {current.page} de {current.pages}</p><div className="flex gap-2"><Button size="sm" variant="outline" disabled={loading || current.page <= 1} onClick={() => setPage(page - 1)}><ChevronLeft className="h-4 w-4" />Anterior</Button><Button size="sm" variant="outline" disabled={loading || current.page >= current.pages} onClick={() => setPage(page + 1)}>Siguiente<ChevronRight className="h-4 w-4" /></Button></div></div>
      </Card>
    </div> : null}
    <SidePanel open={!!selected} onOpenChange={(open) => { if (!open) setSelected(null) }}><SidePanelContent className="flex h-full w-full flex-col sm:max-w-xl">
      <div className="flex items-center justify-between gap-3 border-b px-6 py-4"><div><h2 className="font-semibold">Detalle del reporte</h2><p className="text-xs text-muted-foreground">{current?.title}</p></div><SidePanelClose asChild><Button size="icon" variant="outline" aria-label="Cerrar detalle"><X className="h-4 w-4" /></Button></SidePanelClose></div>
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">{selected ? <dl className="space-y-3">{[
        ...selectedColumns.map((column) => ({ label: column.label, value: selected.values[column.key], format: column.format })), ...(selected.details ?? []),
      ].map((entry, index) => <div key={`${entry.label}-${index}`} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] gap-3 border-b pb-3 text-sm"><dt className="break-words text-muted-foreground">{entry.label}</dt><dd className="break-words text-right font-medium">{display(entry.value, entry.format)}</dd></div>)}</dl> : null}</div>
    </SidePanelContent></SidePanel>
  </div>
}
