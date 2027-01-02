import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import type { Challenge, ChallengeAssignment, ChallengeDay, ChallengeMonth } from '../types'
import { toISO } from '../period'
import { apiRequest, cachedRequest, jsonPost, jsonRequest, peekCache } from '../api'
import { useDialog } from '../useDialog'

type Draft = {
  editingId: number | null
  title: string
  goal: string
  unit: string
  measure: string
}

const emptyDraft = (): Draft => ({ editingId: null, title: '', goal: '', unit: '', measure: '' })

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

/** Calendar rows (Mon-Sun) for a month; null pads days outside the month. */
const weeksOfMonth = (month: string): (string | null)[][] => {
  const [year, number] = month.split('-').map(Number)
  const count = new Date(year, number, 0).getDate()
  const lead = (new Date(year, number - 1, 1).getDay() + 6) % 7
  const cells: (string | null)[] = Array(lead).fill(null)
  for (let day = 1; day <= count; day++) cells.push(toISO(new Date(year, number - 1, day)))
  while (cells.length % 7 !== 0) cells.push(null)
  const weeks: (string | null)[][] = []
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7))
  return weeks
}

const monthOf = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`

const shiftMonth = (month: string, delta: number) => {
  const [year, number] = month.split('-').map(Number)
  return monthOf(new Date(year, number - 1 + delta, 1))
}

const monthLabel = (month: string) => {
  const [year, number] = month.split('-').map(Number)
  return new Date(year, number - 1, 1).toLocaleDateString(undefined, {
    month: 'long',
    year: 'numeric',
  })
}

const percent = ({ done, total }: ChallengeAssignment['progress']) =>
  total === 0 ? 0 : Math.round((done / total) * 100)

/** End minus start, only when both are plain numbers. */
const delta = ({ startValue, endValue }: ChallengeAssignment) => {
  if (!startValue || !endValue) return null
  const start = Number(startValue)
  const end = Number(endValue)
  return Number.isFinite(start) && Number.isFinite(end) ? Math.round((end - start) * 100) / 100 : null
}

function StateField({
  label,
  value,
  onSave,
}: {
  label: string
  value: string | null
  onSave: (next: string | null) => void
}) {
  const saved = value ?? ''
  const [text, setText] = useState(saved)
  useEffect(() => setText(saved), [saved])
  return (
    <label className="state-field">
      {label}
      <input
        type="text"
        maxLength={200}
        placeholder="–"
        value={text}
        onChange={(event) => setText(event.target.value)}
        onBlur={() => {
          if (text.trim() !== saved) onSave(text.trim() === '' ? null : text.trim())
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur()
        }}
      />
    </label>
  )
}

function DayCell({
  date,
  entry,
  today,
  onChange,
}: {
  date: string
  entry: ChallengeDay | undefined
  today: string
  onChange: (next: ChallengeDay) => void
}) {
  const saved = entry?.note ?? ''
  const [note, setNote] = useState(saved)
  useEffect(() => setNote(saved), [saved])
  const done = entry?.done ?? false

  const commit = () => {
    if (note.trim() !== saved) onChange({ done, note: note.trim() })
  }

  return (
    <div className={`day-cell${done ? ' done' : ''}${date === today ? ' today' : ''}`}>
      <span className="day-number">{Number(date.slice(8))}</span>
      <div className="day-row">
        
        <input
          className="day-note"
          type="text"
          maxLength={300}
          placeholder="note"
          title={note}
          aria-label={`Note on ${date}`}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur()
          }}
        />
        <input
          type="checkbox"
          className="day-check"
          checked={done}
          aria-label={`Done on ${date}`}
          onChange={(event) => onChange({ done: event.target.checked, note: saved })}
        />
      </div>
    </div>
  )
}

export function ChallengeTab() {
  const today = toISO(new Date())
  const thisMonth = monthOf(new Date())
  const [month, setMonth] = useState(thisMonth)
  const [assignments, setAssignments] = useState<ChallengeAssignment[]>([])
  const [challenges, setChallenges] = useState<Challenge[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [selectedChallenge, setSelectedChallenge] = useState('')
  const [manageOpen, setManageOpen] = useState(false)
  const manageDialog = useDialog(manageOpen, () => setManageOpen(false))
  const [draft, setDraft] = useState<Draft>(emptyDraft())

  const report = (cause: unknown) =>
    setError(cause instanceof Error ? cause.message : 'Something went wrong')

  const loadChallenges = useCallback(async () => {
    const hit = peekCache<Challenge[]>('/challenges')
    if (hit) setChallenges(hit)
    try {
      setChallenges(await cachedRequest<Challenge[]>('/challenges'))
    } catch (cause) {
      report(cause)
    }
  }, [])

  useEffect(() => {
    void loadChallenges()
  }, [loadChallenges])

  useEffect(() => {
    let cancelled = false
    const path = `/challenges/assignments?month=${month}`
    const hit = peekCache<ChallengeMonth>(path)
    if (hit) setAssignments(hit.entries)
    setLoading(!hit)
    setError(null)
    cachedRequest<ChallengeMonth>(path)
      .then((result) => {
        if (!cancelled) setAssignments(result.entries)
      })
      .catch((cause) => {
        if (!cancelled && !hit) report(cause)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [month])

  const replace = (next: ChallengeAssignment) =>
    setAssignments((list) => list.map((item) => (item.id === next.id ? next : item)))

  const setDay = async (assignment: ChallengeAssignment, date: string, next: ChallengeDay) => {
    const days = { ...assignment.days }
    if (next.done || next.note) days[date] = next
    else delete days[date]
    replace({
      ...assignment,
      days,
      progress: {
        ...assignment.progress,
        done: Object.values(days).filter((entry) => entry.done).length,
      },
    })
    try {
      const saved = await apiRequest<ChallengeAssignment>(
        `/challenges/assignments/${assignment.id}/days/${date}`,
        jsonRequest('PUT', next),
      )
      replace(saved)
    } catch (cause) {
      replace(assignment)
      report(cause)
    }
  }

  const setState = async (
    assignment: ChallengeAssignment,
    change: { startValue?: string | null; endValue?: string | null },
  ) => {
    const next = { ...assignment, ...change }
    replace(next)
    try {
      replace(
        await apiRequest<ChallengeAssignment>(
          `/challenges/assignments/${assignment.id}/state`,
          jsonRequest('PUT', { start: next.startValue, end: next.endValue }),
        ),
      )
    } catch (cause) {
      replace(assignment)
      report(cause)
    }
  }

  const assign = async (event: FormEvent) => {
    event.preventDefault()
    if (!selectedChallenge) return
    try {
      const created = await apiRequest<ChallengeAssignment>(
        '/challenges/assignments',
        jsonPost({ challengeId: Number(selectedChallenge), month }),
      )
      setAssignments((list) => [...list, created])
      setSelectedChallenge('')
    } catch (cause) {
      report(cause)
    }
  }

  const unassign = async (assignment: ChallengeAssignment) => {
    if (!window.confirm(`Remove "${assignment.title}" from ${monthLabel(month)}?`)) return
    try {
      await apiRequest(`/challenges/assignments/${assignment.id}`, { method: 'DELETE' })
      setAssignments((list) => list.filter((item) => item.id !== assignment.id))
    } catch (cause) {
      report(cause)
    }
  }

  const editChallenge = (challenge: Challenge) =>
    setDraft({
      editingId: challenge.id,
      title: challenge.title,
      goal: challenge.goal,
      unit: challenge.unit,
      measure: challenge.measure,
    })

  const saveChallenge = async (event: FormEvent) => {
    event.preventDefault()
    if (!draft.title.trim()) return
    const body = { title: draft.title, goal: draft.goal, unit: draft.unit, measure: draft.measure }
    try {
      if (draft.editingId === null) {
        await apiRequest('/challenges', jsonPost(body))
      } else {
        await apiRequest(`/challenges/${draft.editingId}`, jsonRequest('PUT', body))
      }
      setDraft(emptyDraft())
      await loadChallenges()
    } catch (cause) {
      report(cause)
    }
  }

  const removeChallenge = async (challenge: Challenge) => {
    if (!window.confirm(`Delete "${challenge.title}"? Months it was assigned to keep their progress.`))
      return
    try {
      await apiRequest(`/challenges/${challenge.id}`, { method: 'DELETE' })
      if (draft.editingId === challenge.id) setDraft(emptyDraft())
      await loadChallenges()
    } catch (cause) {
      report(cause)
    }
  }

  return (
    <section>
      <header className="page-header">
        <div>
          <h2 className="section-title">Challenges</h2>
          <p className="muted">Daily challenge tracker</p>
        </div>
        <div className="date-nav">
          <button
            className="icon-button"
            aria-label="Previous month"
            onClick={() => setMonth(shiftMonth(month, -1))}
          >
            ‹
          </button>
          <span className="date-field">{monthLabel(month)}</span>
          <button
            className="icon-button"
            aria-label="Next month"
            onClick={() => setMonth(shiftMonth(month, 1))}
          >
            ›
          </button>
          {month !== thisMonth && (
            <button className="icon-button today" onClick={() => setMonth(thisMonth)}>
              This month
            </button>
          )}
        </div>
      </header>

      {error && <div className="notice error">{error}</div>}

      <div className="food-layout">
        <div className="panel">
          <div className="panel-header">
            <span className="panel-title">{monthLabel(month)}</span>
          </div>
          {loading ? (
            <p className="muted">Loading…</p>
          ) : assignments.length === 0 ? (
            <p className="muted">No challenges assigned to this month yet.</p>
          ) : (
            assignments.map((assignment) => (
              <div key={assignment.id}>
                <div className="panel-header">
                  <span className="panel-title">{assignment.title}</span>
                  <span className="muted">
                    {assignment.progress.done}/{assignment.progress.total} days
                    <button
                      className="remove-button"
                      aria-label={`Remove ${assignment.title}`}
                      onClick={() => void unassign(assignment)}
                    >
                      ×
                    </button>
                  </span>
                </div>
                <div className="progress-bar">
                  <span style={{ width: `${percent(assignment.progress)}%` }} />
                </div>
                {assignment.goal && <p>{assignment.goal}</p>}
                <div className="state-row">
                  <span className="check-group-title">{assignment.measure || 'Start → End'}</span>
                  <StateField
                    label="Start"
                    value={assignment.startValue}
                    onSave={(startValue) => void setState(assignment, { startValue })}
                  />
                  <StateField
                    label="End"
                    value={assignment.endValue}
                    onSave={(endValue) => void setState(assignment, { endValue })}
                  />
                  {delta(assignment) !== null && (
                    <span className="muted">
                      {delta(assignment)! >= 0 ? '+' : ''}
                      {delta(assignment)}
                      {assignment.unit && ` ${assignment.unit}`}
                    </span>
                  )}
                </div>
                <div className="day-grid">
                  <div className="day-weekdays">
                    {WEEKDAYS.map((name) => (
                      <span key={name}>{name}</span>
                    ))}
                  </div>
                  {weeksOfMonth(assignment.month).map((week, index) => (
                    <div className="day-week" key={index}>
                      {week.map((date, cell) =>
                        date ? (
                          <DayCell
                            key={date}
                            date={date}
                            today={today}
                            entry={assignment.days[date]}
                            onChange={(next) => void setDay(assignment, date, next)}
                          />
                        ) : (
                          <div className="day-cell empty" key={cell} />
                        ),
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>

        <div className="panel">
          <div className="panel-header">
            <span className="panel-title">Assign to {monthLabel(month)}</span>
          </div>

          <div className="manage-links">
            <button type="button" className="link-button" onClick={() => setManageOpen(true)}>
              Manage challenges ({challenges.length})
            </button>
          </div>

          <form className="inline-form" onSubmit={assign}>
            <select
              aria-label="Saved challenge"
              value={selectedChallenge}
              onChange={(event) => setSelectedChallenge(event.target.value)}
            >
              <option value="">Choose a challenge…</option>
              {challenges.map((challenge) => (
                <option key={challenge.id} value={challenge.id}>
                  {challenge.title}
                </option>
              ))}
            </select>
            <button className="primary" type="submit" disabled={!selectedChallenge}>
              Assign
            </button>
          </form>
          {challenges.length === 0 && (
            <p className="muted">Create a challenge first.</p>
          )}
        </div>
      </div>

      <dialog
        ref={manageDialog.ref}
        className="modal"
        onClose={manageDialog.onClose}
        onClick={(event) => {
          if (event.target === event.currentTarget) manageDialog.ref.current?.close()
        }}
      >
        {manageOpen && (
          <div className="modal-body">
            <div className="panel-header">
              <span className="panel-title">Challenges</span>
              <button
                type="button"
                className="remove-button modal-close"
                aria-label="Close"
                onClick={() => manageDialog.ref.current?.close()}
              >
                ×
              </button>
            </div>

            <form className="form-grid" onSubmit={saveChallenge}>
              <label className="field field-wide">
                Title
                <input
                  value={draft.title}
                  maxLength={120}
                  onChange={(event) => setDraft({ ...draft, title: event.target.value })}
                  placeholder="e.g. Get back into running"
                />
              </label>
              <label className="field field-wide">
                Goal
                <textarea
                  rows={2}
                  value={draft.goal}
                  maxLength={1000}
                  onChange={(event) => setDraft({ ...draft, goal: event.target.value })}
                />
              </label>
              <label className="field field-wide">
                Start / end label (optional)
                <input
                  value={draft.measure}
                  maxLength={60}
                  onChange={(event) => setDraft({ ...draft, measure: event.target.value })}
                  placeholder="e.g. Max pull-ups"
                />
              </label>
              <div className="form-actions">
                {draft.editingId !== null && (
                  <button type="button" className="link-button" onClick={() => setDraft(emptyDraft())}>
                    Cancel edit
                  </button>
                )}
                <button className="primary" type="submit">
                  {draft.editingId === null ? 'Save challenge' : 'Update challenge'}
                </button>
              </div>
            </form>

            <p className="form-divider">Saved challenges</p>
            {challenges.length === 0 ? (
              <p className="picker-empty">None saved.</p>
            ) : (
              <ul className="food-list">
                {challenges.map((challenge) => (
                  <li className="food-item" key={challenge.id}>
                    <span className="diary-item-name">{challenge.title}</span>
                    <button className="link-button" onClick={() => editChallenge(challenge)}>
                      Edit
                    </button>
                    <button
                      className="remove-button"
                      aria-label={`Delete ${challenge.title}`}
                      onClick={() => void removeChallenge(challenge)}
                    >
                      ×
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </dialog>
    </section>
  )
}
