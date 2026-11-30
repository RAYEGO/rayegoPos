import { useCallback, useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { ApiError, ApiNetworkError } from '@/services/apiClient'
import { salesService } from '@/services/salesService'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { resolveSaleExchangeErrorMessage } from '@/lib/saleExchange'
import type { SaleExchangeItem } from '@/types/saleExchange'

type PendingSaleExchangesCardProps = {
  accessToken: string
  /** Solo ADMIN/SUPERVISOR ve y aprueba los reembolsos pendientes. */
  canManage: boolean
  onUnauthorized?: (status: number, message: string, endpoint: string) => void | Promise<unknown>
  /** Notifica cambios para refrescar vistas dependientes (p. ej. el dashboard). */
  onChanged?: () => void | Promise<void>
}

function formatCurrency(value: number) {
  return new Intl.NumberFormat('es-PE', { style: 'currency', currency: 'PEN' }).format(
    Number.isFinite(value) ? value : 0,
  )
}

/**
 * Tarjeta de devoluciones ya pagadas por caja que requieren revisión posterior.
 */
export function PendingSaleExchangesCard({
  accessToken,
  canManage,
  onUnauthorized,
  onChanged,
}: PendingSaleExchangesCardProps) {
  const [items, setItems] = useState<SaleExchangeItem[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [liquidateTarget, setLiquidateTarget] = useState<SaleExchangeItem | null>(null)
  const [observaciones, setObservaciones] = useState('')
  const [liquidateError, setLiquidateError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)

  const load = useCallback(async () => {
    if (!canManage || !accessToken) return
    setIsLoading(true)
    setError(null)
    try {
      const response = await salesService.listPendingExchanges(accessToken)
      setItems(response.items)
    } catch (nextError) {
      if (nextError instanceof ApiError && nextError.status === 401) {
        await onUnauthorized?.(nextError.status, nextError.message, 'sales.exchanges.pending')
        return
      }
      setError(resolveSaleExchangeErrorMessage(nextError))
    } finally {
      setIsLoading(false)
    }
  }, [accessToken, canManage, onUnauthorized])

  useEffect(() => {
    if (canManage) void load()
  }, [canManage, load])

  function openLiquidate(exchange: SaleExchangeItem) {
    setLiquidateTarget(exchange)
    setObservaciones('')
    setLiquidateError(null)
  }

  function closeLiquidate() {
    if (isSubmitting) return
    setLiquidateTarget(null)
    setObservaciones('')
    setLiquidateError(null)
  }

  async function handleConfirmLiquidate() {
    if (!liquidateTarget || isSubmitting) return
    setIsSubmitting(true)
    setLiquidateError(null)
    try {
      await salesService.liquidateExchange(accessToken, liquidateTarget.id, {
        observaciones: observaciones.trim() || undefined,
      })
      toast.success(`Devolución ${liquidateTarget.codigo} aprobada.`)
      setIsSubmitting(false)
      setLiquidateTarget(null)
      await load()
      await onChanged?.()
    } catch (nextError) {
      setIsSubmitting(false)
      if (nextError instanceof ApiError && nextError.status === 401) {
        await onUnauthorized?.(nextError.status, nextError.message, 'sales.exchanges.liquidate')
        return
      }
      if (nextError instanceof ApiNetworkError) {
        setLiquidateError(nextError.message)
        return
      }
      setLiquidateError(resolveSaleExchangeErrorMessage(nextError))
    }
  }

  if (!canManage) return null

  return (
    <Card className="p-4">
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold text-foreground">
            Devoluciones pendientes de aprobación
          </h2>
          {items.length > 0 ? <Badge variant="warning">{items.length}</Badge> : null}
        </div>
        <Button type="button" variant="ghost" size="sm" onClick={() => void load()}>
          Actualizar
        </Button>
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center py-4">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </div>
      ) : error ? (
        <Alert variant="destructive" aria-live="assertive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : items.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No hay devoluciones pendientes de aprobación en tu sucursal.
        </p>
      ) : (
        <div className="space-y-2">
          {items.map((exchange) => (
            <div
              key={exchange.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3"
            >
              <div className="min-w-0">
                <p className="text-sm font-medium text-foreground">
                  {exchange.codigo} · reembolso ya entregado {formatCurrency(exchange.montoDiferencia)}
                </p>
                <p className="truncate text-xs text-muted-foreground">{exchange.motivo}</p>
                <p className="truncate text-xs text-muted-foreground">
                  Venta {exchange.ventaOriginalId.slice(0, 8)}…
                  {exchange.canalAutorizacion ? ` · canal ${exchange.canalAutorizacion}` : ''}
                </p>
                {exchange.notaCredito ? <p className="mt-1 text-xs font-medium text-emerald-700">Nota de crédito vinculada: {exchange.notaCredito.correlativo}</p> : null}
              </div>
              <Button type="button" size="sm" onClick={() => openLiquidate(exchange)}>
                Revisar y aprobar
              </Button>
            </div>
          ))}
        </div>
      )}

      <Dialog open={Boolean(liquidateTarget)} onOpenChange={(next) => (next ? undefined : closeLiquidate())}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Aprobar devolución</DialogTitle>
          </DialogHeader>

          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              El cajero ya registró y entregó el reembolso de{' '}
              <span className="font-medium text-foreground">
                {formatCurrency(liquidateTarget?.montoDiferencia ?? 0)}
              </span>{' '}
              del cambio <span className="font-medium text-foreground">{liquidateTarget?.codigo}</span>. La
              aprobación solo deja constancia de la revisión; no genera otro movimiento de caja.
            </p>

            <div className="space-y-2">
              <Label htmlFor="liquidate-notes">Observaciones (opcional)</Label>
              <Input
                id="liquidate-notes"
                value={observaciones}
                onChange={(event) => setObservaciones(event.target.value)}
                maxLength={255}
                placeholder="Detalle adicional para el historial."
                disabled={isSubmitting}
              />
            </div>

            {liquidateError ? (
              <Alert variant="destructive" aria-live="assertive">
                <AlertDescription>{liquidateError}</AlertDescription>
              </Alert>
            ) : null}
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button type="button" variant="outline" onClick={closeLiquidate} disabled={isSubmitting}>
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={() => void handleConfirmLiquidate()}
              disabled={isSubmitting}
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Aprobando…
                </>
              ) : (
                'Confirmar aprobación'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}
