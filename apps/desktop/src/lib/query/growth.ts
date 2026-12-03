import { queryOptions } from '@tanstack/react-query'

import { api } from '../../api.ts'

import { queryKeys } from './keys.ts'

/** The team's AI credits, Cloud Computer provider, Brand Kit status and growth rails. */
export const growthOverviewQuery = (teamId: string) =>
  queryOptions({
    queryKey: queryKeys.growthOverview(teamId),
    queryFn: () => api.atlasGetGrowthOverview(teamId),
  })
