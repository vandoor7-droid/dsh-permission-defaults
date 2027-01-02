import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'

const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8')

function loadClient() {
  let definition
  const window = { __ModuleLoader__: { load(value) { definition = value } } }
  vm.runInNewContext(source, { window }, { filename: 'client.js' })
  assert.equal(definition.id, 'dsh-permission-defaults')
  const React = {
    createElement() { return null },
    useSyncExternalStore() { return undefined },
    useState() { return [undefined, () => {}] },
    useEffect() {},
    Fragment: 'Fragment',
  }
  const primitives = {
    Menu() { return null },
    RiskConfirmation() { return null },
    IconChevronDownOutlineRegular() { return null },
  }
  return definition.factory((name) => {
    if (name === 'react') return React
    if (name === '@deepseek-ai/dsh-client-ui-primitives') return primitives
    throw new Error('unexpected client dependency: ' + name)
  })
}

function createListStore(initial) {
  let snapshot = initial
  const listeners = new Set()
  return {
    getSnapshot() { return snapshot },
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    set(next) {
      snapshot = next
      for (const listener of [...listeners]) listener()
    },
    listenerCount() { return listeners.size },
  }
}

const rootRow = id => ({ id, displayTitle: id })
const list = (ids, phase = 'ready', projectionsBySession = {}) => ({
  ids,
  byId: Object.fromEntries(ids.map(id => [id, rootRow(id)])),
  phase,
  projectionsBySession,
})
const tick = () => new Promise(resolve => setImmediate(resolve))

function createHarness({ initial, refresh, withSessions = true }) {
  const store = createListStore(initial)
  const refreshCalls = []
  const sessions = {
    list: store,
    refresh() {
      refreshCalls.push(store.getSnapshot())
      return refresh === undefined ? Promise.resolve() : refresh({ store, call: refreshCalls.length })
    },
  }
  const cleanups = []
  let sessionInjections = 0
  const ctx = {
    effect(fn) {
      const dispose = fn()
      if (typeof dispose === 'function') cleanups.push(dispose)
      return dispose
    },
    inject(deps, callback) {
      if (Array.from(deps).includes('modelDirectories')) return { dispose() {} }
      assert.deepEqual(Array.from(deps), ['sessions'])
      if (!withSessions) return { dispose() {} }
      sessionInjections += 1
      const scope = {
        sessions,
        effect(fn) {
          const dispose = fn()
          if (typeof dispose === 'function') cleanups.push(dispose)
          return dispose
        },
      }
      callback(scope)
      return { dispose() {} }
    },
    locale: { register() { return () => {} } },
    remote: {
      permissionPresets: {
        async catalog() { return { ok: true, value: { options: [], defaultPreset: '' } } },
      },
      $on() { return () => {} },
    },
    configForms: {
      get() {
        return {
          subscribe() { return () => {} },
          getSnapshot() {
            return { status: 'ready', value: { defaultPreset: '', defaultTeamMode: '' }, writable: true }
          },
          async set() { return true },
        }
      },
    },
    slots: {
      inject(_name, callback) { return callback() },
      register() { return () => {} },
    },
    logger: { warn() {} },
  }
  loadClient().apply(ctx)
  return {
    store,
    refreshCalls,
    get sessionInjections() { return sessionInjections },
    async dispose() {
      for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
    },
  }
}

/** Simulate the Host list refresh carrying the saved live agentTeam projection. */
async function refreshWithTeam({ store }) {
  const snapshot = store.getSnapshot()
  const projections = { ...snapshot.projectionsBySession }
  for (const id of snapshot.ids) {
    const previous = projections[id]?.values ?? {}
    projections[id] = { values: { ...previous, agentTeam: { enabled: true, tasks: [] } }, state: 'ready', error: null }
  }
  store.set({ ...snapshot, projectionsBySession: projections })
}

test('pending-to-ready history is primed without refresh; a later new root refreshes once', async () => {
  const h = createHarness({ initial: list([], 'pending'), refresh: refreshWithTeam })
  assert.equal(h.sessionInjections, 1)
  let notifications = 0
  h.store.subscribe(() => { notifications += 1 })

  h.store.set(list(['old']))
  await tick()
  assert.equal(h.refreshCalls.length, 0)
  assert.equal(h.store.getSnapshot().projectionsBySession.new, undefined)

  h.store.set(list(['old', 'new']))
  await tick()
  assert.equal(h.refreshCalls.length, 1)
  assert.equal(h.store.getSnapshot().projectionsBySession.new.values.agentTeam.enabled, true)
  assert.ok(notifications > 0)
})

