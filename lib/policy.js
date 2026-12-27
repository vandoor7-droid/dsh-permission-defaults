/**
 * Pure decision logic for applying the configured default permission preset
 * to newly created root sessions.
 */

/** Session creation sources that represent a genuinely new conversation. */
export const INITIAL_SOURCES = Object.freeze(['startup', 'clear'])

/**
 * Read only the session header fields needed to decide whether a new session
 * is a root conversation. Unreadable headers are treated as ineligible.
 * @param {unknown} session
 * @returns {{ readable: boolean, seeded: boolean, child: boolean }}
 */
export function sessionFacts(session) {
  try {
    const header = session?.header
    if (header === null || typeof header !== 'object') {
      return { readable: false, seeded: true, child: true }
    }
    const { isSeeded, origin, parentSession, delegationDepth } = header
    // A fresh ordinary DSH root has no lineage. Side conversations and
    // rewind children can also arrive with zero delegation depth.
    const child = origin !== undefined || parentSession !== undefined
      || (delegationDepth !== undefined && delegationDepth !== 0)
    return { readable: typeof isSeeded === 'boolean', seeded: isSeeded !== false, child }
  } catch {
    return { readable: false, seeded: true, child: true }
  }
}

/**
 * Whether an agent/created event belongs to a fresh root conversation that
 * should receive the configured default.
 * @param {{ source?: unknown, session?: unknown }} input
 */
export function isEligibleNewRoot(input) {
  if (!INITIAL_SOURCES.includes(input?.source)) return false
  const facts = sessionFacts(input?.session)
  return facts.readable && !facts.seeded && !facts.child
}

/**
 * Decide what to do for one freshly created agent.
 * @param {{
 *   source?: unknown,
 *   session?: unknown,
 *   desired?: unknown,
 *   names?: unknown,
 *   current?: unknown
 * }} input
 * @returns {{ action: 'skip' | 'set' | 'unavailable', reason: string }}
 */
export function decideSessionPreset(input) {
  const desired = typeof input?.desired === 'string' ? input.desired.trim() : ''
  if (desired === '') return { action: 'skip', reason: 'unset' }
  if (!isEligibleNewRoot(input)) return { action: 'skip', reason: 'not-new-root' }
  const names = Array.isArray(input.names) ? input.names : []
  if (!names.includes(desired)) return { action: 'unavailable', reason: 'preset-unavailable' }
  if (input.current === desired) return { action: 'skip', reason: 'already-current' }
  return { action: 'set', reason: 'apply-default' }
}
