import test from 'node:test'
import assert from 'node:assert/strict'
import { apply } from '../index.js'
import {
  createReannouncementWatch,
  REANNOUNCE_WINDOW_MS,
  REANNOUNCE_THRESHOLD,
  REANNOUNCE_MAX_SESSIONS,
} from '../lib/reannounce.js'

// --- observation-only watch ------------------------------------------------

test('watch: defaults and one report per continuous storm, re-armed after the window drains', () => {
  assert.equal(REANNOUNCE_WINDOW_MS, 10 * 60 * 1000)
  assert.equal(REANNOUNCE_THRESHOLD, 3)
  assert.equal(REANNOUNCE_MAX_SESSIONS, 256)

  let t = 0
  const storms = []
  const watch = createReannouncementWatch({ now: () => t, onStorm: event => storms.push(event) })
  watch.observe('s')
  t += 60_000
  watch.observe('s')
  assert.equal(storms.length, 0)
  t += 60_000
  const third = watch.observe('s')
  assert.equal(third.reported, true)
  assert.equal(storms.length, 1)
  assert.equal(storms[0].sessionId, 's')
  assert.equal(storms[0].count, 3)
  assert.equal(storms[0].threshold, REANNOUNCE_THRESHOLD)
  assert.equal(storms[0].windowMs, REANNOUNCE_WINDOW_MS)

  for (let i = 0; i < 15; i += 1) {
    t += 60_000
    const result = watch.observe('s')
    assert.equal(result.reported, false)
  }
  assert.equal(storms.length, 1)

  // Quiet for longer than the window: the next announcement starts a new episode.
  t += REANNOUNCE_WINDOW_MS + 60_000
  assert.equal(watch.observe('s').count, 1)
  assert.equal(storms.length, 1)
  t += 60_000
  watch.observe('s')
  t += 60_000
  watch.observe('s')
  assert.equal(storms.length, 2)
  assert.equal(storms[1].count, 3)
})

test('watch: sparse announcements outside the window never accumulate', () => {
  let t = 0
  const storms = []
  const watch = createReannouncementWatch({ now: () => t, onStorm: event => storms.push(event) })
  for (let i = 0; i < 6; i += 1) {
    t = i * (REANNOUNCE_WINDOW_MS + 1)
    assert.equal(watch.observe('s').count, 1)
  }
  assert.equal(storms.length, 0)
})

test('watch: invalid ids and clock failures are ignored', () => {
  const watch = createReannouncementWatch({ now: () => 0 })
  for (const id of ['', null, undefined, 42, {}, []]) assert.equal(watch.observe(id), null)
  assert.equal(watch.size, 0)

  const brokenClock = createReannouncementWatch({ now: () => { throw new Error('clock') } })
  assert.equal(brokenClock.observe('s'), null)
  assert.equal(brokenClock.size, 0)

  const nanClock = createReannouncementWatch({ now: () => Number.NaN })
  assert.equal(nanClock.observe('s'), null)
})

test('watch: tracked sessions are bounded and the oldest entry is evicted', () => {
  let t = 0
  const storms = []
  const watch = createReannouncementWatch({ maxSessions: 2, now: () => t, onStorm: event => storms.push(event) })
  watch.observe('a')
  watch.observe('b')
  watch.observe('c')
  assert.equal(watch.size, 2)

  t += 1
  watch.observe('c')
  t += 1
  watch.observe('c')
  assert.equal(storms.length, 1)
  assert.equal(storms[0].sessionId, 'c')

  watch.observe('d')
  watch.observe('e')
  assert.equal(watch.size, 2)
  watch.dispose()
  assert.equal(watch.size, 0)
})

test('watch: a throwing onStorm callback is contained', () => {
  let t = 0
  const watch = createReannouncementWatch({
    now: () => t,
    onStorm() { throw new Error('logger down') },
  })
  watch.observe('s')
  t += 1
  watch.observe('s')
  t += 1
  assert.equal(watch.observe('s').reported, true)
  t += 1
  assert.equal(watch.observe('s').reported, false)
})

// --- storm convergence through the real Host entry -------------------------

function createStormWorld(options = {}) {
  const opts = {
    desired: 'auto',
    names: ['workspace-write', 'danger-full-access', 'auto', 'auto-mode'],
    teamDesired: '',
    officialReset: false,
    loggerThrows: false,
    initialPreset: 'workspace-write',
    initialTeam: false,
    ...options,
  }
  const world = { preset: opts.initialPreset, team: opts.initialTeam === true, sets: [], teamSets: [], warnings: [], hooks: [] }
  const permissionPresets = {
    names: opts.names,
    current() { return world.preset },
    set(_session, name) {
      world.sets.push(name)
      world.preset = name
    },
  }
  const agentTeams = {
    isEnabled() { return world.team === true },
    async setEnabled(_agent, enabled) {
      world.teamSets.push(enabled)
      world.team = enabled === true
    },
  }
  const register = (owner, event, fn, listenerOptions = {}) => {
    assert.equal(event, 'agent/created')
    const hook = { owner, fn, options: listenerOptions }
    if (listenerOptions.prepend) world.hooks.unshift(hook)
    else world.hooks.push(hook)
    return () => {
      const index = world.hooks.indexOf(hook)
      if (index >= 0) world.hooks.splice(index, 1)
      return index >= 0
    }
  }
  const ctx = {
    effect(fn) {
      const dispose = fn()
      return dispose
    },
    on(event, fn, listenerOptions) { return register('permission', event, fn, listenerOptions) },
    inject(deps, callback) {
      assert.deepEqual(Array.from(deps), ['agentTeams'])
      const scope = {
        agentTeams,
        on(event, fn, listenerOptions) { return register('team', event, fn, listenerOptions) },
        effect(fn) { return fn() },
      }
      callback(scope)
      return { dispose() {} }
    },
    logger: {
      warn(message) {
        if (opts.loggerThrows) throw new Error('logger down')
        world.warnings.push(String(message))
      },
    },
    permissionPresets,
  }
  apply(ctx, {
    defaultPreset: { get: () => opts.desired },
    defaultTeamMode: { get: () => opts.teamDesired },
  })
  return {
    world,
    async fire({ agent, source }) {
      if (opts.officialReset) world.preset = 'danger-full-access'
      for (const hook of [...world.hooks]) {
        if (!world.hooks.includes(hook)) continue
        const result = await hook.fn({ agent, source })
        if (result !== undefined && result !== null && result !== false) break
      }
    },
  }
}

