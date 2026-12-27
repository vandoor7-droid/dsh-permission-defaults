import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from 'playwright-core'
import { load, dump } from 'js-yaml'
import { Decompress } from 'fzstd'

export const pkg = 'dsh-permission-defaults'
export const readJson = path => JSON.parse(readFileSync(path, 'utf8'))
export const sha256 = path => createHash('sha256').update(readFileSync(path)).digest('hex')

export async function until(read, description, timeout = 15000) {
  const end = Date.now() + timeout
  do {
    const result = await read()
    if (result) return result
    await delay(100)
  } while (Date.now() < end)
  throw new Error('Timeout waiting for ' + description)
}

// Do not pass through DSH session state, provider credentials or the user's HOME.
function isolatedEnvironment(home) {
  const env = {}
  for (const key of ['PATH', 'PATHEXT', 'SystemRoot', 'WINDIR', 'ComSpec', 'SystemDrive',
    'ProgramFiles', 'ProgramFiles(x86)', 'ProgramData', 'LANG', 'LC_ALL']) {
    if (process.env[key]) env[key] = process.env[key]
  }
  const tmp = join(home, 'tmp')
  const user = join(home, 'user')
  const dirs = {
    HOME: user, USERPROFILE: user, LOCALAPPDATA: join(user, 'local'), APPDATA: join(user, 'roaming'),
    TEMP: tmp, TMP: tmp, TMPDIR: tmp, XDG_CONFIG_HOME: join(user, 'config'), XDG_CACHE_HOME: join(user, 'cache'),
  }
  for (const path of Object.values(dirs)) mkdirSync(path, { recursive: true })
  return { ...env, ...dirs, CI: 'true', DSH_HOME: home, PROBE_API_KEY: 'virtual-only',
    npm_config_registry: 'https://registry.npmjs.org/', NO_PROXY: '127.0.0.1,localhost,::1' }
}

async function cliRun(cli, args, options) {
  const child = spawn(process.execPath, [cli, ...args], { ...options, timeout: 90000 })
  let output = ''
  for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { output += chunk })
  const [code] = await once(child, 'close')
  assert.equal(code, 0, output.slice(-1600))
  return output
}

export function configAt(profile) {
  return load(readFileSync(join(profile, 'cordis.patch.yml'), 'utf8'))
}

