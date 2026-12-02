import type { BusinessContextInput } from '../types/business-context'

export const businessContextApi = {
  atlasGetBusinessContext: (teamId: string) => window.api.atlasGetBusinessContext(teamId),
  atlasSaveBusinessContext: (teamId: string, input: BusinessContextInput) =>
    window.api.atlasSaveBusinessContext(teamId, input),
  atlasExtractBusinessContext: (teamId: string, url: string, apply: boolean) =>
    window.api.atlasExtractBusinessContext(teamId, url, apply),
}
