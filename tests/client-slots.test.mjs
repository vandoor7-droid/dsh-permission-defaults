import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'

const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8')
const MODERN = 'settings.general.group.display.item'
const LEGACY = 'settings.general.item'
const tick = () => new Promise(resolve => setImmediate(resolve))

function loadClient() {
  let definition
  const window = { __ModuleLoader__: { load(value) { definition = value } } }
  vm.runInNewContext(source, { window }, { filename: 'client.js' })
  assert.equal(definition.id, 'dsh-permission-defaults')
  const React = {
    createElement(type, props, ...children) { return { type, props: props ?? {}, children } },
    useSyncExternalStore(_subscribe, getSnapshot) { return getSnapshot() },
    useState(initial) { return [typeof initial === 'function' ? initial() : initial, () => {}] },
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

function createStore(initial) {
  let snapshot = initial
  const listeners = new Set()
  return {
    getSnapshot() { return snapshot },
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    set(next) {
      if (Object.is(next, snapshot)) return
      snapshot = next
      for (const listener of [...listeners]) listener()
    },
  }
}

/** Minimal slot ledger: declarations appear and disappear on demand. */
function createHarness({ declaredAtMount = [] } = {}) {
  const declared = new Set(declaredAtMount)
  const injections = []
  const registrations = []
  const cleanups = []
  const calls = []
  const backing = createStore({ status: 'ready', value: { defaultPreset: '', defaultTeamMode: '' }, writable: true })
  const form = {
    getSnapshot: () => backing.getSnapshot(),
    subscribe: listener => backing.subscribe(listener),
    async set(field, value) {
      calls.push({ field, value })
      const current = backing.getSnapshot()
      backing.set({ ...current, value: { ...current.value, [field]: value } })
      return true
    },
  }

  const slots = {
    inject(name, callback) {
      const entry = { name, callback, active: null, closed: false }
      injections.push(entry)
      if (declared.has(name)) run(entry)
      return () => stop(entry)
    },
    register(options, component) {
      const registration = { options, component, active: true }
      registrations.push(registration)
      return () => { registration.active = false }
    },
  }
  function run(entry) {
    if (entry.closed || entry.active !== null) return
    const dispose = entry.callback()
    entry.active = typeof dispose === 'function' ? dispose : null
  }
  function stop(entry) {
    entry.closed = true
    const dispose = entry.active
    entry.active = null
    if (typeof dispose === 'function') dispose()
  }

  const ctx = {
    effect(fn) {
      const dispose = fn()
      if (typeof dispose === 'function') cleanups.push(dispose)
      return dispose
    },
    inject(deps, callback) {
      calls.push({ inject: Array.from(deps) })
      void callback
      return { dispose() {} }
    },
    configForms: { get(name) { calls.push({ configForm: name }); return form } },
    locale: { register() { return () => {} } },
    remote: {
      permissionPresets: { async catalog() { return { ok: true, value: { options: [], defaultPreset: '' } } } },
      $on() { return () => {} },
    },
    slots,
    logger: { warn() {} },
  }
  loadClient().apply(ctx)
  return {
    calls,
    form,
    async flush() { await tick(); await tick() },
    declare(name) {
      if (declared.has(name)) return
      declared.add(name)
      for (const entry of [...injections]) if (entry.name === name) run(entry)
    },
    undeclare(name) {
      if (!declared.has(name)) return
      declared.delete(name)
      for (const entry of [...injections]) if (entry.name === name && entry.active !== null) {
        const dispose = entry.active
        entry.active = null
        dispose()
      }
    },
    active(name) { return registrations.filter(r => r.active && (name === undefined || r.options.name === name)) },
    pending(name) { return injections.some(e => e.name === name && !e.closed && e.active === null) },
    async dispose() {
      for (const entry of [...injections]) stop(entry)
      for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
    },
  }
}

function renderNode(node) {
  if (node === null || node === undefined || typeof node === 'boolean') return null
  if (typeof node === 'string' || typeof node === 'number') return node
  if (Array.isArray(node)) return node.map(renderNode).filter(child => child !== null)
  if (node.type === 'Fragment') return (node.children ?? []).map(renderNode).filter(child => child !== null)
  if (typeof node.type === 'function') return renderNode(node.type(node.props ?? {}))
  return { type: node.type, props: node.props ?? {}, children: (node.children ?? []).map(renderNode).filter(child => child !== null) }
}

function renderRegistration(registration) {
  const props = { ...registration.options.inject(), t: key => key }
  return renderNode(registration.component(props))
}

function countRows(tree) {
  let count = 0
  const visit = node => {
    if (node === null || node === undefined || typeof node !== 'object') return
    if (Array.isArray(node)) { for (const child of node) visit(child); return }
    if (typeof node.props?.className === 'string' && /(^|\s)dsh-pd-row(\s|$)/.test(node.props.className)) count += 1
    for (const child of node.children ?? []) visit(child)
  }
  visit(tree)
  return count
}

function textOf(tree) {
  if (tree === null || tree === undefined) return ''
  if (typeof tree === 'string' || typeof tree === 'number') return String(tree)
  if (Array.isArray(tree)) return tree.map(textOf).join(' ')
  return (tree.children ?? []).map(textOf).join(' ')
}

/** Reproduce the official list-slot dedupe: priority ascending, then order, first id wins. */
function visibleListEntries(registrations) {
  const sorted = [...registrations].sort((a, b) => (a.options.priority ?? 0) - (b.options.priority ?? 0) || (a.options.order ?? 0) - (b.options.order ?? 0))
  const seen = new Set()
  return sorted.filter(registration => {
    const id = registration.options.id
    if (id === undefined) return true
    if (seen.has(id)) return false
    seen.add(id)
    return true
  })
}

test('legacy-only host registers both rows on settings.general.item and leaves the grouped slot pending', async () => {
  const h = createHarness()
  assert.equal(h.active().length, 0)
  assert.equal(h.pending(MODERN), true)
  assert.equal(h.pending(LEGACY), true)

  h.declare(LEGACY)
  const rows = h.active()
  assert.equal(rows.length, 2)
  assert.deepEqual(rows.map(r => r.options.name), [LEGACY, LEGACY])
  assert.deepEqual(rows.map(r => r.options.id), ['permission', 'agent-team-default'])
  assert.deepEqual(rows.map(r => r.options.order), [0, 1])
  assert.deepEqual(rows.map(r => r.options.priority), [-1, -1])
  assert.deepEqual(rows.map(r => r.options.locale), ['permission-defaults', 'permission-defaults'])
  assert.equal(h.active(MODERN).length, 0)
  assert.equal(h.pending(MODERN), true)
  await h.dispose()
})

test('legacy rows render the real permission and team components while the grouped slot is absent', async () => {
  const h = createHarness()
  h.declare(LEGACY)
  await h.flush()
  const [permission, team] = h.active()

  const legacyProps = permission.options.inject()
  assert.equal(typeof legacyProps.ownForm.subscribe, 'function')
  assert.equal(typeof legacyProps.ownForm.getSnapshot, 'function')
  assert.equal(typeof legacyProps.ownForm.set, 'function')
  assert.equal(typeof legacyProps.catalog.subscribe, 'function')
  assert.equal(typeof legacyProps.refreshCatalog, 'function')
  assert.equal(legacyProps.groupedSettings.getSnapshot(), false)

  const permissionTree = renderRegistration(permission)
  assert.equal(countRows(permissionTree), 1)
  assert.match(textOf(permissionTree), /title/)
  assert.match(JSON.stringify(permissionTree), /dsh-pd-selector/)

  const teamTree = renderRegistration(team)
  assert.equal(countRows(teamTree), 1)
  assert.match(textOf(teamTree), /team\.title/)
  assert.match(JSON.stringify(teamTree), /dsh-pd-selector/)
  await h.dispose()
})

test('legacy permission row shadows the shipped priority-0 row with the same id under the list-slot rules', async () => {
  const h = createHarness()
  h.declare(LEGACY)
  const legacy = h.active(LEGACY)
  const shipped = { active: true, options: { name: LEGACY, id: 'permission', order: -20 } }
  const selected = visibleListEntries([...legacy, shipped])
  assert.equal(selected.filter(r => r.options.id === 'permission').length, 1)
  assert.equal(selected.find(r => r.options.id === 'permission'), legacy[0])
  assert.equal(legacy[0].options.priority, -1)

  const teamRow = legacy.find(r => r.options.id === 'agent-team-default')
  assert.ok(teamRow)
  assert.equal(teamRow.options.priority, -1)
  await h.dispose()
})

test('host with both slots renders exactly one set: grouped rows win and legacy wrappers return null', async () => {
  const h = createHarness({ declaredAtMount: [LEGACY, MODERN] })
  assert.equal(h.active(MODERN).length, 2)
  assert.equal(h.active(LEGACY).length, 2)
  assert.equal(h.pending(MODERN), false)

  const modernRows = h.active(MODERN).map(renderRegistration)
  const legacyRows = h.active(LEGACY).map(renderRegistration)
  assert.equal(modernRows.reduce((n, tree) => n + countRows(tree), 0), 2)
  assert.deepEqual(legacyRows, [null, null])
  assert.equal(legacyRows.reduce((n, tree) => n + countRows(tree), 0), 0)

  const grouped = h.active(LEGACY)[0].options.inject().groupedSettings
  assert.equal(grouped.getSnapshot(), true)
  await h.dispose()
})

test('grouped slot declared after the legacy slot hides already-rendered legacy rows without duplicate output', async () => {
  const h = createHarness()
  h.declare(LEGACY)
  await h.flush()
  const before = h.active(LEGACY).map(renderRegistration)
  assert.equal(before.reduce((n, tree) => n + countRows(tree), 0), 2)

  h.declare(MODERN)
  const grouped = h.active(LEGACY)[0].options.inject().groupedSettings
  assert.equal(grouped.getSnapshot(), true)
  assert.equal(h.active(MODERN).length, 2)
  assert.equal(h.active(MODERN).map(renderRegistration).reduce((n, tree) => n + countRows(tree), 0), 2)
  assert.deepEqual(h.active(LEGACY).map(renderRegistration), [null, null])
  await h.dispose()
})

test('losing the grouped declaration restores the legacy fallback and re-declaring hides it again', async () => {
  const h = createHarness()
  h.declare(LEGACY)
  h.declare(MODERN)
  const grouped = h.active(LEGACY)[0].options.inject().groupedSettings
  assert.equal(grouped.getSnapshot(), true)
  assert.equal(h.active(MODERN).length, 2)

  h.undeclare(MODERN)
  assert.equal(grouped.getSnapshot(), false)
  assert.equal(h.active(MODERN).length, 0)
  assert.equal(h.active(LEGACY).map(renderRegistration).reduce((n, tree) => n + countRows(tree), 0), 2)

  h.declare(MODERN)
  assert.equal(grouped.getSnapshot(), true)
  assert.equal(h.active(MODERN).length, 2)
  assert.equal(h.active(LEGACY).map(renderRegistration).reduce((n, tree) => n + countRows(tree), 0), 0)
  await h.dispose()
})

test('modern rows keep their original inject face while legacy rows also receive the grouped-slot store', async () => {
  const h = createHarness({ declaredAtMount: [LEGACY, MODERN] })
  const modernPermission = h.active(MODERN).find(r => r.options.id === 'permission')
  const modernTeam = h.active(MODERN).find(r => r.options.id === 'agent-team-default')
  const legacyPermission = h.active(LEGACY).find(r => r.options.id === 'permission')
  const legacyTeam = h.active(LEGACY).find(r => r.options.id === 'agent-team-default')

  assert.equal(modernPermission.options.priority, -1)
  assert.equal(Object.hasOwn(modernPermission.options.inject(), 'groupedSettings'), false)
  assert.equal(Object.hasOwn(modernTeam.options.inject(), 'groupedSettings'), false)
  assert.equal(Object.hasOwn(legacyPermission.options.inject(), 'groupedSettings'), true)
  assert.equal(Object.hasOwn(legacyTeam.options.inject(), 'groupedSettings'), true)

  await legacyPermission.options.inject().ownForm.set('defaultPreset', 'auto')
  await legacyTeam.options.inject().ownForm.set('defaultTeamMode', 'on')
  assert.deepEqual(h.calls.filter(c => c.field !== undefined), [
    { field: 'defaultPreset', value: 'auto' },
    { field: 'defaultTeamMode', value: 'on' },
  ])
  assert.deepEqual(h.form.getSnapshot().value, { defaultPreset: 'auto', defaultTeamMode: 'on' })
  await h.dispose()
})

test('plugin dispose retires both slot registrations and pending waits', async () => {
  const h = createHarness()
  h.declare(LEGACY)
  h.declare(MODERN)
  assert.equal(h.active().length, 4)
  await h.dispose()
  assert.equal(h.active().length, 0)
})
