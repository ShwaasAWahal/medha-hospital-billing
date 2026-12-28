import { requestData } from './api.js'

export async function getDashboardSummary() {
  return requestData({ method: 'get', url: '/dashboard/summary' })
}

export async function getReportSummary() {
  return requestData({ method: 'get', url: '/reports/summary' })
}
