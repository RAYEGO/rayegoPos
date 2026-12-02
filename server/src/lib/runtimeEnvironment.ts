export type RuntimeEnvironmentMode = 'development' | 'production' | 'staging' | 'unknown'

function normalizeMode(value?: string | null): RuntimeEnvironmentMode {
  const mode = String(value ?? '').trim().toLowerCase()
  if (['development', 'develop', 'dev', 'local'].includes(mode)) return 'development'
  if (['production', 'prod', 'main'].includes(mode)) return 'production'
  if (['staging', 'stage'].includes(mode)) return 'staging'
  return 'unknown'
}

export function resolveRuntimeEnvironmentMode(): RuntimeEnvironmentMode {
  const deploymentMarkers = [
    process.env.RAYEGO_ENV_MODE,
    process.env.APP_ENV,
    process.env.RAILWAY_ENVIRONMENT_NAME,
    process.env.VERCEL_ENV,
    process.env.VERCEL_GIT_COMMIT_REF,
    process.env.RAYEGO_BRANCH,
  ]
  if (deploymentMarkers.some((marker) => ['test', 'testing'].includes(String(marker ?? '').trim().toLowerCase()))) {
    return 'unknown'
  }
  const normalized = deploymentMarkers.map(normalizeMode)

  // Fail closed if any explicit deployment marker identifies production.
  if (normalized.includes('production')) return 'production'
  if (normalized.includes('staging')) return 'staging'
  if (normalized.includes('development')) return 'development'
  return normalizeMode(process.env.NODE_ENV)
}

export function isDevelopmentRuntime(): boolean {
  return resolveRuntimeEnvironmentMode() === 'development'
}
