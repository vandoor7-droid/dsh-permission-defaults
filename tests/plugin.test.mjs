import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { Config, apply } from '../index.js'

function harness(options = {}) {
  const opts = {
    desired: 'auto-mode',
    names: ['workspace-write', 'auto-mode'],
    current: 'workspace-write',
    nativePreset: null,
    setError: null,
    setPartial: false,
    configError: null,
    teamDesired: '',
    nativeTeamDefault: false,
    teamState: null,
    teamInspectError: null,
    teamSetError: null,
    teamConfigError: null,
    withTeams: true,
    ...options,
  }
  const warnings = []
  const sets = []
  const teamSets = []
  const hooks = []
  const cleanups = []
  const initialTeamState = opts.teamState === null
    ? (opts.nativeTeamDefault ? undefined : false)
    : opts.teamState
  const teamStates = new WeakMap()
  let lastTeamAgent = null
  const teamStateOf = (agent) => {
    if (!teamStates.has(agent.session)) teamStates.set(agent.session, initialTeamState)
    return teamStates.get(agent.session)
  }
  const pinned = new WeakMap()
  const permissionPresets = {
    names: opts.names,
    current(session) { return pinned.get(session) ?? opts.current },
    set(session, name) {
      sets.push(name)
      if (opts.setError) {
        if (opts.setPartial) pinned.set(session, name)
        throw opts.setError
      }
      pinned.set(session, name)
    },
  }
  const agentTeams = {
    isEnabled(agent) {
      if (opts.teamInspectError) throw opts.teamInspectError
      return teamStateOf(agent) === true
    },
    async setEnabled(agent, enabled, signal) {
      teamSets.push({ agent, enabled, signal })
      if (opts.teamSetError) throw opts.teamSetError
      teamStates.set(agent.session, enabled)
      lastTeamAgent = agent
    },
  }
  const register = (owner, event, fn, listenerOptions = {}) => {
    assert.equal(event, 'agent/created')
    const hook = { owner, fn, options: listenerOptions }
    if (listenerOptions.prepend) hooks.unshift(hook)
    else hooks.push(hook)
    return () => {
      const index = hooks.indexOf(hook)
      if (index >= 0) hooks.splice(index, 1)
      return index >= 0
    }
  }
  const ctx = {
    effect(fn) {
      const dispose = fn()
      if (typeof dispose === 'function') cleanups.push(dispose)
      return dispose
    },
    on(event, fn, listenerOptions) {
      return register('permission', event, fn, listenerOptions)
    },
    inject(deps, callback) {
      assert.deepEqual(Array.from(deps), ['agentTeams'])
      if (!opts.withTeams) return { dispose() {} }
      const scope = {
        agentTeams,
        on(event, fn, listenerOptions) {
          return register('team', event, fn, listenerOptions)
        },
        effect(fn) {
          const dispose = fn()
          if (typeof dispose === 'function') cleanups.push(dispose)
          return dispose
        },
      }
      callback(scope)
      return { dispose() {} }
    },
    logger: { warn(message) { warnings.push(String(message)) } },
    permissionPresets,
  }
  if (opts.nativePreset !== null) {
    register('nativePermission', 'agent/created', ({ agent }) => {
      if (!pinned.has(agent.session)) pinned.set(agent.session, opts.nativePreset)
    }, { prepend: true })
  }
  if (opts.nativeTeamDefault) {
    register('native', 'agent/created', async ({ agent, source, signal }) => {
      if (source !== 'startup' || agent.session.header.origin === 'subagent') return
      if (teamStateOf(agent) !== undefined) return
      await agentTeams.setEnabled(agent, true, signal)
    })
  }
  const config = {
    defaultPreset: {
      get() {
        if (opts.configError) throw opts.configError
        return opts.desired
      },
    },
    defaultTeamMode: {
      get() {
        if (opts.teamConfigError) throw opts.teamConfigError
        return opts.teamDesired
      },
    },
  }
  apply(ctx, config)
  return {
    async fire(payload) {
      for (const hook of [...hooks]) {
        if (!hooks.includes(hook)) continue
        const result = await hook.fn(payload)
        if (result !== undefined && result !== null && result !== false) break
      }
    },
    get hookOwners() { return hooks.map(hook => hook.owner) },
    get permissionOptions() { return hooks.find(hook => hook.owner === 'permission')?.options },
    get teamOptions() { return hooks.find(hook => hook.owner === 'team')?.options },
    get cleanup() { return cleanups[0] },
    get warnings() { return warnings },
    get sets() { return sets },
    current(session) { return permissionPresets.current(session) },
    get teamSets() { return teamSets },
    get teamEnabled() { return lastTeamAgent === null ? initialTeamState : teamStateOf(lastTeamAgent) },
  }
}

