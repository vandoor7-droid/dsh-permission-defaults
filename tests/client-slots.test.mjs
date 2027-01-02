import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'

const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8')
const MODERN = 'settings.general.group.display.item'
const LEGACY = 'settings.general.item'
const tick = () => new Promise(resolve => setImmediate(resolve))

function loadClient({ confirmingOverride = null } = {}) {
  let definition
  const window = { __ModuleLoader__: { load(value) { definition = value } } }
  vm.runInNewContext(source, { window }, { filename: 'client.js' })
  assert.equal(definition.id, 'dsh-permission-defaults')
  const React = {
    createElement(type, props, ...children) { return { type, props: props ?? {}, children } },
    useSyncExternalStore(_subscribe, getSnapshot) { return getSnapshot() },
    useState(initial) { return [initial === null ? confirmingOverride : typeof initial === 'function' ? initial() : initial, () => {}] },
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
function createHarness({ declaredAtMount = [], catalogOptions = [], confirmingOverride = null, catalogRequest = null } = {}) {
  const declared = new Set(declaredAtMount)
  const injections = []
  const registrations = []
  const cleanups = []
  const calls = []
  const remoteEvents = new Map()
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
    locale: { register(_ns, dictionaries) { calls.push({ dictionaries }); return () => {} } },
    remote: {
      permissionPresets: {
        async catalog() {
          return catalogRequest !== null
            ? catalogRequest()
            : { ok: true, value: { options: catalogOptions, defaultPreset: '' } }
        },
      },
      $on(event, listener) {
        let listeners = remoteEvents.get(event)
        if (listeners === undefined) remoteEvents.set(event, listeners = new Set())
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
    },
    slots,
    logger: { warn() {} },
  }
  loadClient({ confirmingOverride }).apply(ctx)
  return {
    calls,
    form,
    emitCatalogChanged() {
      for (const listener of remoteEvents.get('permission-presets/catalog-changed') ?? []) listener()
    },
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

test('legacy-only host registers all three rows on settings.general.item and leaves the grouped slot pending', async () => {
  const h = createHarness()
  assert.equal(h.active().length, 0)
  assert.equal(h.pending(MODERN), true)
  assert.equal(h.pending(LEGACY), true)

  h.declare(LEGACY)
  const rows = h.active()
  assert.equal(rows.length, 3)
  assert.deepEqual(rows.map(r => r.options.name), [LEGACY, LEGACY, LEGACY])
  assert.deepEqual(rows.map(r => r.options.id), ['permission', 'agent-team-default', 'model-effort-default'])
  assert.deepEqual(rows.map(r => r.options.order), [0, 1, 2])
  assert.deepEqual(rows.map(r => r.options.priority), [-1, -1, -1])
  assert.deepEqual(rows.map(r => r.options.locale), ['permission-defaults', 'permission-defaults', 'permission-defaults'])
  assert.equal(h.active(MODERN).length, 0)
  assert.equal(h.pending(MODERN), true)
  await h.dispose()
})

test('legacy rows render the real permission and team components while the grouped slot is absent', async () => {
  const h = createHarness()
  h.declare(LEGACY)
  await h.flush()
  const [permission, team, effort] = h.active()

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
  const effortTree = renderRegistration(effort)
  assert.equal(countRows(effortTree), 1)
  assert.match(textOf(effortTree), /effort\.title/)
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
  assert.equal(h.active(MODERN).length, 3)
  assert.equal(h.active(LEGACY).length, 3)
  assert.equal(h.pending(MODERN), false)

  const modernRows = h.active(MODERN).map(renderRegistration)
  const legacyRows = h.active(LEGACY).map(renderRegistration)
  assert.equal(modernRows.reduce((n, tree) => n + countRows(tree), 0), 3)
  assert.deepEqual(legacyRows, [null, null, null])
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
  assert.equal(before.reduce((n, tree) => n + countRows(tree), 0), 3)

  h.declare(MODERN)
  const grouped = h.active(LEGACY)[0].options.inject().groupedSettings
  assert.equal(grouped.getSnapshot(), true)
  assert.equal(h.active(MODERN).length, 3)
  assert.equal(h.active(MODERN).map(renderRegistration).reduce((n, tree) => n + countRows(tree), 0), 3)
  assert.deepEqual(h.active(LEGACY).map(renderRegistration), [null, null, null])
  await h.dispose()
})

test('losing the grouped declaration restores the legacy fallback and re-declaring hides it again', async () => {
  const h = createHarness()
  h.declare(LEGACY)
  h.declare(MODERN)
  const grouped = h.active(LEGACY)[0].options.inject().groupedSettings
  assert.equal(grouped.getSnapshot(), true)
  assert.equal(h.active(MODERN).length, 3)

  h.undeclare(MODERN)
  assert.equal(grouped.getSnapshot(), false)
  assert.equal(h.active(MODERN).length, 0)
  assert.equal(h.active(LEGACY).map(renderRegistration).reduce((n, tree) => n + countRows(tree), 0), 3)

  h.declare(MODERN)
  assert.equal(grouped.getSnapshot(), true)
  assert.equal(h.active(MODERN).length, 3)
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
  assert.equal(h.active().length, 6)
  await h.dispose()
  assert.equal(h.active().length, 0)
})

function componentProps(registration, componentName) {
  const tree = registration.component({ ...registration.options.inject(), t: key => key })
  const visit = node => {
    if (node === null || typeof node !== 'object') return undefined
    if (node.type?.name === componentName) return node.props
    for (const child of node.children ?? []) {
      const found = visit(child)
      if (found !== undefined) return found
    }
    return undefined
  }
  const props = visit(tree)
  assert.ok(props, `${componentName} exists in PermissionRow`)
  return props
}

test('a required-confirmation unknown mode is disabled and guarded against direct selection; normal plugin modes stay selectable', async () => {
  const h = createHarness({ declaredAtMount: [MODERN], catalogOptions: [
    { value: 'auto', name: 'Auto', requiresConfirmation: true },
    { value: 'danger-full-access', name: 'Full access', requiresConfirmation: true },
    { value: 'third-party', name: 'Third-party preset' },
    { value: 'future-risk', name: 'Potential future mode', requiresConfirmation: true },
  ] })
  await h.flush()
  const row = h.active(MODERN).find(r => r.options.id === 'permission')
  const menu = componentProps(row, 'Menu')
  const offered = id => menu.items.find(item => item.id === id)
  assert.equal(offered('future-risk').disabled, true)
  assert.equal(offered('future-risk').disabledReason, 'preset.confirmationUnavailable')
  assert.notEqual(offered('third-party').disabled, true)
  assert.notEqual(offered('auto').disabled, true)
  assert.notEqual(offered('danger-full-access').disabled, true)
  menu.onSelect('future-risk')
  menu.onSelect('stale-missing')
  menu.onSelect('auto')
  menu.onSelect('danger-full-access')
  await h.flush()
  assert.deepEqual(h.calls.filter(c => c.field !== undefined), [])
  menu.onSelect('third-party')
  await h.flush()
  assert.deepEqual(h.calls.filter(c => c.field !== undefined), [{ field: 'defaultPreset', value: 'third-party' }])
  await h.dispose()
})

test('confirmation does not save Auto when live catalog withdraws it', async () => {
  const h = createHarness({ declaredAtMount: [MODERN], catalogOptions: [
    { value: 'workspace-write', name: 'Workspace write' },
  ], confirmingOverride: 'auto' })
  await h.flush()
  const row = h.active(MODERN).find(r => r.options.id === 'permission')
  const confirmation = componentProps(row, 'RiskConfirmation')
  assert.equal(confirmation.open, true)
  confirmation.onConfirm()
  await h.flush()
  assert.deepEqual(h.calls.filter(c => c.field !== undefined), [])
  await h.dispose()
})

test('localized Auto risk text does not claim each call uses the conversation model or that denials are manually approved', async () => {
  const h = createHarness()
  const { en, zh } = h.calls.find(c => c.dictionaries).dictionaries
  assert.match(en['auto.confirm.description'], /configured review model/)
  assert.match(en['auto.confirm.description'], /host version and settings/)
  assert.match(en['auto.confirm.description'], /safe operations may run without review/)
  assert.doesNotMatch(en['auto.confirm.description'], /same model as the current agent|Before every native tool call|approve or reject each call/)
  assert.match(zh['auto.confirm.description'], /配置的审查模型/)
  assert.match(zh['auto.confirm.description'], /宿主版本和设置/)
  assert.match(zh['auto.confirm.description'], /安全的操作可能跳过审查/)
  assert.doesNotMatch(zh['auto.confirm.description'], /每次原生工具调用|与当前 agent 相同|由你批准或拒绝/)
  await h.dispose()
})


test('stale menu callback cannot write an option whose current catalog is refreshing or newly requires unsupported confirmation', async () => {
  const ordinary = { value: 'third-party', name: 'Third-party preset' }
  const h = createHarness({ declaredAtMount: [MODERN], catalogOptions: [ordinary] })
  await h.flush()
  const row = h.active(MODERN).find(r => r.options.id === 'permission')
  const before = componentProps(row, 'Menu')
  const store = row.options.inject().catalog
  store.set({ status: 'loading', value: { options: [ordinary], defaultPreset: '' } })
  before.onSelect(ordinary.value)
  await h.flush()
  assert.deepEqual(h.calls.filter(c => c.field !== undefined), [])
  store.set({ status: 'ready', value: { options: [{ ...ordinary, requiresConfirmation: true }], defaultPreset: '' } })
  before.onSelect(ordinary.value)
  await h.flush()
  assert.deepEqual(h.calls.filter(c => c.field !== undefined), [])
  await h.dispose()
})

test('stale open confirmation is declined while the catalog refreshes or after the mode is withdrawn', async () => {
  const auto = { value: 'auto', name: 'Auto', requiresConfirmation: true }
  const h = createHarness({ declaredAtMount: [MODERN], catalogOptions: [auto], confirmingOverride: 'auto' })
  await h.flush()
  const row = h.active(MODERN).find(r => r.options.id === 'permission')
  const before = componentProps(row, 'RiskConfirmation')
  const store = row.options.inject().catalog
  store.set({ status: 'loading', value: { options: [auto], defaultPreset: '' } })
  before.onConfirm()
  await h.flush()
  assert.deepEqual(h.calls.filter(c => c.field !== undefined), [])
  store.set({ status: 'ready', value: { options: [], defaultPreset: '' } })
  before.onConfirm()
  await h.flush()
  assert.deepEqual(h.calls.filter(c => c.field !== undefined), [])
  await h.dispose()
})

test('Follow official clears a saved plugin preference without authorizing any gated catalog option', async () => {
  const h = createHarness({ declaredAtMount: [MODERN], catalogOptions: [
    { value: 'third-party', name: 'Third-party' },
    { value: 'future-risk', name: 'Future risk', requiresConfirmation: true },
  ] })
  await h.flush()
  await h.form.set('defaultPreset','third-party')
  const row = h.active(MODERN).find(r => r.options.id === 'permission')
  const menu = componentProps(row, 'Menu')
  menu.onSelect('__follow_official_default__')
  await h.flush()
  assert.deepEqual(h.calls.filter(c => c.field !== undefined), [
    { field:'defaultPreset', value:'third-party' },
    { field:'defaultPreset', value:'' },
  ])
  await h.dispose()
})


// Deferred transport responses exercise the real refresh store and event
// subscriber without timers, host mutation or model calls.
function controlledCatalogHarness() {
  const requests = []
  const h = createHarness({
    declaredAtMount: [MODERN],
    catalogRequest() {
      return new Promise((resolve, reject) => requests.push({ resolve, reject }))
    },
  })
  const row = h.active(MODERN).find(r => r.options.id === 'permission')
  return { h, requests, row, ...row.options.inject() }
}

const catalogResponse = value => ({
  ok: true,
  value: { options: [{ value, name: value }], defaultPreset: value },
})

function assertCatalog(snapshot, status, value) {
  assert.equal(snapshot.status, status)
  assert.equal(snapshot.value?.defaultPreset ?? null, value)
}

test('older successful catalog refresh cannot replace the latest completed result', async () => {
  const { h, requests, catalog, refreshCatalog } = controlledCatalogHarness()
  const latest = refreshCatalog()
  assert.equal(requests.length, 2)
  requests[1].resolve(catalogResponse('workspace-write'))
  await latest
  requests[0].resolve(catalogResponse('read-only'))
  await h.flush()
  assertCatalog(catalog.getSnapshot(), 'ready', 'workspace-write')
  await h.dispose()
})

test('older catalog failures cannot replace the latest successful result', async () => {
  const { h, requests, catalog, refreshCatalog } = controlledCatalogHarness()
  const prior = refreshCatalog()
  const latest = refreshCatalog()
  requests[2].resolve(catalogResponse('read-only'))
  await latest
  requests[1].resolve({ ok: false })
  await prior
  assertCatalog(catalog.getSnapshot(), 'ready', 'read-only')
  requests[0].reject(new Error('old request failed'))
  await h.flush()
  assertCatalog(catalog.getSnapshot(), 'ready', 'read-only')
  await h.dispose()
})

test('older completions leave a newer pending catalog refresh loading with the held result', async () => {
  const { h, requests, row, catalog, refreshCatalog } = controlledCatalogHarness()
  requests[0].resolve(catalogResponse('read-only'))
  await h.flush()
  const old = refreshCatalog()
  const latest = refreshCatalog()
  assertCatalog(catalog.getSnapshot(), 'loading', 'read-only')
  requests[1].resolve(catalogResponse('workspace-write'))
  await old
  assertCatalog(catalog.getSnapshot(), 'loading', 'read-only')
  assert.equal(componentProps(row, 'Menu').anchor.props.disabled, true)
  requests[2].resolve(catalogResponse('workspace-write'))
  await latest
  assertCatalog(catalog.getSnapshot(), 'ready', 'workspace-write')
  assert.equal(componentProps(row, 'Menu').anchor.props.disabled, false)
  await h.dispose()
})

test('catalog cleanup ignores outstanding results and stale refresh callbacks', async () => {
  const { h, requests, catalog, refreshCatalog } = controlledCatalogHarness()
  const pending = refreshCatalog()
  const held = catalog.getSnapshot()
  await h.dispose()
  requests[0].resolve(catalogResponse('read-only'))
  requests[1].reject(new Error('request failed after disposal'))
  await pending
  await h.flush()
  assert.equal(catalog.getSnapshot(), held)
  h.emitCatalogChanged()
  await refreshCatalog()
  assert.equal(requests.length, 2)
  assert.equal(catalog.getSnapshot(), held)
})

test('catalog change events race safely with manual refresh, including a latest failed response', async () => {
  const { h, requests, catalog, refreshCatalog } = controlledCatalogHarness()
  requests[0].resolve(catalogResponse('read-only'))
  await h.flush()
  const old = refreshCatalog()
  h.emitCatalogChanged()
  assert.equal(requests.length, 3)
  requests[2].resolve({ ok: false })
  await h.flush()
  assertCatalog(catalog.getSnapshot(), 'error', null)
  requests[1].resolve(catalogResponse('workspace-write'))
  await old
  assertCatalog(catalog.getSnapshot(), 'error', null)
  h.emitCatalogChanged()
  assert.equal(requests.length, 4)
  requests[3].resolve(catalogResponse('read-only'))
  await h.flush()
  assertCatalog(catalog.getSnapshot(), 'ready', 'read-only')
  await h.dispose()
})


test('effort setting has ordered options, ignores stale ids and saves only own config', async () => {
  const h = createHarness({ declaredAtMount: [MODERN, LEGACY] })
  await h.flush()
  const row = h.active(MODERN).find(r => r.options.id === 'model-effort-default')
  const menu = componentProps(row, 'Menu')
  assert.deepEqual(Array.from(menu.items, row => row.id), ['__follow_official_reasoning_default__','off','minimal','low','medium','high','xhigh','max','highest-available'])
  await menu.onSelect('invalid')
  await menu.onSelect('high')
  assert.deepEqual(h.calls.filter(c => c.field !== undefined), [{ field: 'defaultReasoningEffort', value: 'high' }])
  const follow = componentProps(row, 'Menu')
  await follow.onSelect('__follow_official_reasoning_default__')
  assert.equal(h.form.getSnapshot().value.defaultReasoningEffort, '')
  await h.dispose()
})
