// Mirrors the Wave 3 backend routes under /teams/:teamId (social posts review,
// business-context bootstrap, growth-tools overview); dates arrive as ISO strings.

import type { BusinessContextRecord } from './business-context'

export type SocialPost = {
  id: string
  teamId: string
  dashboardId: string | null
  channel: string
  format: string
  title: string
  status: string
  scheduledAt: string | null
  publishedAt: string | null
  externalUrl: string | null
  reviewNote: string | null
  lastError: string | null
  createdAt: string
  updatedAt: string
}

export type ApproveSocialPostInput = { scheduledAt?: string; publishNow?: boolean }

export type RejectSocialPostInput = { reviewNote?: string }

export type SocialPostActionResult = { post: SocialPost; published?: boolean }

export type BootstrapBusinessInput = {
  url: string
  channels?: string[]
  createSocialDashboard?: boolean
  dashboardName?: string
}

export type ModelRouterCredits = {
  enabled: boolean
  grantedUsd: number
  usedUsd: number
  remainingUsd: number
}

export type GrowthRails = {
  socialIntel: boolean
  treg: boolean
  phonicVoice: boolean
  openCommerce: boolean
}

export type BootstrapBusinessResult = {
  context: BusinessContextRecord | null
  dashboard: { id: string; name: string } | null
  createdDashboard: boolean
  growthBotMissionPrompt: string
  credits: ModelRouterCredits
  growthRails: GrowthRails
}

export type CloudComputerProvider = 'fly' | 'instabox' | 'none'

export type GrowthOverview = {
  rails: GrowthRails
  cloudComputerProvider: CloudComputerProvider
  modelRouter: ModelRouterCredits
  businessContext: { configured: boolean; companyName: string | null; websiteUrl: string | null }
}
