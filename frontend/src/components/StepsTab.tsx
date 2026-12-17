import { useCallback, useEffect, useMemo, useState } from 'react'
import type { StepEntry } from '../types'
import { formatDistance, formatNumber } from '../format'
import { usePeriod } from '../usePeriod'
import { PeriodBar } from './PeriodBar'

import { API_URL } from '../api'

type Bucket = {
  key: string
  label: string
  title: string
  steps: number
  goal: number | null
  tooltip: string
}

// Fixed axis ceilings keep charts comparable between periods; the axis only
// grows (in `step` increments) when a bar would exceed the base.
const DAY_SCALE = { base: 20000, step: 4000 }

// Placeholder bar heights (% of the plot) shown while steps load.
const SKELETON_HEIGHTS = [42, 66, 54, 80, 38, 60, 72, 48, 58, 76, 34, 52]

const parseDay = (value: string) => new Date(`${value}T00:00:00`)

export function StepsTab() {
  const period = usePeriod('week')
  const [entries, setEntries] = useState<StepEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(
    async (refresh = false) => {
      setLoading(true)
      setError(null)
      try {
        const query = `start_date=${period.startISO}&end_date=${period.endISO}`
        const response = await fetch(`${API_URL}/steps?${query}${refresh ? '&refresh=true' : ''}`)
        if (!response.ok) {
          throw new Error(`Garmin request failed (${response.status})`)
        }
        setEntries((await response.json()) as StepEntry[])
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'Could not load steps')
      } finally {
        setLoading(false)
      }
    },
    [period.startISO, period.endISO],
  )

  useEffect(() => {
    void load()
  }, [load])

  const totals = useMemo(() => {
    const recorded = entries.filter((entry) => entry.totalSteps !== null)
    const steps = recorded.reduce((sum, entry) => sum + (entry.totalSteps ?? 0), 0)
    const distance = entries.reduce((sum, entry) => sum + (entry.totalDistance ?? 0), 0)
    const goalDays = recorded.filter(
      (entry) => entry.stepGoal != null && (entry.totalSteps ?? 0) >= entry.stepGoal,
    ).length
    return {
      steps,
      distance,
      average: recorded.length > 0 ? steps / recorded.length : 0,
      goalDays,
    }
  }, [entries])

  const buckets = useMemo<Bucket[]>(() => {
    if (period.period === 'year') {
      // Average per recorded day, so months of different lengths compare fairly.
      const months = new Map<string, { steps: number; days: number }>()
      for (const entry of entries) {
        const key = entry.calendarDate.slice(0, 7)
        const month = months.get(key) ?? { steps: 0, days: 0 }
        if (entry.totalSteps !== null) {
          month.steps += entry.totalSteps
          month.days += 1
        }
        months.set(key, month)
      }
      return [...months.entries()].map(([key, { steps, days }]) => {
        const date = new Date(`${key}-01T00:00:00`)
        const average = days > 0 ? Math.round(steps / days) : 0
        const title = date.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
        return {
          key,
          label: date.toLocaleDateString(undefined, { month: 'short' }),
          title,
          steps: average,
          goal: null,
          tooltip: `${title}: ${formatNumber(average)} steps per day`,
        }
      })
    }
    return entries.map((entry) => {
      const date = parseDay(entry.calendarDate)
      const title = date.toLocaleDateString(undefined, {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
      })
      const steps = entry.totalSteps ?? 0
      return {
        key: entry.calendarDate,
        label:
          period.period === 'week'
            ? date.toLocaleDateString(undefined, { weekday: 'short' })
            : String(date.getDate()),
        title,
        steps,
        goal: entry.stepGoal ?? null,
        tooltip: `${title}: ${formatNumber(steps)} steps`,
      }
    })
  }, [entries, period.period])

  // The goal line uses the goal Garmin reports most often in this period.
  const dailyGoal = useMemo(() => {
    const counts = new Map<number, number>()
    for (const entry of entries) {
      if (entry.stepGoal != null) counts.set(entry.stepGoal, (counts.get(entry.stepGoal) ?? 0) + 1)
    }
    let best: number | null = null
    let bestCount = 0
    for (const [goal, count] of counts) {
      if (count > bestCount) {
        best = goal
        bestCount = count
      }
    }
    return best
  }, [entries])

  const maxSteps = Math.max(0, ...buckets.map((bucket) => bucket.steps))
  const chartScale = Math.max(DAY_SCALE.base, Math.ceil(maxSteps / DAY_SCALE.step) * DAY_SCALE.step)
  const axisTicks = [1, 0.75, 0.5, 0.25, 0].map((ratio) => ({
    value: chartScale * ratio,
    position: (1 - ratio) * 100,
  }))

  const valueClass = `stat-value${loading ? ' skeleton-text' : ''}`
  const skeletonCount = period.period === 'year' ? 12 : period.period === 'week' ? 7 : 30
  const skeletonHeights = Array.from(
    { length: skeletonCount },
    (_, index) => SKELETON_HEIGHTS[index % SKELETON_HEIGHTS.length],
  )

  return (
    <section>
      <header className="page-header">
        <div>
          <h2 className="section-title">Steps</h2>
          <p className="muted">Daily movement from Garmin Connect</p>
        </div>
        <button onClick={() => void load(true)} disabled={loading}>
          {loading ? 'Loading…' : 'Refresh'}
        </button>
      </header>

      <PeriodBar
        period={period.period}
        label={period.label}
        canGoNext={period.canGoNext}
        onPeriodChange={period.setPeriod}
        onPrevious={period.previous}
        onNext={period.next}
        onToday={period.today}
      />

      <section className="stats">
        <div className="stat">
          <span className="stat-label">Total steps</span>
          <span className={valueClass}>{formatNumber(totals.steps)}</span>
        </div>
        <div className="stat">
          <span className="stat-label">Daily average</span>
          <span className={valueClass}>{formatNumber(totals.average)}</span>
        </div>
        <div className="stat">
          <span className="stat-label">Distance</span>
          <span className={valueClass}>{formatDistance(totals.distance)}</span>
        </div>
      </section>

      {error && (
        <div className="notice error">
          <strong>Could not load steps.</strong> {error}
        </div>
      )}

      {!error && !loading && entries.length === 0 && (
        <div className="notice">No step data in this {period.period}.</div>
      )}

      {(loading || buckets.length > 0) && (
        <div className="panel">
          <div className="panel-header">
            <span className="panel-title">
              {period.period === 'year' ? 'Average steps per day, by month' : 'Steps by day'}
            </span>
            {!loading && (
              <span className="muted">
                {totals.goalDays} goal {totals.goalDays === 1 ? 'day' : 'days'}
              </span>
            )}
          </div>
          <div className="chart-layout">
            <div className="y-axis" aria-label="Steps">
              <span className="y-axis-title">Steps</span>
              <div className="y-axis-ticks">
                {axisTicks.map((tick) => (
                  <span
                    key={tick.position}
                    className="y-axis-tick"
                    style={{ top: `${tick.position}%` }}
                  >
                    {formatNumber(tick.value)}
                  </span>
                ))}
              </div>
            </div>
            <div className="chart-main">
              <div className="chart-plot">
                {axisTicks.map((tick) => (
                  <span
                    key={tick.position}
                    className="chart-gridline"
                    style={{ top: `${tick.position}%` }}
                  />
                ))}
                <div className="bar-chart">
                  {loading
                    ? skeletonHeights.map((height, index) => (
                        <div className="bar skeleton" key={index} aria-hidden="true">
                          <div className="bar-track">
                            <div className="bar-fill" style={{ height: `${height}%` }} />
                          </div>
                        </div>
                      ))
                    : buckets.map((bucket) => (
                        <div className="bar" key={bucket.key} title={bucket.tooltip}>
                          <div className="bar-track">
                            <div
                              className={`bar-fill${bucket.goal != null && bucket.steps >= bucket.goal ? ' met' : ''}`}
                              style={{ height: `${(bucket.steps / chartScale) * 100}%` }}
                            />
                          </div>
                        </div>
                      ))}
                </div>
                {!loading && dailyGoal != null && (
                  <span
                    className="chart-marker"
                    style={{ top: `${(1 - dailyGoal / chartScale) * 100}%` }}
                    title={`Goal: ${formatNumber(dailyGoal)} steps`}
                  />
                )}
              </div>
              <div className="bar-labels" aria-hidden="true">
                {loading
                  ? skeletonHeights.map((_, index) => (
                      <span className="bar-label" key={index}>
                        &nbsp;
                      </span>
                    ))
                  : buckets.map((bucket) => (
                      <span className="bar-label" key={bucket.key}>
                        {bucket.label}
                      </span>
                    ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
