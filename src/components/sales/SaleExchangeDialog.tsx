import { useEffect, useMemo, useRef, useState } from 'react'
import { Loader2, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { ApiError, ApiNetworkError } from '@/services/apiClient'
import { salesService } from '@/services/salesService'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { PaymentMethodButtons } from '@/components/ui/payment-method-buttons'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import {
  createSaleExchangeIdempotencyKey,
  EXCHANGE_REASON_MAX_LENGTH,
  resolveExchangeSettlementPreview,
  resolveSaleExchangeErrorMessage,
  validateExchangeReason,
} from '@/lib/saleExchange'
import type { SalesDashboardResponse } from '@/types/sales'
import type { SaleExchangeableResponse, SaleExchangeItem } from '@/types/saleExchange'

type Product = SalesDashboardResponse['products'][number]
type PaymentMethod = SalesDashboardResponse['options']['paymentMethods'][number]

type DeliveredRow = {
  rowId: string
  productoId: string
  presentacionId: string
  cantidad: string
}

type SaleExchangeDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  accessToken: string
  sale: { id: string; code: string } | null
  products: Product[]
  paymentMethods: PaymentMethod[]
  onCompleted: () => void | Promise<void>
  onUnauthorized?: (status: number, message: string, endpoint: string) => void | Promise<unknown>
}

function newRowId() {
  const cryptoObj = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined
  if (cryptoObj && typeof cryptoObj.randomUUID === 'function') {
    return cryptoObj.randomUUID()
  }
  return `row-${Date.now()}-${Math.random().toString(16).slice(2)}`
}

function formatCurrency(value: number) {
  return new Intl.NumberFormat('es-PE', { style: 'currency', currency: 'PEN' }).format(
    Number.isFinite(value) ? value : 0,
  )
}

function resolveSalePresentations(product: Product | undefined) {
  if (!product) return []
  return (product.packaging?.presentations ?? []).filter((presentation) => presentation.allowsSale)
}

