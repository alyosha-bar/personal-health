import { PERIODS } from '../period'
import type { Period } from '../period'

type Props = {
  period: Period
  label: string
  canGoNext: boolean
  onPeriodChange: (period: Period) => void
  onPrevious: () => void
  onNext: () => void
  onToday: () => void
}

export function PeriodBar({
  period,
  label,
  canGoNext,
  onPeriodChange,
  onPrevious,
  onNext,
  onToday,
}: Props) {
  return (
    <section className="period-bar">
      <div className="segmented" role="group" aria-label="Period">
        {PERIODS.map((option) => (
          <button
            key={option.value}
            className={option.value === period ? 'active' : ''}
            aria-pressed={option.value === period}
            onClick={() => onPeriodChange(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>

      <div className="period-nav">
        <button className="icon-button" aria-label={`Previous ${period}`} onClick={onPrevious}>
          ‹
        </button>
        <span className="period-label">{label}</span>
        <button
          className="icon-button"
          aria-label={`Next ${period}`}
          disabled={!canGoNext}
          onClick={onNext}
        >
          ›
        </button>
        {canGoNext && (
          <button className="icon-button today" onClick={onToday}>
            Today
          </button>
        )}
      </div>
    </section>
  )
}
