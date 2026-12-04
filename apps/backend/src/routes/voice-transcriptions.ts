import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'

import { config } from '@/config'
import { teamVcpuLimit } from '@/lib/agent/devices/box-instabox-limit'
import { AppError } from '@/lib/errors'

import type { TeamAuthVariables } from '@/middleware/auth'

/** OpenAI's own upload limit for a transcription. */
const MAX_AUDIO_BYTES = 25 * 1024 * 1024

function trimTrailingSlashes(url: string): string {
  let end = url.length

  while (end > 0 && url.codePointAt(end - 1) === 47) end -= 1

  return url.slice(0, end)
}

function resolveSttTarget(): {
  baseUrl: string
  apiKey: string | undefined
  model: string
  responseFormat: 'json' | 'verbose_json'
} {
  const sttBaseUrl = config.voice.sttBaseUrl ? trimTrailingSlashes(config.voice.sttBaseUrl) : ''

  if (sttBaseUrl) {
    return {
      baseUrl: sttBaseUrl,
      apiKey: config.voice.sttApiKey,
      model: config.voice.sttModel ?? 'parakeet-tdt-0.6b-v3',
      responseFormat: 'json',
    }
  }
  const apiKey = config.voice.openaiApiKey

  if (!apiKey) {
    throw new AppError(503, 'voice_unavailable', 'Voice input is not available on this server.')
  }

  return {
    baseUrl: trimTrailingSlashes(config.voice.openaiBaseUrl),
    apiKey,
    model: config.voice.sttModel ?? 'whisper-1',
    responseFormat: 'verbose_json',
  }
}

/**
 * Voice input from desktop/mobile apps: routes to a configured Parakeet TDT
 * (`VOICE_STT_BASE_URL`) server when set, otherwise falls back to OpenAI Whisper.
 * Included with a subscription when billing is enabled.
 */
export const voiceTranscriptionsRoutes = new Hono<{ Variables: TeamAuthVariables }>()

voiceTranscriptionsRoutes.post(
  '/',
  bodyLimit({
    maxSize: MAX_AUDIO_BYTES + 64 * 1024,
    onError: () => {
      throw new AppError(413, 'recording_too_large', 'The recording is too long to transcribe.')
    },
  }),
  async (c) => {
    const { baseUrl, apiKey, model, responseFormat } = resolveSttTarget()

    if (config.box.billingUrl && !(await teamVcpuLimit(c.get('teamId'))).own) {
      throw new AppError(
        402,
        'subscription_required',
        'Voice input is included with a Cerin subscription.',
      )
    }

    const body = await c.req.parseBody()

    if (!(body.file instanceof File)) throw new AppError(400, 'invalid_input', 'file is required')

    const form = new FormData()

    form.append('model', model)
    // Whisper uses verbose_json for language detection; Parakeet HTTP ASR accepts json/text.
    form.append('response_format', responseFormat)
    if (typeof body.prompt === 'string' && body.prompt.trim()) form.append('prompt', body.prompt)
    form.append('file', body.file)

    const res = await fetch(`${baseUrl}/audio/transcriptions`, {
      method: 'POST',
      headers: apiKey ? { authorization: `Bearer ${apiKey}` } : {},
      body: form,
      signal: AbortSignal.timeout(60_000),
    }).catch(() => null)
    const reply = (await res?.json().catch(() => null)) as {
      text?: unknown
      language?: unknown
    } | null

    if (!res?.ok || typeof reply?.text !== 'string') {
      throw new AppError(503, 'transcription_failed', "The recording couldn't be transcribed.")
    }

    return c.json({
      text: reply.text,
      language: typeof reply.language === 'string' ? reply.language : null,
    })
  },
)
