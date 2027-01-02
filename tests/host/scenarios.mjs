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
  await waitSettings(lab, async () => await selectors(page).count() === 3 &&
    await selectors(page).first().isEnabled() && await selectors(page).nth(1).isEnabled() && await selectors(page).last().isEnabled(), 'three writable plugin rows')
  const dialog = settings(page)
  const text = await dialog.innerText()
  assert.ok(text.includes(version), 'settings version ' + version)
  assert.equal((text.match(/选择新会话的默认权限模式/g) ?? []).length, 1)
  assert.equal(await dialog.getByText('权限', { exact: true }).count(), 1)
  assert.equal(await dialog.getByText('智能体团队协作', { exact: true }).count(), 1)
  assert.equal(await page.locator('.dsh-pd-row').count(), 3)
  assert.equal(await dialog.getByText('默认思考强度', { exact: true }).count(), 1)
  assert.equal(await page.locator('[data-slot-error]').count(), 0)
  const slots = await selectors(page).evaluateAll(items => items.map(item => item.closest('[data-slot]')?.dataset.slot))
  const slot = version === '0.2.2-rc.5' ? 'settings.general.item' : 'settings.general.group.display.item'
  assert.deepEqual(slots, [slot, slot, slot])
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

async function createInPanel(lab, expected, enabled, workspaceName='pd-workspace') {
  const { home, page, rpc, record } = lab
  const path = join(home, workspaceName)
  mkdirSync(path)
  const { workspace } = await rpc('workspace/create', { request: { path } })
  assert.ok(workspace.workspaceId)
  const add = page.getByRole('button', { name: new RegExp('在.*'+workspaceName+'.*中新建会话') })
  await dismissNotice(page)
  await page.getByText(workspaceName, { exact: true }).first().hover()
  const response = page.waitForResponse(r => new URL(r.url()).pathname === '/api/session/create')
  await add.first().click()
  const id = (await (await response).json()).result.value.sessionId
  assert.ok(id)
  await sessionFacts(lab, id, expected, enabled)
  const permission = page.getByRole('button', { name: /访问模式，当前/ })
  await permission.waitFor()
  const composerLabel = expected === 'auto' && ['0.4.1-alpha.1','0.4.1-alpha.2'].includes(record.version) ? '自动' : labels[expected]
  const ariaLabel=await permission.getAttribute('aria-label')
  assert.ok(expected === 'auto' && ['0.4.1-alpha.1','0.4.1-alpha.2'].includes(record.version) ? ariaLabel.endsWith(composerLabel) : ariaLabel.includes(composerLabel))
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
  record.panel = { preset: expected, enabled }; record.panelSessionId = id
}

