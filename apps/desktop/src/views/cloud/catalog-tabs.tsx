import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import type { CatalogScope } from '../../types/business-connectors'

/** Business tools, or every integration: the catalog's scope, beside the search. */
export function CatalogScopeToggle({
  scope,
  onChange,
}: {
  scope: CatalogScope
  onChange: (scope: CatalogScope) => void
}) {
  return (
    <div className="mt-3 flex flex-wrap gap-2">
      {(['business', 'all'] as const).map((option) => (
        <Button
          key={option}
          size="sm"
          variant={scope === option ? 'secondary' : 'ghost'}
          aria-pressed={scope === option}
          onClick={() => onChange(option)}
        >
          {option === 'business' ? t('Business tools') : t('All integrations')}
        </Button>
      ))}
    </div>
  )
}

/** Manage connections: the member's own, or what the team shares. */
export function ManageTabs({
  tab,
  onChange,
}: {
  tab: 'mine' | 'shared'
  onChange: (tab: 'mine' | 'shared') => void
}) {
  return (
    <div className="mt-5 flex gap-2">
      {(['mine', 'shared'] as const).map((option) => (
        <Button
          key={option}
          variant={tab === option ? 'secondary' : 'ghost'}
          aria-pressed={tab === option}
          onClick={() => onChange(option)}
        >
          {option === 'mine' ? t('My connections') : t('Shared with the team')}
        </Button>
      ))}
    </div>
  )
}

/** Nothing anywhere matches, said only once every search has answered. */
export function NoMatches({ query }: { query: string }) {
  return (
    <div className="flex min-h-44 items-center justify-center text-[12.5px] text-tertiary">
      {t('No connectors match “{query}”.', { query })}
    </div>
  )
}