const agent = () => ({ session: { header: { isSeeded: false } } })
const teamHarness = options => harness({ desired: '', ...options })

test('apply sets configured preset on fresh startup/clear roots', async () => {
  const h = harness()
  assert.deepEqual(h.permissionOptions, { prepend: true })
  await h.fire({ agent: agent(), source: 'startup' })
  await h.fire({ agent: agent(), source: 'clear' })
  assert.deepEqual(h.sets, ['auto-mode', 'auto-mode'])
  assert.equal(h.warnings.length, 0)
  assert.equal(typeof h.cleanup, 'function')
})

test('apply ignores unset, non-new, seeded, and child sessions', async () => {
  const cases = [
    [{ desired: '' }, { agent: agent(), source: 'startup' }],
    [{ desired: 'auto-mode' }, { agent: agent(), source: 'resume' }],
    [{ desired: 'auto-mode' }, { agent: agent(), source: 'compact' }],
    [{ desired: 'auto-mode' }, { agent: { session: { header: { isSeeded: true } } }, source: 'startup' }],
    [{ desired: 'auto-mode' }, { agent: { session: { header: { isSeeded: false, origin: 'subagent' } } }, source: 'startup' }],
    [{ desired: 'auto-mode' }, { agent: { session: { header: { isSeeded: false, delegationDepth: 2 } } }, source: 'startup' }],
  ]
  for (const [opts, payload] of cases) {
    const h = harness(opts)
    await h.fire(payload)
    assert.deepEqual(h.sets, [])
  }
})

test('unavailable preset warns once and never throws', async () => {
  const h = harness({ desired: 'gone-mode' })
  await h.fire({ agent: agent(), source: 'startup' })
  await h.fire({ agent: agent(), source: 'startup' })
  assert.deepEqual(h.sets, [])
  assert.equal(h.warnings.length, 1)
  assert.match(h.warnings[0], /gone-mode/)
})

test('same current preset is a no-op', async () => {
  const h = harness({ desired: 'auto-mode', current: 'auto-mode' })
  await h.fire({ agent: agent(), source: 'startup' })
  assert.deepEqual(h.sets, [])
})

test('a matching unpinned sandbox cannot hide a different official startup default', async () => {
  for (const source of ['startup', 'clear']) {
    for (const nativePreset of ['read-only', 'danger-full-access']) {
      const h = harness({ desired: 'workspace-write', nativePreset, withTeams: false })
      const fresh = agent()
      await h.fire({ agent: fresh, source })
      assert.equal(h.current(fresh.session), 'workspace-write')
      assert.deepEqual(h.sets, ['workspace-write'])
      await h.fire({ agent: fresh, source })
      assert.deepEqual(h.sets, ['workspace-write'], 'a matching pinned preset must not be rewritten')
    }
  }
})

test('the initial override remains early, and a failed write is never retried by the verification', async () => {
  for (const desired of ['read-only', 'auto']) {
    const h = harness({ desired, names: [desired, 'workspace-write'], nativePreset: 'danger-full-access' })
    const fresh = agent()
    await h.fire({ agent: fresh, source: 'startup' })
    assert.equal(h.current(fresh.session), desired)
    assert.deepEqual(h.sets, [desired])
  }
  const h = harness({ setError: new Error('rejected'), nativePreset: 'read-only' })
  await h.fire({ agent: agent(), source: 'startup' })
  assert.deepEqual(h.sets, ['auto-mode'])
  assert.equal(h.warnings.length, 1)
})

