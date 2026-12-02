import { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Maximize2, Minimize2, FileMinus2, LoaderCircle, CheckCircle2, Clock3, CircleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Loader } from '@/components/ui/loader'
import { useHandleUnauthorized } from '@/hooks/useHandleUnauthorized'
import { salesService } from '@/services/salesService'
import { auditService } from '@/services/auditService'
import { createReceiptPdf } from '@/lib/receiptPdf'
import { ReceiptViewer } from '@/components/sales/ReceiptViewer'
import type { SaleReceiptResponse } from '@/types/sales'
import { ApiError, ApiNetworkError } from '@/services/apiClient'

type ReceiptSaleRef = {
  id: string
  code: string
}

export type ReceiptDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  accessToken: string
  sale: ReceiptSaleRef | null
  initialReceipt?: SaleReceiptResponse | null
  onUnauthorized?: () => Promise<unknown> | unknown
}

function formatCurrency(value: number) {
  return new Intl.NumberFormat('es-PE', {
    style: 'currency',
    currency: 'PEN',
    minimumFractionDigits: 2,
  }).format(value)
}

function formatDateTime(value: string | null) {
  if (!value) return '—'

  return new Intl.DateTimeFormat('es-PE', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value))
}

function getElectronicStatusSummary(status?: string | null) {
  if (status === 'ACEPTADO') return { label: 'Aceptado', className: 'border-emerald-200 bg-emerald-50 text-emerald-800', Icon: CheckCircle2 }
  if (status === 'ACEPTADO_CON_OBSERVACIONES') return { label: 'Aceptado con observaciones', className: 'border-amber-200 bg-amber-50 text-amber-900', Icon: CircleAlert }
  if (status?.startsWith('PENDIENTE') || status?.includes('PENDIENTE')) return { label: 'Pendiente de envío', className: 'border-amber-200 bg-amber-50 text-amber-900', Icon: Clock3 }
  if (status === 'RECHAZADO' || status?.startsWith('ERROR')) return { label: 'Requiere revisión', className: 'border-red-200 bg-red-50 text-red-800', Icon: CircleAlert }
  if (!status) return null
  return { label: 'En revisión', className: 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200', Icon: Clock3 }
}

function getApiErrorMessage(error: unknown) {
  if (error instanceof ApiError || error instanceof ApiNetworkError) {
    return error.message
  }

  if (error instanceof Error) {
    return error.message
  }

  return 'No fue posible completar la operación.'
}

async function copyToClipboard(value: string) {
  await navigator.clipboard.writeText(value)
}

function downloadFile(file: File) {
  const url = URL.createObjectURL(file)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = file.name
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  URL.revokeObjectURL(url)
}

export function ReceiptDialog({
  open,
  onOpenChange,
  accessToken,
  sale,
  initialReceipt = null,
  onUnauthorized,
}: ReceiptDialogProps) {
  const [receipt, setReceipt] = useState<SaleReceiptResponse | null>(initialReceipt)
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [hasLoggedView, setHasLoggedView] = useState(false)
  const [creditNoteReason, setCreditNoteReason] = useState<'01' | '06'>('06')
  const [creditNoteDescription, setCreditNoteDescription] = useState('')
  const [creditNoteBusy, setCreditNoteBusy] = useState(false)
  const [showCreditNoteForm, setShowCreditNoteForm] = useState(false)

  const internalHandleUnauthorized = useHandleUnauthorized('ReceiptDialog')

  useEffect(() => {
    setReceipt(initialReceipt)
  }, [initialReceipt, sale?.id])

  const message = useMemo(() => {
    if (!receipt) return null

    const header = `${receipt.company.nombreComercial ?? receipt.company.razonSocial}`
    const lines = [
      header,
      `Comprobante: ${receipt.document.correlativo}`,
      `Fecha: ${formatDateTime(receipt.issuedAt)}`,
      `Total: ${formatCurrency(receipt.totals.total)}`,
      'Adjunto ticket en PDF.',
    ]
    return lines.join('\n')
  }, [receipt])

  useEffect(() => {
    if (!open) {
      setIsFullscreen(false)
      setHasLoggedView(false)
      setError(null)
      return
    }

    if (!accessToken || !sale?.id) {
      return
    }

    if (receipt) {
      if (!hasLoggedView) {
        setHasLoggedView(true)
        void auditService
          .logReceiptAction(accessToken, sale.id, 'VIEW_RECEIPT', {
            source: 'ReceiptDialog',
          })
          .catch(() => null)
      }
      return
    }

    setIsLoading(true)
    setError(null)

    salesService
      .getReceipt(accessToken, sale.id)
      .then((response) => {
        setReceipt(response)
        if (!hasLoggedView) {
          setHasLoggedView(true)
          void auditService
            .logReceiptAction(accessToken, sale.id, 'VIEW_RECEIPT', {
              source: 'ReceiptDialog',
            })
            .catch(() => null)
        }
      })
      .catch(async (nextError) => {
        if (nextError instanceof ApiError && nextError.status === 401) {
          const { handledAsMock } = await internalHandleUnauthorized()
          if (!handledAsMock) {
            void onUnauthorized?.()
          }
          return
        }

        setReceipt(null)
        setError(getApiErrorMessage(nextError))
      })
      .finally(() => {
        setIsLoading(false)
      })
  }, [accessToken, hasLoggedView, internalHandleUnauthorized, onUnauthorized, open, receipt, sale?.id])

  useEffect(() => {
    const status = receipt?.document.electronicStatus
    const shouldPoll = ['FIRMADO_PENDIENTE_SUNAT', 'ENVIADO_PENDIENTE_SUNAT', 'PENDIENTE_RESUMEN'].includes(status ?? '')
    const pendingCreditNotes = receipt?.document.creditNotes.filter((note) => note.externalId && ['FIRMADO_PENDIENTE_SUNAT', 'ENVIADO_PENDIENTE_SUNAT', 'PENDIENTE_RESUMEN'].includes(note.estado)) ?? []
    if (!open || !sale?.id || !accessToken || (!shouldPoll && pendingCreditNotes.length === 0)) return
    const timer = window.setInterval(() => {
      const refreshes = pendingCreditNotes.map((note) =>
        salesService.refreshCreditNote(accessToken, note.id).then((result) => ({ ...result, estado: result.estado ?? '' })),
      )
      if (shouldPoll) {
        refreshes.push(
          salesService.refreshElectronicStatus(accessToken, sale.id).then((result) => ({ ...result, estado: result.estado ?? '' })),
        )
      }
      void Promise.all(refreshes)
        .then(() => salesService.getReceipt(accessToken, sale.id))
        .then(setReceipt)
        .catch(() => null)
    }, 5_000)
    return () => window.clearInterval(timer)
  }, [accessToken, open, receipt?.document.creditNotes, receipt?.document.electronicStatus, sale?.id])

  const handleIssueCreditNote = useCallback(async () => {
    if (!sale?.id || !accessToken) return
    setCreditNoteBusy(true)
    try {
      const result = await salesService.issueCreditNote(accessToken, sale.id, {
        codigoMotivo: creditNoteReason,
        ...(creditNoteDescription.trim() ? { descripcion: creditNoteDescription.trim() } : {}),
      })
      toast.success(`Nota de crédito ${result.serie}-${result.numero} firmada y enviada a cola.`)
      setShowCreditNoteForm(false)
      setCreditNoteDescription('')
      setReceipt(await salesService.getReceipt(accessToken, sale.id))
    } catch (nextError) {
      toast.error(getApiErrorMessage(nextError))
      const latest = await salesService.getReceipt(accessToken, sale.id).catch(() => null)
      if (latest) setReceipt(latest)
    } finally {
      setCreditNoteBusy(false)
    }
  }, [accessToken, creditNoteDescription, creditNoteReason, sale?.id])

  const handleDownloadSignedXml = useCallback(async () => {
    if (!sale?.id || !accessToken || !receipt?.document.electronicFilename) return
    try {
      const response = await fetch(salesService.getSignedXmlUrl(sale.id), {
        headers: { Authorization: `Bearer ${accessToken}` },
      })
      if (!response.ok) throw new Error('XmlPeru todavía no ha devuelto un XML firmado.')
      const blob = await response.blob()
      downloadFile(new File([blob], `${receipt.document.electronicFilename}.xml`, { type: 'application/xml' }))
      toast.success('XML firmado descargado.')
    } catch (nextError) {
      toast.error(getApiErrorMessage(nextError))
    }
  }, [accessToken, receipt?.document.electronicFilename, sale?.id])

  const handleRetryElectronic = useCallback(async () => {
    if (!sale?.id || !accessToken) return
    try {
      await salesService.retryElectronicEmission(accessToken, sale.id)
      toast.success('La emisión se volvió a poner en cola.')
      const latest = await salesService.getReceipt(accessToken, sale.id)
      setReceipt(latest)
    } catch (nextError) {
      toast.error(getApiErrorMessage(nextError))
    }
  }, [accessToken, sale?.id])

  const handleSendElectronic = useCallback(async () => {
    if (!sale?.id || !accessToken) return
    try {
      await salesService.sendElectronicDocument(accessToken, sale.id)
      toast.success('Comprobante enviado a SUNAT. Estamos consultando su respuesta.')
      const latest = await salesService.getReceipt(accessToken, sale.id)
      setReceipt(latest)
    } catch (nextError) {
      toast.error(getApiErrorMessage(nextError))
    }
  }, [accessToken, sale?.id])

  const handlePrint = useCallback(() => {
    if (!sale?.id || !accessToken) return

    void auditService
      .logReceiptAction(accessToken, sale.id, 'PRINT_RECEIPT', {
        source: 'ReceiptDialog',
      })
      .catch(() => null)

    const url = `/print/sales/${sale.id}?print=1`
    window.open(url, '_blank', 'noopener,noreferrer')
  }, [accessToken, sale?.id])

  const handleDownloadPdf = useCallback(async () => {
    if (!sale?.id || !receipt || !accessToken) return

    try {
      const fileName = `ticket-${receipt.document.correlativo}.pdf`
      const blob = await createReceiptPdf(receipt)
      const file = new File([blob], fileName, { type: 'application/pdf' })
      downloadFile(file)
      await auditService.logReceiptAction(accessToken, sale.id, 'DOWNLOAD_RECEIPT_PDF', {
        source: 'ReceiptDialog',
      })
      toast.success('PDF descargado.')
    } catch (nextError) {
      toast.error(getApiErrorMessage(nextError))
    }
  }, [accessToken, receipt, sale?.id])

  const handleShare = useCallback(async () => {
    if (!sale?.id || !receipt || !accessToken) return

    const shareMessage = message ?? `Ticket ${receipt.document.correlativo}`

    try {
      const fileName = `ticket-${receipt.document.correlativo}.pdf`
      const blob = await createReceiptPdf(receipt)
      const file = new File([blob], fileName, { type: 'application/pdf' })

      if (navigator.share && (!navigator.canShare || navigator.canShare({ files: [file] }))) {
        await navigator.share({
          title: `Ticket ${receipt.document.correlativo}`,
          text: shareMessage,
          files: [file],
        })
        await auditService.logReceiptAction(accessToken, sale.id, 'SHARE_RECEIPT', {
          source: 'ReceiptDialog',
        })
        return
      }

      downloadFile(file)
      await auditService.logReceiptAction(accessToken, sale.id, 'DOWNLOAD_RECEIPT_PDF', {
        source: 'ReceiptDialog',
        fallback: 'download',
      })
      await copyToClipboard(shareMessage)
      toast.success('PDF descargado. Mensaje copiado para compartir.')
    } catch (nextError) {
      if (nextError instanceof ApiError && nextError.status === 401) {
        const { handledAsMock } = await internalHandleUnauthorized()
        if (!handledAsMock) {
          void onUnauthorized?.()
        }
        return
      }

      toast.error(getApiErrorMessage(nextError))
    }
  }, [accessToken, internalHandleUnauthorized, message, onUnauthorized, receipt, sale?.id])

  const handleToggleFullscreen = useCallback(() => {
    setIsFullscreen((current) => !current)
  }, [])

  return open ? (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        onOpenChange(nextOpen)
        if (!nextOpen) {
          setReceipt(null)
        }
      }}
    >
      <DialogContent
        className={
          isFullscreen
            ? 'h-[96vh] w-[96vw] max-w-[96vw] overflow-y-auto'
            : 'max-h-[90vh] overflow-y-auto sm:max-w-2xl'
        }
      >
        <DialogHeader>
          <DialogTitle>Ticket 80mm</DialogTitle>
          <DialogDescription>Venta {sale?.code ?? '—'}.</DialogDescription>
        </DialogHeader>

        {isLoading ? (
          <div className="flex items-center justify-center py-10">
            <Loader className="h-7 w-7" />
          </div>
        ) : error ? (
          <div className="rounded-xl border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive">
            {error}
          </div>
        ) : receipt ? (
          <div className="grid gap-2">
            {receipt.document.tipoComprobante !== 'TICKET' && (() => {
              const summary = getElectronicStatusSummary(receipt.document.electronicStatus)
              if (!summary) return null
              const { Icon } = summary
              return (
                <div className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-sm ${summary.className}`}>
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>Comprobante electrónico: <strong>{summary.label}</strong></span>
                  {receipt.document.electronicEnvironment === '01' ? <span className="ml-auto rounded-full bg-white/70 px-2 py-0.5 text-xs">Demo</span> : null}
                </div>
              )
            })()}
            {receipt.document.tipoComprobante !== 'TICKET' &&
            receipt.document.electronicMessage &&
            !['ACEPTADO', 'ACEPTADO_CON_OBSERVACIONES'].includes(receipt.document.electronicStatus ?? '') ? (
              <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
                {receipt.document.electronicMessage}
              </div>
            ) : null}
            <ReceiptViewer receipt={receipt} />
          </div>
        ) : null}

        <div className="grid gap-2">
          {receipt?.document.creditNotes.map((note) => (
            <div key={note.id} className="rounded-xl border border-border bg-muted/30 p-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2"><strong>Nota de crédito {note.correlativo}</strong><span className={`rounded-full border px-2 py-0.5 text-xs ${['ACEPTADO', 'ACEPTADO_CON_OBSERVACIONES'].includes(note.estado) ? 'border-emerald-300 bg-emerald-50 text-emerald-800' : ['RECHAZADO', 'ERROR_VALIDACION'].includes(note.estado) ? 'border-destructive/40 bg-destructive/5 text-destructive' : 'border-amber-300 bg-amber-50 text-amber-900'}`}>{note.estado.replaceAll('_', ' ')}</span></div>
              <p className="mt-1 text-muted-foreground">{note.descripcionMotivo}</p>
              {note.codigoMotivo === '06' ? (
                <p className={`mt-2 rounded-md px-2 py-1.5 text-xs ${note.operationalReturn ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-900'}`}>
                  {note.operationalReturn
                    ? `Devolución vinculada: ${note.operationalReturn.codigo} · reembolso ${formatCurrency(note.operationalReturn.refundAmount)}`
                    : 'Devolución operativa pendiente de vincular.'}
                </p>
              ) : null}
              {note.mensaje ? <p className={`mt-1 ${['ACEPTADO', 'ACEPTADO_CON_OBSERVACIONES'].includes(note.estado) ? 'text-emerald-800' : ['RECHAZADO', 'ERROR_VALIDACION'].includes(note.estado) ? 'text-destructive' : 'text-muted-foreground'}`}>{note.mensaje}</p> : null}
            </div>
          ))}
          {receipt?.document.tipoComprobante !== 'TICKET' && receipt?.document.electronicStatus === 'ACEPTADO' && (() => {
            const latestNote = receipt.document.creditNotes.at(-1)
            return !latestNote || ['ERROR_VALIDACION', 'RECHAZADO'].includes(latestNote.estado) || (latestNote.estado === 'PENDIENTE_REVISION' && !latestNote.externalId)
          })() ? (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-500/40 dark:bg-amber-950/30 dark:text-amber-100">
              <div className="flex items-start gap-2"><FileMinus2 className="mt-0.5 h-4 w-4 shrink-0" /><div><strong>Nota de crédito</strong><p className="mt-1">La nota documenta la devolución ante SUNAT. Registra también el reembolso y la recepción del producto en Cambiar productos; si cubre toda la venta, ambos registros se vinculan automáticamente.</p></div></div>
              {showCreditNoteForm ? <div className="mt-3 grid gap-2 sm:grid-cols-[minmax(180px,0.8fr)_minmax(200px,1.2fr)_auto] sm:items-end">
                <label className="grid gap-1 text-xs font-medium">Motivo<select className="h-10 rounded-md border bg-background px-3 text-sm" value={creditNoteReason} onChange={(event) => setCreditNoteReason(event.target.value as '01' | '06')}><option value="06">Devolución total</option><option value="01">Anulación de la operación</option></select></label>
                <label className="grid gap-1 text-xs font-medium">Sustento (opcional)<input className="h-10 rounded-md border bg-background px-3 text-sm" maxLength={250} value={creditNoteDescription} onChange={(event) => setCreditNoteDescription(event.target.value)} placeholder="Detalle breve del motivo" /></label>
                <Button type="button" variant="danger" onClick={() => void handleIssueCreditNote()} disabled={creditNoteBusy}>{creditNoteBusy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <FileMinus2 className="h-4 w-4" />}Emitir nota</Button>
              </div> : <Button className="mt-3" type="button" variant="outline" onClick={() => setShowCreditNoteForm(true)}>{receipt.document.creditNotes.at(-1)?.estado === 'PENDIENTE_REVISION' ? 'Reintentar emisión segura' : receipt.document.creditNotes.length ? 'Preparar nueva nota' : 'Preparar nota de crédito'}</Button>}
            </div>
          ) : null}
          {receipt?.document.tipoComprobante !== 'TICKET' && receipt?.document.electronicFilename ? (
            <Button type="button" variant="outline" onClick={handleDownloadSignedXml}>
              Descargar XML firmado
            </Button>
          ) : null}
          {['PENDIENTE_REVISION', 'PENDIENTE_FIRMA', 'SIN_CREDENCIAL', 'ERROR_CREDENCIAL', 'RUC_NO_COINCIDE', 'CONFIGURACION_INCOMPLETA', 'PRODUCCION_BLOQUEADA', 'ERROR_XMLPERU'].includes(receipt?.document.electronicStatus ?? '') ? (
            <Button type="button" variant="outline" onClick={handleRetryElectronic}>
              Reintentar emisión segura
            </Button>
          ) : null}
          {receipt?.document.electronicStatus === 'PENDIENTE_ENVIO_MANUAL' ? (
            <Button type="button" variant="success" onClick={handleSendElectronic}>
              Enviar comprobante a SUNAT
            </Button>
          ) : null}
          <Button type="button" onClick={handlePrint} disabled={!sale?.id}>
            Imprimir
          </Button>
          <Button type="button" variant="outline" onClick={handleDownloadPdf} disabled={!receipt}>
            Guardar PDF
          </Button>
          <Button type="button" variant="outline" onClick={handleShare} disabled={!receipt}>
            Compartir
          </Button>
          <Button type="button" variant="ghost" onClick={handleToggleFullscreen} disabled={!receipt}>
            {isFullscreen ? (
              <>
                <Minimize2 className="h-4 w-4" />
                Salir de pantalla completa
              </>
            ) : (
              <>
                <Maximize2 className="h-4 w-4" />
                Ver en pantalla completa
              </>
            )}
          </Button>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cerrar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  ) : null
}

