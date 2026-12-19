import test from 'node:test'
import assert from 'node:assert/strict'
import {
  TEAM_DEFAULT_FOLLOW,
  TEAM_DEFAULT_OFF,
  TEAM_DEFAULT_ON,
  decideSessionTeam,
  parseTeamDefault,
  teamModeAlreadyMatches,
} from '../lib/team-policy.js'

const rootSession = (header = {}) => ({ header: { isSeeded: false, ...header } })

test('team preference parsing follows official for empty and accepts only on/off', () => {
  assert.equal(TEAM_DEFAULT_FOLLOW, '')
  for (const value of [undefined, null, '', '   ', ' on ', '\toff\n']) {
    assert.equal(parseTeamDefault(value).valid, true)
  }
  assert.deepEqual(parseTeamDefault(undefined), { mode: 'follow', valid: true })
  assert.deepEqual(parseTeamDefault(''), { mode: 'follow', valid: true })
  assert.deepEqual(parseTeamDefault(' on '), { mode: TEAM_DEFAULT_ON, valid: true })
  assert.deepEqual(parseTeamDefault('\toff\n'), { mode: TEAM_DEFAULT_OFF, valid: true })
  for (const value of ['yes', 'ON', true, 1, {}]) {
    assert.deepEqual(parseTeamDefault(value), { mode: 'follow', valid: false })
  }
})

test('team decision initializes only fresh root conversations with an explicit preference', () => {
  const root = rootSession()
  assert.deepEqual(decideSessionTeam({ source: 'startup', session: root, desired: '' }), { action: 'skip', reason: 'follow-official' })
  assert.deepEqual(decideSessionTeam({ source: 'startup', session: root, desired: 'maybe' }), { action: 'invalid', reason: 'invalid-mode' })
  assert.deepEqual(decideSessionTeam({ source: 'startup', session: root, desired: 'on' }), { action: 'initialize', enabled: true, reason: 'apply-default' })
  assert.deepEqual(decideSessionTeam({ source: 'clear', session: root, desired: ' off ' }), { action: 'initialize', enabled: false, reason: 'apply-default' })
  for (const source of ['resume', 'compact', 'other', undefined]) {
    assert.deepEqual(decideSessionTeam({ source, session: root, desired: 'on' }), { action: 'skip', reason: 'not-new-root' })
  }
})

test('team decision skips seeded, child, and unreadable sessions', () => {
  const cases = [
    { header: { isSeeded: true } },
    rootSession({ origin: 'subagent' }),
    rootSession({ delegationDepth: 1 }),
    {},
    null,
  ]
  for (const session of cases) {
    assert.deepEqual(decideSessionTeam({ source: 'startup', session, desired: 'on' }), { action: 'skip', reason: 'not-new-root' })
  }
})

test('live team mode comparison treats a missing reading as not matching', () => {
  assert.equal(teamModeAlreadyMatches(true, true), true)
  assert.equal(teamModeAlreadyMatches(false, false), true)
  assert.equal(teamModeAlreadyMatches(false, true), false)
  assert.equal(teamModeAlreadyMatches(true, false), false)
  assert.equal(teamModeAlreadyMatches(undefined, true), false)
  assert.equal(teamModeAlreadyMatches(undefined, false), false)
})