export async function baseline(lab, options) {
  const { rpc, page, home, record } = lab
  const catalog = await rpc('permissionPresets/catalog')
  const nativeAuto = ['0.4.1-alpha.1','0.4.1-alpha.2'].includes(options.version)
  const expectedDefault = options.official === 'auto' && !options.auto ? 'workspace-write' : options.official ?? 'workspace-write'
  assert.equal(catalog.defaultPreset, expectedDefault)
  record.catalog = { defaultPreset: catalog.defaultPreset, defaultOptions: catalog.defaultOptions.map(x=>x.value), autoRequiresConfirmation: catalog.options.find(x=>x.value==='auto')?.requiresConfirmation ?? false }
  record.options = catalog.options.map(option => option.value)
  assert.ok(record.options.includes('read-only'))
  assert.equal(record.options.includes('auto'), options.auto !== false)
  assert.equal(catalog.defaultOptions.some(option => option.value === 'auto'), nativeAuto && options.auto !== false)
  assert.equal(Boolean(catalog.options.find(option=>option.value==='auto')?.requiresConfirmation), nativeAuto && options.auto !== false)
  await openSettings(lab)
  if (options.control) {
    await waitSettings(lab, async () => await settings(page).getByText('\u4f1a\u8bdd\u9ed8\u8ba4\u6743\u9650', { exact: true }).isVisible(), 'official permissions row')
    assert.equal(await page.locator('.dsh-pd-row').count(), 0)
    assert.equal(await page.locator('[data-slot-error]').count(), 0)
  } else {
    record.initial = await rows(lab, options.version)
    if (nativeAuto && options.official === 'auto' && options.auto && !options.preset) assert.ok(record.initial[0].includes(labels.auto) && record.initial[0].includes(labels['']))
    if (nativeAuto && !options.auto && options.preset === 'auto') assert.ok(record.initial[0].includes('不可用'))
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

// Exact published plugin, disposable profile: choose actual Auto experimental
// preset UI and read back its persisted Auto + Teams default before session.
export async function configureAuto(lab, options) {
  const { home, page, rpc, profile, record } = lab
  const before = configAt(profile).filter(row => row.id !== 'permission-defaults')
  await openSettings(lab)
  await rows(lab, options.version)
  await selectors(page).nth(0).click()
  await page.getByRole('menuitem', { name: /^自动审查/ }).first().click()
  const confirm = page.getByRole('button', { name: '启用自动审查', exact: true })
  await confirm.waitFor()
  assert.equal(await confirm.isEnabled(), false)
  record.riskDialogText = (await confirm.locator('xpath=ancestor::*[@role="dialog"][1]').innerText()).slice(0,1200)
  if (['0.2.5', '0.2.6', '0.2.7', '0.3.0'].includes(options.pluginVersion)) {
    assert.match(record.riskDialogText,/配置的审查模型/)
    assert.match(record.riskDialogText,/安全的操作可能跳过审查/)
    assert.match(record.riskDialogText,/宿主版本和设置/)
    assert.doesNotMatch(record.riskDialogText,/每次原生工具调用|与当前 agent 相同|由你批准或拒绝/)
    record.versionNeutralRiskWarning=true
  }
  await page.screenshot({path:join(home,'auto-risk-dialog.png')})
  await page.getByRole('checkbox', {name: '我已了解这些风险，并愿意继续'}).check()
  await confirm.click()
  await until(() => pluginConfig(profile).defaultPreset === 'auto', 'persisted Auto preset')
  await delay(1200)
  if (!(await settings(page).isVisible())) await openSettings(lab)
  await until(async () => await selectors(page).nth(0).isVisible() && (await selectors(page).nth(0).innerText()).includes(labels.auto), 'Auto selector')
  await choose(lab, 1, 'on', 'defaultTeamMode')
  assert.deepEqual(configAt(profile).filter(row => row.id !== 'permission-defaults'), before, 'only plugin preferences may change')
  await page.screenshot({ path: join(home, 'auto-team-configured.png') })
  await closeSettings(page)
  const first = (await rpc('session/create', { request: {} })).sessionId
  await sessionFacts(lab, first, 'auto', true)
  await createInPanel(lab, 'auto', true)
  const panelID = record.panelSessionId
  assert.ok(panelID)
  await page.reload({waitUntil: 'domcontentloaded'})
  await account(page).waitFor({timeout: 45000})
  await sessionFacts(lab, first, 'auto', true)
  await sessionFacts(lab, panelID, 'auto', true)
  await openSettings(lab)
  const still = await rows(lab, options.version)
  assert.ok(still[0].includes(labels.auto) && still[1].includes(labels.on))
  await choose(lab, 1, 'off', 'defaultTeamMode')
  assert.deepEqual(configAt(profile).filter(row => row.id !== 'permission-defaults'), before, 'only plugin preferences may change')
  await closeSettings(page)
  const second = (await rpc('session/create', { request: {} })).sessionId
  await sessionFacts(lab, second, 'auto', false)
  await sessionFacts(lab, first, 'auto', true)
  await sessionFacts(lab, panelID, 'auto', true)
  record.configured = true
  record.autoAndTeamReload = true
}

// Actual Alpha.1 official settings UI, no downloaded third-party plugin.
export async function nativeAutoSettings(lab, options) {
  const { home, page, rpc, profile, record } = lab
  const catalog=await rpc('permissionPresets/catalog'); assert.equal(catalog.defaultPreset,'workspace-write'); assert.ok(catalog.defaultOptions.some(x=>x.value==='auto'&&x.requiresConfirmation===true))
  record.catalogBefore={defaultPreset:catalog.defaultPreset, defaultOptions:catalog.defaultOptions.map(x=>({value:x.value,requiresConfirmation:x.requiresConfirmation??false}))};
  await openSettings(lab); await waitSettings(lab, async()=>settings(page).getByText('会话默认权限',{exact:true}).isVisible(),'official native default row')
  const row=settings(page).getByText('会话默认权限',{exact:true}).locator('xpath=../..');await row.locator('button[aria-haspopup=menu]').click();
  const auto=page.getByRole('menuitem',{name:/自动/}).first(); await auto.waitFor(); assert.equal(await auto.isEnabled(),true); await auto.click();
  const confirm=page.getByRole('button',{name:'启用自动模式',exact:true}); await confirm.waitFor();assert.equal(await confirm.isEnabled(),false);
  record.nativeRiskDialogText=(await confirm.locator('xpath=ancestor::*[@role="dialog"][1]').innerText()).slice(0,1800);
  await page.screenshot({path:join(home,'official-auto-risk-dialog.png')});
  await page.getByRole('checkbox',{name:'我已了解这些风险，并愿意继续'}).check();await confirm.click();
  await until(()=>configAt(profile).find(x=>x.id==='permission')?.config?.defaultPreset==='auto','saved official Auto');
  if (!(await settings(page).isVisible()))await openSettings(lab); await closeSettings(page);
  const after=await rpc('permissionPresets/catalog');assert.equal(after.defaultPreset,'auto');
  const id=(await rpc('session/create',{request:{}})).sessionId;await sessionFacts(lab,id,'auto',false);
  assert.equal(configAt(profile).find(x=>x.id==='permission-defaults'),undefined); record.nativeSettingsPass=true;
}

// Real plugin-manager live bundle disable/enable in a disposable profile.
// Absence must not widen new-session permissions; saved Auto can recover.
export async function hotAuto(lab, options) {
  const {page,rpc,profile,home,record}=lab, name='@deepseek-ai/dsh-experimental-auto-review'
  const savedAuto = ()=>options.control ? configAt(profile).find(x=>x.id==='permission')?.config?.defaultPreset : pluginConfig(profile).defaultPreset
  assert.equal(savedAuto(),'auto')
  if(!options.control)assert.deepEqual(pluginConfig(profile),{defaultPreset:'auto',defaultTeamMode:'on'})
  const before=await rpc('permissionPresets/catalog');assert.ok(before.options.some(x=>x.value==='auto'&&x.requiresConfirmation));
  const first=(await rpc('session/create',{request:{}})).sessionId;await sessionFacts(lab,first,'auto',true)
  const disable=await rpc('pluginManager/setBundleEnabled',{name,enabled:false});record.disabledBundle={status:disable.status,application:disable.application};
  const absent=await until(async()=>{try{const c=await rpc('permissionPresets/catalog');return !c.options.some(x=>x.value==='auto')&&c}catch{return false}},'Auto catalog goes away after live disable',45000)
  assert.equal(absent.defaultPreset,'workspace-write'); assert.equal(savedAuto(),'auto');
  await openSettings(lab);if(!options.control){const unavailable=await rows(lab,options.version);assert.ok(unavailable[0].includes('不可用'))}else{await waitSettings(lab,async()=>settings(page).getByText('会话默认权限',{exact:true}).isVisible(),'official default row while absent')}await page.screenshot({path:join(home,'auto-unavailable.png')});await closeSettings(page)
  const second=(await rpc('session/create',{request:{}})).sessionId;await sessionFacts(lab,second,'workspace-write',true)
  const firstWhileAbsent=await rpc('session/projections',{request:{sessionId:first}});record.firstWhileAutoAbsent={preset:firstWhileAbsent.values.permissions.currentValue,team:firstWhileAbsent.values.agentTeam.enabled}
  // Do not execute a real model call or bypass a host guard on the existing Auto session.
  const enable=await rpc('pluginManager/setBundleEnabled',{name,enabled:true});record.enabledBundle={status:enable.status,application:enable.application}
  await until(async()=>{try{return (await rpc('permissionPresets/catalog')).options.some(x=>x.value==='auto'&&x.requiresConfirmation)}catch{return false}},'Auto catalog returns on live enable',45000)
  assert.equal(savedAuto(),'auto');await openSettings(lab);if(!options.control){const restored=await rows(lab,options.version);assert.ok(restored[0].includes(labels.auto) && !restored[0].includes('不可用'))}else{await waitSettings(lab,async()=>settings(page).getByText('会话默认权限',{exact:true}).isVisible(),'official restored row')}await closeSettings(page)
  const third=(await rpc('session/create',{request:{}})).sessionId;await sessionFacts(lab,third,'auto',true);assert.equal(record.firstWhileAutoAbsent.preset,'workspace-write');await sessionFacts(lab,first,'workspace-write',true);await sessionFacts(lab,second,'workspace-write',true)
  record.hotAutoPassed=true
}


/** Real host: UI settings + native model picker, /model, persisted projection and local fake inference. */
export async function effort(lab, options) {
  const { home, page, rpc, profile, record } = lab
  await openSettings(lab)
  const initial = await rows(lab, options.version)
  assert.ok(initial[2].includes('中'))
  await page.screenshot({path:join(home,'effort-settings.png')})
  // Real settings write and readback, not a fixture mutation.
  const before = configAt(profile).filter(row => row.id !== 'permission-defaults')
  await selectors(page).nth(2).click()
  await page.getByRole('menuitem', {name:'高',exact:true}).click()
  await until(()=>pluginConfig(profile).defaultReasoningEffort==='high','effort high preference')
  await delay(1800)
  if (!(await settings(page).isVisible())) await openSettings(lab)
  await selectors(page).nth(2).click()
  await page.getByRole('menuitem', {name:'中',exact:true}).click()
  await until(()=>pluginConfig(profile).defaultReasoningEffort==='medium','effort medium preference')
  assert.deepEqual(configAt(profile).filter(row => row.id !== 'permission-defaults'),before)
  await closeSettings(page)
  const catalog = await rpc('models/catalog')
  record.modelCatalog = catalog.groups.filter(g=>g.id.startsWith('local'))
  assert.equal(catalog.groups.find(g=>g.id==='localprobe').models.find(m=>m.id==='fixture-b').reasoning.defaultEffort,'low')
  await createInPanel(lab,'workspace-write',false)
  const id = record.panelSessionId
  const trigger = page.locator('[data-slot="conversation.input.model"] button').first()
  const modelSelect = async (name) => {
    await trigger.waitFor(); if (await trigger.getAttribute('aria-expanded') !== 'true') await trigger.click()
    const root = page.getByRole('menuitem',{name:/^模型/}).first()
    await root.waitFor(); await root.click()
    await page.getByRole('menuitemradio',{name,exact:true}).click()
  }
  const expectSelection = async (sessionId, provider, model, reasoningEffort) => {
    const next = await until(async()=>{const v=(await rpc('session/projections',{request:{sessionId}})).values.modelSelection?.next; return v?.provider===provider&&v?.model===model&&v?.reasoningEffort===reasoningEffort&&v}, `${provider}/${model}:${reasoningEffort}`)
    const durable=await until(()=>{const e=readEvents(home,sessionId).filter(event=>event.type==='model/selection').at(-1)?.data;return e?.provider===provider&&e.model===model&&e.reasoningEffort===reasoningEffort&&e},'durable model selection')
    ;(record.selections??=[]).push({sessionId,...next,durable})
    return next
  }
  const fake = async (sessionId, marker, model, reasoningEffort) => {
    await rpc('session/prompt',{request:{sessionId,requestId:'req-'+marker,mode:'queue',content:[{type:'text',text:marker}]}})
    const call=await until(()=>record.effortCalls?.find(c=>c.model===model&&c.marker===marker&&c.kind==='main'),`fake request ${marker}`)
    assert.equal(call.reasoning_effort,reasoningEffort,JSON.stringify(call))
    await until(async()=>!(await list(rpc)).find(row=>row.sessionId===sessionId)?.running,'fake reply settled')
  }
  await modelSelect('fixture-b')
  await expectSelection(id,'localprobe','fixture-b','high')
  await fake(id,'pd-tie-high','fixture-b','high')
  await page.screenshot({path:join(home,'effort-tie-high.png')})
  // Existing current model retains its manual effort.
  if (await trigger.getAttribute('aria-expanded') !== 'true') await trigger.click(); await page.getByRole('menuitem',{name:/^推理等级/}).first().click(); await page.getByRole('menuitemradio',{name:'Low',exact:true}).click()
  await expectSelection(id,'localprobe','fixture-b','low')
  await fake(id,'pd-hand-low','fixture-b','low')
  await modelSelect('fixture-plain')
  await expectSelection(id,'localplain','fixture-plain',undefined)
  await fake(id,'pd-plain','fixture-plain',undefined)
  // Check the official slash-command popup, which creates an explicit effort from its directory view.
  const editor = page.locator('[contenteditable="true"]').filter({visible:true}).first()
  await editor.fill('/model')
  await page.locator('[data-slot="conversation.input.overlay"] button').filter({hasText:'选择本会话使用的模型'}).first().click()
  await page.getByText('fixture-b',{exact:true}).last().click()
  await expectSelection(id,'localprobe','fixture-b','high')
  await fake(id,'pd-slash-high','fixture-b','high')
  // Explicit direct API path is deliberately untouched by the client plugin.
  await rpc('session/selectModel',{request:{sessionId:id,provider:'localprobe',model:'fixture-c',reasoningEffort:'low'}})
  await expectSelection(id,'localprobe','fixture-c','low')
  await fake(id,'pd-rpc-low','fixture-c','low')
  // This route has no advertised provider default, so the native menu offers
  // explicit Default. A user-level same-model reset must leave the field absent.
  await modelSelect('fixture-free');await expectSelection(id,'localfree','fixture-free','high')
  await fake(id,'pd-free-high','fixture-free','high')
  if(await trigger.getAttribute('aria-expanded')!=='true')await trigger.click()
  await page.getByRole('menuitem',{name:/^推理等级/}).first().click()
  await page.getByRole('menuitemradio',{name:'Default',exact:true}).click()
  await expectSelection(id,'localfree','fixture-free',undefined)
  await fake(id,'pd-follow-default','fixture-free',undefined)
  // New retained main binding after the first has history. A switch of its
  // model must not change the first session's durable selection.
  await createInPanel(lab,'workspace-write',false,'pd-workspace-second')
  const second=record.panelSessionId
  assert.notEqual(second,id)
  await modelSelect('fixture-b');await expectSelection(second,'localprobe','fixture-b','high')
  await fake(second,'pd-second-root','fixture-b','high')
  const firstStable=(await rpc('session/projections',{request:{sessionId:id}})).values.modelSelection.next
  assert.deepEqual(firstStable,{provider:'localfree',model:'fixture-free'})
  assert.equal(readEvents(home,id).filter(event=>event.type==='model/selection').length,7)
  assert.equal(record.selectRequests.length,7)
}


/** Exact legacy twin route and both plugin orders: test actual user UI & hot composition. */
export async function effortMixed(lab, options) {
 const {page,rpc,record,home}=lab
 assert.ok(options.msTarball)
 await openSettings(lab); await rows(lab,options.version); await closeSettings(page)
 await createInPanel(lab,'workspace-write',false)
 const id=record.panelSessionId
 const modelCatalog=await rpc('models/catalog'); const twin=modelCatalog.groups.find(g=>g.id==='ms-pd-lab'); assert.ok(twin,'configured legacy twin installed')
 record.twinCatalog=twin
 const proj=async(sessionId)=>(await rpc('session/projections',{request:{sessionId}})).values.modelSelection?.next
 const expectSelection=async(sid,provider,model,effort)=>{const v=await until(async()=>{const n=await proj(sid);return n?.provider===provider&&n.model===model&&n.reasoningEffort===effort&&n},`${sid} ${provider}/${model}:${effort}`);(record.selections??=[]).push({sessionId:sid,...v});return v}
 const trigger=page.locator('[data-slot="conversation.input.model"] button').first()
 const chooseModel=async(name)=>{await trigger.waitFor();if(await trigger.getAttribute('aria-expanded')!=='true')await trigger.click();const root=page.getByRole('menuitem',{name:/^模型/}).first();await root.waitFor();await root.click();await page.getByRole('menuitemradio',{name,exact:true}).click()}
 const fake=async(sid,marker,model,effort)=>{await rpc('session/prompt',{request:{sessionId:sid,requestId:'req-'+marker,mode:'queue',content:[{type:'text',text:marker}]}});const call=await until(()=>record.effortCalls?.find(c=>c.marker===marker&&c.model===model&&c.kind==='main'),marker);assert.equal(call.reasoning_effort,effort);await until(async()=>!(await list(rpc)).find(row=>row.sessionId===sid)?.running,'turn idle')}
 const slash=async(name)=>{const editor=page.locator('[contenteditable="true"]').filter({visible:true}).first();await editor.fill('/model');await page.locator('[data-slot="conversation.input.overlay"] button').filter({hasText:'选择本会话使用的模型'}).first().click();await page.locator('[role="option"]').filter({has:page.getByText(name,{exact:true})}).first().click()}
 // Directory route remains a source model visually, while persisted twin has
 // no explicit effort. PD must not decorate the displayed current source.
 await rpc('session/selectModel',{request:{sessionId:id,provider:'ms-pd-lab',model:'fixture-a'}})
 await expectSelection(id,'ms-pd-lab','fixture-a',undefined)
 await until(async()=> (await trigger.getAttribute('aria-label'))?.includes('fixture-a') && (await trigger.getAttribute('aria-label'))?.includes('Low'),'current source shows Low')
 // The legacy twin is automatically recovered to its ordinary source at
 // the pre-step boundary. Test same visible route before that recovery.
 await slash('fixture-a'); await expectSelection(id,'ms-pd-lab','fixture-a','low')
 await fake(id,'pd-twin-same','fixture-a','low')
 await expectSelection(id,'localprobe','fixture-a',undefined)
 // Enter the real modern group via its supported composer UI. Group binding
 // controls capability routes only; the ordinary main model remains unchanged.
 const groupTrigger=page.getByRole('button',{name:/切换配置组/}).first()
 await groupTrigger.click()
 await page.getByRole('menuitem',{name:/PD test group/}).first().click()
 const groupState=()=>configAt(lab.profile).find(row=>row.id==='model-switch')?.config?.sessionGroupState?.find(row=>row.session===id&&row.groupId==='pd-lab')
 record.realGroupEntry=await until(groupState,'actual MS session-group binding')
 await until(async()=> (await groupTrigger.getAttribute('aria-label'))?.includes('PD test group'),'group UI reflects saved binding')
 await expectSelection(id,'localprobe','fixture-a',undefined)
 await chooseModel('fixture-b');await expectSelection(id,'localprobe','fixture-b','high')
 await fake(id,'pd-twin-change','fixture-b','high')
 assert.ok(groupState(),'same-provider switch must preserve real group')
 await until(async()=> (await groupTrigger.getAttribute('aria-label'))?.includes('PD test group'),'group still active after model switch')
 await page.screenshot({path:join(home,'composed-twin-source.png')})
 // MS unload must not remove nested PD decoration. Actual new binding after
 // host recomposition must still choose tie -> high; no forced operation.
 const disable=await rpc('pluginManager/setBundleEnabled',{name:'dsh-model-switch',enabled:false});record.msDisabled={status:disable.status,application:disable.application}
 await until(async()=>{try{return !(await rpc('models/catalog')).groups.some(g=>g.id==='ms-pd-lab')}catch{return false}},'MS twin withdrawn',45000)
 await delay(2500)
 await createInPanel(lab,'workspace-write',false,'pd-workspace-after-ms')
 const second=record.panelSessionId
 await rpc('session/selectModel',{request:{sessionId:second,provider:'localprobe',model:'fixture-a',reasoningEffort:'low'}})
 await expectSelection(second,'localprobe','fixture-a','low')
 await chooseModel('fixture-b');await expectSelection(second,'localprobe','fixture-b','high')
 await fake(second,'pd-after-ms-unload','fixture-b','high')
 // Disable PD too: this host's native switch submits no explicit effort.
 const disablePd=await rpc('pluginManager/setBundleEnabled',{name:'dsh-permission-defaults',enabled:false});record.pdDisabled={status:disablePd.status,application:disablePd.application}
 await openSettings(lab);await waitSettings(lab,async()=>await page.locator('.dsh-pd-row').count()===0,'PD settings removed');await closeSettings(page)
 await createInPanel(lab,'workspace-write',false,'pd-workspace-after-pd')
 const third=record.panelSessionId
 await rpc('session/selectModel',{request:{sessionId:third,provider:'localprobe',model:'fixture-a',reasoningEffort:'low'}})
 await expectSelection(third,'localprobe','fixture-a','low');await chooseModel('fixture-b');await expectSelection(third,'localprobe','fixture-b',undefined)
 await fake(third,'pd-after-both-unload','fixture-b','low')
 record.composedDone=true
}


/** Real Model Switch plan-review execution picker over PD's model directory. */
export async function effortPlan(lab,options) {
  const {page,rpc,home,record}=lab
  assert.ok(options.msTarball)
  await openSettings(lab);await rows(lab,options.version);await closeSettings(page)
  await createInPanel(lab,'workspace-write',false)
  const id=record.panelSessionId
  await rpc('session/selectModel',{request:{sessionId:id,provider:'localprobe',model:'fixture-a',reasoningEffort:'low'}})
  const plan=await rpc('commands/execute',{agentId:id,line:'/plan',submittedAttachments:[]})
  assert.equal(plan.result.kind,'success')
  await rpc('session/prompt',{request:{sessionId:id,requestId:'req-pd-plan-main',mode:'queue',content:[{type:'text',text:'pd-plan-main'}]}})
  const card=page.locator('[data-plan-review-key]').first()
  await card.waitFor({timeout:45000});assert.equal(record.planAttempt?.toolSent,true)
  await page.screenshot({path:join(home,'plan-review-before.png')})
  await card.locator('[aria-label="执行模型"] button').first().click()
  const modelMenu=page.getByRole('menuitem',{name:/^模型/}).first()
  if(await modelMenu.isVisible())await modelMenu.click()
  await page.getByRole('menuitemradio',{name:'fixture-b',exact:true}).click()
  await page.screenshot({path:join(home,'plan-review-candidate.png')})
  await card.getByRole('button',{name:'确认执行',exact:true}).click()
  const next=await until(async()=>{const n=(await rpc('session/projections',{request:{sessionId:id}})).values.modelSelection?.next;return n?.provider==='localprobe'&&n.model==='fixture-b'&&n.reasoningEffort==='high'&&n},'plan commit high')
  const call=await until(()=>record.effortCalls?.find(c=>c.kind==='main'&&c.marker==='pd-plan-main'&&c.model==='fixture-b'),'plan execution loopback')
  assert.equal(call.reasoning_effort,'high');record.planExecution=next
  await until(async()=>!(await list(rpc)).find(row=>row.sessionId===id)?.running,'plan execution settles')
  assert.deepEqual(readEvents(home,id).filter(e=>e.type==='model/selection').at(-1).data,next)
  record.planPassed=true
}
