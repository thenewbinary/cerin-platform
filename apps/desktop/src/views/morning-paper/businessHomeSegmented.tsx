import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from '@ui-sdk/react/segmented-control'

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
