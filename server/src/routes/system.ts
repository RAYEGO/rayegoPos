import type { FastifyInstance } from 'fastify'
import { prisma } from '../lib/prisma.js'
import { requirePermission } from '../lib/auth.js'
import { resolveRuntimeEnvironmentMode, type RuntimeEnvironmentMode } from '../lib/runtimeEnvironment.js'

function resolveBranch(): string | null {
  const explicit = String(process.env.RAYEGO_BRANCH ?? '').trim()
  if (explicit) return explicit
  const raw = process.env.RAILWAY_ENVIRONMENT_NAME ?? process.env.VERCEL_GIT_COMMIT_REF ?? process.env.RAYEGO_ENV_SOURCE ?? ''
  const s = String(raw)
  if (!s) return null
  if (s.startsWith('rama:')) return s.slice('rama:'.length)
  if (s === 'production' || s === 'main') return 'main'
  if (s === 'development' || s === 'develop' || s === 'dev') return 'develop'
  return s
}

async function isDatabaseConnected(): Promise<boolean> {
  try {
    const result = (await prisma.$queryRawUnsafe('SELECT 1 AS rayego_ping LIMIT 1')) as any
    if (Array.isArray(result)) {
      const first = result[0] as any
      return first && Number(first?.rayego_ping ?? first?.ping ?? first?.['?column?']) === 1
    }
    return true
  } catch {
    return false
  }
}

type EnvironmentResponse = {
  environment: RuntimeEnvironmentMode
  api: string
  database: string
  branch: string | null
  databaseConnected: boolean
}

function resolveApiName(envMode: RuntimeEnvironmentMode): string {
  const explicitRayego = String(process.env.RAYEGO_API_NAME ?? '').trim()
  if (explicitRayego) return explicitRayego
  const railwayService = String(process.env.RAILWAY_SERVICE_NAME ?? '').trim()
  if (railwayService) return railwayService
  return envMode === 'production' ? 'Api-prod' : envMode === 'development' ? 'Api-dev' : 'Rayego POS API'
}

function resolveDatabaseName(envMode: RuntimeEnvironmentMode): string {
  const explicitRayego = String(process.env.RAYEGO_DB_NAME ?? '').trim()
  if (explicitRayego) return explicitRayego
  const railwayEnv = String(process.env.RAILWAY_ENVIRONMENT_NAME ?? '').trim().toLowerCase()
  if (railwayEnv === 'production' || railwayEnv === 'prod') return 'Postgres-prod'
  if (railwayEnv === 'development' || railwayEnv === 'develop' || railwayEnv === 'dev') return 'Postgres-dev'
  return envMode === 'production' ? 'Postgres-prod' : envMode === 'development' ? 'Postgres-dev' : 'Postgres'
}

export async function systemRoutes(app: FastifyInstance) {
  app.get('/environment-mode', async (request) => {
    await requirePermission(request, 'configuracion.read')
    return { environment: resolveRuntimeEnvironmentMode() }
  })

  app.get('/environment', async (request): Promise<EnvironmentResponse> => {
    const auth = await requirePermission(request, 'configuracion.read')
    if (!auth.isPlatformAdmin) {
      const error = new Error('Solo Admin POS puede consultar el entorno de plataforma.') as Error & { statusCode: number }
      error.statusCode = 403
      throw error
    }

    const envMode = resolveRuntimeEnvironmentMode()
    const apiName = resolveApiName(envMode)
    const dbName = resolveDatabaseName(envMode)
    const branch = resolveBranch()

    const databaseConnected = await isDatabaseConnected()

    return {
      environment: envMode,
      api: apiName,
      database: dbName,
      branch,
      databaseConnected,
    }
  })
}
