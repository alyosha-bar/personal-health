import { useMemo, useState } from 'react'
import { periodLabel, periodRange, shiftPeriod, toISO } from './period'
import type { Period } from './period'

export const usePeriod = (initial: Period = 'week') => {
  const [period, setPeriod] = useState<Period>(initial)
  const [anchor, setAnchor] = useState(() => new Date())

  const { start, end } = useMemo(() => periodRange(period, anchor), [period, anchor])
  const current = useMemo(() => periodRange(period, new Date()), [period])

  return {
    period,
    setPeriod,
    start,
    end,
    startISO: toISO(start),
    endISO: toISO(end),
    label: periodLabel(period, start, end),
    canGoNext: !(end >= current.start && start <= current.end),
    previous: () => setAnchor((value) => shiftPeriod(period, value, -1)),
    next: () => setAnchor((value) => shiftPeriod(period, value, 1)),
    today: () => setAnchor(new Date()),
  }
}
