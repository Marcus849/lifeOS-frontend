import { useEffect, useRef, useState } from "react";
import App from "./App";
import FogWorldTest from "./FogWorldTest";
import { ACTIVE_GOAL_ANSWERS_KEY, ACTIVE_GOAL_ID_KEY, GOAL_SETUP_IN_PROGRESS_KEY, INTRO_COMPLETE_KEY, type GoalAnswers } from "./goal-journeys";
import { getBackendGoalTitle } from "./lifeos-api";
import "./FogExperience.css";
import "./ProductIntroduction.css";

function getSavedGoalAnswers(): GoalAnswers {
  try {
    const raw = window.localStorage.getItem(ACTIVE_GOAL_ANSWERS_KEY);
    if (!raw) return { goal: "", startingPoint: "", obstacle: "" };
    const saved = JSON.parse(raw) as Partial<GoalAnswers>;
    return {
      goal: typeof saved.goal === "string" ? saved.goal : "",
      startingPoint: typeof saved.startingPoint === "string" ? saved.startingPoint : "",
      obstacle: typeof saved.obstacle === "string" ? saved.obstacle : "",
    };
  } catch {
    return { goal: "", startingPoint: "", obstacle: "" };
  }
}

function getInitialExperience() {
  try {
    const hasSavedGoal = Boolean(window.localStorage.getItem(ACTIVE_GOAL_ID_KEY));
    const introductionComplete = window.localStorage.getItem(INTRO_COMPLETE_KEY) === "true";
    const goalSetupInProgress = window.localStorage.getItem(GOAL_SETUP_IN_PROGRESS_KEY) === "true";
    return {
      stage: goalSetupInProgress ? "goal-answers" as const : hasSavedGoal || introductionComplete ? "home" as const : "intro" as const,
      answers: getSavedGoalAnswers(),
    };
  } catch {
    return { stage: "intro" as const, answers: { goal: "", startingPoint: "", obstacle: "" } };
  }
}

const introduction = [
  {
    label: "THE PROBLEM",
    title: "Life is moving forward. But are you?",
    copy: "You know what you want to achieve, but knowing where to start, what to work on and how to make progress is another challenge. LifeOS gives you the **structure** to turn your **ambitions** into something you can actually **work towards**.",
  },
  {
    label: "HOW IT WORKS",
    title: "Your goal. Your starting point. Your pathway.",
    copy: "Tell LifeOS what you want to achieve, where you're starting from and what's holding you back. Our AI uses this information to build a **personalised** development pathway, breaking your goal into the qualities you need to develop and practical quests you can complete.",
  },
  {
    label: "THE RESULT",
    title: "Turn your effort into measurable progress.",
    copy: "Complete quests, reflect on your experiences and **track** your development over time. LifeOS gives you a **visible** record of your progress, so you can **clearly** recognise what's improving, understand what still needs work and see **how far you've come**.",
  },
];

function renderEmphasis(text: string) {
  return text.split(/(\*\*.*?\*\*)/g).map((part, index) =>
    part.startsWith("**") && part.endsWith("**")
      ? <strong key={index}>{part.slice(2, -2)}</strong>
      : part,
  );
}

