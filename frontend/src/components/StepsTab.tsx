import { useCallback, useEffect, useMemo, useState } from 'react'
import type { StepEntry } from '../types'
import { formatDistance, formatNumber } from '../format'
import { usePeriod } from '../usePeriod'
import { PeriodBar } from './PeriodBar'

const API_URL = '/api'

type Bucket = {
  key: string
  label: string
  title: string
  steps: number
}

// Fixed axis ceilings keep charts comparable between periods; the axis only
// grows (in `step` increments) when a bar would exceed the base.
const DAY_SCALE = { base: 20000, step: 4000 }
const MONTH_SCALE = { base: 600000, step: 120000 }

const DAILY_MARK = 8000

const parseDay = (value: string) => new Date(`${value}T00:00:00`)

export function StepsTab() {
  const period = usePeriod('week')
  const [entries, setEntries] = useState<StepEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const response = await fetch(
        `${API_URL}/steps?start_date=${period.startISO}&end_date=${period.endISO}`,
      )
      if (!response.ok) {
        throw new Error(`Garmin request failed (${response.status})`)
      }
      setEntries((await response.json()) as StepEntry[])
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load steps')
    } finally {
      setLoading(false)
    }
  }, [period.startISO, period.endISO])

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
      const months = new Map<string, number>()
      for (const entry of entries) {
        const key = entry.calendarDate.slice(0, 7)
        months.set(key, (months.get(key) ?? 0) + (entry.totalSteps ?? 0))
      }
      return [...months.entries()].map(([key, steps]) => {
        const date = new Date(`${key}-01T00:00:00`)
        return {
          key,
          label: date.toLocaleDateString(undefined, { month: 'short' }),
          title: date.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }),
          steps,
        }
      })
    }
    return entries.map((entry) => {
      const date = parseDay(entry.calendarDate)
      return {
        key: entry.calendarDate,
        label:
          period.period === 'week'
            ? date.toLocaleDateString(undefined, { weekday: 'short' })
            : String(date.getDate()),
        title: date.toLocaleDateString(undefined, {
          weekday: 'short',
          day: 'numeric',
          month: 'short',
        }),
        steps: entry.totalSteps ?? 0,
      }
    })
  }, [entries, period.period])

  const maxSteps = Math.max(0, ...buckets.map((bucket) => bucket.steps))
  const { base, step } = period.period === 'year' ? MONTH_SCALE : DAY_SCALE
  const chartScale = Math.max(base, Math.ceil(maxSteps / step) * step)
  const axisTicks = [1, 0.75, 0.5, 0.25, 0].map((ratio) => ({
    value: chartScale * ratio,
    position: (1 - ratio) * 100,
  }))

  return (
    <section>
      <header className="page-header">
        <div>
          <h2 className="section-title">Steps</h2>
          <p className="muted">Daily movement from Garmin Connect</p>
        </div>
        <button onClick={() => void load()} disabled={loading}>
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
          <span className="stat-value">{formatNumber(totals.steps)}</span>
        </div>
        <div className="stat">
          <span className="stat-label">Daily average</span>
          <span className="stat-value">{formatNumber(totals.average)}</span>
        </div>
        <div className="stat">
          <span className="stat-label">Distance</span>
          <span className="stat-value">{formatDistance(totals.distance)}</span>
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

      {buckets.length > 0 && (
        <div className="panel">
          <div className="panel-header">
            <span className="panel-title">
              {period.period === 'year' ? 'Steps by month' : 'Steps by day'}
            </span>
            <span className="muted">
              {totals.goalDays} goal {totals.goalDays === 1 ? 'day' : 'days'}
            </span>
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
                  {buckets.map((bucket) => (
                    <div
                      className="bar"
                      key={bucket.key}
                      title={`${bucket.title}: ${formatNumber(bucket.steps)} steps`}
                    >
                      <div className="bar-track">
                        <div
                          className="bar-fill"
                          style={{ height: `${(bucket.steps / chartScale) * 100}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
                {period.period !== 'year' && (
                  <span
                    className="chart-marker"
                    style={{ top: `${(1 - DAILY_MARK / chartScale) * 100}%` }}
                    title={`${formatNumber(DAILY_MARK)} steps`}
                  />
                )}
              </div>
              <div className="bar-labels" aria-hidden="true">
                {buckets.map((bucket) => (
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
