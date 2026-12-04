import { optional } from './env'

/**
 * Voice transcription config: supports Parakeet (`VOICE_STT_BASE_URL`, e.g. a local or hosted
 * OpenAI-compatible `parakeet-tdt-0.6b-v3` endpoint) and OpenAI Whisper (`OPENAI_API_KEY`).
 */
export type VoiceConfig = {
  openaiApiKey?: string
  openaiBaseUrl: string
  sttBaseUrl?: string
  sttApiKey?: string
  sttModel?: string
}

export function voiceConfig(): VoiceConfig {
  const openaiApiKey = optional('OPENAI_API_KEY')?.trim()
  const openaiBaseUrl = optional('OPENAI_BASE_URL')?.trim() || 'https://api.openai.com/v1'
  const sttBaseUrl = optional('VOICE_STT_BASE_URL')?.trim()
  const sttApiKey = optional('VOICE_STT_API_KEY')?.trim()
  const sttModel = optional('VOICE_STT_MODEL')?.trim()

  return {
    openaiBaseUrl,
    ...(openaiApiKey ? { openaiApiKey } : {}),
    ...(sttBaseUrl ? { sttBaseUrl } : {}),
    ...(sttApiKey ? { sttApiKey } : {}),
    ...(sttModel ? { sttModel } : {}),
  }
}
