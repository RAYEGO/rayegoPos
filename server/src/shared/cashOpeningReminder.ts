/**
 * Recordatorio informativo de apertura de caja prolongada.
 *
 * Una apertura física de caja puede permanecer abierta más de un día. Al
 * superar las 24 horas desde `fechaApertura` se muestra un aviso visible que
 * recuerda que un ADMIN/SUPERVISOR autorizado debe revisar y cerrar físicamente
 * la caja.
 *
 * El aviso es SOLO informativo: nunca bloquea ni deshabilita operaciones
 * (abrir/iniciar turnos, movimientos, arqueos, conciliación o cierre) y tampoco
 * cierra la caja de forma automática. Este módulo es puro: no importa Prisma ni
 * accede a ninguna base de datos.
 *
 * El tiempo transcurrido se calcula con la fecha/hora REAL de apertura y el
 * instante actual (diferencia de instantes). Por eso NO compara el día
 * calendario y es correcto aunque la apertura cruce la medianoche. La zona
 * horaria del negocio se usa solo para presentar la fecha/hora de apertura.
 */

export const DEFAULT_OPENING_TIME_ZONE = 'America/Lima'

/** Umbral de recordatorio: 24 horas en milisegundos. */
export const LONG_OPENING_THRESHOLD_MS = 24 * 60 * 60 * 1000

export type OpeningLongOpenReminderInput = {
  /** Fecha/hora real de apertura de la caja. */
  fechaApertura: Date | string | number | null | undefined
  /** Instante actual, inyectado por el llamador (nunca `Date.now()` interno). */
  now: Date | string | number
  /** Zona horaria del negocio para presentar la apertura. */
  timeZone?: string
}

export type OpeningLongOpenReminder = {
  /** `true` cuando la apertura supera el umbral de 24 horas. */
  shouldRemind: boolean
  /** Milisegundos transcurridos entre la apertura y `now`. */
  elapsedMs: number
  /** Tiempo transcurrido legible (p. ej. «1 día 3 h 20 min»). */
  elapsedText: string
  /** Fecha/hora real de apertura en la zona horaria del negocio. */
  openedAtLabel: string
}

export const LONG_OPENING_REMINDER_TITLE = 'Caja abierta más de 24 horas'

function toDate(value: Date | string | number | null | undefined): Date | null {
  if (value === null || value === undefined) return null
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

/** Formatea el tiempo transcurrido en unidades legibles en español. */
export function formatOpeningElapsed(elapsedMs: number): string {
  const totalMinutes = Math.max(0, Math.floor(elapsedMs / 60_000))
  const days = Math.floor(totalMinutes / 1_440)
  const hours = Math.floor((totalMinutes % 1_440) / 60)
  const minutes = totalMinutes % 60

  const parts: string[] = []
  if (days > 0) parts.push(`${days} ${days === 1 ? 'día' : 'días'}`)
  if (hours > 0) parts.push(`${hours} h`)
  if (minutes > 0) parts.push(`${minutes} min`)
  if (parts.length === 0) return 'menos de 1 min'
  return parts.join(' ')
}

/** Fecha/hora real de apertura presentada en la zona horaria del negocio. */
export function formatOpeningDateTime(
  fechaApertura: Date | string | number | null | undefined,
  timeZone: string = DEFAULT_OPENING_TIME_ZONE,
): string {
  const openedAt = toDate(fechaApertura)
  if (!openedAt) return '—'

  return new Intl.DateTimeFormat('es-PE', {
    timeZone,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(openedAt)
}

/**
 * Decide si corresponde mostrar el recordatorio de apertura prolongada.
 *
 * Es una función pura y total: ante una fecha inválida o ausente devuelve
 * `shouldRemind: false`. El resultado es únicamente informativo; el llamador no
 * debe derivar de él ningún bloqueo ni deshabilitación de acciones.
 */
export function resolveOpeningLongOpenReminder(
  input: OpeningLongOpenReminderInput,
): OpeningLongOpenReminder {
  const timeZone = input.timeZone ?? DEFAULT_OPENING_TIME_ZONE
  const openedAt = toDate(input.fechaApertura)
  const now = toDate(input.now)

  if (!openedAt || !now) {
    return {
      shouldRemind: false,
      elapsedMs: 0,
      elapsedText: '',
      openedAtLabel: '—',
    }
  }

  const elapsedMs = Math.max(0, now.getTime() - openedAt.getTime())

  return {
    shouldRemind: elapsedMs >= LONG_OPENING_THRESHOLD_MS,
    elapsedMs,
    elapsedText: formatOpeningElapsed(elapsedMs),
    openedAtLabel: formatOpeningDateTime(openedAt, timeZone),
  }
}

/** Mensaje informativo del recordatorio; nunca describe un bloqueo. */
export function buildOpeningLongOpenMessage(elapsedText: string): string {
  return `Esta caja lleva abierta ${elapsedText}. Un ADMIN/SUPERVISOR autorizado debe revisar y cerrar físicamente la caja. El aviso es solo informativo: puedes seguir operando con normalidad.`
}
