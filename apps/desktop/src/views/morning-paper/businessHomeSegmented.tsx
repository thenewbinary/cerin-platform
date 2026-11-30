import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from '@ui-sdk/react/segmented-control'

import { t } from '../../i18n/index.ts'

import { homeRememberPeriod } from './businessHomeModel.ts'

import type { HomePeriod } from './businessHomeModel.ts'

/** Home's small choice rows (period, chart or table), on ui-sdk's segmented control. */
export function HomeSegmented<T extends string>({
  label,
  value,
  options,
  onChange,
  size = 'md',
}: {
  label: string
  value: T
  options: readonly { value: T; label: string }[]
  onChange: (value: T) => void
  size?: 'sm' | 'md'
}) {
  return (
    <SegmentedControl
      aria-label={label}
      className="business-home-segmented"
      data-size={size}
      value={value}
      loop={false}
      onValueChange={(next) => {
        const option = options.find((item) => item.value === next)

        if (option && option.value !== value) onChange(option.value)
      }}
    >
      <SegmentedControlIndicator className="business-home-segmented-indicator" />
      {options.map((option) => (
        <SegmentedControlItem key={option.value} value={option.value}>
          {option.label}
        </SegmentedControlItem>
      ))}
    </SegmentedControl>
  )
}

/** The reporting period; a range the member picks is remembered for the next visit. */
export function HomePeriodControl({
  value,
  onChange,
}: {
  value: HomePeriod
  onChange: (period: HomePeriod) => void
}) {
  return (
    <HomeSegmented<HomePeriod>
      label={t('Reporting period')}
      value={value}
      onChange={(next) => {
        onChange(next)
        homeRememberPeriod(next)
      }}
      options={[
        { value: '7d', label: t('7 days') },
        { value: '30d', label: t('30 days') },
      ]}
    />
  )
}
