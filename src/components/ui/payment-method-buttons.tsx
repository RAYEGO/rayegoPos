import { Banknote, Building2, CreditCard, Smartphone, Check } from 'lucide-react'
import { Button } from '@/components/ui/button'

const appearance: Record<string, { Icon: typeof Banknote; selected: string }> = {
  EFECTIVO: { Icon: Banknote, selected: 'border-emerald-600 bg-emerald-100 text-emerald-900 hover:bg-emerald-200 dark:bg-emerald-950 dark:text-emerald-100' },
  YAPE: { Icon: Smartphone, selected: 'border-violet-600 bg-violet-100 text-violet-900 hover:bg-violet-200 dark:bg-violet-950 dark:text-violet-100' },
  PLIN: { Icon: Smartphone, selected: 'border-teal-600 bg-teal-100 text-teal-900 hover:bg-teal-200 dark:bg-teal-950 dark:text-teal-100' },
  TRANSFERENCIA: { Icon: Building2, selected: 'border-blue-600 bg-blue-100 text-blue-900 hover:bg-blue-200 dark:bg-blue-950 dark:text-blue-100' },
  TARJETA: { Icon: CreditCard, selected: 'border-slate-600 bg-slate-100 text-slate-900 hover:bg-slate-200 dark:bg-slate-900 dark:text-slate-100' },
}

export function PaymentMethodButtons({ methods, value, onChange, disabled, error, label = 'Medio de pago' }: {
  methods: ReadonlyArray<{ id: string; name: string; code: string }>
  value: string
  onChange: (value: string) => void
  disabled?: boolean
  error?: string
  label?: string
}) {
  return <fieldset className="space-y-2" disabled={disabled}>
    <legend className="mb-2 text-sm font-medium">{label} <span className="text-destructive">*</span></legend>
    <div className="flex flex-wrap gap-2">
      {methods.map((method) => {
        const { Icon, selected } = appearance[method.code] ?? { Icon: CreditCard, selected: 'border-primary bg-primary/10 text-primary' }
        const isSelected = value === method.id
        return <Button key={method.id} type="button" variant="outline" aria-pressed={isSelected}
          className={`min-h-11 ${isSelected ? selected : ''}`} disabled={disabled} onClick={() => onChange(method.id)}>
          <Icon className="h-4 w-4" />{method.name}{isSelected ? <Check className="h-4 w-4" /> : null}
        </Button>
      })}
    </div>
    {!methods.length ? <p className="text-sm text-muted-foreground">No hay medios de pago disponibles.</p> : null}
    {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
  </fieldset>
}
