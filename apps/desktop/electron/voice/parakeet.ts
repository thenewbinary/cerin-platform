import fs from 'node:fs'
import path from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'

import { atlasErrorInfo } from '../atlas/error.ts'

import type { ReadableStream as NodeReadableStream } from 'node:stream/web'

export const PARAKEET_MODEL_NAME = 'parakeet-tdt-0.6b-v3-Q8_0.gguf'
export const PARAKEET_MODEL_URL = `https://huggingface.co/handy-computer/parakeet-tdt-0.6b-v3-gguf/resolve/main/${PARAKEET_MODEL_NAME}`

export type VoiceTranscriptionFile = {
  filename: string
  bytes: Uint8Array
  contentType?: string
  /** Optional 16 kHz mono Float32 PCM decoded in the renderer for on-device Parakeet. */
  pcm16k?: Float32Array | Uint8Array
}

export type VoiceTranscriptionResult = { text: string; language: string | null }
export type ParakeetStatus = {
  enabled: boolean
  ready: boolean
  cached: boolean
  downloading: boolean
  model: string
}
export type LoadedParakeetModel = {
  transcribe: (pcm: Float32Array) => Promise<{ text: string }>
  dispose?: () => void
}
export type ParakeetRuntimeDeps = {
  modelPath: () => string
  fetchFn?: typeof fetch
  loadEngine?: (modelPath: string) => Promise<LoadedParakeetModel>
  onWarn?: (message: string, err: unknown) => void
}

export function nativeLibName(platform: NodeJS.Platform = process.platform): string {
  if (platform === 'darwin') return 'libtranscribe.dylib'
  if (platform === 'win32') return 'transcribe.dll'

  return 'libtranscribe.so'
}

/**
 * Rewrites a virtual `app.asar/...` path from `transcribe-cpp`'s `artifactDir()` to
 * `app.asar.unpacked/...` so Koffi `dlopen` succeeds in packaged Electron builds.
 */
export function resolveUnpackedTranscribeLibrary(
  rawArtifactDir: string,
  platform: NodeJS.Platform = process.platform,
): string {
  const sep = platform === 'win32' ? '\\' : '/'
  const asar = `${sep}app.asar${sep}`
  const dir = rawArtifactDir.includes(asar)
    ? rawArtifactDir.replace(asar, `${sep}app.asar.unpacked${sep}`)
    : rawArtifactDir
  const lib = nativeLibName(platform)

  return platform === 'win32' ? path.win32.join(dir, lib) : path.posix.join(dir, lib)
}

async function defaultLoadEngine(modelFilePath: string): Promise<LoadedParakeetModel> {
  const mod = await import('transcribe-cpp')

  if (!process.env.TRANSCRIBE_LIBRARY) {
    try {
      const unpacked = resolveUnpackedTranscribeLibrary(mod.artifactDir())

      if (fs.existsSync(unpacked)) process.env.TRANSCRIBE_LIBRARY = unpacked
    } catch {
      // Fall through and let transcribe-cpp resolve normally.
    }
  }
  try {
    return await mod.TranscribeModel.load(modelFilePath, { backend: 'auto' })
  } catch {
    return await mod.TranscribeModel.load(modelFilePath, { backend: 'cpu' })
  }
}

export function normalizePcm16k(input: Float32Array | Uint8Array | undefined): Float32Array | null {
  if (!input || input.byteLength === 0) return null
  if (input instanceof Float32Array) return input
  const sampleCount = Math.floor(input.byteLength / 4)

  if (sampleCount === 0) return null
  if (input.byteOffset % 4 === 0) {
    return new Float32Array(input.buffer, input.byteOffset, sampleCount)
  }
  const copy = new Uint8Array(sampleCount * 4)

  copy.set(input.subarray(0, sampleCount * 4))

  return new Float32Array(copy.buffer)
}

function isAuthError(err: unknown): boolean {
  if (atlasErrorInfo(err).code === 'unauthorized') return true
  const obj = err as { status?: unknown; code?: unknown } | null

  return obj?.status === 401 || obj?.code === 'unauthorized'
}

function cleanupStalePartials(target: string): void {
  const dir = path.dirname(target)
  const base = path.basename(target)

  try {
    for (const entry of fs.readdirSync(dir)) {
      if (entry === `${base}.part` || (entry.startsWith(`${base}.`) && entry.endsWith('.part'))) {
        fs.rmSync(path.join(dir, entry), { force: true })
      }
    }
  } catch {
    // Directory may not exist yet or cleanup may be raced; ignore.
  }
}

