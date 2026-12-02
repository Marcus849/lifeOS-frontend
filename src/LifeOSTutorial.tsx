import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import "./LifeOSTutorial.css";

type DemoKind = "mission-types" | "mission-form" | "completion";
type TutorialStep = {
  screen: "HOME" | "MISSIONS" | "RECORDS";
  target?: string;
  title: string;
  message: string;
  detail?: string;
  callout?: string;
  demo?: DemoKind;
  inlineTarget?: string;
};

const tutorialSteps: TutorialStep[] = [
  {
    screen: "HOME",
    title: "Welcome to LifeOS.",
    message: "Welcome to LifeOS! This is **your personal journey** towards becoming the person you want to be.",
    detail: "Let's take a quick look around and discover how everything works.",
  },
  {
    screen: "HOME",
    title: "Meet your AI guide.",
    callout: "ME!",
    message: "You don't have to figure out your entire journey alone!",
    detail: "Tell LifeOS who you want to become, and your AI guide will help turn that goal into personalised chapters and challenges. Each challenge is designed to help you move closer to the person you want to be. Your journey is yours, but you don't have to plan it all by yourself.",
  },
  {
    screen: "HOME",
    target: "home-goal",
    title: "Your direction.",
    message: "Everything starts with **a direction.**",
    detail: "This is the person you're working towards becoming. Your **overall goal** gives your journey purpose and helps guide the chapters ahead.",
  },
  {
    screen: "HOME",
    target: "home-challenge",
    title: "Your chapter challenge.",
    message: "Your journey is divided into **chapters**, each designed to help you grow.",
    detail: "Every chapter has its own challenge. **Press and hold the challenge card** when you're ready to begin.",
  },
  {
    screen: "MISSIONS",
    target: "missions-nav",
    title: "Turn intentions into action.",
    message: "**Missions are the actions** that help you make progress.",
    detail: "You can create your own missions, organise them and work towards completing them. This is where your daily efforts begin.",
  },
  {
    screen: "MISSIONS",
    title: "Three ways to make progress.",
    message: "LifeOS lets you organise your missions into **three types.**",
    demo: "mission-types",
    inlineTarget: "tutorial-mission-types",
  },
  {
    screen: "MISSIONS",
    title: "Create your own missions.",
    message: "Give your mission a **name**, add notes or a checklist, choose its **difficulty** and set a due date if you need one.",
    detail: "You can customise your missions to suit your own goals.",
    demo: "mission-form",
    inlineTarget: "tutorial-mission-form",
  },
  {
    screen: "MISSIONS",
    target: "mission-card",
    title: "Every action counts.",
    message: "When you've finished a mission, **press and hold it** to mark it as complete.",
    detail: "Every completed mission is another step forward in your journey.",
  },
  {
    screen: "HOME",
    title: "That's me speaking!",
    message: "Whenever you complete a quest, **I'll pop up with a little message!** That's my way of cheering you on and celebrating your progress.",
    detail: "So don't be confused about why the **speech bubble points into empty space** — there's **no character hiding off-screen!** I'll be here to celebrate your achievements along the way. You'll also **earn Sparks** as you complete challenges. Keep collecting them as you progress through your journey.",
    demo: "completion",
    inlineTarget: "tutorial-completion-bubble",
  },
  {
    screen: "RECORDS",
    target: "records-level",
    title: "Your progress, all in one place.",
    message: "Your **Records** page keeps track of your progress.",
    detail: "Here you can see your **level, Sparks, current chapter, completed quests** and development measurements. It's a place to see how far you've come.",
  },
  {
    screen: "RECORDS",
    target: "records-tabs",
    title: "Your story, your achievements.",
    message: "Your journey is about more than completing missions.",
    detail: "Use **Journey** to record important moments and milestones. Use **Evidence** to save reflections, memories and achievements. Over time, these records become a reminder of how far you've come.",
  },
];

export function tutorialScreenForStep(step: number): "HOME" | "MISSIONS" | "RECORDS" {
  return tutorialSteps[step - 1]?.screen ?? "HOME";
}

