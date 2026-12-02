import clsx from 'clsx'

import { t } from '../../i18n'

export type BotStarterMode = 'standard' | 'coordinate' | 'autonomous' | 'ceo'

type StarterOption = {
  id: BotStarterMode
  label: string
  description: string
}

export function BotStarterPicker({
  value,
  onChange,
  disabled,
}: {
  value: BotStarterMode
  onChange: (value: BotStarterMode) => void
  disabled: boolean
}) {
  const options: StarterOption[] = [
    {
      id: 'standard',
      label: t('Standard'),
      description: t('Learns your preferences and acts when you ask.'),
    },
    {
      id: 'coordinate',
      label: t('Coordinate'),
      description: t('Break down work, delegate tasks, and follow up on results.'),
    },
    {
      id: 'autonomous',
      label: t('Autonomous'),
      description: t(
        'Works continuously on schedules, drafts deliverables, and asks for sign-off.',
      ),
    },
    {
      id: 'ceo',
      label: t('CEO'),
      description: t(
        'Runs businesses across teams, boards, dream proposals, and founder sign-offs.',
      ),
    },
  ]
  const active = options.find((option) => option.id === value) ?? options[0]

  return (
    <div className="space-y-1.5">
      <div className="text-[12px] font-medium text-secondary">{t('Working style')}</div>
      <div
        role="radiogroup"
        aria-label={t('Working style')}
        aria-describedby="bot-starter-description"
        className="grid grid-cols-4 gap-1 rounded-lg border border-line-control/70 bg-surface-sunken p-1"
      >
        {options.map((option) => {
          const selected = option.id === value

          return (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={disabled}
              onClick={() => onChange(option.id)}
              className={clsx(
                'h-7 rounded-md px-2 text-[12px] font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-line-focus',
                selected
                  ? 'bg-surface text-main shadow-sm'
                  : 'text-tertiary hover:text-main disabled:opacity-50',
              )}
            >
              {option.label}
            </button>
          )
        })}
      </div>
      <p id="bot-starter-description" className="text-[12px] leading-relaxed text-tertiary">
        {active.description}
      </p>
    </div>
  )
}