test('permission and team defaults require an unambiguous unseeded root header', async () => {
  for (const header of [
    {}, { isSeeded: null }, { isSeeded: 'false' }, { isSeeded: false, origin: 'side' },
    { isSeeded: false, origin: 'rewind' }, { isSeeded: false, parentSession: 'root' },
    { isSeeded: false, delegationDepth: -1 }, { isSeeded: false, delegationDepth: '1' },
  ]) {
    const h = harness({ teamDesired: 'on' })
    await h.fire({ source: 'startup', agent: { session: { header } } })
    assert.deepEqual(h.sets, [])
    assert.deepEqual(h.teamSets, [])
  }
})

test('set failures are caught and warned once', async () => {
  const h = harness({ setError: new Error('rejected') })
  await h.fire({ agent: agent(), source: 'startup' })
  await h.fire({ agent: agent(), source: 'startup' })
  assert.equal(h.warnings.length, 1)
  assert.match(h.warnings[0], /could not apply preset "auto-mode"/)
})

test('a later host write failure may leave a partial commit; warn accurately without retry or rollback', async () => {
  const h = harness({ desired: 'read-only', names: ['workspace-write', 'read-only'], nativePreset: 'workspace-write', setError: new Error('sandbox append refused'), setPartial: true })
  const fresh = agent()
  await h.fire({ agent: fresh, source: 'startup' })
  assert.deepEqual(h.sets, ['read-only'], 'the failed write is not retried or overwritten')
  assert.equal(h.current(fresh.session), 'read-only', 'possible host-side partial mutation is not privately compensated')
  assert.equal(h.warnings.length, 1)
  assert.match(h.warnings[0], /sandbox append refused/)
  assert.match(h.warnings[0], /this failed write is not retried; check the current session preset and sandbox\/approval settings/)
  assert.match(h.warnings[0], /host may have committed some changes/)
  assert.doesNotMatch(h.warnings[0], /keeps the official default|rolled back/)
})

test('config read failures never break creation', async () => {
  const h = harness({ configError: new Error('not ready') })
  await h.fire({ agent: agent(), source: 'startup' })
  assert.deepEqual(h.sets, [])
  assert.equal(h.warnings.length, 0)
})

test('team default listener is optional and registered after native initialization', () => {
  const h = teamHarness({ nativeTeamDefault: true })
  assert.deepEqual(h.hookOwners, ['permission', 'native', 'permission', 'team'])
  assert.deepEqual(harness({ nativePreset: 'read-only', nativeTeamDefault: true }).hookOwners,
    ['permission', 'nativePermission', 'native', 'permission', 'team'])
  assert.deepEqual(h.permissionOptions, { prepend: true })
  assert.equal(h.teamOptions.prepend, undefined)
  assert.equal(h.teamOptions.global, undefined)
})

test('team default on initializes fresh startup/clear roots and awaits persistence', async () => {
  const signal = new AbortController().signal
  const h = teamHarness({ teamDesired: ' on ' })
  const first = agent()
  await h.fire({ agent: first, source: 'startup', signal })
  await h.fire({ agent: agent(), source: 'clear' })
  assert.deepEqual(h.teamSets.map(call => call.enabled), [true, true])
  assert.strictEqual(h.teamSets[0].agent, first)
  assert.strictEqual(h.teamSets[0].signal, signal)
  assert.equal(h.teamEnabled, true)
  assert.equal(h.warnings.length, 0)
})

test('team default off overrides native default-on and skips when already off', async () => {
  const override = teamHarness({ teamDesired: 'off', nativeTeamDefault: true })
  await override.fire({ agent: agent(), source: 'startup' })
  assert.deepEqual(override.teamSets.map(call => call.enabled), [true, false])
  assert.equal(override.teamEnabled, false)

  const alreadyOff = teamHarness({ teamDesired: 'off' })
  await alreadyOff.fire({ agent: agent(), source: 'startup' })
  assert.deepEqual(alreadyOff.teamSets, [])
  assert.equal(alreadyOff.teamEnabled, false)
})

