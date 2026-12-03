import type {
  ApproveSocialPostInput,
  BootstrapBusinessInput,
  BootstrapBusinessResult,
  GrowthOverview,
  RejectSocialPostInput,
  SocialPostActionResult,
} from '../types/growth'

export type WindowSocialGrowthApi = {
  atlasApproveSocialPost(
    teamId: string,
    postId: string,
    input: ApproveSocialPostInput,
  ): Promise<SocialPostActionResult>
  atlasRejectSocialPost(
    teamId: string,
    postId: string,
    input: RejectSocialPostInput,
  ): Promise<SocialPostActionResult>
  atlasPublishSocialPost(teamId: string, postId: string): Promise<SocialPostActionResult>
  atlasBootstrapBusiness(
    teamId: string,
    input: BootstrapBusinessInput,
  ): Promise<BootstrapBusinessResult>
  atlasGetGrowthOverview(teamId: string): Promise<GrowthOverview>
}
