import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import {
  createCerinModelProxy,
  parseJsonc,
  resolveSessionToken,
  writeCerinOpenCodeConfig,
} from './cerin-model-proxy.mjs'

function listen(server) {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()

      resolve(`http://127.0.0.1:${address.port}`)
    })
  })
}

test('cerin-model-proxy picks up rotated CERIN_TOKEN without restarting', async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'cerin-proxy-test-'))
  const credDir = path.join(root, 'session-a')
  const seenAuth = []

  try {
    writeFileSync(path.join(root, 'sentinel'), '')
    const fs = await import('node:fs')

    fs.mkdirSync(credDir, { recursive: true })
    writeFileSync(path.join(credDir, 'CERIN_TOKEN'), 'token-v1\n')

    const proxy = createCerinModelProxy({
      apiUrl: 'https://platform.cerin.ai',
      teamId: 'team-123',
      proxySecret: 'boot-secret',
      allowedRoots: [root],
      fetchFn: async (url, init) => {
        seenAuth.push({ url: String(url), auth: init.headers.get('authorization') })

        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: {
            'content-type': 'application/json',
            'content-encoding': 'gzip',
            'content-length': '999',
          },
        })
      },
    })
    const baseUrl = await listen(proxy)

    try {
      // Unauthorized request is rejected.
      const unauth = await fetch(`${baseUrl}/v1/chat/completions`, {
        method: 'POST',
        headers: { authorization: 'Bearer wrong' },
        body: '{}',
      })

      assert.equal(unauth.status, 401)

      // Turn 1 uses token-v1 and strips hop-by-hop / stale content-encoding headers.
      const res1 = await fetch(`${baseUrl}/v1/chat/completions`, {
        method: 'POST',
        headers: {
          authorization: 'Bearer boot-secret',
          'content-type': 'application/json',
          'x-cerin-credentials-dir': credDir,
          'x-cerin-fallback-token': 'stale-env-token',
        },
        body: JSON.stringify({ model: 'auto' }),
      })

      assert.equal(res1.status, 200)
      assert.equal(res1.headers.get('content-encoding'), null)
      assert.deepEqual(await res1.json(), { ok: true })

      // Rotate CERIN_TOKEN on disk while proxy and client remain alive.
      writeFileSync(path.join(credDir, 'CERIN_TOKEN'), 'token-v2-rotated\n')

      // Turn 2 sends the rotated token automatically even though fallback header is unchanged.
      const res2 = await fetch(`${baseUrl}/v1/chat/completions`, {
        method: 'POST',
        headers: {
          authorization: 'Bearer boot-secret',
          'content-type': 'application/json',
          'x-cerin-credentials-dir': credDir,
          'x-cerin-fallback-token': 'stale-env-token',
        },
        body: JSON.stringify({ model: 'auto' }),
      })

      assert.equal(res2.status, 200)
      assert.deepEqual(seenAuth, [
        {
          url: 'https://platform.cerin.ai/teams/team-123/model-router/v1/chat/completions',
          auth: 'Bearer token-v1',
        },
        {
          url: 'https://platform.cerin.ai/teams/team-123/model-router/v1/chat/completions',
          auth: 'Bearer token-v2-rotated',
        },
      ])
    } finally {
      proxy.close()
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('resolveSessionToken ignores credentialsDir outside allowedRoots', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'cerin-proxy-root-'))
  const outside = mkdtempSync(path.join(tmpdir(), 'cerin-proxy-outside-'))

  try {
    writeFileSync(path.join(outside, 'CERIN_TOKEN'), 'outside-secret')
    const token = resolveSessionToken({
      credentialsDir: outside,
      fallbackToken: 'fallback-jwt',
      allowedRoots: [root],
    })

    assert.equal(token, 'fallback-jwt')
  } finally {
    rmSync(root, { recursive: true, force: true })
    rmSync(outside, { recursive: true, force: true })
  }
})

