import clsx from 'clsx'
import { X } from 'lucide-react'
import { useEffect, useRef } from 'react'

import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'

import { LIMITS } from './brandKit'
import { IdentityFields, VoiceFields } from './BrandKitIdentity'
import { ColorFields } from './BrandKitPalette'
import { brandHex, family, imageUrl, legibleOn } from './brandType'
import { Field } from './shared'
import { inputClasses } from './styles'

import type { BrandSection } from './BrandBoard'
import type { BrandKitDraft } from './brandKit'
import type { ReactNode } from 'react'

type Props = {
  open: boolean
  section: BrandSection
  draft: BrandKitDraft
  update: (patch: Partial<BrandKitDraft>) => void
  onSection: (section: BrandSection) => void
  onClose: () => void
}

/**
 * Every Brand Kit input in one drawer beside the board, which redraws as you type.
 * It stays mounted while closed, so an edit in progress survives closing it.
 */
export function BrandInspector({ open, section, draft, update, onSection, onClose }: Props) {
  const refs = useRef<Partial<Record<BrandSection, HTMLElement | null>>>({})
  const sections: { id: BrandSection; label: string; body: ReactNode }[] = [
    {
      id: 'identity',
      label: t('Identity'),
      body: <IdentityFields draft={draft} update={update} />,
    },
    { id: 'colors', label: t('Colors'), body: <ColorFields draft={draft} update={update} /> },
    {
      id: 'typography',
      label: t('Typography'),
      body: <FontFields draft={draft} update={update} />,
    },
    { id: 'logo', label: t('Logo'), body: <LogoField draft={draft} update={update} /> },
    { id: 'voice', label: t('Voice'), body: <VoiceFields draft={draft} update={update} /> },
  ]

  useEffect(() => {
    if (open) refs.current[section]?.scrollIntoView?.({ block: 'start', behavior: 'smooth' })
  }, [open, section])

  return (
    <aside
      aria-label={t('Brand inspector')}
      hidden={!open}
      className="sticky top-0 ml-6 max-h-screen w-[360px] shrink-0 self-start overflow-hidden rounded-2xl border border-line-control bg-surface-sheet shadow-lg"
    >
      <header className="flex items-center gap-2 border-b border-line-control/70 px-4 py-3">
        <h2 className="flex-1 text-[14px] font-semibold text-main">{t('Edit brand')}</h2>
        <IconButton size="sm" label={t('Close')} icon={<X />} onClick={onClose} />
      </header>
      <Preview draft={draft} />
      <nav className="flex gap-1 overflow-x-auto border-b border-line-control/70 px-3 py-2">
        {sections.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            aria-current={id === section ? 'true' : undefined}
            onClick={() => onSection(id)}
            className="shrink-0 rounded-full px-2.5 py-1 text-[12px] text-secondary outline-none transition-colors duration-[120ms] hover:text-main focus-visible:ring-2 focus-visible:ring-line-focus aria-[current]:bg-state-selected aria-[current]:text-main"
          >
            {label}
          </button>
        ))}
      </nav>
      <div className="max-h-[calc(100vh-188px)] overflow-y-auto">
        {sections.map(({ id, label, body }) => (
          <section
            key={id}
            ref={(element) => {
              refs.current[id] = element
            }}
            className={clsx(
              'scroll-mt-2 border-b border-line-control/70 px-4 py-4 last:border-b-0',
              id === section && 'bg-state-hover/40',
            )}
          >
            <h3 className="mb-3 text-[11px] font-medium uppercase tracking-[0.08em] text-tertiary">
              {label}
            </h3>
            <div className="flex flex-col gap-3">{body}</div>
          </section>
        ))}
      </div>
    </aside>
  )
}

/** The name and tagline in the brand's colors and fonts, redrawn as each field changes. */
function Preview({ draft }: { draft: BrandKitDraft }) {
  const paper = brandHex(draft.colors.secondary, '#FFFFFF')
  const ink = legibleOn(paper, brandHex(draft.colors.primary, '') || null)

  return (
    <div className="px-4 pt-3" aria-hidden>
      <div className="rounded-xl px-4 py-3" style={{ backgroundColor: paper, color: ink }}>
        <p
          className="truncate text-[18px] font-semibold"
          style={{ fontFamily: family(draft.headingFont) }}
        >
          {draft.companyName.trim() || t('Your company')}
        </p>
        <p className="truncate text-[12px]" style={{ fontFamily: family(draft.bodyFont) }}>
          {draft.tagline.trim() || t('A tagline your audience remembers.')}
        </p>
      </div>
    </div>
  )
}

type FieldsProps = { draft: BrandKitDraft; update: (patch: Partial<BrandKitDraft>) => void }

function FontFields({ draft, update }: FieldsProps) {
  return (
    <>
      <Field label={t('Heading font')}>
        <input
          value={draft.headingFont}
          maxLength={LIMITS.font}
          placeholder="Inter Display"
          spellCheck={false}
          className={inputClasses}
          onChange={(event) => update({ headingFont: event.target.value })}
        />
      </Field>
      <Field label={t('Body font')}>
        <input
          value={draft.bodyFont}
          maxLength={LIMITS.font}
          placeholder="Inter"
          spellCheck={false}
          className={inputClasses}
          onChange={(event) => update({ bodyFont: event.target.value })}
        />
      </Field>
    </>
  )
}

function LogoField({ draft, update }: FieldsProps) {
  const logo = imageUrl(draft.logoUrl)

  return (
    <Field
      label={t('Logo URL')}
      hint={draft.logoUrl.trim() && !logo ? t('Use an https:// address.') : undefined}
    >
      <input
        value={draft.logoUrl}
        maxLength={LIMITS.url}
        placeholder="https://example.com/logo.svg"
        spellCheck={false}
        className={inputClasses}
        onChange={(event) => update({ logoUrl: event.target.value })}
      />
    </Field>
  )
}
