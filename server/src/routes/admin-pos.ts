import type { FastifyInstance } from 'fastify'
import { TipoDocumentoIdentidad } from '@prisma/client'
import { z } from 'zod'
import {
  createEmpresa,
  createEmpresaSucursal,
  createEmpresaAdministrador,
  createEmpresaOnboarding,
  createTipoEmpresa,
  getEmpresaDetail,
  getPlatformDashboard,
  getPlatformReport,
  getTipoEmpresaDetail,
  getTipoEmpresaModulos,
  listAdministradores,
  listEmpresaAdministradores,
  setDemoAccessUser,
  listEmpresaSucursales,
  listEmpresas,
  listModulosCatalogo,
  listTiposEmpresa,
  toggleEmpresaStatus,
  toggleEmpresaAdministradorStatus,
  toggleTipoEmpresaStatus,
  updateEmpresa,
  updateEmpresaAdministrador,
  updateTipoEmpresa,
  updateTipoEmpresaModulos,
  updateEmpresaSucursal,
  deleteEmpresaSucursal,
} from '../modules/admin-pos/admin-pos.service.js'
import { createXmlPeruCreditMovement, listXmlPeruCreditMovements } from '../modules/admin-pos/xmlperu-credits.service.js'
import { assignCompanySubscription, createSubscriptionPlan, getCompanySubscription, listSubscriptionPlans, updateSubscriptionPlan } from '../modules/admin-pos/subscription-plans.service.js'
import { listXmlPeruCredentials, saveXmlPeruCredential, validateXmlPeruCredential } from '../modules/admin-pos/xmlperu-credentials.service.js'
import { createPlatformExpense, listPlatformExpenses } from '../modules/admin-pos/platform-expenses.service.js'
import { getPlatformSupportContact, savePlatformSupportContact } from '../modules/admin-pos/platform-settings.service.js'
import { importCentralCatalogBatch, listAdminCentralCatalog, previewCentralCatalogImport, saveCentralCatalogProduct } from '../modules/products/central-catalog.service.js'
import { centralCatalogImportSchema } from '../shared/centralProductWorkbook.js'

const centralCatalogProductSchema = z.object({
  codigo: z.string().trim().min(2).max(30).regex(/^[A-Z0-9_-]+$/i).optional(),
  nombre: z.string().trim().min(3).max(180),
  descripcion: z.string().trim().max(500).nullable().optional(),
  concentracion: z.string().trim().max(120).nullable().optional(),
  codigoBarras: z.string().trim().max(50).nullable().optional(),
  registroSanitario: z.string().trim().max(100).nullable().optional(),
  categoria: z.string().trim().min(2).max(120),
  tipoComercial: z.string().trim().min(2).max(120),
  principioActivo: z.string().trim().min(2).max(150),
  laboratorio: z.string().trim().max(150).nullable().optional(),
  unidadBaseNombre: z.string().trim().min(1).max(80),
  unidadBaseSimbolo: z.string().trim().min(1).max(20),
  presentaciones: z.array(z.object({ nombre: z.string().trim().min(1).max(120), factor: z.number().int().positive(), permiteCompra: z.boolean(), permiteVenta: z.boolean() }).strict()).min(1).max(8),
  requiereReceta: z.boolean().default(false),
  esControlado: z.boolean().default(false),
  activo: z.boolean().default(true),
}).strict()

const createTipoEmpresaSchema = z.object({
  codigo: z
    .string()
    .trim()
    .min(2, 'El código debe tener al menos 2 caracteres.')
    .max(50, 'El código debe tener como máximo 50 caracteres.')
    .regex(/^[A-Z0-9_]+$/, 'El código solo admite mayúsculas, números y guion bajo.'),
  nombre: z
    .string()
    .trim()
    .min(3, 'El nombre debe tener al menos 3 caracteres.')
    .max(120, 'El nombre debe tener como máximo 120 caracteres.'),
  descripcion: z.string().max(255).nullable().optional().or(z.literal('')),
  icono: z.string().max(50).nullable().optional().or(z.literal('')),
  color: z.string().max(20).nullable().optional().or(z.literal('')),
  orden: z.number().int().min(0).max(9999).optional(),
  activo: z.boolean().optional(),
  modulosHabilitados: z.array(z.string().max(50)).optional(),
})

const updateTipoEmpresaSchema = createTipoEmpresaSchema
  .partial()
  .omit({ codigo: true })
  .extend({
    nombre: createTipoEmpresaSchema.shape.nombre.optional(),
  })

