/**
 * Pure decision logic for initializing Agent Teams mode on newly created root
 * conversations. Host I/O stays in index.js.
 */

import { isEligibleNewRoot } from './policy.js'

export const TEAM_DEFAULT_FOLLOW = ''
export const TEAM_DEFAULT_ON = 'on'
export const TEAM_DEFAULT_OFF = 'off'

/**
 * Decode the plugin-owned preference. Missing values follow the official
 * default; only the three documented values are accepted.
 * @param {unknown} value
 * @returns {{ mode: 'follow' | 'on' | 'off', valid: boolean }}
 */
export function parseTeamDefault(value) {
  if (value === undefined || value === null) return { mode: 'follow', valid: true }
  if (typeof value !== 'string') return { mode: 'follow', valid: false }
  const normalized = value.trim()
  if (normalized === '') return { mode: 'follow', valid: true }
  if (normalized === TEAM_DEFAULT_ON || normalized === TEAM_DEFAULT_OFF) {
    return { mode: normalized, valid: true }
  }
  return { mode: 'follow', valid: false }
}

/**
 * Decide whether a fresh root conversation should receive an explicit team
 * mode. The caller compares the returned target with the live service state
 * before writing, so an already-matching session is never flushed again.
 * @param {{ source?: unknown, session?: unknown, desired?: unknown }} input
 * @returns {{ action: 'skip', reason: string } | { action: 'invalid', reason: string } | { action: 'initialize', enabled: boolean, reason: string }}
 */
export function decideSessionTeam(input) {
  const parsed = parseTeamDefault(input?.desired)
  if (!parsed.valid) return { action: 'invalid', reason: 'invalid-mode' }
  if (parsed.mode === 'follow') return { action: 'skip', reason: 'follow-official' }
  if (!isEligibleNewRoot(input)) return { action: 'skip', reason: 'not-new-root' }
  return {
    action: 'initialize',
    enabled: parsed.mode === TEAM_DEFAULT_ON,
    reason: 'apply-default',
  }
}

/**
 * Whether the live service already has the target mode. The service returns
 * a boolean; a missing or non-boolean reading is treated as not confirmed.
 * @param {unknown} current
 * @param {boolean} enabled
 */
export function teamModeAlreadyMatches(current, enabled) {
  return typeof current === 'boolean' && current === enabled
}
