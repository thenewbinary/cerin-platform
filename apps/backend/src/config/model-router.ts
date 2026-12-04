import { optional } from './env'

export type ModelRouterConfig = {
  /** Base URL for the hidden upstream router; defaults to OpenRouter's API. */
  upstreamUrl: string
  /** Optional platform API key used for server-side AI features such as Brand Kit deep discovery. */
  extractorApiKey?: string
  /** Optional 32-byte base64 key for sealing team router credentials (falls back to BYOK keys). */
  encryptionKey?: string
  /** Key id stamped on newly sealed team router credentials. */
  encryptionKeyId: string
  /** Tier -> upstream model slug overrides. */
  models: {
    auto: string
    fast: string
    pro: string
    coder: string
  }
}

export function modelRouterConfig(): ModelRouterConfig {
  const encryptionKey = optional('MODEL_ROUTER_ENCRYPTION_KEY')
  const extractorApiKey = optional('CERIN_EXTRACTOR_API_KEY') ?? optional('OPENROUTER_API_KEY')

  return {
    upstreamUrl: optional('CERIN_MODEL_ROUTER_UPSTREAM_URL') ?? 'https://openrouter.ai/api',
    ...(extractorApiKey ? { extractorApiKey } : {}),
    ...(encryptionKey ? { encryptionKey } : {}),
    encryptionKeyId: optional('MODEL_ROUTER_ENCRYPTION_KEY_ID') ?? 'v1',
    models: {
      auto: optional('CERIN_MODEL_AUTO') ?? 'anthropic/claude-sonnet-4.5',
      fast: optional('CERIN_MODEL_FAST') ?? 'deepseek/deepseek-v3.2',
      pro: optional('CERIN_MODEL_PRO') ?? 'anthropic/claude-opus-4.5',
      coder: optional('CERIN_MODEL_CODER') ?? 'openai/gpt-5.2-codex',
    },
  }
}
