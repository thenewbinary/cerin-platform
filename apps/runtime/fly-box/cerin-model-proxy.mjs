#!/usr/bin/env node
// Local loopback proxy + atomic OpenCode config writer for Cerin Managed Models
// inside a Cerin Box. Reads the live conversation token from OPENAB_CREDENTIALS_DIR
// on every request so long-lived OpenCode sessions pick up rotated CERIN_TOKENs
// without restarting.
import { timingSafeEqual } from 'node:crypto'
import { once } from 'node:events'
import {
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const DEFAULT_PORT = 43119
const ALLOWED_PATH_PREFIX = '/v1/'
const MAX_BODY_BYTES = 10 * 1024 * 1024

/** Strips JSONC comments and trailing commas strictly outside string literals. */
export function stripJsonc(text) {
  let noComments = ''
  let inString = false
  let escaped = false
  let i = 0

  while (i < text.length) {
    const ch = text[i]
    const next = text[i + 1]

    if (inString) {
      noComments += ch
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === '"') inString = false
      i += 1
      continue
    }

    if (ch === '"') {
      inString = true
      noComments += ch
      i += 1
      continue
    }
    if (ch === '/' && next === '/') {
      noComments += ' '
      i += 2
      while (i < text.length && text[i] !== '\n') i += 1
      continue
    }
    if (ch === '/' && next === '*') {
      const end = text.indexOf('*/', i + 2)

      if (end === -1) throw new SyntaxError('Unterminated block comment in JSONC')
      noComments += ' '
      i = end + 2
      continue
    }
    noComments += ch
    i += 1
  }

  let out = ''

  inString = false
  escaped = false
  for (let idx = 0; idx < noComments.length; idx += 1) {
    const ch = noComments[idx]

    if (inString) {
      out += ch
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === '"') inString = false
      continue
    }
    if (ch === '"') {
      inString = true
      out += ch
      continue
    }
    if (ch === ',') {
      let look = idx + 1

      while (look < noComments.length && /\s/u.test(noComments[look])) look += 1
      if (noComments[look] === '}' || noComments[look] === ']') continue
    }
    out += ch
  }

  return out
}

export function parseJsonc(text) {
  let parsed

  try {
    parsed = JSON.parse(text)
  } catch {
    parsed = JSON.parse(stripJsonc(text))
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('OpenCode config must be a JSON object')
  }

  return parsed
}

/**
 * Safely merges Cerin's managed model provider into an OpenCode config file.
 * - Initializes `{}` ONLY when the file does not exist (`ENOENT`).
 * - Preserves existing config untouched if reading or parsing fails.
 * - Writes atomically with mode 0600.
 */
export function writeCerinOpenCodeConfig({ file, proxyUrl, proxySecret }) {
  let current = {}

  try {
    current = parseJsonc(readFileSync(file, 'utf8'))
  } catch (error) {
    if (error && typeof error === 'object' && error.code === 'ENOENT') {
      current = {}
    } else {
      const detail = error instanceof Error ? error.message : String(error)

      process.stderr.write(
        `cerin-fly-box: preserving existing opencode.json (could not parse: ${detail})\n`,
      )

      return false
    }
  }

  const providers =
    current.provider && typeof current.provider === 'object' && !Array.isArray(current.provider)
      ? { ...current.provider }
      : {}

  providers.cerin = {
    npm: '@ai-sdk/openai-compatible',
    name: 'Cerin AI',
    options: {
      baseURL: `${proxyUrl.replace(/\/+$/u, '')}/v1`,
      apiKey: proxySecret,
      headers: {
        'x-cerin-credentials-dir': '{env:OPENAB_CREDENTIALS_DIR}',
        'x-cerin-fallback-token': '{env:CERIN_TOKEN}',
        'x-cerin-conversation-id': '{env:CERIN_SESSION_ID}',
        connection: 'close',
      },
    },
    models: {
      auto: { name: 'Cerin Auto' },
      fast: { name: 'Cerin Fast' },
      pro: { name: 'Cerin Pro' },
      coder: { name: 'Cerin Coder' },
    },
  }

  const existingDisabled = Array.isArray(current.disabled_providers)
    ? current.disabled_providers.filter((item) => typeof item === 'string' && item.trim())
    : []
  const disabledProviders = Array.from(new Set([...existingDisabled, 'opencode']))
  const keepModel =
    typeof current.model === 'string' &&
    current.model.trim() &&
    !current.model.trim().startsWith('opencode/')
  const keepSmallModel =
    typeof current.small_model === 'string' &&
    current.small_model.trim() &&
    !current.small_model.trim().startsWith('opencode/')

  const next = {
    ...current,
    model: keepModel ? current.model : 'cerin/auto',
    small_model: keepSmallModel ? current.small_model : 'cerin/fast',
    disabled_providers: disabledProviders,
    provider: providers,
  }

  const dir = path.dirname(file)
  const tmp = path.join(dir, `.opencode.json.${process.pid}.${Date.now()}.tmp`)

  mkdirSync(dir, { recursive: true, mode: 0o700 })
  try {
    writeFileSync(tmp, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 })
    renameSync(tmp, file)
  } catch (error) {
    try {
      unlinkSync(tmp)
    } catch {
      // Ignore cleanup errors.
    }
    throw error
  }

  return true
}

