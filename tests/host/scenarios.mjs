import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { configAt, readEvents, until } from './lab.mjs'

const labels = {
  'workspace-write': '工作区内修改', 'read-only': '仅可查看', auto: '自动审查', 'danger-full-access': '完全权限',
  on: '默认开启', off: '默认关闭', '': '跟随官方默认',
}
const account = page => page.getByRole('button', { name: '账号菜单', exact: true })
const settings = page => page.getByRole('dialog').filter({ hasText: '通用设置' }).first()
const selectors = page => settings(page).locator('.dsh-pd-selector')
const pluginConfig = profile => configAt(profile).find(row => row.id === 'permission-defaults')?.config ?? {}
const list = async rpc => (await rpc('session/list', { _request: {} })).items

async function dismissNotice(page) {
  // The legacy preview notice uses an inert background without an ARIA
  // dialog role. Click the actual visible onboarding continuation instead.
  const button = page.getByRole('button', { name: /^(\u7ee7\u7eed|\u77e5\u9053\u4e86|\u5f00\u59cb\u4f7f\u7528|Continue|Got it|Get started)$/ }).first()
  if (await button.isVisible()) {
    await button.click()
    await button.waitFor({ state: 'hidden' })
  }
}

async function openSettings({ page, record }) {
  await account(page).waitFor({ timeout: 45000 })
  // Initial host slot registrations and profile composition converge before
  // interaction; every runtime/SlotAssemblyError remains a test failure.
  if (!record.settingsOpened) await delay(6000)
  await until(async () => {
    await dismissNotice(page)
    if (await settings(page).isVisible()) return true
    const item = page.getByRole('menuitem', { name: /设置/ }).first()
    if (await item.isVisible()) await item.click()
    else if (await account(page).isVisible()) await account(page).click({ timeout: 5000 })
    return false
  }, 'settings menu', 30000)
  record.settingsOpened = (record.settingsOpened ?? 0) + 1
}

async function closeSettings(page) {
  if (!(await settings(page).isVisible())) return
  await settings(page).getByRole('button', { name: '关闭', exact: true }).first().click()
  await settings(page).waitFor({ state: 'hidden' })
}

async function waitSettings(lab, predicate, description) {
  const { page, record } = lab
  let stableSince = 0
  const deadline = Date.now() + 35000
  while (Date.now() < deadline) {
    if (!(await settings(page).isVisible())) {
      record.settingsSettledReopens = (record.settingsSettledReopens ?? 0) + 1
      if (record.settingsSettledReopens > 4) throw new Error('Settings repeatedly unmounted: ' + description)
      stableSince = 0
      await openSettings(lab)
    }
    if (await predicate()) {
      stableSince ||= Date.now()
      if (Date.now() - stableSince >= 1800) return
    } else stableSince = 0
    await delay(200)
  }
  throw new Error('Timeout waiting for stable ' + description)
}

async function rows(lab, version) {
  const { page, record } = lab
  await waitSettings(lab, async () => await selectors(page).count() === 2 &&
    await selectors(page).first().isEnabled() && await selectors(page).last().isEnabled(), 'two writable plugin rows')
  const dialog = settings(page)
  const text = await dialog.innerText()
  assert.ok(text.includes(version), 'settings version ' + version)
  assert.equal((text.match(/选择新会话的默认权限模式/g) ?? []).length, 1)
  assert.equal(await dialog.getByText('权限', { exact: true }).count(), 1)
  assert.equal(await dialog.getByText('智能体团队协作', { exact: true }).count(), 1)
  assert.equal(await page.locator('.dsh-pd-row').count(), 2)
  assert.equal(await page.locator('[data-slot-error]').count(), 0)
  const slots = await selectors(page).evaluateAll(items => items.map(item => item.closest('[data-slot]')?.dataset.slot))
  const slot = version === '0.2.2-rc.5' ? 'settings.general.item' : 'settings.general.group.display.item'
  assert.deepEqual(slots, [slot, slot])
  record.slot = slot
  return selectors(page).allInnerTexts()
}

async function sessionFacts(lab, id, expected, enabled) {
  const { home, rpc, record } = lab
  const request = { sessionId: id }
  const live = await rpc('session/projections', { request })
  const listed = (await list(rpc)).find(row => row.sessionId === id)
  assert.equal(listed?.agentAvailable, true)
  for (const projection of [live, listed.projections]) {
    assert.equal(projection.values.permissions.currentValue, expected)
    assert.equal(projection.values.agentTeam.enabled, enabled)
  }
  const events = await until(() => {
    const all = readEvents(home, id)
    return all.some(event => event.type === 'approval/policy') && (!enabled ||
      all.some(event => event.type === 'team/mode')) && all
  }, 'durable new-session events')
  const values = (type, key) => events.filter(event => event.type === type).map(event => event.data[key])
  const preset = values('permission/preset', 'preset')
  const sandbox = values('sandbox/mode', 'mode')
  const approval = values('approval/policy', 'policy')
  const team = values('team/mode', 'enabled')
  assert.equal(preset.at(-1), expected)
  assert.equal(sandbox.at(-1), expected === 'auto' ? 'danger-full-access' : expected)
  assert.equal(approval.at(-1), expected === 'danger-full-access' ? 'never' : 'ask')
  assert.equal(team.at(-1) ?? false, enabled)
  if (enabled) assert.deepEqual(team, [true])
  if (expected === 'read-only' || expected === 'auto') assert.deepEqual(preset, [expected])
  ;(record.sessions ??= []).push({ preset, sandbox, approval, team, liveAndList: true })
}

