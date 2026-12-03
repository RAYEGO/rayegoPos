import { useCallback, useMemo, useRef } from 'react'
import { useLocation } from 'react-router-dom'
import { AlertTriangle, Clock, LogIn } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { useInactivityContext } from '@/contexts/InactivityProvider'

export function SessionWarningModal() {
  const location = useLocation()
  const {
    status,
    warningReason,
    warningCountdownSeconds,
    acknowledgeWarning,
    pendingOperation,
    settings,
    markExpired,
  } = useInactivityContext()

const isProtectedArea = location.pathname.startsWith('/app') || location.pathname.startsWith('/print/')
const open = isProtectedArea && status === 'warning'
const handlingContinueRef = useRef(false)

const handleContinue = useCallback(async () => {
  if (handlingContinueRef.current) return

  handlingContinueRef.current = true

  try {
    await acknowledgeWarning()
  } catch {
    /* no-op */
  } finally {
    window.setTimeout(() => {
      handlingContinueRef.current = false
    }, 2000)
  }
}, [acknowledgeWarning])



  const copy = useMemo(() => {
    const isAbsolute = warningReason === 'absolute-expiry'
    const minutesLeft = Math.ceil(warningCountdownSeconds / 60)
    const hasSingleMinute = warningCountdownSeconds < 90
    const timeLeft =
      isAbsolute || hasSingleMinute
        ? `${warningCountdownSeconds} s`
        : `${warningCountdownSeconds}s`
    return {
      isAbsolute,
      timeLeft,
      title: isAbsolute ? 'Tu sesión está por expirar' : 'Tu sesión está por expirar',
      subtitle: isAbsolute
        ? 'Tu sesión se acerca al límite de duración permitido. Renueva la sesión para continuar trabajando.'
        : 'Por inactividad, tu sesión de Rayego POS se cerrará automáticamente.',
      timeBoxLabel: isAbsolute ? 'Tiempo restante máximo' : 'Cierre automático en',
      hint: isAbsolute
        ? 'Para mantener tus trabajos pulsa &ldquo;Continuar sesión&rdquo; antes de que termine el conteo. Se intentará renovar la sesión automáticamente.'
        : 'Si deseas seguir trabajando, pulsa &ldquo;Continuar sesión&rdquo; antes de que termine el conteo.',
      idleLine: isAbsolute
        ? null
        : `· Tiempo límite de inactividad: ${Math.round(settings.idleTimeoutMs / 60000)} minutos`,
      absoluteLine: isAbsolute
        ? minutesLeft <= 1
          ? '· Tu sesión está a menos de 2 minutos de expirar de forma permanente.'
          : `· La sesión expirará de forma permanente en ~${minutesLeft} minuto(s) si no se renueva.`
        : null,
      continueLabel: isAbsolute ? 'Continuar sesión' : 'Continuar trabajando',
    }
  }, [warningReason, warningCountdownSeconds, settings.idleTimeoutMs])



  const handleLogoutNow = () => {
    console.log('[SESSION WARNING] CLOSE CLICK')
    markExpired({
      reason: 'manual-logout',
      message: 'El usuario solicitó cerrar sesión desde el aviso de inactividad.',
    })
    console.log('[SESSION WARNING] handleLogoutNow MARK EXPIRED RETURNED')
  }
  return open ? (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        // Cerrar con la X expresa que el usuario sigue trabajando, igual que
        // el botón principal. No debe dejar el diálogo invisible mientras el
        // contador continúa corriendo.
        if (!nextOpen) void handleContinue()
      }}
    >
      <DialogContent
        data-session-warning="true"
        className="sm:max-w-md"
        onInteractOutside={(e) => {
          e.preventDefault()
        }}
        onEscapeKeyDown={(e) => {
          e.preventDefault()
        }}
        onOpenAutoFocus={(e) => {
          e.preventDefault()
        }}
      >
        <DialogHeader>
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300">
              <AlertTriangle className="h-6 w-6" aria-hidden="true" />
            </div>
            <div className="flex-1">
              <DialogTitle className="text-lg font-semibold">
                {copy.title}
              </DialogTitle>
              <DialogDescription className="mt-1 text-sm">
                {copy.subtitle}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-4">
          <div className="rounded-lg border border-amber-200 bg-amber-50/80 p-4 dark:border-amber-500/30 dark:bg-amber-500/10">
            <div className="flex items-center gap-2 text-sm font-medium text-amber-800 dark:text-amber-200">
              <Clock className="h-4 w-4" aria-hidden="true" />
              {copy.timeBoxLabel}
              <span
                className="inline-flex min-w-[3rem] items-center justify-center rounded-md bg-amber-600 px-2 py-0.5 font-mono text-base font-bold text-white"
                aria-live="polite"
                aria-atomic="true"
              >
                {copy.timeLeft}
              </span>
            </div>
            <p
              className="mt-2 text-xs text-amber-700 dark:text-amber-300/90"
              dangerouslySetInnerHTML={{ __html: copy.hint }}
            />
          </div>

          {pendingOperation ? (
            <div className="rounded-lg border border-dashed border-rose-200 bg-rose-50/70 p-3 dark:border-rose-500/30 dark:bg-rose-500/10">
              <p className="text-xs font-semibold text-rose-700 dark:text-rose-200">
                Tienes una operación en curso: {pendingOperation.label}
              </p>
              <p className="mt-1 text-xs text-rose-600/90 dark:text-rose-300/90">
                Si la sesión se cierra, intentaremos recuperarla después de que vuelvas a iniciar
                sesión.
              </p>
            </div>
          ) : null}

          <ul className="space-y-1 text-xs text-muted-foreground">
            {copy.idleLine ? <li>{copy.idleLine}</li> : null}
            {copy.absoluteLine ? <li>{copy.absoluteLine}</li> : null}
            {!copy.isAbsolute ? (
              <li>
                · Cualquier clic, escritura, scroll o selección cuenta como actividad y reinicia
                el temporizador.
              </li>
            ) : null}
          </ul>
        </div>

        <DialogFooter className="mt-2 flex-col-reverse gap-2 sm:flex-row sm:justify-between">
          <Button
            type="button"
            variant="ghost"
            onClick={handleLogoutNow}
            className="justify-start gap-2 text-muted-foreground hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10"
          >
            <LogIn className="h-4 w-4 rotate-180" aria-hidden="true" />
            Cerrar sesión ahora
          </Button>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="primary"
              size="lg"
              onClick={handleContinue}
              className="gap-2 shadow-sm"
            >
              {copy.continueLabel}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  ) : null
}