type Props = {
  step: number;
  theme: "dark";
  onBack: () => void;
  onNext: () => void;
  onSkip: () => void;
  onFinish: () => void;
};

type Spotlight = { x: number; y: number; width: number; height: number; radius: number };

function TutorialText({ text }: { text: string }) {
  return <>{text.split(/(\*\*.*?\*\*)/g).map((part, index) => part.startsWith("**") && part.endsWith("**")
    ? <strong key={index}>{part.slice(2, -2)}</strong>
    : part)}</>;
}

function TutorialDemo({ kind, inlineTarget }: { kind: DemoKind; inlineTarget?: string }) {
  if (kind === "mission-types") {
    return (
      <div className="lifeos-tutorial-demo lifeos-tutorial-demo--types" data-tutorial-demo={inlineTarget}>
        <div className="lifeos-tutorial-demo__type-list">
          <div><strong>Task</strong><span>Something you need to accomplish.</span></div>
          <div><strong>Habit</strong><span>Something you want to build through repetition.</span></div>
          <div><strong>Daily</strong><span>Something you want to do as part of your daily routine.</span></div>
        </div>
      </div>
    );
  }

  if (kind === "mission-form") {
    return (
      <div className="lifeos-tutorial-demo lifeos-tutorial-demo--form" data-tutorial-demo={inlineTarget} aria-label="Mission creation preview">
        <div className="lifeos-tutorial-demo__form-title">MISSION CREATION</div>
        <div className="lifeos-tutorial-demo__field"><span>MISSION TITLE</span><b>Plan a study session</b></div>
        <div className="lifeos-tutorial-demo__field"><span>NOTES &amp; CHECKLIST</span><b>Add details that help you begin</b></div>
        <div className="lifeos-tutorial-demo__field-row"><div className="lifeos-tutorial-demo__field"><span>DIFFICULTY</span><b>B</b></div><div className="lifeos-tutorial-demo__field"><span>DUE DATE</span><b>Choose a date</b></div></div>
      </div>
    );
  }

  return (
    <div className="lifeos-tutorial-demo lifeos-tutorial-demo--completion" aria-label="Preview of quest completion">
      <span className="lifeos-tutorial-demo__complete-title">Quest Completed!</span>
      <blockquote className="lifeos-tutorial-demo__speech" data-tutorial-demo={inlineTarget}>Your future self would be proud.</blockquote>
      <span className="lifeos-tutorial-demo__empty-space" aria-hidden="true" />
      <span className="lifeos-tutorial-demo__spark">✦ &nbsp;+10 Sparks</span>
      <span className="lifeos-tutorial-demo__continue">Continue</span>
    </div>
  );
}

