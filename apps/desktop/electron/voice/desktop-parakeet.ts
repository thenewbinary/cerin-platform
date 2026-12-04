import path from 'node:path'

import { app } from 'electron'

import * as atlas from '../atlas'

import { PARAKEET_MODEL_NAME, createParakeetRuntime } from './parakeet'

import type { ParakeetStatus, VoiceTranscriptionFile, VoiceTranscriptionResult } from './parakeet'

let runtime: ReturnType<typeof createParakeetRuntime> | null = null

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
  return getRuntime().prewarm()
}

export function voiceStatus(): ParakeetStatus {
  return getRuntime().status()
}

export function voiceTranscribe(
  teamId: string,
  file: VoiceTranscriptionFile,
  prompt?: string,
): Promise<VoiceTranscriptionResult> {
  return getRuntime().transcribeWithFallback(file, () =>
    atlas.voiceTranscribe(
      teamId,
      {
        filename: file.filename,
        bytes: file.bytes,
        ...(file.contentType ? { contentType: file.contentType } : {}),
      },
      prompt,
    ),
  )
}
