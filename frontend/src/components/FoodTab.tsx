import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { DiaryDay, Food, FoodCategory } from '../types'
import { formatNumber } from '../format'
import { toISO } from '../period'

import { API_URL } from '../api'

const apiRequest = async <T,>(path: string, init?: RequestInit): Promise<T> => {
  const response = await fetch(`${API_URL}${path}`, init)
  if (!response.ok) {
    let message = `Request failed (${response.status})`
    try {
      const body = await response.json()
      if (body && typeof body.detail === 'string') {
        message = body.detail
      }
    } catch {
      message = `Request failed (${response.status})`
    }
    throw new Error(message)
  }
  if (response.status === 204) {
    return undefined as T
  }
  return (await response.json()) as T
}

const jsonPost = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})

const CATEGORIES: { value: FoodCategory; label: string }[] = [
  { value: 'breakfast', label: 'Breakfast' },
  { value: 'lunch', label: 'Lunch' },
  { value: 'dinner', label: 'Dinner' },
  { value: 'drink', label: 'Drink' },
  { value: 'snack', label: 'Snack' },
]

const formatGrams = (value: number) => `${Math.round(value * 10) / 10} g`

type Goals = { calories: number | null; protein: number | null }

const GOALS_KEY = 'food-goals'

const loadGoals = (): Goals => {
  try {
    const stored = JSON.parse(localStorage.getItem(GOALS_KEY) ?? '{}')
    return {
      calories: typeof stored.calories === 'number' ? stored.calories : null,
      protein: typeof stored.protein === 'number' ? stored.protein : null,
    }
  } catch {
    return { calories: null, protein: null }
  }
}

function MacroCard({
  label,
  value,
  unit,
  goal,
}: {
  label: string
  value: number
  unit: string
  goal: number | null
}) {
  const percent = goal ? Math.min(100, (value / goal) * 100) : 0
  const over = goal != null && value > goal
  return (
    <div className="macro-card">
      <span className="stat-label">{label}</span>
      <span className="macro-value">
        {formatNumber(value)}
        <span className="macro-unit"> {unit}</span>
      </span>
      {goal ? (
        <>
          <div
            className="macro-bar"
            role="progressbar"
            aria-label={`${label} progress`}
            aria-valuemin={0}
            aria-valuemax={goal}
            aria-valuenow={value}
          >
            <div className={`macro-bar-fill${over ? ' over' : ''}`} style={{ width: `${percent}%` }} />
          </div>
          <span className="muted macro-caption">
            {over
              ? `${formatNumber(value - goal)} ${unit} over`
              : `${formatNumber(goal - value)} ${unit} left`}{' '}
            · goal {formatNumber(goal)}
          </span>
        </>
      ) : (
        <span className="muted macro-caption">No goal set</span>
      )}
    </div>
  )
}

const pickCategory = (foods: Food[], preferred?: FoodCategory | null): FoodCategory =>
  preferred ??
  CATEGORIES.find((category) => foods.some((food) => food.category === category.value))?.value ??
  CATEGORIES[0].value

function CategoryTabs({
  foods,
  active,
  onSelect,
}: {
  foods: Food[]
  active: FoodCategory
  onSelect: (category: FoodCategory) => void
}) {
  return (
    <div className="category-tabs" role="tablist" aria-label="Food category">
      {CATEGORIES.map((category) => {
        const count = foods.filter((food) => food.category === category.value).length
        return (
          <button
            type="button"
            role="tab"
            key={category.value}
            aria-selected={active === category.value}
            className={`category-tab${active === category.value ? ' active' : ''}`}
            onClick={() => onSelect(category.value)}
          >
            {category.label}
            <span className="category-tab-count">{count}</span>
          </button>
        )
      })}
    </div>
  )
}

