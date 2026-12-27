export type ActivityType = {
  typeId: number
  typeKey: string
}

export type Activity = {
  activityId: number
  activityName: string
  activityType: ActivityType
  sportTypeId?: number
  locationName?: string
  startTimeLocal: string
  distance: number
  duration: number
  elapsedDuration: number
  movingDuration?: number
  averageSpeed: number
  maxSpeed?: number
  averageHR?: number
  maxHR?: number
  calories?: number
  elevationGain?: number
  lapCount?: number
}

export type StepEntry = {
  calendarDate: string
  totalSteps: number | null
  totalDistance: number | null
  stepGoal?: number | null
}

export type FoodCategory = 'breakfast' | 'lunch' | 'dinner' | 'drink' | 'snack'

export type Food = {
  id: number
  name: string
  calories: number
  protein: number
  category: FoodCategory
}

export type DiaryEntry = {
  id: number
  date: string
  name: string
  calories: number
  protein: number
  foodId: number | null
}

export type DiaryDay = {
  date: string
  entries: DiaryEntry[]
  totals: {
    calories: number
    protein: number
  }
}

export type ExerciseType = 'warmup' | 'compound' | 'isolation'

export type Exercise = {
  id: number
  name: string
  type: ExerciseType
}

export type Workout = {
  id: number
  name: string
  /** Weekdays this workout is planned for: 0 = Monday ... 6 = Sunday. */
  days: number[]
  exercises: Exercise[]
}

export type WorkoutLogEntry = {
  id: number
  date: string
  name: string
  workoutId: number | null
  completed: boolean
}

export type WorkoutDiaryDay = {
  date: string
  entries: WorkoutLogEntry[]
}
