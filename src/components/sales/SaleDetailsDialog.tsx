import { useEffect, useState } from 'react'
import { BadgeCheck, Building2, Clock3, CreditCard, Loader2, Package2, UserRound } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { salesService } from '@/services/salesService'
import type { SaleReceiptResponse, SalesDashboardResponse } from '@/types/sales'
import { ApiError, ApiNetworkError } from '@/services/apiClient'

type SaleRow = SalesDashboardResponse['recentSales'][number]

type SaleDetailsDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  accessToken: string
  sale: SaleRow | null
}

function currency(value: number) {
  return new Intl.NumberFormat('es-PE', { style: 'currency', currency: 'PEN' }).format(value)
}

function errorMessage(error: unknown) {
  if (error instanceof ApiError || error instanceof ApiNetworkError) return error.message
  if (error instanceof Error) return error.message
  return 'No se pudieron cargar los detalles de la venta.'
}

export function SaleDetailsDialog({ open, onOpenChange, accessToken, sale }: SaleDetailsDialogProps) {
  const [details, setDetails] = useState<SaleReceiptResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open || !sale?.id || !accessToken) return
    let current = true
    setLoading(true)
    setError(null)
    setDetails(null)
    salesService.getReceipt(accessToken, sale.id)
      .then((response) => { if (current) setDetails(response) })
      .catch((nextError) => { if (current) setError(errorMessage(nextError)) })
      .finally(() => { if (current) setLoading(false) })
    return () => { current = false }
  }, [accessToken, open, sale?.id])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Detalles de venta {sale?.code ? `· ${sale.code}` : ''}</DialogTitle>
        </DialogHeader>

        {loading ? (
          <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
        ) : error ? (
          <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>
        ) : details ? (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-lg border p-3">
                <div className="mb-2 flex items-center gap-2 text-sm font-medium"><Building2 className="h-4 w-4 text-primary" />Sucursal</div>
                <p className="text-sm">{details.branch.nombre}</p>
                <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground"><Clock3 className="h-3.5 w-3.5" />{details.issuedAt ?? 'Fecha no disponible'}</p>
              </div>
              <div className="rounded-lg border p-3">
                <div className="mb-2 flex items-center gap-2 text-sm font-medium"><UserRound className="h-4 w-4 text-primary" />Atención</div>
                <p className="text-sm">Cajero: {details.cashierName}</p>
                <p className="text-sm text-muted-foreground">Cliente: {details.customer?.nombre ?? 'Venta mostrador'}</p>
              </div>
            </div>

            <section className="rounded-lg border">
              <div className="flex items-center gap-2 border-b px-3 py-2.5 text-sm font-semibold"><Package2 className="h-4 w-4 text-primary" />Productos</div>
              <div className="divide-y">
                {details.items.map((item) => (
                  <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-sm">
                    <div className="min-w-0">
                      <p className="font-medium">{item.name}</p>
                      <p className="text-xs text-muted-foreground">{item.quantity} {item.unitSymbol} × {currency(item.unitPrice)}{item.discountAmount > 0 ? ` · Descuento ${currency(item.discountAmount)}` : ''}</p>
                    </div>
                    <span className="font-medium tabular-nums">{currency(item.total)}</span>
                  </div>
                ))}
              </div>
              <div className="space-y-1 border-t bg-muted/20 px-3 py-3 text-sm">
                <div className="flex justify-between"><span className="text-muted-foreground">Subtotal</span><span>{currency(details.totals.subtotal)}</span></div>
                {details.totals.discountTotal > 0 ? <div className="flex justify-between"><span className="text-muted-foreground">Descuento</span><span>−{currency(details.totals.discountTotal)}</span></div> : null}
                {details.totals.taxTotal > 0 ? <div className="flex justify-between"><span className="text-muted-foreground">Impuestos</span><span>{currency(details.totals.taxTotal)}</span></div> : null}
                <div className="flex justify-between border-t pt-2 text-base font-semibold"><span>Total</span><span>{currency(details.totals.total)}</span></div>
                {details.totals.outstandingAmount > 0 ? <div className="flex justify-between text-amber-700"><span>Saldo pendiente</span><span>{currency(details.totals.outstandingAmount)}</span></div> : null}
              </div>
            </section>

            <section className="rounded-lg border p-3">
              <div className="mb-2 flex items-center gap-2 text-sm font-semibold"><CreditCard className="h-4 w-4 text-primary" />Pagos</div>
              {details.payments.length ? <div className="space-y-2">{details.payments.map((payment) => <div key={payment.id} className="flex justify-between gap-3 text-sm"><span>{payment.methodName}{payment.reference ? <span className="block text-xs text-muted-foreground">Ref. {payment.reference}</span> : null}</span><span className="font-medium tabular-nums">{currency(payment.amount)}</span></div>)}</div> : <p className="text-sm text-muted-foreground">Sin pagos registrados.</p>}
            </section>

            {details.document.creditNotes.length ? (
              <section className="rounded-lg border p-3">
                <div className="mb-2 flex items-center gap-2 text-sm font-semibold"><BadgeCheck className="h-4 w-4 text-violet-700" />Notas de crédito</div>
                <div className="space-y-2">{details.document.creditNotes.map((note) => <div key={note.id} className="flex flex-wrap items-center justify-between gap-2 text-sm"><span>{note.correlativo}</span><Badge variant="outline">{note.estado.replaceAll('_', ' ')}</Badge></div>)}</div>
              </section>
            ) : null}

            {details.observations ? <div className="rounded-lg bg-muted/30 p-3 text-sm"><span className="font-medium">Observaciones: </span>{details.observations}</div> : null}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
