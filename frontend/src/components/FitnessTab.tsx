import { lazy } from 'react'
import { SectionHub, icons } from './SectionHub'
const RunningTab = lazy(() => import('./RunningTab').then((m) => ({ default: m.RunningTab })))
const WorkoutTab = lazy(() => import('./WorkoutTab').then((m) => ({ default: m.WorkoutTab })))

export function FitnessTab() {
  return (
    <SectionHub
      title="Fitness"
      subtitle="Training, from Garmin runs to strength sessions"
      views={[
        {
          id: 'running',
          label: 'Running',
          blurb: 'Garmin sessions',
          icon: icons.running,
          render: () => <RunningTab />,
        },
        {
          id: 'workouts',
          label: 'Workouts',
          blurb: 'Strength training',
          icon: icons.workouts,
          render: () => <WorkoutTab />,
        },
      ]}
    />
  )
}