test('follow official leaves native team initialization untouched', async () => {
  const nativeOn = teamHarness({ nativeTeamDefault: true })
  await nativeOn.fire({ agent: agent(), source: 'startup' })
  assert.deepEqual(nativeOn.teamSets.map(call => call.enabled), [true])
  assert.equal(nativeOn.teamEnabled, true)

  const nativeOff = teamHarness({ nativeTeamDefault: false })
  await nativeOff.fire({ agent: agent(), source: 'startup' })
  assert.deepEqual(nativeOff.teamSets, [])
  assert.equal(nativeOff.teamEnabled, false)
})

test('team default on does not duplicate a native default-on write', async () => {
  const h = teamHarness({ teamDesired: 'on', nativeTeamDefault: true })
  await h.fire({ agent: agent(), source: 'startup' })
  assert.deepEqual(h.teamSets.map(call => call.enabled), [true])
  assert.equal(h.teamEnabled, true)
})

test('team default skips non-new, seeded, child, and unreadable sessions', async () => {
  const cases = [
    { agent: agent(), source: 'resume' },
    { agent: agent(), source: 'compact' },
    { agent: agent(), source: 'other' },
    { agent: agent() },
    { agent: { session: { header: { isSeeded: true } } }, source: 'startup' },
    { agent: { session: { header: { isSeeded: false, origin: 'subagent' } } }, source: 'startup' },
    { agent: { session: { header: { isSeeded: false, delegationDepth: 2 } } }, source: 'startup' },
    { agent: { session: { header: null } }, source: 'startup' },
  ]
  for (const payload of cases) {
    const h = teamHarness({ teamDesired: 'on' })
    await h.fire(payload)
    assert.deepEqual(h.teamSets, [])
  }
})

test('invalid team preference warns once and never writes', async () => {
  const h = teamHarness({ teamDesired: 'sometimes' })
  await h.fire({ agent: agent(), source: 'startup' })
  await h.fire({ agent: agent(), source: 'startup' })
  assert.deepEqual(h.teamSets, [])
  assert.equal(h.warnings.length, 1)
  assert.match(h.warnings[0], /defaultTeamMode/)

  const wrongType = teamHarness({ teamDesired: true })
  await wrongType.fire({ agent: agent(), source: 'startup' })
  assert.deepEqual(wrongType.teamSets, [])
  assert.equal(wrongType.warnings.length, 1)
})

test('team config read failures never break creation', async () => {
  const h = teamHarness({ teamDesired: 'on', teamConfigError: new Error('not ready') })
  await h.fire({ agent: agent(), source: 'startup' })
  await h.fire({ agent: agent(), source: 'startup' })
  assert.deepEqual(h.teamSets, [])
  assert.equal(h.warnings.length, 0)
})

test('team inspection and persistence failures warn once and never reject', async () => {
  const inspect = teamHarness({ teamDesired: 'on', teamInspectError: new Error('cannot read mode') })
  await inspect.fire({ agent: agent(), source: 'startup' })
  await inspect.fire({ agent: agent(), source: 'startup' })
  assert.deepEqual(inspect.teamSets, [])
  assert.equal(inspect.warnings.length, 1)
  assert.match(inspect.warnings[0], /could not inspect the session Agent Teams mode: cannot read mode/)

  const persist = teamHarness({ teamDesired: 'on', teamSetError: new Error('disk full') })
  await persist.fire({ agent: agent(), source: 'startup' })
  await persist.fire({ agent: agent(), source: 'startup' })
  assert.equal(persist.teamSets.length, 2)
  assert.equal(persist.warnings.length, 1)
  assert.match(persist.warnings[0], /could not apply the Agent Teams default \(disk full\)/)
})

test('missing Agent Teams service leaves the permission feature working', async () => {
  const h = harness({ withTeams: false, teamDesired: 'on' })
  assert.equal(h.teamOptions, undefined)
  await h.fire({ agent: agent(), source: 'startup' })
  assert.deepEqual(h.sets, ['auto-mode'])
  assert.deepEqual(h.teamSets, [])
  assert.equal(h.warnings.length, 0)
})