test('already-ready history is baseline and multiple new roots share one refresh', async () => {
  const h = createHarness({ initial: list(['old']), refresh: refreshWithTeam })
  assert.equal(h.refreshCalls.length, 0)

  h.store.set(list(['old', 'new-a', 'new-b']))
  await tick()
  assert.equal(h.refreshCalls.length, 1)
  const snapshot = h.store.getSnapshot()
  assert.equal(snapshot.projectionsBySession['new-a'].values.agentTeam.enabled, true)
  assert.equal(snapshot.projectionsBySession['new-b'].values.agentTeam.enabled, true)
})

test('new subagents, side threads, children, and rowless ids do not trigger refresh', async () => {
  const h = createHarness({ initial: list(['old']), refresh: refreshWithTeam })
  const snapshot = {
    ids: ['old', 'child', 'side', 'addressed'],
    byId: {
      old: rootRow('old'),
      child: { ...rootRow('child'), origin: 'subagent', parentId: 'old' },
      side: { ...rootRow('side'), origin: 'side', parentId: 'old' },
      addressed: { ...rootRow('addressed'), parentId: 'old' },
    },
    phase: 'ready',
    projectionsBySession: {},
  }
  h.store.set(snapshot)
  await tick()
  assert.equal(h.refreshCalls.length, 0)
})

test('new roots during an in-flight refresh coalesce into one bounded follow-up', async () => {
  const pending = []
  const refresh = ({ store }) => new Promise((resolve, reject) => {
    pending.push({ store, resolve, reject })
  })
  const h = createHarness({ initial: list(['old']), refresh })
  h.store.set(list(['old', 'a']))
  await tick()
  assert.equal(h.refreshCalls.length, 1)

  h.store.set(list(['old', 'a', 'b']))
  await tick()
  assert.equal(h.refreshCalls.length, 1)

  const finish = async (entry) => {
    await refreshWithTeam({ store: entry.store })
    entry.resolve()
    await tick()
  }
  await finish(pending[0])
  assert.equal(h.refreshCalls.length, 2)
  await finish(pending[1])
  assert.equal(h.refreshCalls.length, 2)

  h.store.set(list(['old', 'a', 'b', 'c']))
  await tick()
  assert.equal(h.refreshCalls.length, 3)
  await finish(pending[2])
  assert.equal(h.refreshCalls.length, 3)
})

test('a stale refresh without the saved projection gets one confirmation refresh', async () => {
  const h = createHarness({
    initial: list(['old']),
    async refresh({ store, call }) {
      if (call === 2) await refreshWithTeam({ store })
    },
  })
  h.store.set(list(['old', 'new']))
  await tick()
  await tick()
  assert.equal(h.refreshCalls.length, 2)
  assert.equal(h.store.getSnapshot().projectionsBySession.new.values.agentTeam.enabled, true)
})

test('refresh failures are swallowed and bounded to one follow-up per wave', async () => {
  const h = createHarness({
    initial: list(['old']),
    async refresh() { throw new Error('offline') },
  })
  h.store.set(list(['old', 'new']))
  await tick()
  await tick()
  assert.equal(h.refreshCalls.length, 2)

  h.store.set(list(['old', 'new', 'later']))
  await tick()
  await tick()
  assert.equal(h.refreshCalls.length, 4)
})

test('dispose cancels the subscription and suppresses an in-flight follow-up', async () => {
  let resolveRefresh
  const h = createHarness({
    initial: list(['old']),
    refresh() { return new Promise(resolve => { resolveRefresh = resolve }) },
  })
  h.store.set(list(['old', 'new']))
  await tick()
  assert.equal(h.refreshCalls.length, 1)
  await h.dispose()
  assert.equal(h.store.listenerCount(), 0)
  resolveRefresh()
  await tick()
  assert.equal(h.refreshCalls.length, 1)
  h.store.set(list(['old', 'new', 'after']))
  await tick()
  assert.equal(h.refreshCalls.length, 1)
})

