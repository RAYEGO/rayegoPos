import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeftRight, Banknote, Plus, RefreshCw, Smartphone } from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '@/hooks/useAuth'
import { useHandleUnauthorized } from '@/hooks/useHandleUnauthorized'
import { ApiError } from '@/services/apiClient'
import { fundsService } from '@/services/fundsService'
import type { FundMovementPage, FundOperationInput, FundsResponse } from '@/types/funds'
import { Button } from '@/components/ui/button'
import { PaymentMethodButtons } from '@/components/ui/payment-method-buttons'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

const currency = (amount: number) => new Intl.NumberFormat('es-PE', { style: 'currency', currency: 'PEN' }).format(amount)
const DIGITAL_METHOD_CODES = new Set(['YAPE', 'PLIN', 'TRANSFERENCIA'])

function summarizeFundMethods(funds: FundsResponse['funds'], methods: FundsResponse['methods']) {
  const cashMethod = methods.find((method) => method.code === 'EFECTIVO')
  const cash = funds.reduce((sum, entry) => sum + (entry.balances.find((balance) => balance.paymentMethodId === cashMethod?.id)?.amount ?? 0), 0)
  const digital = methods.filter((method) => DIGITAL_METHOD_CODES.has(method.code)).map((method) => ({
    ...method,
    amount: funds.reduce((sum, entry) => sum + (entry.balances.find((balance) => balance.paymentMethodId === method.id)?.amount ?? 0), 0),
  }))
  return { cash, digital, digitalTotal: digital.reduce((sum, method) => sum + method.amount, 0) }
}

