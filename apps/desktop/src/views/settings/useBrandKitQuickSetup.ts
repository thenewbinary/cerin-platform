import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { api } from '../../api'
import { toast } from '../../components/ui/toast'
import { notifyDashboardsChanged } from '../../dashboards/dashboardEvents'
import { t } from '../../i18n'
import { queryKeys } from '../../lib/query/keys'

import type { BusinessContextRecord, BusinessContextResponse } from '../../types/business-context'

/**
 * One URL sets up the Brand Kit and a pinned Social Command Center, and hands back the
 * Growth Bot's first mission for the founder to read before sending.
 */
export function useBrandKitQuickSetup(
  teamId: string,
  onApplied: (context: BusinessContextRecord) => void,
) {
  const queryClient = useQueryClient()
  const [missionPrompt, setMissionPrompt] = useState<string | null>(null)
  const mutation = useMutation({
    mutationFn: (url: string) =>
      api.atlasBootstrapBusiness(teamId, { url, createSocialDashboard: true }),
    onSuccess: (result) => {
      if (result.dashboard || result.createdDashboard) {
        // The new Social Command Center belongs in every list of the team's dashboards.
        void queryClient.invalidateQueries({
          queryKey: queryKeys.team(teamId),
          predicate: (query) => query.queryKey.includes('dashboards'),
        })
        notifyDashboardsChanged(teamId)
      }
      if (!result.context) {
        toast.error(
          t('Couldn’t finish quick setup'),
          t('Try extracting from the URL or filling in your brand details manually.'),
        )

        return
      }
      queryClient.setQueryData<BusinessContextResponse>(queryKeys.businessContext(teamId), {
        configured: true,
        context: result.context,
      })
      onApplied(result.context)
      toast.success(t('Brand Kit and Social Studio are ready'))
      if (result.growthBotMissionPrompt.trim()) setMissionPrompt(result.growthBotMissionPrompt)
    },
    onError: (err) => toast.apiError(t('Couldn’t set up from that website'), err),
  })

  return {
    run: (url: string) => mutation.mutate(url),
    running: mutation.isPending,
    missionPrompt,
  }
}