function isWithinRoots(candidate, allowedRoots) {
  let resolved

  try {
    resolved = realpathSync(candidate)
  } catch {
    return null
  }
  for (const root of allowedRoots) {
    let resolvedRoot

    try {
      resolvedRoot = realpathSync(root)
    } catch {
      continue
    }
    if (resolved === resolvedRoot || resolved.startsWith(`${resolvedRoot}${path.sep}`)) {
      return resolved
    }
  }

  return null
}

/** Reads the live CERIN_TOKEN from OPENAB_CREDENTIALS_DIR, falling back only when absent. */
export function resolveSessionToken({ credentialsDir, fallbackToken, allowedRoots }) {
  if (typeof credentialsDir === 'string' && credentialsDir.trim()) {
    const safeDir = isWithinRoots(credentialsDir.trim(), allowedRoots)

    if (safeDir) {
      try {
        const live = readFileSync(path.join(safeDir, 'CERIN_TOKEN'), 'utf8').trim()

        if (live) return live
      } catch {
        // Missing or revoked file: fall through only if fallback is present.
      }
    }
  }

  return typeof fallbackToken === 'string' && fallbackToken.trim() ? fallbackToken.trim() : null
}

function secretMatches(header, expected) {
  if (typeof header !== 'string' || !header.startsWith('Bearer ')) return false
  const got = Buffer.from(header.slice('Bearer '.length))
  const want = Buffer.from(expected)

  return got.length === want.length && timingSafeEqual(got, want)
}

function sendJson(res, status, message) {
  res.writeHead(status, { 'content-type': 'application/json', connection: 'close' })
  res.end(JSON.stringify({ error: { message } }))
}

function resolveConversationId(header) {
  if (typeof header !== 'string') return null
  const trimmed = header.trim()

  if (!trimmed || (trimmed.startsWith('{env:') && trimmed.endsWith('}'))) return null

  return trimmed
}

