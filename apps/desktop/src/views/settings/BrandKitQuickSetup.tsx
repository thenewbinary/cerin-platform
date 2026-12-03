import { Rocket, Sparkles } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

type OpenAgentChat = (prompt: string, options?: { send?: boolean }) => void

/** Confirms the quick setup and offers the Growth Bot's mission, unsent, in a new chat. */
export function QuickSetupBanner({
  missionPrompt,
  onOpenAgentChat,
}: {
  missionPrompt: string
  onOpenAgentChat?: OpenAgentChat
}) {
  return (
    <div className="mb-6 flex flex-wrap items-center gap-3 rounded-xl border border-line-control bg-surface-raised p-4">
      <Sparkles aria-hidden className="size-4 shrink-0 text-status-success" />
      <div className="min-w-0 flex-1">
        <p className="text-[13px] font-medium text-main">
          {t('Your Brand Kit and Social Command Center are set up.')}
        </p>
        <p className="mt-0.5 text-[12.5px] text-tertiary">
          {t('Review the Growth Bot’s first mission, then send it.')}
        </p>
      </div>
      {onOpenAgentChat && (
        <Button
          type="button"
          size="sm"
          onClick={() => onOpenAgentChat(missionPrompt, { send: false })}
        >
          <Rocket className="size-3.5" />
          {t('Launch Growth Bot')}
        </Button>
      )}
    </div>
  )
}
