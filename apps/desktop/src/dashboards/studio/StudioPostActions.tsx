import { useMutation } from '@tanstack/react-query'
import { Check, Loader2, Send } from 'lucide-react'
import { useRef } from 'react'

import { api, isNotFound, isRouteMissing, parseAtlasError } from '../../api'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { approvePrompt, publishPrompt } from '../outputs/feedActions'
import { SendToBotButton } from '../outputs/FeedButtons'

import { isMongoObjectId } from './studioModel'

import type { DashboardFeedItem, OpenAgentChat } from '../schema'
import type { MouseEvent } from 'react'

export type StudioPostBackend = {
  teamId?: string
  onRefreshDashboard?: () => Promise<void>
}

/** The backend publishes an approval without a date straight away, so only a dated post is approved directly. */
function hasValidScheduledAt(value: string | undefined): value is string {
  return Boolean(value && !Number.isNaN(Date.parse(value)))
}

/** A post the backend does not hold, or a backend without the route: the Bot approves it. */
function botApproves(err: unknown): boolean {
  return isNotFound(err) || isRouteMissing(err)
}

/**
 * Approves a stored, dated post directly, then refreshes the page so the calendar shows it
 * scheduled. Any other post is approved by the Bot, as before.
 */
export function ApproveScheduleButton({
  item,
  act,
  teamId,
  onRefreshDashboard,
}: { item: DashboardFeedItem; act: OpenAgentChat } & StudioPostBackend) {
  const scheduledAt = item.scheduledAt

  if (
    teamId &&
    isMongoObjectId(item.id) &&
    typeof api.atlasApproveSocialPost === 'function' &&
    hasValidScheduledAt(scheduledAt)
  )
    return (
      <DirectApproveButton
        item={item}
        act={act}
        teamId={teamId}
        scheduledAt={scheduledAt}
        onRefreshDashboard={onRefreshDashboard}
      />
    )

  return (
    <SendToBotButton
      variant="primary"
      prompt={() => approvePrompt(item)}
      onAction={act}
      icon={<Check className="size-3.5" />}
      className="flex-1"
    >
      {t('Approve & schedule')}
    </SendToBotButton>
  )
}

function DirectApproveButton({
  item,
  act,
  teamId,
  scheduledAt,
  onRefreshDashboard,
}: {
  item: DashboardFeedItem
  act: OpenAgentChat
  teamId: string
  scheduledAt: string
  onRefreshDashboard?: () => Promise<void>
}) {
  // isPending only renders after the click, so a second click before then would approve twice.
  const lockedRef = useRef(false)
  const approve = useMutation({
    mutationFn: () => api.atlasApproveSocialPost(teamId, item.id, { scheduledAt }),
    onSuccess: () => {
      toast.success(t('Approved and scheduled'))
      void onRefreshDashboard?.()
    },
    onError: (err) => {
      if (botApproves(err)) act(approvePrompt(item), { send: true })
      else {
        lockedRef.current = false
        toast.apiError(t('Couldn’t approve post'), err)
      }
    },
  })
  const settled = approve.isSuccess || (approve.isError && botApproves(approve.error))

  return (
    <Button
      size="sm"
      variant="primary"
      className="flex-1"
      disabled={approve.isPending || settled}
      onClick={(event: MouseEvent) => {
        event.stopPropagation()
        if (lockedRef.current || approve.isPending || settled) return
        lockedRef.current = true
        approve.mutate()
      }}
    >
      {approve.isPending ? (
        <Loader2 aria-hidden className="size-3.5 animate-spin" />
      ) : (
        <Check aria-hidden className="size-3.5" />
      )}
      {approve.isSuccess ? t('Approved') : t('Approve & schedule')}
    </Button>
  )
}

/** No publisher, a post the backend does not hold, or no route: the Bot publishes it itself. */
function botPublishes(err: unknown): boolean {
  return (
    parseAtlasError(err).code === 'social_publisher_not_configured' ||
    isNotFound(err) ||
    isRouteMissing(err)
  )
}

/** Publishes a stored, scheduled post now instead of waiting for its slot, or retries a failed one. */
export function PublishNowButton({
  item,
  act,
  teamId,
  retry = false,
  onRefreshDashboard,
}: {
  item: DashboardFeedItem
  act: OpenAgentChat
  teamId: string
  retry?: boolean
  onRefreshDashboard?: () => Promise<void>
}) {
  // isPending only renders after the click, so a second click before then would publish twice.
  const lockedRef = useRef(false)
  const publish = useMutation({
    mutationFn: () => api.atlasPublishSocialPost(teamId, item.id),
    onSuccess: (result) => {
      if (result.published) toast.success(t('Published'))
      else {
        lockedRef.current = false
        toast.error(
          t('Couldn’t publish post'),
          result.post.lastError || t('The channel could not publish this post right now.'),
        )
      }
      void onRefreshDashboard?.()
    },
    onError: (err) => {
      if (botPublishes(err)) act(publishPrompt(item), { send: true })
      else {
        lockedRef.current = false
        toast.apiError(t('Couldn’t publish post'), err)
      }
    },
  })
  const published = publish.data?.published === true
  const settled = published || (publish.isError && botPublishes(publish.error))
  const idle = retry ? t('Retry publish') : t('Publish now')

  return (
    <Button
      size="sm"
      variant="secondary"
      className="flex-1"
      disabled={publish.isPending || settled}
      onClick={() => {
        if (lockedRef.current || publish.isPending || settled) return
        lockedRef.current = true
        publish.mutate()
      }}
    >
      {publish.isPending ? (
        <Loader2 aria-hidden className="size-3.5 animate-spin" />
      ) : (
        <Send aria-hidden className="size-3.5" />
      )}
      {published ? t('Published') : idle}
    </Button>
  )
}