const updateModulosSchema = z.object({
  modulosHabilitados: z.array(z.string().max(50)),
})

const tipoDocumentoSchema = z.nativeEnum(TipoDocumentoIdentidad)

const createEmpresaSchema = z.object({
  tipoEmpresaId: z.string().min(1),
  razonSocial: z.string().trim().min(3).max(200),
  nombreComercial: z.string().trim().max(200).nullable().optional().or(z.literal('')),
  tipoDocumento: tipoDocumentoSchema.optional(),
  numeroDocumento: z.string().trim().min(8).max(20),
  email: z.string().trim().max(150).nullable().optional().or(z.literal('')),
  telefono: z.string().trim().max(30).nullable().optional().or(z.literal('')),
  direccion: z.string().trim().max(255).nullable().optional().or(z.literal('')),
  ubigeo: z.string().trim().max(6).nullable().optional().or(z.literal('')),
  monedaBase: z.string().trim().max(3).optional(),
  zonaHoraria: z.string().trim().max(60).optional(),
  activo: z.boolean().optional(),
})

const updateEmpresaSchema = createEmpresaSchema.partial()

const createEmpresaSucursalSchema = z.object({
  codigo: z.string().trim().min(2).max(20).regex(/^[A-Z0-9_-]+$/i),
  nombre: z.string().trim().min(2).max(150),
  direccion: z.string().trim().max(255).nullable().optional().or(z.literal('')),
  telefono: z.string().trim().max(30).nullable().optional().or(z.literal('')),
  email: z.string().trim().max(150).nullable().optional().or(z.literal('')),
})
const updateEmpresaSucursalSchema = createEmpresaSucursalSchema.partial().extend({ activo: z.boolean().optional() })

const subscriptionPlanSchema = z.object({
  codigo: z.string().trim().min(2).max(40).regex(/^[A-Z0-9_-]+$/i),
  nombre: z.string().trim().min(2).max(100),
  descripcion: z.string().trim().max(500).nullable().optional().or(z.literal('')),
  precioMensual: z.number().nonnegative().max(1_000_000),
  maxSucursales: z.number().int().positive().max(100_000),
  maxUsuarios: z.number().int().positive().max(100_000),
  maxCajas: z.number().int().positive().max(100_000),
  precioSucursalAdicional: z.number().nonnegative().max(1_000_000).default(0),
  activo: z.boolean().optional(),
})

const createEmpresaOnboardingSchema = z.object({
  esDemo: z.boolean().default(false),
  empresa: createEmpresaSchema,
  sucursal: z.object({
    codigo: z.string().trim().min(1).max(20),
    nombre: z.string().trim().min(2).max(150),
    direccion: z.string().trim().max(255).nullable().optional().or(z.literal('')),
    telefono: z.string().trim().max(30).nullable().optional().or(z.literal('')),
    email: z.string().trim().max(150).nullable().optional().or(z.literal('')),
    ubigeo: z.string().trim().max(6).nullable().optional().or(z.literal('')),
  }),
  admin: z.object({
    username: z.string().trim().min(3).max(50),
    email: z.string().trim().max(150).nullable().optional().or(z.literal('')),
    password: z.string().trim().min(8).max(100),
    nombres: z.string().trim().min(2).max(120),
    apellidos: z.string().trim().min(2).max(120),
    tipoDocumento: tipoDocumentoSchema.optional(),
    numeroDocumento: z.string().trim().max(20).nullable().optional().or(z.literal('')),
    telefono: z.string().trim().max(30).nullable().optional().or(z.literal('')),
    activo: z.boolean().optional(),
  }),
})

const createEmpresaAdminSchema = z.object({
  username: z.string().trim().min(3).max(50),
  email: z.string().trim().max(150).nullable().optional().or(z.literal('')),
  password: z.string().trim().min(8).max(100),
  nombres: z.string().trim().min(2).max(120),
  apellidos: z.string().trim().min(2).max(120),
  tipoDocumento: tipoDocumentoSchema.optional(),
  numeroDocumento: z.string().trim().max(20).nullable().optional().or(z.literal('')),
  telefono: z.string().trim().max(30).nullable().optional().or(z.literal('')),
  activo: z.boolean().optional(),
  sucursalId: z.string().uuid().nullable().optional().or(z.literal('')),
  sucursal: z
    .object({
      codigo: z.string().trim().min(1).max(20),
      nombre: z.string().trim().min(2).max(150),
      direccion: z.string().trim().max(255).nullable().optional().or(z.literal('')),
      telefono: z.string().trim().max(30).nullable().optional().or(z.literal('')),
      email: z.string().trim().max(150).nullable().optional().or(z.literal('')),
      ubigeo: z.string().trim().max(6).nullable().optional().or(z.literal('')),
    })
    .nullable()
    .optional(),
})

