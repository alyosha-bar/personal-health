import { Suspense, useState } from 'react'
import type { ReactNode } from 'react'

export type HubView = {
  id: string
  label: string
  blurb: string
  icon: ReactNode
  render: () => ReactNode
}

type Props = {
  title: string
  subtitle: string
  views: HubView[]
}

export function SectionHub({ title, subtitle, views }: Props) {
  const [active, setActive] = useState(views[0].id)
  // Views mount on first visit and then stay mounted, so switching back is
  // instant and doesn't refetch.
  const [visited, setVisited] = useState<string[]>([views[0].id])
  const current = views.find((view) => view.id === active) ?? views[0]

  const select = (id: string) => {
    setActive(id)
    setVisited((ids) => (ids.includes(id) ? ids : [...ids, id]))
  }

  return (
    <div className="hub">
      <div className="hub-intro">
        <h1 className="hub-title">{title}</h1>
        <p className="muted">{subtitle}</p>
      </div>

      <div className="hub-switcher" role="tablist" aria-label={title}>
        {views.map((view) => (
          <button
            key={view.id}
            role="tab"
            aria-selected={view.id === current.id}
            className={view.id === current.id ? 'hub-card active' : 'hub-card'}
            onClick={() => select(view.id)}
          >
            <span className="hub-icon" aria-hidden="true">
              {view.icon}
            </span>
            <span className="hub-card-text">
              <span className="hub-card-label">{view.label}</span>
              <span className="hub-card-blurb">{view.blurb}</span>
            </span>
          </button>
        ))}
      </div>

      {views.map((view) =>
        visited.includes(view.id) ? (
          <div className="hub-body" key={view.id} hidden={view.id !== current.id}>
            <Suspense fallback={<LoadingPanel />}>{view.render()}</Suspense>
          </div>
        ) : null,
      )}
    </div>
  )
}

export function LoadingPanel() {
  return (
    <div className="notice" role="status">
      Loading...
    </div>
  )
}

const svg = (children: ReactNode) => (
  <svg
    viewBox="0 0 24 24"
    width="22"
    height="22"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.6"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    {children}
  </svg>
)

export const icons = {
  running: svg(
    <>
      <circle cx="14" cy="4.5" r="1.8" />
      <path d="M7 21l3-6 3 2v4M10 15l1-5 4 1 2 3M11 10L8 12" />
    </>,
  ),
  workouts: svg(
    <path d="M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11" />,
  ),
  steps: svg(
    <>
      <path d="M8 4c2 0 3 2 3 4.5S10 13 8 13 5 11 5 8.5 6 4 8 4zM6 16h4v1.5a2 2 0 0 1-4 0z" />
      <path d="M16 9c2 0 3 2 3 4.5S18 18 16 18s-3-2-3-4.5S14 9 16 9zM14 21h4" />
    </>,
  ),
  food: svg(
    <path d="M7 3v8a2 2 0 0 0 2 2v8M11 3v8a2 2 0 0 1-2 2M17 3c-2 2-2.5 5-2.5 8H17v10" />,
  ),
}