export async function startLab(options, record, exercise) {
  const { root, version, tarball, browser, control, auto = true, preset, team, nativeOn, official } = options
  const home = mkdtempSync(join(root, 'run-'))
  const profile = join(home, 'profiles', 'lab')
  mkdirSync(profile, { recursive: true })
  const cliDir = resolve(options.hosts, version, 'node_modules/@deepseek-ai/dsh')
  const cli = join(cliDir, 'lib/bin.js')
  const env = isolatedEnvironment(home)
  const spawnOptions = { cwd: home, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }
  const probe = createServer((req, res) => {
    record.modelRequests++
    res.writeHead(400, { 'content-type': 'application/json' })
    res.end('{"error":{"message":"Unexpected model request in a no-inference test"}}')
  })
  let host, edge, page
  let stdout = '', stderr = ''
  record.modelRequests = 0
  record.exceptions = []
  record.consoleErrors = []
  record.externalRequests = []
  record.home = home
  try {
    probe.listen(0, '127.0.0.1')
    await once(probe, 'listening')
    const baseURL = 'http://127.0.0.1:' + probe.address().port + '/v1'
    const bundles = ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app']
    if (auto) bundles.push('@deepseek-ai/dsh-experimental-auto-review')
    const manifest = join(profile, 'package.json')
    writeFileSync(manifest, JSON.stringify({ name: 'pd-host-test', private: true, dependencies: {},
      dsh: { profile: { bundles } } }, null, 2) + '\n')
    const patch = [
      { id: 'llm-pi-ai', name: '@deepseek-ai/dsh-llm-pi-ai', config: { providers: {
        localprobe: { displayName: 'Local probe', apiKeyEnv: 'PROBE_API_KEY', api: 'openai-completions', baseURL,
          models: [{ id: 'fixture', name: 'fixture', contextWindow: 128000, maxTokens: 8192, input: ['text'] }] },
      } } },
      { id: 'agent-default-model', name: '@deepseek-ai/dsh-agent-default-model', config: {
        provider: 'localprobe', model: 'fixture',
      } },
    ]
    // Acknowledge the official preview notice in the isolated profile so it
    // does not repeatedly intercept unrelated settings/panel interactions.
    patch.push({ id: 'ui-settings-general', name: '@deepseek-ai/dsh-client-ui-settings-general', config: {
      welcomeNoticeVersion: '2026-09-28.1',
    } })
    if (nativeOn) patch.push({ id: 'agent-team', name: '@deepseek-ai/dsh-agent-team', config: { defaultEnabled: true } })
    if (official) patch.push({ id: 'permission', name: '@deepseek-ai/dsh-permission-presets', config: {
      defaultPreset: official, presets: {
        'read-only': { sandbox: 'read-only', approval: 'ask' },
        'workspace-write': { sandbox: 'workspace-write', approval: 'ask' },
        'danger-full-access': { sandbox: 'danger-full-access', approval: 'never' },
      },
    } })
    if (preset || team) patch.push({ id: 'permission-defaults', name: pkg, config: { defaultPreset: preset || '', defaultTeamMode: team || '' } })
    writeFileSync(join(profile, 'cordis.yml'), '[]\n')
    writeFileSync(join(profile, 'cordis.patch.yml'), dump(patch, { lineWidth: -1 }))
    const cliVersion = await cliRun(cli, ['--version'], spawnOptions)
    assert.equal(readJson(join(cliDir, 'package.json')).version, version)
    assert.ok(cliVersion.includes(version), 'CLI version mismatch: ' + cliVersion)
    if (!control) {
      await cliRun(cli, ['plugin', '--profile', 'lab', 'add', tarball, '--ignore-scripts', '--prefer-offline',
        '--cache-dir', join(options.store, 'metadata'),
        '--store-dir', options.store], spawnOptions)
      assert.deepEqual(readJson(manifest).dsh.profile.bundles, [...bundles, pkg])
      assert.equal(readJson(join(profile, 'node_modules', pkg, 'package.json')).version, options.pluginVersion)
    }
    // Keep the generated local access token and cookie in memory only.
    host = spawn(process.execPath, [cli, '--profile', 'lab', '--host', '127.0.0.1', '--port', '0', '--no-open'], spawnOptions)
    const closed = once(host, 'close')
    host.stdout.on('data', chunk => { stdout += chunk })
    host.stderr.on('data', chunk => { stderr += chunk })
    const url = await until(() => {
      if (host.exitCode !== null) throw Error('Host exited: ' + stderr.slice(-800))
      return stdout.match(/http:\/\/127\.0\.0\.1:\d+\/\?token=[\w-]+/)?.[0]
    }, 'isolated host URL', 60000)
    const origin = new URL(url).origin
    const bootstrap = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(10000) })
    const cookie = bootstrap.headers.getSetCookie().map(line => line.split(';', 1)[0]).join('; ')
    assert.ok(cookie)
    const rpc = async (method, args = {}) => {
      const response = await fetch(origin + '/api/' + method, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(25000),
        headers: { 'content-type': 'application/json', cookie },
        body: JSON.stringify({ type: 'client-request', rpcId: randomUUID(), method, payload: { args } }),
      })
      const { result } = await response.json()
      if (!result?.ok) throw Error(method + ' ' + response.status + ' ' + JSON.stringify(result?.error))
      return result.value
    }

    // Edge requires the real Windows system paths to recognize Playwright's
    // fresh non-default browser data directory. Pass no app credentials.
    const browserEnv = process.platform === 'win32'
      ? Object.fromEntries(Object.entries(process.env).filter(([key]) =>
        /^(PATH|PATHEXT|SystemRoot|WINDIR|ComSpec|SystemDrive|ProgramFiles.*|ProgramData|CommonProgramFiles.*|LOCALAPPDATA|APPDATA|USERPROFILE|HOMEDRIVE|HOMEPATH|TEMP|TMP|USERNAME|USERDOMAIN|PROCESSOR_ARCHITECTURE|OS)$/i.test(key)))
      : env
    edge = await chromium.launch({ executablePath: browser, headless: true, env: browserEnv,
      chromiumSandbox: process.platform === 'win32', args: [
      '--disable-gpu', '--headless=new',
      '--disable-background-networking', '--disable-sync', '--no-first-run', '--no-default-browser-check',
    ] })
    record.browser = edge.version()
    const context = await edge.newContext({ locale: 'zh-CN', viewport: { width: 1600, height: 1100 }, serviceWorkers: 'block' })
    await context.route('**/*', route => {
      const dest = new URL(route.request().url())
      if (dest.origin === origin) return route.continue()
      record.externalRequests.push(dest.hostname)
      return route.abort()
    })
    page = await context.newPage()
    page.setDefaultTimeout(15000)
    page.on('pageerror', error => record.exceptions.push(error.name + ': ' + error.message))
    page.on('console', message => {
      if (message.type() === 'error' || /SlotAssemblyError|before registration/i.test(message.text())) {
        record.consoleErrors.push(message.text().slice(0, 500))
      }
    })
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 })
    await exercise({ page, rpc, profile, home, patch, record })
    await edge.close()
    edge = undefined
    if (host.exitCode !== null) throw Error('Unexpected host exit')
    host.kill()
    await closed
  } catch (error) {
    if (page && !page.isClosed()) {
      await page.screenshot({ path: join(home, 'failure.png'), timeout: 3000 }).catch(() => {})
    }
    throw error
  } finally {
    if (edge) await edge.close().catch(() => {})
    if (host && host.exitCode === null && !host.killed) {
      const stop = once(host, 'close')
      host.kill()
      await stop
    }
    probe.closeAllConnections()
    probe.close()
    record.stderrBytes = Buffer.byteLength(stderr)
    if (stderr) writeFileSync(join(home, 'host.err'), stderr)
    record.hostErrors = stdout.split(/\r?\n/).filter(line => /SlotAssemblyError|before registration|\[E\]/i.test(line)).length
  }
  assert.equal(record.modelRequests, 0, 'model requests')
  assert.deepEqual(record.externalRequests, [], 'external browser request attempts')
  assert.equal(record.stderrBytes, 0, 'Host stderr')
  assert.equal(record.hostErrors, 0, 'host errors')
  assert.deepEqual(record.exceptions, [], 'browser runtime exceptions')
  assert.deepEqual(record.consoleErrors, [], 'browser console errors')
}

export function readEvents(home, sessionId) {
  const sessions = join(home, 'sessions')
  if (!existsSync(sessions)) return []
  const file = readdirSync(sessions, { recursive: true }).find(name =>
    name.includes(sessionId) && name.endsWith('session.v4.jsonl.zstd'))
  if (!file) return []
  const chunks = []
  const stream = new Decompress(chunk => chunks.push(Buffer.from(chunk)))
  stream.push(readFileSync(join(sessions, file)), true)
  return Buffer.concat(chunks).toString('utf8').split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line))
}
