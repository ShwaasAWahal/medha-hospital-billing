import { requestData } from './api.js'

const BATCH_SIZE = 1000

function requestAuditLogs(params) {
  return requestData({ method: 'get', url: '/audit-logs/search', params })
}

// Pass limit: 'all' to load every matching entry. They arrive in batches,
// because the host limits the size of a single response.
export async function searchAuditLogs({ limit, ...params }) {
  if (limit !== 'all') return requestAuditLogs({ ...params, limit })

  // Keyed by ID: entries added meanwhile shift the batches and repeat some rows.
  const logs = new Map()
  let offset = 0
  let total = 0
  do {
    const batch = await requestAuditLogs({ ...params, offset, limit: BATCH_SIZE })
    batch.items.forEach((log) => logs.set(log.id, log))
    total = batch.total
    offset += BATCH_SIZE
  } while (offset < total)

  return { items: [...logs.values()], total: logs.size }
}
