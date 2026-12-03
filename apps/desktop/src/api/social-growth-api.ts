import type {
  ApproveSocialPostInput,
  BootstrapBusinessInput,
  RejectSocialPostInput,
} from '../types/growth'

export const socialGrowthApi = {
  atlasApproveSocialPost: (teamId: string, postId: string, input: ApproveSocialPostInput) =>
    window.api.atlasApproveSocialPost(teamId, postId, input),
  atlasRejectSocialPost: (teamId: string, postId: string, input: RejectSocialPostInput) =>
    window.api.atlasRejectSocialPost(teamId, postId, input),
  atlasPublishSocialPost: (teamId: string, postId: string) =>
    window.api.atlasPublishSocialPost(teamId, postId),
  atlasBootstrapBusiness: (teamId: string, input: BootstrapBusinessInput) =>
    window.api.atlasBootstrapBusiness(teamId, input),
  atlasGetGrowthOverview: (teamId: string) => window.api.atlasGetGrowthOverview(teamId),
}
