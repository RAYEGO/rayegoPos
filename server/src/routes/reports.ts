import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { reportSections } from '../shared/reportWorkspace.js'
import { getWorkspaceReport } from '../modules/reports/reportWorkspace.service.js'
import { getWorkspaceFilterOptions } from '../modules/reports/reportWorkspaceContext.js'
import {
  getCashierReport,
  getCustomersReport,
  getInventoryReport,
  getProductsReport,
  getPurchasesReport,
  getReportsOverview,
  getSalesReport,
  getUtilitiesReport,
} from '../modules/reports/reports.service.js'

const reportsOverviewQuerySchema = z.object({
  branchId: z.string().uuid().optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
})

const workspaceFilters = reportsOverviewQuerySchema.extend({
  userId: z.string().uuid().optional(), turnId: z.string().uuid().optional(),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  search: z.string().max(100).optional(), view: z.string().max(30).optional(),
})

export default async function reportsRoutes(app: FastifyInstance) {
  app.get('/filters', async (request) => getWorkspaceFilterOptions(request, workspaceFilters.parse(request.query)))
  app.get('/workspace', async (request) => getWorkspaceReport(workspaceFilters.extend({ section: z.enum(reportSections) }).parse(request.query), request))
  app.get('/overview', async (request) => {
    const query = reportsOverviewQuerySchema.parse(request.query)
    return getReportsOverview(
      {
        branchId: query.branchId,
        from: query.from,
        to: query.to,
      },
      request,
    )
  })

  app.get('/sales', async (request) => {
    const query = reportsOverviewQuerySchema.parse(request.query)
    return getSalesReport(query, request)
  })

  app.get('/purchases', async (request) => {
    const query = reportsOverviewQuerySchema.parse(request.query)
    return getPurchasesReport(query, request)
  })

  app.get('/inventory', async (request) => {
    const query = reportsOverviewQuerySchema.parse(request.query)
    return getInventoryReport(query, request)
  })

  app.get('/cashier', async (request) => {
    const query = reportsOverviewQuerySchema.parse(request.query)
    return getCashierReport(query, request)
  })

  app.get('/customers', async (request) => {
    const query = reportsOverviewQuerySchema.parse(request.query)
    return getCustomersReport(query, request)
  })

  app.get('/products', async (request) => {
    const query = reportsOverviewQuerySchema.parse(request.query)
    return getProductsReport(query, request)
  })

  app.get('/utilities', async (request) => {
    const query = reportsOverviewQuerySchema.parse(request.query)
    return getUtilitiesReport(query, request)
  })
}
