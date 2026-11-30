import { getDateKeyInTimeZone } from './timeZoneDate.js'

/** Rangos inclusivos por día de operación de Perú, independientes del reloj del servidor. */
export function resolveReportPeriod(input: { from?: string; to?: string }, now = new Date()) {
  const today = getDateKeyInTimeZone(now)
  const defaultFrom = new Date(`${today}T00:00:00-05:00`)
  defaultFrom.setUTCDate(defaultFrom.getUTCDate() - 30)
  const fromKey = input.from ?? getDateKeyInTimeZone(defaultFrom)
  const toKey = input.to ?? today
  const parse = (key: string) => {
    const date = new Date(`${key}T00:00:00-05:00`)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key) || Number.isNaN(date.getTime()) || getDateKeyInTimeZone(date) !== key) {
      throw Object.assign(new Error('Ingresa una fecha válida para el reporte.'), { statusCode: 400 })
    }
    return date
  }
  const from = parse(fromKey)
  const to = parse(toKey)
  to.setUTCDate(to.getUTCDate() + 1)
  to.setTime(to.getTime() - 1)
  if (from > to) throw Object.assign(new Error('La fecha inicial no puede ser posterior a la final.'), { statusCode: 400 })
  return { from, to }
}
