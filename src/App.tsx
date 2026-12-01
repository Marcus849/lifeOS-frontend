import { useEffect, useRef, useState } from "react";
import HomeScreen from "./HomeScreen";
import { ACTIVE_GOAL_ID_KEY, type ArchivedGoal } from "./goal-journeys";
import { createBackendGoal } from "./lifeos-api";
import "./welcome.css";

type Answers = {
  goal: string;
  startingPoint: string;
  obstacle: string;
};

const prompts = [
  {
    title: "Define your goal",
    question: "What is your goal?",
    key: "goal",
    options: ["become more confident.", "get into my dream university.", "I will become physically stronger."],
  },
  {
    title: "Know where you are",
    question: "Where are you starting from?",
    key: "startingPoint",
    options: ["I know the basics", "I’m making progress", "I’m stuck"],
  },
  {
    title: "Identify the block",
    question: "What is holding you back from reaching your goal?",
    key: "obstacle",
    options: ["don’t know where to start", "keep losing motivation", "don’t know how to get there"],
  },
] as const;

function getStartingPointPhrase(startingPoint: string) {
  const answer = startingPoint || "starting point";
  return /^(i|i’m|i'm)\b/i.test(answer) ? answer : `I ${answer}`;
}

function getObstaclePhrase(obstacle: string) {
  const answer = obstacle || "block holding you back";
  return answer.replace(/^(i|i’m|i'm)\b\s*/i, "");
}

function getGoalPhrase(goal: string) {
  return goal.replace(/^I will\s+/i, "").replace(/[.!?]+$/, "");
}

function getPromptText(answers: Answers, key: keyof Answers) {
  if (key === "goal") return `I will ${getGoalPhrase(answers.goal || "goal")}.`;
  if (key === "startingPoint") return `Right now ${getStartingPointPhrase(answers.startingPoint)}.`;
  return `I ${getObstaclePhrase(answers.obstacle)}.`;
}

function GoalFlow({ initialScreen, presentation, tutorialReady, onContinue, onReturnToIntroduction }: {
  initialScreen: "answers";
  presentation: "fog";
  tutorialReady?: boolean;
  onContinue?: () => void;
  onReturnToIntroduction?: () => void;
}) {
  const shellRef = useRef<HTMLElement>(null);
  const [screen, setScreen] = useState<"map" | "answers" | "review" | "loading" | "connection-error" | "home">(initialScreen);
  const [answerStep, setAnswerStep] = useState(0);
  const [answers, setAnswers] = useState<Answers>({ goal: "", startingPoint: "", obstacle: "" });
  const [homeInstance, setHomeInstance] = useState(0);
  const [creatingGoalFromHome, setCreatingGoalFromHome] = useState(false);
  const [connectionError, setConnectionError] = useState("");
  const previousHomeJourney = useRef<{ answers: Answers; id: string } | null>(null);
  const currentPrompt = prompts[answerStep];
  const updateAnswer = (value: string) => {
    setAnswers((current) => ({ ...current, [currentPrompt.key]: value }));
  };

  const answerHome = {
    1: answers.goal,
    2: answers.startingPoint,
    3: answers.obstacle,
    8: answers.obstacle,
  };

  useEffect(() => {
    if (presentation !== "fog") return;
    const shell = shellRef.current;
    if (!shell) return;
    const viewport = window.visualViewport;
    const updateHeight = () => {
      shell.style.setProperty("--fog-visible-height", `${viewport?.height ?? window.innerHeight}px`);
    };
    updateHeight();
    window.addEventListener("resize", updateHeight);
    viewport?.addEventListener("resize", updateHeight);
    viewport?.addEventListener("scroll", updateHeight);
    return () => {
      window.removeEventListener("resize", updateHeight);
      viewport?.removeEventListener("resize", updateHeight);
      viewport?.removeEventListener("scroll", updateHeight);
    };
  }, [presentation]);

  useEffect(() => {
    if (screen !== "loading") return;
    let cancelled = false;
    void createBackendGoal({
      goal: getGoalPhrase(answers.goal || "goal"),
      startingPoint: answers.startingPoint,
      obstacle: answers.obstacle,
    }).then(() => {
      if (cancelled) return;
      setCreatingGoalFromHome(false);
      previousHomeJourney.current = null;
      setScreen("home");
      onContinue?.();
    }).catch((error: unknown) => {
      if (cancelled) return;
      setConnectionError(error instanceof Error ? error.message : "Could not connect to the LifeOS backend.");
      setScreen("connection-error");
    });
    return () => { cancelled = true; };
  }, [screen, answers, onContinue]);

  if (screen === "home") return <HomeScreen
    key={homeInstance}
    answers={answerHome}
    tutorialReady={tutorialReady ?? false}
    onStartNewGoal={(previousGoalId) => {
      previousHomeJourney.current = { answers, id: previousGoalId };
      setCreatingGoalFromHome(true);
      setAnswers({ goal: "", startingPoint: "", obstacle: "" });
      setAnswerStep(0);
      setScreen("answers");
    }}
    onRestoreGoal={(archivedGoal) => {
      setAnswers({ goal: archivedGoal.goal, startingPoint: archivedGoal.startingPoint, obstacle: archivedGoal.obstacle });
      setAnswerStep(0);
      setHomeInstance((instance) => instance + 1);
    }}
  />;

  return (
    <main ref={shellRef} className={`goal-flow-shell${presentation === "fog" ? " is-fog-overlay" : ""}`}>

      {screen === "connection-error" && (
        <section className="goal-flow-card review-card" role="alert">
          <h1 className="simple-header">Couldn’t connect to LifeOS</h1>
          <p>{connectionError}</p>
          <p>Check that the backend is running, its database is configured, and VITE_API_BASE_URL points to it.</p>
          <div className="review-actions">
            <button className="review-note" type="button" onClick={() => setScreen("map")}>Back</button>
            <button className="wide-button" type="button" onClick={() => { setConnectionError(""); setScreen("loading"); }}>Try again</button>
          </div>
        </section>
      )}

      {screen === "map" && (
        <section className="goal-flow-card map-card">
          <h1>Your pathway starts here.</h1>
          <div className="map-copy">
            <p>LifeOS will use <strong>your goal, starting point and obstacles</strong> to build a <strong>personalised development pathway</strong>.</p>
            <p>Your pathway will include <strong>skills to develop</strong>, <strong>milestones</strong> to work towards and <strong>practical quests</strong> to complete.</p>
          </div>
          <h2 className="map-closer">Your change begins here</h2>
          <nav className="goal-flow-nav">
            <button type="button" className="text-button" onClick={() => setScreen("review")}>Back</button>
            <button type="button" className="pill-button" onClick={() => setScreen("loading")}>Enter LifeOS</button>
          </nav>
        </section>
      )}

      {screen === "loading" && (
        <section className="goal-flow-card loading-card" role="status" aria-live="polite">
          <div className="loading-card-content">
            <span className="loading-card-kicker">JUST A MOMENT</span>
            <h1>Getting your LifeOS ready</h1>
            <div className="loading-progress" aria-hidden="true"><span /></div>
            <p>Opening your space.</p>
          </div>
        </section>
      )}

      {screen === "answers" && currentPrompt && (
        <section className="goal-flow-card answer-card">
          <h1 className="simple-header">{currentPrompt.title}</h1>
          <div className="answer-content">
            <div className="answer-intro">
              <p className="answer-preview">
                <span className={`preview-text${answerStep === 0 ? " is-current" : " is-complete"}`}>
                  I will {answers.goal ? getGoalPhrase(answers.goal) : <u>[goal]</u>}.
                </span>
                <br />
                <span className={`preview-text${answerStep === 1 ? " is-current" : " is-complete"}`}>
                  Right now {answers.startingPoint
                    ? getStartingPointPhrase(answers.startingPoint)
                    : <>I <u className="starting-point-placeholder">[starting point]</u></>}.
                </span>
                {" "}
                <span className={`preview-text${answerStep === 2 ? " is-current" : " is-upcoming"}`}>
                  <span className="preview-prefix">I</span> {answers.obstacle ? getObstaclePhrase(answers.obstacle) : <u>[block holding you back]</u>}.
                </span>
              </p>
            </div>
            <label className="answer-question" htmlFor={`goal-answer-${currentPrompt.key}`}>{currentPrompt.question}</label>
            <p className="answer-instruction">Select from below or type your own</p>
            <div className="answer-options">
              {currentPrompt.options.map((option) => (
                <button
                  key={option}
                  className={`answer-option${answers[currentPrompt.key] === option ? " is-selected" : ""}`}
                  type="button"
                  onClick={() => updateAnswer(option)}
                >
                  {option}
                </button>
              ))}
            </div>
          </div>
          <div className="answer-dock">
            <div className="answer-entry-row">
              <textarea
                id={`goal-answer-${currentPrompt.key}`}
                aria-label={currentPrompt.question}
                value={answers[currentPrompt.key]}
                onChange={(event) => updateAnswer(event.target.value)}
                placeholder={currentPrompt.question}
                rows={3}
              />
              <nav className="answer-navigation" aria-label="Goal details">
                {answerStep === 0 && onReturnToIntroduction && (
                  <button type="button" className="round-nav-button" aria-label={creatingGoalFromHome ? "Cancel new goal" : "Back to introduction"} onClick={() => {
                    if (creatingGoalFromHome && previousHomeJourney.current) {
                      try { window.localStorage.setItem(ACTIVE_GOAL_ID_KEY, previousHomeJourney.current.id); } catch { /* Keep the original journey on screen if storage is unavailable. */ }
                      setAnswers(previousHomeJourney.current.answers);
                      previousHomeJourney.current = null;
                      setCreatingGoalFromHome(false);
                      setScreen("home");
                      return;
                    }
                    onReturnToIntroduction();
                  }}>‹</button>
                )}
                {answerStep > 0 && (
                  <button type="button" className="round-nav-button" aria-label="Previous question" onClick={() => setAnswerStep((step) => step - 1)}>‹</button>
                )}
                <button
                  type="button"
                  className="round-nav-button"
                  aria-label={answerStep === prompts.length - 1 ? "Review your goal" : "Next question"}
                  disabled={!answers[currentPrompt.key].trim()}
                  onClick={() => {
                    if (answerStep === prompts.length - 1) setScreen("review");
                    else setAnswerStep((step) => step + 1);
                  }}
                >
                  ›
                </button>
              </nav>
            </div>
          </div>
        </section>
      )}

      {screen === "review" && (
        <section className="goal-flow-card review-card">
          <h1 className="simple-header">YOUR GOAL:</h1>
          <p className="review-preview">
            <span>
              I will {getGoalPhrase(answers.goal)}.<br />
              Right now {getStartingPointPhrase(answers.startingPoint)}.<br />
              I {getObstaclePhrase(answers.obstacle)}.
            </span>
          </p>
          <div className="review-actions">
            <button className="review-note" type="button" onClick={() => { setAnswerStep(2); setScreen("answers"); }}>Edit goal</button>
                  <button className="wide-button" type="button" onClick={() => setScreen("map")}>Create my goal</button>
          </div>
        </section>
      )}
    </main>
  );
}

export default function App({ initialScreen = "answers", presentation = "fog", tutorialReady, onContinue, onReturnToIntroduction }: {
  initialScreen?: "answers";
  presentation?: "fog";
  tutorialReady?: boolean;
  onContinue?: () => void;
  onReturnToIntroduction?: () => void;
}) {
  return <GoalFlow initialScreen={initialScreen} presentation={presentation} tutorialReady={tutorialReady} onContinue={onContinue} onReturnToIntroduction={onReturnToIntroduction} />;
}
