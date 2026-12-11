import { AmbitoConfiguracion, Prisma, TipoMovimientoPuntosFidelidad } from '@prisma/client'
import { prisma } from '../../lib/prisma.js'

const LOYALTY_CONFIG_KEY = 'fidelizacion.programa'

export type LoyaltySettings = {
  enabled: boolean
  pointsPerSole: number
  redemptionPointsPerSole: number
}

const DEFAULT_LOYALTY_SETTINGS: LoyaltySettings = { enabled: false, pointsPerSole: 1, redemptionPointsPerSole: 100 }

function normalizeSettings(value: Prisma.JsonValue | null | undefined): LoyaltySettings {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return DEFAULT_LOYALTY_SETTINGS
  const config = value as { enabled?: unknown; pointsPerSole?: unknown; redemptionPointsPerSole?: unknown }
  const rate = Number(config.pointsPerSole)
  const redemptionRate = Number(config.redemptionPointsPerSole)
  return {
    enabled: config.enabled === true,
    pointsPerSole: Number.isFinite(rate) && rate > 0 ? rate : 1,
    redemptionPointsPerSole: Number.isFinite(redemptionRate) && redemptionRate > 0 ? redemptionRate : 100,
  }
}

export async function getLoyaltySettings(empresaId: string, db: typeof prisma | Prisma.TransactionClient = prisma) {
  const config = await db.configuracion.findFirst({
    where: {
      empresaId,
      sucursalId: null,
      ambito: AmbitoConfiguracion.EMPRESA,
      clave: LOYALTY_CONFIG_KEY,
      deletedAt: null,
    },
    select: { valorJson: true },
  })
  return normalizeSettings(config?.valorJson)
}

export async function awardLoyaltyPoints(
  tx: Prisma.TransactionClient,
  input: {
    empresaId: string
    sucursalId: string
    clienteId: string
    ventaId: string
    usuarioId: string
    total: number
  },
) {
  const [settings, customer] = await Promise.all([
    getLoyaltySettings(input.empresaId, tx),
    tx.cliente.findFirst({
      where: { id: input.clienteId, empresaId: input.empresaId, deletedAt: null },
      select: { participaFidelizacion: true },
    }),
  ])

  if (!settings.enabled || !customer?.participaFidelizacion) return 0
  const points = Math.floor(Math.max(0, input.total) * settings.pointsPerSole)
  if (points <= 0) return 0

  const result = await tx.puntosFidelidadMovimiento.createMany({
    data: [{
      empresaId: input.empresaId,
      sucursalId: input.sucursalId,
      clienteId: input.clienteId,
      ventaId: input.ventaId,
      usuarioId: input.usuarioId,
      tipo: TipoMovimientoPuntosFidelidad.GANADOS,
      puntos: points,
      referencia: `Puntos por venta ${input.ventaId.slice(0, 8).toUpperCase()}`,
    }],
    skipDuplicates: true,
  })
  return result.count ? points : 0
}

export async function reverseLoyaltyPointsForSale(
  tx: Prisma.TransactionClient,
  input: { ventaId: string; usuarioId: string; referencia: string },
) {
  const earned = await tx.puntosFidelidadMovimiento.findFirst({
    where: { ventaId: input.ventaId, tipo: TipoMovimientoPuntosFidelidad.GANADOS },
    select: { empresaId: true, sucursalId: true, clienteId: true, puntos: true },
  })
  if (!earned || earned.puntos <= 0) return

  await tx.puntosFidelidadMovimiento.createMany({
    data: [{
      ...earned,
      ventaId: input.ventaId,
      usuarioId: input.usuarioId,
      tipo: TipoMovimientoPuntosFidelidad.REVERSO,
      puntos: -earned.puntos,
      referencia: input.referencia.slice(0, 160),
    }],
    skipDuplicates: true,
  })
}

export { LOYALTY_CONFIG_KEY, normalizeSettings, DEFAULT_LOYALTY_SETTINGS }