const updateEmpresaAdminSchema = createEmpresaAdminSchema
  .partial()
  .omit({ username: true })
  .extend({
    password: z.string().trim().min(8).max(100).nullable().optional().or(z.literal('')),
  })

export async function adminPosRoutes(app: FastifyInstance) {
  app.get('/catalog/products', async (request) => listAdminCentralCatalog(request))
  app.post('/catalog/products/import/preview', async (request) => {
    const body = centralCatalogImportSchema.parse(request.body)
    return previewCentralCatalogImport(body.products, request)
  })
  app.post('/catalog/products/import', async (request) => {
    const body = centralCatalogImportSchema.parse(request.body)
    return importCentralCatalogBatch(body.products, request)
  })
  app.post('/catalog/products', async (request) => saveCentralCatalogProduct(null, centralCatalogProductSchema.parse(request.body), request))
  app.patch('/catalog/products/:id', async (request) => {
    const params = z.object({ id: z.string().uuid() }).parse(request.params)
    return saveCentralCatalogProduct(params.id, centralCatalogProductSchema.parse(request.body), request)
  })

  app.get('/plans', async (request) => listSubscriptionPlans(request))

  app.post('/plans', async (request) => {
    const body = subscriptionPlanSchema.parse(request.body)
    return createSubscriptionPlan({ ...body, descripcion: body.descripcion === '' ? null : body.descripcion }, request)
  })

  app.put('/plans/:id', async (request) => {
    const params = request.params as { id: string }
    const body = subscriptionPlanSchema.partial().omit({ codigo: true }).parse(request.body)
    return updateSubscriptionPlan(params.id, { ...body, descripcion: body.descripcion === '' ? null : body.descripcion }, request)
  })

  app.get('/plans/empresa/:id', async (request) => {
    const params = request.params as { id: string }
    return getCompanySubscription(params.id, request)
  })

  app.patch('/empresas/:id/plan', async (request) => {
    const params = request.params as { id: string }
    const body = z.object({ planId: z.string().uuid().nullable() }).parse(request.body)
    return assignCompanySubscription(params.id, body.planId, request)
  })

  app.get('/xmlperu-credits', async (request) => {
    const query = z.object({
      empresaId: z.string().uuid().optional(),
      sucursalId: z.string().uuid().optional(),
      from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    }).parse(request.query)
    return listXmlPeruCreditMovements(query, request)
  })

  app.post('/xmlperu-credits', async (request) => {
    const body = z.object({
      cantidad: z.number().int().positive().max(1_000_000),
      costo: z.number().nonnegative().max(10_000_000).optional(),
      referencia: z.string().trim().max(120).optional(),
      observacion: z.string().trim().max(500).optional(),
    }).strict().parse(request.body)
    return createXmlPeruCreditMovement(body, request)
  })

  app.get('/platform-expenses', async (request) => {
    const query = z.object({
      from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      proveedor: z.string().trim().max(40).optional(),
    }).parse(request.query)
    return listPlatformExpenses(query, request)
  })

  app.post('/platform-expenses', async (request) => {
    const body = z.object({
      proveedor: z.enum(['API_PERU', 'RAILWAY', 'CHATGPT', 'XMLDEV', 'OTRO']),
      nombreServicio: z.string().trim().max(100).optional(),
      concepto: z.string().trim().min(2).max(200),
      monto: z.number().positive().max(100_000_000),
      moneda: z.enum(['PEN', 'USD']),
      fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      periodo: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional(),
      frecuencia: z.enum(['UNICO', 'MENSUAL', 'ANUAL']),
      referencia: z.string().trim().max(120).optional(),
      observacion: z.string().trim().max(500).optional(),
    }).parse(request.body)
    return createPlatformExpense(body, request)
  })

  app.get('/platform-settings/support-whatsapp', async (request) => getPlatformSupportContact(request))

  app.put('/platform-settings/support-whatsapp', async (request) => {
    const body = z.object({ countryId: z.string().length(2), localNumber: z.string().min(5).max(20) }).strict().parse(request.body)
    return savePlatformSupportContact(body.countryId, body.localNumber, request)
  })

  app.get('/xmlperu-credentials', async (request) => listXmlPeruCredentials(request))

  app.put('/xmlperu-credentials/:empresaId', async (request) => {
    const params = z.object({ empresaId: z.string().uuid() }).parse(request.params)
    const body = z.object({ token: z.string().trim().min(8).max(5000) }).parse(request.body)
    return saveXmlPeruCredential(params.empresaId, body.token, request)
  })

  app.post('/xmlperu-credentials/:empresaId/validate', async (request) => {
    const params = z.object({ empresaId: z.string().uuid() }).parse(request.params)
    return validateXmlPeruCredential(params.empresaId, request)
  })

  app.get('/dashboard', async (request) => getPlatformDashboard(request))

  app.get('/reports', async (request) => {
    const query = z.object({
      from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      empresaId: z.string().uuid().optional(),
      tipoEmpresaId: z.string().uuid().optional(),
      estado: z.enum(['TODOS', 'ACTIVA', 'INACTIVA']).optional(),
    }).parse(request.query)
    return getPlatformReport(query, request)
  })

  app.get('/tipos-empresa', async (request) => listTiposEmpresa(request))

  app.post('/tipos-empresa', async (request) => {
    const body = createTipoEmpresaSchema.parse(request.body)
    return createTipoEmpresa(
      {
        ...body,
        descripcion: body.descripcion === '' ? null : body.descripcion,
        icono: body.icono === '' ? null : body.icono,
        color: body.color === '' ? null : body.color,
      },
      request,
    )
  })

  app.get('/tipos-empresa/:id', async (request) => {
    const params = request.params as { id: string }
    return getTipoEmpresaDetail(params.id, request)
  })

  app.put('/tipos-empresa/:id', async (request) => {
    const params = request.params as { id: string }
    const body = updateTipoEmpresaSchema.parse(request.body)
    return updateTipoEmpresa(
      params.id,
      {
        ...body,
        descripcion: body.descripcion === '' ? null : body.descripcion,
        icono: body.icono === '' ? null : body.icono,
        color: body.color === '' ? null : body.color,
      },
      request,
    )
  })

  app.patch('/tipos-empresa/:id/toggle-status', async (request) => {
    const params = request.params as { id: string }
    return toggleTipoEmpresaStatus(params.id, false, request)
  })

  app.get('/modulos', async (request) => listModulosCatalogo(request))

  app.get('/administradores', async (request) => listAdministradores(request))

  app.get('/tipos-empresa/:id/modulos', async (request) => {
    const params = request.params as { id: string }
    return getTipoEmpresaModulos(params.id, request)
  })

  app.put('/tipos-empresa/:id/modulos', async (request) => {
    const params = request.params as { id: string }
    const body = updateModulosSchema.parse(request.body)
    return updateTipoEmpresaModulos(params.id, body, request)
  })

  app.get('/empresas', async (request) => listEmpresas(request))

  app.post('/empresas', async (request) => {
    const body = createEmpresaSchema.parse(request.body)
    return createEmpresa(
      {
        ...body,
        nombreComercial: body.nombreComercial === '' ? null : body.nombreComercial,
        email: body.email === '' ? null : body.email,
        telefono: body.telefono === '' ? null : body.telefono,
        direccion: body.direccion === '' ? null : body.direccion,
        ubigeo: body.ubigeo === '' ? null : body.ubigeo,
      },
      request,
    )
  })

  app.post('/empresas/onboarding', async (request) => {
    const body = createEmpresaOnboardingSchema.parse(request.body)
    return createEmpresaOnboarding(
      {
        esDemo: body.esDemo,
        empresa: {
          ...body.empresa,
          nombreComercial: body.empresa.nombreComercial === '' ? null : body.empresa.nombreComercial,
          email: body.empresa.email === '' ? null : body.empresa.email,
          telefono: body.empresa.telefono === '' ? null : body.empresa.telefono,
          direccion: body.empresa.direccion === '' ? null : body.empresa.direccion,
          ubigeo: body.empresa.ubigeo === '' ? null : body.empresa.ubigeo,
        },
        sucursal: {
          ...body.sucursal,
          direccion: body.sucursal.direccion === '' ? null : body.sucursal.direccion,
          email: body.sucursal.email === '' ? null : body.sucursal.email,
          telefono: body.sucursal.telefono === '' ? null : body.sucursal.telefono,
          ubigeo: body.sucursal.ubigeo === '' ? null : body.sucursal.ubigeo,
        },
        admin: {
          ...body.admin,
          email: body.admin.email === '' ? null : body.admin.email,
          numeroDocumento: body.admin.numeroDocumento === '' ? null : body.admin.numeroDocumento,
          telefono: body.admin.telefono === '' ? null : body.admin.telefono,
        },
      },
      request,
    )
  })

  app.get('/empresas/:id', async (request) => {
    const params = request.params as { id: string }
    return getEmpresaDetail(params.id, request)
  })

  app.get('/empresas/:id/sucursales', async (request) => {
    const params = request.params as { id: string }
    return listEmpresaSucursales(params.id, request)
  })

  app.post('/empresas/:id/sucursales', async (request) => {
    const params = request.params as { id: string }
    const body = createEmpresaSucursalSchema.parse(request.body)
    return createEmpresaSucursal(params.id, {
      ...body,
      direccion: body.direccion === '' ? null : body.direccion,
      telefono: body.telefono === '' ? null : body.telefono,
      email: body.email === '' ? null : body.email,
    }, request)
  })

  app.put('/empresas/:id/sucursales/:sucursalId', async (request) => {
    const params = request.params as { id: string; sucursalId: string }
    const body = updateEmpresaSucursalSchema.parse(request.body)
    return updateEmpresaSucursal(params.id, params.sucursalId, {
      ...body,
      direccion: body.direccion === '' ? null : body.direccion,
      telefono: body.telefono === '' ? null : body.telefono,
      email: body.email === '' ? null : body.email,
    }, request)
  })

  app.delete('/empresas/:id/sucursales/:sucursalId', async (request) => {
    const params = request.params as { id: string; sucursalId: string }
    return deleteEmpresaSucursal(params.id, params.sucursalId, request)
  })

  app.get('/empresas/:id/administradores', async (request) => {
    const params = request.params as { id: string }
    return listEmpresaAdministradores(params.id, request)
  })

  app.patch('/empresas/:id/demo-access', async (request) => {
    const params = request.params as { id: string }
    const body = z.object({ usuarioId: z.string().uuid().nullable() }).strict().parse(request.body)
    return setDemoAccessUser(params.id, body.usuarioId, request)
  })

  app.post('/empresas/:id/administradores', async (request) => {
    const params = request.params as { id: string }
    const body = createEmpresaAdminSchema.parse(request.body)
    return createEmpresaAdministrador(
      params.id,
      {
        ...body,
        email: body.email === '' ? null : body.email,
        numeroDocumento: body.numeroDocumento === '' ? null : body.numeroDocumento,
        telefono: body.telefono === '' ? null : body.telefono,
        sucursalId: body.sucursalId === '' ? null : body.sucursalId,
        sucursal:
          body.sucursal == null
            ? null
            : {
                ...body.sucursal,
                direccion: body.sucursal.direccion === '' ? null : body.sucursal.direccion,
                email: body.sucursal.email === '' ? null : body.sucursal.email,
                telefono: body.sucursal.telefono === '' ? null : body.sucursal.telefono,
                ubigeo: body.sucursal.ubigeo === '' ? null : body.sucursal.ubigeo,
              },
      },
      request,
    )
  })

  app.put('/empresas/:id/administradores/:adminId', async (request) => {
    const params = request.params as { id: string; adminId: string }
    const body = updateEmpresaAdminSchema.parse(request.body)
    return updateEmpresaAdministrador(
      params.id,
      params.adminId,
      {
        ...body,
        email: body.email === '' ? null : body.email,
        password: body.password === '' ? null : body.password,
        numeroDocumento: body.numeroDocumento === '' ? null : body.numeroDocumento,
        telefono: body.telefono === '' ? null : body.telefono,
        sucursalId: body.sucursalId === '' ? null : body.sucursalId,
      },
      request,
    )
  })

  app.patch('/empresas/:id/administradores/:adminId/toggle-status', async (request) => {
    const params = request.params as { id: string; adminId: string }
    return toggleEmpresaAdministradorStatus(params.id, params.adminId, request)
  })

  app.put('/empresas/:id', async (request) => {
    const params = request.params as { id: string }
    const body = updateEmpresaSchema.parse(request.body)
    return updateEmpresa(
      params.id,
      {
        ...body,
        nombreComercial: body.nombreComercial === '' ? null : body.nombreComercial,
        email: body.email === '' ? null : body.email,
        telefono: body.telefono === '' ? null : body.telefono,
        direccion: body.direccion === '' ? null : body.direccion,
        ubigeo: body.ubigeo === '' ? null : body.ubigeo,
      },
      request,
    )
  })

  app.patch('/empresas/:id/toggle-status', async (request) => {
    const params = request.params as { id: string }
    return toggleEmpresaStatus(params.id, request)
  })
}
