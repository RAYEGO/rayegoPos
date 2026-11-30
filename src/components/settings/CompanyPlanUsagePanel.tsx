import { useCallback, useEffect, useState } from 'react'
import { BadgeCheck, Building2, LoaderCircle, MessageCircle, RefreshCw, Users, Warehouse } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { useAuth } from '@/hooks/useAuth'
import { companyService } from '@/services/companyService'
import type { CompanyPlanUsage } from '@/types/company'

export function CompanyPlanUsagePanel() {
  const token = useAuth().session?.accessToken ?? ''
  const [data, setData] = useState<CompanyPlanUsage | null>(null)
  const [loading, setLoading] = useState(true)
  const load = useCallback(async () => {
    if (!token) return
    setLoading(true)
    try { setData(await companyService.getPlanUsage(token)) }
    catch (error) { toast.error(error instanceof Error ? error.message : 'No se pudo cargar el plan de la empresa.') }
    finally { setLoading(false) }
  }, [token])
  useEffect(() => { void load() }, [load])

  function requestBranch() {
    if (!data) return
    const message = `Hola, quiero consultar la contratación de una sucursal adicional para ${data.empresa}. Plan actual: ${data.plan?.nombre ?? 'sin plan asignado'}. Sucursales activas: ${data.uso.sucursales}.`
    if (!data.supportWhatsApp) return
    window.open(`https://wa.me/${data.supportWhatsApp}?text=${encodeURIComponent(message)}`, '_blank', 'noopener,noreferrer')
  }

  if (loading && !data) return <div className="flex min-h-48 items-center justify-center"><LoaderCircle className="h-6 w-6 animate-spin text-primary" /></div>
  if (!data) return <Card><CardContent className="flex flex-wrap items-center justify-between gap-3 p-5"><p className="text-sm text-muted-foreground">No se pudo cargar la información del plan.</p><Button variant="outline" onClick={() => void load()}><RefreshCw className="h-4 w-4" />Reintentar</Button></CardContent></Card>

  const plan = data.plan
  const resources = [
    { key: 'sucursales' as const, label: 'Sucursales', cap: plan?.maxSucursales ?? null, icon: Building2 },
    { key: 'usuarios' as const, label: 'Usuarios activos', cap: plan?.maxUsuarios ?? null, icon: Users },
    { key: 'cajas' as const, label: 'Cajas activas', cap: plan?.maxCajas ?? null, icon: Warehouse },
  ]
  return <div className="space-y-4">
    <Card className="border-border/70 shadow-sm">
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
        <div><CardTitle className="flex items-center gap-2"><BadgeCheck className="h-5 w-5 text-primary" />Plan y uso</CardTitle><CardDescription>Consulta el plan contratado y los recursos activos de {data.empresa}.</CardDescription></div>
        <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}><RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />Actualizar</Button>
      </CardHeader>
      <CardContent className="space-y-5">
        {plan ? <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/20 bg-primary/5 p-4"><div><Badge variant="success">{plan.nombre}</Badge><p className="mt-2 text-sm text-muted-foreground">Plan mensual de la empresa</p></div><p className="text-xl font-bold tabular-nums">S/ {plan.precioMensual.toFixed(2)}<span className="text-sm font-normal text-muted-foreground"> / mes</span></p></div> : <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950"><strong>No hay un plan asignado.</strong><p className="mt-1">Comunícate con soporte para revisar las opciones disponibles.</p></div>}
        <div className="grid gap-3 md:grid-cols-3">{resources.map(({ key, label, cap, icon: Icon }) => {
          const used = data.uso[key]
          const percent = cap ? Math.min(100, used / cap * 100) : 0
          return <div key={key} className="rounded-xl border p-4"><div className="flex items-center gap-2 text-sm text-muted-foreground"><Icon className="h-4 w-4" />{label}</div><p className="mt-2 text-xl font-semibold tabular-nums">{used}<span className="text-sm font-normal text-muted-foreground">{cap === null ? ' en uso' : ` / ${cap} incluidos`}</span></p>{cap !== null && <div className="mt-3 h-2 overflow-hidden rounded-full bg-muted"><div className={`h-full rounded-full ${used >= cap ? 'bg-amber-500' : 'bg-primary'}`} style={{ width: `${percent}%` }} /></div>}{cap !== null && used > cap && key === 'sucursales' && <p className="mt-2 text-xs text-muted-foreground">Por encima de las sucursales incluidas.</p>}</div>
        })}</div>
        {plan && <p className="text-sm text-muted-foreground">Sucursal adicional: <strong className="text-foreground">S/ {plan.precioSucursalAdicional.toFixed(2)} mensuales</strong>. La contratación se coordina con soporte.</p>}
      </CardContent>
    </Card>
    <Card className="border-sky-200 bg-sky-50/60 shadow-sm"><CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"><div><p className="font-semibold">¿Necesitas otra sucursal?</p><p className="text-sm text-muted-foreground">Prepara una solicitud por WhatsApp con los datos de tu empresa y plan.</p></div><Button className="border border-sky-800 bg-sky-800 hover:bg-sky-900" onClick={requestBranch} disabled={!data.supportWhatsApp}><MessageCircle className="h-4 w-4" />Solicitar sucursal adicional</Button></CardContent></Card>
    <p className="text-xs text-muted-foreground">{data.supportWhatsApp ? 'WhatsApp enviará el mensaje al contacto de soporte configurado. La solicitud no cambia automáticamente el plan ni genera cargos.' : 'El contacto de WhatsApp todavía no está configurado. Admin POS puede agregarlo en Configuración → Soporte.'}</p>
  </div>
}
