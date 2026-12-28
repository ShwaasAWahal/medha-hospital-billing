import { useCallback, useEffect, useRef, useState } from 'react'
import { getApiErrorMessage } from '../services/api.js'

// Loads one page of a server-side list. `search` must be a stable function that
// takes { ...filters, offset, limit } and resolves to { items, total }. A page
// size of 'all' is passed on as the limit, for searches that support it.
export default function usePagedList(search, filters, { page, pageSize, errorMessage }) {
  const [data, setData] = useState({ items: [], total: 0 })
  const [isLoading, setIsLoading] = useState(true)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [error, setError] = useState('')
  const latestRequest = useRef(0)
  const filterKey = JSON.stringify(filters)

  const reload = useCallback(async () => {
    const request = ++latestRequest.current
    setError('')
    setIsRefreshing(true)
    try {
      const result = await search({
        ...JSON.parse(filterKey),
        offset: pageSize === 'all' ? 0 : (page - 1) * pageSize,
        limit: pageSize,
      })
      // Ignore a slow answer to an earlier search.
      if (request === latestRequest.current) setData(result)
    } catch (requestError) {
      if (request === latestRequest.current) {
        setError(getApiErrorMessage(requestError, errorMessage))
      }
    } finally {
      if (request === latestRequest.current) {
        setIsLoading(false)
        setIsRefreshing(false)
      }
    }
  }, [search, filterKey, page, pageSize, errorMessage])

  useEffect(() => {
    reload()
    return () => {
      latestRequest.current += 1
    }
  }, [reload])

  return {
    items: data.items,
    total: data.total,
    totalPages: pageSize === 'all' ? 1 : Math.max(1, Math.ceil(data.total / pageSize)),
    isLoading,
    isRefreshing,
    error,
    reload,
  }
}
