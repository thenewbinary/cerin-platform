import { bool, boundedInt, optional } from './env'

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
    autoCoder: string
    fast: string
    fastMultimodal: string
    pro: string
    coder: string
  }
  /** Fast decision-model classifier powering `cerin/auto`. */
  decisionRouter: {
    enabled: boolean
    model: string
    timeoutMs: number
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
      auto: optional('CERIN_MODEL_AUTO') ?? 'openai/gpt-6.2-sol',
      autoCoder: optional('CERIN_MODEL_AUTO_CODER') ?? 'openai/gpt-6.2-sol',
      fast: optional('CERIN_MODEL_FAST') ?? 'deepseek/deepseek-v4.1-flash-1017',
      fastMultimodal: optional('CERIN_MODEL_FAST_MULTIMODAL') ?? 'meta/muse-ember',
      pro: optional('CERIN_MODEL_PRO') ?? 'google/gemini-4-neon',
      coder: optional('CERIN_MODEL_CODER') ?? 'google/gemini-4-hydrogen',
    },
    decisionRouter: {
      enabled: bool('CERIN_AUTO_ROUTER_ENABLED', true),
      model: optional('CERIN_MODEL_DECISION') ?? 'liquid/d1.3-ultra',
      timeoutMs: boundedInt('CERIN_AUTO_ROUTER_TIMEOUT_MS', 1200, { min: 250, max: 15_000 }),
    },
  }
}
