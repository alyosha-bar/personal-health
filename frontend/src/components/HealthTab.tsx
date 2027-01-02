import { lazy } from 'react'
import { SectionHub, icons } from './SectionHub'
const StepsTab = lazy(() => import('./StepsTab').then((m) => ({ default: m.StepsTab })))
const FoodTab = lazy(() => import('./FoodTab').then((m) => ({ default: m.FoodTab })))

export function HealthTab() {
  return (
    <SectionHub
      title="Health"
      subtitle="Daily movement and nutrition"
      views={[
        {
          id: 'steps',
          label: 'Steps',
          blurb: 'Daily movement',
          icon: icons.steps,
          render: () => <StepsTab />,
        },
        {
          id: 'food',
          label: 'Food',
          blurb: 'Meals and nutrition',
          icon: icons.food,
          render: () => <FoodTab />,
        },
      ]}
    />
  )
}
