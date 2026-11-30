import { queryClient } from './client.ts'
import { queryKeys } from './keys.ts'

/** The event open views without a query (Settings) listen for. */
export const PERSONAL_CREDENTIALS_CHANGED_EVENT = 'personal-credentials:changed'

// What a personal connection changing makes stale: the accounts, the access options listing them,
// and the catalog's connected state. Matched by the third key part so every team is covered when
// the change names none.
const AFFECTED = new Set(['personal-credentials', 'credential-options', 'connector-catalog'])

/** After a confirmed connect or disconnect: refresh accounts, access options and catalog together. */
export function refreshPersonalAccess(teamId?: string | null) {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(PERSONAL_CREDENTIALS_CHANGED_EVENT))
  }
  if (teamId) {
    for (const key of [
      queryKeys.personalCredentials(teamId),
      queryKeys.credentialOptions(teamId),
      queryKeys.connectorCatalog(teamId),
    ]) {
      void queryClient.invalidateQueries({ queryKey: key })
    }

    return
  }
  void queryClient.invalidateQueries({
    predicate: (query) => query.queryKey[0] === 'team' && AFFECTED.has(String(query.queryKey[2])),
  })
}
