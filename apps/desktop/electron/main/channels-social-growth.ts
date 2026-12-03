import * as atlas from '../atlas'

import type {
  ApproveSocialPostInput,
  BootstrapBusinessInput,
  RejectSocialPostInput,
} from '../../src/types/growth'

export const socialGrowthChannels = {
  'atlas:approveSocialPost': (
    _e: unknown,
    teamId: string,
    postId: string,
    input: ApproveSocialPostInput,
  ) => atlas.approveSocialPost(teamId, postId, input),
  'atlas:rejectSocialPost': (
    _e: unknown,
    teamId: string,
    postId: string,
    input: RejectSocialPostInput,
  ) => atlas.rejectSocialPost(teamId, postId, input),
  'atlas:publishSocialPost': (_e: unknown, teamId: string, postId: string) =>
    atlas.publishSocialPost(teamId, postId),
  'atlas:bootstrapBusiness': (_e: unknown, teamId: string, input: BootstrapBusinessInput) =>
    atlas.bootstrapBusiness(teamId, input),
  'atlas:getGrowthOverview': (_e: unknown, teamId: string) => atlas.getGrowthOverview(teamId),
}
