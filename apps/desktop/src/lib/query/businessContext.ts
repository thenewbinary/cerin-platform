import { queryOptions } from '@tanstack/react-query'

import { api } from '../../api.ts'

import { queryKeys } from './keys.ts'

/** A team's company profile and brand kit, which every member reads and edits. */
export const businessContextQuery = (teamId: string) =>
  queryOptions({
    queryKey: queryKeys.businessContext(teamId),
    queryFn: () => api.atlasGetBusinessContext(teamId),
  })
