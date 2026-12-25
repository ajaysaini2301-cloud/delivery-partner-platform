import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { getApiError } from '../api'

export const SHARED_POLL_KEYS = {
  notifications: 'notifications',
  partnerAvailability: 'partner-availability',
  partnerPendingOffers: 'partner-pending-offers',
} as const

interface Snapshot<T> {
  data: T | null
  error: string
  loading: boolean
  refreshing: boolean
  lastUpdated: number | null
}

export interface SharedPollingState<T> extends Snapshot<T> {
  reload: () => void
}

interface Subscriber {
  id: symbol
  load: () => Promise<unknown>
  intervalMs: number | null
  notify: () => void
}

interface Entry {
  snapshot: Snapshot<unknown>
  subscribers: Map<symbol, Subscriber>
  timer: number | null
  timerIntervalMs: number | null
  tick: number
  inFlight: boolean
}

const INITIAL_SNAPSHOT: Snapshot<never> = {
  data: null,
  error: '',
  loading: true,
  refreshing: false,
  lastUpdated: null,
}

class SharedPollingManager {
  private entries = new Map<string, Entry>()

  snapshot<T>(key: string): Snapshot<T> {
    const entry = this.entries.get(key)
    return (entry ? entry.snapshot : INITIAL_SNAPSHOT) as Snapshot<T>
  }

  subscribe(key: string, subscriber: Subscriber): () => void {
    let entry = this.entries.get(key)
    if (!entry) {
      entry = {
        snapshot: { ...INITIAL_SNAPSHOT },
        subscribers: new Map(),
        timer: null,
        timerIntervalMs: null,
        tick: 0,
        inFlight: false,
      }
      this.entries.set(key, entry)
    }
    entry.subscribers.set(subscriber.id, subscriber)
    this.reschedule(key, entry)
    if (!entry.inFlight) void this.fetch(key, false)
    return () => {
      const current = this.entries.get(key)
      if (!current) return
      current.subscribers.delete(subscriber.id)
      if (current.subscribers.size === 0) {
        this.clearTimer(current)
        this.entries.delete(key)
      } else {
        this.reschedule(key, current)
      }
    }
  }

  reload(key: string): void {
    if (!this.entries.has(key)) return
    void this.fetch(key, true)
  }

  dispose(): void {
    this.entries.forEach((entry) => this.clearTimer(entry))
    this.entries.clear()
  }

  private reschedule(key: string, entry: Entry): void {
    let minInterval: number | null = null
    entry.subscribers.forEach((subscriber) => {
      if (subscriber.intervalMs === null) return
      if (minInterval === null || subscriber.intervalMs < minInterval) {
        minInterval = subscriber.intervalMs
      }
    })
    if (minInterval === entry.timerIntervalMs && (entry.timer !== null || minInterval === null)) {
      return
    }
    this.clearTimer(entry)
    entry.timerIntervalMs = minInterval
    if (minInterval === null) return
    entry.timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void this.fetch(key, false)
    }, minInterval)
  }

  private clearTimer(entry: Entry): void {
    if (entry.timer !== null) window.clearInterval(entry.timer)
    entry.timer = null
    entry.timerIntervalMs = null
  }

  private notify(entry: Entry): void {
    entry.subscribers.forEach((subscriber) => subscriber.notify())
  }

  private async fetch(key: string, manual: boolean): Promise<void> {
    const entry = this.entries.get(key)
    if (!entry || entry.subscribers.size === 0) return
    if (!manual && entry.inFlight) return
    const first = entry.subscribers.values().next().value as Subscriber | undefined
    if (!first) return
    const mine = ++entry.tick
    entry.inFlight = true
    if (manual) {
      entry.snapshot = { ...entry.snapshot, refreshing: true }
      this.notify(entry)
    }
    try {
      const data = await first.load()
      if (this.entries.get(key) !== entry || entry.tick !== mine) return
      entry.snapshot = {
        data,
        error: '',
        loading: false,
        refreshing: false,
        lastUpdated: Date.now(),
      }
    } catch (failure) {
      if (this.entries.get(key) !== entry || entry.tick !== mine) return
      entry.snapshot = {
        ...entry.snapshot,
        error: getApiError(failure).message,
        loading: false,
        refreshing: false,
      }
    } finally {
      if (entry.tick === mine) entry.inFlight = false
    }
    this.notify(entry)
  }
}

const SharedPollingContext = createContext<SharedPollingManager | null>(null)

export function SharedPollingProvider({ children }: { children: ReactNode }) {
  const managerRef = useRef<SharedPollingManager | null>(null)
  if (!managerRef.current) managerRef.current = new SharedPollingManager()
  const manager = managerRef.current

  useEffect(() => () => manager.dispose(), [manager])

  return <SharedPollingContext.Provider value={manager}>{children}</SharedPollingContext.Provider>
}

export function useSharedPolling<T>(
  key: string,
  load: () => Promise<T>,
  intervalMs: number | null,
): SharedPollingState<T> {
  const manager = useContext(SharedPollingContext)
  if (!manager) throw new Error('useSharedPolling must be used inside SharedPollingProvider')
  const loadRef = useRef(load)
  loadRef.current = load
  const [snapshot, setSnapshot] = useState<Snapshot<T>>(() => manager.snapshot<T>(key))

  useEffect(() => {
    const subscriber: Subscriber = {
      id: Symbol(key),
      load: () => loadRef.current(),
      intervalMs,
      notify: () => setSnapshot(manager.snapshot<T>(key)),
    }
    const unsubscribe = manager.subscribe(key, subscriber)
    setSnapshot(manager.snapshot<T>(key))
    return unsubscribe
  }, [manager, key, intervalMs])

  const reload = useCallback(() => manager.reload(key), [manager, key])

  return { ...snapshot, reload }
}
