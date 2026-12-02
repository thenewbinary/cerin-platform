import { Check, Pencil } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { approvePrompt, editPrompt } from './feedActions'

import type { ButtonVariant } from '../../components/ui/button'
import type { DashboardFeedItem, OpenAgentChat } from '../schema'
import type { MouseEvent, ReactNode } from 'react'

/**
 * Sends one request to the Bot, then stays disabled and says so, so a second
 * press cannot ask twice. The panel shows the result once the Bot reports.
 */
export function SendToBotButton({
  prompt,
  onAction,
  variant = 'secondary',
  icon,
  children,
  className,
}: {
  prompt: () => string
  onAction: OpenAgentChat
  variant?: ButtonVariant
  icon?: ReactNode
  children: ReactNode
  className?: string
}) {
  const [sent, setSent] = useState(false)

  return (
    <Button
      size="sm"
      variant={variant}
      disabled={sent}
      className={className}
      onClick={(event: MouseEvent) => {
        // A card's own link must not open as well.
        event.stopPropagation()
        setSent(true)
        onAction(prompt())
      }}
    >
      {sent ? <Check aria-hidden className="size-3.5" /> : icon}
      {sent ? t('Sent to Bot') : children}
    </Button>
  )
}

/** The persistent Approve / Edit pair on a post waiting for sign-off. */
export function ApprovalActions({
  item,
  onAction,
  compact = false,
}: {
  item: DashboardFeedItem
  onAction: OpenAgentChat
  /** A narrow calendar card: Edit shrinks to its icon. */
  compact?: boolean
}) {
  return (
    <div className="flex items-center gap-1.5">
      <SendToBotButton
        variant="primary"
        prompt={() => approvePrompt(item)}
        onAction={onAction}
        className={compact ? 'min-w-0 flex-1' : undefined}
      >
        {t('Approve')}
      </SendToBotButton>
      <Button
        size="sm"
        variant="secondary"
        aria-label={compact ? t('Edit') : undefined}
        title={compact ? t('Edit') : undefined}
        onClick={(event: MouseEvent) => {
          event.stopPropagation()
          onAction(editPrompt(item), { send: false })
        }}
      >
        <Pencil aria-hidden className="size-3.5" />
        {!compact && t('Edit')}
      </Button>
    </div>
  )
}
