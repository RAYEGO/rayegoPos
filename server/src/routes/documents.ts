import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { lookupExternalDocumentByNumber } from '../modules/customers/customers.service.js'

const lookupSchema = z.object({
  documento: z.string().trim().regex(/^(?:\d{8}|\d{11})$/, 'Ingresa un DNI de 8 dígitos o un RUC de 11 dígitos.'),
})

export default async function documentsRoutes(app: FastifyInstance) {
  app.get('/lookup', async (request) => {
    const { documento } = lookupSchema.parse(request.query)
    return lookupExternalDocumentByNumber(documento)
  })
}
