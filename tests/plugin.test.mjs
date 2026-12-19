import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { apply } from '../index.js'

function harness({ desired = 'auto-mode', names = ['workspace-write', 'auto-mode'], current = 'workspace-write', setError = null, configError = null } = {}) {
  let handler
  let listenerOptions
  let cleanup = null
  const warnings = []
  const sets = []
  const ctx = {
    effect(fn) {
      cleanup = fn()
      return cleanup
    },
    on(event, fn, options) {
      assert.equal(event, 'agent/created')
      handler = fn
      listenerOptions = options
      return () => {}
    },
    logger: { warn(message) { warnings.push(String(message)) } },
    permissionPresets: {
      names,
      current() { return current },
      set(session, name) {
        sets.push(name)
        if (setError) throw setError
      },
    },
  }
  const config = { defaultPreset: { get() { if (configError) throw configError; return desired } } }
  apply(ctx, config)
  return {
    fire(payload) { return handler(payload) },
    get listenerOptions() { return listenerOptions },
    get cleanup() { return cleanup },
    warnings,
    sets,
  }
}

const agent = () => ({ session: { header: { isSeeded: false } } })

test('apply sets configured preset on fresh startup/clear roots', () => {
  const h = harness()
  assert.deepEqual(h.listenerOptions, { prepend: true })
  h.fire({ agent: agent(), source: 'startup' })
  h.fire({ agent: agent(), source: 'clear' })
  assert.deepEqual(h.sets, ['auto-mode', 'auto-mode'])
  assert.equal(h.warnings.length, 0)
  assert.equal(typeof h.cleanup, 'function')
})

test('apply ignores unset, non-new, seeded, and child sessions', () => {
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
    h.fire(payload)
    assert.deepEqual(h.sets, [])
  }
})

test('unavailable preset warns once and never throws', () => {
  const h = harness({ desired: 'gone-mode' })
  h.fire({ agent: agent(), source: 'startup' })
  h.fire({ agent: agent(), source: 'startup' })
  assert.deepEqual(h.sets, [])
  assert.equal(h.warnings.length, 1)
  assert.match(h.warnings[0], /gone-mode/)
})

test('same current preset is a no-op', () => {
  const h = harness({ desired: 'auto-mode', current: 'auto-mode' })
  h.fire({ agent: agent(), source: 'startup' })
  assert.deepEqual(h.sets, [])
})

test('set failures are caught and warned once', () => {
  const h = harness({ setError: new Error('rejected') })
  h.fire({ agent: agent(), source: 'startup' })
  h.fire({ agent: agent(), source: 'startup' })
  assert.equal(h.warnings.length, 1)
  assert.match(h.warnings[0], /could not apply preset "auto-mode"/)
})

test('config read failures never break creation', () => {
  const h = harness({ configError: new Error('not ready') })
  h.fire({ agent: agent(), source: 'startup' })
  assert.deepEqual(h.sets, [])
  assert.equal(h.warnings.length, 0)
})

test('plugin metadata, bundle patch, client and locales are aligned', () => {
  const root = new URL('..', import.meta.url)
  const pkg = JSON.parse(fs.readFileSync(new URL('package.json', root), 'utf8'))
  assert.equal(pkg.name, 'dsh-permission-defaults')
  assert.equal(pkg.version, '0.1.0')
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
  assert.match(client, /settings\.general\.group\.display\.item/)
  assert.match(client, /name: 'settings\.general\.group\.display\.item'/)
  assert.match(client, /priority: -1/)
  assert.match(client, /catalog\.options/)
  assert.match(client, /catalog\.defaultPreset/)
  assert.doesNotMatch(client, /permissionForm/)
  assert.doesNotMatch(client, /permission\.defaultPreset/)
  assert.doesNotMatch(client, /mutate\(/)

  for (const lang of ['zh', 'en']) {
    const dict = JSON.parse(fs.readFileSync(new URL('locale/' + lang + '.json', root), 'utf8'))
    assert.equal(typeof dict.meta.title, 'string')
    assert.equal(typeof dict.meta.description, 'string')
  }
})