async function downloadModelFile(
  target: string,
  fetchFn: typeof fetch,
  signal: AbortSignal,
): Promise<string> {
  fs.mkdirSync(path.dirname(target), { recursive: true })
  cleanupStalePartials(target)
  const part = `${target}.part`

  try {
    const res = await fetchFn(PARAKEET_MODEL_URL, { redirect: 'follow', signal })

    if (!res.ok || !res.body) {
      throw new Error(`Parakeet model download failed: HTTP ${String(res.status)}`)
    }
    await pipeline(Readable.fromWeb(res.body as NodeReadableStream), fs.createWriteStream(part), {
      signal,
    })
    if (fs.statSync(part).size === 0) throw new Error('Parakeet model download was empty')
    fs.renameSync(part, target)

    return target
  } catch (err) {
    try {
      fs.rmSync(part, { force: true })
    } catch {
      // Ignore cleanup errors for partial downloads.
    }
    throw err
  }
}

export function createParakeetRuntime(deps: ParakeetRuntimeDeps) {
  const fetchFn = deps.fetchFn ?? fetch
  const loadEngine = deps.loadEngine ?? defaultLoadEngine
  const warn = deps.onWarn

  let model: LoadedParakeetModel | null = null
  let downloadPromise: Promise<string> | null = null
  let downloadAbort: AbortController | null = null
  let loadPromise: Promise<LoadedParakeetModel> | null = null
  let generation = 0

  function isModelCached(): boolean {
    try {
      return fs.statSync(deps.modelPath()).size > 0
    } catch {
      return false
    }
  }

  function status(): ParakeetStatus {
    return {
      enabled: true,
      ready: model !== null,
      cached: isModelCached(),
      downloading: downloadPromise !== null,
      model: PARAKEET_MODEL_NAME,
    }
  }

  async function ensureModel(): Promise<string> {
    const target = deps.modelPath()

    if (isModelCached()) return target
    if (downloadPromise) return downloadPromise

    const controller = new AbortController()
    const run = downloadModelFile(target, fetchFn, controller.signal)

    downloadAbort = controller
    downloadPromise = run
    try {
      return await run
    } finally {
      if (downloadPromise === run) downloadPromise = null
      if (downloadAbort === controller) downloadAbort = null
    }
  }

  async function loadModel(): Promise<LoadedParakeetModel> {
    if (model) return model
    if (loadPromise) return loadPromise

    const myGen = generation
    const run = (async () => {
      const target = await ensureModel()

      if (myGen !== generation) throw new Error('Parakeet runtime was disposed')
      const loaded = await loadEngine(target)

      if (myGen !== generation) {
        loaded.dispose?.()
        throw new Error('Parakeet runtime was disposed')
      }
      model = loaded

      return loaded
    })()

    loadPromise = run
    try {
      return await run
    } finally {
      if (loadPromise === run) loadPromise = null
    }
  }

  async function transcribeLocal(pcm16k: Float32Array): Promise<VoiceTranscriptionResult> {
    const engine = await loadModel()
    const result = await engine.transcribe(pcm16k)

    return { text: result.text.trim(), language: null }
  }

  function prewarm(): ParakeetStatus {
    void loadModel().catch((err: unknown) => warn?.('Parakeet prewarm failed', err))

    return status()
  }

  async function transcribeWithFallback(
    file: VoiceTranscriptionFile,
    fallback: () => Promise<VoiceTranscriptionResult>,
  ): Promise<VoiceTranscriptionResult> {
    const pcm = normalizePcm16k(file.pcm16k)

    if (!pcm) return fallback()
    if (isModelCached()) {
      try {
        return await transcribeLocal(pcm)
      } catch (err) {
        warn?.('On-device Parakeet failed; falling back to backend', err)

        return fallback()
      }
    }

    const download = ensureModel()

    download.catch((err: unknown) => warn?.('Background Parakeet download failed', err))
    try {
      return await fallback()
    } catch (fallbackErr) {
      if (isAuthError(fallbackErr)) throw fallbackErr
      try {
        await download

        return await transcribeLocal(pcm)
      } catch (localErr) {
        warn?.('On-device Parakeet fallback also failed', localErr)
        throw fallbackErr
      }
    }
  }

  function dispose() {
    generation += 1
    downloadAbort?.abort()
    downloadAbort = null
    downloadPromise = null
    loadPromise = null
    const active = model

    model = null
    active?.dispose?.()
  }

  return {
    isModelCached,
    status,
    ensureModel,
    loadModel,
    transcribeLocal,
    prewarm,
    transcribeWithFallback,
    dispose,
  }
}
