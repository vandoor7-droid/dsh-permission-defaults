/**
 * Host half of dsh-permission-defaults.
 *
 * The selected preset is stored only in this plugin's own volatile config
 * field. It is intentionally never written to the official permission
 * namespace, so saving a default cannot snapshot the live permission preset
 * table into the user profile. For each genuinely new root session the host
 * applies the selected preset through the public permissionPresets service.
 */

import z from '@deepseek-ai/schemastery'
import { decideSessionPreset } from './lib/policy.js'

/** Package identity reported by the Loader entry. */
export const name = 'dsh-permission-defaults'

/** The permission domain owning the preset catalog this plugin writes through. */
export const inject = ['permissionPresets']

/** Settings namespace permission-defaults; defaultPreset is its one form field. */
export const Config = z.object({
  defaultPreset: z.string().default('').volatile(),
})

/**
 * Apply the configured default to newly created root sessions.
 * @param {any} ctx - plugin context carrying permissionPresets.
 * @param {{ defaultPreset: { get(): string } }} config - live plugin configuration.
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

  ctx.effect(() => ctx.on('agent/created', ({ agent, source }) => {
    let desired = ''
    try {
      desired = config.defaultPreset.get()
    } catch {
      // Never let a configuration read break session creation.
      return
    }
    if (typeof desired !== 'string' || desired.trim() === '') return
    desired = desired.trim()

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
    if (decision.action !== 'set') return

    try {
      // Public permission-domain write path: appends the preset identity and
      // updates the session's sandbox/approval knobs.
      service.set(agent.session, desired)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      warnOnce('set:' + desired, 'permission-defaults: could not apply preset "' + desired + '" (' + message + '); the new session keeps the official default')
    }
  }, { prepend: true }), 'permission-defaults: new-session default')
}
