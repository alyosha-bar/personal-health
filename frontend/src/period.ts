export type Period = 'week' | 'month' | 'year'

export const PERIODS: { value: Period; label: string }[] = [
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
  { value: 'year', label: 'Year' },
]

export const toISO = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate(),
  ).padStart(2, '0')}`

export const periodRange = (period: Period, anchor: Date) => {
  if (period === 'week') {
    const start = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate())
    start.setDate(start.getDate() - ((start.getDay() + 6) % 7))
    const end = new Date(start)
    end.setDate(end.getDate() + 6)
    return { start, end }
  }
  if (period === 'month') {
    return {
      start: new Date(anchor.getFullYear(), anchor.getMonth(), 1),
      end: new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0),
    }
  }
  return {
    start: new Date(anchor.getFullYear(), 0, 1),
    end: new Date(anchor.getFullYear(), 11, 31),
  }
}

export const shiftPeriod = (period: Period, anchor: Date, delta: number) => {
  if (period === 'week') {
    const next = new Date(anchor)
    next.setDate(next.getDate() + delta * 7)
    return next
  }
  if (period === 'month') {
    return new Date(anchor.getFullYear(), anchor.getMonth() + delta, 1)
  }
  return new Date(anchor.getFullYear() + delta, 0, 1)
}

export const periodLabel = (period: Period, start: Date, end: Date) => {
  if (period === 'week') {
    const startMonth = start.toLocaleDateString(undefined, { month: 'short' })
    const endMonth = end.toLocaleDateString(undefined, { month: 'short' })
    if (start.getMonth() === end.getMonth()) {
      return `${start.getDate()} – ${end.getDate()} ${endMonth} ${end.getFullYear()}`
    }
    return `${start.getDate()} ${startMonth} – ${end.getDate()} ${endMonth} ${end.getFullYear()}`
  }
  if (period === 'month') {
    return start.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
  }
  return `${start.getFullYear()}`
}