export function FundsSection({ onBusyChange }: { onBusyChange: (busy: boolean) => void }) {
  const { session } = useAuth()
  const token = session?.accessToken ?? ''
  const unauthorized = useHandleUnauthorized('Fondos')
  const [data, setData] = useState<FundsResponse | null>(null)
  const [fundId, setFundId] = useState('')
  const [page, setPage] = useState(1)
  const [movements, setMovements] = useState<FundMovementPage | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formOpen, setFormOpen] = useState(false)
  const [type, setType] = useState<FundOperationInput['type']>('INGRESO')
  const [destinationId, setDestinationId] = useState('')
  const [methodId, setMethodId] = useState('')
  const [methodError, setMethodError] = useState('')
  const [amount, setAmount] = useState('')
  const [concept, setConcept] = useState('')
  const [reference, setReference] = useState('')
  const intent = useRef<{ signature: string; key: string } | null>(null)
  const busy = useRef(false)
  const fund = data?.funds.find((entry) => entry.id === fundId)
  const destinations = data?.funds.filter((entry) => Boolean(entry.branchId) !== Boolean(fund?.branchId)) ?? []
  const fundMethodSummary = data ? summarizeFundMethods(fund ? [fund] : [], data.methods) : null
  const companyMethodSummary = data?.canManage ? summarizeFundMethods(data.funds, data.methods) : null

  const load = useCallback(async () => {
    if (!token) return
    setLoading(true)
    setError('')
    try {
      const result = await fundsService.getFunds(token)
      setData(result)
      setFundId((current) => result.funds.some((entry) => entry.id === current) ? current : result.funds[0]?.id ?? '')
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) void unauthorized()
      setError(error instanceof Error ? error.message : 'No se pudieron consultar los fondos.')
    } finally {
      setLoading(false)
    }
  }, [token, unauthorized])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    if (!fundId || !token) return
    let current = true
    setMovements(null)
    void fundsService.getMovements(token, fundId, page).then(
      (result) => { if (current) setMovements(result) },
      (error: unknown) => {
        if (!current) return
        if (error instanceof ApiError && error.status === 401) void unauthorized()
        setError(error instanceof Error ? error.message : 'No se pudieron cargar los movimientos.')
      },
    )
    return () => { current = false }
  }, [token, fundId, page, data, unauthorized])

  function openForm(nextType: FundOperationInput['type']) {
    setType(nextType)
    setDestinationId('')
    setMethodId('')
    setMethodError('')
    setAmount('')
    setConcept('')
    setReference('')
    intent.current = null
    setFormOpen(true)
  }

  async function save(event: React.FormEvent) {
    event.preventDefault()
    if (busy.current || !fund) return
    if (!data?.methods.some((entry) => entry.id === methodId)) {
      setMethodError('Selecciona un medio de pago.')
      toast.error('Selecciona un medio de pago.')
      return
    }
    if (type === 'TRANSFERENCIA' && !destinations.some((entry) => entry.id === destinationId)) {
      toast.error('Selecciona el fondo de destino.')
      return
    }
    const value = Number(amount)
    if (!Number.isFinite(value) || value <= 0 || Math.abs(value * 100 - Math.round(value * 100)) > 0.001) {
      toast.error('Ingresa un monto positivo con hasta dos decimales.')
      return
    }
    const body = {
      type, fundId, paymentMethodId: methodId, amount: value,
      destinationId: type === 'TRANSFERENCIA' ? destinationId : undefined,
      concept: concept.trim(), reference: reference.trim() || undefined,
    }
    const signature = JSON.stringify(body)
    if (intent.current?.signature !== signature) intent.current = { signature, key: crypto.randomUUID() }
    busy.current = true
    setSaving(true)
    onBusyChange(true)
    try {
      await fundsService.createOperation(token, { ...body, idempotencyKey: intent.current.key })
      intent.current = null
      setFormOpen(false)
      setPage(1)
      toast.success('Movimiento registrado.')
      await load()
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) void unauthorized()
      toast.error(error instanceof Error ? error.message : 'No se pudo registrar el movimiento.')
    } finally {
      busy.current = false
      setSaving(false)
      onBusyChange(false)
    }
  }

  return (
    <div className="space-y-4">
          {data?.canManage ? (
            <div className="space-y-3 rounded-xl border bg-muted/10 p-4">
              <div>
                <p className="text-sm text-muted-foreground">Total de fondos · sucursales y fondo general</p>
                <p className="text-2xl font-semibold">{currency(data.funds.reduce((sum, entry) => sum + entry.balance, 0))}</p>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <div className="rounded-lg border bg-background p-3">
                  <p className="flex items-center gap-2 text-xs text-muted-foreground"><Banknote className="h-4 w-4 text-emerald-700" />Efectivo total</p>
                  <p className="mt-1 font-semibold">{currency(companyMethodSummary?.cash ?? 0)}</p>
                </div>
                <div className="rounded-lg border bg-background p-3">
                  <p className="flex items-center gap-2 text-xs text-muted-foreground"><Smartphone className="h-4 w-4 text-teal-700" />Digital total</p>
                  <p className="mt-1 font-semibold">{currency(companyMethodSummary?.digitalTotal ?? 0)}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {companyMethodSummary?.digital.map((method) => <span key={method.id} className="rounded-md bg-muted px-2 py-1 text-xs">{method.name} · {currency(method.amount)}</span>)}
                  </div>
                </div>
              </div>
              {data.funds.some((entry) => entry.balances.some((row) => row.amount > 0 && !data.methods.some((method) => method.id === row.paymentMethodId && (method.code === 'EFECTIVO' || DIGITAL_METHOD_CODES.has(method.code))))) ? (
                <p className="text-xs text-muted-foreground">El saldo total incluye otros medios con disponibilidad.</p>
              ) : null}
            </div>
          ) : null}
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          <div className="flex items-end gap-2">
            <div className="min-w-0 flex-1 space-y-1">
              <Label htmlFor="fund-account">Fondo</Label>
              <Select value={fundId} disabled={saving || loading} onValueChange={(value) => {
                setFundId(value); setPage(1); setFormOpen(false); setError('')
              }}>
                <SelectTrigger id="fund-account"><SelectValue placeholder="Seleccionar fondo" /></SelectTrigger>
                <SelectContent>
                  {data?.funds.map((entry) => <SelectItem key={entry.id} value={entry.id}>{entry.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <Button variant="outline" size="icon" disabled={loading || saving} onClick={() => void load()} aria-label="Actualizar fondos"><RefreshCw /></Button>
          </div>
          {fund ? (
            <>
              <div className="space-y-3 rounded-xl border bg-muted/20 p-4">
                <div>
                  <p className="text-sm text-muted-foreground">Saldo total del fondo</p>
                  <p className="text-2xl font-semibold">{currency(fund.balance)}</p>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  <div className="rounded-lg border bg-background p-3">
                    <p className="flex items-center gap-2 text-xs text-muted-foreground"><Banknote className="h-4 w-4 text-emerald-700" />Efectivo disponible</p>
                    <p className="mt-1 font-semibold">{currency(fundMethodSummary?.cash ?? 0)}</p>
                  </div>
                  <div className="rounded-lg border bg-background p-3">
                    <p className="flex items-center gap-2 text-xs text-muted-foreground"><Smartphone className="h-4 w-4 text-teal-700" />Digital disponible</p>
                    <p className="mt-1 font-semibold">{currency(fundMethodSummary?.digitalTotal ?? 0)}</p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {fundMethodSummary?.digital.map((method) => <span key={method.id} className="rounded-md bg-muted px-2 py-1 text-xs">{method.name} · {currency(method.amount)}</span>)}
                    </div>
                  </div>
                </div>
                {fund.balances.some((row) => row.amount > 0 && data?.methods.some((method) => method.id === row.paymentMethodId && (method.code === 'EFECTIVO' || DIGITAL_METHOD_CODES.has(method.code))) !== true) ? (
                  <p className="text-xs text-muted-foreground">Otros medios también forman parte del saldo total.</p>
                ) : null}
              </div>
              {data?.canManage ? (
                <div className="flex flex-wrap gap-2">
                  {!fund.branchId ? <Button size="sm" variant="outline" disabled={saving} onClick={() => openForm('INGRESO')}><Plus />Ingresar fondos</Button> : null}
                  <Button size="sm" variant="outline" disabled={saving} onClick={() => openForm('TRANSFERENCIA')}><ArrowLeftRight />{fund.branchId ? 'Transferir al fondo general' : 'Reponer caja chica'}</Button>
                  <Button size="sm" variant="outline" disabled={saving} onClick={() => openForm('GASTO')}><Banknote />Registrar gasto</Button>
                </div>
              ) : null}
              {formOpen && data?.canManage ? (
                <form onSubmit={save} className="space-y-3 rounded-xl border p-4">
                  <h3 className="font-medium">{type === 'INGRESO' ? 'Ingreso al fondo general' : type === 'GASTO' ? 'Registrar gasto' : 'Transferir fondos'}</h3>
                  <fieldset disabled={saving} className="grid gap-3 sm:grid-cols-2">
                    {type === 'TRANSFERENCIA' ? <div className="space-y-1 sm:col-span-2">
                      <Label htmlFor="fund-destination">Destino</Label>
                      <Select required value={destinationId} onValueChange={setDestinationId} disabled={saving}>
                        <SelectTrigger id="fund-destination"><SelectValue placeholder="Seleccionar destino" /></SelectTrigger>
                        <SelectContent>
                          {destinations.map((entry) => <SelectItem key={entry.id} value={entry.id}>{entry.name}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div> : null}
                    <div className="space-y-1 sm:col-span-2">
                      <PaymentMethodButtons
                        methods={data.methods}
                        value={methodId}
                        onChange={(value) => { setMethodId(value); setMethodError('') }}
                        disabled={saving}
                        error={methodError}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="fund-amount">Monto</Label>
                      <Input id="fund-amount" required type="number" min="0.01" max="999999999999.99" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
                      {type === 'TRANSFERENCIA' && methodId ? (() => {
                        const available = fund.balances.find((row) => row.paymentMethodId === methodId)?.amount ?? 0
                        const value = Number(amount)
                        const remaining = available - (Number.isFinite(value) && value > 0 ? value : 0)
                        return <p className={remaining < 0 ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'}>
                          {remaining < 0 ? 'El monto supera el saldo disponible.' : `Quedará en este fondo: ${currency(remaining)} · ${data.methods.find((entry) => entry.id === methodId)?.name ?? ''}`}
                        </p>
                      })() : null}
                    </div>
                    <div className="space-y-1 sm:col-span-2"><Label htmlFor="fund-concept">Concepto</Label><Input id="fund-concept" required maxLength={200} value={concept} onChange={(e) => setConcept(e.target.value)} /></div>
                    <div className="space-y-1 sm:col-span-2"><Label htmlFor="fund-reference">Comprobante o código de operación</Label><Input id="fund-reference" required={data.methods.find((entry) => entry.id === methodId)?.requiresReference} maxLength={120} value={reference} onChange={(e) => setReference(e.target.value)} /></div>
                    <div className="flex gap-2 sm:col-span-2"><Button type="submit">{saving ? 'Guardando…' : 'Registrar'}</Button><Button type="button" variant="ghost" onClick={() => setFormOpen(false)}>Cancelar</Button></div>
                  </fieldset>
                </form>
              ) : null}
              <h3 className="font-medium">Movimientos</h3>
              {!movements ? <p className="text-sm text-muted-foreground">Consultando movimientos…</p> : movements.items.length === 0 ? (
                <p className="text-sm text-muted-foreground">Este fondo aún no tiene movimientos.</p>
              ) : movements.items.map((row) => (
                <div key={row.id} className="space-y-1 rounded-lg border p-3 text-sm">
                  <div className="flex justify-between gap-3"><p className="break-words font-medium">{row.concept}</p><span className={row.type === 'INGRESO' ? 'shrink-0 text-emerald-700 dark:text-emerald-400' : 'shrink-0 text-destructive'}>{row.type === 'INGRESO' ? '+' : '−'}{currency(row.amount)}</span></div>
                  <p className="text-xs text-muted-foreground">{row.paymentMethod} · Saldo {currency(row.balanceAfter)}</p>
                  <p className="text-xs text-muted-foreground">{row.actor} · {new Date(row.createdAt).toLocaleString('es-PE', { timeZone: 'America/Lima' })}</p>
                  {row.reference ? <p className="break-words text-xs">Comprobante {row.reference}</p> : null}
                </div>
              ))}
              {movements && movements.totalPages > 1 ? <div className="flex items-center justify-between gap-2">
                <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Anterior</Button>
                <span className="text-xs">{page} / {movements.totalPages}</span>
                <Button variant="outline" size="sm" disabled={page >= movements.totalPages} onClick={() => setPage(page + 1)}>Siguiente</Button>
              </div> : null}
            </>
          ) : null}
    </div>
  )
}
