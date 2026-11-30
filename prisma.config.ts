import { defineConfig, env } from 'prisma/config'
import {
  loadResolvedProjectEnvironment,
  resolveProjectEnvironment,
} from './scripts/project-env.mjs'
import {
  assertTestEnvironment,
  TEST_ENV_MODE,
} from './scripts/test-env-guard.mjs'

const requestedEnv = process.env.RAYEGO_ENV_MODE

const resolvedEnvironment = resolveProjectEnvironment(
  requestedEnv &&
    ['local', 'development', 'production', TEST_ENV_MODE].includes(requestedEnv)
    ? requestedEnv
    : null,
)

if (!resolvedEnvironment.managedPlatform) {
  loadResolvedProjectEnvironment(resolvedEnvironment)
}

// Guard del entorno de pruebas: valida las URLs EFECTIVAS (DATABASE_URL y
// DIRECT_URL) antes de cualquier remapeo, de modo que el remap posterior
// no pueda redirigir la conexión a un destino distinto del validado.
// Si la validación falla, aborta antes de que Prisma se conecte.
if (process.env.RAYEGO_ENV_MODE === TEST_ENV_MODE) {
  assertTestEnvironment(process.env)
}

// Prisma CLI still resolves the main datasource through DATABASE_URL in some
// commands. For DEV with Supabase we remap it to DIRECT_URL here so migrate,
// db pull and related commands never hit the transaction pooler.
if (process.env.DIRECT_URL) {
  process.env.DATABASE_URL = process.env.DIRECT_URL
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
  datasource: {
    url: env('DATABASE_URL'),
    directUrl: env('DIRECT_URL'),
  },
})