async function createInPanel(lab, expected, enabled) {
  const { home, page, rpc, record } = lab
  const path = join(home, 'pd-workspace')
  mkdirSync(path)
  const { workspace } = await rpc('workspace/create', { request: { path } })
  assert.ok(workspace.workspaceId)
  const add = page.getByRole('button', { name: /在.*pd-workspace.*中新建会话/ })
  await dismissNotice(page)
  await page.getByText('pd-workspace', { exact: true }).first().hover()
  const response = page.waitForResponse(r => new URL(r.url()).pathname === '/api/session/create')
  await add.first().click()
  const id = (await (await response).json()).result.value.sessionId
  assert.ok(id)
  await sessionFacts(lab, id, expected, enabled)
  const permission = page.getByRole('button', { name: /访问模式，当前/ })
  await permission.waitFor()
  assert.ok((await permission.getAttribute('aria-label')).includes(labels[expected]))
  const model = page.locator('[data-slot="conversation.input.model"] button').first()
  await model.click()
  const summary = page.locator('[data-model-menu-pane="agent-team"]')
  await summary.waitFor()
  assert.ok((await summary.innerText()).includes(enabled ? '开启' : '关闭'))
  await summary.click()
  const toggle = page.getByRole('switch', { name: /开启智能体团队协作/ })
  await toggle.waitFor()
  assert.equal(await toggle.getAttribute('aria-checked'), String(enabled))
  await page.screenshot({ path: join(home, 'team.png') })
  await page.keyboard.press('Escape')
  record.panel = { preset: expected, enabled }
}

export async function baseline(lab, options) {
  const { rpc, page, home, record } = lab
  const catalog = await rpc('permissionPresets/catalog')
  assert.equal(catalog.defaultPreset, options.official ?? 'workspace-write')
  record.options = catalog.options.map(option => option.value)
  assert.ok(record.options.includes('read-only'))
  assert.equal(record.options.includes('auto'), options.auto !== false)
  assert.ok(!catalog.defaultOptions.some(option => option.value === 'auto'))
  await openSettings(lab)
  if (options.control) {
    await waitSettings(lab, async () => await settings(page).getByText('\u4f1a\u8bdd\u9ed8\u8ba4\u6743\u9650', { exact: true }).isVisible(), 'official permissions row')
    assert.equal(await page.locator('.dsh-pd-row').count(), 0)
    assert.equal(await page.locator('[data-slot-error]').count(), 0)
  } else {
    record.initial = await rows(lab, options.version)
  }
  await page.screenshot({ path: join(home, 'settings.png') })
  await closeSettings(page)
  const expected = options.preset && record.options.includes(options.preset) ? options.preset : catalog.defaultPreset
  const enabled = options.team === 'on' || (!options.team && options.nativeOn === true)
  const id = (await rpc('session/create', { request: {} })).sessionId
  await sessionFacts(lab, id, expected, enabled)
  if (options.panel) await createInPanel(lab, expected, enabled)
}

async function choose(lab, index, key, configKey) {
  const { page, profile } = lab
  await selectors(page).nth(index).click()
  await page.getByRole('menuitem', { name: new RegExp('^' + labels[key]) }).first().click()
  await until(() => pluginConfig(profile)[configKey] === key, 'persisted ' + configKey + '=' + key)
  // An official profile reload may close the view after the write. Read
  // back through a reopened real Settings menu, never a mocked DOM.
  await delay(1200)
  if (!(await settings(page).isVisible())) await openSettings(lab)
  await until(async () => await selectors(page).nth(index).isVisible() && (await selectors(page).nth(index).innerText()).includes(labels[key]), 'updated selector')
}

export async function configure(lab, options) {
  const { home, page, rpc, profile, record } = lab
  const before = configAt(profile).filter(row => row.id !== 'permission-defaults')
  await openSettings(lab)
  await rows(lab, options.version)
  await choose(lab, 0, 'read-only', 'defaultPreset')
  await choose(lab, 1, 'on', 'defaultTeamMode')
  assert.deepEqual(configAt(profile).filter(row => row.id !== 'permission-defaults'), before, 'only plugin preferences may change')
  await page.screenshot({ path: join(home, 'configured.png') })
  await closeSettings(page)
  const first = (await rpc('session/create', { request: {} })).sessionId
  await sessionFacts(lab, first, 'read-only', true)
  await openSettings(lab)
  await choose(lab, 0, 'workspace-write', 'defaultPreset')
  await choose(lab, 1, 'off', 'defaultTeamMode')
  assert.deepEqual(configAt(profile).filter(row => row.id !== 'permission-defaults'), before, 'only plugin preferences may change')
  await closeSettings(page)
  const second = (await rpc('session/create', { request: {} })).sessionId
  await sessionFacts(lab, second, 'workspace-write', false)
  await sessionFacts(lab, first, 'read-only', true)
  record.configured = true
}
