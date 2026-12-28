import { requestData } from './api.js'

export async function searchAuditLogs(params) {
  return requestData({ method: 'get', url: '/audit-logs/search', params })
}
