import { ipcRenderer } from 'electron'

import type {
  ApproveSocialPostInput,
  BootstrapBusinessInput,
  RejectSocialPostInput,
} from '../../src/types/growth'

export const socialGrowthApi = {
  atlasApproveSocialPost: (teamId: string, postId: string, input: ApproveSocialPostInput) =>
    ipcRenderer.invoke('atlas:approveSocialPost', teamId, postId, input),
  atlasRejectSocialPost: (teamId: string, postId: string, input: RejectSocialPostInput) =>
    ipcRenderer.invoke('atlas:rejectSocialPost', teamId, postId, input),
  atlasPublishSocialPost: (teamId: string, postId: string) =>
    ipcRenderer.invoke('atlas:publishSocialPost', teamId, postId),
  atlasBootstrapBusiness: (teamId: string, input: BootstrapBusinessInput) =>
    ipcRenderer.invoke('atlas:bootstrapBusiness', teamId, input),
  atlasGetGrowthOverview: (teamId: string) => ipcRenderer.invoke('atlas:getGrowthOverview', teamId),
}