function IntroResultExample() {
  return (
    <section className="intro-result-example" aria-label="Example progress result">
      <div className="intro-result-example__summary">
        <span>CHANGE SINCE START</span>
        <strong>+150%</strong>
        <div><b>Starting · 1 km</b><b>Now · 2.5 km</b></div>
        <small>Nov 25, 2026 — Nov 27, 2026</small>
      </div>
      <h2>Progress over time</h2>
      <div className="intro-result-example__scroll" tabIndex={0} aria-label="Scrollable example progress chart">
        <div className="intro-result-example__ranges" aria-label="Example time ranges">
          <span>5D</span><span>1M</span><span>6M</span><span>YTD</span><span>1Y</span><span>5Y</span><span className="is-selected" aria-current="true">Max</span>
        </div>
        <svg className="intro-result-example__chart" viewBox="0 0 300 250" role="img" aria-label="Example graph showing distance increasing from 1 kilometre to 2.5 kilometres">
          <defs>
            <filter id="intro-chart-glow" x="-40%" y="-40%" width="180%" height="180%">
              <feGaussianBlur stdDeviation="3.2" result="blur" />
              <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
            </filter>
          </defs>
          <g className="intro-result-example__grid">
            {[36, 80, 124, 168, 212].map((y) => <line key={y} x1="42" y1={y} x2="292" y2={y} />)}
            {[42, 167, 292].map((x) => <line key={x} x1={x} y1="36" x2={x} y2="212" />)}
          </g>
          <g className="intro-result-example__y-labels">
            <text x="36" y="40">2.5</text><text x="36" y="84">2.1</text><text x="36" y="128">1.8</text><text x="36" y="172">1.4</text><text x="36" y="216">1</text>
          </g>
          <g className="intro-result-example__tooltip">
            <rect x="132" y="3" width="160" height="24" rx="4" />
            <text x="140" y="20"><tspan>2.5 km</tspan><tspan className="intro-result-example__tooltip-date" dx="7">Fri, Nov 27</tspan></text>
          </g>
          <path className="intro-result-example__line" d="M 42 212 L 167 108 L 292 40" filter="url(#intro-chart-glow)" />
          <circle className="intro-result-example__dot" cx="42" cy="212" r="3" />
          <circle className="intro-result-example__dot" cx="167" cy="108" r="3" />
          <circle className="intro-result-example__dot intro-result-example__dot--current" cx="292" cy="40" r="5.5" />
          <text className="intro-result-example__date" x="42" y="238">Since Nov 2026</text>
        </svg>
      </div>
    </section>
  );
}

