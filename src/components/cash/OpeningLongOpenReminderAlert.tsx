import { useEffect, useState } from 'react'
import { Bell, TriangleAlert } from 'lucide-react'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useAuthorization } from '@/hooks/useAuthorization'
import type { CashDrawerRecord } from '@/types/cashier'
import {
  LONG_OPENING_REMINDER_TITLE,
  resolveOpeningLongOpenReminder,
  type OpeningLongOpenReminder,
} from '@shared/cashOpeningReminder'

/** Refresco del aviso para aparecer al cruzar las 24 h con la página abierta. */
const REMINDER_REFRESH_MS = 60_000

function useReminderTime(enabled: boolean) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!enabled) return
    setNow(Date.now())
    const interval = window.setInterval(() => setNow(Date.now()), REMINDER_REFRESH_MS)
    return () => window.clearInterval(interval)
  }, [enabled])
  return now
}

function OpeningReminderCard({
  reminder,
  drawerName,
}: {
  reminder: OpeningLongOpenReminder
  drawerName: string
}) {
  return (
    <Alert variant="warning" className="p-3">
      <AlertTitle className="flex items-center gap-2">
        <TriangleAlert aria-hidden="true" className="h-4 w-4 shrink-0" />
        {LONG_OPENING_REMINDER_TITLE}
      </AlertTitle>
      <AlertDescription className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
        <span className="basis-full font-medium text-foreground">{drawerName}</span>
        <span>Lleva abierta {reminder.elapsedText}</span>
        <span>Desde el {reminder.openedAtLabel}</span>
      </AlertDescription>
    </Alert>
  )
}

export function CashOpeningNotifications({ drawers }: { drawers: CashDrawerRecord[] }) {
  const { can } = useAuthorization()
  const canSeeReminder = can('caja.turnos.supervisar')
  const now = useReminderTime(canSeeReminder)
  if (!canSeeReminder) return null

  const alerts = drawers.flatMap((drawer) => {
    if (drawer.status !== 'ABIERTA') return []
    const reminder = resolveOpeningLongOpenReminder({ fechaApertura: drawer.openedAt, now })
    return reminder.shouldRemind ? [{ drawer, reminder }] : []
  })

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="relative h-9 w-9"
          aria-label={alerts.length ? 'Notificaciones de Caja, hay alertas' : 'Notificaciones de Caja'}
        >
          <Bell aria-hidden="true" />
          {alerts.length ? (
            <span aria-hidden="true" className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-amber-500" />
          ) : null}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-80 max-w-[calc(100vw-2rem)] p-2">
        <DropdownMenuLabel>Notificaciones de Caja</DropdownMenuLabel>
        {alerts.length ? (
          <div className="space-y-2">
            {alerts.map(({ drawer, reminder }) => (
              <OpeningReminderCard
                key={drawer.id}
                drawerName={drawer.name}
                reminder={reminder}
              />
            ))}
          </div>
        ) : (
          <p className="px-2 py-3 text-sm text-muted-foreground">No hay alertas de caja.</p>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
