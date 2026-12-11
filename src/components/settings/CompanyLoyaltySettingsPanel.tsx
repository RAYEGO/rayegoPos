import { useEffect, useState } from 'react'
import { Award, Loader, Save } from 'lucide-react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Loader as LoadingIndicator } from '@/components/ui/loader'
import { Switch } from '@/components/ui/switch'
import { useAuth } from '@/hooks/useAuth'
import { useHandleUnauthorized } from '@/hooks/useHandleUnauthorized'
import { ApiError, ApiNetworkError } from '@/services/apiClient'
import { companyService } from '@/services/companyService'
import type { CompanyLoyaltySettings } from '@/types/company'

const DEFAULT_SETTINGS: CompanyLoyaltySettings = { enabled: false, pointsPerSole: 1, redemptionPointsPerSole: 100 }

function errorMessage(error: unknown) {
  if (error instanceof ApiError || error instanceof ApiNetworkError) return error.message
  return error instanceof Error ? error.message : 'No se pudo guardar la configuración.'
}

export function CompanyLoyaltySettingsPanel() {
  const { session } = useAuth()
  const accessToken = session?.accessToken ?? ''
  const handleUnauthorized = useHandleUnauthorized('CompanyLoyaltySettingsPanel')
  const [settings, setSettings] = useState(DEFAULT_SETTINGS)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!accessToken) return
    let cancelled = false
    setLoading(true)
    setError(null)
    companyService.getLoyaltySettings(accessToken)
      .then((response) => {
        if (!cancelled) setSettings(response.settings)
      })
      .catch(async (cause: unknown) => {
        if (cause instanceof ApiError && cause.status === 401) {
          await handleUnauthorized()
          return
        }
        if (!cancelled) setError(errorMessage(cause))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => { cancelled = true }
  }, [accessToken, handleUnauthorized])

  async function save() {
    if (!accessToken) return
    if (!Number.isFinite(settings.pointsPerSole) || settings.pointsPerSole <= 0 || settings.pointsPerSole > 1000) {
      toast.error('La cantidad debe ser mayor que 0 y no superar 1000 puntos por sol.')
      return
    }
    if (!Number.isInteger(settings.redemptionPointsPerSole) || settings.redemptionPointsPerSole < 1 || settings.redemptionPointsPerSole > 100000) {
      toast.error('Los puntos de canje deben ser un número entero entre 1 y 100000.')
      return
    }
    setSaving(true)
    try {
      const response = await companyService.updateLoyaltySettings(accessToken, settings)
      setSettings(response.settings)
      setError(null)
      toast.success('Programa de puntos actualizado.')
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) {
        await handleUnauthorized()
        return
      }
      toast.error(errorMessage(cause))
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <div className="flex justify-center py-10"><LoadingIndicator className="h-7 w-7" /></div>

  return (
    <div className="space-y-4">
      {error ? <div className="rounded-xl border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive">{error}</div> : null}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Award className="h-5 w-5 text-amber-600" />Fidelización por puntos</CardTitle>
          <CardDescription>
            Configura la acumulación y el canje de puntos en todas las sucursales de la empresa.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="flex items-center justify-between gap-4 rounded-xl border p-4">
            <div>
              <p className="font-medium text-foreground">Programa activo</p>
              <p className="mt-1 text-sm text-muted-foreground">Solo acumulan puntos los clientes inscritos individualmente.</p>
            </div>
            <Switch checked={settings.enabled} onCheckedChange={(enabled) => setSettings((current) => ({ ...current, enabled }))} disabled={saving} aria-label="Activar programa de puntos" />
          </div>

          <div className="max-w-sm space-y-2">
            <label htmlFor="loyalty-points-rate" className="text-sm font-medium">Puntos por cada S/ 1.00 pagado</label>
            <Input
              id="loyalty-points-rate"
              type="number"
              min="0.01"
              max="1000"
              step="0.01"
              value={settings.pointsPerSole}
              onChange={(event) => setSettings((current) => ({ ...current, pointsPerSole: Number(event.target.value) }))}
              disabled={!settings.enabled || saving}
            />
            <p className="text-xs text-muted-foreground">Se redondean hacia abajo los puntos obtenidos. Las ventas al crédito acumulan cuando se terminan de pagar.</p>
          </div>

          <div className="max-w-sm space-y-2">
            <label htmlFor="loyalty-redemption-rate" className="text-sm font-medium">Puntos necesarios por S/ 1.00 de saldo</label>
            <Input
              id="loyalty-redemption-rate"
              type="number"
              min="1"
              max="100000"
              step="1"
              value={settings.redemptionPointsPerSole}
              onChange={(event) => setSettings((current) => ({ ...current, redemptionPointsPerSole: Number(event.target.value) }))}
              disabled={!settings.enabled || saving}
            />
            <p className="text-xs text-muted-foreground">Ejemplo: 100 puntos se convierten en S/ 1.00. El saldo resultante se usa en próximas ventas.</p>
          </div>

          <div className="rounded-lg bg-muted/40 p-3 text-sm text-muted-foreground">
            Si una venta que generó puntos se anula, los puntos se revierten automáticamente. Esta pantalla configura el programa para toda la empresa.
          </div>
          <div className="flex justify-end">
            <Button type="button" onClick={() => void save()} disabled={saving}>
              {saving ? <Loader className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              Guardar configuración
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
