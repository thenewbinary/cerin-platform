import { z } from 'zod'

import { db } from '@/lib/db'

import type { Collection } from 'mongodb'

const shortText = (max: number) => z.string().trim().max(max)
const stringList = (maxItems: number, maxLen: number) =>
  z.array(z.string().trim().min(1).max(maxLen)).max(maxItems)

export const brandKitSchema = z.object({
  colors: z
    .object({
      primary: shortText(32).optional(),
      secondary: shortText(32).optional(),
      accent: shortText(32).optional(),
      background: shortText(32).optional(),
      text: shortText(32).optional(),
      palette: stringList(12, 32).optional(),
    })
    .optional(),
  fonts: z
    .object({
      heading: shortText(80).optional(),
      body: shortText(80).optional(),
    })
    .optional(),
  logoUrl: shortText(500).optional(),
  toneOfVoice: stringList(12, 80).optional(),
  visualStyle: stringList(12, 80).optional(),
  doSay: stringList(20, 200).optional(),
  neverSay: stringList(20, 200).optional(),
})

export const businessProductSchema = z.object({
  id: shortText(64),
  name: z.string().trim().min(1).max(160),
  summary: shortText(500).optional(),
  price: shortText(64).optional(),
  url: shortText(500).optional(),
  imageUrl: shortText(500).optional(),
})

export const businessSocialHandleSchema = z.object({
  platform: z.string().trim().min(1).max(40),
  handle: z.string().trim().min(1).max(120),
  url: shortText(500).optional(),
})

export const businessCompetitorSchema = z.object({
  name: z.string().trim().min(1).max(120),
  url: shortText(500).optional(),
  handle: shortText(120).optional(),
  notes: shortText(500).optional(),
})

export const businessAssetSchema = z.object({
  id: shortText(64),
  name: z.string().trim().min(1).max(160),
  kind: z.enum(['logo', 'product', 'reference', 'doc']),
  url: z.string().trim().min(1).max(500),
  notes: shortText(300).optional(),
})

function isValidIanaTimeZone(value: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: value })

    return true
  } catch {
    return false
  }
}

export const businessContextInputSchema = z.object({
  companyName: shortText(160).optional(),
  websiteUrl: shortText(500).optional(),
  timeZone: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .refine(isValidIanaTimeZone, 'Invalid IANA time zone (e.g. America/New_York)')
    .optional(),
  tagline: shortText(300).optional(),
  overview: shortText(4000).optional(),
  icp: z
    .object({
      audience: shortText(500).optional(),
      painPoints: stringList(12, 200).optional(),
      buyingTriggers: stringList(12, 200).optional(),
    })
    .optional(),
  brandKit: brandKitSchema.optional(),
  products: z.array(businessProductSchema).max(50).optional(),
  socialHandles: z.array(businessSocialHandleSchema).max(30).optional(),
  competitors: z.array(businessCompetitorSchema).max(30).optional(),
  assets: z.array(businessAssetSchema).max(100).optional(),
})

export const extractBusinessContextSchema = z.object({
  url: z.string().trim().min(3).max(500),
  apply: z.boolean().optional(),
})

export type BusinessContextInput = z.infer<typeof businessContextInputSchema>

export type BusinessContextRecord = BusinessContextInput & {
  teamId: string
  extractedFromUrl?: string
  extractedAt?: Date
  updatedBy?: string
  createdAt: Date
  updatedAt: Date
}

export const teamBusinessContext = (): Collection<BusinessContextRecord> =>
  db().collection<BusinessContextRecord>('team_business_context')