test('writeCerinOpenCodeConfig merges JSONC comments/trailing commas and preserves corrupt files', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'cerin-opencode-cfg-'))

  try {
    // 1. Missing file initializes cleanly with mode 0600.
    const freshFile = path.join(root, 'fresh', 'opencode.json')
    const created = writeCerinOpenCodeConfig({
      file: freshFile,
      proxyUrl: 'http://127.0.0.1:43119',
      proxySecret: 'sec-1',
    })

    assert.equal(created, true)
    assert.equal(statSync(freshFile).mode & 0o777, 0o600)
    const freshParsed = JSON.parse(readFileSync(freshFile, 'utf8'))

    assert.equal(freshParsed.model, 'cerin/auto')
    assert.deepEqual(freshParsed.disabled_providers, ['opencode'])
    assert.equal(freshParsed.provider.cerin.options.baseURL, 'http://127.0.0.1:43119/v1')
    assert.equal(
      freshParsed.provider.cerin.options.headers['x-cerin-conversation-id'],
      '{env:CERIN_SESSION_ID}',
    )
    assert.equal(freshParsed.provider.cerin.options.headers.connection, 'close')

    // 1b. Existing opencode/big-pickle selection migrates to Cerin defaults while merging disabled_providers.
    const bigPickleFile = path.join(root, 'big-pickle.json')

    writeFileSync(
      bigPickleFile,
      JSON.stringify({
        model: 'opencode/big-pickle',
        small_model: 'opencode/deepseek-v4.1-flash-free',
        disabled_providers: ['custom-disabled'],
      }),
    )
    assert.equal(
      writeCerinOpenCodeConfig({
        file: bigPickleFile,
        proxyUrl: 'http://127.0.0.1:43119',
        proxySecret: 'sec-bp',
      }),
      true,
    )
    const migrated = JSON.parse(readFileSync(bigPickleFile, 'utf8'))

    assert.equal(migrated.model, 'cerin/auto')
    assert.equal(migrated.small_model, 'cerin/fast')
    assert.deepEqual(migrated.disabled_providers, ['custom-disabled', 'opencode'])

    // 2. Existing JSONC with comments, URLs, and trailing commas preserves user providers & model.
    const jsoncFile = path.join(root, 'existing.json')
    const jsonc = `{
      // Keep user's custom provider and URL with // inside strings!
      "model": "anthropic/claude-sonnet-4-5",
      /* Multi-line comment */
      "provider": {
        "custom": {
          "options": { "baseURL": "https://example.com/v1" },
        },
      },
    }`

    assert.equal(parseJsonc(jsonc).provider.custom.options.baseURL, 'https://example.com/v1')
    writeFileSync(jsoncFile, jsonc)
    const merged = writeCerinOpenCodeConfig({
      file: jsoncFile,
      proxyUrl: 'http://127.0.0.1:43119',
      proxySecret: 'sec-2',
    })

    assert.equal(merged, true)
    const mergedParsed = JSON.parse(readFileSync(jsoncFile, 'utf8'))

    assert.equal(mergedParsed.model, 'anthropic/claude-sonnet-4-5')
    assert.equal(mergedParsed.provider.custom.options.baseURL, 'https://example.com/v1')
    assert.equal(mergedParsed.provider.cerin.options.apiKey, 'sec-2')

    // 3. Preserves literal ", }" and ", ]" inside strings and rejects malformed comments.
    assert.deepEqual(
      parseJsonc(JSON.stringify({ instructions: ['Keep comma, } and comma, ] literally'] })),
      { instructions: ['Keep comma, } and comma, ] literally'] },
    )
    assert.deepEqual(
      parseJsonc('{"instructions":["Keep comma, } and comma, ] literally",], /* ok */}'),
      { instructions: ['Keep comma, } and comma, ] literally'] },
    )
    assert.throws(() => parseJsonc('{"value":1/* comment */2}'))
    assert.throws(() => parseJsonc('{"model":"custom/model"} /* unterminated'))

    // 4. Unparseable existing file is preserved untouched (never wiped).
    const brokenFile = path.join(root, 'broken.json')
    const brokenText = '{ broken: [not valid json'

    writeFileSync(brokenFile, brokenText)
    const skipped = writeCerinOpenCodeConfig({
      file: brokenFile,
      proxyUrl: 'http://127.0.0.1:43119',
      proxySecret: 'sec-3',
    })

    assert.equal(skipped, false)
    assert.equal(readFileSync(brokenFile, 'utf8'), brokenText)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('cerin-model-proxy streams SSE with Connection: close, no-buffering headers, and forwards conversation id', async () => {
  const seenConvIds = []
  const proxy = createCerinModelProxy({
    apiUrl: 'https://platform.cerin.ai',
    teamId: 'team-123',
    proxySecret: 'boot-secret',
    allowedRoots: [],
    fetchFn: async (_url, init) => {
      seenConvIds.push(init.headers.get('x-cerin-conversation-id'))
      const encoder = new TextEncoder()
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"hi"}}]}\n\n'))
          controller.enqueue(encoder.encode('data: [DONE]\n\n'))
          controller.close()
        },
      })

      return new Response(stream, {
        status: 200,
        headers: {
          'content-type': 'text/event-stream; charset=utf-8',
          'keep-alive': 'timeout=5',
        },
      })
    },
  })
  const baseUrl = await listen(proxy)

  try {
    const res1 = await fetch(`${baseUrl}/v1/chat/completions`, {
      method: 'POST',
      headers: {
        authorization: 'Bearer boot-secret',
        'content-type': 'application/json',
        'x-cerin-fallback-token': 'tok-1',
        'x-cerin-conversation-id': 'conv-42',
      },
      body: JSON.stringify({ model: 'auto', stream: true }),
    })

    assert.equal(res1.status, 200)
    assert.equal(res1.headers.get('connection'), 'close')
    assert.equal(res1.headers.get('keep-alive'), null)
    assert.equal(res1.headers.get('cache-control'), 'no-cache, no-transform')
    assert.equal(res1.headers.get('x-accel-buffering'), 'no')
    assert.match(await res1.text(), /data: \[DONE\]/)

    // Unresolved {env:...} placeholders must not be forwarded as conversation IDs.
    const res2 = await fetch(`${baseUrl}/v1/chat/completions`, {
      method: 'POST',
      headers: {
        authorization: 'Bearer boot-secret',
        'content-type': 'application/json',
        'x-cerin-fallback-token': 'tok-1',
        'x-cerin-conversation-id': '{env:CERIN_SESSION_ID}',
      },
      body: JSON.stringify({ model: 'auto', stream: true }),
    })

    assert.equal(res2.status, 200)
    await res2.text()
    assert.deepEqual(seenConvIds, ['conv-42', null])
  } finally {
    proxy.close()
  }
})
