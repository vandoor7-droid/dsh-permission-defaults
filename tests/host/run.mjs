import assert from 'node:assert/strict'
import { resolve, join } from 'node:path'
import { mkdirSync, writeFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { startLab } from './lab.mjs'
import * as scenarios from './scenarios.mjs'

const versions = ['0.2.2-rc.5','0.3.0-rc.4','0.3.0-rc.5','0.4.0-alpha.1','0.4.0-rc.1','0.4.0-rc.2','0.4.0-alpha.3','0.4.1-alpha.1','0.4.1-alpha.2']
const { values: args } = parseArgs({ options: {
  root: { type: 'string' }, hosts: { type: 'string' }, store: { type: 'string' },
  tarball: { type: 'string' }, browser: { type: 'string' }, 'plugin-version': { type: 'string' },
  version: { type: 'string' }, scenario: { type: 'string', default: 'baseline' },
  'ms-tarball': { type:'string' }, 'ms-order': {type:'string', default:'pd-first'},
  kind: { type: 'string', default: 'plugin' }, preset: { type: 'string', default: '' },
  team: { type: 'string', default: '' }, repeats: { type: 'string', default: '1' },
} })
for (const field of ['root','hosts','store','tarball','browser','plugin-version','version']) assert.ok(args[field], '--' + field + ' required')
assert.ok(versions.includes(args.version), 'known host version required')
assert.ok(['baseline','configure','configureAuto','nativeAutoSettings','hotAuto','effort','effortMixed','effortPlan'].includes(args.scenario), 'unknown scenario')
assert.ok(['plugin','panel','control','nativeOn','conflict','noauto','nativeAutoControl','nativeAutoFollow','nativeAutoOverride','nativeAutoAbsent'].includes(args.kind), 'unknown kind')
assert.ok(Number.isInteger(Number(args.repeats)) && Number(args.repeats) > 0, 'positive repeats required')
const root = resolve(args.root)
mkdirSync(root, { recursive: true })
const opts = { root, hosts: resolve(args.hosts), store: resolve(args.store), tarball: resolve(args.tarball),
  browser: resolve(args.browser), pluginVersion: args['plugin-version'], version: args.version,
  preset: args.preset, team: args.team, auto: args.kind !== 'noauto' && args.kind !== 'nativeAutoAbsent', control: args.kind === 'control' || args.kind === 'nativeAutoControl',
  effort: args.scenario.startsWith('effort'),
  planFixture: args.scenario === 'effortPlan',
  ...(args['ms-tarball'] ? { msTarball:resolve(args['ms-tarball']), msOrder:args['ms-order'] } : {}),
  panel: args.kind === 'panel', nativeOn: args.kind === 'nativeOn' || args.kind === 'nativeAutoOverride' || args.kind === 'nativeAutoControl', official: args.kind === 'conflict' ? 'read-only' : args.kind.startsWith('nativeAuto') ? 'auto' : undefined }
for(let i = 0; i < Number(args.repeats); i++) {
  const record = { version: args.version, scenario: args.scenario, kind: args.kind, i }
  try {
    await startLab(opts, record, async context => {
      try { await scenarios[args.scenario](context, opts) }
      catch(error) {
        const { page, home } = context
        const trace = await page.evaluate(() => ({
          text: document.body.innerText.slice(-1400),
          buttons: Array.from(document.querySelectorAll('button')).filter(b => b.getBoundingClientRect().width)
            .map(b => [b.innerText.slice(0, 35), b.ariaLabel, b.title, b.closest('[data-slot]')?.dataset.slot]),
          rows: Array.from(document.querySelectorAll('.dsh-pd-row')).map(r => [r.innerText, r.closest('[data-slot]')?.dataset.slot]),
        })).catch(() => ({}))
        writeFileSync(join(home, 'trace.json'), JSON.stringify(trace, null, 2))
        throw error
      }
    })
    record.ok = true
  } catch(error) {
    record.ok = false
    record.error = error.stack?.replace(/token=[\w-]+/g, 'token=REDACTED').slice(0, 2000)
    process.exitCode = 1
  } finally { console.log(JSON.stringify(record)) }
}
