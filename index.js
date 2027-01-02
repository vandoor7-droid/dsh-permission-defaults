/**
 * Host half of dsh-permission-defaults.
 *
 * Both preferences are stored only in this plugin's own volatile config
 * fields. The permission preset is never written to the official permission
 * namespace, so saving a default cannot snapshot the live preset table into
 * the user profile. Agent Teams uses its own session-owned mode through the
 * public agentTeams service; the official deployment config is left intact.
 * For each genuinely new root session the host initializes the selected
 * defaults before the first model step.
 */

import z from '@deepseek-ai/schemastery'
import { decideSessionPreset, isEligibleNewRoot } from './lib/policy.js'
import { createReannouncementWatch } from './lib/reannounce.js'
import { decideSessionTeam, teamModeAlreadyMatches } from './lib/team-policy.js'

/** Package identity reported by the Loader entry. */
export const name = 'dsh-permission-defaults'

/** The permission domain owning the preset catalog this plugin writes through. */
export const inject = ['permissionPresets']

/**
 * Settings namespace permission-defaults. defaultPreset holds any live
 * permission preset name; defaultTeamMode holds '', 'on', or 'off'.
 */
export const Config = z.object({
  defaultPreset: z.string().default('').volatile(),
  defaultTeamMode: z.string().default('').volatile(),
  defaultReasoningEffort: z.string().default('').volatile(),
})

/**
 * Apply the configured default to newly created root sessions.
 * @param {any} ctx - plugin context carrying permissionPresets.
 * @param {{ defaultPreset: { get(): string }, defaultTeamMode: { get(): string } }} config - live plugin configuration.
 */
export function apply(ctx, config) {
  const warned = new Set()
  const warnOnce = (key, message) => {
    if (warned.has(key)) return
    warned.add(key)
    try {
      ctx.logger.warn(message)
    } catch {
      // Logging must never interfere with session creation.
    }
  }

  // Observation only: a repeated agent/created for the same unseeded root
  // means the host re-announced live agents (for example after a profile
  // recomposition). Defaults are still decided and written exactly as below;
  // this watch only makes the repetition visible to the operator.
  const reannouncements = createReannouncementWatch({
    onStorm({ sessionId, count, windowMs }) {
      try {
        ctx.logger.warn('permission-defaults: possible host recomposition detected: root session \"' + sessionId + '\" was announced ' + count + ' times within ' + windowMs + ' ms; new-session defaults are re-evaluated on each announcement')
      } catch {
        // Diagnostics must never interfere with session creation.
      }
    },
  })
  ctx.effect(() => () => reannouncements.dispose(), 'permission-defaults: re-announcement diagnostics')
  const observeAnnouncement = (agent, source) => {
    try {
      const session = agent?.session
      if (!isEligibleNewRoot({ source, session })) return
      const id = session?.id
      if (typeof id !== 'string' || id === '') return
      reannouncements.observe(id)
    } catch {
      // Observation is optional and never affects initialization.
    }
  }

  const applyPreset = (agent, source, desired) => {
    const service = ctx.permissionPresets
    let names
    let current
    try {
      names = Array.from(service.names ?? [])
      current = service.current(agent.session)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      warnOnce('inspect:' + desired, 'permission-defaults: could not inspect session permissions: ' + message)
      return
    }

    const decision = decideSessionPreset({ source, session: agent.session, desired, names, current })
    if (decision.action === 'unavailable') {
      warnOnce('unavailable:' + desired, 'permission-defaults: preset "' + desired + '" is not available; new sessions keep the configured official default')
      return
    }
    if (decision.action !== 'set') return decision.reason

    try {
      // Public permission-domain write path: appends the preset identity and
      // updates the session's sandbox/approval knobs.
      service.set(agent.session, desired)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      warnOnce('set:' + desired, 'permission-defaults: could not apply preset "' + desired + '" (' + message + '); this failed write is not retried; check the current session preset and sandbox/approval settings because the host may have committed some changes')
    }
  }

  // Before DSH pins the initial preset, current() can merely reflect the
  // shell/approval defaults. Keep the early write for read-only and Auto.
  // Only an apparent match needs a second look after DSH's own initializer.
  const verifyAfterPin = new WeakMap()
  ctx.effect(() => ctx.on('agent/created', ({ agent, source }) => {
    observeAnnouncement(agent, source)
    verifyAfterPin.delete(agent)
    if (!isEligibleNewRoot({ source, session: agent?.session })) return
    let desired
    try {
      desired = config.defaultPreset.get()
    } catch {
      return
    }
    if (typeof desired !== 'string' || desired.trim() === '') return
    desired = desired.trim()
    if (applyPreset(agent, source, desired) === 'already-current') verifyAfterPin.set(agent, desired)
  }, { prepend: true }), 'permission-defaults: new-session default')

  ctx.effect(() => ctx.on('agent/created', ({ agent, source }) => {
    const desired = verifyAfterPin.get(agent)
    if (desired === undefined) return
    verifyAfterPin.delete(agent)
    applyPreset(agent, source, desired)
  }), 'permission-defaults: verify the pinned new-session default')

  // Agent Teams is an optional service so profiles without it keep the
  // permission feature. Waiting for it also registers this listener after the
  // service's own optional defaultEnabled initializer, allowing an explicit
  // "off" preference to override an official default-on choice.
  ctx.inject(['agentTeams'], (scope) => {
    scope.effect(() => scope.on('agent/created', async ({ agent, source, signal }) => {
      let desired
      try {
        desired = config.defaultTeamMode.get()
      } catch {
        // Never let a configuration read break session creation.
        return
      }

      const decision = decideSessionTeam({ source, session: agent.session, desired })
      if (decision.action === 'invalid') {
        warnOnce('team:invalid', 'permission-defaults: defaultTeamMode must be "on", "off", or empty; new sessions keep the official Agent Teams default')
        return
      }
      if (decision.action !== 'initialize') return

      const service = scope.agentTeams
      let current
      try {
        current = service.isEnabled(agent)
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        warnOnce('team:inspect', 'permission-defaults: could not inspect the session Agent Teams mode: ' + message)
        return
      }
      if (teamModeAlreadyMatches(current, decision.enabled)) return

      try {
        // Public team-domain write path: records the root session's team/mode
        // and resolves after the selection has flushed to persistence.
        await service.setEnabled(agent, decision.enabled, signal)
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        warnOnce('team:set:' + decision.enabled, 'permission-defaults: could not apply the Agent Teams default (' + message + '); the new session is not blocked')
      }
    }), 'permission-defaults: new-session Agent Teams default')
  })
}
