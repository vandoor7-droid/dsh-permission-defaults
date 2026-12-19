import test from 'node:test'
import assert from 'node:assert/strict'
import { decideSessionPreset, isEligibleNewRoot } from '../lib/policy.js'

const rootSession = (header = {}) => ({ header: { isSeeded: false, ...header } })

test('eligibility covers fresh root sources only', () => {
  assert.equal(isEligibleNewRoot({ source: 'startup', session: rootSession() }), true)
  assert.equal(isEligibleNewRoot({ source: 'clear', session: rootSession() }), true)
  for (const source of ['resume', 'compact', 'other', undefined]) {
    assert.equal(isEligibleNewRoot({ source, session: rootSession() }), false)
  }
})

test('seeded, child, unreadable sessions are skipped', () => {
  assert.equal(isEligibleNewRoot({ source: 'startup', session: { header: { isSeeded: true } } }), false)
  assert.equal(isEligibleNewRoot({ source: 'startup', session: rootSession({ origin: 'subagent' }) }), false)
  assert.equal(isEligibleNewRoot({ source: 'startup', session: rootSession({ delegationDepth: 1 }) }), false)
  assert.equal(isEligibleNewRoot({ source: 'startup', session: {} }), false)
  assert.equal(isEligibleNewRoot({ source: 'startup', session: null }), false)
})

test('decision applies available preset only to new roots', () => {
  const base = { source: 'startup', session: rootSession(), names: ['workspace-write', 'auto-mode'], current: 'workspace-write' }
  assert.deepEqual(decideSessionPreset({ ...base, desired: '' }), { action: 'skip', reason: 'unset' })
  assert.deepEqual(decideSessionPreset({ ...base, desired: '  ' }), { action: 'skip', reason: 'unset' })
  assert.deepEqual(decideSessionPreset({ ...base, desired: 'auto-mode' }), { action: 'set', reason: 'apply-default' })
  assert.deepEqual(decideSessionPreset({ ...base, desired: 'auto-mode', source: 'resume' }), { action: 'skip', reason: 'not-new-root' })
  assert.deepEqual(decideSessionPreset({ ...base, desired: 'auto-mode', session: { header: { isSeeded: true } } }), { action: 'skip', reason: 'not-new-root' })
  assert.deepEqual(decideSessionPreset({ ...base, desired: 'missing-mode' }), { action: 'unavailable', reason: 'preset-unavailable' })
  assert.deepEqual(decideSessionPreset({ ...base, desired: 'workspace-write' }), { action: 'skip', reason: 'already-current' })
})