test('missing sessions service is optional and leaves settings registration intact', async () => {
  const h = createHarness({ initial: list(['old']), withSessions: false, refresh: refreshWithTeam })
  assert.equal(h.sessionInjections, 0)
  h.store.set(list(['old', 'new']))
  await tick()
  assert.equal(h.refreshCalls.length, 0)
  await h.dispose()
})
const projectionOn = { values: { agentTeam: { enabled: true, tasks: [] } }, state: 'ready', error: null }
const projectionOff = { values: { agentTeam: { enabled: false, tasks: [] } }, state: 'ready', error: null }

test('a previously-on root whose projection vanishes is healed once and re-armed after it returns', async () => {
  const restore = async ({ store }) => {
    const snapshot = store.getSnapshot()
    store.set({ ...snapshot, projectionsBySession: { ...snapshot.projectionsBySession, old: projectionOn } })
  }
  const h = createHarness({ initial: list(['old'], 'ready', { old: projectionOn }), refresh: restore })

  // Simulate a reconnect clearing the list snapshot's projections.
  h.store.set(list(['old'], 'ready', {}))
  await tick(); await tick(); await tick(); await tick()
  assert.equal(h.refreshCalls.length, 1)
  assert.equal(h.store.getSnapshot().projectionsBySession.old.values.agentTeam.enabled, true)

  // Once the value is back, another disappearance starts a new bounded heal.
  h.store.set(list(['old'], 'ready', {}))
  await tick(); await tick(); await tick(); await tick()
  assert.equal(h.refreshCalls.length, 2)
  assert.equal(h.store.getSnapshot().projectionsBySession.old.values.agentTeam.enabled, true)
})

test('an explicit off is authoritative: never refreshed, and a later gap is not a regression', async () => {
  const h = createHarness({ initial: list(['old'], 'ready', { old: projectionOn }), refresh: refreshWithTeam })
  h.store.set(list(['old'], 'ready', { old: projectionOff }))
  await tick(); await tick()
  assert.equal(h.refreshCalls.length, 0)

  h.store.set(list(['old'], 'ready', {}))
  await tick(); await tick(); await tick()
  assert.equal(h.refreshCalls.length, 0)
})

test('roots never observed on are not healed when their projection is missing', async () => {
  const h = createHarness({ initial: list(['quiet', 'other']), refresh: refreshWithTeam })
  h.store.set(list(['quiet', 'other'], 'ready', {
    quiet: projectionOff,
    other: { values: {}, state: 'ready', error: null },
  }))
  await tick(); await tick()
  assert.equal(h.refreshCalls.length, 0)

  h.store.set(list(['quiet', 'other'], 'ready', {}))
  await tick(); await tick(); await tick()
  assert.equal(h.refreshCalls.length, 0)
})

test('a persistent missing projection costs one pull plus one confirmation and then stays quiet', async () => {
  const h = createHarness({ initial: list(['old'], 'ready', { old: projectionOn }) })
  h.store.set(list(['old'], 'ready', {}))
  await tick(); await tick(); await tick(); await tick(); await tick()
  assert.equal(h.refreshCalls.length, 2)

  h.store.set(list(['old'], 'ready', {}))
  await tick(); await tick(); await tick()
  assert.equal(h.refreshCalls.length, 2)

  // The value comes back without our help (e.g. a fresh Host baseline).
  h.store.set(list(['old'], 'ready', { old: projectionOn }))
  await tick(); await tick()
  assert.equal(h.refreshCalls.length, 2)

  // It may then go missing again and earn one new bounded wave.
  h.store.set(list(['old'], 'ready', {}))
  await tick(); await tick(); await tick(); await tick(); await tick()
  assert.equal(h.refreshCalls.length, 4)
})

test('a previously-on root that turns into a non-root row is not healed', async () => {
  const variants = [
    { ...rootRow('old'), origin: 'subagent', parentId: 'parent' },
    { ...rootRow('old'), origin: 'side', parentId: 'parent' },
    { ...rootRow('old'), parentId: 'parent' },
  ]
  for (const row of variants) {
    const h = createHarness({ initial: list(['old'], 'ready', { old: projectionOn }), refresh: refreshWithTeam })
    h.store.set({ ids: ['old'], byId: { old: row }, phase: 'ready', projectionsBySession: {} })
    await tick(); await tick()
    assert.equal(h.refreshCalls.length, 0)
  }
})
