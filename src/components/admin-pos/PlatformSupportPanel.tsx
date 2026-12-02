import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { MessageCircle, Save } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useAuth } from '@/hooks/useAuth'
import { adminPosService } from '@/services/adminPosService'

const countries = [
  { id: 'AR', name: 'Argentina', dial: '54' }, { id: 'BO', name: 'Bolivia', dial: '591' },
  { id: 'CL', name: 'Chile', dial: '56' }, { id: 'CO', name: 'Colombia', dial: '57' },
  { id: 'CR', name: 'Costa Rica', dial: '506' }, { id: 'CU', name: 'Cuba', dial: '53' },
  { id: 'DO', name: 'República Dominicana', dial: '1' }, { id: 'EC', name: 'Ecuador', dial: '593' },
  { id: 'SV', name: 'El Salvador', dial: '503' }, { id: 'ES', name: 'España', dial: '34' },
  { id: 'GT', name: 'Guatemala', dial: '502' }, { id: 'GQ', name: 'Guinea Ecuatorial', dial: '240' },
  { id: 'HN', name: 'Honduras', dial: '504' }, { id: 'MX', name: 'México', dial: '52' },
  { id: 'NI', name: 'Nicaragua', dial: '505' }, { id: 'PA', name: 'Panamá', dial: '507' },
  { id: 'PY', name: 'Paraguay', dial: '595' }, { id: 'PE', name: 'Perú', dial: '51' },
  { id: 'PR', name: 'Puerto Rico', dial: '1' }, { id: 'UY', name: 'Uruguay', dial: '598' },
  { id: 'VE', name: 'Venezuela', dial: '58' },
]

export function PlatformSupportPanel() {
  const token = useAuth().session?.accessToken ?? ''
  const [countryId, setCountryId] = useState('PE')
  const [savedCountryId, setSavedCountryId] = useState('PE')
  const [phone, setPhone] = useState('')
  const [savedNumber, setSavedNumber] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const country = countries.find((item) => item.id === countryId) ?? countries.find((item) => item.id === 'PE')!
  const load = useCallback(async () => {
    if (!token) return
    setLoading(true)
    try {
      const result = await adminPosService.getPlatformSupportContact(token)
      setCountryId(countries.some((item) => item.id === result.countryId) ? result.countryId : 'PE')
      setSavedCountryId(countries.some((item) => item.id === result.countryId) ? result.countryId : 'PE')
      setPhone(result.localNumber)
      setSavedNumber(result.localNumber)
    } catch (error) { toast.error(error instanceof Error ? error.message : 'No se pudo cargar el contacto de soporte.') }
    finally { setLoading(false) }
  }, [token])
  useEffect(() => { void load() }, [load])

  async function submit(event: FormEvent) {
    event.preventDefault()
    const digits = phone.replace(/\D/g, '')
    if (digits.length < 5 || digits.length + country.dial.length > 15) {
      toast.error('Revisa el número local seleccionado para ese país.')
      return
    }
    setSaving(true)
    try {
      await adminPosService.savePlatformSupportContact(token, countryId, digits)
      setSavedCountryId(countryId)
      setPhone(digits)
      setSavedNumber(digits)
      toast.success('WhatsApp de soporte guardado.')
    } catch (error) { toast.error(error instanceof Error ? error.message : 'No se pudo guardar el WhatsApp.') }
    finally { setSaving(false) }
  }

  const savedCountry = countries.find((item) => item.id === savedCountryId) ?? country
  const preview = savedNumber ? `https://wa.me/${savedCountry.dial}${savedNumber}?text=${encodeURIComponent('Hola, quiero consultar la contratación de una sucursal adicional.')}` : ''
  return <Card className="border-border/70 shadow-sm">
    <CardHeader><CardTitle className="flex items-center gap-2"><MessageCircle className="h-5 w-5 text-emerald-700" />Contacto de soporte</CardTitle><CardDescription>Este número se usará en el botón de WhatsApp de Plan y uso para administradores de botica.</CardDescription></CardHeader>
    <CardContent className="space-y-4">
      <form onSubmit={submit} className="grid max-w-3xl gap-3 sm:grid-cols-[minmax(220px,0.9fr)_minmax(220px,1.1fr)_auto] sm:items-end">
        <div className="space-y-1"><Label>País</Label><Select value={countryId} onValueChange={setCountryId} disabled={loading}><SelectTrigger><SelectValue placeholder="Selecciona país" /></SelectTrigger><SelectContent>{countries.map((item) => <SelectItem key={item.id} value={item.id}>{item.name} (+{item.dial})</SelectItem>)}</SelectContent></Select></div>
        <div className="space-y-1"><Label htmlFor="support-whatsapp">Número de WhatsApp</Label><div className="flex"><span className="inline-flex items-center rounded-l-md border border-r-0 bg-muted px-3 text-sm text-muted-foreground">+{country.dial}</span><Input id="support-whatsapp" type="tel" inputMode="numeric" autoComplete="tel-national" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="987654321" disabled={loading} className="rounded-l-none" /></div></div>
        <Button type="submit" disabled={loading || saving || phone.replace(/\D/g, '').length < 5}><Save className="h-4 w-4" />{saving ? 'Guardando…' : 'Guardar número'}</Button>
      </form>
      <p className="text-xs text-muted-foreground">Elige el país y escribe solo el número local, sin código internacional. El prefijo se agrega automáticamente.</p>
      {loading ? <p className="text-sm text-muted-foreground">Cargando contacto…</p> : savedNumber ? <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-muted/20 p-3"><span className="text-sm">Configurado: <strong>+{savedCountry.dial} {savedNumber}</strong></span><a href={preview} target="_blank" rel="noreferrer" className="text-sm font-medium text-primary underline underline-offset-4">Probar enlace</a></div> : <p className="rounded-xl border border-dashed p-3 text-sm text-muted-foreground">Aún no hay un número configurado. El botón de solicitud permanecerá deshabilitado hasta guardarlo.</p>}
    </CardContent>
  </Card>
}
