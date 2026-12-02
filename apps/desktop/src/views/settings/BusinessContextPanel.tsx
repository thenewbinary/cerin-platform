import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { LIMITS } from './brandKit'
import { CompetitorsList, ProductsList, SocialHandlesList } from './BrandKitLists'
import { inputClasses } from './styles'

import type { BrandKitDraft } from './brandKit'

type Props = { draft: BrandKitDraft; update: (patch: Partial<BrandKitDraft>) => void }

/** What the business does and sells, beside who it talks to and competes with. */
export function BusinessContextPanel({ draft, update }: Props) {
  return (
    <div className="grid gap-x-12 gap-y-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <div className="flex flex-col gap-8">
        <InlineText
          label={t('Overview')}
          hint={t('What the company does, in a few sentences.')}
          value={draft.overview}
          max={LIMITS.overview}
          multiline
          onChange={(overview) => update({ overview })}
        />
        <InlineText
          label={t('Target audience')}
          hint={t('Who you sell to, and what they care about.')}
          value={draft.audience}
          max={LIMITS.audience}
          onChange={(audience) => update({ audience })}
        />
      </div>
      <div className="flex flex-col gap-8">
        <ProductsList items={draft.products} onChange={(products) => update({ products })} />
        <SocialHandlesList
          items={draft.socialHandles}
          onChange={(socialHandles) => update({ socialHandles })}
        />
        <CompetitorsList
          items={draft.competitors}
          onChange={(competitors) => update({ competitors })}
        />
      </div>
    </div>
  )
}

/** Text read as prose, with an Edit button that turns it into a field in place. */
function InlineText({
  label,
  hint,
  value,
  max,
  multiline = false,
  onChange,
}: {
  label: string
  hint: string
  value: string
  max: number
  multiline?: boolean
  onChange: (value: string) => void
}) {
  const [editing, setEditing] = useState(false)
  const field = {
    value,
    maxLength: max,
    'aria-label': label,
    autoFocus: true,
    onChange: (event: { target: { value: string } }) => onChange(event.target.value),
  }

  return (
    <section>
      <div className="flex items-baseline gap-2 border-b border-line-control pb-2">
        <h3 className="text-[13px] font-semibold text-main">{label}</h3>
        <Button
          type="button"
          size="xs"
          variant="ghost"
          className="ml-auto"
          onClick={() => setEditing((open) => !open)}
        >
          {editing ? t('Done') : t('Edit')}
        </Button>
      </div>
      <div className="mt-3">
        {!editing ? (
          <p
            className={
              value.trim()
                ? 'whitespace-pre-line text-[14px] leading-relaxed text-main'
                : 'text-[13px] text-tertiary'
            }
          >
            {value.trim() || hint}
          </p>
        ) : multiline ? (
          <textarea {...field} rows={6} className={`${inputClasses} h-auto py-2 leading-relaxed`} />
        ) : (
          <input {...field} className={inputClasses} />
        )}
      </div>
    </section>
  )
}
