import { useEffect, useRef, useState } from "react";
import HomeScreen from "./HomeScreen";
import { ACTIVE_GOAL_ID_KEY, GOAL_SETUP_IN_PROGRESS_KEY, type ArchivedGoal, type GoalAnswers } from "./goal-journeys";
import { checkBackendHealth, completeGoogleSignIn, createBackendGoal, usesLoopbackBackendFromHttps } from "./lifeos-api";
import { tabStorage } from "./tab-storage";
import "./welcome.css";

function BackendConnectionBadge() {
  const [connected, setConnected] = useState<boolean | null>(null);
  const [permissionNeeded, setPermissionNeeded] = useState(usesLoopbackBackendFromHttps);
  const [connecting, setConnecting] = useState(false);
  const refreshPermissionState = async () => {
    if (!usesLoopbackBackendFromHttps) return;
    try {
      const permission = await navigator.permissions.query({ name: "loopback-network" as PermissionName });
      setPermissionNeeded(permission.state !== "granted");
    } catch {
      setPermissionNeeded(true);
    }
  };

  useEffect(() => {
    let active = true;
    const check = async () => {
      try {
        const result = await checkBackendHealth();
        if (active) setConnected(result);
      } catch {
        if (active) setConnected(false);
      }
    };

    if (usesLoopbackBackendFromHttps) {
      // On Netlify, check permission state first. Never trigger the browser's
      // localhost permission prompt from a background page-load request.
      void navigator.permissions.query({ name: "loopback-network" as PermissionName })
        .then((permission) => {
          if (!active) return;
          setPermissionNeeded(permission.state !== "granted");
          if (permission.state === "granted") void check();
        })
        .catch(() => {
          if (active) setPermissionNeeded(true);
        });
      return () => { active = false; };
    }

    void check();
    const timer = window.setInterval(() => { void check(); }, 5000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (!usesLoopbackBackendFromHttps || permissionNeeded || connected !== true) return;
    let active = true;
    const timer = window.setInterval(() => {
      void checkBackendHealth().then(
        (result) => { if (active) setConnected(result); },
        () => { if (active) setConnected(false); },
      );
    }, 5000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [connected, permissionNeeded]);

  const connect = async () => {
    setConnecting(true);
    try {
      const result = await checkBackendHealth();
      setConnected(result);
      if (result) setPermissionNeeded(false);
      else await refreshPermissionState();
    } catch {
      setConnected(false);
      await refreshPermissionState();
    } finally {
      setConnecting(false);
    }
  };

  const label = usesLoopbackBackendFromHttps && permissionNeeded
    ? "Backend access needed"
    : connected === null ? "Checking backend" : connected ? "Backend connected" : "Backend offline";
  const color = connected === null ? "#d8b84c" : connected ? "#45d483" : "#ee6b6b";
  const badgeStyle = {
    position: "fixed" as const,
    top: 12,
    right: 12,
    zIndex: 10000,
    display: "flex",
    alignItems: "center",
    gap: 8,
    padding: "8px 12px",
    border: `1px solid ${color}`,
    borderRadius: 999,
    background: "rgba(5, 15, 30, 0.94)",
    color: "#f3f7fb",
    font: "600 12px/1 system-ui, sans-serif",
    boxShadow: "0 4px 18px rgba(0,0,0,.28)",
  };

  return (
    <div role="status" aria-live="polite" style={badgeStyle}>
      <span
        aria-hidden="true"
        style={{ width: 8, height: 8, borderRadius: 50, background: color, boxShadow: `0 0 8px ${color}` }}
      />
      {label}
      {usesLoopbackBackendFromHttps && (permissionNeeded || connected === false) && (
        <button type="button" title="If Chrome asks, allow access and choose Remember my choice so Google can return to this backend." disabled={connecting} onClick={() => void connect()} style={{ color: "inherit", background: "transparent", border: 0, padding: 0, font: "inherit", textDecoration: "underline", cursor: "pointer" }}>
          {connecting ? "Checking..." : permissionNeeded ? "Connect" : "Retry"}
        </button>
      )}
    </div>
  );
}
type Answers = {
  goal: string;
  startingPoint: string;
  obstacle: string;
};

function GoogleOAuthCallback() {
  const [message, setMessage] = useState("Verifying your Google account...");
  const [error, setError] = useState("");
  const [code, setCode] = useState("");
  const [state, setState] = useState("");
  const [busy, setBusy] = useState(false);
  const [canRetry, setCanRetry] = useState(false);
  const hasRun = useRef(false);

  const finishSignIn = async (authCode = code, authState = state) => {
    if (!authCode || !authState || busy) return;
    setBusy(true);
    setError("");
    setCanRetry(false);
    try {
      await completeGoogleSignIn(authCode, authState);
      setMessage("Account connected. Returning to LifeOS...");
      window.history.replaceState({}, "", "/");
      window.location.replace("/");
    } catch (reason) {
      setError(reason instanceof TypeError && usesLoopbackBackendFromHttps
        ? "LifeOS could not reach its local backend. Make sure it is running, allow this site to access your device, then retry."
        : reason instanceof Error ? reason.message : "Google sign-in could not be completed.");
      // A fetch-level failure can happen before the backend receives this code.
      setCanRetry(reason instanceof TypeError);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const returnedCode = params.get("code");
    const returnedState = params.get("state");
    const providerError = params.get("error");
    if (providerError) {
      setError(providerError === "access_denied" ? "Google sign-in was cancelled." : `Google sign-in failed: ${providerError}`);
      return;
    }
    if (!returnedCode || !returnedState) {
      setError("Google did not return a complete sign-in response.");
      return;
    }
    setCode(returnedCode);
    setState(returnedState);
    if (hasRun.current) return;
    hasRun.current = true;
    void finishSignIn(returnedCode, returnedState);
  }, []);

  return (
    <main className="google-callback-screen" role={error ? "alert" : "status"}>
      <section className="google-callback-card">
        <span className="google-callback-mark" aria-hidden="true">G</span>
        <h1>{error ? "Sign-in needs another try" : "Connecting your account"}</h1>
        <p>{error || message}</p>
        {error && canRetry && <button type="button" disabled={busy} onClick={() => void finishSignIn()}>{busy ? "Connecting..." : "Retry connection"}</button>}
        {error && <button type="button" onClick={() => { window.sessionStorage.removeItem("lifeos-google-oauth-state"); window.location.replace("/"); }}>Return to LifeOS</button>}
      </section>
    </main>
  );
}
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

function GoalFlow({ initialScreen, initialAnswers, presentation, tutorialReady, onContinue, onReturnToIntroduction }: {
  initialScreen: "answers" | "home";
  initialAnswers?: GoalAnswers;
  presentation: "fog";
  tutorialReady?: boolean;
  onContinue?: (result: { answers: GoalAnswers; goalId: string }) => void;
  onReturnToIntroduction?: () => void;
}) {
  const shellRef = useRef<HTMLElement>(null);
  const [screen, setScreen] = useState<"map" | "answers" | "review" | "loading" | "connection-error" | "home">(initialScreen);
  const [answerStep, setAnswerStep] = useState(0);
  const [answers, setAnswers] = useState<Answers>(initialAnswers ?? { goal: "", startingPoint: "", obstacle: "" });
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
    }).then((goalId) => {
      if (cancelled) return;
      setCreatingGoalFromHome(false);
      previousHomeJourney.current = null;
      setScreen("home");
      onContinue?.({ answers, goalId });
    }).catch((error: unknown) => {
      if (cancelled) return;
      setConnectionError(error instanceof Error ? error.message : "Could not connect to the LifeOS backend.");
      setScreen("connection-error");
    });
    return () => { cancelled = true; };
  }, [screen, answers, onContinue]);

  if (screen === "home") return (
    <>
      <BackendConnectionBadge />
      <HomeScreen
        key={homeInstance}
        answers={answerHome}
        tutorialReady={tutorialReady ?? false}
        onStartNewGoal={(previousGoalId) => {
          try { tabStorage.setItem(GOAL_SETUP_IN_PROGRESS_KEY, "true"); } catch { /* Keep new goal setup available for this session. */ }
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
      />
    </>
  );

  return (
    <>
    <BackendConnectionBadge />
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
                      try { tabStorage.setItem(ACTIVE_GOAL_ID_KEY, previousHomeJourney.current.id); } catch { /* Keep the original journey on screen if storage is unavailable. */ }
                      setAnswers(previousHomeJourney.current.answers);
                      previousHomeJourney.current = null;
                      setCreatingGoalFromHome(false);
                      try { tabStorage.removeItem(GOAL_SETUP_IN_PROGRESS_KEY); } catch { /* The existing goal remains active for this session. */ }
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
    </>
  );
}

export default function App({ initialScreen = "answers", initialAnswers, presentation = "fog", tutorialReady, onContinue, onReturnToIntroduction }: {
  initialScreen?: "answers" | "home";
  initialAnswers?: GoalAnswers;
  presentation?: "fog";
  tutorialReady?: boolean;
  onContinue?: (result: { answers: GoalAnswers; goalId: string }) => void;
  onReturnToIntroduction?: () => void;
}) {
  if (window.location.pathname === "/auth/google/callback") return <GoogleOAuthCallback />;
  return <GoalFlow initialScreen={initialScreen} initialAnswers={initialAnswers} presentation={presentation} tutorialReady={tutorialReady} onContinue={onContinue} onReturnToIntroduction={onReturnToIntroduction} />;
}
