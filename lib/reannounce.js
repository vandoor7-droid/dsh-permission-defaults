/**
 * Diagnostic detector for repeated agent/created announcements of the same
 * unseeded root session. A host profile recomposition re-announces live
 * agents; this detector only observes and reports. It never changes defaults,
 * never writes session state and never throws into the announcement dispatch.
 */

/** Sliding window in which announcements of one session are counted. */
export const REANNOUNCE_WINDOW_MS = 10 * 60 * 1000

/** Announcements within the window that count as a storm. */
export const REANNOUNCE_THRESHOLD = 3

/** Upper bound on concurrently tracked sessions. */
export const REANNOUNCE_MAX_SESSIONS = 256

/**
 * Create a bounded, synchronous re-announcement watch.
 * Each storm episode is reported once per session: after the sliding window
 * has drained completely, a later episode can report again.
 * @param {{ windowMs?: number, threshold?: number, maxSessions?: number, now?: () => number, onStorm?: (event: { sessionId: string, count: number, threshold: number, windowMs: number }) => void }} [options]
 * @returns {{ observe(sessionId: unknown): { sessionId: string, count: number, threshold: number, windowMs: number, reported: boolean } | null, readonly size: number, dispose(): void }}
 */
export function createReannouncementWatch(options = {}) {
  const windowMs = Number.isFinite(options.windowMs) && options.windowMs > 0 ? options.windowMs : REANNOUNCE_WINDOW_MS
  const threshold = Number.isInteger(options.threshold) && options.threshold > 1 ? options.threshold : REANNOUNCE_THRESHOLD
  const maxSessions = Number.isInteger(options.maxSessions) && options.maxSessions > 0 ? options.maxSessions : REANNOUNCE_MAX_SESSIONS
  const now = typeof options.now === 'function' ? options.now : () => Date.now()
  const onStorm = typeof options.onStorm === 'function' ? options.onStorm : () => {}
  const entries = new Map()

  return {
    observe(sessionId) {
      if (typeof sessionId !== 'string' || sessionId === '') return null
      let time
      try { time = now() } catch { return null }
      if (typeof time !== 'number' || !Number.isFinite(time)) return null
      let entry = entries.get(sessionId)
      if (entry === undefined) {
        if (entries.size >= maxSessions) {
          const oldest = entries.keys().next().value
          entries.delete(oldest)
        }
        entry = { times: [], warned: false }
        entries.set(sessionId, entry)
      }
      const cutoff = time - windowMs
      entry.times = entry.times.filter(stamp => stamp > cutoff)
      if (entry.times.length === 0) entry.warned = false
      entry.times.push(time)
      const count = entry.times.length
      if (count < threshold || entry.warned) return { sessionId, count, threshold, windowMs, reported: false }
      entry.warned = true
      try { onStorm({ sessionId, count, threshold, windowMs }) } catch { /* diagnostics never propagate */ }
      return { sessionId, count, threshold, windowMs, reported: true }
    },
    get size() { return entries.size },
    dispose() { entries.clear() },
  }
}
