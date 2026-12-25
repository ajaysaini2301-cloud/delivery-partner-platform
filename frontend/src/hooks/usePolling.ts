import { useCallback, useEffect, useRef, useState } from 'react'
import { getApiError } from '../api'

interface PollingState<T> {
  data: T | null
  error: string
  loading: boolean
  refreshing: boolean
  lastUpdated: number | null
  reload: () => void
}

/** Loads data once and re-fetches on an interval while the tab is visible. */
export function usePolling<T>(
  load: () => Promise<T>,
  intervalMs: number | null,
  deps: unknown[] = [],
): PollingState<T> {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [lastUpdated, setLastUpdated] = useState<number | null>(null)
  const loadRef = useRef(load)
  loadRef.current = load
  const tick = useRef(0)

  const run = useCallback(async (manual = false) => {
    const mine = ++tick.current
    if (manual) setRefreshing(true)
    try {
      const result = await loadRef.current()
      if (mine === tick.current) {
        setData(result)
        setError('')
        setLastUpdated(Date.now())
      }
    } catch (failure) {
      if (mine === tick.current) setError(getApiError(failure).message)
    } finally {
      if (mine === tick.current) setLoading(false)
      if (manual) setRefreshing(false)
    }
  }, [])

  const reload = useCallback(() => {
    void run(true)
  }, [run])

  useEffect(() => {
    setLoading(true)
    void run()
    if (intervalMs === null) return undefined
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void run()
    }, intervalMs)
    return () => {
      window.clearInterval(timer)
      tick.current++
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [intervalMs, run, ...deps])

  return { data, error, loading, refreshing, lastUpdated, reload }
}