export default function FogExperience() {
  const [introStep, setIntroStep] = useState(0);
  const [initialExperience] = useState(getInitialExperience);
  const [stage, setStage] = useState<"intro" | "goal-answers" | "home">(initialExperience.stage);
  const [goalAnswers, setGoalAnswers] = useState<GoalAnswers>(initialExperience.answers);
  const exampleScrollRef = useRef<HTMLDivElement>(null);
  const exampleHasScrolled = useRef(false);
  const [showExampleScrollHint, setShowExampleScrollHint] = useState(false);
  const isLastIntroStep = introStep === introduction.length - 1;

  useEffect(() => {
    if (initialExperience.stage !== "home" || goalAnswers.goal.trim()) return;
    let active = true;
    let goalId = "";
    try { goalId = window.localStorage.getItem(ACTIVE_GOAL_ID_KEY) || ""; } catch { /* Keep the saved home screen available without browser storage. */ }
    if (!goalId) return;

    void getBackendGoalTitle(goalId).then((goal) => {
      if (!active || !goal) return;
      setGoalAnswers((current) => {
        if (current.goal.trim()) return current;
        const restored = { ...current, goal };
        try { window.localStorage.setItem(ACTIVE_GOAL_ANSWERS_KEY, JSON.stringify(restored)); } catch { /* Keep the restored goal visible for this session. */ }
        return restored;
      });
    }).catch(() => { /* Keep the saved home screen open if the backend is offline. */ });
    return () => { active = false; };
  }, [goalAnswers.goal, initialExperience.stage]);

  useEffect(() => {
    const scrollBox = exampleScrollRef.current;
    exampleHasScrolled.current = false;
    setShowExampleScrollHint(false);
    if (!isLastIntroStep || !scrollBox) return;

    const timer = window.setTimeout(() => {
      if (!exampleHasScrolled.current && scrollBox.scrollHeight > scrollBox.clientHeight + 8) {
        setShowExampleScrollHint(true);
      }
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [introStep, isLastIntroStep]);

  const handleExampleScroll = () => {
    const scrollBox = exampleScrollRef.current;
    if (scrollBox && scrollBox.scrollTop > 8) {
      exampleHasScrolled.current = true;
      setShowExampleScrollHint(false);
    }
  };

  const continueIntroduction = () => {
    if (isLastIntroStep) {
      // Carry the dark introduction into the app and its first-run tutorial.
      document.documentElement.dataset.lifeosTheme = "dark";
      try { window.localStorage.setItem(GOAL_SETUP_IN_PROGRESS_KEY, "true"); } catch { /* The current screen remains usable if browser storage is unavailable. */ }
      setStage("goal-answers");
    }
    else setIntroStep((step) => step + 1);
  };

  return (
    <div className={`fog-experience${stage === "intro" ? " is-introduction" : ""}`}>
      <FogWorldTest showNarration={false} />
      {stage === "intro" && (
        <main className={`product-introduction product-introduction--step-${introStep + 1}`}>
          <div className="intro-atmosphere" aria-hidden="true" />
          <div className="intro-header" aria-hidden="true" />
          <section className="intro-content" aria-live="polite" aria-atomic="true">
            <div className={`intro-copy-column${isLastIntroStep ? " intro-copy-column--result" : ""}`}>
              {isLastIntroStep ? (
                <>
                  <div className="intro-step-label"><span />{introduction[introStep].label}</div>
                  <h1 key={introStep}>{introduction[introStep].title}</h1>
                  <p className="intro-copy" key={`copy-${introStep}`}>{renderEmphasis(introduction[introStep].copy)}</p>
                  <div ref={exampleScrollRef} className="intro-result-card__scroll" onScroll={handleExampleScroll}>
                    <IntroResultExample />
                    {showExampleScrollHint && <div className="intro-result-scroll-hint" role="status" aria-live="polite"><span aria-hidden="true">↓ ↓</span><strong>Scroll down</strong><span aria-hidden="true">↓ ↓</span></div>}
                  </div>
                </>
              ) : (
                <>
                  <div className="intro-step-label"><span />{introduction[introStep].label}</div>
                  <h1 key={introStep}>{introduction[introStep].title}</h1>
                  <p className="intro-copy" key={`copy-${introStep}`}>{renderEmphasis(introduction[introStep].copy)}</p>
                </>
              )}
              <nav className="intro-actions" aria-label="Introduction navigation">
                {introStep > 0 && <button className="intro-back" type="button" onClick={() => setIntroStep((step) => step - 1)}>Back</button>}
                <button className="intro-next" type="button" onClick={continueIntroduction}>
                  {isLastIntroStep ? "Set up your goal" : "Continue"}<span aria-hidden="true">→</span>
                </button>
              </nav>
            </div>
          </section>
          <footer className="intro-footer">
            <div className="intro-progress" aria-label={`Introduction screen ${introStep + 1} of ${introduction.length}`}>
              {introduction.map((item, index) => <span key={item.label} className={index === introStep ? "is-current" : index < introStep ? "is-complete" : ""} />)}
            </div>
            <span>{introStep + 1} <i>/</i> {introduction.length}</span>
          </footer>
        </main>
      )}
      {(stage === "goal-answers" || stage === "home") && (
        <div className="fog-experience-app fog-experience-app--overlay">
          <App
            initialScreen={stage === "home" ? "home" : "answers"}
            presentation="fog"
            tutorialReady={stage === "home"}
            initialAnswers={goalAnswers}
            onContinue={({ answers }) => {
              setGoalAnswers(answers);
              try {
                window.localStorage.setItem(ACTIVE_GOAL_ANSWERS_KEY, JSON.stringify(answers));
                window.localStorage.setItem(INTRO_COMPLETE_KEY, "true");
                window.localStorage.removeItem(GOAL_SETUP_IN_PROGRESS_KEY);
              } catch { /* The backend goal remains saved if browser storage is unavailable. */ }
              setStage("home");
            }}
            onReturnToIntroduction={() => {
              try { window.localStorage.removeItem(GOAL_SETUP_IN_PROGRESS_KEY); } catch { /* Return to the introduction for this session. */ }
              setIntroStep(introduction.length - 1);
              setStage("intro");
            }}
          />
        </div>
      )}
    </div>
  );
}
