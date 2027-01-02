import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import type { Exercise, ExerciseType, Workout, WorkoutDiaryDay, WorkoutLogEntry } from '../types'
import { apiRequest, cachedRequest, jsonPost, jsonRequest, peekCache } from '../api'
import { toISO } from '../period'
import { useDialog } from '../useDialog'

const TYPES: { value: ExerciseType; label: string }[] = [
  { value: 'warmup', label: 'Warm-up' },
  { value: 'compound', label: 'Compound' },
  { value: 'isolation', label: 'Isolation' },
]

const typeLabel = (type: ExerciseType) => TYPES.find((item) => item.value === type)?.label ?? type

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

// Workout days are 0 = Monday ... 6 = Sunday (JS getDay() is 0 = Sunday).
const weekdayOf = (iso: string) => (new Date(`${iso}T00:00:00`).getDay() + 6) % 7

const daysLabel = (days: number[]) => days.map((day) => DAYS[day]).join(' · ')

const byName = <T extends { name: string }>(items: T[]) =>
  [...items].sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()))

export function WorkoutTab() {
  const today = toISO(new Date())
  const [date, setDate] = useState(today)
  const [diary, setDiary] = useState<WorkoutDiaryDay>({ date, entries: [] })
  const [exercises, setExercises] = useState<Exercise[]>([])
  const [workouts, setWorkouts] = useState<Workout[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [selectedWorkout, setSelectedWorkout] = useState('')
  const [expanded, setExpanded] = useState<number[]>([])

  const [exercisesOpen, setExercisesOpen] = useState(false)
  const [plansOpen, setPlansOpen] = useState(false)
  const exercisesDialog = useDialog(exercisesOpen, () => setExercisesOpen(false))
  const plansDialog = useDialog(plansOpen, () => setPlansOpen(false))

  const [newExercise, setNewExercise] = useState<{ name: string; type: ExerciseType }>({
    name: '',
    type: 'compound',
  })
  // `editingId` null means the plan form creates a new plan.
  const [plan, setPlan] = useState<{
    editingId: number | null
    name: string
    ids: number[]
    days: number[]
  }>({
    editingId: null,
    name: '',
    ids: [],
    days: [],
  })

  const report = (cause: unknown) =>
    setError(cause instanceof Error ? cause.message : 'Something went wrong')

  useEffect(() => {
    let cancelled = false
    const path = `/workouts/diary?date=${date}`
    const hit = peekCache<WorkoutDiaryDay>(path)
    if (hit) setDiary(hit)
    setLoading(!hit)
    setError(null)
    cachedRequest<WorkoutDiaryDay>(path)
      .then((day) => {
        if (!cancelled) setDiary(day)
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
  }, [date])

  const loadExercises = useCallback(async () => {
    const hit = peekCache<Exercise[]>('/exercises')
    if (hit) setExercises(hit)
    try {
      setExercises(await cachedRequest<Exercise[]>('/exercises'))
    } catch (cause) {
      report(cause)
    }
  }, [])

  const loadWorkouts = useCallback(async () => {
    const hit = peekCache<Workout[]>('/workouts')
    if (hit) setWorkouts(hit)
    try {
      setWorkouts(await cachedRequest<Workout[]>('/workouts'))
    } catch (cause) {
      report(cause)
    }
  }, [])

  useEffect(() => {
    void loadExercises()
    void loadWorkouts()
  }, [loadExercises, loadWorkouts])

  const run = async (action: () => Promise<void>) => {
    setError(null)
    try {
      await action()
    } catch (cause) {
      report(cause)
    }
  }

  const setEntries = (update: (entries: WorkoutLogEntry[]) => WorkoutLogEntry[]) =>
    setDiary((current) => ({ ...current, entries: update(current.entries) }))

  const addToDiary = (event: FormEvent) => {
    event.preventDefault()
    if (!selectedWorkout) return
    const workoutId = Number(selectedWorkout)
    setSelectedWorkout('')
    void run(async () => {
      const entry = await apiRequest<WorkoutLogEntry>(
        '/workouts/diary',
        jsonPost({ date, workout_id: workoutId }),
      )
      if (entry.date === date) setEntries((entries) => [...entries, entry])
    })
  }

  const logPlanned = (workout: Workout) =>
    run(async () => {
      const entry = await apiRequest<WorkoutLogEntry>(
        '/workouts/diary',
        jsonPost({ date, workout_id: workout.id, completed: true }),
      )
      if (entry.date === date) setEntries((entries) => [...entries, entry])
    })

  const toggleCompleted = async (id: number, completed: boolean) => {
    const set = (value: boolean) =>
      setEntries((entries) =>
        entries.map((entry) => (entry.id === id ? { ...entry, completed: value } : entry)),
      )
    set(completed)
    try {
      setError(null)
      await apiRequest(`/workouts/diary/${id}`, jsonRequest('PATCH', { completed }))
    } catch (cause) {
      set(!completed)
      report(cause)
    }
  }

  const removeEntry = async (id: number) => {
    const previous = diary.entries
    setEntries((entries) => entries.filter((entry) => entry.id !== id))
    try {
      setError(null)
      await apiRequest(`/workouts/diary/${id}`, { method: 'DELETE' })
    } catch (cause) {
      setEntries(() => previous)
      report(cause)
    }
  }

  const createExercise = (event: FormEvent) => {
    event.preventDefault()
    const name = newExercise.name.trim()
    if (!name) {
      setError('An exercise name is required.')
      return
    }
    setNewExercise((current) => ({ ...current, name: '' }))
    void run(async () => {
      const created = await apiRequest<Exercise>('/exercises', jsonPost({ name, type: newExercise.type }))
      setExercises((current) => byName([...current, created]))
    })
  }

  const removeExercise = async (id: number) => {
    const previousExercises = exercises
    const previousWorkouts = workouts
    setExercises((current) => current.filter((exercise) => exercise.id !== id))
    setWorkouts((current) =>
      current.map((workout) => ({
        ...workout,
        exercises: workout.exercises.filter((exercise) => exercise.id !== id),
      })),
    )
    setPlan((current) => ({ ...current, ids: current.ids.filter((item) => item !== id) }))
    try {
      setError(null)
      await apiRequest(`/exercises/${id}`, { method: 'DELETE' })
    } catch (cause) {
      setExercises(previousExercises)
      setWorkouts(previousWorkouts)
      report(cause)
    }
  }

  const resetPlan = () => setPlan({ editingId: null, name: '', ids: [], days: [] })

  const togglePlanExercise = (id: number) =>
    setPlan((current) => ({
      ...current,
      ids: current.ids.includes(id)
        ? current.ids.filter((item) => item !== id)
        : [...current.ids, id],
    }))

  const togglePlanDay = (day: number) =>
    setPlan((current) => ({
      ...current,
      days: current.days.includes(day)
        ? current.days.filter((item) => item !== day)
        : [...current.days, day].sort(),
    }))

  const savePlan = (event: FormEvent) => {
    event.preventDefault()
    if (!plan.name.trim()) {
      setError('A workout name is required.')
      return
    }
    const body = { name: plan.name.trim(), exercise_ids: plan.ids, days: plan.days }
    const editingId = plan.editingId
    resetPlan()
    void run(async () => {
      const saved =
        editingId === null
          ? await apiRequest<Workout>('/workouts', jsonPost(body))
          : await apiRequest<Workout>(`/workouts/${editingId}`, jsonRequest('PUT', body))
      setWorkouts((current) =>
        byName(
          editingId === null
            ? [...current, saved]
            : current.map((workout) => (workout.id === saved.id ? saved : workout)),
        ),
      )
    })
  }

  const removeWorkout = async (id: number) => {
    const previous = workouts
    setWorkouts((current) => current.filter((workout) => workout.id !== id))
    if (plan.editingId === id) resetPlan()
    if (selectedWorkout === String(id)) setSelectedWorkout('')
    try {
      setError(null)
      await apiRequest(`/workouts/${id}`, { method: 'DELETE' })
      setEntries((entries) =>
        entries.map((entry) => (entry.workoutId === id ? { ...entry, workoutId: null } : entry)),
      )
    } catch (cause) {
      setWorkouts(previous)
      report(cause)
    }
  }

  const shiftDay = (delta: number) => {
    const next = new Date(`${date}T00:00:00`)
    next.setDate(next.getDate() + delta)
    setDate(toISO(next))
  }

  const diaryLabel = new Date(`${date}T00:00:00`).toLocaleDateString(undefined, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  })

  // Workouts assigned to this weekday that haven't been put in the diary yet.
  const planned = workouts.filter(
    (workout) =>
      workout.days.includes(weekdayOf(date)) &&
      !diary.entries.some((entry) => entry.workoutId === workout.id),
  )

  const done = diary.entries.filter((entry) => entry.completed).length

  return (
    <section>
      <header className="page-header">
        <div>
          <h2 className="section-title">Workouts</h2>
          <p className="muted">Workout diary</p>
        </div>
        <div className="date-nav">
          <button className="icon-button" aria-label="Previous day" onClick={() => shiftDay(-1)}>
            ‹
          </button>
          <label className="date-field">
            Day
            <input
              type="date"
              value={date}
              max={today}
              onClick={(event) => {
                try {
                  event.currentTarget.showPicker()
                } catch {
                  // browser without showPicker: the native control still works
                }
              }}
              onChange={(event) => event.target.value && setDate(event.target.value)}
            />
          </label>
          <button
            className="icon-button"
            aria-label="Next day"
            disabled={date >= today}
            onClick={() => shiftDay(1)}
          >
            ›
          </button>
          {date !== today && (
            <button className="icon-button today" onClick={() => setDate(today)}>
              Today
            </button>
          )}
        </div>
      </header>

      {error && (
        <div className="notice error">
          <strong>Something went wrong.</strong> {error}
        </div>
      )}

      <div className="food-layout">
        <div className="panel">
          <div className="panel-header">
            <span className="panel-title">Diary — {diaryLabel}</span>
            <span className="muted">
              {done}/{diary.entries.length} completed
            </span>
          </div>

          {!loading && planned.length > 0 && (
            <div className="planned">
              <span className="check-group-title">Planned for this {DAYS[weekdayOf(date)]}</span>
              {planned.map((workout) => (
                <div className="planned-row" key={workout.id}>
                  <span className="diary-item-name">{workout.name}</span>
                  <button
                    type="button"
                    className="primary"
                    onClick={() => void logPlanned(workout)}
                  >
                    Done
                  </button>
                </div>
              ))}
            </div>
          )}

          {loading ? (
            <p className="muted">Loading…</p>
          ) : diary.entries.length === 0 ? (
            <p className="muted">
              {planned.length > 0
                ? 'Nothing logged yet — tick off a planned workout or add another.'
                : 'No workouts logged for this day yet.'}
            </p>
          ) : (
            <ul className="diary-list">
              {diary.entries.map((entry) => (
                <li className="diary-item" key={entry.id}>
                  <label className={`check-row diary-item-name${entry.completed ? ' done' : ''}`}>
                    <input
                      type="checkbox"
                      checked={entry.completed}
                      onChange={(event) => void toggleCompleted(entry.id, event.target.checked)}
                    />
                    <span className="check-label">{entry.name}</span>
                  </label>
                  <span className="diary-item-macros">
                    {entry.completed ? 'Completed' : 'Not completed'}
                  </span>
                  <button
                    className="remove-button"
                    aria-label={`Remove ${entry.name}`}
                    onClick={() => void removeEntry(entry.id)}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="panel">
          <div className="panel-header">
            <span className="panel-title">Add to diary</span>
          </div>

          <div className="manage-links">
            <button type="button" className="link-button" onClick={() => setPlansOpen(true)}>
              Manage workouts ({workouts.length})
            </button>
            <button type="button" className="link-button" onClick={() => setExercisesOpen(true)}>
              Manage exercises ({exercises.length})
            </button>
          </div>

          <form className="inline-form" onSubmit={addToDiary}>
            <select
              aria-label="Saved workout"
              value={selectedWorkout}
              onChange={(event) => setSelectedWorkout(event.target.value)}
            >
              <option value="">Choose a workout…</option>
              {workouts.map((workout) => (
                <option key={workout.id} value={workout.id}>
                  {workout.name} ({workout.exercises.length})
                </option>
              ))}
            </select>
            <button className="primary" type="submit" disabled={!selectedWorkout}>
              Add
            </button>
          </form>
          {workouts.length === 0 && (
            <p className="muted">Create a workout from your saved exercises first.</p>
          )}
        </div>
      </div>

      <dialog
        ref={exercisesDialog.ref}
        className="modal"
        onClose={exercisesDialog.onClose}
        onClick={(event) => {
          if (event.target === event.currentTarget) exercisesDialog.ref.current?.close()
        }}
      >
        {exercisesOpen && <div className="modal-body">
          <div className="panel-header">
            <span className="panel-title">Saved exercises</span>
            <button
              type="button"
              className="remove-button modal-close"
              aria-label="Close"
              onClick={() => exercisesDialog.ref.current?.close()}
            >
              ×
            </button>
          </div>

          <form className="form-grid" onSubmit={createExercise}>
            <label className="field field-wide">
              Name
              <input
                value={newExercise.name}
                onChange={(event) => setNewExercise({ ...newExercise, name: event.target.value })}
                placeholder="e.g. Barbell squat"
              />
            </label>
            <div className="field field-wide" role="group" aria-label="Type">
              Type
              <div className="segmented category-select">
                {TYPES.map((item) => (
                  <button
                    type="button"
                    key={item.value}
                    className={newExercise.type === item.value ? 'active' : ''}
                    aria-pressed={newExercise.type === item.value}
                    onClick={() => setNewExercise({ ...newExercise, type: item.value })}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="form-actions">
              <button className="primary" type="submit">
                Save exercise
              </button>
            </div>
          </form>

          {TYPES.map((item) => {
            const group = exercises.filter((exercise) => exercise.type === item.value)
            return (
              <div className="food-group" key={item.value}>
                <p className="form-divider">{item.label}</p>
                {group.length === 0 ? (
                  <p className="picker-empty">None saved.</p>
                ) : (
                  <ul className="food-list">
                    {group.map((exercise) => (
                      <li className="food-item" key={exercise.id}>
                        <span className="diary-item-name">{exercise.name}</span>
                        <button
                          className="remove-button"
                          aria-label={`Delete ${exercise.name}`}
                          onClick={() => void removeExercise(exercise.id)}
                        >
                          ×
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )
          })}
        </div>}
      </dialog>

      <dialog
        ref={plansDialog.ref}
        className="modal"
        onClose={plansDialog.onClose}
        onClick={(event) => {
          if (event.target === event.currentTarget) plansDialog.ref.current?.close()
        }}
      >
        {plansOpen && <div className="modal-body">
          <div className="panel-header">
            <span className="panel-title">
              {plan.editingId === null ? 'New workout' : 'Edit workout'}
            </span>
            <button
              type="button"
              className="remove-button modal-close"
              aria-label="Close"
              onClick={() => plansDialog.ref.current?.close()}
            >
              ×
            </button>
          </div>

          <form className="form-grid" onSubmit={savePlan}>
            <label className="field field-wide">
              Name
              <input
                value={plan.name}
                onChange={(event) => setPlan({ ...plan, name: event.target.value })}
                placeholder="e.g. Push day"
              />
            </label>
            <div className="field field-wide" role="group" aria-label="Days">
              <span>
                Days <span className="muted">· optional, shows as planned on those days</span>
              </span>
              <div className="segmented day-select">
                {DAYS.map((label, day) => (
                  <button
                    type="button"
                    key={label}
                    className={plan.days.includes(day) ? 'active' : ''}
                    aria-pressed={plan.days.includes(day)}
                    onClick={() => togglePlanDay(day)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="field field-wide" role="group" aria-label="Exercises">
              <span>
                Exercises <span className="muted">· numbered in the order you tick them</span>
              </span>
              <div className="check-list">
                {exercises.length === 0 && (
                  <p className="picker-empty">Save some exercises first.</p>
                )}
                {TYPES.map((item) => {
                  const group = exercises.filter((exercise) => exercise.type === item.value)
                  if (group.length === 0) return null
                  return (
                    <div className="check-group" key={item.value}>
                      <span className="check-group-title">{item.label}</span>
                      {group.map((exercise) => {
                        const index = plan.ids.indexOf(exercise.id)
                        return (
                          <label
                            className={`check-row${index !== -1 ? ' checked' : ''}`}
                            key={exercise.id}
                          >
                            <input
                              type="checkbox"
                              checked={index !== -1}
                              onChange={() => togglePlanExercise(exercise.id)}
                            />
                            <span className="check-label">{exercise.name}</span>
                            {index !== -1 && <span className="check-order">{index + 1}</span>}
                          </label>
                        )
                      })}
                    </div>
                  )
                })}
              </div>
            </div>
            <div className="form-actions">
              <button className="primary" type="submit">
                {plan.editingId === null ? 'Save workout' : 'Update workout'}
              </button>
              {plan.editingId !== null && (
                <button type="button" onClick={resetPlan}>
                  Cancel edit
                </button>
              )}
            </div>
          </form>

          <div className="food-group">
            <p className="form-divider">Saved workouts</p>
            {workouts.length === 0 ? (
              <p className="picker-empty">No workouts yet.</p>
            ) : (
              <ul className="food-list">
                {workouts.map((workout) => {
                  const open = expanded.includes(workout.id)
                  return (
                    <li className="workout-item" key={workout.id}>
                      <div className="workout-row">
                        <span className="diary-item-name">
                          {workout.name}
                          {workout.days.length > 0 && (
                            <span className="exercise-type">{daysLabel(workout.days)}</span>
                          )}
                        </span>
                        <button
                          type="button"
                          className="link-button inline"
                          aria-expanded={open}
                          onClick={() =>
                            setExpanded((current) =>
                              open
                                ? current.filter((id) => id !== workout.id)
                                : [...current, workout.id],
                            )
                          }
                        >
                          {open ? 'Hide' : 'Inspect'} ({workout.exercises.length})
                        </button>
                        <button
                          type="button"
                          className="link-button inline"
                          onClick={() =>
                            setPlan({
                              editingId: workout.id,
                              name: workout.name,
                              ids: workout.exercises.map((exercise) => exercise.id),
                              days: workout.days,
                            })
                          }
                        >
                          Edit
                        </button>
                        <button
                          className="remove-button"
                          aria-label={`Delete ${workout.name}`}
                          onClick={() => void removeWorkout(workout.id)}
                        >
                          ×
                        </button>
                      </div>
                      {open &&
                        (workout.exercises.length === 0 ? (
                          <p className="picker-empty">No exercises.</p>
                        ) : (
                          <ol className="workout-exercises">
                            {workout.exercises.map((exercise) => (
                              <li key={exercise.id}>
                                <span>{exercise.name}</span>
                                <span className="exercise-type">{typeLabel(exercise.type)}</span>
                              </li>
                            ))}
                          </ol>
                        ))}
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        </div>}
      </dialog>
    </section>
  )
}
