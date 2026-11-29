import type {
  BusinessConnectorCatalogPage,
  BusinessConnectorCatalogQuery,
  ConnectorToolPage,
} from '../types/business-connectors.ts'
import type { PersonalCredentialProvider } from '../types/team.ts'

export type WindowConnectorCatalogApi = {
  atlasListConnectorCatalog(
    teamId: string,
    query: BusinessConnectorCatalogQuery,
  ): Promise<BusinessConnectorCatalogPage>
  atlasListConnectorTools(
    teamId: string,
    provider: PersonalCredentialProvider,
    cursor?: string,
  ): Promise<ConnectorToolPage>
}
