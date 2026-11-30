import type { BusinessConnectorCatalogQuery } from '../types/business-connectors.ts'
import type { PersonalCredentialProvider } from '../types/team.ts'

export const connectorCatalogApi = {
  atlasListConnectorCatalog: (teamId: string, query: BusinessConnectorCatalogQuery) =>
    window.api.atlasListConnectorCatalog(teamId, query),
  atlasListConnectorTools: (
    teamId: string,
    provider: PersonalCredentialProvider,
    cursor?: string,
  ) => window.api.atlasListConnectorTools(teamId, provider, cursor),
}