const sessionAgent = id => ({ session: { id, header: { isSeeded: false } } })

test('storm: a reset preset is re-asserted on every re-announcement and the storm is reported once', async () => {
  const h = createStormWorld({ officialReset: true, desired: 'auto' })
  const root = sessionAgent('root-1')
  for (let i = 1; i <= 5; i += 1) {
    await h.fire({ agent: root, source: 'startup' })
    assert.equal(h.world.warnings.length, i < 3 ? 0 : 1)
    assert.equal(h.world.preset, 'auto')
  }
  assert.deepEqual(h.world.sets, ['auto', 'auto', 'auto', 'auto', 'auto'])
  assert.equal(h.world.warnings.length, 1)
  assert.match(h.world.warnings[0], /possible host recomposition detected/)
  assert.match(h.world.warnings[0], /root session "root-1"/)
  assert.match(h.world.warnings[0], /announced 3 times within 600000 ms/)
  assert.deepEqual(h.world.teamSets, [])
})

test('storm: an already-matching preset is never rewritten, yet the repetition is still reported', async () => {
  const h = createStormWorld({ desired: 'auto', initialPreset: 'auto' })
  const root = sessionAgent('root-2')
  await h.fire({ agent: root, source: 'startup' })
  await h.fire({ agent: root, source: 'startup' })
  assert.equal(h.world.warnings.length, 0)
  await h.fire({ agent: root, source: 'startup' })
  await h.fire({ agent: root, source: 'startup' })
  assert.deepEqual(h.world.sets, [])
  assert.equal(h.world.preset, 'auto')
  assert.equal(h.world.warnings.length, 1)
})

test('storm: team default is written once, never disabled, and preset plus team converge together', async () => {
  const h = createStormWorld({ officialReset: true, desired: 'auto', teamDesired: 'on', initialTeam: false })
  const root = sessionAgent('root-team')
  for (let i = 0; i < 5; i += 1) await h.fire({ agent: root, source: 'startup' })
  assert.deepEqual(h.world.sets, ['auto', 'auto', 'auto', 'auto', 'auto'])
  assert.deepEqual(h.world.teamSets, [true])
  assert.ok(h.world.teamSets.every(enabled => enabled === true))
  assert.equal(h.world.team, true)
  assert.equal(h.world.preset, 'auto')
  assert.equal(h.world.warnings.length, 1)
})

test('storm: non-eligible announcements and distinct fresh sessions are not counted', async () => {
  const cases = [
    { desired: '', source: 'resume', agent: sessionAgent('same') },
    { desired: '', source: 'compact', agent: sessionAgent('same') },
    { desired: '', source: 'other', agent: sessionAgent('same') },
    { desired: '', source: 'startup', agent: { session: { id: 'same', header: { isSeeded: true } } } },
    { desired: '', source: 'startup', agent: { session: { id: 'same', header: { isSeeded: false, origin: 'subagent' } } } },
    { desired: '', source: 'startup', agent: { session: { id: 'same', header: { isSeeded: false, delegationDepth: 2 } } } },
    { desired: '', source: 'startup', agent: { session: { id: 'same', header: null } } },
    { desired: '', source: 'startup', agent: { session: { header: { isSeeded: false } } } },
  ]
  for (const entry of cases) {
    const h = createStormWorld({ desired: entry.desired })
    for (let i = 0; i < 4; i += 1) await h.fire({ agent: entry.agent, source: entry.source })
    assert.deepEqual(h.world.warnings, [])
    assert.deepEqual(h.world.sets, [])
  }

  const distinct = createStormWorld({ desired: 'auto', initialPreset: 'auto' })
  for (const id of ['fresh-a', 'fresh-b', 'fresh-c', 'fresh-d']) {
    await distinct.fire({ agent: sessionAgent(id), source: 'startup' })
  }
  assert.deepEqual(distinct.world.warnings, [])
})

test('storm: a throwing logger never blocks the default from being applied', async () => {
  const h = createStormWorld({ officialReset: true, loggerThrows: true, desired: 'auto', teamDesired: 'on' })
  const root = sessionAgent('root-log')
  for (let i = 0; i < 3; i += 1) await h.fire({ agent: root, source: 'startup' })
  assert.equal(h.world.preset, 'auto')
  assert.equal(h.world.team, true)
  assert.equal(h.world.sets.length, 3)
  assert.deepEqual(h.world.teamSets, [true])
  assert.deepEqual(h.world.warnings, [])
})
