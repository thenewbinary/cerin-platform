import { CalendarDays, Plus } from 'lucide-react'
import { createPortal } from 'react-dom'

import { Button } from '../../components/ui/button'
import { useToolbarSlot } from '../../hooks/useToolbarControls'
import { useWorkspaceTab } from '../../hooks/useWorkspaceTab'
import { t } from '../../i18n'

type Props = {
  embedded: boolean
  creatingTemplate: boolean
  createDashboard: () => Promise<void>
  createSocialCommandCenter: () => Promise<void>
}

/**
 * The list's create actions. On the Dashboards page "New Social Command Center" joins the
 * toolbar row beside its "New dashboard" CTA; on the team home both sit above the boards.
 */
export function CreateActions({
  embedded,
  creatingTemplate,
  createDashboard,
  createSocialCommandCenter,
}: Props) {
  const { isActive } = useWorkspaceTab()
  const toolbarRight = useToolbarSlot('right', !embedded && isActive)
  const social = (
    <Button
      variant={embedded ? 'ghost' : 'secondary'}
      size="sm"
      disabled={creatingTemplate}
      onClick={() => void createSocialCommandCenter()}
    >
      <CalendarDays className="size-3.5" />
      {t('New Social Command Center')}
    </Button>
  )

  if (!embedded) return toolbarRight ? createPortal(social, toolbarRight) : null

  return (
    <div className="mb-3 flex justify-end gap-2">
      {social}
      <Button variant="ghost" size="sm" onClick={() => void createDashboard()}>
        <Plus className="size-3.5" />
        {t('New custom board')}
      </Button>
    </div>
  )
}
