#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
const fail = (message) => { console.error('pack check failed: ' + message); process.exit(1) }

if (pkg.name !== 'dsh-permission-defaults') fail('unexpected package name')
if (pkg.version !== '0.2.2') fail('unexpected package version')
if (pkg.private === true) fail('package must be publishable')
if (pkg.publishConfig?.access !== 'public') fail('publishConfig.access must be public')

const args = ['pack', '--dry-run', '--json', '--ignore-scripts']
const result = spawnSync('npm', args, {
  cwd: root,
  encoding: 'utf8',
  shell: process.platform === 'win32',
  env: { ...process.env, npm_config_loglevel: 'error' },
})
if (result.status !== 0) fail('npm pack --dry-run failed: ' + (result.stderr || result.stdout).slice(0, 800))
let parsed
try { parsed = JSON.parse(result.stdout) } catch { fail('cannot parse npm pack JSON output') }
const files = (Array.isArray(parsed) ? parsed[0]?.files : parsed?.files) ?? []
const paths = files.map(entry => typeof entry === 'string' ? entry : entry.path).filter(Boolean)
if (paths.length === 0) fail('pack produced no file list')

const required = [
  'package.json', 'index.js', 'client.js', 'lib/policy.js', 'lib/reannounce.js', 'lib/team-policy.js', 'cordis.patch.yml',
  'locale/zh.json', 'locale/en.json', 'icon.svg', 'README.md', 'CHANGELOG.md', 'LICENSE',
]
for (const file of required) if (!paths.includes(file)) fail('missing required packed file: ' + file)
const forbidden = /(^|\/)(tests?|scripts?|evidence|node_modules|\.github|\.git)(\/|$)|\.env(?:\.|$)|\.tgz$|\.bak-?/i
for (const file of paths) if (forbidden.test(file)) fail('forbidden file in package: ' + file)

// No local absolute paths or obvious secrets may ship in packed text files.
const textFiles = paths.filter(file => /\.(js|json|yml|yaml|md|svg)$/i.test(file))
const leak = /(?:[A-Za-z]:[\\/](?:Users|项目|dsh-artifacts)|sk-[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{20,}|BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY)/
for (const file of textFiles) {
  const text = fs.readFileSync(path.join(root, file), 'utf8')
  if (leak.test(text)) fail('possible local path or credential in packed file: ' + file)
}

console.log('pack check OK: ' + paths.length + ' files: ' + paths.join(', '))