function FoodPicker({
  foods,
  value,
  onChange,
}: {
  foods: Food[]
  value: string
  onChange: (value: string) => void
}) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const [tab, setTab] = useState<FoodCategory | null>(null)
  const selected = foods.find((food) => String(food.id) === value)
  const activeCategory = pickCategory(foods, tab ?? selected?.category)
  const visibleFoods = foods.filter((food) => food.category === activeCategory)

  useEffect(() => {
    if (!open) return
    const close = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])

  return (
    <div
      className="picker"
      ref={root}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && open) {
          event.stopPropagation()
          setOpen(false)
        }
      }}
    >
      <button
        type="button"
        className={`picker-trigger${open ? ' open' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="Saved food"
        onClick={() => setOpen(!open)}
      >
        <span className={selected ? 'picker-value' : 'picker-placeholder'}>
          {selected ? selected.name : 'Choose a saved food…'}
        </span>
        {selected && (
          <span className="picker-macros">
            {formatNumber(selected.calories)} kcal · {formatGrams(selected.protein)}
          </span>
        )}
        <span className="picker-chevron" aria-hidden="true" />
      </button>

      {open && (
        <div className="picker-menu">
          <CategoryTabs foods={foods} active={activeCategory} onSelect={setTab} />
          <div className="picker-list" role="listbox" aria-label="Saved foods">
            {visibleFoods.length === 0 ? (
              <p className="picker-empty">
                {foods.length === 0 ? 'No saved foods yet.' : 'Nothing saved in this category.'}
              </p>
            ) : (
              visibleFoods.map((food) => (
                <button
                  type="button"
                  role="option"
                  aria-selected={String(food.id) === value}
                  className={`picker-option${String(food.id) === value ? ' selected' : ''}`}
                  key={food.id}
                  onClick={() => {
                    onChange(String(food.id))
                    setOpen(false)
                  }}
                >
                  <span className="picker-option-name">{food.name}</span>
                  <span className="picker-macros">
                    {formatNumber(food.calories)} kcal · {formatGrams(food.protein)}
                  </span>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  )
}

const parseAmount = (value: string) => {
  if (value.trim() === '') return 0
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null
}

export function FoodTab() {
  const [date, setDate] = useState(() => toISO(new Date()))
  const [diary, setDiary] = useState<DiaryDay>({
    date,
    entries: [],
    totals: { calories: 0, protein: 0 },
  })
  const [foods, setFoods] = useState<Food[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [selectedFood, setSelectedFood] = useState('')
  const [oneOff, setOneOff] = useState({ name: '', calories: '', protein: '' })
  const [newFood, setNewFood] = useState<{
    name: string
    calories: string
    protein: string
    category: FoodCategory
  }>({ name: '', calories: '', protein: '', category: 'snack' })

  const foodsDialog = useRef<HTMLDialogElement>(null)
  const [foodsOpen, setFoodsOpen] = useState(false)
  const [manageTab, setManageTab] = useState<FoodCategory | null>(null)

  useEffect(() => {
    const dialog = foodsDialog.current
    if (!dialog) return
    if (foodsOpen && !dialog.open) dialog.showModal()
    if (!foodsOpen && dialog.open) dialog.close()
  }, [foodsOpen])

  const [goals, setGoals] = useState<Goals>(loadGoals)
  const [editingGoals, setEditingGoals] = useState(false)
  const [goalDraft, setGoalDraft] = useState({ calories: '', protein: '' })

  const startEditingGoals = () => {
    setGoalDraft({
      calories: goals.calories?.toString() ?? '',
      protein: goals.protein?.toString() ?? '',
    })
    setEditingGoals(true)
  }

  const saveGoals = (event: FormEvent) => {
    event.preventDefault()
    const calories = parseAmount(goalDraft.calories)
    const protein = parseAmount(goalDraft.protein)
    if (calories === null || protein === null) {
      setError('Goals must be positive numbers, or empty to clear.')
      return
    }
    setError(null)
    const next = { calories: calories || null, protein: protein || null }
    setGoals(next)
    try {
      localStorage.setItem(GOALS_KEY, JSON.stringify(next))
    } catch {
      // goals still apply for this session
    }
    setEditingGoals(false)
  }

  const report = (cause: unknown) =>
    setError(cause instanceof Error ? cause.message : 'Something went wrong')

  const loadDiary = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setDiary(await apiRequest<DiaryDay>(`/food/diary?date=${date}`))
    } catch (cause) {
      report(cause)
    } finally {
      setLoading(false)
    }
  }, [date])

  const loadFoods = useCallback(async () => {
    try {
      setFoods(await apiRequest<Food[]>('/foods'))
    } catch (cause) {
      report(cause)
    }
  }, [])

  useEffect(() => {
    void loadDiary()
  }, [loadDiary])

  useEffect(() => {
    void loadFoods()
  }, [loadFoods])

  const addSavedFood = async (event: FormEvent) => {
    event.preventDefault()
    if (!selectedFood) return
    setError(null)
    try {
      await apiRequest('/food/diary', jsonPost({ date, food_id: Number(selectedFood) }))
      setSelectedFood('')
      await loadDiary()
    } catch (cause) {
      report(cause)
    }
  }

  const addOneOff = async (event: FormEvent) => {
    event.preventDefault()
    const calories = parseAmount(oneOff.calories)
    const protein = parseAmount(oneOff.protein)
    if (!oneOff.name.trim() || calories === null || protein === null) {
      setError('A name and calories are required. Protein defaults to zero.')
      return
    }
    setError(null)
    try {
      await apiRequest(
        '/food/diary',
        jsonPost({ date, name: oneOff.name.trim(), calories, protein }),
      )
      setOneOff({ name: '', calories: '', protein: '' })
      await loadDiary()
    } catch (cause) {
      report(cause)
    }
  }

  const createFood = async (event: FormEvent) => {
    event.preventDefault()
    const calories = parseAmount(newFood.calories)
    const protein = parseAmount(newFood.protein)
    if (!newFood.name.trim() || calories === null || protein === null) {
      setError('A name and calories are required. Protein defaults to zero.')
      return
    }
    setError(null)
    try {
      await apiRequest(
        '/foods',
        jsonPost({
          name: newFood.name.trim(),
          calories,
          protein,
          category: newFood.category,
        }),
      )
      setNewFood({ ...newFood, name: '', calories: '', protein: '' })
      await loadFoods()
    } catch (cause) {
      report(cause)
    }
  }

  const removeEntry = async (entryId: number) => {
    setError(null)
    try {
      await apiRequest(`/food/diary/${entryId}`, { method: 'DELETE' })
      await loadDiary()
    } catch (cause) {
      report(cause)
    }
  }

  const removeFood = async (foodId: number) => {
    setError(null)
    try {
      await apiRequest(`/foods/${foodId}`, { method: 'DELETE' })
      await loadFoods()
    } catch (cause) {
      report(cause)
    }
  }

  const today = toISO(new Date())

  const shiftDay = (delta: number) => {
    const next = new Date(`${date}T00:00:00`)
    next.setDate(next.getDate() + delta)
    setDate(toISO(next))
  }

  const manageCategory = pickCategory(foods, manageTab)
  const manageFoods = foods.filter((food) => food.category === manageCategory)

  const diaryLabel = new Date(`${date}T00:00:00`).toLocaleDateString(undefined, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  })

  return (
    <section>
      <header className="page-header">
        <div>
          <h2 className="section-title">Food</h2>
          <p className="muted">Nutrition diary</p>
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

      <div className="macro-summary">
        <MacroCard label="Calories" value={diary.totals.calories} unit="kcal" goal={goals.calories} />
        <MacroCard
          label="Protein"
          value={Math.round(diary.totals.protein * 10) / 10}
          unit="g"
          goal={goals.protein}
        />
      </div>
      {editingGoals ? (
        <form className="goal-form" onSubmit={saveGoals}>
          <label className="field">
            Daily calories
            <input
              type="number"
              min="0"
              step="any"
              value={goalDraft.calories}
              onChange={(event) => setGoalDraft({ ...goalDraft, calories: event.target.value })}
              placeholder="2200"
            />
          </label>
          <label className="field">
            Daily protein (g)
            <input
              type="number"
              min="0"
              step="any"
              value={goalDraft.protein}
              onChange={(event) => setGoalDraft({ ...goalDraft, protein: event.target.value })}
              placeholder="140"
            />
          </label>
          <button className="primary" type="submit">
            Save goals
          </button>
          <button type="button" onClick={() => setEditingGoals(false)}>
            Cancel
          </button>
        </form>
      ) : (
        <button type="button" className="link-button" onClick={startEditingGoals}>
          {goals.calories || goals.protein ? 'Edit daily goals' : 'Set daily goals'}
        </button>
      )}

      <div className="food-layout">
        <div className="panel">
          <div className="panel-header">
            <span className="panel-title">Diary — {diaryLabel}</span>
            <span className="muted">
              {diary.entries.length} {diary.entries.length === 1 ? 'entry' : 'entries'}
            </span>
          </div>

          {loading ? (
            <p className="muted">Loading…</p>
          ) : diary.entries.length === 0 ? (
            <p className="muted">Nothing logged for this day yet.</p>
          ) : (
            <ul className="diary-list">
              {diary.entries.map((entry) => (
                <li className="diary-item" key={entry.id}>
                  <span className="diary-item-name">{entry.name}</span>
                  <span className="diary-item-macros">
                    {formatNumber(entry.calories)} kcal · {formatGrams(entry.protein)} protein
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

          <button
            type="button"
            className="link-button manage-foods"
            onClick={() => setFoodsOpen(true)}
          >
            Manage saved foods ({foods.length})
          </button>

          <form className="inline-form" onSubmit={addSavedFood}>
            <FoodPicker foods={foods} value={selectedFood} onChange={setSelectedFood} />
            <button className="primary" type="submit" disabled={!selectedFood}>
              Add
            </button>
          </form>

          <p className="form-divider">or log a one-off</p>

          <form className="form-grid" onSubmit={addOneOff}>
            <label className="field field-wide">
              Name
              <input
                value={oneOff.name}
                onChange={(event) => setOneOff({ ...oneOff, name: event.target.value })}
                placeholder="e.g. Chicken sandwich"
              />
            </label>
            <label className="field">
              Calories
              <input
                type="number"
                min="0"
                step="any"
                value={oneOff.calories}
                onChange={(event) => setOneOff({ ...oneOff, calories: event.target.value })}
                placeholder="450"
              />
            </label>
            <label className="field">
              Protein (g)
              <input
                type="number"
                min="0"
                step="any"
                value={oneOff.protein}
                onChange={(event) => setOneOff({ ...oneOff, protein: event.target.value })}
                placeholder="30"
              />
            </label>
            <div className="form-actions">
              <button className="primary" type="submit">
                Add one-off
              </button>
            </div>
          </form>
        </div>

      </div>

      <dialog
        ref={foodsDialog}
        className="modal"
        onClose={() => setFoodsOpen(false)}
        onClick={(event) => {
          if (event.target === event.currentTarget) foodsDialog.current?.close()
        }}
      >
        <div className="modal-body">
          <div className="panel-header">
            <span className="panel-title">Saved foods</span>
            <button
              type="button"
              className="remove-button modal-close"
              aria-label="Close"
              onClick={() => foodsDialog.current?.close()}
            >
              ×
            </button>
          </div>

          <form className="form-grid" onSubmit={createFood}>
            <label className="field field-wide">
              Name
              <input
                value={newFood.name}
                onChange={(event) => setNewFood({ ...newFood, name: event.target.value })}
                placeholder="e.g. Greek yoghurt"
              />
            </label>
            <div className="field field-wide" role="group" aria-label="Category">
              Category
              <div className="segmented category-select">
                {CATEGORIES.map((category) => (
                  <button
                    type="button"
                    key={category.value}
                    className={newFood.category === category.value ? 'active' : ''}
                    aria-pressed={newFood.category === category.value}
                    onClick={() => setNewFood({ ...newFood, category: category.value })}
                  >
                    {category.label}
                  </button>
                ))}
              </div>
            </div>
            <label className="field">
              Calories
              <input
                type="number"
                min="0"
                step="any"
                value={newFood.calories}
                onChange={(event) => setNewFood({ ...newFood, calories: event.target.value })}
                placeholder="120"
              />
            </label>
            <label className="field">
              Protein (g)
              <input
                type="number"
                min="0"
                step="any"
                value={newFood.protein}
                onChange={(event) => setNewFood({ ...newFood, protein: event.target.value })}
                placeholder="10"
              />
            </label>
            <div className="form-actions">
              <button className="primary" type="submit">
                Save food
              </button>
            </div>
          </form>

          <div className="food-group">
            <CategoryTabs foods={foods} active={manageCategory} onSelect={setManageTab} />
            {manageFoods.length === 0 ? (
              <p className="picker-empty">Nothing saved in this category.</p>
            ) : (
              <ul className="food-list">
                {manageFoods.map((food) => (
                  <li className="food-item" key={food.id}>
                    <span className="diary-item-name">{food.name}</span>
                    <span className="diary-item-macros">
                      {formatNumber(food.calories)} kcal · {formatGrams(food.protein)} protein
                    </span>
                    <button
                      className="remove-button"
                      aria-label={`Delete ${food.name}`}
                      onClick={() => void removeFood(food.id)}
                    >
                      ×
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </dialog>
    </section>
  )
}