export function SaleExchangeDialog({
  open,
  onOpenChange,
  accessToken,
  sale,
  products,
  paymentMethods,
  onCompleted,
  onUnauthorized,
}: SaleExchangeDialogProps) {
  const [exchangeable, setExchangeable] = useState<SaleExchangeableResponse | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [returnQty, setReturnQty] = useState<Record<string, string>>({})
  const [delivered, setDelivered] = useState<DeliveredRow[]>([])
  const [motivo, setMotivo] = useState('')
  const [canal, setCanal] = useState('')
  const [observaciones, setObservaciones] = useState('')
  const [formaPagoId, setFormaPagoId] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [result, setResult] = useState<SaleExchangeItem | null>(null)

  // Reintento del mismo intento: se reutiliza la MISMA clave de idempotencia
  // cuando el payload no cambió (doble clic, timeout, reintento de red).
  const intentRef = useRef<{ key: string; signature: string } | null>(null)

  const saleId = sale?.id ?? null

  useEffect(() => {
    if (!open || !saleId) return
    let cancelled = false

    setExchangeable(null)
    setLoadError(null)
    setIsLoading(true)
    setReturnQty({})
    setDelivered([])
    setMotivo('')
    setCanal('')
    setObservaciones('')
    setFormaPagoId('')
    setError(null)
    setResult(null)
    intentRef.current = null

    salesService
      .getExchangeable(accessToken, saleId)
      .then((response) => {
        if (cancelled) return
        setExchangeable(response)
        setIsLoading(false)
      })
      .catch((nextError: unknown) => {
        if (cancelled) return
        setIsLoading(false)
        if (nextError instanceof ApiError && nextError.status === 401) {
          void onUnauthorized?.(nextError.status, nextError.message, 'sales.exchangeable')
          return
        }
        setLoadError(resolveSaleExchangeErrorMessage(nextError))
      })

    return () => {
      cancelled = true
    }
    // `onUnauthorized` se omite a propósito para no recargar en cada render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, saleId, accessToken])

  const productsById = useMemo(
    () => new Map(products.map((product) => [product.id, product])),
    [products],
  )

  const returnedLines = useMemo(() => {
    if (!exchangeable) return []
    return exchangeable.lineas
      .map((line) => ({ line, cantidad: Number(returnQty[line.detalleVentaId] ?? 0) }))
      .filter((entry) => Number.isInteger(entry.cantidad) && entry.cantidad > 0)
  }, [exchangeable, returnQty])

  const deliveredRows = useMemo(
    () =>
      delivered
        .map((row) => {
          const product = productsById.get(row.productoId)
          const presentation = resolveSalePresentations(product).find(
            (item) => item.id === row.presentacionId,
          )
          const cantidad = Number(row.cantidad ?? 0)
          const unitPrice = presentation?.salePrice ?? null
          return { row, product, presentation, cantidad, unitPrice }
        })
        .filter(
          (entry) =>
            entry.product && entry.presentation && Number.isInteger(entry.cantidad) && entry.cantidad > 0,
        ),
    [delivered, productsById],
  )

  const totalDevuelto = useMemo(
    () => returnedLines.reduce((sum, entry) => sum + entry.line.precioUnitario * entry.cantidad, 0),
    [returnedLines],
  )

  const totalEntregado = useMemo(
    () => deliveredRows.reduce((sum, entry) => sum + (entry.unitPrice ?? 0) * entry.cantidad, 0),
    [deliveredRows],
  )

  const settlement = useMemo(
    () => resolveExchangeSettlementPreview({ totalDevuelto, totalEntregado }),
    [totalDevuelto, totalEntregado],
  )

  const hasUnpricedDelivered = deliveredRows.some((entry) => entry.unitPrice === null)

  function handleOpenChange(nextOpen: boolean) {
    if (!nextOpen && isSubmitting) return
    onOpenChange(nextOpen)
  }

  function addDeliveredRow() {
    setDelivered((current) => [
      ...current,
      { rowId: newRowId(), productoId: '', presentacionId: '', cantidad: '1' },
    ])
  }

  function updateDeliveredRow(rowId: string, patch: Partial<DeliveredRow>) {
    setDelivered((current) =>
      current.map((row) => (row.rowId === rowId ? { ...row, ...patch } : row)),
    )
  }

  function removeDeliveredRow(rowId: string) {
    setDelivered((current) => current.filter((row) => row.rowId !== rowId))
  }

  async function handleSubmit() {
    if (!saleId || isSubmitting) return

    const reason = validateExchangeReason(motivo)
    if (!reason.ok) {
      setError(reason.message)
      return
    }
    if (returnedLines.length === 0) {
      setError('Debes indicar al menos un producto devuelto con su cantidad.')
      return
    }
    if (hasUnpricedDelivered) {
      setError('Una presentación seleccionada no tiene precio de venta configurado.')
      return
    }
    if (settlement.kind !== 'SIN_DIFERENCIA' && !formaPagoId) {
      setError(deliveredRows.length > 0
        ? 'Selecciona la forma de pago para cobrar la diferencia.'
        : 'Selecciona la forma de pago con la que entregarás el reembolso.')
      return
    }
    if (deliveredRows.length > 0 && settlement.kind === 'REEMBOLSO_PENDIENTE') {
      setError('No se permite cambiar por un producto de menor valor. Quita el sustituto y registra una devolución con reembolso.')
      return
    }

    const payloadWithoutKey = {
      ventaOriginalId: saleId,
      motivo: reason.motivo,
      observaciones: observaciones.trim() || undefined,
      canalAutorizacion: canal.trim() || undefined,
      lineasDevueltas: returnedLines.map((entry) => ({
        detalleVentaId: entry.line.detalleVentaId,
        cantidad: entry.cantidad,
      })),
      lineasEntregadas: deliveredRows.map((entry) => ({
        productoId: entry.product!.id,
        presentacionId: entry.presentation!.id,
        cantidad: entry.cantidad,
      })),
      ...(settlement.kind !== 'SIN_DIFERENCIA' ? { formaPagoId } : {}),
    }

    const signature = JSON.stringify(payloadWithoutKey)
    const previousIntent = intentRef.current
    const idempotencyKey =
      previousIntent && previousIntent.signature === signature
        ? previousIntent.key
        : createSaleExchangeIdempotencyKey()
    intentRef.current = { key: idempotencyKey, signature }

    setIsSubmitting(true)
    setError(null)

    try {
      const response = await salesService.createExchange(accessToken, {
        ...payloadWithoutKey,
        idempotencyKey,
      })
      intentRef.current = null
      setResult(response.item)
      const message =
        response.item.tipoDiferencia === 'COBRO_DIFERENCIA'
          ? `Cambio ${response.item.codigo} registrado. Diferencia cobrada ${formatCurrency(response.item.montoDiferencia)}.`
          : response.item.estado === 'PENDIENTE_REEMBOLSO'
            ? `Devolución ${response.item.codigo} registrada. Reembolso entregado ${formatCurrency(response.item.montoDiferencia)}; queda pendiente de aprobación.`
            : `Cambio ${response.item.codigo} registrado sin movimiento de dinero.`
      toast.success(message)
      setIsSubmitting(false)
      await onCompleted()
    } catch (nextError) {
      setIsSubmitting(false)
      if (nextError instanceof ApiError && nextError.status === 401) {
        await onUnauthorized?.(nextError.status, nextError.message, 'sales.exchange')
        return
      }
      if (nextError instanceof ApiNetworkError) {
        setError(nextError.message)
        return
      }
      setError(resolveSaleExchangeErrorMessage(nextError))
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Cambiar productos</DialogTitle>
        </DialogHeader>

        {isLoading ? (
          <div className="flex items-center justify-center py-8">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : loadError ? (
          <Alert variant="destructive" aria-live="assertive">
            <AlertDescription>{loadError}</AlertDescription>
          </Alert>
        ) : result ? (
          <div className="space-y-4">
            <Alert>
              <AlertDescription>
                El cambio <span className="font-medium text-foreground">{result.codigo}</span> quedó
                registrado. La venta original no se modificó.
                {result.estado === 'PENDIENTE_REEMBOLSO'
                  ? ' El cajero ya entregó el reembolso y quedó registrado como egreso en su turno. ADMIN o SUPERVISOR solo debe revisar y aprobar; no se generará otro egreso.'
                  : null}
              </AlertDescription>
            </Alert>
            <div className="rounded-lg border p-3 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Entregado</span>
                <span>{formatCurrency(result.totalEntregado)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Devuelto</span>
                <span>{formatCurrency(result.totalDevuelto)}</span>
              </div>
              <div className="flex justify-between font-medium text-foreground">
                <span>Diferencia</span>
                <span>{formatCurrency(result.montoDiferencia)}</span>
              </div>
            </div>
          </div>
        ) : exchangeable?.bloqueadoPorReembolsoPendiente ? (
          <Alert variant="destructive" aria-live="polite">
            <AlertDescription>
              Esta venta ya tiene un reembolso pendiente de aprobación
              {exchangeable.reembolsoPendienteCodigo
                ? ` (${exchangeable.reembolsoPendienteCodigo})`
                : ''}
              . Espera a que ADMIN o SUPERVISOR lo apruebe antes de registrar otro cambio.
            </AlertDescription>
          </Alert>
        ) : (
          <div className="space-y-5">
            <p className="text-sm text-muted-foreground">
              Cambio vinculado a la venta{' '}
              <span className="font-medium text-foreground">{sale?.code}</span>. La venta original no
              se edita ni se anula: se registra una operación separada. El producto devuelto queda en
              cuarentena y no vuelve automáticamente al stock vendible.
            </p>

            {/* Productos devueltos */}
            <div className="space-y-2">
              <Label className="text-sm">Productos devueltos</Label>
              {exchangeable && exchangeable.lineas.length > 0 ? (
                <div className="space-y-2">
                  {exchangeable.lineas.map((line) => (
                    <div
                      key={line.detalleVentaId}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-foreground">{line.nombre}</p>
                        <p className="text-xs text-muted-foreground">
                          {line.presentacionNombre ?? 'Presentación'} · Disponible para cambio:{' '}
                          {line.cantidadDisponible} · {formatCurrency(line.precioUnitario)} c/u
                        </p>
                      </div>
                      <Input
                        type="number"
                        inputMode="numeric"
                        min={0}
                        max={line.cantidadDisponible}
                        step={1}
                        value={returnQty[line.detalleVentaId] ?? ''}
                        onChange={(event) => {
                          const raw = event.currentTarget.value
                          setReturnQty((current) => ({ ...current, [line.detalleVentaId]: raw }))
                        }}
                        className="w-24"
                        disabled={line.cantidadDisponible <= 0}
                        aria-label={`Cantidad a devolver de ${line.nombre}`}
                      />
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Esta venta no tiene productos registrados cambiables.
                </p>
              )}
            </div>

            {/* Productos entregados */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label className="text-sm">Productos entregados (reemplazo)</Label>
                <Button type="button" variant="outline" size="sm" onClick={addDeliveredRow}>
                  <Plus className="mr-1 h-4 w-4" />
                  Agregar
                </Button>
              </div>

              {delivered.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Sin producto de reemplazo: se registrará una devolución y el reembolso se entregará ahora.
                </p>
              ) : (
                <div className="space-y-2">
                  {delivered.map((row) => {
                    const product = productsById.get(row.productoId)
                    const presentations = resolveSalePresentations(product)
                    const presentation = presentations.find((item) => item.id === row.presentacionId)
                    return (
                      <div key={row.rowId} className="space-y-2 rounded-lg border p-3">
                        <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_100px_40px]">
                          <Select
                            value={row.productoId}
                            onValueChange={(value) =>
                              updateDeliveredRow(row.rowId, {
                                productoId: value,
                                presentacionId: '',
                              })
                            }
                          >
                            <SelectTrigger aria-label="Producto de reemplazo">
                              <SelectValue placeholder="Producto" />
                            </SelectTrigger>
                            <SelectContent>
                              {products.map((option) => (
                                <SelectItem key={option.id} value={option.id}>
                                  {option.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>

                          <Select
                            value={row.presentacionId}
                            onValueChange={(value) =>
                              updateDeliveredRow(row.rowId, { presentacionId: value })
                            }
                            disabled={!product}
                          >
                            <SelectTrigger aria-label="Presentación de reemplazo">
                              <SelectValue placeholder="Presentación" />
                            </SelectTrigger>
                            <SelectContent>
                              {presentations.map((option) => (
                                <SelectItem key={option.id} value={option.id}>
                                  {option.name}
                                  {option.salePrice !== null
                                    ? ` · ${formatCurrency(option.salePrice)}`
                                    : ' · sin precio'}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>

                          <Input
                            type="number"
                            inputMode="numeric"
                            min={1}
                            step={1}
                            value={row.cantidad}
                            onChange={(event) =>
                              updateDeliveredRow(row.rowId, { cantidad: event.currentTarget.value })
                            }
                            aria-label="Cantidad entregada"
                          />

                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => removeDeliveredRow(row.rowId)}
                            aria-label="Quitar producto entregado"
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                        {product && presentation && presentation.salePrice === null ? (
                          <p className="text-xs text-destructive">
                            La presentación seleccionada no tiene precio de venta configurado.
                          </p>
                        ) : null}
                      </div>
                    )
                  })}
                </div>
              )}
            </div>

            {/* Motivo / canal / observaciones */}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="exchange-reason">Motivo del cambio</Label>
                <Textarea
                  id="exchange-reason"
                  value={motivo}
                  onChange={(event) => {
                    setMotivo(event.target.value)
                    if (error) setError(null)
                  }}
                  maxLength={EXCHANGE_REASON_MAX_LENGTH}
                  rows={2}
                  placeholder="Describe el motivo del cambio (obligatorio)."
                  disabled={isSubmitting}
                  aria-invalid={Boolean(error)}
                />
                <p className="text-xs text-muted-foreground">
                  {motivo.trim().length}/{EXCHANGE_REASON_MAX_LENGTH} caracteres
                </p>
              </div>

              <div className="space-y-2">
                <Label htmlFor="exchange-channel">Canal de coordinación (opcional)</Label>
                <Select value={canal} onValueChange={setCanal}>
                  <SelectTrigger id="exchange-channel">
                    <SelectValue placeholder="Presencial" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="PRESENCIAL">Presencial</SelectItem>
                    <SelectItem value="LLAMADA">Llamada</SelectItem>
                    <SelectItem value="WHATSAPP">WhatsApp</SelectItem>
                    <SelectItem value="OTRO">Otro</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="exchange-notes">Observaciones (opcional)</Label>
                <Input
                  id="exchange-notes"
                  value={observaciones}
                  onChange={(event) => setObservaciones(event.target.value)}
                  maxLength={255}
                  placeholder="Detalle adicional para el historial."
                  disabled={isSubmitting}
                />
              </div>
            </div>

            {/* Liquidación */}
            <div className="space-y-2 rounded-lg border p-3">
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">Total de la venta original</span>
                <span>{formatCurrency(exchangeable?.totalVenta ?? 0)}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">Total entregado</span>
                <span>{formatCurrency(totalEntregado)}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">Total devuelto</span>
                <span>{formatCurrency(totalDevuelto)}</span>
              </div>
              <div className="flex justify-between text-sm font-medium text-foreground">
                <span>
                  {settlement.kind === 'REEMBOLSO_PENDIENTE' && deliveredRows.length === 0
                    ? 'Reembolso a entregar'
                    : settlement.kind === 'COBRO_DIFERENCIA'
                      ? 'Diferencia a cobrar'
                      : 'Diferencia'}
                </span>
                <span>{formatCurrency(settlement.montoDiferencia)}</span>
              </div>

              {settlement.kind === 'SIN_DIFERENCIA' ? (
                <p className="text-xs text-muted-foreground">
                  Cambio de igual costo: no se registra movimiento de dinero.
                </p>
              ) : settlement.kind === 'COBRO_DIFERENCIA' ? (
                <div className="space-y-2 pt-1">
                  <p className="text-xs text-muted-foreground">
                    Mayor costo: se cobra únicamente la diferencia ({formatCurrency(settlement.montoDiferencia)}) en tu
                    turno activo.
                  </p>
                  <PaymentMethodButtons
                    label="Forma de pago de la diferencia"
                    methods={paymentMethods}
                    value={formaPagoId}
                    onChange={setFormaPagoId}
                    disabled={isSubmitting}
                  />
                </div>
              ) : (
                <div className="space-y-2 pt-1">
                  <p className="text-xs text-amber-700">
                    Si no hay sustituto, entrega el reembolso ahora. El egreso se registra en tu turno y
                    ADMIN o SUPERVISOR lo revisará después. No se permite sustituto de menor valor.
                  </p>
                  {deliveredRows.length === 0 ? (
                    <PaymentMethodButtons
                      label="Forma de pago del reembolso"
                      methods={paymentMethods}
                      value={formaPagoId}
                      onChange={setFormaPagoId}
                      disabled={isSubmitting}
                    />
                  ) : null}
                </div>
              )}
              <p className="text-[11px] text-muted-foreground">
                La diferencia mostrada es una estimación; el servidor recalcula los importes reales.
              </p>
            </div>

            {error ? (
              <Alert variant="destructive" aria-live="assertive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            ) : null}
          </div>
        )}

        <DialogFooter className="gap-2 sm:gap-0">
          {result ? (
            <Button type="button" onClick={() => handleOpenChange(false)}>
              Cerrar
            </Button>
          ) : (
            <>
              <Button
                type="button"
                variant="outline"
                onClick={() => handleOpenChange(false)}
                disabled={isSubmitting}
              >
                Cancelar
              </Button>
              <Button
                type="button"
                onClick={() => void handleSubmit()}
                disabled={isSubmitting || isLoading || Boolean(loadError)}
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Registrando…
                  </>
                ) : (
                  deliveredRows.length === 0 ? 'Registrar devolución y reembolso' : 'Registrar cambio'
                )}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
