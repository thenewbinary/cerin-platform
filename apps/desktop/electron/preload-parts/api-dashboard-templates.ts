import { ipcRenderer } from 'electron'

export const dashboardTemplatesApi = {
  dashboardsCreateSocialCommandCenter: (teamId: string, input: unknown) =>
    ipcRenderer.invoke('dashboards:create-social-command-center', teamId, input),
}
