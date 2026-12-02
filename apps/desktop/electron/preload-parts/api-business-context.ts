import { ipcRenderer } from 'electron'

import type { BusinessContextInput } from '../../src/types/business-context'

export const businessContextApi = {
  atlasGetBusinessContext: (teamId: string) =>
    ipcRenderer.invoke('atlas:getBusinessContext', teamId),
  atlasSaveBusinessContext: (teamId: string, input: BusinessContextInput) =>
    ipcRenderer.invoke('atlas:saveBusinessContext', teamId, input),
  atlasExtractBusinessContext: (teamId: string, url: string, apply: boolean) =>
    ipcRenderer.invoke('atlas:extractBusinessContext', teamId, url, apply),
}
