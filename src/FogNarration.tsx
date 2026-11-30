import { useEffect, useRef, useState } from "react";
import "./FogNarration.css";

const passages = [
  [
    "You know where you want to be.",
    "You can picture it, can't you?",
    "The person you want to become. The life you wish you were living.",
  ],
  ["But knowing where you want to go and knowing how to get there are two very different things."],
  [
    "Maybe you've tried to get started before.",
    "Made plans. Promised yourself you'd do things differently this time.",
    "And then, somehow, life got in the way. Or you lost momentum. Or you just didn't know what to do next.",
  ],
  [
    "And now you're here.",
    "You still want those things. That hasn't changed.",
    "You just don't know if what you're doing is actually getting you any closer.",
  ],
  [
    "That's the frustrating part, isn't it?",
    "You can be trying, doing your best, even making progress...",
    "and still feel completely lost.",
  ],
  [
    "So you keep going.",
    "Another day. Another plan. Another 'I'll start tomorrow.'",
    "Hoping that, eventually, something will click.",
  ],
  [
    "But what if you don't need to try harder?",
    "What if you just need a way to see where you are, figure out what matters next, and find your way forward?",
  ],
  [
    "You don't have to figure everything out right now.",
    "You just need somewhere to begin.",
  ],
];

type ActivePassage = {
  paragraphs: string[];
  visibleSentences: number;
  fading: boolean;
};

function splitSentences(paragraph: string) {
  return paragraph.match(/[^.!?]+(?:\.{3}|[.!?]+(?=\s|$)|$)/g) ?? [paragraph];
}

export default function FogNarration({ onComplete }: { onComplete: () => void }) {
  const [active, setActive] = useState<ActivePassage | null>(null);
  const [skipAvailable, setSkipAvailable] = useState(false);
  const [skipping, setSkipping] = useState(false);
  const [finished, setFinished] = useState(false);
  const completed = useRef(false);
  const skipRequested = useRef(false);

  const finishCutscene = () => {
    if (completed.current) return;
    completed.current = true;
    setFinished(true);
    onComplete();
  };

  const skipCutscene = () => {
    if (!skipAvailable || completed.current || skipRequested.current) return;
    skipRequested.current = true;
    setSkipping(true);
    setActive((current) => current ? { ...current, fading: true } : null);

    const fadeDuration = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 180 : 900;
    window.setTimeout(() => {
      setActive(null);
      finishCutscene();
    }, fadeDuration);
  };

  useEffect(() => {
    const timer = window.setTimeout(() => setSkipAvailable(true), 5000);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    let cancelled = false;
    let timer: number | null = null;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const sentenceInterval = reduceMotion ? 360 : 1120;
    const fadeDuration = reduceMotion ? 180 : 900;

    const schedule = (callback: () => void, delay: number) => {
      timer = window.setTimeout(() => {
        timer = null;
        if (!cancelled && !skipRequested.current) callback();
      }, delay);
    };

    const startPassage = (passageIndex: number) => {
      if (cancelled) return;
      const paragraphs = passages[passageIndex];
      const sentenceCount = paragraphs.reduce((total, paragraph) => total + splitSentences(paragraph).length, 0);
      let revealed = 0;
      setActive({ paragraphs, visibleSentences: 0, fading: false });

      const revealNext = () => {
        if (cancelled) return;
        revealed += 1;
        setActive({ paragraphs, visibleSentences: revealed, fading: false });
        if (revealed < sentenceCount) {
          schedule(revealNext, sentenceInterval);
          return;
        }

        schedule(() => {
          setActive({ paragraphs, visibleSentences: revealed, fading: true });
          schedule(() => {
            setActive(null);
            if (passageIndex < passages.length - 1) {
              schedule(() => startPassage(passageIndex + 1), reduceMotion ? 350 : 750);
            } else {
              schedule(finishCutscene, 2000);
            }
          }, fadeDuration);
        }, passageIndex === passages.length - 1 ? (reduceMotion ? 2400 : 4000) : (reduceMotion ? 1700 : 2500));
      };

      // Let the hidden passage commit before revealing the first word so it can fade in too.
      schedule(revealNext, reduceMotion ? 16 : 80);
    };

    schedule(() => startPassage(0), reduceMotion ? 900 : 1800);
    return () => {
      cancelled = true;
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [onComplete]);

  let sentenceIndex = 0;
  return (
    <>
      {active && (
        <div className={`fog-narration${active.fading ? " is-fading" : ""}`}>
          <div className="fog-narration__passage">
            {active.paragraphs.map((paragraph, paragraphIndex) => (
              <p key={`${paragraphIndex}-${paragraph}`}>
                {splitSentences(paragraph).map((sentence) => {
                  const visible = sentenceIndex < active.visibleSentences;
                  sentenceIndex += 1;
                  return <span className={visible ? "is-visible" : ""} key={`${sentenceIndex}-${sentence}`}>{sentence}</span>;
                })}
              </p>
            ))}
          </div>
        </div>
      )}
      {!finished && (
        <div className="fog-cutscene-controls">
          <svg className="fog-cutscene-progress" viewBox="0 0 36 36" aria-hidden="true">
            <circle className="fog-cutscene-progress__track" cx="18" cy="18" r="15.5" pathLength="100" />
            <circle className="fog-cutscene-progress__fill" cx="18" cy="18" r="15.5" pathLength="100" />
          </svg>
          <button
          className={`fog-cutscene-skip${skipAvailable && !skipping ? " is-available" : ""}`}
            type="button"
          disabled={!skipAvailable || skipping}
          onClick={skipCutscene}
          >
            Skip cutscene
          </button>
        </div>
      )}
    </>
  );
}
