import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Building2, CircleDollarSign, LoaderCircle, Pencil, Plus, Save, Store, Users, Warehouse } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { adminPosService } from '@/services/adminPosService'
import type { CompanySubscription, EmpresaListItem, SubscriptionPlan } from '@/types/admin-pos'

type Props = { token: string; companies: EmpresaListItem[] }
type PlanForm = { codigo: string; nombre: string; descripcion: string; precioMensual: string; maxSucursales: string; maxUsuarios: string; maxCajas: string; precioSucursalAdicional: string; activo: boolean }
const defaultForm: PlanForm = { codigo: 'BASICO', nombre: 'Básico', descripcion: '', precioMensual: '59.90', maxSucursales: '', maxUsuarios: '', maxCajas: '', precioSucursalAdicional: '0', activo: true }

export function PlansLimitsPanel({ token, companies }: Props) {
  const [plans, setPlans] = useState<SubscriptionPlan[]>([])
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<SubscriptionPlan | null>(null)
  const [form, setForm] = useState<PlanForm>(defaultForm)
  const [companyId, setCompanyId] = useState('')
  const [assignment, setAssignment] = useState<CompanySubscription | null>(null)
  const [planId, setPlanId] = useState('SIN_PLAN')
  const [assignmentLoading, setAssignmentLoading] = useState(false)
  const [assigning, setAssigning] = useState(false)
  const selectedPlan = plans.find((plan) => plan.id === planId) ?? null
  const selectedPlanOverLimit = Boolean(selectedPlan && assignment && (
    assignment.uso.sucursales > selectedPlan.maxSucursales
    || assignment.uso.usuarios > selectedPlan.maxUsuarios
    || assignment.uso.cajas > selectedPlan.maxCajas
  ))

  const loadPlans = useCallback(async () => {
    if (!token) return
    setLoading(true)
    try { setPlans(await adminPosService.listSubscriptionPlans(token)) }
    catch (error) { toast.error(error instanceof Error ? error.message : 'No se pudo cargar el catálogo de planes.') }
    finally { setLoading(false) }
  }, [token])
  const loadAssignment = useCallback(async () => {
    if (!token || !companyId) { setAssignment(null); setPlanId('SIN_PLAN'); return }
    setAssignmentLoading(true)
    try {
      const result = await adminPosService.getCompanySubscription(token, companyId)
      setAssignment(result); setPlanId(result.planId ?? 'SIN_PLAN')
    } catch (error) { toast.error(error instanceof Error ? error.message : 'No se pudo consultar la asignación.') }
    finally { setAssignmentLoading(false) }
  }, [token, companyId])
  useEffect(() => { void loadPlans() }, [loadPlans])
  useEffect(() => { void loadAssignment() }, [loadAssignment])

  function openEditor(plan?: SubscriptionPlan) {
    setEditing(plan ?? null)
    setForm(plan ? {
      codigo: plan.codigo, nombre: plan.nombre, descripcion: plan.descripcion ?? '', precioMensual: String(plan.precioMensual),
      maxSucursales: String(plan.maxSucursales), maxUsuarios: String(plan.maxUsuarios), maxCajas: String(plan.maxCajas),
      precioSucursalAdicional: String(plan.precioSucursalAdicional), activo: plan.activo,
    } : { ...defaultForm })
    setDialogOpen(true)
  }

  async function savePlan(event: FormEvent) {
    event.preventDefault()
    const payload = {
      codigo: form.codigo.trim().toUpperCase().replace(/\s+/g, '_'), nombre: form.nombre.trim(),
      descripcion: form.descripcion.trim() || null, precioMensual: Number(form.precioMensual),
      maxSucursales: Number(form.maxSucursales), maxUsuarios: Number(form.maxUsuarios), maxCajas: Number(form.maxCajas),
      precioSucursalAdicional: Number(form.precioSucursalAdicional || 0), activo: form.activo,
    }
    if (![payload.precioMensual, payload.precioSucursalAdicional].every((value) => Number.isFinite(value) && value >= 0)
      || ![payload.maxSucursales, payload.maxUsuarios, payload.maxCajas].every((value) => Number.isInteger(value) && value > 0)) {
      toast.error('Define precios no negativos y cantidades enteras mayores a cero para sucursales incluidas, usuarios y cajas.')
      return
    }
    setSaving(true)
    try {
      if (editing) {
        const { codigo: _codigo, ...updatePayload } = payload
        void _codigo
        await adminPosService.updateSubscriptionPlan(token, editing.id, updatePayload)
      } else await adminPosService.createSubscriptionPlan(token, payload)
      toast.success(editing ? 'Plan actualizado.' : 'Plan creado.')
      setDialogOpen(false); await loadPlans(); await loadAssignment()
    } catch (error) { toast.error(error instanceof Error ? error.message : 'No se pudo guardar el plan.') }
    finally { setSaving(false) }
  }

  async function assignPlan() {
    if (!companyId) return
    setAssigning(true)
    try {
      const result = await adminPosService.assignCompanyPlan(token, companyId, planId === 'SIN_PLAN' ? null : planId)
      setAssignment(result); setPlanId(result.planId ?? 'SIN_PLAN')
      toast.success(result.plan ? `Plan ${result.plan.nombre} asignado.` : 'Se quitó el plan de la empresa.')
    } catch (error) { toast.error(error instanceof Error ? error.message : 'No se pudo asignar el plan.') }
    finally { setAssigning(false) }
  }

  return <div className="space-y-4">
    <Tabs defaultValue="catalogo" className="space-y-4">
      <TabsList className="flex h-auto w-full gap-1 overflow-x-auto rounded-xl border bg-muted/30 p-2 sm:w-fit"><TabsTrigger value="catalogo" className="min-h-10 gap-2 rounded-lg px-4"><CircleDollarSign className="h-4 w-4" />Catálogo</TabsTrigger><TabsTrigger value="asignacion" className="min-h-10 gap-2 rounded-lg px-4"><Building2 className="h-4 w-4" />Asignación por empresa</TabsTrigger></TabsList>
      <TabsContent value="catalogo"><Card className="border-border/70 shadow-sm"><CardHeader><div className="flex flex-wrap items-center justify-between gap-3"><div><CardTitle>Planes y límites</CardTitle><CardDescription>Configura precio mensual, sucursales incluidas, usuarios y cajas. Los cargos por sucursal adicional son informativos; el sistema exige respetar los límites del plan. Los comprobantes electrónicos no tienen límite por plan.</CardDescription></div><Button onClick={() => openEditor()}><Plus className="h-4 w-4" />Crear plan</Button></div></CardHeader><CardContent>{loading ? <div className="flex justify-center py-10"><LoaderCircle className="h-6 w-6 animate-spin" /></div> : plans.length === 0 ? <div className="rounded-xl border border-dashed p-8 text-center"><p className="font-medium">Aún no hay planes guardados.</p><p className="mt-1 text-sm text-muted-foreground">El primer formulario viene preparado como Básico a S/ 59.90; completa los límites antes de guardarlo.</p></div> : <><div className="space-y-3 md:hidden">{plans.map((plan) => <div key={plan.id} className="space-y-3 rounded-xl border p-4"><div className="flex items-start justify-between gap-2"><div><div className="flex items-center gap-2"><h3 className="font-semibold">{plan.nombre}</h3><Badge variant={plan.activo ? 'success' : 'outline'}>{plan.activo ? 'Activo' : 'Inactivo'}</Badge></div><p className="text-xs text-muted-foreground">{plan.codigo} · {plan.empresasCount} empresas</p></div><Button variant="outline" size="sm" onClick={() => openEditor(plan)}><Pencil className="h-4 w-4" />Editar</Button></div><p className="text-lg font-bold">S/ {plan.precioMensual.toFixed(2)} <span className="text-xs font-normal text-muted-foreground">al mes</span></p><div className="grid grid-cols-3 gap-2 text-xs"><div className="rounded-lg bg-muted/40 p-2"><Store className="mb-1 h-4 w-4 text-primary" />{plan.maxSucursales} incluidas</div><div className="rounded-lg bg-muted/40 p-2"><Users className="mb-1 h-4 w-4 text-primary" />{plan.maxUsuarios} usuarios</div><div className="rounded-lg bg-muted/40 p-2"><Warehouse className="mb-1 h-4 w-4 text-primary" />{plan.maxCajas} cajas</div></div><p className="text-xs text-muted-foreground">Sucursal adicional: S/ {plan.precioSucursalAdicional.toFixed(2)}{plan.descripcion ? ` · ${plan.descripcion}` : ''}</p></div>)}</div><div className="hidden overflow-x-auto md:block"><table className="w-full min-w-[860px] text-left text-sm"><thead className="border-y bg-muted/40 text-xs text-muted-foreground"><tr><th className="px-4 py-3">Plan</th><th className="px-4 py-3 text-right">Mensual</th><th className="px-4 py-3 text-right">Sucursales incluidas</th><th className="px-4 py-3 text-right">Usuarios</th><th className="px-4 py-3 text-right">Cajas</th><th className="px-4 py-3 text-right">Empresas</th><th className="px-4 py-3">Estado</th><th /></tr></thead><tbody className="divide-y">{plans.map((plan) => <tr key={plan.id} className="hover:bg-muted/20"><td className="px-4 py-3"><p className="font-medium">{plan.nombre}</p><p className="text-xs text-muted-foreground">{plan.codigo}{plan.descripcion ? ` · ${plan.descripcion}` : ''}</p></td><td className="px-4 py-3 text-right font-semibold tabular-nums">S/ {plan.precioMensual.toFixed(2)}</td><td className="px-4 py-3 text-right tabular-nums">{plan.maxSucursales}</td><td className="px-4 py-3 text-right tabular-nums">{plan.maxUsuarios}</td><td className="px-4 py-3 text-right tabular-nums">{plan.maxCajas}</td><td className="px-4 py-3 text-right tabular-nums">{plan.empresasCount}</td><td className="px-4 py-3"><Badge variant={plan.activo ? 'success' : 'outline'}>{plan.activo ? 'Activo' : 'Inactivo'}</Badge></td><td className="px-4 py-3 text-right"><Button variant="outline" size="sm" onClick={() => openEditor(plan)}><Pencil className="h-4 w-4" />Editar</Button></td></tr>)}</tbody></table></div></>}</CardContent></Card></TabsContent>
      <TabsContent value="asignacion"><Card className="border-border/70 shadow-sm"><CardHeader><CardTitle>Asignación por empresa</CardTitle><CardDescription>Elige una empresa, revisa el uso actual y asígnale un plan. Sin plan asignado, la plataforma no aplica estos topes.</CardDescription></CardHeader><CardContent className="space-y-5">{companies.length === 0 ? <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">No hay empresas registradas.</p> : <><div className="max-w-xl space-y-1"><Label>Empresa</Label><Select value={companyId || undefined} onValueChange={setCompanyId}><SelectTrigger><SelectValue placeholder="Selecciona empresa" /></SelectTrigger><SelectContent>{companies.map((company) => <SelectItem key={company.id} value={company.id}>{company.nombreComercial || company.razonSocial}</SelectItem>)}</SelectContent></Select></div>{assignmentLoading ? <div className="flex justify-center py-6"><LoaderCircle className="h-5 w-5 animate-spin" /></div> : assignment ? <><div className="grid gap-3 sm:grid-cols-3">{([{ field: 'sucursales', label: 'Sucursales', limit: 'maxSucursales', icon: Store }, { field: 'usuarios', label: 'Usuarios', limit: 'maxUsuarios', icon: Users }, { field: 'cajas', label: 'Cajas', limit: 'maxCajas', icon: Warehouse }] as const).map(({ field, label, limit, icon: Icon }) => <div key={field} className="rounded-xl border p-4"><Icon className="mb-2 h-5 w-5 text-primary" /><p className="text-xs text-muted-foreground">{label} activas</p><p className="text-lg font-semibold tabular-nums">{assignment.uso[field]}{assignment.plan ? <span className="text-sm font-normal text-muted-foreground"> / {assignment.plan[limit]}</span> : null}</p></div>)}</div><div className="max-w-xl space-y-1"><Label>Plan contratado</Label><Select value={planId} onValueChange={setPlanId}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="SIN_PLAN">Sin plan asignado</SelectItem>{plans.filter((plan) => plan.activo).map((plan) => <SelectItem key={plan.id} value={plan.id}>{plan.nombre} · S/ {plan.precioMensual.toFixed(2)}/mes</SelectItem>)}</SelectContent></Select></div>{selectedPlanOverLimit ? <div role="alert" className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-900 dark:text-amber-200"><p className="font-semibold">El uso actual supera este plan.</p><p className="mt-1">Reduce sucursales, usuarios o cajas activas antes de asignarlo. Los cargos por sucursal adicional todavía no habilitan exceder el límite.</p></div> : null}{assignment.plan ? <div className="rounded-xl border border-primary/20 bg-primary/5 p-4 text-sm"><p className="font-semibold">{assignment.plan.nombre} · S/ {assignment.plan.precioMensual.toFixed(2)} mensuales</p><p className="mt-1 text-muted-foreground">Incluye hasta {assignment.plan.maxSucursales} sucursales, {assignment.plan.maxUsuarios} usuarios y {assignment.plan.maxCajas} cajas activas. Comprobantes electrónicos sin límite.</p><p className="mt-1 text-muted-foreground">El cargo adicional mostrado es informativo; hoy no permite superar el límite incluido.</p></div> : <div className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">La empresa todavía no tiene un plan y no se le aplican estos límites.</div>}<Button onClick={() => void assignPlan()} disabled={assigning || selectedPlanOverLimit || planId === (assignment.planId ?? 'SIN_PLAN')}>{assigning ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}Guardar asignación</Button></> : null}</>}</CardContent></Card></TabsContent>
    </Tabs>
    <Dialog open={dialogOpen} onOpenChange={setDialogOpen}><DialogContent className="max-w-2xl"><DialogHeader><DialogTitle>{editing ? 'Editar plan' : 'Crear plan'}</DialogTitle><DialogDescription>Define los límites incluidos. No se limita la cantidad de comprobantes.</DialogDescription></DialogHeader><form onSubmit={savePlan} className="space-y-4"><div className="grid gap-3 sm:grid-cols-2"><div className="space-y-1"><Label htmlFor="plan-code">Código *</Label><Input id="plan-code" required disabled={!!editing} value={form.codigo} onChange={(e) => setForm({ ...form, codigo: e.target.value })} /></div><div className="space-y-1"><Label htmlFor="plan-name">Nombre *</Label><Input id="plan-name" required value={form.nombre} onChange={(e) => setForm({ ...form, nombre: e.target.value })} /></div><div className="space-y-1"><Label htmlFor="plan-price">Precio mensual (S/) *</Label><Input id="plan-price" type="number" min="0" step="0.01" required value={form.precioMensual} onChange={(e) => setForm({ ...form, precioMensual: e.target.value })} /></div><div className="space-y-1"><Label htmlFor="plan-extra-branch">Sucursal adicional (S/)</Label><Input id="plan-extra-branch" type="number" min="0" step="0.01" value={form.precioSucursalAdicional} onChange={(e) => setForm({ ...form, precioSucursalAdicional: e.target.value })} /></div>{([{ key: 'maxSucursales', label: 'Máximo de sucursales' }, { key: 'maxUsuarios', label: 'Máximo de usuarios' }, { key: 'maxCajas', label: 'Máximo de cajas' }] as const).map(({ key, label }) => <div key={key} className="space-y-1"><Label htmlFor={`plan-${key}`}>{label} *</Label><Input id={`plan-${key}`} type="number" min="1" step="1" required value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} /></div>)}<div className="space-y-1 sm:col-span-2"><Label htmlFor="plan-description">Descripción</Label><Input id="plan-description" value={form.descripcion} onChange={(e) => setForm({ ...form, descripcion: e.target.value })} /></div></div><div className="flex items-center justify-between rounded-xl border p-3"><div><p className="text-sm font-medium">Disponible para asignaciones</p><p className="text-xs text-muted-foreground">Desactivarlo no lo quita de empresas que ya lo tienen.</p></div><Button type="button" variant={form.activo ? 'success' : 'outline'} onClick={() => setForm({ ...form, activo: !form.activo })}>{form.activo ? 'Activo' : 'Inactivo'}</Button></div><DialogFooter><Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>Cancelar</Button><Button type="submit" disabled={saving}>{saving ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}Guardar plan</Button></DialogFooter></form></DialogContent></Dialog>
  </div>
}
