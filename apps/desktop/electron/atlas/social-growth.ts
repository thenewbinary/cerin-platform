import { call } from './client'

import type {
  ApproveSocialPostInput,
  BootstrapBusinessInput,
  BootstrapBusinessResult,
  GrowthOverview,
  RejectSocialPostInput,
  SocialPostActionResult,
} from '../../src/types/growth'

const team = (teamId: string) => `/teams/${encodeURIComponent(teamId)}`
const post = (teamId: string, postId: string, action: string) =>
  `${team(teamId)}/social/posts/${encodeURIComponent(postId)}/${action}`

export function approveSocialPost(
  teamId: string,
  postId: string,
  input: ApproveSocialPostInput,
): Promise<SocialPostActionResult> {
  return call<SocialPostActionResult>('POST', post(teamId, postId, 'approve'), input, {
    retry: false,
  })
}

export function rejectSocialPost(
  teamId: string,
  postId: string,
  input: RejectSocialPostInput,
): Promise<SocialPostActionResult> {
  return call<SocialPostActionResult>('POST', post(teamId, postId, 'reject'), input, {
    retry: false,
  })
}

export function publishSocialPost(teamId: string, postId: string): Promise<SocialPostActionResult> {
  return call<SocialPostActionResult>('POST', post(teamId, postId, 'publish'), undefined, {
    retry: false,
  })
}

export function bootstrapBusiness(
  teamId: string,
  input: BootstrapBusinessInput,
): Promise<BootstrapBusinessResult> {
  return call<BootstrapBusinessResult>(
    'POST',
    `${team(teamId)}/business-context/bootstrap`,
    input,
    { retry: false, timeoutMs: 45_000 },
  )
}

export function getGrowthOverview(teamId: string): Promise<GrowthOverview> {
  return call<GrowthOverview>('GET', `${team(teamId)}/growth-tools/overview`)
}