export default function LifeOSTutorial({ step, theme, onBack, onNext, onSkip, onFinish }: Props) {
  const cardRef = useRef<HTMLElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const targetRef = useRef<HTMLElement | null>(null);
  const hasScrolledRef = useRef(false);
  const [spotlight, setSpotlight] = useState<Spotlight | null>(null);
  const [showScrollHint, setShowScrollHint] = useState(false);
  const [cardLayout, setCardLayout] = useState<{ top?: number; bottom: number; maxHeight: number; left: number; width: number }>({
    bottom: 14,
    maxHeight: 520,
    left: window.innerWidth / 2,
    width: Math.min(406, Math.max(0, window.innerWidth - 24)),
  });
  const [viewport, setViewport] = useState({ width: window.innerWidth, height: window.innerHeight });
  const cardStep = step >= 1 && step <= tutorialSteps.length ? tutorialSteps[step - 1] : null;
  const isWelcome = step === 1;
  const isConclusion = step === tutorialSteps.length + 1;
  const isInlineDemo = Boolean(cardStep?.inlineTarget);
  const label = cardStep?.title ?? "Your journey begins now.";

  useLayoutEffect(() => {
    const safeTopInset = Math.max(12, Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--tutorial-safe-top")) || 0);
    const safeBottomInset = 14 + (Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--tutorial-safe-bottom")) || 0);
    let raf = 0;
    let resizeObserver: ResizeObserver | null = null;

    const update = () => {
      const width = window.visualViewport?.width ?? window.innerWidth;
      const height = window.visualViewport?.height ?? window.innerHeight;
      const offsetTop = window.visualViewport?.offsetTop ?? 0;
      setViewport((current) => current.width === width && current.height === height ? current : { width, height });
      const frame = document.querySelector<HTMLElement>(
        ".home-redesign .home-frame, .missions-redesign .missions-frame, .records-shell .records-frame",
      ) ?? document.querySelector<HTMLElement>(".home-frame, .missions-frame, .records-frame");
      const frameBounds = frame?.getBoundingClientRect();
      const frameTop = frameBounds?.top ?? 0;
      const frameBottom = frameBounds?.bottom ?? height;
      const frameLeft = frameBounds?.left ?? 0;
      const frameWidth = frameBounds?.width ?? width;
      const frameHeight = Math.max(0, frameBottom - frameTop);
      const cardLeft = frameLeft + frameWidth / 2;
      const cardWidth = Math.max(0, Math.min(frameWidth - 24, width - 24));
      const safeTop = frameTop + safeTopInset;
      const safeBottom = height - frameBottom + safeBottomInset;
      const frameSafeBottom = frameBottom - safeBottomInset;
      const targetId = cardStep?.target;
      const target = targetId ? document.querySelector<HTMLElement>(`[data-tutorial-target="${targetId}"]`) : null;
      targetRef.current = target;

      if (target) {
        const bounds = target.getBoundingClientRect();
        if (bounds.top < safeTop || bounds.bottom > height - safeBottom) {
          target.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "nearest" });
        }
        const nextSpotlight = {
          x: Math.max(6, bounds.left - 8),
          y: Math.max(6, bounds.top - 8),
          width: Math.min(width - 12, bounds.width + 16),
          height: Math.min(height - 12, bounds.height + 16),
          radius: Math.min(20, Math.max(10, Number.parseFloat(getComputedStyle(target).borderRadius) || 12)),
        };
        setSpotlight((current) => current && current.x === nextSpotlight.x && current.y === nextSpotlight.y && current.width === nextSpotlight.width && current.height === nextSpotlight.height && current.radius === nextSpotlight.radius ? current : nextSpotlight);

        const cardHeight = cardRef.current?.getBoundingClientRect().height ?? Math.min(height * .44, 320);
        const gap = 14;
        const above = Math.max(0, bounds.top - safeTop - gap);
        const below = Math.max(0, frameSafeBottom - bounds.bottom - gap);
        const placeAbove = above >= cardHeight || above >= below;
        if (placeAbove) {
          const maxHeight = Math.min(cardHeight, above, height * .5);
          const layout = { top: Math.max(safeTop, bounds.top - gap - maxHeight) + offsetTop, bottom: 0, maxHeight, left: cardLeft, width: cardWidth };
          setCardLayout((current) => current.top === layout.top && current.maxHeight === layout.maxHeight && current.left === layout.left && current.width === layout.width ? current : layout);
        } else {
          const maxHeight = Math.min(cardHeight, below, height * .5);
          const layout = { top: bounds.bottom + gap + offsetTop, bottom: 0, maxHeight, left: cardLeft, width: cardWidth };
          setCardLayout((current) => current.top === layout.top && current.maxHeight === layout.maxHeight && current.left === layout.left && current.width === layout.width ? current : layout);
        }

        resizeObserver?.disconnect();
        resizeObserver = new ResizeObserver(() => scheduleUpdate());
        resizeObserver.observe(target);
      } else {
        targetRef.current = null;
        setSpotlight(null);
        const maxHeight = Math.min(height * .5, 390, Math.max(0, frameHeight - safeTopInset - safeBottomInset));
        const layout = { bottom: safeBottom, maxHeight, left: cardLeft, width: cardWidth };
        setCardLayout((current) => current.top === undefined && current.bottom === layout.bottom && current.maxHeight === layout.maxHeight && current.left === layout.left && current.width === layout.width ? current : layout);
        resizeObserver?.disconnect();
      }
    };

    const scheduleUpdate = () => {
      if (raf) cancelAnimationFrame(raf);
      raf = requestAnimationFrame(update);
    };

    scheduleUpdate();
    const observer = new MutationObserver(scheduleUpdate);
    observer.observe(document.body, { childList: true, subtree: true });
    const cardResizeObserver = new ResizeObserver(scheduleUpdate);
    if (cardRef.current) cardResizeObserver.observe(cardRef.current);
    const frameResizeObserver = new ResizeObserver(scheduleUpdate);
    const appFrame = document.querySelector<HTMLElement>(
      ".home-redesign .home-frame, .missions-redesign .missions-frame, .records-shell .records-frame",
    ) ?? document.querySelector<HTMLElement>(".home-frame, .missions-frame, .records-frame");
    if (appFrame) frameResizeObserver.observe(appFrame);
    window.addEventListener("resize", scheduleUpdate);
    window.addEventListener("scroll", scheduleUpdate, true);
    window.visualViewport?.addEventListener("resize", scheduleUpdate);
    window.visualViewport?.addEventListener("scroll", scheduleUpdate);
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      resizeObserver?.disconnect();
      cardResizeObserver.disconnect();
      frameResizeObserver.disconnect();
      window.removeEventListener("resize", scheduleUpdate);
      window.removeEventListener("scroll", scheduleUpdate, true);
      window.visualViewport?.removeEventListener("resize", scheduleUpdate);
      window.visualViewport?.removeEventListener("scroll", scheduleUpdate);
    };
  }, [cardStep?.target, step]);

  useEffect(() => {
    nextRef.current?.focus({ preventScroll: true });
  }, [step]);

  useEffect(() => {
    const scrollRegion = scrollRef.current;
    hasScrolledRef.current = false;
    setShowScrollHint(false);
    if (!scrollRegion) return;

    const timer = window.setTimeout(() => {
      if (!hasScrolledRef.current && scrollRegion.scrollHeight > scrollRegion.clientHeight + 8) {
        setShowScrollHint(true);
      }
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [step]);

  const handleTutorialScroll = () => {
    const scrollRegion = scrollRef.current;
    if (scrollRegion && scrollRegion.scrollTop > 8) {
      hasScrolledRef.current = true;
      setShowScrollHint(false);
    }
  };

  useEffect(() => {
    const preventBackgroundScroll = (event: WheelEvent | TouchEvent) => {
      if (cardRef.current?.contains(event.target as Node)) return;
      event.preventDefault();
    };
    document.addEventListener("wheel", preventBackgroundScroll, { passive: false });
    document.addEventListener("touchmove", preventBackgroundScroll, { passive: false });
    return () => {
      document.removeEventListener("wheel", preventBackgroundScroll);
      document.removeEventListener("touchmove", preventBackgroundScroll);
    };
  }, []);

  const handleKeys = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      onSkip();
    } else if (event.key === "ArrowRight" && step <= tutorialSteps.length) {
      event.preventDefault();
      onNext();
    } else if (event.key === "ArrowLeft" && step > 1) {
      event.preventDefault();
      onBack();
    } else if (event.key === "Tab") {
      const controls = cardRef.current?.querySelectorAll<HTMLElement>("button:not(:disabled)");
      if (!controls?.length) return;
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  };

  const finishLabel = isConclusion ? "Start my journey" : step === tutorialSteps.length ? "Finish tutorial" : step === 1 ? "Let's begin" : "Next";
  const handleNext = isConclusion ? onFinish : onNext;
  const progress = Math.min(step, tutorialSteps.length);
  const svgStyle: CSSProperties = { width: viewport.width, height: viewport.height };

  return createPortal(
    <div className={`lifeos-tutorial theme-${theme}${isWelcome ? " is-welcome" : ""}${isConclusion ? " is-conclusion" : ""}`} role="presentation" onKeyDown={handleKeys}>
      <svg className="lifeos-tutorial__shade" viewBox={`0 0 ${viewport.width} ${viewport.height}`} preserveAspectRatio="none" style={svgStyle} aria-hidden="true">
        <defs>
          <mask id="lifeos-tutorial-spotlight-mask" maskUnits="userSpaceOnUse" x="0" y="0" width={viewport.width} height={viewport.height}>
            <rect width={viewport.width} height={viewport.height} fill="white" />
            {spotlight && <rect x={spotlight.x} y={spotlight.y} width={spotlight.width} height={spotlight.height} rx={spotlight.radius} fill="black" />}
          </mask>
        </defs>
        <rect className="lifeos-tutorial__dim" width={viewport.width} height={viewport.height} mask="url(#lifeos-tutorial-spotlight-mask)" />
        {spotlight && <rect className="lifeos-tutorial__ring" x={spotlight.x} y={spotlight.y} width={spotlight.width} height={spotlight.height} rx={spotlight.radius} />}
      </svg>

      <section
        key={step}
        ref={cardRef}
        className={`lifeos-tutorial-card${isInlineDemo ? " has-inline-demo" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="lifeos-tutorial-title"
        style={{
          left: cardLayout.left,
          width: cardLayout.width,
          maxHeight: cardLayout.maxHeight,
          ...(cardLayout.top === undefined
            ? { bottom: cardLayout.bottom }
            : { top: cardLayout.top, bottom: "auto" }),
        }}
      >
        <div ref={scrollRef} className="lifeos-tutorial-card__scroll" onScroll={handleTutorialScroll}>
          {!isConclusion && (
            <div className="lifeos-tutorial-progress">
              <span>STEP {progress} OF {tutorialSteps.length}</span>
              <div className="lifeos-tutorial-progress__track" role="progressbar" aria-label="Tutorial progress" aria-valuemin={1} aria-valuemax={tutorialSteps.length} aria-valuenow={progress}>
                <span style={{ width: `${(progress / tutorialSteps.length) * 100}%` }} />
              </div>
            </div>
          )}
          <h2 id="lifeos-tutorial-title">{isConclusion ? "Your journey begins now." : label}</h2>
          {isConclusion ? (
            <div className="lifeos-tutorial-copy">
              <p><TutorialText text="That's everything you need to get started." /></p>
              <p><TutorialText text="Remember, LifeOS isn't about becoming perfect overnight. It's about making progress, **one action at a time.**" /></p>
              <p>Your story is yours to shape. Let's get started.</p>
            </div>
          ) : (
            <div className="lifeos-tutorial-copy">
              {cardStep?.callout && <strong className="lifeos-tutorial-callout">{cardStep.callout}</strong>}
              {cardStep?.message && <p><TutorialText text={cardStep.message} /></p>}
              {cardStep?.detail && <p><TutorialText text={cardStep.detail} /></p>}
            </div>
          )}
          {cardStep?.demo && <TutorialDemo kind={cardStep.demo} inlineTarget={cardStep.inlineTarget} />}
          {showScrollHint && <div className="lifeos-tutorial-scroll-hint" role="status" aria-live="polite"><span aria-hidden="true">↓ ↓</span><strong>Scroll down</strong><span aria-hidden="true">↓ ↓</span></div>}
        </div>
        <footer className="lifeos-tutorial-actions">
          <div className="lifeos-tutorial-actions__row">
            <button className="lifeos-tutorial-back" type="button" onClick={onBack} disabled={step === 1}>Back</button>
            <button ref={nextRef} className="lifeos-tutorial-next" type="button" onClick={handleNext}>{finishLabel}<span aria-hidden="true">→</span></button>
          </div>
          {!isConclusion && <button className="lifeos-tutorial-skip" type="button" onClick={onSkip}>Skip tutorial</button>}
        </footer>
      </section>
    </div>,
    document.body,
  );
}
