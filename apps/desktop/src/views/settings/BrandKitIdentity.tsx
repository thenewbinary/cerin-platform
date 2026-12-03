import { t } from '../../i18n'

import { LIMITS } from './brandKit'
import { ChipListField } from './BrandKitFields'
import { Field } from './shared'
import { inputClasses } from './styles'

import type { BrandKitDraft } from './brandKit'

type Props = { draft: BrandKitDraft; update: (patch: Partial<BrandKitDraft>) => void }

/** Who the company is and who it sells to. */
export function IdentityFields({ draft, update }: Props) {
  return (
    <>
      <Field label={t('Company name')}>
        <input
          value={draft.companyName}
          maxLength={LIMITS.companyName}
          placeholder={t('Acme Inc.')}
          className={inputClasses}
          onChange={(event) => update({ companyName: event.target.value })}
        />
      </Field>
      <Field label={t('Tagline')}>
        <input
          value={draft.tagline}
          maxLength={LIMITS.tagline}
          placeholder={t('The one line you lead with')}
          className={inputClasses}
          onChange={(event) => update({ tagline: event.target.value })}
        />
      </Field>
      <Field label={t('Overview')} hint={t('What the company does, in a few sentences.')}>
        <textarea
          rows={4}
          value={draft.overview}
          maxLength={LIMITS.overview}
          className={`${inputClasses} h-auto py-2 leading-relaxed`}
          onChange={(event) => update({ overview: event.target.value })}
        />
      </Field>
      <Field label={t('Target audience')} hint={t('Who you sell to, and what they care about.')}>
        <input
          value={draft.audience}
          maxLength={LIMITS.audience}
          placeholder={t('Heads of growth at Series A SaaS companies')}
          className={inputClasses}
          onChange={(event) => update({ audience: event.target.value })}
        />
      </Field>
    </>
  )
}

/** How Bots sound, what they say and what they never say. */
export function VoiceFields({ draft, update }: Props) {
  return (
    <>
      <ChipListField
        label={t('Tone of voice')}
        placeholder={t('Confident, warm, plain-spoken…')}
        values={draft.toneOfVoice}
        max={LIMITS.toneOfVoice}
        onChange={(toneOfVoice) => update({ toneOfVoice })}
      />
      <ChipListField
        label={t('Preferred phrasing')}
        placeholder={t('Phrases you like to use')}
        values={draft.doSay}
        max={LIMITS.phrasing}
        tone="positive"
        onChange={(doSay) => update({ doSay })}
      />
      <ChipListField
        label={t('Never say')}
        placeholder={t('Game-changer, synergy, delve…')}
        values={draft.neverSay}
        max={LIMITS.phrasing}
        tone="negative"
        onChange={(neverSay) => update({ neverSay })}
      />
    </>
  )
}
