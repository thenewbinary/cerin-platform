// Run through OpenAB's operator-gated `_openab/runtime/login`.
// Gemini CLI signs in with a Google / Gemini subscription over its native ACP
// server: `authenticate({ methodId: 'oauth-personal' })` with `NO_BROWSER=true`
// prints the Google OAuth URL and waits for the authorization code on stdin,
// then writes the credential under `$HOME/.gemini/oauth_creds.json` (forced to
// file storage via `GEMINI_FORCE_FILE_STORAGE=true` so it stays isolated from
// the host OS keychain).
import { spawn } from 'node:child_process'
import { stat } from 'node:fs/promises'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { pathToFileURL } from 'node:url'
import { stripVTControlCharacters } from 'node:util'

const HOME = process.env.CERIN_AGENT_HOME || process.env.HOME || '/home/node'
const GEMINI = process.env.CERIN_AGENT_EXECUTABLE || 'gemini'

/** Where Gemini CLI writes its Google OAuth token when file storage is forced. */
export function geminiAuthFile(home) {
  return join(home, '.gemini', 'oauth_creds.json')
}

/** Extracts the Google OAuth authorize URL once delimited by trailing whitespace. */
export function authorizePrompt(output) {
  for (const [candidate] of stripVTControlCharacters(output).matchAll(
    /https:\/\/[^\s<>]+(?=\s)/gu,
  )) {
    try {
      const url = new URL(candidate)
      if (
        url.hostname === 'accounts.google.com' &&
        ['/o/oauth2/auth', '/o/oauth2/v2/auth'].includes(url.pathname) &&
        !url.username &&
        !url.password &&
        !url.port
      ) {
        return url.href
      }
    } catch {
      /* Wait for a complete URL. */
    }
  }

  return null
}

export async function runGeminiLogin({
  executable = GEMINI,
  home = HOME,
  env = process.env,
  input = process.stdin,
  emit = (frame) => process.stdout.write(`${JSON.stringify(frame)}\n`),
  signal,
} = {}) {
  if (signal?.aborted) throw new Error('Gemini CLI login cancelled')
  const child = spawn(executable, ['--acp'], {
    // Only minimal env: never leak gateway transport keys or session tokens.
    env: {
      ...Object.fromEntries(
        ['PATH', 'SystemRoot'].flatMap((key) => (env[key] ? [[key, env[key]]] : [])),
      ),
      HOME: home,
      USERPROFILE: home,
      GEMINI_CLI_HOME: home,
      GEMINI_FORCE_FILE_STORAGE: 'true',
      NO_BROWSER: 'true',
      TERM: 'dumb',
    },
    stdio: ['pipe', 'pipe', 'pipe'],
    detached: process.platform !== 'win32',
  })

  const send = (id, method, params) => {
    try {
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`)
    } catch {
      /* Child exited. */
    }
  }

  let output = ''
  let announced = false
  let cancelled = false

  const scanForUrl = (chunk) => {
    if (announced) return
    output = (output + chunk.toString()).slice(-16_384)
    const url = authorizePrompt(output)
    if (url) {
      announced = true
      emit({ type: 'authorize', url })
    }
  }

  const stop = () => {
    cancelled = true
    try {
      if (process.platform !== 'win32' && child.pid) process.kill(-child.pid, 'SIGKILL')
      else child.kill()
    } catch {
      /* Already gone. */
    }
  }

  const signedIn = new Promise((resolve) => {
    let stdoutBuf = ''

    child.stdout.on('data', (chunk) => {
      const text = chunk.toString()

      scanForUrl(text)
      stdoutBuf += text
      const parts = stdoutBuf.split('\n')

      stdoutBuf = parts.pop() ?? ''
      for (const line of parts) {
        const start = line.indexOf('{"jsonrpc"')
        let reply

        try {
          reply = JSON.parse(start >= 0 ? line.slice(start) : line)
        } catch {
          continue
        }
        if (reply.id === 1) send(2, 'authenticate', { methodId: 'oauth-personal' })
        if (reply.id === 2) resolve(!reply.error)
      }
    })
    child.stderr.on('data', scanForUrl)
    child.once('error', () => resolve(false))
    child.once('close', () => resolve(false))
  })

  const lines = createInterface({ input })

  lines.on('line', (line) => {
    const code = line.trim()

    if (announced && code && code.length <= 4096) {
      try {
        child.stdin.write(`${code}\n`)
      } catch {
        /* Child exited. */
      }
    }
  })
  lines.on('close', stop)
  child.stdin.on('error', () => {})

  const timeout = setTimeout(stop, 15 * 60_000)

  signal?.addEventListener('abort', stop, { once: true })
  send(1, 'initialize', { protocolVersion: 1, clientCapabilities: {} })

  try {
    const ok = await signedIn

    if (!ok || cancelled) throw new Error('Gemini CLI login did not complete')
    const credential = await stat(geminiAuthFile(home)).catch(() => null)

    if (!credential?.isFile() || credential.size === 0) {
      throw new Error('Gemini CLI login did not write credential file')
    }
    emit({ type: 'authenticated' })
  } finally {
    clearTimeout(timeout)
    signal?.removeEventListener('abort', stop)
    lines.removeListener('close', stop)
    lines.close()
    stop()
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const controller = new AbortController()

  for (const event of ['SIGTERM', 'SIGINT']) process.once(event, () => controller.abort())
  process.stdout.on('error', () => controller.abort())
  try {
    await runGeminiLogin({ signal: controller.signal })
  } catch {
    process.stdout.write(`${JSON.stringify({ type: 'error', reason: 'failed' })}\n`)
    process.exitCode = 1
  }
}
