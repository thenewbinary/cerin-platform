import { ipcRenderer } from 'electron'

import type { BusinessConnectorCatalogQuery } from '../../src/types/business-connectors'
import type { PersonalCredentialProvider } from '../../src/types/team'

/** The business connector catalog: server-searched pages, and a service's tools on demand. */
export const connectorCatalogApi = {
  atlasListConnectorCatalog: (teamId: string, query: BusinessConnectorCatalogQuery) =>
    ipcRenderer.invoke('atlas:listConnectorCatalog', teamId, query),
  atlasListConnectorTools: (
    teamId: string,
    provider: PersonalCredentialProvider,
    cursor?: string,
  ) => ipcRenderer.invoke('atlas:listConnectorTools', teamId, provider, cursor),
}
