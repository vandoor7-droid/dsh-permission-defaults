/**
 * Host half of the new-session Auto review default.
 *
 * `enabled` is a volatile plugin field, so the General settings row can write
 * it through the Host Settings service and the profile patch persists it.
 * While it is on, every freshly created Session (startup, not a resume) is
 * switched to the live `auto` permission preset before its first turn, so the
 * Auto review integration reviews that Session's tool calls. Resumed Sessions
 * keep the permission they stored. Without a live Auto integration the switch
 * fails and the Session keeps the configured default preset.
 */

import z from '@deepseek-ai/schemastery'

/** Package identity reported by the Loader entry. */
export const name = 'dsh-permission-auto-default'

/** The permission domain owning the preset catalog this plugin writes through. */
export const inject = ['permissionPresets']

/** Settings namespace `permission-auto-default`; `enabled` is its one form field. */
export const Config = z.object({
  enabled: z.boolean().default(false).volatile(),
})

/**
 * Apply the preference to newly created Sessions.
 * @param ctx - plugin context carrying `permissionPresets`.
 * @param config - resolved plugin configuration; `enabled` is the live volatile value.
 */
export function apply(ctx, config) {
  let reportedMissingAuto = false

  ctx.effect(() => ctx.on('agent/created', ({ agent, source }) => {
    if (source !== 'startup') return
    let enabled = false
    try {
      enabled = config.enabled.get() === true
    } catch (_error) {
      // Never let a configuration read break Session creation.
      return
    }
    if (!enabled) return
    try {
      // Public permission-domain write path: appends the preset identity and
      // drives the sandbox/approval knobs. The Auto integration must be live.
      ctx.permissionPresets.set(agent.session, 'auto')
    } catch (error) {
      if (reportedMissingAuto) return
      reportedMissingAuto = true
      const message = error instanceof Error ? error.message : String(error)
      ctx.logger.warn(`permission-auto-default: Auto review is unavailable for new sessions (${message}); they keep the configured default preset`)
    }
  }, { prepend: true }), 'permission-auto-default: new-session default')
}
