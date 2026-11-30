import { ipcRenderer } from 'electron'

export const teamDataApi = {
  homeActivity: (teamId: string, range: '7d' | '30d', timeZone: string) =>
    ipcRenderer.invoke('home:activity', teamId, range, timeZone),
  homeCalendar: (teamId: string) => ipcRenderer.invoke('home:calendar', teamId),

  atlasPreviewTeamImport: () => ipcRenderer.invoke('atlas:previewTeamImport'),
  atlasConfirmTeamImport: (token: string, sourceMember?: string) =>
    ipcRenderer.invoke('atlas:confirmTeamImport', token, sourceMember),
  atlasCreateTeam: (name: string) => ipcRenderer.invoke('atlas:createTeam', name),
  atlasExportTeam: (teamId: string) => ipcRenderer.invoke('atlas:exportTeam', teamId),
  atlasInviteTeamMember: (teamId: string, inviteeEmail: string, role?: string) =>
    ipcRenderer.invoke('atlas:inviteTeamMember', teamId, inviteeEmail, role),
  atlasResendTeamInvitation: (teamId: string, invitationId: string) =>
    ipcRenderer.invoke('atlas:resendTeamInvitation', teamId, invitationId),
  atlasUpdateTeam: (teamId: string, input: { name: string }) =>
    ipcRenderer.invoke('atlas:updateTeam', teamId, input),
}
