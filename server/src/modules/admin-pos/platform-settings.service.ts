import type { FastifyRequest } from 'fastify'
import { AccionAuditoria } from '@prisma/client'
import { prisma } from '../../lib/prisma.js'
import { requirePermission, requirePlatformAdmin } from '../../lib/auth.js'
import { writeAuditTx } from './admin-pos.service.js'

const SUPPORT_WHATSAPP_KEY = 'support.whatsapp'
const SUPPORT_WHATSAPP_COUNTRY_KEY = 'support.whatsapp.country'
const SUPPORTED_COUNTRIES: Record<string, string> = {
  AR: '54', BO: '591', CL: '56', CO: '57', CR: '506', CU: '53', DO: '1', EC: '593', SV: '503', ES: '34',
  GT: '502', GQ: '240', HN: '504', MX: '52', NI: '505', PA: '507', PY: '595', PE: '51', PR: '1', UY: '598', VE: '58',
}

export async function getPlatformSupportContact(request: FastifyRequest) {
  await requirePlatformAdmin(request)
  await requirePermission(request, 'empresas.read')
  const settings = await prisma.configuracionPlataforma.findMany({ where: { clave: { in: [SUPPORT_WHATSAPP_KEY, SUPPORT_WHATSAPP_COUNTRY_KEY] } } })
  const whatsapp = settings.find((setting) => setting.clave === SUPPORT_WHATSAPP_KEY)
  const countrySetting = settings.find((setting) => setting.clave === SUPPORT_WHATSAPP_COUNTRY_KEY)
  const countryId = countrySetting?.valor || 'PE'
  const countryCode = SUPPORTED_COUNTRIES[countryId] || SUPPORTED_COUNTRIES.PE
  const storedNumber = whatsapp?.valor ?? ''
  const localNumber = storedNumber.startsWith(countryCode) ? storedNumber.slice(countryCode.length) : storedNumber
  return { countryId, localNumber, updatedAt: whatsapp?.updatedAt.toISOString() ?? null }
}

/** Public login-page contact; only exposes the WhatsApp number. */
export async function getPublicSupportWhatsApp() {
  const setting = await prisma.configuracionPlataforma.findUnique({
    where: { clave: SUPPORT_WHATSAPP_KEY },
    select: { valor: true },
  })
  return { whatsapp: (setting?.valor ?? '').replace(/\D/g, '') }
}

export async function savePlatformSupportContact(countryId: string, rawLocalNumber: string, request: FastifyRequest) {
  const auth = await requirePlatformAdmin(request)
  await requirePermission(request, 'empresas.manage')
  const countryCode = SUPPORTED_COUNTRIES[countryId]
  const localNumber = rawLocalNumber.replace(/\D/g, '')
  if (!countryCode) {
    throw Object.assign(new Error('Selecciona un país válido.'), { statusCode: 400 })
  }
  const number = `${countryCode}${localNumber}`
  if (localNumber.length < 5 || number.length > 15) {
    throw Object.assign(new Error('Revisa el número local. Debe tener al menos 5 dígitos y no superar 15 dígitos junto con el prefijo.'), { statusCode: 400 })
  }
  const existing = await prisma.configuracionPlataforma.findMany({ where: { clave: { in: [SUPPORT_WHATSAPP_KEY, SUPPORT_WHATSAPP_COUNTRY_KEY] } } })
  const previousNumber = existing.find((setting) => setting.clave === SUPPORT_WHATSAPP_KEY)
  await prisma.$transaction(async (tx) => {
    const numberSetting = await tx.configuracionPlataforma.upsert({
      where: { clave: SUPPORT_WHATSAPP_KEY },
      create: { clave: SUPPORT_WHATSAPP_KEY, valor: number, actualizadoPorId: auth.userId },
      update: { valor: number, actualizadoPorId: auth.userId, updatedAt: new Date() },
    })
    await tx.configuracionPlataforma.upsert({
      where: { clave: SUPPORT_WHATSAPP_COUNTRY_KEY },
      create: { clave: SUPPORT_WHATSAPP_COUNTRY_KEY, valor: countryId, actualizadoPorId: auth.userId },
      update: { valor: countryId, actualizadoPorId: auth.userId, updatedAt: new Date() },
    })
    await writeAuditTx(tx, request, {
      userId: auth.userId,
      action: previousNumber ? AccionAuditoria.UPDATE : AccionAuditoria.INSERT,
      table: 'configuracion_plataforma',
      recordId: numberSetting.id,
      previousValue: previousNumber ? { whatsapp: previousNumber.valor } : undefined,
      nextValue: { countryId, countryCode, localNumber, whatsapp: number },
    })
  })
  return { countryId, localNumber }
}
