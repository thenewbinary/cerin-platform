import { t } from '../i18n/index.ts'

const EFFORT_LABELS: Record<string, string> = {
  low: t('Low'),
  medium: t('Medium'),
  high: t('High'),
  xhigh: t('Extra High'),
  max: t('Max'),
}

/** Cerin's own models, as the runtimes on a Cerin Box list them. */
export const CERIN_AI = 'Cerin AI'

const CERIN_MODELS: Record<string, { name: string; description: string }> = {
  auto: { name: 'Cerin Auto', description: t('Balanced for everyday work') },
  fast: { name: 'Cerin Fast', description: t('Quick replies and light tasks') },
  pro: { name: 'Cerin Pro', description: t('Deep reasoning and complex work') },
  coder: { name: 'Cerin Coder', description: t('Code and technical tasks') },
}

/** A `cerin/*` model id's name and description; one this build does not know yet is titled
 *  from its id. Never the upstream provider a Cerin model routes to. */
export function cerinModel(
  value: string | undefined,
): { name: string; description?: string } | undefined {
  const tier = value && /^cerin\/(.+)$/i.exec(value.trim())?.[1]?.toLowerCase()

  if (!tier) return undefined

  return (
    CERIN_MODELS[tier] ?? {
      name: ['Cerin', ...tier.split(/[-_\s]+/)]
        .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
        .join(' '),
    }
  )
}

/** Some runtimes name a model by family ("Opus") and put the version only in
 *  its description ("Opus 5.5 · …"); show the versioned name when present.
 *  Codex names models "GPT-6.1-Sol", which Codex desktop shows as "GPT-6.1 Sol".
 *  A `cerin/*` model goes by Cerin's own name ("Cerin Auto"). */
export function modelChoiceLabel(choice: {
  name: string
  description?: string
  value?: string
}): string {
  const cerin = cerinModel(choice.value)

  if (cerin) return cerin.name
  const name = choice.name.trim()
  const gpt = /^(GPT-\d[\d.]*)-([a-z]+)$/i.exec(name)

  if (gpt) return `${gpt[1]} ${gpt[2]}`
  if (!/^[A-Za-z]+$/.test(name)) return choice.name
  const versioned = choice.description?.match(new RegExp(`^${name}\\s+\\d[\\w.]*`, 'i'))

  return versioned ? `${name} ${versioned[0].slice(name.length).trim()}` : choice.name
}

/** Readable effort names; values this app does not know keep the runtime's name. */
export function effortLabel(choice: { value: string; name: string }): string {
  return EFFORT_LABELS[choice.value] ?? choice.name
}
