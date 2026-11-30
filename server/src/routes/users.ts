import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import {
  createUser,
  createUserSchema,
  listBranchesForUserModule,
  listUsersForCompany,
  removeOrDeactivateUser,
  updateUser,
  updateUserSchema,
} from '../modules/users/users.service.js'

const userIdParamSchema = z.object({
  id: z.string().uuid('Usuario inválido.'),
})

const listUsersQuerySchema = z.object({
  archived: z.enum(['1', '0']).optional(),
})

export const usersRoutes: FastifyPluginAsync = async (app) => {
  app.get('/', async (request) => {
    const query = listUsersQuerySchema.parse(request.query)
    return listUsersForCompany(request, query.archived === '1')
  })
  app.get('/branches', async (request) => listBranchesForUserModule(request))

  app.post('/', async (request) => {
    const body = createUserSchema.parse(request.body)
    return createUser(body, request)
  })

  app.put('/:id', async (request) => {
    const params = userIdParamSchema.parse(request.params)
    const body = updateUserSchema.parse(request.body)
    return updateUser(params.id, body, request)
  })

  app.delete('/:id', async (request) => {
    const params = userIdParamSchema.parse(request.params)
    return removeOrDeactivateUser(params.id, request)
  })
}

export default usersRoutes
