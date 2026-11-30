import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { createFundOperation, getFunds, getFundMovements } from '../modules/funds/funds.service.js'

export const fundAmountSchema = z.number().positive().max(999999999999.99).refine(
  (value) => Math.abs(value * 100 - Math.round(value * 100)) < 0.001,
  'El monto admite hasta dos decimales.',
)

const operationSchema = z.object({
  idempotencyKey: z.string().uuid(),
  type: z.enum(['INGRESO', 'GASTO', 'TRANSFERENCIA']),
  fundId: z.string().uuid(),
  destinationId: z.string().uuid().optional(),
  paymentMethodId: z.string().uuid(),
  amount: fundAmountSchema,
  concept: z.string().trim().min(1).max(200),
  reference: z.string().trim().max(120).optional(),
})

export async function fundsRoutes(app: FastifyInstance) {
  app.get('/', (request) => getFunds(request))
  app.get('/:id/movements', (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params)
    const { page } = z.object({ page: z.coerce.number().int().positive().default(1) }).parse(request.query)
    return getFundMovements(request, id, page)
  })
  app.post('/operations', (request) => createFundOperation(request, operationSchema.parse(request.body)))
}
