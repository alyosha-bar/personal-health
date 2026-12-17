import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Activity } from '../types'
import {
  formatDate,
  formatDistance,
  formatDuration,
  formatPace,
  formatTime,
} from '../format'
import { usePeriod } from '../usePeriod'
import { PeriodBar } from './PeriodBar'

import { API_URL } from '../api'
const LIMIT = 100

const isRunning = (activity: Activity) =>
  activity.sportTypeId === 1 || activity.activityType?.typeKey.includes('run')

export function RunningTab() {
  const period = usePeriod('week')
  const [activities, setActivities] = useState<Activity[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const response = await fetch(
        `${API_URL}/activities?start_date=${period.startISO}&end_date=${period.endISO}&limit=${LIMIT}`,
      )
      if (!response.ok) {
        throw new Error(`Garmin request failed (${response.status})`)
      }
      setActivities((await response.json()) as Activity[])
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load activities')
    } finally {
      setLoading(false)
    }
  }, [period.startISO, period.endISO])

  useEffect(() => {
    void load()
  }, [load])

  const totals = useMemo(() => {
    const distance = activities.reduce((sum, activity) => sum + (activity.distance ?? 0), 0)
    const duration = activities.reduce((sum, activity) => sum + (activity.duration ?? 0), 0)
    return { distance, duration }
  }, [activities])

  return (
    <section>
      <header className="page-header">
        <div>
          <h2 className="section-title">Running</h2>
          <p className="muted">Your Garmin sessions by period</p>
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
          <span className="stat-label">Activities</span>
          <span className="stat-value">{activities.length}</span>
        </div>
        <div className="stat">
          <span className="stat-label">Distance</span>
          <span className="stat-value">{formatDistance(totals.distance)}</span>
        </div>
        <div className="stat">
          <span className="stat-label">Time</span>
          <span className="stat-value">{formatDuration(totals.duration)}</span>
        </div>
      </section>

      {error && (
        <div className="notice error">
          <strong>Could not load activities.</strong> {error}
        </div>
      )}

      {!error && !loading && activities.length === 0 && (
        <div className="notice">No activities in this {period.period}.</div>
      )}

      <ul className="activity-list">
        {activities.map((activity) => (
          <li key={activity.activityId} className="activity-card">
            <div className="activity-when">
              <span className="activity-date">{formatDate(activity.startTimeLocal)}</span>
              <span className="muted">{formatTime(activity.startTimeLocal)}</span>
            </div>

            <div className="activity-main">
              <h3>{activity.activityName}</h3>
              <div className="chips">
                <span className="chip type">
                  {activity.activityType?.typeKey.replaceAll('_', ' ')}
                </span>
                {activity.locationName && <span className="chip">{activity.locationName}</span>}
                {activity.averageHR ? (
                  <span className="chip">{activity.averageHR} bpm avg</span>
                ) : null}
                {activity.calories ? (
                  <span className="chip">{Math.round(activity.calories)} kcal</span>
                ) : null}
              </div>
            </div>

            <dl className="activity-metrics">
              <div>
                <dt>Distance</dt>
                <dd>{formatDistance(activity.distance)}</dd>
              </div>
              <div>
                <dt>Time</dt>
                <dd>{formatDuration(activity.duration)}</dd>
              </div>
              <div>
                <dt>Pace</dt>
                <dd>{isRunning(activity) ? formatPace(activity.averageSpeed) : '—'}</dd>
              </div>
            </dl>
          </li>
        ))}
      </ul>
    </section>
  )
}
