import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, describe, it } from 'node:test'

import { buildAtlasError } from '../atlas/error.ts'

import {
  createParakeetRuntime,
  normalizePcm16k,
  resolveUnpackedTranscribeLibrary,
} from './parakeet.ts'

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cerin-parakeet-test-'))

after(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true })
})

function tempModelPath(name: string) {
  return path.join(tmpRoot, name, 'parakeet.gguf')
}

function fakeResponse(body: string, status = 200): Response {
  return new Response(body, { status })
}

const dummyFile = (pcm16k?: Float32Array | Uint8Array) => ({
  filename: 'dictation.webm',
  bytes: new Uint8Array([1, 2, 3]),
  contentType: 'audio/webm',
  ...(pcm16k ? { pcm16k } : {}),
})

describe('on-device Parakeet runtime', () => {
  it('uses on-device Parakeet directly when the model is cached and skips backend fallback', async () => {
    const modelFile = tempModelPath('cached')

    fs.mkdirSync(path.dirname(modelFile), { recursive: true })
    fs.writeFileSync(modelFile, 'gguf-bytes')
    let fallbackCalls = 0
    let loadCalls = 0

    const runtime = createParakeetRuntime({
      modelPath: () => modelFile,
      loadEngine: async () => {
        loadCalls += 1

        return {
          transcribe: async (pcm) => ({ text: `  local ${String(pcm.length)} samples  ` }),
        }
      },
    })

    const first = await runtime.transcribeWithFallback(
      dummyFile(new Float32Array(320)),
      async () => {
        fallbackCalls += 1

        return { text: 'remote', language: null }
      },
    )
    const second = await runtime.transcribeWithFallback(
      dummyFile(new Float32Array(160)),
      async () => {
        fallbackCalls += 1

        return { text: 'remote', language: null }
      },
    )

    assert.deepEqual(first, { text: 'local 320 samples', language: null })
    assert.deepEqual(second, { text: 'local 160 samples', language: null })
    assert.equal(fallbackCalls, 0)
    assert.equal(loadCalls, 1)
    assert.equal(runtime.status().ready, true)
  })

  it('falls back to backend when cached local engine throws', async () => {
    const modelFile = tempModelPath('local-fail')

    fs.mkdirSync(path.dirname(modelFile), { recursive: true })
    fs.writeFileSync(modelFile, 'gguf-bytes')

    const runtime = createParakeetRuntime({
      modelPath: () => modelFile,
      loadEngine: async () => {
        throw new Error('metal init failed')
      },
    })

    const res = await runtime.transcribeWithFallback(
      dummyFile(new Float32Array(160)),
      async () => ({
        text: 'server fallback',
        language: 'english',
      }),
    )

    assert.deepEqual(res, { text: 'server fallback', language: 'english' })
  })

  it('kicks off background download on first run and cleans up abandoned partial files', async () => {
    const modelFile = tempModelPath('first-run-fallback')
    const stalePart = `${modelFile}.99999.part`

    fs.mkdirSync(path.dirname(modelFile), { recursive: true })
    fs.writeFileSync(stalePart, 'abandoned')
    let fetches = 0

    const runtime = createParakeetRuntime({
      modelPath: () => modelFile,
      fetchFn: (async () => {
        fetches += 1

        return fakeResponse('downloaded-gguf')
      }) as typeof fetch,
      loadEngine: async () => ({ transcribe: async () => ({ text: 'local after download' }) }),
    })

    const first = await runtime.transcribeWithFallback(
      dummyFile(new Float32Array(160)),
      async () => ({ text: 'instant backend', language: null }),
    )

    assert.deepEqual(first, { text: 'instant backend', language: null })
    assert.equal(fetches, 1)

    await runtime.ensureModel()
    assert.equal(runtime.isModelCached(), true)
    assert.equal(fs.existsSync(stalePart), false)

    let backendCalled = false
    const second = await runtime.transcribeWithFallback(
      dummyFile(new Float32Array(160)),
      async () => {
        backendCalled = true

        return { text: 'should not hit backend', language: null }
      },
    )

    assert.deepEqual(second, { text: 'local after download', language: null })
    assert.equal(backendCalled, false)
  })

  it('awaits on-device Parakeet download when backend is unavailable on first run', async () => {
    const modelFile = tempModelPath('backend-503')

    const runtime = createParakeetRuntime({
      modelPath: () => modelFile,
      fetchFn: (async () => fakeResponse('gguf-content')) as typeof fetch,
      loadEngine: async () => ({ transcribe: async () => ({ text: 'rescued locally' }) }),
    })

    const res = await runtime.transcribeWithFallback(dummyFile(new Float32Array(160)), async () => {
      throw buildAtlasError('Voice input is not available on this server.', 'voice_unavailable')
    })

    assert.deepEqual(res, { text: 'rescued locally', language: null })
    assert.equal(runtime.isModelCached(), true)
  })

  it('propagates real Atlas buildAtlasError unauthorized instead of masking expired auth', async () => {
    const modelFile = tempModelPath('auth-401')

    const runtime = createParakeetRuntime({
      modelPath: () => modelFile,
      fetchFn: (async () => fakeResponse('gguf-content')) as typeof fetch,
      loadEngine: async () => ({ transcribe: async () => ({ text: 'should not mask 401' }) }),
    })

    await assert.rejects(
      () =>
        runtime.transcribeWithFallback(dummyFile(new Float32Array(160)), async () => {
          throw buildAtlasError('Unauthorized', 'unauthorized')
        }),
      /Unauthorized/,
    )
  })

  it('disposes late-resolving model loads after dispose() without resurrecting ready state', async () => {
    const modelFile = tempModelPath('dispose-race')

    fs.mkdirSync(path.dirname(modelFile), { recursive: true })
    fs.writeFileSync(modelFile, 'gguf-bytes')

    let resolveLoad!: (m: {
      transcribe: (p: Float32Array) => Promise<{ text: string }>
      dispose: () => void
    }) => void
    let disposedCount = 0

    const runtime = createParakeetRuntime({
      modelPath: () => modelFile,
      loadEngine: () =>
        new Promise((resolve) => {
          resolveLoad = resolve
        }),
    })

    const pending = runtime.loadModel()

    // Wait a tick for loadEngine to start, then dispose before it resolves.
    await new Promise((r) => setTimeout(r, 5))
    runtime.dispose()
    resolveLoad({
      transcribe: async () => ({ text: 'late' }),
      dispose: () => {
        disposedCount += 1
      },
    })

    await assert.rejects(() => pending, /disposed/)
    assert.equal(disposedCount, 1)
    assert.equal(runtime.status().ready, false)
  })

  it('rewrites virtual app.asar paths to physical app.asar.unpacked native libraries', () => {
    assert.equal(
      resolveUnpackedTranscribeLibrary(
        '/Applications/Cerin.app/Contents/Resources/app.asar/node_modules/@transcribe-cpp/darwin-arm64-metal',
        'darwin',
      ),
      '/Applications/Cerin.app/Contents/Resources/app.asar.unpacked/node_modules/@transcribe-cpp/darwin-arm64-metal/libtranscribe.dylib',
    )
    assert.equal(
      resolveUnpackedTranscribeLibrary(
        '/dev/node_modules/@transcribe-cpp/darwin-arm64-metal',
        'darwin',
      ),
      '/dev/node_modules/@transcribe-cpp/darwin-arm64-metal/libtranscribe.dylib',
    )
  })

  it('normalizes unaligned Uint8Array PCM safely into Float32Array', () => {
    const raw = new ArrayBuffer(10)
    const view = new DataView(raw)

    view.setFloat32(1, 0.5, true)
    view.setFloat32(5, -0.25, true)
    const unaligned = new Uint8Array(raw, 1, 8)
    const pcm = normalizePcm16k(unaligned)

    assert.ok(pcm instanceof Float32Array)
    assert.equal(pcm.length, 2)
    assert.equal(pcm[0], 0.5)
    assert.equal(pcm[1], -0.25)
  })
})
