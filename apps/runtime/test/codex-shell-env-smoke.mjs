import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'

import { cerinCodexSessionConfig } from '../image/codex-acp/session-config.mjs'

const binary = process.argv[2]

if (!binary) throw new Error('Usage: node test/codex-shell-env-smoke.mjs <codex binary>')
const base = mkdtempSync(join(tmpdir(), 'cerin-codex-shell-smoke-'))

mkdirSync(join(base, '.codex'))
const processEnv = {
  PATH: process.env.PATH,
  HOME: base,
  CODEX_HOME: join(base, '.codex'),
  OPENAB_ACP_AUTH_KEY: 'synthetic-transport-key',
  UNSCOPED_SESSION_MARKER: 'synthetic-unscoped-value',
  CERIN_TOKEN: 'stale-actor',
  GOMEMLIMIT: '6GiB',
  NODE_OPTIONS: '--max-old-space-size=6144',
  GOFLAGS: '-p=2',
  MAKEFLAGS: '-j2',
  BASH_ENV: '/opt/cerin-runtime/runtime-guard.sh',
  // What openab passes the adapter on Windows (#3496).
  ...Object.fromEntries(
    ['SystemRoot', 'SystemDrive', 'ComSpec', 'PATHEXT'].flatMap((key) =>
      process.env[key] ? [[key, process.env[key]]] : [],
    ),
  ),
}
const { shell_environment_policy: policy } = cerinCodexSessionConfig(
  {},
  {
    'ai.cerin/codex': { env: { CERIN_TOKEN: 'scoped-actor', CERIN_SESSION_ID: 'shell-smoke' } },
  },
  processEnv,
)
const overrides = [
  '-c',
  `shell_environment_policy.inherit=${JSON.stringify(policy.inherit)}`,
  ...Object.entries(policy.set).flatMap(([key, value]) => [
    '-c',
    `shell_environment_policy.set.${key}=${JSON.stringify(value)}`,
  ]),
]
const child = spawn(resolve(binary), ['app-server', ...overrides], {
  cwd: base,
  env: processEnv,
  stdio: ['pipe', 'pipe', 'pipe'],
})
const exited = once(child, 'exit')
let next = 0
const pending = new Map()
let stderr = ''

child.stderr.on('data', (data) => {
  stderr += data
})
createInterface({ input: child.stdout }).on('line', (line) => {
  const message = JSON.parse(line)
  const resolve = pending.get(message.id)

  if (resolve) {
    pending.delete(message.id)
    resolve(message)
  }
})
const rpc = async (method, params) => {
  const id = ++next
  const response = new Promise((resolve) => pending.set(id, resolve))

  child.stdin.write(`${JSON.stringify({ id, method, params })}\n`)
  const result = await Promise.race([
    response,
    exited.then(([code]) => {
      throw new Error(`Codex exited (${code}): ${stderr}`)
    }),
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error(`Timeout ${method}: ${stderr}`)), 75000).unref(),
    ),
  ])

  assert.equal(result.error, undefined, JSON.stringify(result.error))

  return result.result
}

try {
  await rpc('initialize', { clientInfo: { name: 'cerin-shell-smoke', version: '1' } })
  const command =
    process.platform === 'win32'
      ? [
          `${process.env.SystemRoot}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`,
          '-NoProfile',
          '-Command',
          // A bare string, not Write-Output: resolving a cmdlet auto-loads its
          // module, and without the runner's module analysis cache that takes
          // 20 to 60+ s (#5290).
          'if ($env:CERIN_TOKEN -ne "scoped-actor" -or $env:OPENAB_ACP_AUTH_KEY) { exit 3 }; "CERIN_OK"',
        ]
      : [
          '/bin/sh',
          '-c',
          'test -z "${OPENAB_ACP_AUTH_KEY+x}" && test -z "${UNSCOPED_SESSION_MARKER+x}" && test "$CERIN_TOKEN" = scoped-actor && test "$GOMEMLIMIT" = 6GiB && test "$NODE_OPTIONS" = --max-old-space-size=6144 && test "$GOFLAGS" = -p=2 && test "$MAKEFLAGS" = -j2 && test "$BASH_ENV" = /opt/cerin-runtime/runtime-guard.sh && test "$HOME" = "$CERIN_SESSION_HOME" && test "$GH_CONFIG_DIR" = "$HOME/.config/gh" && test "$CLOUDSDK_CONFIG" = "$HOME/.config/gcloud" && command -v sh >/dev/null',
        ]
  const started = Date.now()
  const result = await rpc('command/exec', {
    command,
    cwd: base,
    sandboxPolicy: { type: 'dangerFullAccess' },
    timeoutMs: 60000,
  })

  console.log(`exit ${result.exitCode} after ${Date.now() - started} ms: ${result.stdout.trim()}`)
  assert.equal(result.exitCode, 0, `Codex shell environment isolation failed: ${result.stderr}`)
  if (process.platform === 'win32') assert.match(result.stdout, /CERIN_OK/u)
  console.log(
    'PASS real Codex App Server shell: no transport key or unscoped env; scoped credentials and CLI environment available',
  )
} finally {
  child.stdin.end()
  child.kill()
  await exited
  // Windows keeps the directory locked for a moment after Codex exits.
  rmSync(base, { recursive: true, force: true, maxRetries: 10 })
}
