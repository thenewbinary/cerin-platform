// Mirrors apps/backend/src/models/business-context.ts; dates arrive as ISO strings.

export type BrandKit = {
  colors?: {
    primary?: string
    secondary?: string
    accent?: string
    background?: string
    text?: string
    palette?: string[]
  }
  fonts?: { heading?: string; body?: string }
  logoUrl?: string
  toneOfVoice?: string[]
  visualStyle?: string[]
  doSay?: string[]
  neverSay?: string[]
}

export type BusinessProduct = {
  id: string
  name: string
  summary?: string
  price?: string
  url?: string
  imageUrl?: string
}

export type BusinessSocialHandle = { platform: string; handle: string; url?: string }

export type BusinessCompetitor = { name: string; url?: string; handle?: string; notes?: string }

export type BusinessAsset = {
  id: string
  name: string
  kind: 'logo' | 'product' | 'reference' | 'doc'
  url: string
  notes?: string
}

export type BusinessContextInput = {
  companyName?: string
  websiteUrl?: string
  tagline?: string
  overview?: string
  icp?: { audience?: string; painPoints?: string[]; buyingTriggers?: string[] }
  brandKit?: BrandKit
  products?: BusinessProduct[]
  socialHandles?: BusinessSocialHandle[]
  competitors?: BusinessCompetitor[]
  assets?: BusinessAsset[]
}

export type BusinessContextRecord = BusinessContextInput & {
  teamId: string
  extractedFromUrl?: string
  extractedAt?: string
  updatedBy?: string
  createdAt: string
  updatedAt: string
}

export type BusinessContextResponse = {
  configured: boolean
  context: BusinessContextRecord | null
}

export type ExtractBusinessContextResult = {
  applied: boolean
  draft: BusinessContextInput
  context?: BusinessContextRecord | null
}
