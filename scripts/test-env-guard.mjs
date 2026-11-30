/**
 * ==============================================================
 *  GUARD ESTRICTO — ENTORNO DE PRUEBAS `test`
 * ==============================================================
 *  Protección obligatoria antes de permitir cualquier comando de
 *  Prisma o script de preparación sobre la base de pruebas.
 *
 *  Reglas INQUEBRANTABLES:
 *   1. Modo de ejecución explícito === 'test'.
 *   2. Host exclusivamente loopback: 127.0.0.1 | localhost | ::1.
 *   3. Base exacta: rayego_pos_test.
 *   4. Puerto esperado: 5432.
 *   5. Esquema: public.
 *   6. Se valida la URL EFECTIVA (DATABASE_URL y DIRECT_URL), no
 *      solo el nombre del entorno, para impedir que un remapeo
 *      redirija la conexión a un destino distinto del validado.
 *   7. Si cualquier condición falla → ABORTA antes de conectar o
 *      escribir.
 *
 *  Este módulo NUNCA imprime credenciales: sólo host:puerto/base.
 * ==============================================================
 */
import process from 'node:process'

export const TEST_ENV_MODE = 'test'
export const TEST_DB_NAME = 'rayego_pos_test'
export const TEST_DB_PORT = '5432'
export const TEST_DB_SCHEMA = 'public'

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]'])
const SUPPORTED_PROTOCOLS = new Set(['postgres', 'postgresql'])
// Patrones de plataformas remotas conocidas (Railway, Vercel, Supabase, etc.)
const REMOTE_HOST_PATTERNS = [
  /rlwy\.net$/i,
  /railway\.app$/i,
  /railway\.internal$/i,
  /supabase\.co$/i,
  /supabase\.com$/i,
  /\.vercel\.app$/i,
  /neon\.tech$/i,
]

export function parseDatabaseUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || rawUrl.trim() === '') {
    return null
  }

  let parsed
  try {
    parsed = new URL(rawUrl.trim())
  } catch {
    return null
  }

  return {
    protocol: parsed.protocol.replace(/:$/, '').toLowerCase(),
    host: parsed.hostname.toLowerCase(),
    port: parsed.port || TEST_DB_PORT,
    database: decodeURIComponent(parsed.pathname.replace(/^\//, '')),
    schema: parsed.searchParams.get('schema') || TEST_DB_SCHEMA,
  }
}

/**
 * Devuelve una descripción del destino efectivo SIN credenciales.
 */
export function describeDatabaseDestination(rawUrl) {
  const parsed = parseDatabaseUrl(rawUrl)
  if (!parsed) {
    return '(URL inválida o vacía)'
  }
  return `${parsed.host}:${parsed.port}/${parsed.database}?schema=${parsed.schema}`
}

/**
 * Evalúa todas las reglas y devuelve la lista de violaciones.
 * Lista vacía ⇒ configuración válida para el entorno `test`.
 */
export function collectTestEnvironmentViolations({ mode, urls }) {
  const violations = []

  const normalizedMode = String(mode ?? '').trim().toLowerCase()
  if (normalizedMode !== TEST_ENV_MODE) {
    violations.push(
      `Modo de ejecución explícito requerido '${TEST_ENV_MODE}' (recibido: '${
        normalizedMode || '(vacío)'
      }').`,
    )
  }

  for (const entry of urls) {
    const label = entry.label

    if (!entry.value) {
      violations.push(`${label} ausente.`)
      continue
    }

    const parsed = parseDatabaseUrl(entry.value)
    if (!parsed) {
      violations.push(`${label} no es una URL PostgreSQL válida.`)
      continue
    }

    if (!SUPPORTED_PROTOCOLS.has(parsed.protocol)) {
      violations.push(`${label}: protocolo no soportado '${parsed.protocol}'.`)
    }

    if (REMOTE_HOST_PATTERNS.some((pattern) => pattern.test(parsed.host))) {
      violations.push(`${label}: host remoto de plataforma no permitido '${parsed.host}'.`)
      continue
    }

    if (!LOOPBACK_HOSTS.has(parsed.host)) {
      violations.push(`${label}: host no loopback '${parsed.host}'.`)
    }

    if (parsed.port !== TEST_DB_PORT) {
      violations.push(`${label}: puerto distinto de ${TEST_DB_PORT} ('${parsed.port}').`)
    }

    if (parsed.database !== TEST_DB_NAME) {
      violations.push(`${label}: base distinta de '${TEST_DB_NAME}' ('${parsed.database}').`)
    }

    if (parsed.schema !== TEST_DB_SCHEMA) {
      violations.push(`${label}: esquema distinto de '${TEST_DB_SCHEMA}' ('${parsed.schema}').`)
    }
  }

  return violations
}

/**
 * Lanza un error si el entorno actual no es un entorno `test` válido.
 * Debe invocarse antes de cualquier conexión o escritura.
 */
export function assertTestEnvironment(env = process.env) {
  const mode = env.RAYEGO_ENV_MODE
  const urls = [
    { label: 'DATABASE_URL', value: env.DATABASE_URL },
    { label: 'DIRECT_URL', value: env.DIRECT_URL },
  ]

  const violations = collectTestEnvironmentViolations({ mode, urls })

  if (violations.length > 0) {
    const message = [
      '⛔ [GUARD TEST] Configuración de entorno de pruebas inválida. Operación ABORTADA.',
      ...violations.map((violation) => `   - ${violation}`),
      `   Destino DATABASE_URL: ${describeDatabaseDestination(env.DATABASE_URL)}`,
      `   Destino DIRECT_URL:   ${describeDatabaseDestination(env.DIRECT_URL)}`,
    ].join('\n')

    const error = new Error(message)
    error.name = 'TestEnvironmentGuardError'
    throw error
  }

  return {
    mode: String(mode).trim().toLowerCase(),
    databaseUrl: describeDatabaseDestination(env.DATABASE_URL),
    directUrl: describeDatabaseDestination(env.DIRECT_URL),
  }
}
