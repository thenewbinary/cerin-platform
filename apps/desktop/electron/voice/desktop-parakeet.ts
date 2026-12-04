import path from 'node:path'

import { app } from 'electron'

import * as atlas from '../atlas'

import { PARAKEET_MODEL_NAME, createParakeetRuntime } from './parakeet'

import type { ParakeetStatus, VoiceTranscriptionFile, VoiceTranscriptionResult } from './parakeet'

let runtime: ReturnType<typeof createParakeetRuntime> | null = null

const DISABLED_STATUS: ParakeetStatus = {
  enabled: false,
  ready: false,
  cached: false,
  downloading: false,
  model: PARAKEET_MODEL_NAME,
}

/** Skip 640 MB HuggingFace model downloads during offline Playwright e2e runs. */
function isLocalDisabled(): boolean {
  return process.env.CERIN_E2E === '1'
}

function getRuntime() {
  if (!runtime) {
    runtime = createParakeetRuntime({
      modelPath: () => path.join(app.getPath('userData'), 'models', PARAKEET_MODEL_NAME),
      onWarn: (message, err) => {
        console.warn(`[parakeet] ${message}:`, err instanceof Error ? err.message : err)
      },
    })
    app.once('will-quit', () => {
      runtime?.dispose()
    })
  }

  return runtime
}

export function voicePrewarm(): ParakeetStatus {
  if (isLocalDisabled()) return DISABLED_STATUS

  return getRuntime().prewarm()
}

export function voiceStatus(): ParakeetStatus {
  if (isLocalDisabled()) return DISABLED_STATUS

  return getRuntime().status()
}

export function voiceTranscribe(
  teamId: string,
  file: VoiceTranscriptionFile,
  prompt?: string,
): Promise<VoiceTranscriptionResult> {
  const remote = () =>
    atlas.voiceTranscribe(
      teamId,
      {
        filename: file.filename,
        bytes: file.bytes,
        ...(file.contentType ? { contentType: file.contentType } : {}),
      },
      prompt,
    )

  if (isLocalDisabled()) return remote()

  return getRuntime().transcribeWithFallback(file, remote)
}
