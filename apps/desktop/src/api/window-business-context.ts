import type {
  BusinessContextInput,
  BusinessContextResponse,
  ExtractBusinessContextResult,
} from '../types/business-context'

export type WindowBusinessContextApi = {
  atlasGetBusinessContext(teamId: string): Promise<BusinessContextResponse>
  atlasSaveBusinessContext(
    teamId: string,
    input: BusinessContextInput,
  ): Promise<BusinessContextResponse>
  atlasExtractBusinessContext(
    teamId: string,
    url: string,
    apply: boolean,
  ): Promise<ExtractBusinessContextResult>
}
