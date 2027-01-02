import { Suspense, lazy, useState } from "react";
import { LoadingPanel } from "./components/SectionHub";

const ChallengeTab = lazy(() =>
  import("./components/ChallengeTab").then((m) => ({
    default: m.ChallengeTab,
  })),
);
const FitnessTab = lazy(() =>
  import("./components/FitnessTab").then((m) => ({ default: m.FitnessTab })),
);
const HealthTab = lazy(() =>
  import("./components/HealthTab").then((m) => ({ default: m.HealthTab })),
);

type TabId = "fitness" | "health" | "challenges";

const TABS: { id: TabId; label: string }[] = [
  { id: "fitness", label: "Fitness" },
  { id: "health", label: "Health" },
  { id: "challenges", label: "Challenges" },
];

function App() {
  const [tab, setTab] = useState<TabId>("fitness");

  return (
    <main className="page">
      <header className="app-header">
        <span className="brand">personal-health</span>
        <nav className="tabs" role="tablist" aria-label="Sections">
          {TABS.map((item) => (
            <button
              key={item.id}
              role="tab"
              aria-selected={tab === item.id}
              className={tab === item.id ? "active" : ""}
              onClick={() => setTab(item.id)}
            >
              {item.label}
            </button>
          ))}
        </nav>
      </header>

      <Suspense fallback={<LoadingPanel />}>
        {tab === "fitness" && <FitnessTab />}
        {tab === "health" && <HealthTab />}
        {tab === "challenges" && <ChallengeTab />}
      </Suspense>
    </main>
  );
}

export default App;
