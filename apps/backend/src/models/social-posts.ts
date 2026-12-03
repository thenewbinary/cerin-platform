import { z } from 'zod'

import { db } from '@/lib/db'

import type { Collection, ObjectId } from 'mongodb'

const SAFE_HTTP_URL = z
  .string()
  .trim()
  .max(2000)
  .refine((val) => {
    try {
      const parsed = new URL(val)

      return parsed.protocol === 'https:' || parsed.protocol === 'http:'
    } catch {
      return false
    }
  }, 'URL must use http:// or https://')

export const socialChannelSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9._-]{0,39}$/u, 'Channel must be a lowercase slug.')

export const socialFormatSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9._-]{0,39}$/u, 'Format must be a lowercase slug.')

const SAFE_ASSET_PATH = z.string().trim().min(1).max(500)

export const socialAspectRatioSchema = z.enum(['9:16', '4:5', '16:9', '1:1'])

export const socialPostStatusSchema = z.enum([
  'draft',
  'pending_approval',
  'scheduled',
  'publishing',
  'published',
  'failed',
])

export const socialPostMetricsSchema = z.object({
  views: z.number().int().min(0).optional(),
  likes: z.number().int().min(0).optional(),
  saves: z.number().int().min(0).optional(),
  comments: z.number().int().min(0).optional(),
  shares: z.number().int().min(0).optional(),
})

const isoDatetime = z.string().datetime({ offset: true })

/** Bots and users create drafts or approval-ready posts; scheduling requires explicit human sign-off. */
export const createSocialPostSchema = z.object({
  channel: socialChannelSchema,
  format: socialFormatSchema.default('post'),
  aspectRatio: socialAspectRatioSchema.optional(),
  title: z.string().trim().min(1).max(300),
  body: z.string().trim().max(5000).optional(),
  mediaUrl: SAFE_HTTP_URL.optional(),
  mediaUrls: z.array(SAFE_HTTP_URL).max(20).optional(),
  assetPaths: z.array(SAFE_ASSET_PATH).max(20).optional(),
  durationSec: z.number().int().min(1).max(7200).optional(),
  slideCount: z.number().int().min(1).max(50).optional(),
  tags: z.array(z.string().trim().min(1).max(60)).max(20).optional(),
  status: z.enum(['draft', 'pending_approval']).default('pending_approval'),
  scheduledAt: isoDatetime.optional(),
  dashboardId: z.string().trim().min(1).max(120).optional(),
  createdByBotId: z.string().trim().min(1).max(120).optional(),
})

export const updateSocialPostSchema = z.object({
  channel: socialChannelSchema.optional(),
  format: socialFormatSchema.optional(),
  aspectRatio: socialAspectRatioSchema.optional(),
  title: z.string().trim().min(1).max(300).optional(),
  body: z.string().trim().max(5000).optional(),
  mediaUrl: SAFE_HTTP_URL.nullable().optional(),
  mediaUrls: z.array(SAFE_HTTP_URL).max(20).nullable().optional(),
  assetPaths: z.array(SAFE_ASSET_PATH).max(20).nullable().optional(),
  durationSec: z.number().int().min(1).max(7200).nullable().optional(),
  slideCount: z.number().int().min(1).max(50).nullable().optional(),
  tags: z.array(z.string().trim().min(1).max(60)).max(20).optional(),
  status: z.enum(['draft', 'pending_approval', 'published']).optional(),
  scheduledAt: isoDatetime.nullable().optional(),
  metrics: socialPostMetricsSchema.optional(),
  outlierMultiplier: z.number().min(0).max(1000).optional(),
  externalPostId: z.string().trim().max(200).optional(),
  externalUrl: SAFE_HTTP_URL.optional(),
})

export const approveSocialPostSchema = z.object({
  scheduledAt: isoDatetime.optional(),
  publishNow: z.boolean().optional(),
})

export const rejectSocialPostSchema = z.object({
  reviewNote: z.string().trim().max(1000).optional(),
})

export type SocialChannel = z.infer<typeof socialChannelSchema>
export type SocialFormat = z.infer<typeof socialFormatSchema>
export type SocialAspectRatio = z.infer<typeof socialAspectRatioSchema>
export type SocialPostStatus = z.infer<typeof socialPostStatusSchema>
export type SocialPostMetrics = z.infer<typeof socialPostMetricsSchema>

export type SocialPostRecord = {
  _id: ObjectId
  teamId: string
  dashboardId?: string
  channel: SocialChannel
  format: SocialFormat
  aspectRatio?: SocialAspectRatio
  title: string
  body?: string
  mediaUrl?: string
  mediaUrls?: string[]
  assetPaths?: string[]
  durationSec?: number
  slideCount?: number
  tags?: string[]
  status: SocialPostStatus
  scheduledAt?: Date
  publishedAt?: Date
  externalPostId?: string
  externalUrl?: string
  metrics?: SocialPostMetrics
  outlierMultiplier?: number
  approvedByUserId?: string
  approvedAt?: Date
  reviewNote?: string
  createdByUserId?: string
  createdByBotId?: string
  publishingStartedAt?: Date
  publishIdempotencyKey?: string
  publishOutcomeUncertain?: boolean
  lastError?: string
  createdAt: Date
  updatedAt: Date
}

export const socialPosts = (): Collection<SocialPostRecord> =>
  db().collection<SocialPostRecord>('social_posts')
