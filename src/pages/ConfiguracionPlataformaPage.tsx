import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Building2, Check, CircleDollarSign, GitBranch, LoaderCircle, MessageCircle, RefreshCw, Save, Settings2, Store } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useAuth } from '@/hooks/useAuth'
import { PlansLimitsPanel } from '@/components/admin-pos/PlansLimitsPanel'
import { PlatformSupportPanel } from '@/components/admin-pos/PlatformSupportPanel'
import { adminPosService } from '@/services/adminPosService'
import type { EmpresaDetail, EmpresaListItem, EmpresaSucursalListItem } from '@/types/admin-pos'

type BranchForm = { codigo: string; nombre: string; direccion: string; telefono: string; email: string }
const emptyBranch: BranchForm = { codigo: '', nombre: '', direccion: '', telefono: '', email: '' }

export function ConfiguracionPlataformaPage() {
  const { session } = useAuth()
  const token = session?.accessToken ?? ''
  const [companies, setCompanies] = useState<EmpresaListItem[]>([])
  const [companyId, setCompanyId] = useState('')
  const [company, setCompany] = useState<EmpresaDetail | null>(null)
  const [branches, setBranches] = useState<EmpresaSucursalListItem[]>([])
  const [loadingCompanies, setLoadingCompanies] = useState(false)
  const [loadingCompany, setLoadingCompany] = useState(false)
  const [savingCompany, setSavingCompany] = useState(false)
  const [savingBranch, setSavingBranch] = useState(false)
  const [error, setError] = useState('')
  const [companyForm, setCompanyForm] = useState({ razonSocial: '', nombreComercial: '', email: '', telefono: '', direccion: '' })
  const [companyDirty, setCompanyDirty] = useState(false)
  const [branchToEdit, setBranchToEdit] = useState<EmpresaSucursalListItem | null>(null)
  const [branchForm, setBranchForm] = useState<BranchForm>(emptyBranch)

  const loadCompanies = useCallback(async () => {
    if (!token) return
    setLoadingCompanies(true)
    try {
      const rows = await adminPosService.listEmpresas(token)
      setCompanies(rows)
      setCompanyId((current) => current && rows.some((row) => row.id === current) ? current : rows[0]?.id ?? '')
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'No se pudieron cargar las empresas.') }
    finally { setLoadingCompanies(false) }
  }, [token])

  const loadSelectedCompany = useCallback(async () => {
    if (!token || !companyId) { setCompany(null); setBranches([]); return }
    setLoadingCompany(true); setError('')
    try {
      const [detail, branchRows] = await Promise.all([
        adminPosService.getEmpresa(token, companyId),
        adminPosService.listEmpresaSucursales(token, companyId),
      ])
      setCompany(detail)
      setCompanyForm({ razonSocial: detail.razonSocial, nombreComercial: detail.nombreComercial ?? '', email: detail.email ?? '', telefono: detail.telefono ?? '', direccion: detail.direccion ?? '' })
      setCompanyDirty(false)
      setBranches(branchRows)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'No se pudo cargar la empresa seleccionada.') }
    finally { setLoadingCompany(false) }
  }, [token, companyId])

  useEffect(() => { void loadCompanies() }, [loadCompanies])
  useEffect(() => { void loadSelectedCompany() }, [loadSelectedCompany])

  async function saveCompany(event: FormEvent) {
    event.preventDefault()
    if (!company || !token || !companyDirty) return
    setSavingCompany(true)
    try {
      const updated = await adminPosService.updateEmpresa(token, company.id, {
        razonSocial: companyForm.razonSocial.trim(),
        nombreComercial: companyForm.nombreComercial.trim() || null,
        email: companyForm.email.trim() || null,
        telefono: companyForm.telefono.trim() || null,
        direccion: companyForm.direccion.trim() || null,
      })
      setCompany(updated); setCompanyDirty(false)
      setCompanies((rows) => rows.map((row) => row.id === updated.id ? { ...row, razonSocial: updated.razonSocial, nombreComercial: updated.nombreComercial } : row))
      toast.success('Datos de empresa actualizados.')
    } catch (cause) { toast.error(cause instanceof Error ? cause.message : 'No se pudo actualizar la empresa.') }
    finally { setSavingCompany(false) }
  }

  function openBranch(branch: EmpresaSucursalListItem) {
    setBranchToEdit(branch)
    setBranchForm({ codigo: branch.codigo, nombre: branch.nombre, direccion: branch.direccion ?? '', telefono: branch.telefono ?? '', email: branch.email ?? '' })
  }

  async function saveBranch(event: FormEvent) {
    event.preventDefault()
    if (!token || !companyId || !branchToEdit) return
    setSavingBranch(true)
    try {
      const updated = await adminPosService.updateEmpresaSucursal(token, companyId, branchToEdit.id, {
        codigo: branchForm.codigo.trim(), nombre: branchForm.nombre.trim(), direccion: branchForm.direccion.trim() || null,
        telefono: branchForm.telefono.trim() || null, email: branchForm.email.trim() || null,
      })
      setBranches((rows) => rows.map((row) => row.id === updated.id ? updated : row))
      setBranchToEdit(null)
      toast.success('Datos de sucursal actualizados.')
    } catch (cause) { toast.error(cause instanceof Error ? cause.message : 'No se pudo actualizar la sucursal.') }
    finally { setSavingBranch(false) }
  }

  const companySelector = <div className="flex w-full flex-col gap-2 sm:w-auto sm:min-w-80"><Label htmlFor="platform-config-company">Empresa</Label><Select value={companyId || undefined} onValueChange={setCompanyId} disabled={loadingCompanies || companies.length === 0}><SelectTrigger id="platform-config-company"><SelectValue placeholder="Selecciona una empresa" /></SelectTrigger><SelectContent>{companies.map((row) => <SelectItem key={row.id} value={row.id}>{row.nombreComercial || row.razonSocial}</SelectItem>)}</SelectContent></Select></div>

  return <div className="mx-auto w-full max-w-[1500px] space-y-5 px-3 py-4 sm:px-5 lg:px-6">
    <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-card p-4 shadow-sm sm:p-5"><div className="flex items-center gap-3"><span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#1A4B6E]/10 text-[#1A4B6E]"><Settings2 className="h-5 w-5" /></span><div><h1 className="text-2xl font-bold tracking-tight">Configuración</h1><p className="text-sm text-muted-foreground">Consulta y actualiza los datos de las empresas administradas en la plataforma.</p></div></div><div className="flex items-end gap-2">{companySelector}<Button variant="outline" size="sm" onClick={() => { void loadCompanies(); void loadSelectedCompany() }} disabled={loadingCompanies || loadingCompany}><RefreshCw className={`h-4 w-4 ${(loadingCompanies || loadingCompany) ? 'animate-spin' : ''}`} />Actualizar</Button></div></header>
    {error ? <div role="alert" className="rounded-xl border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">{error}</div> : null}
    {!loadingCompanies && companies.length === 0 ? <Card><CardContent className="py-12 text-center"><Building2 className="mx-auto mb-3 h-9 w-9 text-muted-foreground" /><p className="font-medium">Todavía no hay empresas registradas.</p><p className="mt-1 text-sm text-muted-foreground">Crea una empresa desde el módulo Empresas para configurar sus datos y sucursales.</p></CardContent></Card> : <Tabs defaultValue="empresa" className="space-y-4">
      <TabsList className="flex h-auto w-full gap-1 overflow-x-auto rounded-xl border border-border/70 bg-muted/30 p-2 sm:w-fit"><TabsTrigger value="empresa" className="min-h-10 gap-2 rounded-lg px-4"><Building2 className="h-4 w-4" />Empresa</TabsTrigger><TabsTrigger value="sucursales" className="min-h-10 gap-2 rounded-lg px-4"><GitBranch className="h-4 w-4" />Sucursales</TabsTrigger><TabsTrigger value="planes" className="min-h-10 gap-2 rounded-lg px-4"><CircleDollarSign className="h-4 w-4" />Planes y límites</TabsTrigger><TabsTrigger value="soporte" className="min-h-10 gap-2 rounded-lg px-4"><MessageCircle className="h-4 w-4" />Soporte</TabsTrigger></TabsList>
      <TabsContent value="empresa"><Card className="border-border/70 shadow-sm"><CardHeader><CardTitle>Datos de empresa</CardTitle><CardDescription>Selecciona una empresa para revisar su información. Los cambios quedan registrados en auditoría.</CardDescription></CardHeader><CardContent>{loadingCompany ? <div className="flex justify-center py-12"><LoaderCircle className="h-6 w-6 animate-spin" /></div> : company ? <form onSubmit={saveCompany} className="space-y-5"><div className="grid gap-4 sm:grid-cols-2"><div className="space-y-1"><Label htmlFor="config-legal">Razón social *</Label><Input id="config-legal" required value={companyForm.razonSocial} onChange={(e) => { setCompanyForm({ ...companyForm, razonSocial: e.target.value }); setCompanyDirty(true) }} /></div><div className="space-y-1"><Label htmlFor="config-trade">Nombre comercial</Label><Input id="config-trade" value={companyForm.nombreComercial} onChange={(e) => { setCompanyForm({ ...companyForm, nombreComercial: e.target.value }); setCompanyDirty(true) }} /></div><div className="space-y-1"><Label>RUC / documento</Label><Input value={company.numeroDocumento} readOnly disabled /></div><div className="space-y-1"><Label>Tipo de negocio</Label><Input value={company.tipoEmpresa.nombre} readOnly disabled /></div><div className="space-y-1"><Label htmlFor="config-email">Correo</Label><Input id="config-email" type="email" value={companyForm.email} onChange={(e) => { setCompanyForm({ ...companyForm, email: e.target.value }); setCompanyDirty(true) }} /></div><div className="space-y-1"><Label htmlFor="config-phone">Teléfono</Label><Input id="config-phone" value={companyForm.telefono} onChange={(e) => { setCompanyForm({ ...companyForm, telefono: e.target.value }); setCompanyDirty(true) }} /></div><div className="space-y-1 sm:col-span-2"><Label htmlFor="config-address">Dirección fiscal</Label><Input id="config-address" value={companyForm.direccion} onChange={(e) => { setCompanyForm({ ...companyForm, direccion: e.target.value }); setCompanyDirty(true) }} /></div></div><div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4"><div className="flex flex-wrap gap-2 text-xs text-muted-foreground"><Badge variant={company.activo ? 'success' : 'outline'}>{company.activo ? 'Activa' : 'Inactiva'}</Badge><span>{company.sucursalesCount} sucursales</span><span>{company.usuariosCount} usuarios</span></div><Button type="submit" disabled={!companyDirty || savingCompany}>{savingCompany ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}Guardar cambios</Button></div></form> : <p className="py-10 text-center text-sm text-muted-foreground">Selecciona una empresa para ver sus datos.</p>}</CardContent></Card></TabsContent>
      <TabsContent value="sucursales"><Card className="border-border/70 shadow-sm"><CardHeader><div className="flex flex-wrap items-start justify-between gap-2"><div><CardTitle className="flex items-center gap-2"><Store className="h-5 w-5 text-primary" />Sucursales</CardTitle><CardDescription>Datos de contacto y dirección de las sucursales de la empresa seleccionada. La creación y el estado se administran desde Empresas.</CardDescription></div>{company ? <Badge variant="outline">{branches.length} sucursales</Badge> : null}</div></CardHeader><CardContent>{loadingCompany ? <div className="flex justify-center py-12"><LoaderCircle className="h-6 w-6 animate-spin" /></div> : !company ? <p className="py-10 text-center text-sm text-muted-foreground">Selecciona una empresa.</p> : branches.length === 0 ? <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">Esta empresa todavía no tiene sucursales.</p> : <><div className="space-y-2 sm:hidden">{branches.map((branch) => <div key={branch.id} className="rounded-xl border p-3"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="font-semibold">{branch.nombre} {branch.esPrincipal ? <Badge variant="outline">Principal</Badge> : null}</p><p className="text-xs text-muted-foreground">{branch.codigo} · {branch.direccion || 'Sin dirección'}</p><p className="text-xs text-muted-foreground">{[branch.telefono, branch.email].filter(Boolean).join(' · ') || 'Sin datos de contacto'}</p></div><Button variant="outline" size="sm" onClick={() => openBranch(branch)}>Editar</Button></div></div>)}</div><div className="hidden overflow-x-auto sm:block"><table className="w-full min-w-[760px] text-left text-sm"><thead className="border-y bg-muted/40 text-xs text-muted-foreground"><tr><th className="px-4 py-3">Sucursal</th><th className="px-4 py-3">Código</th><th className="px-4 py-3">Dirección</th><th className="px-4 py-3">Contacto</th><th className="px-4 py-3">Estado</th><th className="px-4 py-3 text-right">Acción</th></tr></thead><tbody className="divide-y">{branches.map((branch) => <tr key={branch.id} className="hover:bg-muted/20"><td className="px-4 py-3 font-medium">{branch.nombre}{branch.esPrincipal ? <Badge className="ml-2" variant="outline">Principal</Badge> : null}</td><td className="px-4 py-3"><Badge variant="outline">{branch.codigo}</Badge></td><td className="px-4 py-3">{branch.direccion || '—'}</td><td className="px-4 py-3">{[branch.telefono, branch.email].filter(Boolean).join(' · ') || '—'}</td><td className="px-4 py-3"><Badge variant={branch.activo ? 'success' : 'outline'}>{branch.activo ? 'Activa' : 'Inactiva'}</Badge></td><td className="px-4 py-3 text-right"><Button variant="outline" size="sm" onClick={() => openBranch(branch)}>Editar datos</Button></td></tr>)}</tbody></table></div></>}</CardContent></Card></TabsContent>
      <TabsContent value="planes"><PlansLimitsPanel token={token} companies={companies} /></TabsContent>
      <TabsContent value="soporte"><PlatformSupportPanel /></TabsContent>
    </Tabs>}
    <Dialog open={!!branchToEdit} onOpenChange={(open) => { if (!open) setBranchToEdit(null) }}><DialogContent><DialogHeader><DialogTitle>Editar datos de sucursal</DialogTitle><DialogDescription>Actualiza el nombre y los datos de contacto. El estado se conserva desde Empresas.</DialogDescription></DialogHeader><form onSubmit={saveBranch} className="space-y-3"><div className="grid gap-3 sm:grid-cols-2"><div className="space-y-1"><Label htmlFor="branch-code">Código</Label><Input id="branch-code" required value={branchForm.codigo} onChange={(e) => setBranchForm({ ...branchForm, codigo: e.target.value })} /></div><div className="space-y-1"><Label htmlFor="branch-name">Nombre</Label><Input id="branch-name" required value={branchForm.nombre} onChange={(e) => setBranchForm({ ...branchForm, nombre: e.target.value })} /></div><div className="space-y-1 sm:col-span-2"><Label htmlFor="branch-address">Dirección</Label><Input id="branch-address" value={branchForm.direccion} onChange={(e) => setBranchForm({ ...branchForm, direccion: e.target.value })} /></div><div className="space-y-1"><Label htmlFor="branch-phone">Teléfono</Label><Input id="branch-phone" value={branchForm.telefono} onChange={(e) => setBranchForm({ ...branchForm, telefono: e.target.value })} /></div><div className="space-y-1"><Label htmlFor="branch-email">Correo</Label><Input id="branch-email" type="email" value={branchForm.email} onChange={(e) => setBranchForm({ ...branchForm, email: e.target.value })} /></div></div><DialogFooter><Button variant="outline" type="button" onClick={() => setBranchToEdit(null)}>Cancelar</Button><Button type="submit" disabled={savingBranch}>{savingBranch ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}Guardar cambios</Button></DialogFooter></form></DialogContent></Dialog>
  </div>
}
