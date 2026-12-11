import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import {
  getCurrentSession,
  getMyAccount,
  login,
  logout,
  refreshSession,
  requestPasswordReset,
  resetPassword,
  updateMyAccount,
} from '../modules/auth/auth.service.js'
import { getPublicSupportWhatsApp } from '../modules/admin-pos/platform-settings.service.js'
import { listPublishedSubscriptionPlans } from '../modules/admin-pos/subscription-plans.service.js'

const loginSchema = z.object({
  email: z.string().min(1),
  password: z.string().min(1),
  branchId: z.string().uuid().optional(),
})

const refreshSchema = z.object({
  refreshToken: z.string().min(1),
})

const forgotPasswordSchema = z.object({
  email: z.string().email(),
})

const resetPasswordSchema = z.object({
  token: z.string().min(1),
  password: z.string().min(8),
})

const updateMyAccountSchema = z.object({
  firstName: z.string().trim().min(1).max(120),
  lastName: z.string().trim().min(1).max(120),
  email: z.string().trim().email().max(150),
  phone: z.string().trim().max(30).default(''),
  currentPassword: z.string().optional(),
  newPassword: z.string().min(8).max(255).optional().or(z.literal('')),
})

export async function authRoutes(app: FastifyInstance) {
  app.get('/support-contact', async () => getPublicSupportWhatsApp())
  app.get('/subscription-plans', async () => listPublishedSubscriptionPlans())

  app.post('/login', async (request, reply) => {
    const body = loginSchema.parse(request.body)
    return login(body, request, reply)
  })

  app.get('/me', async (request, reply) => getCurrentSession(request, reply))

  app.get('/me/account', async (request) => getMyAccount(request))

  app.put('/me/account', async (request) => {
    const body = updateMyAccountSchema.parse(request.body)
    return updateMyAccount(body, request)
  })

  app.post('/logout', async (request, reply) => logout(request, reply))

  app.post('/refresh', async (request, reply) => {
    const body = refreshSchema.parse(request.body)
    return refreshSession(body, request, reply)
  })

  app.post('/forgot-password', async (request, reply) => {
    const body = forgotPasswordSchema.parse(request.body)
    return requestPasswordReset(body, request, reply)
  })

  app.post('/reset-password', async (request, reply) => {
    const body = resetPasswordSchema.parse(request.body)
    return resetPassword(body, request, reply)
  })
}
