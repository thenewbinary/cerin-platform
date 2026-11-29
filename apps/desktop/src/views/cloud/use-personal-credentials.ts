import { useQuery } from '@tanstack/react-query'

import { personalCredentialsQuery, teamGoogleClientQuery } from '../../lib/query/connectors'

/**
 * The member's own accounts and whether this team can connect Google ones. `credentials` is null
 * until the first answer and stays the last good list through a failed refresh; `failed` says the
 * list could not be read, so callers never mistake that for "nothing connected".
 */
export function usePersonalCredentials(teamId: string) {
  const credentialsQuery = useQuery(personalCredentialsQuery(teamId))
  // Whether Google accounts can connect here; unknown (null) leaves Connect to say why if not.
  const googleQuery = useQuery(teamGoogleClientQuery(teamId))

  return {
    credentials: credentialsQuery.data ?? null,
    failed: credentialsQuery.isError && credentialsQuery.data === undefined,
    googleClient: googleQuery.data ?? null,
    refresh: () => void credentialsQuery.refetch(),
  }
}
