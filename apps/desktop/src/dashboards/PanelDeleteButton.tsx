import { Trash2 } from 'lucide-react'

import { Tooltip } from '../components/ui/tooltip'
import { t } from '../i18n'

import type { DashboardPanel } from './schema'

/** Always shown in a panel's header, so removing it never hides behind the actions menu. */
export function PanelDeleteButton({
  panel,
  onDelete,
}: {
  panel: DashboardPanel
  onDelete: (panel: DashboardPanel) => void
}) {
  return (
    <Tooltip
      content={t('Delete panel')}
      trigger={
        <button
          type="button"
          aria-label={t('Delete {name}', { name: panel.title })}
          className="rounded p-1 text-tertiary outline-none hover:bg-error/10 hover:text-error focus-visible:bg-state-hover focus-visible:text-main"
          onClick={() => onDelete(panel)}
        />
      }
    >
      <Trash2 className="h-3.5 w-3.5" />
    </Tooltip>
  )
}
