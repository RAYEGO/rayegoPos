import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import type { FastifyRequest } from 'fastify'
import { AccionAuditoria } from '@prisma/client'
import { prisma } from '../../lib/prisma.js'
import { requirePermission, requirePlatformAdmin } from '../../lib/auth.js'
import { writeAuditTx } from './admin-pos.service.js'

function encryptionKey() {
  const secret = process.env.XMLPERU_CREDENTIALS_ENCRYPTION_KEY?.trim()
  if (!secret || Buffer.byteLength(secret) < 32) {
    throw Object.assign(new Error('Falta configurar la clave de cifrado de credenciales XML Perú en el servidor.'), { statusCode: 503 })
  }
  return createHash('sha256').update(secret, 'utf8').digest()
}

function encryptToken(token: string) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv)
  const encrypted = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()])
  return {
    tokenCifrado: encrypted.toString('base64'),
    tokenIv: iv.toString('base64'),
    tokenAuthTag: cipher.getAuthTag().toString('base64'),
  }
}

export async function getXmlPeruTokenForEmpresa(empresaId: string) {
  const credential = await prisma.xmlPeruCredencial.findUnique({ where: { empresaId } })
  if (!credential) throw Object.assign(new Error('La empresa no tiene un token XML Perú configurado.'), { statusCode: 404 })
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(credential.tokenIv, 'base64'))
  decipher.setAuthTag(Buffer.from(credential.tokenAuthTag, 'base64'))
  return Buffer.concat([
    decipher.update(Buffer.from(credential.tokenCifrado, 'base64')),
    decipher.final(),
  ]).toString('utf8')
}

export async function validateXmlPeruCredential(empresaId: string, request: FastifyRequest) {
  await requirePlatformAdmin(request)
  await requirePermission(request, 'empresas.read')
  const [token, empresa] = await Promise.all([
    getXmlPeruTokenForEmpresa(empresaId),
    prisma.empresa.findFirst({
      where: { id: empresaId, deletedAt: null },
      select: { numeroDocumento: true },
    }),
  ])
  if (!empresa) throw Object.assign(new Error('Empresa no encontrada.'), { statusCode: 404 })

  let response: Response
  try {
    response = await fetch('https://api.xmlperu.dev/v1/me', {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(10_000),
    })
  } catch (cause) {
    const timedOut = cause instanceof Error && cause.name === 'TimeoutError'
    throw Object.assign(new Error(timedOut ? 'XmlPeru tardó demasiado en responder. Intenta nuevamente.' : 'No se pudo conectar con XmlPeru.'), { statusCode: 502 })
  }

  const result = await response.json().catch(() => null) as {
    success?: boolean
    message?: string
    data?: { company?: {
      ruc?: string
      business_name?: string
      environment?: string
      environment_name?: string
      plan_type?: string
      bonus?: { signatures?: number; signatures_used?: number; signatures_left?: number } | null
      is_active?: boolean
    } }
  } | null
  const company = result?.data?.company
  if (!response.ok || result?.success !== true || !company) {
    const statusCode = response.status === 401 || response.status === 403 ? 400 : 502
    throw Object.assign(new Error(statusCode === 400 ? 'XmlPeru rechazó el token. Revisa que sea un token de firma válido para esta empresa.' : 'XmlPeru no devolvió los datos esperados; intenta nuevamente.'), { statusCode })
  }

  const normalize = (value: string) => value.replace(/\D/g, '')
  const bonus = company.bonus
  return {
    conectado: true,
    empresaXmlPeru: company.business_name ?? '',
    rucXmlPeru: company.ruc ?? '',
    rucCoincide: Boolean(company.ruc && normalize(company.ruc) === normalize(empresa.numeroDocumento)),
    entorno: company.environment_name ?? (company.environment === '01' ? 'demo' : company.environment === '02' ? 'producción' : 'desconocido'),
    entornoCodigo: company.environment ?? '',
    planTipo: company.plan_type ?? '',
    activo: company.is_active ?? false,
    saldoBienvenida: bonus ? {
      firmas: bonus.signatures ?? null,
      usadas: bonus.signatures_used ?? null,
      disponibles: bonus.signatures_left ?? null,
    } : null,
    comprobacionSoloLectura: true,
  }
}

export async function listXmlPeruCredentials(request: FastifyRequest) {
  await requirePlatformAdmin(request)
  await requirePermission(request, 'empresas.read')
  const companies = await prisma.empresa.findMany({
    where: { deletedAt: null },
    orderBy: [{ activo: 'desc' }, { razonSocial: 'asc' }],
    select: {
      id: true,
      razonSocial: true,
      nombreComercial: true,
      activo: true,
      credencialXmlPeru: { select: { updatedAt: true } },
    },
  })
  return companies.map((company) => ({
    empresaId: company.id,
    empresa: company.nombreComercial || company.razonSocial,
    activo: company.activo,
    configurado: Boolean(company.credencialXmlPeru),
    actualizadoAt: company.credencialXmlPeru?.updatedAt.toISOString() ?? null,
  }))
}

export async function saveXmlPeruCredential(empresaId: string, tokenInput: string, request: FastifyRequest) {
  const auth = await requirePlatformAdmin(request)
  await requirePermission(request, 'empresas.manage')
  const token = tokenInput.trim()
  if (token.length < 8 || token.length > 5000) {
    throw Object.assign(new Error('El token debe tener entre 8 y 5000 caracteres.'), { statusCode: 400 })
  }

  const empresa = await prisma.empresa.findFirst({
    where: { id: empresaId, deletedAt: null },
    select: { id: true, nombreComercial: true, razonSocial: true },
  })
  if (!empresa) throw Object.assign(new Error('Empresa no encontrada.'), { statusCode: 404 })

  const encrypted = encryptToken(token)
  const existing = await prisma.xmlPeruCredencial.findUnique({ where: { empresaId }, select: { empresaId: true } })
  await prisma.$transaction(async (tx) => {
    await tx.xmlPeruCredencial.upsert({
      where: { empresaId },
      create: { empresaId, ...encrypted, actualizadoPorId: auth.userId },
      update: { ...encrypted, actualizadoPorId: auth.userId },
    })
    await writeAuditTx(tx, request, {
      userId: auth.userId,
      action: existing ? AccionAuditoria.UPDATE : AccionAuditoria.INSERT,
      table: 'xmlperu_credenciales',
      recordId: empresaId,
      previousValue: existing ? { configurado: true } : undefined,
      nextValue: { configurado: true },
    })
  })
  return { empresaId, configurado: true }
}
