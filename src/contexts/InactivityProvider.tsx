import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { createSafeContext } from '@/lib/safe-context'
import { useAuth } from '@/hooks/useAuth'
import { authService } from '@/services/authService'
import {
  readSecurityTimeouts,
  readPendingOperation,
  INACTIVITY_STORAGE_KEY,
  type PendingOperationSnapshot,
  type SecurityTimeoutSettings,
} from '@/config/security'

import {
  AUTH_SESSION_CLEARED_EVENT,
  AUTH_SESSION_UPDATED_EVENT,
} from '@/config/auth'

const INACTIVITY_STORAGE_PREFIX = INACTIVITY_STORAGE_KEY.replace(/\.inactivity-state$/, '')
import { getTokenTimeLeftMs, isAccessTokenValid, isRefreshTokenValid } from '@/utils/jwt'
import type { AuthSession } from '@/types/auth'

const ACTIVITY_EVENTS = [
  'mousedown',
  'mousemove',
  'pointerdown',
  'pointermove',
  'pointerup',
  'pointercancel',
  'keydown',
  'keyup',
  'keypress',
  'scroll',
  'touchstart',
  'touchmove',
  'touchend',
  'change',
  'click',
  'wheel',
  'input',
  'focusin',
] as const

const ACTIVITY_REPORT_COOLDOWN_MS = 800
const ACK_GRACE_MS = 5_000

type InactivityStatus = 'active' | 'warning' | 'expired'
export type WarningReason = 'inactivity' | 'absolute-expiry' | null

type SessionExpirationDetails = {
  reason:
    | 'idle-timeout'
    | 'access-expired-no-refresh'
    | 'refresh-invalid'
    | 'manual-logout'
    | 'auth-401-unrecoverable'
    | 'absolute-expiry'
  message: string
}

export type InactivityContextValue = {
  status: InactivityStatus
  warningReason: WarningReason
  settings: SecurityTimeoutSettings
  lastActivityAt: number
  idleTimeLeftMs: number
  warningCountdownSeconds: number
  pendingOperation: PendingOperationSnapshot | null
  refreshSession: () => Promise<AuthSession | null>
  reportActivity: () => void
  setPendingOperation: (snapshot: PendingOperationSnapshot | null) => void
  acknowledgeWarning: () => Promise<void>
  markExpired: (details: SessionExpirationDetails) => void
  lastExpirationDetails: SessionExpirationDetails | null
}

const [InactivityContext, useInactivityContext] = createSafeContext<InactivityContextValue>(
  'InactivityContext',
)

export { useInactivityContext }