test('Config exposes three plugin-owned preferences with empty defaults', () => {
  const defaults = Config({})
  assert.equal(defaults.defaultPreset.get(), '')
  assert.equal(defaults.defaultTeamMode.get(), '')
  assert.equal(defaults.defaultReasoningEffort.get(), '')

  const configured = Config({ defaultPreset: 'auto-mode', defaultTeamMode: 'on', defaultReasoningEffort: 'high' })
  assert.equal(configured.defaultPreset.get(), 'auto-mode')
  assert.equal(configured.defaultTeamMode.get(), 'on')
  assert.equal(configured.defaultReasoningEffort.get(), 'high')
})

test('plugin metadata, bundle patch, client and locales are aligned', () => {
  const root = new URL('..', import.meta.url)
  const pkg = JSON.parse(fs.readFileSync(new URL('package.json', root), 'utf8'))
  assert.equal(pkg.name, 'dsh-permission-defaults')
  assert.equal(pkg.version, '0.3.0')
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml')
  assert.equal(pkg.dsh.client.platform, 'web')
  assert.equal(pkg.dsh.client.immediately, true)
  assert.ok(pkg.files.includes('lib/*.js'))

  const patch = fs.readFileSync(new URL('cordis.patch.yml', root), 'utf8')
  assert.match(patch, /id: permission-defaults/)
  assert.match(patch, /name: dsh-permission-defaults/)

  const client = fs.readFileSync(new URL('client.js', root), 'utf8')
  new vm.Script(client, { filename: 'client.js' })
  assert.match(client, /window\.__ModuleLoader__\.load/)
  assert.match(client, /id: 'dsh-permission-defaults'/)
  assert.match(client, /MODERN_SETTINGS_SLOT = 'settings\.general\.group\.display\.item'/)
  assert.match(client, /LEGACY_SETTINGS_SLOT = 'settings\.general\.item'/)
  assert.match(client, /name: MODERN_SETTINGS_SLOT/)
  assert.match(client, /name: LEGACY_SETTINGS_SLOT/)
  assert.match(client, /hideWhenGrouped\(PermissionRow\)/)
  assert.match(client, /hideWhenGrouped\(TeamDefaultRow\)/)
  assert.match(client, /groupedSettings\.set\(true\)/)
  assert.match(client, /groupedSettings\.set\(false\)/)
  assert.match(client, /priority: -1/)
  assert.match(client, /catalog\.options/)
  assert.match(client, /catalog\.defaultPreset/)
  assert.doesNotMatch(client, /permissionForm/)
  assert.doesNotMatch(client, /permission\.defaultPreset/)
  assert.doesNotMatch(client, /mutate\(/)
  assert.match(client, /TEAM_FIELD = 'defaultTeamMode'/)
  assert.match(client, /id: 'agent-team-default'/)
  assert.match(client, /order: 1/)
  assert.match(client, /team\.title/)
  assert.match(client, /team\.followOfficial/)
  assert.match(client, /team\.on/)
  assert.match(client, /team\.off/)
  assert.match(client, /ownForm\.set\(TEAM_FIELD, value\)/)
  assert.match(client, /ctx\.inject\(\['sessions'\]/)
  assert.match(client, /sessions\.refresh\(\)/)
  assert.match(client, /permission-defaults: new-session list projection sync/)
  assert.match(client, /const observedOn = new Set\(\)/)
  assert.match(client, /const healing = new Set\(\)/)
  assert.match(client, /observedOn\.has\(id\) && !healing\.has\(id\)/)
  assert.doesNotMatch(client, /setEnabled|team\/mode|defaultEnabled/)

  const host = fs.readFileSync(new URL('index.js', root), 'utf8')
  assert.match(host, /createReannouncementWatch/)
  assert.match(host, /possible host recomposition detected/)

  for (const lang of ['zh', 'en']) {
    const dict = JSON.parse(fs.readFileSync(new URL('locale/' + lang + '.json', root), 'utf8'))
    assert.equal(typeof dict.meta.title, 'string')
    assert.equal(typeof dict.meta.description, 'string')
  }
})