export function createCerinModelProxy({
  apiUrl,
  teamId,
  proxySecret,
  allowedRoots,
  fetchFn = fetch,
}) {
  const upstreamBase = `${apiUrl.replace(/\/+$/u, '')}/teams/${encodeURIComponent(teamId)}/model-router`

  const server = createServer(async (req, res) => {
    const abortController = new AbortController()
    const abortOnClose = () => {
      if (!res.writableEnded) abortController.abort()
    }

    res.on('close', abortOnClose)
    try {
      if (!secretMatches(req.headers.authorization, proxySecret)) {
        sendJson(res, 401, 'Unauthorized')

        return
      }
      const reqUrl = req.url || '/'

      if (!reqUrl.startsWith(ALLOWED_PATH_PREFIX) || reqUrl.includes('..')) {
        sendJson(res, 404, 'Not found')

        return
      }
      const token = resolveSessionToken({
        credentialsDir: req.headers['x-cerin-credentials-dir'],
        fallbackToken: req.headers['x-cerin-fallback-token'],
        allowedRoots,
      })

      if (!token) {
        sendJson(res, 401, 'Missing active Cerin session credential')

        return
      }

      const chunks = []
      let bodyBytes = 0

      for await (const chunk of req) {
        bodyBytes += chunk.length
        if (bodyBytes > MAX_BODY_BYTES) {
          sendJson(res, 413, 'Request body too large')

          return
        }
        chunks.push(chunk)
      }
      const body = chunks.length > 0 ? Buffer.concat(chunks) : undefined
      const headers = new Headers()

      if (typeof req.headers['content-type'] === 'string') {
        headers.set('content-type', req.headers['content-type'])
      }
      if (typeof req.headers['anthropic-version'] === 'string') {
        headers.set('anthropic-version', req.headers['anthropic-version'])
      }
      if (typeof req.headers.accept === 'string') {
        headers.set('accept', req.headers.accept)
      }
      const conversationId = resolveConversationId(req.headers['x-cerin-conversation-id'])

      if (conversationId) {
        headers.set('x-cerin-conversation-id', conversationId)
      }
      headers.set('authorization', `Bearer ${token}`)

      const upstream = await fetchFn(`${upstreamBase}${reqUrl}`, {
        method: req.method || 'POST',
        headers,
        body: req.method === 'GET' || req.method === 'HEAD' ? undefined : body,
        redirect: 'error',
        signal: abortController.signal,
      })

      const outHeaders = {}
      let isEventStream = false

      for (const [name, value] of upstream.headers.entries()) {
        const lower = name.toLowerCase()

        if (
          lower === 'transfer-encoding' ||
          lower === 'connection' ||
          lower === 'keep-alive' ||
          lower === 'content-encoding' ||
          lower === 'content-length'
        ) {
          continue
        }
        if (lower === 'content-type' && value.toLowerCase().includes('text/event-stream')) {
          isEventStream = true
        }
        outHeaders[name] = value
      }
      // Close each loopback HTTP/1.1 connection cleanly after the final chunk so
      // Bun's fetch pool (used by OpenCode) never stalls on reused chunked SSE sockets.
      outHeaders.connection = 'close'
      if (isEventStream) {
        outHeaders['cache-control'] = 'no-cache, no-transform'
        outHeaders['x-accel-buffering'] = 'no'
      }
      res.writeHead(upstream.status, outHeaders)
      res.flushHeaders()
      if (!upstream.body) {
        res.end()

        return
      }
      const reader = upstream.body.getReader()

      try {
        while (true) {
          const { done, value } = await reader.read()

          if (done) break
          if (res.destroyed || res.writableEnded) {
            await reader.cancel().catch(() => {})
            break
          }
          if (!res.write(value)) {
            await once(res, 'drain')
          }
        }
      } finally {
        reader.releaseLock()
        if (!res.writableEnded && !res.destroyed) res.end()
      }
    } catch (error) {
      if (!abortController.signal.aborted) {
        const detail = error instanceof Error ? error.message : String(error)

        process.stderr.write(`cerin-model-proxy: request failed: ${detail}\n`)
      }
      if (!res.headersSent) sendJson(res, 502, 'Cerin Models proxy error')
      else if (!res.destroyed) res.destroy()
    } finally {
      res.off('close', abortOnClose)
    }
  })

  server.keepAliveTimeout = 0

  return server
}

function main() {
  const apiUrl = process.env.CERIN_API_URL || ''
  const teamId = process.env.CERIN_TEAM_ID || ''
  const userId = process.env.CERIN_USER_ID || ''
  const proxySecret = process.env.CERIN_MODEL_PROXY_SECRET || ''
  const port = Number(process.env.CERIN_MODEL_PROXY_PORT || DEFAULT_PORT)
  const agentHome =
    process.env.CERIN_AGENT_HOME ||
    path.join(process.env.HOME || '/home/node', '.local', 'share', 'cerin', 'agent')

  if (!apiUrl || !teamId || !proxySecret) {
    process.stderr.write(
      'cerin-model-proxy: CERIN_API_URL, CERIN_TEAM_ID, and CERIN_MODEL_PROXY_SECRET are required\n',
    )
    process.exit(1)
  }

  if (process.argv.includes('--write-config')) {
    if (!userId) process.exit(0)
    const file = path.join(
      agentHome,
      'users',
      userId,
      'opencode-home',
      '.config',
      'opencode',
      'opencode.json',
    )

    writeCerinOpenCodeConfig({
      file,
      proxyUrl: `http://127.0.0.1:${port}`,
      proxySecret,
    })

    return
  }

  const allowedRoots = [agentHome, tmpdir()]
  const server = createCerinModelProxy({ apiUrl, teamId, proxySecret, allowedRoots })

  server.listen(port, '127.0.0.1')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main()
}