export function InactivityProvider({ children }: { children: React.ReactNode }) {
  const { session, isAuthenticated, logout, syncSessionFromStorage } = useAuth()
  const location = useLocation()
  const isProtectedArea = location.pathname.startsWith('/app') || location.pathname.startsWith('/print/')

  const [settings, setSettings] = useState<SecurityTimeoutSettings>(() =>
    readSecurityTimeouts(),
  )
  const [status, setStatus] = useState<InactivityStatus>('active')
  const [warningReason, setWarningReason] = useState<WarningReason>(null)
  const [lastActivityAt, setLastActivityAt] = useState<number>(() => Date.now())
  const [idleTimeLeftMs, setIdleTimeLeftMs] = useState<number>(settings.idleTimeoutMs)
  const [warningCountdownSeconds, setWarningCountdownSeconds] = useState<number>(0)
  const [pendingOperation, setPendingOperationState] = useState<PendingOperationSnapshot | null>(
    () => readPendingOperation(),
  )
  const [lastExpirationDetails, setLastExpirationDetails] =
    useState<SessionExpirationDetails | null>(null)

  const warningIntervalRef = useRef<number | null>(null)
  const tickIntervalRef = useRef<number | null>(null)
  const idleDeadlineRef = useRef<number>(Date.now() + settings.idleTimeoutMs)
  const sessionRef = useRef<AuthSession | null>(session)
  const isAuthenticatedRef = useRef<boolean>(isAuthenticated)
  const prevIsAuthenticatedRef = useRef<boolean>(isAuthenticated)
  const statusRef = useRef<InactivityStatus>('active')
  const warningReasonRef = useRef<WarningReason>(null)
  const lastIdleUpdateRef = useRef<number>(0)
  const lastAbsoluteWarningShownAtRef = useRef<number>(0)
  const refreshInFlightRef = useRef(false)
  const lastReportAtRef = useRef<number>(0)
  const lastSharedActivityRef = useRef<number>(0)
  const logoutInFlightRef = useRef(false)
  const warningIntervalStartedAtRef = useRef(0)
  const warningGenerationRef = useRef(0)
  const warningCountdownRef = useRef(0)
  const userAcknowledgedAtRef = useRef(0)
  const acknowledgeInFlightRef = useRef(false)
  const reportActivityRef = useRef<(eventType?: string) => void>(() => {})

  useEffect(() => {
    sessionRef.current = session
    isAuthenticatedRef.current = isAuthenticated
    if (isAuthenticated) {
      logoutInFlightRef.current = false
      acknowledgeInFlightRef.current = false
      refreshInFlightRef.current = false
      userAcknowledgedAtRef.current = 0
      warningIntervalStartedAtRef.current = 0
      const wasNotAuthenticated = !prevIsAuthenticatedRef.current
      if (wasNotAuthenticated) {
        const now = Date.now()
        const candidateDeadline = now + settings.idleTimeoutMs
        if (candidateDeadline > idleDeadlineRef.current) {
          lastReportAtRef.current = now
          idleDeadlineRef.current = candidateDeadline
          lastIdleUpdateRef.current = 0
          lastAbsoluteWarningShownAtRef.current = 0
        }
      }
    }
    prevIsAuthenticatedRef.current = isAuthenticated
  }, [session, isAuthenticated, settings.idleTimeoutMs])

  useEffect(() => {
    statusRef.current = status
  }, [status])

  useEffect(() => {
    warningReasonRef.current = warningReason
  }, [warningReason])

  const clearWarningInterval = useCallback(() => {
    if (warningIntervalRef.current !== null) {
      window.clearInterval(warningIntervalRef.current)
      warningIntervalRef.current = null
      warningIntervalStartedAtRef.current = 0
    }
  }, [])

  const clearTickInterval = useCallback(() => {
    if (tickIntervalRef.current !== null) {
      window.clearInterval(tickIntervalRef.current)
      tickIntervalRef.current = null
    }
  }, [])

  const markExpired = useCallback(
    (details: SessionExpirationDetails) => {
      if (acknowledgeInFlightRef.current && details.reason !== 'manual-logout') return

      const HIGH_PRIORITY_REASONS: Array<SessionExpirationDetails['reason']> = [
        'manual-logout',
        'idle-timeout',
        'absolute-expiry',
      ]
      const isHighPriority = HIGH_PRIORITY_REASONS.includes(details.reason)

      const graceLeft = ACK_GRACE_MS - (Date.now() - userAcknowledgedAtRef.current)
      if (graceLeft > 0 && !isHighPriority) {
        return
      }

      if (statusRef.current === 'expired' && !isHighPriority) {
        return
      }

      if (logoutInFlightRef.current) {
        if (!isHighPriority) {
          return
        }
        logoutInFlightRef.current = false
      }

      try {
        logoutInFlightRef.current = true
        setLastExpirationDetails(details)
        setStatus('expired')
        setWarningReason(null)
        warningReasonRef.current = null
        clearWarningInterval()
        clearTickInterval()
        if (typeof window !== 'undefined') {
          try {
            window.dispatchEvent(new CustomEvent(AUTH_SESSION_CLEARED_EVENT))
          } catch {
            /* ignore */
          }
        }
        void logout(details.message)
      } finally {
        logoutInFlightRef.current = false
      }
    },
    [clearTickInterval, clearWarningInterval, logout],
  )

  const transitionToWarning = useCallback(
    (reason: Exclude<WarningReason, null>) => {
      if (statusRef.current !== 'active') return
      statusRef.current = 'warning'
      setWarningReason(reason)
      warningReasonRef.current = reason
      setStatus('warning')
      const seconds = Math.max(1, Math.round(settings.warningCountdownMs / 1000))
      setWarningCountdownSeconds(seconds)

      clearWarningInterval()
      warningIntervalStartedAtRef.current = Date.now()
      const generation = ++warningGenerationRef.current
      warningCountdownRef.current = seconds
      warningIntervalRef.current = window.setInterval(() => {
        if (generation !== warningGenerationRef.current || statusRef.current !== 'warning') {
          clearWarningInterval()
          return
        }
        const next = warningCountdownRef.current - 1
        warningCountdownRef.current = next
        setWarningCountdownSeconds(Math.max(0, next))
        if (next > 0) return

        clearWarningInterval()
        if (generation !== warningGenerationRef.current || statusRef.current !== 'warning') return
        if (warningReasonRef.current === 'absolute-expiry') {
          markExpired({
            reason: 'absolute-expiry',
            message: 'Tu sesión ha alcanzado su duración máxima y no pudo renovarse. Inicia sesión nuevamente.',
          })
        } else {
          markExpired({
            reason: 'idle-timeout',
            message: `Tu sesión expiró por inactividad después de ${Math.round(settings.idleTimeoutMs / 60000)} minutos.`,
          })
        }
      }, 1000)
    },
    [clearWarningInterval, markExpired, settings.idleTimeoutMs, settings.warningCountdownMs],
  )

  const closeWarningAndReset = useCallback(() => {
    clearWarningInterval()
    // Mantener sincronizado el estado imperativo evita que el tick de un
    // segundo expire la sesión mientras React termina de actualizar la vista.
    statusRef.current = 'active'
    warningReasonRef.current = null
    setStatus('active')
    setWarningReason(null)
    warningReasonRef.current = null
    setWarningCountdownSeconds(0)
    warningGenerationRef.current += 1
    warningCountdownRef.current = 0
    setLastExpirationDetails(null)
    const now = Date.now()
    idleDeadlineRef.current = now + settings.idleTimeoutMs
    setIdleTimeLeftMs(settings.idleTimeoutMs)
    lastReportAtRef.current = now
    lastSharedActivityRef.current = now
    setLastActivityAt(now)
    try {
      window.localStorage.setItem(INACTIVITY_STORAGE_PREFIX + '.lastSync', String(now))
    } catch {
      /* ignore */
    }
  }, [clearWarningInterval, settings.idleTimeoutMs])

  const applySharedActivity = useCallback((timestamp: number) => {
    if (!Number.isFinite(timestamp) || timestamp <= lastSharedActivityRef.current) return
    if (!isAuthenticatedRef.current || statusRef.current === 'expired') return

    const now = Date.now()
    const deadline = timestamp + settings.idleTimeoutMs
    if (deadline - idleDeadlineRef.current <= 2000) return

    lastSharedActivityRef.current = timestamp
    lastReportAtRef.current = Math.max(lastReportAtRef.current, timestamp)
    idleDeadlineRef.current = deadline
    setLastActivityAt(timestamp)
    setIdleTimeLeftMs(Math.max(0, deadline - now))

    // Actividad en otra pestaña invalida un aviso local de inactividad.
    if (statusRef.current === 'warning' && warningReasonRef.current === 'inactivity') {
      clearWarningInterval()
      statusRef.current = 'active'
      warningReasonRef.current = null
      setStatus('active')
      setWarningReason(null)
      setWarningCountdownSeconds(0)
    }
  }, [clearWarningInterval, settings.idleTimeoutMs])

  const reportActivity = useCallback((eventType?: string) => {
    void eventType
    if (acknowledgeInFlightRef.current) return

    const now = Date.now()
    const newDeadline = now + settings.idleTimeoutMs
    idleDeadlineRef.current = newDeadline
    lastSharedActivityRef.current = now

    // La actividad debe cerrar un aviso de inactividad incluso si otro evento
    // llegó hace menos de ACTIVITY_REPORT_COOLDOWN_MS. El cooldown solo limita
    // escrituras y trabajo repetido; nunca debe dejar corriendo el contador.
    if (statusRef.current === 'warning' && warningReasonRef.current === 'inactivity') {
      closeWarningAndReset()
    }

    if (now - lastReportAtRef.current < ACTIVITY_REPORT_COOLDOWN_MS) {
      try {
        const lastSync =
          Number(window.localStorage.getItem(INACTIVITY_STORAGE_PREFIX + '.lastSync') ?? '0') ||
          0
        if (now - lastSync >= ACTIVITY_REPORT_COOLDOWN_MS) {
          window.localStorage.setItem(INACTIVITY_STORAGE_PREFIX + '.lastSync', String(now))
        }
      } catch {
        /* ignore */
      }
      return
    }
    lastReportAtRef.current = now
    setLastActivityAt(now)
    try {
      window.localStorage.setItem(INACTIVITY_STORAGE_PREFIX + '.lastSync', String(now))
    } catch {
      /* ignore */
    }
    setIdleTimeLeftMs(settings.idleTimeoutMs)

    if (statusRef.current !== 'expired') {
      void (async () => {
        const cur = sessionRef.current
        if (!cur?.accessToken) return
        if (!isAccessTokenValid(cur.accessToken, settings.accessTokenExpiryBufferMs)) {
          if (isRefreshTokenValid(cur.refreshToken)) {
            if (refreshInFlightRef.current) return
            refreshInFlightRef.current = true
            try {
              const refreshRes = await authService.refreshSession()
              if (refreshRes.ok) {
                sessionRef.current = refreshRes.session
                if (statusRef.current === 'warning' && warningReasonRef.current === 'absolute-expiry') {
                  closeWarningAndReset()
                  lastAbsoluteWarningShownAtRef.current = Date.now()
                }
              } else if (refreshRes.code !== 'NETWORK_ERROR') {
                if (warningReasonRef.current === 'absolute-expiry') {
                  return
                }
                void markExpired({
                  reason: 'refresh-invalid',
                  message: refreshRes.message,
                })
              }
            } finally {
              refreshInFlightRef.current = false
            }
          } else if (warningReasonRef.current !== 'absolute-expiry') {
            void markExpired({
              reason: 'access-expired-no-refresh',
              message:
                'El token de sesión ya expiró y no hay un token de renovación disponible. Inicia sesión nuevamente.',
            })
          }
        }
      })()
    }
  }, [
    closeWarningAndReset,
    markExpired,
    settings.accessTokenExpiryBufferMs,
    settings.idleTimeoutMs,
  ])

  const acknowledgeWarning = useCallback(async () => {
    if (statusRef.current !== 'warning') return
    if (acknowledgeInFlightRef.current) return
    acknowledgeInFlightRef.current = true
    try {
      clearWarningInterval()
      const now = Date.now()
      userAcknowledgedAtRef.current = now
      lastReportAtRef.current = now
      const snapshotReason = warningReasonRef.current

      // Confirmar actividad solo reinicia el temporizador de inactividad. No
      // debe renovar credenciales ni cerrar la sesión como efecto secundario.
      // La renovación de tokens se mantiene separada para avisos de expiración.
      if (snapshotReason !== 'absolute-expiry') {
        closeWarningAndReset()
        return
      }

      const newDeadline = now + settings.idleTimeoutMs
      idleDeadlineRef.current = newDeadline
      lastIdleUpdateRef.current = 0

      const cur = sessionRef.current

      const requiresTokenRefresh = (() => {
        if (!cur?.accessToken) return false
        if (snapshotReason === 'absolute-expiry') return true
        const buffer = Math.max(15_000, settings.accessTokenExpiryBufferMs ?? 15_000)
        if (!isAccessTokenValid(cur.accessToken, buffer)) return true
        if (cur.refreshToken && !isRefreshTokenValid(cur.refreshToken)) return false
        return false
      })()

      if (requiresTokenRefresh) {
        if (cur?.refreshToken && !refreshInFlightRef.current) {
          refreshInFlightRef.current = true
          try {
            const refreshRes = await authService.refreshSession()
            if (refreshRes.ok) {
              sessionRef.current = refreshRes.session
              try {
                syncSessionFromStorage()
                if (typeof window !== 'undefined') {
                  try {
                    window.dispatchEvent(
                      new CustomEvent(AUTH_SESSION_UPDATED_EVENT, {
                        detail: { viaInactivityAcknowledge: true, ts: Date.now(), reason: snapshotReason },
                      }),
                    )
                  } catch {
                    /* ignore */
                  }
                }
              } catch {
                /* ignore */
              }
              if (snapshotReason === 'absolute-expiry') {
                lastAbsoluteWarningShownAtRef.current = Date.now()
              }
              closeWarningAndReset()
              return
            } else if (refreshRes.code === 'NETWORK_ERROR') {
              userAcknowledgedAtRef.current = Date.now()
              closeWarningAndReset()
              return
            } else {
              userAcknowledgedAtRef.current = Date.now()
              closeWarningAndReset()
              return
            }
          } finally {
            refreshInFlightRef.current = false
          }
        } else if (!cur?.refreshToken) {
          closeWarningAndReset()
        }
        return
      }

      closeWarningAndReset()
    } finally {
      acknowledgeInFlightRef.current = false
    }
  }, [clearWarningInterval, closeWarningAndReset, settings.accessTokenExpiryBufferMs, settings.idleTimeoutMs, syncSessionFromStorage])

  const setPendingOperation = useCallback((snapshot: PendingOperationSnapshot | null) => {
    if (snapshot) {
      window.localStorage.setItem(
        'rayego-pos.security.pending-operation',
        JSON.stringify(snapshot),
      )
    } else {
      window.localStorage.removeItem('rayego-pos.security.pending-operation')
    }
    setPendingOperationState(snapshot)
  }, [])

  const refreshSession = useCallback(async (): Promise<AuthSession | null> => {
    const result = await authService.refreshSession()
    if (!result.ok) return null
    reportActivity('refresh-session')
    return result.session
  }, [reportActivity])

  useEffect(() => {
    const newSettings = readSecurityTimeouts()
    setSettings(newSettings)
    const now = Date.now()
    const candidateDeadline = now + newSettings.idleTimeoutMs
    if (candidateDeadline > idleDeadlineRef.current) {
      idleDeadlineRef.current = candidateDeadline
    }
    setIdleTimeLeftMs(
      candidateDeadline > idleDeadlineRef.current
        ? newSettings.idleTimeoutMs
        : Math.max(0, idleDeadlineRef.current - now),
    )
  }, [])

  useEffect(() => {
    clearTickInterval()
    if (!isAuthenticated || !isProtectedArea) {
      setStatus('active')
      statusRef.current = 'active'
      setWarningReason(null)
      warningReasonRef.current = null
      setWarningCountdownSeconds(0)
      const now = Date.now()
      idleDeadlineRef.current = now + settings.idleTimeoutMs
      lastReportAtRef.current = now
      lastSharedActivityRef.current = now
      setLastActivityAt(now)
      setIdleTimeLeftMs(settings.idleTimeoutMs)
      lastAbsoluteWarningShownAtRef.current = 0
      return
    }

    tickIntervalRef.current = window.setInterval(() => {
      if (statusRef.current === 'expired') return

      try {
        const otherLastSyncRaw =
          window.localStorage.getItem(INACTIVITY_STORAGE_PREFIX + '.lastSync') ?? null
        const otherLastSync = otherLastSyncRaw
          ? Number(otherLastSyncRaw) || 0
          : 0
        if (otherLastSync > 0) applySharedActivity(otherLastSync)
      } catch {
        /* ignore */
      }

      const curSession = sessionRef.current
      const refreshLeftMs = curSession?.refreshToken
        ? getTokenTimeLeftMs(curSession.refreshToken)
        : null
      const accessLeftMs = curSession?.accessToken
        ? getTokenTimeLeftMs(curSession.accessToken)
        : null

      if (curSession && refreshLeftMs !== null && refreshLeftMs <= 0) {
        const graceLeft = ACK_GRACE_MS - (Date.now() - userAcknowledgedAtRef.current)
        if (graceLeft > 0) {
          return
        } else if (refreshInFlightRef.current) {
          return
        } else {
          void markExpired({
            reason: 'refresh-invalid',
            message:
              'El token de renovación ha expirado. Inicia sesión nuevamente para continuar.',
          })
        }
        return
      }

      const left = idleDeadlineRef.current - Date.now()
      const clampedLeft = left < 0 ? 0 : left
      const inIdleWarningWindow =
        clampedLeft <= settings.warningCountdownMs ||
        (statusRef.current === 'warning' && warningReasonRef.current === 'inactivity')

      if (inIdleWarningWindow) {
        setIdleTimeLeftMs(clampedLeft)
      } else {
        const now = Date.now()
        if (now - lastIdleUpdateRef.current >= 5000) {
          lastIdleUpdateRef.current = now
          setIdleTimeLeftMs(clampedLeft)
        }
      }

      if (
        statusRef.current === 'active' &&
        clampedLeft <= settings.warningCountdownMs &&
        warningReasonRef.current !== 'absolute-expiry'
      ) {
        transitionToWarning('inactivity')
      }

      if (
        statusRef.current === 'active' &&
        curSession &&
        warningReasonRef.current !== 'inactivity'
      ) {
        const accessNearExpiry =
          accessLeftMs !== null && accessLeftMs <= settings.warningCountdownMs
        const refreshNearExpiry =
          refreshLeftMs !== null &&
          refreshLeftMs > 0 &&
          refreshLeftMs <= Math.max(settings.warningCountdownMs * 2, 2 * 60 * 1000)
        if ((accessNearExpiry || refreshNearExpiry) && !refreshInFlightRef.current) {
          const now = Date.now()
          if (now - lastAbsoluteWarningShownAtRef.current < settings.warningCountdownMs) return
          transitionToWarning('absolute-expiry')
          lastAbsoluteWarningShownAtRef.current = now
        }
      }

      const ackGraceActive = Date.now() - userAcknowledgedAtRef.current < ACK_GRACE_MS
      if (curSession && !isAccessTokenValid(curSession.accessToken, 15_000)) {
        if (
          isRefreshTokenValid(curSession.refreshToken) &&
          !refreshInFlightRef.current &&
          !ackGraceActive
        ) {
          refreshInFlightRef.current = true
          void (async () => {
            try {
              const refreshRes = await authService.refreshSession()
              if (refreshRes.ok) {
                sessionRef.current = refreshRes.session
                try {
                  syncSessionFromStorage()
                  if (typeof window !== 'undefined') {
                    try {
                      window.dispatchEvent(
                        new CustomEvent(AUTH_SESSION_UPDATED_EVENT, {
                          detail: { viaInactivityRefresh: true, ts: Date.now() },
                        }),
                      )
                    } catch {
                      /* ignore */
                    }
                  }
                } catch {
                  /* ignore */
                }
                if (
                  warningReasonRef.current === 'absolute-expiry' &&
                  statusRef.current === 'warning'
                ) {
                  closeWarningAndReset()
                  lastAbsoluteWarningShownAtRef.current = Date.now()
                }
              } else if (
                refreshRes.code === 'REFRESH_INVALID' &&
                warningReasonRef.current !== 'absolute-expiry'
              ) {
                void markExpired({
                  reason: 'refresh-invalid',
                  message: refreshRes.message,
                })
              }
            } finally {
              refreshInFlightRef.current = false
            }
          })()
        }
      }
    }, 1000)

    return () => {
      clearTickInterval()
      clearWarningInterval()
    }
  }, [
    clearTickInterval,
    clearWarningInterval,
    applySharedActivity,
    closeWarningAndReset,
    isAuthenticated,
    isProtectedArea,
    markExpired,
    settings.accessTokenExpiryBufferMs,
    settings.idleTimeoutMs,
    settings.warningCountdownMs,
    syncSessionFromStorage,
    transitionToWarning,
  ])

  useEffect(() => {
    reportActivityRef.current = reportActivity
  }, [reportActivity])

  useEffect(() => {
    if (!isAuthenticated || !isProtectedArea) return

    const onActivity = (event: Event) => {
      reportActivityRef.current(event.type)
    }

    const opts: AddEventListenerOptions & EventListenerOptions = {
      passive: true,
      // Captura también interacciones dentro de diálogos y componentes que
      // detienen la propagación antes de llegar a window.
      capture: true,
    }

    for (const eventName of ACTIVITY_EVENTS) {
      window.addEventListener(eventName as string, onActivity, opts)
    }

    const onSharedActivity = (event: StorageEvent) => {
      if (event.key !== INACTIVITY_STORAGE_PREFIX + '.lastSync' || !event.newValue) return
      applySharedActivity(Number(event.newValue))
    }
    window.addEventListener('storage', onSharedActivity)

    const visibilityHandler = () => {
      if (document.visibilityState !== 'visible') return
      if (statusRef.current === 'warning') return
      reportActivityRef.current('visibilitychange')
    }
    document.addEventListener('visibilitychange', visibilityHandler)

    return () => {
      for (const eventName of ACTIVITY_EVENTS) {
        window.removeEventListener(eventName as string, onActivity, opts)
      }
      window.removeEventListener('storage', onSharedActivity)
      document.removeEventListener('visibilitychange', visibilityHandler)
    }
  }, [applySharedActivity, isAuthenticated, isProtectedArea])

  const value = useMemo<InactivityContextValue>(
    () => ({
      status,
      warningReason,
      settings,
      lastActivityAt,
      idleTimeLeftMs: idleTimeLeftMs < 0 ? 0 : idleTimeLeftMs,
      warningCountdownSeconds,
      pendingOperation,
      refreshSession,
      reportActivity,
      setPendingOperation,
      acknowledgeWarning,
      markExpired,
      lastExpirationDetails,
    }),
    [
      status,
      warningReason,
      settings,
      lastActivityAt,
      idleTimeLeftMs,
      warningCountdownSeconds,
      pendingOperation,
      refreshSession,
      reportActivity,
      setPendingOperation,
      acknowledgeWarning,
      markExpired,
      lastExpirationDetails,
    ],
  )

  return <InactivityContext.Provider value={value}>{children}</InactivityContext.Provider>
}
