import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { createPortal } from "react-dom";
import ProgressScreen, { type QuestCompletion } from "./ProgressScreen";
import LifeOSTutorial, { tutorialScreenForStep } from "./LifeOSTutorial";
import { ACTIVE_GOAL_ANSWERS_KEY, ACTIVE_GOAL_ID_KEY, GOAL_SETUP_IN_PROGRESS_KEY, INTRO_COMPLETE_KEY, archiveGoalAndActivate, clearArchivedGoalIndex, createGoalId, loadArchivedGoals, type ArchivedGoal } from "./goal-journeys";
import { completeBackendMainQuest, completeBackendMission, createBackendUserMission, deleteBackendAccount, deleteBackendUserMission, getBackendAccountStatus, getBackendQuestProgress, getBackendSparkBalance, getBackendUserMissions, prepareGoogleSignIn, setBackendUserMissionCompletion, signInWithEmailPassword, updateBackendPassword, updateBackendUserMission, type BackendUserMission } from "./lifeos-api";

// ─── Types ────────────────────────────────────────────────────────────────────

interface Answers {
  [key: number]: string | string[] | number;
}

interface Props {
  answers: Answers;
  tutorialReady?: boolean;
  onStartNewGoal?: (previousGoalId: string) => void;
  onRestoreGoal?: (goal: ArchivedGoal) => void;
}

const QUEST_TRACE_DURATION_MS = 1400;

interface QuestTraceRadius {
  x: number;
  y: number;
}

interface QuestTraceGeometry {
  width: number;
  height: number;
  borderTop: number;
  borderLeft: number;
  radii: {
    topLeft: QuestTraceRadius;
    topRight: QuestTraceRadius;
    bottomRight: QuestTraceRadius;
    bottomLeft: QuestTraceRadius;
  };
}

function parseCornerRadius(value: string, width: number, height: number): QuestTraceRadius {
  const [horizontal, vertical = horizontal] = value.trim().split(/\s+/);
  const toPixels = (component: string, size: number) => {
    const number = Number.parseFloat(component);
    return component.endsWith("%") ? number * size / 100 : number;
  };
  return {
    x: toPixels(horizontal, width),
    y: toPixels(vertical, height),
  };
}

function getQuestTracePath(geometry: QuestTraceGeometry) {
  const { width, height, radii } = geometry;
  return `M ${radii.topLeft.x} 0 H ${width - radii.topRight.x} A ${radii.topRight.x} ${radii.topRight.y} 0 0 1 ${width} ${radii.topRight.y} V ${height - radii.bottomRight.y} A ${radii.bottomRight.x} ${radii.bottomRight.y} 0 0 1 ${width - radii.bottomRight.x} ${height} H ${radii.bottomLeft.x} A ${radii.bottomLeft.x} ${radii.bottomLeft.y} 0 0 1 0 ${height - radii.bottomLeft.y} V ${radii.topLeft.y} A ${radii.topLeft.x} ${radii.topLeft.y} 0 0 1 ${radii.topLeft.x} 0 Z`;
}

function applyQuestTraceGeometry(svg: SVGSVGElement, path: SVGPathElement, geometry: QuestTraceGeometry) {
  svg.setAttribute("viewBox", `0 0 ${geometry.width} ${geometry.height}`);
  svg.style.inset = "auto";
  svg.style.left = `${-geometry.borderLeft / 2}px`;
  svg.style.top = `${-geometry.borderTop / 2}px`;
  svg.style.width = `${geometry.width}px`;
  svg.style.height = `${geometry.height}px`;
  path.setAttribute("d", getQuestTracePath(geometry));
}

function measureQuestTraceGeometry(element: HTMLElement): QuestTraceGeometry | null {
  const styles = window.getComputedStyle(element);
  const borders = {
    top: Number.parseFloat(styles.borderTopWidth),
    right: Number.parseFloat(styles.borderRightWidth),
    bottom: Number.parseFloat(styles.borderBottomWidth),
    left: Number.parseFloat(styles.borderLeftWidth),
  };
  if (!Object.values(borders).every(Number.isFinite)) return null;

  const cssWidth = Number.parseFloat(styles.width);
  const cssHeight = Number.parseFloat(styles.height);
  const paddingWidth = Number.parseFloat(styles.paddingLeft) + Number.parseFloat(styles.paddingRight);
  const paddingHeight = Number.parseFloat(styles.paddingTop) + Number.parseFloat(styles.paddingBottom);
  if (![cssWidth, cssHeight, paddingWidth, paddingHeight].every(Number.isFinite)) return null;

  const borderBoxWidth = cssWidth + (styles.boxSizing === "border-box" ? 0 : paddingWidth + borders.left + borders.right);
  const borderBoxHeight = cssHeight + (styles.boxSizing === "border-box" ? 0 : paddingHeight + borders.top + borders.bottom);
  const width = borderBoxWidth - (borders.left + borders.right) / 2;
  const height = borderBoxHeight - (borders.top + borders.bottom) / 2;
  if (width <= 0 || height <= 0) return null;

  const outerRadii = {
    topLeft: parseCornerRadius(styles.borderTopLeftRadius, borderBoxWidth, borderBoxHeight),
    topRight: parseCornerRadius(styles.borderTopRightRadius, borderBoxWidth, borderBoxHeight),
    bottomRight: parseCornerRadius(styles.borderBottomRightRadius, borderBoxWidth, borderBoxHeight),
    bottomLeft: parseCornerRadius(styles.borderBottomLeftRadius, borderBoxWidth, borderBoxHeight),
  };
  if (!Object.values(outerRadii).every(({ x, y }) => Number.isFinite(x) && Number.isFinite(y))) return null;

  const radii = {
    topLeft: {
      x: Math.max(0, outerRadii.topLeft.x - borders.left / 2),
      y: Math.max(0, outerRadii.topLeft.y - borders.top / 2),
    },
    topRight: {
      x: Math.max(0, outerRadii.topRight.x - borders.right / 2),
      y: Math.max(0, outerRadii.topRight.y - borders.top / 2),
    },
    bottomRight: {
      x: Math.max(0, outerRadii.bottomRight.x - borders.right / 2),
      y: Math.max(0, outerRadii.bottomRight.y - borders.bottom / 2),
    },
    bottomLeft: {
      x: Math.max(0, outerRadii.bottomLeft.x - borders.left / 2),
      y: Math.max(0, outerRadii.bottomLeft.y - borders.bottom / 2),
    },
  };
  const radiusScale = Math.min(
    1,
    width / Math.max(width, radii.topLeft.x + radii.topRight.x),
    width / Math.max(width, radii.bottomLeft.x + radii.bottomRight.x),
    height / Math.max(height, radii.topLeft.y + radii.bottomLeft.y),
    height / Math.max(height, radii.topRight.y + radii.bottomRight.y),
  );
  Object.values(radii).forEach((radius) => {
    radius.x *= radiusScale;
    radius.y *= radiusScale;
  });

  return {
    width,
    height,
    borderTop: borders.top,
    borderLeft: borders.left,
    radii,
  };
}

function setQuestTraceProgress(path: SVGPathElement, dot: SVGCircleElement, progress: number) {
  const length = path.getTotalLength();
  path.style.strokeDasharray = `${length} ${length}`;
  path.style.strokeDashoffset = String(length * (1 - progress));
  const point = path.getPointAtLength(length * progress);
  dot.setAttribute("cx", String(point.x));
  dot.setAttribute("cy", String(point.y));
  return length;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function HudCorners({ bright = false, size = 16 }: { bright?: boolean; size?: number }) {
  const c = bright ? "var(--accent, #00c8ff)" : "var(--frame-border, #0d5a80)";
  const s = size;
  return (
    <>
      <span style={{ position: "absolute", top: -1, left: -1, width: s, height: s, borderTop: `2px solid ${c}`, borderLeft: `2px solid ${c}`, zIndex: 3 }} />
      <span style={{ position: "absolute", top: -1, right: -1, width: s, height: s, borderTop: `2px solid ${c}`, borderRight: `2px solid ${c}`, zIndex: 3 }} />
      <span style={{ position: "absolute", bottom: -1, left: -1, width: s, height: s, borderBottom: `2px solid ${c}`, borderLeft: `2px solid ${c}`, zIndex: 3 }} />
      <span style={{ position: "absolute", bottom: -1, right: -1, width: s, height: s, borderBottom: `2px solid ${c}`, borderRight: `2px solid ${c}`, zIndex: 3 }} />
    </>
  );
}

type QuestStep = { title: string; focusLabel: string; focus: string; reason: string };

function getQuestAnswer(value: Answers[number] | undefined, fallback: string) {
  const text = typeof value === "string" ? value.trim() : "";
  return text.length >= 3 ? text : fallback;
}

function getQuestData(answers: Answers) {
  const goal = getQuestAnswer(answers[1], "a goal that matters to you")
    .replace(/^I will\s+/i, "")
    .replace(/[.!?]+$/, "");
  const obstacle = getQuestAnswer(answers[8] || answers[2] || answers[6], "the main obstacle you're facing");
  const context = getQuestAnswer(answers[12] || answers[3], "the time and energy you can realistically give");
  const isBusinessGoal = /\b(business|startup|company|customers?)\b/i.test(goal);

  return {
    title: goal,
    chapter: "Find the Opportunity",
    nodes: [
      {
        title: isBusinessGoal ? "Talk to 3 potential customers" : "Define your direction",
        focusLabel: isBusinessGoal ? "YOUR FIRST CONVERSATIONS" : "YOUR DIRECTION",
        focus: isBusinessGoal ? "Ask three people who might use your idea what they need most." : goal,
        reason: isBusinessGoal
          ? "Real conversations help you discover what people need before you invest in building a solution."
          : "A clear destination gives your journey direction.",
      },
      { title: "Name the friction", focusLabel: "WHAT'S IN THE WAY", focus: obstacle, reason: "Understanding the obstacle helps you choose a useful response." },
      { title: "Make a plan that fits", focusLabel: "YOUR REAL-LIFE RHYTHM", focus: context, reason: "A plan shaped around real life is easier to return to." },
      { title: "Take one practical step", focusLabel: "YOUR NEXT MOVE", focus: "Choose one small action you can complete today.", reason: "Small actions turn intention into momentum." },
      { title: "Notice what changed", focusLabel: "WHAT YOU LEARNED", focus: "What felt easier, harder, or different than you expected?", reason: "Noticing what happened helps you build on what works." },
      { title: "Choose what comes next", focusLabel: "YOUR NEXT DIRECTION", focus: `Use what you learned to move toward ${goal}.`, reason: "Progress gives you better information for the next step." },
    ] satisfies QuestStep[],
  };
}

// ─── Quest Node ───────────────────────────────────────────────────────────────

type NodeState = "done" | "current" | "locked";

function QuestNode({
  label,
  state,
  offsetX = 0,
  index,
  onClick,
}: {
  label: string;
  state: NodeState;
  offsetX?: number;
  index: number;
  onClick?: () => void;
}) {
  const isDone = state === "done";
  const isCurrent = state === "current";
  const isLocked = state === "locked";

  const borderColor = isDone ? "var(--accent, #00c8ff)" : isCurrent ? "var(--accent-strong, #00e5ff)" : "var(--node-border, #1a3a55)";
  const bgColor = isDone ? "var(--node-done-bg, rgba(0,200,255,0.08))" : isCurrent ? "var(--node-current-bg, rgba(0,200,255,0.16))" : "var(--node-locked-bg, rgba(10,20,35,0.8))";
  const glowColor = isDone ? "0 0 20px rgba(0,200,255,0.5), 0 0 40px rgba(0,200,255,0.2)" : isCurrent ? "0 0 12px #00e5ff, 0 0 28px rgba(0,200,255,0.85), 0 0 52px rgba(0,150,255,0.45)" : "none";
  const size = isDone ? 54 : isCurrent ? 52 : 48;

  return (
    <div onClick={onClick} style={{ display: "flex", flexDirection: "column", alignItems: "center", transform: `translateX(${offsetX}px)`, position: "relative", cursor: onClick ? "pointer" : "default" }}>
      <div style={{
        width: size,
        height: size,
        borderRadius: "50%",
        border: `2px ${isDone ? "solid" : isLocked ? "dashed" : "dashed"} ${borderColor}`,
        background: bgColor,
        boxShadow: glowColor,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        position: "relative",
        transition: "all 0.3s",
      }}>
        {isDone && (
          <span style={{ color: "var(--accent, #00c8ff)", fontSize: "1.2rem", textShadow: "0 0 8px var(--accent, #00c8ff)" }}>✓</span>
        )}
        {!isDone && <span className={isCurrent ? "pulse-neon" : ""} style={{ color: isCurrent ? "var(--primary-text, #d9fbff)" : "var(--muted-text, #1a4a66)", fontSize: "0.7rem", fontFamily: "var(--font-mono)", textShadow: isCurrent ? "0 0 8px var(--accent-strong, #00e5ff)" : "none" }}>{index + 1}</span>}
      </div>
      <div style={{
        marginTop: 5,
        fontFamily: "var(--font-mono)",
        fontSize: "0.42rem",
        color: isDone ? "var(--muted-text, #4a9ab5)" : isCurrent ? "var(--muted-text, #4a7a99)" : "var(--node-border, #1a3a55)",
        letterSpacing: "0.06em",
        textAlign: "center",
        maxWidth: 78,
        lineHeight: 1.2,
      }}>
        {label}
      </div>
    </div>
  );
}

// ─── Dashed Connector ─────────────────────────────────────────────────────────

function Connector({ fromX, toX, done }: { fromX: number; toX: number; done: boolean }) {
  const dx = toX - fromX;
  const dy = 80; // vertical distance between nodes
  const len = Math.sqrt(dx * dx + dy * dy);
  const angle = Math.atan2(dy, dx) * (180 / Math.PI);

  return (
    <div style={{
      position: "absolute",
      width: len,
      height: 0,
      borderTop: `2px dashed ${done ? "var(--connector-done, rgba(0,200,255,0.4))" : "var(--connector, rgba(13,90,128,0.5))"}`,
      transformOrigin: "0 0",
      transform: `rotate(${angle}deg)`,
      left: "50%",
      marginLeft: fromX,
      top: 28,
      pointerEvents: "none",
    }} />
  );
}

// ─── Bottom Nav ───────────────────────────────────────────────────────────────

const NAV_ITEMS = [
  { label: "MISSIONS", destination: "MISSIONS" },
  { label: "HOME", destination: "HOME" },
  { label: "RECORDS", destination: "RECORDS" },
];

type Theme = "dark";

type ViewTransitionDocument = Document & {
  startViewTransition?: (update: () => void) => unknown;
};

function NavIcon({ destination }: { destination: string }) {
  const shared = { fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  if (destination === "MISSIONS") {
    return <svg viewBox="0 0 24 24" {...shared}><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="5.4" /><circle cx="12" cy="12" r="2.2" /></svg>;
  }
  if (destination === "HOME") {
    return <svg viewBox="0 0 24 24" {...shared}><path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z" /><path d="M9 21v-8h6v8" /></svg>;
  }
  return (
    <svg viewBox="0 0 24 24" {...shared}><path d="M5 2h14v20H5a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z" /><path d="M3 17h16" /></svg>
  );
}
function BottomNav({ active, onSelect, theme = "dark" }: { active: string; onSelect: (label: string) => void; theme?: Theme }) {
  return (
    <nav className={`bottom-nav theme-${theme}`} aria-label="Main navigation" style={{
      display: "flex",
      borderTop: "1px solid var(--nav-border, #0d3a5c)",
      background: "var(--nav-bg, #050f1e)",
      position: "relative",
    }}>
      {/* Top edge glow line */}
      <div style={{ position: "absolute", top: 0, left: 0, right: 0, height: 1, background: "linear-gradient(90deg, transparent, #00c8ff, transparent)", opacity: 0.4 }} />

      {NAV_ITEMS.map((item) => {
        const isActive = item.destination === active;
        return (
          <button
            key={item.destination}
            type="button"
            data-tutorial-target={item.destination === "MISSIONS" ? "missions-nav" : undefined}
            aria-current={isActive ? "page" : undefined}
            onClick={() => onSelect(item.destination)}
            style={{
              flex: 1,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              padding: "0.6rem 0.25rem",
              background: "transparent",
              border: "none",
              cursor: "pointer",
              position: "relative",
              gap: 3,
            }}
          >
            <span className="nav-icon" aria-hidden="true"><NavIcon destination={item.destination} /></span>
            <span className="nav-label" style={{
              fontFamily: "var(--font-mono)",
              fontSize: "0.5rem",
              letterSpacing: "0.08em",
              color: isActive ? "var(--nav-active-color, #00c8ff)" : "var(--nav-muted-color, #1a4a66)",
              position: "relative",
              textShadow: isActive ? "var(--nav-active-text-shadow, 0 0 8px rgba(0,200,255,0.5))" : "none",
            }}>
              {item.label}
            </span>
            <span className="nav-indicator" aria-hidden="true" />
          </button>
        );
      })}
    </nav>
  );
}

type SparkPiece = { id: number; value: number; scatterX: number; scatterY: number };
type SparkReward = { id: number; pieces: SparkPiece[]; total: number; origin: { x: number; y: number }; staggerMs: number; finale?: boolean };
const SPARK_FLIGHT_MS = 1400;
const SPARK_STAGGER_MS = 60;
// Leave room for browser scheduling and rendering so the displayed total lands
// comfortably within the requested two-second window.
const SPARK_COUNT_UP_DURATION_MS = 1000;
const SPARK_REWARD_HOLD_MS = 2000;
const QUEST_COMPLETION_COMMENTS = [
  "You have earned this moment.",
  "The impossible just became possible.",
  "A new milestone has been reached.",
  "Your journey moves forward.",
  "The path ahead is yours.",
  "Another victory carved into your story.",
  "This is what progress looks like.",
  "You're becoming someone you once dreamed of being.",
  "Every action is shaping who you become.",
  "You didn't just complete a quest. You built a better version of yourself.",
  "Your future self would be proud.",
  "Small actions. Extraordinary transformation.",
  "You're proving to yourself what you're capable of.",
  "The person you're becoming is built by moments like this.",
  "You are no longer just imagining it. You're doing it.",
  "Growth doesn't happen by accident. You made it happen.",
  "Your actions are speaking louder than your intentions.",
  "That's how legends are made.",
  "Keep that momentum.",
  "You showed up. That's what matters.",
  "Another promise kept.",
  "Discipline in action.",
  "You chose progress.",
  "Stronger than yesterday.",
  "You made it happen.",
  "Proof that you can.",
  "Consistency wins.",
  "Keep building.",
  "You should be proud of yourself.",
  "One step at a time. You're getting there.",
  "Every little victory matters.",
  "Keep believing in your progress.",
  "Well, look who's getting things done.",
  "Someone's on a roll.",
  "Your future self just sent a thank-you note.",
  "Achievement unlocked. Not bad!",
  "Look at you go!",
  "Another one bites the dust.",
  "Productivity looks good on you.",
  "Okay, now we're talking.",
];
const MISSION_SPARK_REWARDS: Record<string, number> = {
  F: 2,
  D: 4,
  C: 6,
  B: 8,
  A: 10,
  S: 12,
  SSS: 15,
};

function isPointWithinElement(element: HTMLElement, x: number, y: number) {
  const bounds = element.getBoundingClientRect();
  return x >= bounds.left && x <= bounds.right && y >= bounds.top && y <= bounds.bottom;
}

function makeSparkPieces(amount: number): SparkPiece[] {
  const maxScatter = 56;
  return Array.from({ length: amount }, (_, id) => {
    const angle = (id / amount) * Math.PI * 2 + (Math.random() - .5) * .72;
    const distance = maxScatter * (.55 + Math.random() * .45);
    return {
      id,
      value: 1,
      scatterX: Math.cos(angle) * distance,
      scatterY: Math.sin(angle) * distance,
    };
  });
}

function MissionsScreen({ theme, onNavigate, onEarnSparks }: { theme: Theme; onNavigate: (label: string) => void; onEarnSparks: (pieces: SparkPiece[], source: HTMLElement | null) => void }) {
  type ChecklistItem = { id: string; text: string; completed: boolean };
  type Mission = {
    id: string;
    title: string;
    category: string;
    status: "Task" | "Habit" | "Daily";
    rank: string;
    notes: string;
    dueDate: string | null;
    checklist: ChecklistItem[];
  };
  const mapBackendMission = (mission: BackendUserMission): Mission => ({
    id: String(mission.id),
    title: mission.title,
    category: mission.category,
    status: mission.type,
    rank: mission.rank,
    notes: mission.notes,
    dueDate: mission.dueDate,
    checklist: mission.checklist.map((item) => ({ id: String(item.id), text: item.text, completed: item.completed })),
  });
  const [missions, setMissions] = useState<Mission[]>([]);
  const [completed, setCompleted] = useState<Record<string, boolean>>({});
  const [missionSyncError, setMissionSyncError] = useState("");
  const [expandedMissions, setExpandedMissions] = useState<Record<string, boolean>>({});
  const [holdingMissionId, setHoldingMissionId] = useState<string | null>(null);
  const missionCardRefs = useRef(new Map<string, HTMLElement>());
  const missionTraceRefs = useRef(new Map<string, SVGSVGElement>());
  const missionHoldFrameRef = useRef<number | null>(null);
  const missionHoldingIdRef = useRef<string | null>(null);
  const missionTraceCompleteRef = useRef(false);
  const [missionTypeModal, setMissionTypeModal] = useState(false);
  const [taskCreationModal, setTaskCreationModal] = useState(false);
  const [editingMissionId, setEditingMissionId] = useState<string | null>(null);
  const [selectedMissionType, setSelectedMissionType] = useState<"Task" | "Habit" | "Daily" | null>(null);
  const [taskTitle, setTaskTitle] = useState("");
  const [taskNotes, setTaskNotes] = useState("");
  const [taskChecklist, setTaskChecklist] = useState("");
  const [taskChecklistItems, setTaskChecklistItems] = useState<ChecklistItem[]>([]);
  const [taskDifficulty, setTaskDifficulty] = useState("B");
  const [taskDueDate, setTaskDueDate] = useState("");
  const [calendarMonth, setCalendarMonth] = useState(() => new Date());

  useEffect(() => {
    let cancelled = false;
    getBackendUserMissions().then((backendMissions) => {
      if (cancelled) return;
      setMissions(backendMissions.filter((mission) => !(mission.type === "Task" && mission.completed)).map(mapBackendMission));
      setCompleted(Object.fromEntries(backendMissions.filter((mission) => mission.completed).map((mission) => [String(mission.id), true])));
      setMissionSyncError("");
    }).catch((error) => {
      if (!cancelled) setMissionSyncError(error instanceof Error ? error.message : "Missions could not be loaded from your account.");
    });
    return () => { cancelled = true; };
  }, []);

  const calendarYear = calendarMonth.getFullYear();
  const calendarMonthIndex = calendarMonth.getMonth();
  const calendarDays = Array.from(
    { length: new Date(calendarYear, calendarMonthIndex + 1, 0).getDate() },
    (_, index) => index + 1,
  );
  const calendarLeadingDays = new Date(calendarYear, calendarMonthIndex, 1).getDay();
  const calendarDateKey = (day: number) => `${calendarYear}-${String(calendarMonthIndex + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

  useEffect(() => {
    if (!missionTypeModal && !taskCreationModal) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMissionTypeModal(false);
        setTaskCreationModal(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [missionTypeModal, taskCreationModal]);

  const openMissionTypeModal = () => {
    setSelectedMissionType(null);
    setMissionTypeModal(true);
  };

  const closeMissionModals = () => {
    setMissionTypeModal(false);
    setTaskCreationModal(false);
    setEditingMissionId(null);
  };

  const openMissionCreation = (type: "Task" | "Habit" | "Daily") => {
    setSelectedMissionType(type);
    setTaskTitle("");
    setTaskNotes("");
    setTaskChecklist("");
    setTaskChecklistItems([]);
    setTaskDifficulty("B");
    setTaskDueDate("");
    setEditingMissionId(null);
    setCalendarMonth(new Date());
    setMissionTypeModal(false);
    setTaskCreationModal(true);
  };

  const openMissionEdit = (mission: (typeof missions)[number]) => {
    setSelectedMissionType(mission.status as "Task" | "Habit" | "Daily");
    setEditingMissionId(mission.id);
    setTaskTitle(mission.title);
    setTaskNotes(mission.notes);
    setTaskChecklist("");
    setTaskChecklistItems(mission.checklist);
    setTaskDifficulty(mission.rank);
    setTaskDueDate(mission.dueDate ?? "");
    setCalendarMonth(new Date());
    setTaskCreationModal(true);
  };

  const addChecklistItem = () => {
    const text = taskChecklist.trim();
    if (!text) return;
    setTaskChecklistItems((current) => [...current, { id: `checklist-${Date.now()}-${current.length}`, text, completed: false }]);
    setTaskChecklist("");
  };

  const saveTask = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const title = taskTitle.trim();
    if (!title) return;
    const checklist = taskChecklist.trim()
      ? [...taskChecklistItems, { id: `checklist-${Date.now()}-${taskChecklistItems.length}`, text: taskChecklist.trim(), completed: false }]
      : taskChecklistItems;
    const type = selectedMissionType ?? "Task";
    const category = type === "Habit" ? "LIFE" : type === "Daily" ? "HEALTH" : "ACADEMIC";
    setMissionSyncError("");
    try {
      const input = {
        title: title.toUpperCase(),
        notes: taskNotes.trim(),
        type,
        category,
        rank: taskDifficulty,
        dueDate: type === "Task" ? taskDueDate || null : null,
        checklist: checklist.map(({ text: itemText, completed: isCompleted }) => ({ text: itemText, completed: isCompleted })),
      };
      const savedMission = editingMissionId
        ? await updateBackendUserMission(editingMissionId, input)
        : await createBackendUserMission(input);
      const saved = mapBackendMission(savedMission);
      if (editingMissionId) {
        setMissions((current) => current.map((mission) => mission.id === editingMissionId ? saved : mission));
      } else {
        setMissions((current) => [...current, saved]);
      }
      setCompleted((current) => ({ ...current, [saved.id]: savedMission.completed }));
    } catch (error) {
      setMissionSyncError(error instanceof Error ? error.message : "The mission could not be saved to your account.");
      return;
    }
    setTaskTitle("");
    setTaskNotes("");
    setTaskChecklist("");
    setTaskChecklistItems([]);
    setTaskDueDate("");
    setCalendarMonth(new Date());
    closeMissionModals();
  };

  const deleteEditedMission = async () => {
    if (!editingMissionId) return;
    if (!window.confirm("Delete this mission? This cannot be undone.")) return;
    const missionId = editingMissionId;
    setMissionSyncError("");
    try {
      await deleteBackendUserMission(missionId);
    } catch (error) {
      setMissionSyncError(error instanceof Error ? error.message : "The mission could not be deleted from your account.");
      return;
    }
    setMissions((current) => current.filter((mission) => mission.id !== missionId));
    setCompleted((current) => {
      const next = { ...current };
      delete next[missionId];
      return next;
    });
    setExpandedMissions((current) => {
      const next = { ...current };
      delete next[missionId];
      return next;
    });
    closeMissionModals();
  };

  const toggleMissionCompletion = async (id: string) => {
    const mission = missions.find((current) => current.id === id);
    if (!mission) return;
    const wasCompleted = Boolean(completed[id]);
    setMissionSyncError("");
    try {
      await setBackendUserMissionCompletion(id, !wasCompleted);
    } catch (error) {
      setMissionSyncError(error instanceof Error ? error.message : "Mission completion could not be saved.");
      return;
    }

    if (mission.status === "Task") {
      setMissions((current) => current.filter((currentMission) => currentMission.id !== id));
      setCompleted((current) => {
        const next = { ...current };
        delete next[id];
        return next;
      });
      return;
    }

    setCompleted((current) => ({ ...current, [id]: !wasCompleted }));
    if (mission.status === "Habit") return;

    setMissions((current) => {
      const index = current.findIndex((mission) => mission.id === id);
      if (index === -1) return current;
      const remaining = [...current.slice(0, index), ...current.slice(index + 1)];
      return wasCompleted ? [current[index], ...remaining] : [...remaining, current[index]];
    });
  };

  const toggleChecklistItem = async (missionId: string, itemId: string) => {
    const mission = missions.find((current) => current.id === missionId);
    if (!mission) return;
    const checklist = mission.checklist.map((item) => item.id === itemId ? { ...item, completed: !item.completed } : item);
    setMissionSyncError("");
    try {
      const saved = await updateBackendUserMission(missionId, { checklist: checklist.map(({ text, completed: isCompleted }) => ({ text, completed: isCompleted })) });
      const updated = mapBackendMission(saved);
      setMissions((current) => current.map((item) => item.id === missionId ? updated : item));
    } catch (error) {
      setMissionSyncError(error instanceof Error ? error.message : "The checklist change could not be saved.");
    }
  };

  const resetMissionHold = (id: string) => {
    if (missionHoldFrameRef.current !== null) {
      window.cancelAnimationFrame(missionHoldFrameRef.current);
      missionHoldFrameRef.current = null;
    }
    const svg = missionTraceRefs.current.get(id);
    const path = svg?.querySelector(".mission-hold-route");
    const dot = svg?.querySelector(".mission-hold-dot");
    if (path instanceof SVGPathElement && dot instanceof SVGCircleElement) {
      setQuestTraceProgress(path, dot, 0);
    }
    missionTraceCompleteRef.current = false;
    missionHoldingIdRef.current = null;
    setHoldingMissionId(null);
  };

  useEffect(() => () => {
    if (missionHoldFrameRef.current !== null) {
      window.cancelAnimationFrame(missionHoldFrameRef.current);
    }
  }, []);

  const startMissionHold = (id: string, event?: React.PointerEvent<HTMLElement>) => {
    if ((event && event.button !== 0) || missionHoldingIdRef.current !== null || holdingMissionId !== null) return;
    if (event && (event.target as HTMLElement).closest("button, input, label")) return;

    const card = missionCardRefs.current.get(id);
    const svg = missionTraceRefs.current.get(id);
    const path = svg?.querySelector(".mission-hold-route");
    const dot = svg?.querySelector(".mission-hold-dot");
    if (!card || !svg || !(path instanceof SVGPathElement) || !(dot instanceof SVGCircleElement)) return;

    const geometry = measureQuestTraceGeometry(card);
    if (!geometry) return;
    applyQuestTraceGeometry(svg, path, geometry);
    setQuestTraceProgress(path, dot, 0);

    missionHoldingIdRef.current = id;
    missionTraceCompleteRef.current = false;
    setHoldingMissionId(id);

    let startedAt: number | null = null;
    const drawTrace = (timestamp: number) => {
      if (missionHoldingIdRef.current !== id) return;
      if (startedAt === null) startedAt = timestamp;
      const progress = Math.min(1, (timestamp - startedAt) / QUEST_TRACE_DURATION_MS);
      setQuestTraceProgress(path, dot, progress);

      if (progress === 1) {
        missionTraceCompleteRef.current = true;
        missionHoldFrameRef.current = null;
      } else {
        missionHoldFrameRef.current = window.requestAnimationFrame(drawTrace);
      }
    };

    missionHoldFrameRef.current = window.requestAnimationFrame(drawTrace);
  };

  const finishMissionHold = (event?: React.PointerEvent<HTMLElement>) => {
    const id = missionHoldingIdRef.current;
    if (id === null) return;
    const card = missionCardRefs.current.get(id);
    const releasedOnCard = !event || Boolean(card && isPointWithinElement(card, event.clientX, event.clientY));
    const completedTrace = missionTraceCompleteRef.current && releasedOnCard;
    resetMissionHold(id);
    if (completedTrace) {
      const mission = missions.find((current) => current.id === id);
      const earnsReward = mission && (mission.status === "Task" || !completed[id]);
      toggleMissionCompletion(id);
      if (mission && earnsReward) {
        onEarnSparks(makeSparkPieces(MISSION_SPARK_REWARDS[mission.rank.toUpperCase()] ?? 2), card ?? null);
      }
    }
  };

  const cancelMissionHold = () => {
    const id = missionHoldingIdRef.current;
    if (id !== null) resetMissionHold(id);
  };

  return (
    <div className={`missions-shell missions-redesign theme-${theme}`}>
      <div className="scanlines" />
      <div className="missions-frame">
        <header className="missions-header">
          <h1 data-tutorial-target="missions-heading">MISSIONS</h1>
          <button type="button" className="missions-add-btn" aria-label="Add mission" onClick={openMissionTypeModal}>+</button>
        </header>

        {missionTypeModal && (
          <div className="mission-type-overlay" role="dialog" aria-modal="true" aria-labelledby="mission-type-title" onClick={closeMissionModals}>
            <div className="mission-type-panel" onClick={(event) => event.stopPropagation()}>
              <button type="button" className="mission-type-close" aria-label="Close mission type selection" onClick={closeMissionModals}>×</button>
              <h2 id="mission-type-title">Are you making a Task, Habit, or Daily?</h2>
              <div className="mission-type-options">
                {(["Task", "Habit", "Daily"] as const).map((type) => (
                  <button
                    key={type}
                    type="button"
                    className={`mission-type-btn${selectedMissionType === type ? " selected" : ""}`}
                    onClick={() => openMissionCreation(type)}
                  >
                    {type}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {taskCreationModal && (
          <div className="task-creation-overlay" role="dialog" aria-modal="true" aria-labelledby="task-creation-title">
            <form className="task-creation-panel" onSubmit={saveTask}>
              <div className="task-creation-actions">
                <button type="button" onClick={closeMissionModals}>CANCEL</button>
                <button type="submit" disabled={!taskTitle.trim()}>SAVE</button>
              </div>
              <h2 id="task-creation-title">{editingMissionId ? "EDIT MISSION" : "MISSION CREATION"}</h2>
              <label><span>MISSION TITLE:</span><input value={taskTitle} onChange={(event) => setTaskTitle(event.target.value)} placeholder="TYPE HERE..." autoFocus /></label>
              <label><span>NOTES:</span><textarea value={taskNotes} onChange={(event) => setTaskNotes(event.target.value)} placeholder="TYPE HERE..." rows={2} /></label>
              <label>
                <span>CHECKLIST:</span>
                <div className="task-checklist-editor">
                  {taskChecklistItems.map((item) => <div className="task-checklist-saved" key={item.id}>{item.text}</div>)}
                  <input value={taskChecklist} onChange={(event) => setTaskChecklist(event.target.value)} onBlur={addChecklistItem} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); addChecklistItem(); } }} placeholder="NEW CHECKLIST ITEM:" />
                </div>
              </label>
              <label><span>DIFFICULTY RANK:</span><select value={taskDifficulty} onChange={(event) => setTaskDifficulty(event.target.value)}>{['F', 'D', 'C', 'B', 'A', 'S', 'SSS'].map((rank) => <option key={rank}>{rank}</option>)}</select></label>
              {selectedMissionType === "Task" && (
                <div className="task-calendar">
                  <span className="task-calendar-label">DUE DATE:</span>
                  <div className="task-calendar-header"><button type="button" aria-label="Previous month" onClick={() => setCalendarMonth(new Date(calendarYear, calendarMonthIndex - 1, 1))}>‹</button><strong>{calendarMonth.toLocaleDateString("en-US", { month: "long", year: "numeric" }).toUpperCase()}</strong><button type="button" aria-label="Next month" onClick={() => setCalendarMonth(new Date(calendarYear, calendarMonthIndex + 1, 1))}>›</button></div>
                  <div className="task-calendar-weekdays">{["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"].map((day) => <span key={day}>{day}</span>)}</div>
                  <div className="task-calendar-grid">{Array.from({ length: calendarLeadingDays }, (_, index) => <span className="task-calendar-empty" key={`empty-${index}`} />)}{calendarDays.map((day) => { const dateKey = calendarDateKey(day); return <button key={dateKey} type="button" className={taskDueDate === dateKey ? "selected" : ""} onClick={() => setTaskDueDate(dateKey)}>{day}</button>; })}</div>
                </div>
              )}
              {editingMissionId && <button type="button" className="task-delete-btn" onClick={deleteEditedMission}>DELETE MISSION</button>}
            </form>
          </div>
        )}

        {missionSyncError && <p className="mission-sync-error" role="alert">{missionSyncError}</p>}

        <main className="missions-list">
          {missions.map((mission) => (
            <article
              key={mission.id}
              ref={(element) => {
                if (element) missionCardRefs.current.set(mission.id, element);
                else missionCardRefs.current.delete(mission.id);
              }}
              className={`mission-card${completed[mission.id] ? " mission-card-completed" : ""}${holdingMissionId === mission.id ? " is-holding" : ""}${mission.checklist.length ? " mission-card-has-checklist" : ""}`}
              data-tutorial-target={mission.id === "math-homework" ? "mission-card" : undefined}
              tabIndex={0}
              onPointerDown={(event) => startMissionHold(mission.id, event)}
              onPointerMove={(event) => {
                if (missionHoldingIdRef.current === mission.id && !isPointWithinElement(event.currentTarget, event.clientX, event.clientY)) cancelMissionHold();
              }}
              onPointerLeave={cancelMissionHold}
              onPointerUp={(event) => finishMissionHold(event)}
              onPointerCancel={cancelMissionHold}
              onLostPointerCapture={cancelMissionHold}
              onKeyDown={(event) => {
                if (event.target === event.currentTarget && (event.key === " " || event.key === "Enter") && !event.repeat) {
                  event.preventDefault();
                  startMissionHold(mission.id);
                }
              }}
              onKeyUp={(event) => {
                if (event.target === event.currentTarget && (event.key === " " || event.key === "Enter")) {
                  event.preventDefault();
                  finishMissionHold();
                }
              }}
              onBlur={cancelMissionHold}
              onContextMenu={(event) => event.preventDefault()}
              aria-label={`Press and hold to ${completed[mission.id] ? "undo completion for" : "complete"} ${mission.title}`}
            >
              <svg
                ref={(element) => {
                  if (element) missionTraceRefs.current.set(mission.id, element);
                  else missionTraceRefs.current.delete(mission.id);
                }}
                className="mission-hold-outline"
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <path className="mission-hold-route" d="M 19 0 H 81 A 19 19 0 0 1 100 19 V 81 A 19 19 0 0 1 81 100 H 19 A 19 19 0 0 1 0 81 V 19 A 19 19 0 0 1 19 0 Z" />
                <circle className="mission-hold-dot" cx="19" cy="0" r="2.25" />
              </svg>
              <div className="mission-card-main">
                <div className="mission-copy"><h2>{mission.title}</h2></div>
                <div className="mission-meta"><div className="mission-status-line"><span className="mission-label">Status:</span><span className="mission-status-value">{mission.status}</span></div><div className="mission-rank-line"><span className="mission-label">Rank:</span><span className="mission-rank">{mission.rank}</span></div></div>
                <button type="button" className="mission-edit-btn" aria-label={`Edit ${mission.title}`} onClick={() => openMissionEdit(mission)}>✎</button>
              </div>
              {mission.checklist.length > 0 && <><button type="button" className="mission-expand-btn" aria-expanded={Boolean(expandedMissions[mission.id])} onClick={() => setExpandedMissions((current) => ({ ...current, [mission.id]: !current[mission.id] }))}>{expandedMissions[mission.id] ? "HIDE CHECKLIST" : `SHOW CHECKLIST (${mission.checklist.length})`}</button>{expandedMissions[mission.id] && <div className="mission-checklist">{mission.checklist.map((item) => <label className={`mission-checklist-item${item.completed ? " completed" : ""}`} key={item.id}><input type="checkbox" checked={item.completed} onChange={() => void toggleChecklistItem(mission.id, item.id)} /><span>{item.text}</span></label>)}</div>}</>}
            </article>
          ))}
        </main>

        <p className="mission-hold-hint">Press and hold to complete</p>
        <div className="missions-nav-wrap">
          <BottomNav active="MISSIONS" onSelect={onNavigate} theme={theme} />
        </div>
      </div>
    </div>
  );
}

function SparkIcon({ className = "spark-icon" }: { className?: string }) {
  return <svg className={className} viewBox="0 0 24 24" aria-hidden="true"><path d="M12 0C13.2 8.4 15.6 10.8 24 12 15.6 13.2 13.2 15.6 12 24 10.8 15.6 8.4 13.2 0 12 8.4 10.8 10.8 8.4 12 0Z" fill="currentColor" /></svg>;
}

function getSparkAnimationTiming() {
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  return { reducedMotion, flightMs: reducedMotion ? 100 : SPARK_FLIGHT_MS, staggerMs: reducedMotion ? 80 : SPARK_STAGGER_MS };
}

function SparkRewardPanel({ reward, balance, screenKey }: { reward: SparkReward | null; balance: number; screenKey: string }) {
  const [panelLayout, setPanelLayout] = useState({ left: 12, top: 12, width: 238, targetX: 130, targetY: 42, screenLeft: 0, screenRight: window.innerWidth, screenTop: 0, screenBottom: window.innerHeight });
  const { reducedMotion } = getSparkAnimationTiming();
  useLayoutEffect(() => {
    const updatePanelLayout = () => {
      const screenSelector = screenKey === "MISSIONS"
        ? ".missions-frame"
        : screenKey === "RECORDS"
          ? ".records-frame"
          : ".home-frame";
      const screen = document.querySelector<HTMLElement>(screenSelector);
      const bounds = screen?.getBoundingClientRect();
      if (!bounds || bounds.width <= 0) return;
      const margin = Math.min(12, bounds.width / 2);
      const width = Math.max(0, Math.min(168, bounds.width - margin * 2));
      const left = Math.max(bounds.left + margin, bounds.right - margin - width);
      const top = bounds.top + 12;
      setPanelLayout({ left, top, width, targetX: left + width / 2, targetY: top + 24, screenLeft: bounds.left, screenRight: bounds.right, screenTop: bounds.top, screenBottom: bounds.bottom });
    };
    updatePanelLayout();
    window.addEventListener("resize", updatePanelLayout);
    window.addEventListener("scroll", updatePanelLayout, true);
    window.visualViewport?.addEventListener("resize", updatePanelLayout);
    window.visualViewport?.addEventListener("scroll", updatePanelLayout);
    return () => {
      window.removeEventListener("resize", updatePanelLayout);
      window.removeEventListener("scroll", updatePanelLayout, true);
      window.visualViewport?.removeEventListener("resize", updatePanelLayout);
      window.visualViewport?.removeEventListener("scroll", updatePanelLayout);
    };
  }, [screenKey, reward?.id]);
  return createPortal(<>
    <aside className={`spark-reward-panel${reward ? " is-visible" : ""}${reward?.finale ? " is-finale" : ""}`} style={{ left: panelLayout.left, right: "auto", top: panelLayout.top, width: panelLayout.width }} aria-label={reward ? `${balance} of ${reward.total} Sparks earned` : "Sparks reward"} aria-live="polite" aria-atomic="true" onPointerDown={(event) => event.stopPropagation()} onClick={(event) => event.stopPropagation()}>
      <SparkIcon />
      <div><span className="spark-reward-kicker">SPARKS EARNED</span><strong>{balance}</strong></div>
    </aside>
    {reward?.pieces.map((piece, index) => {
      const flyerX = Math.max(panelLayout.screenLeft + 20, Math.min(panelLayout.screenRight - 20, reward.origin.x));
      const flyerY = Math.max(panelLayout.screenTop + 20, Math.min(panelLayout.screenBottom - 20, reward.origin.y));
      const scatterX = Math.max(panelLayout.screenLeft + 20, Math.min(panelLayout.screenRight - 20, flyerX + piece.scatterX)) - flyerX;
      const scatterY = Math.max(panelLayout.screenTop + 20, Math.min(panelLayout.screenBottom - 20, flyerY + piece.scatterY)) - flyerY;
      const style: CSSProperties & { "--spark-x": string; "--spark-y": string; "--spark-scatter-x": string; "--spark-scatter-y": string; "--spark-dx": string; "--spark-dy": string; "--spark-delay": string } = {
        "--spark-x": `${flyerX}px`,
        "--spark-y": `${flyerY}px`,
        "--spark-scatter-x": `${scatterX}px`,
        "--spark-scatter-y": `${scatterY}px`,
        "--spark-dx": `${panelLayout.targetX - flyerX}px`,
        "--spark-dy": `${panelLayout.targetY - flyerY}px`,
        "--spark-delay": `${reducedMotion ? 0 : index * reward.staggerMs}ms`,
      };
      return <span key={`${reward.id}-${piece.id}`} className={`spark-flyer${reward.finale ? " is-finale" : ""}`} style={style} aria-hidden="true" onPointerDown={(event) => event.stopPropagation()} onClick={(event) => event.stopPropagation()}><SparkIcon /><b>+{piece.value}</b></span>;
    })}
  </>, document.body);
}

function SparkleGlyph({ className = "record-sparkle-glyph" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m12 3 2.2 6.8L21 12l-6.8 2.2L12 21l-2.2-6.8L3 12l6.8-2.2L12 3Z" />
      <path d="M19 2v4m-2-2h4M5 18v4m-2-2h4" />
    </svg>
  );
}

function FittedRecordTitle({ title, as = "h2" }: { title: string; as?: "h2" | "span" }) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const inlineRef = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const element = headingRef.current ?? inlineRef.current;
    if (!element) return;

    const fitTitle = () => {
      element.style.removeProperty("font-size");
      const maxFontSize = Number.parseFloat(window.getComputedStyle(element).fontSize);
      if (!Number.isFinite(maxFontSize)) return;

      const minFontSize = Math.min(maxFontSize, 12);
      let fontSize = maxFontSize;
      while (fontSize > minFontSize && element.scrollWidth > element.clientWidth) {
        fontSize = Math.max(minFontSize, fontSize - 0.5);
        element.style.fontSize = `${fontSize}px`;
      }
    };

    fitTitle();
    const container = element.parentElement;
    if (!container) return;

    let observedWidth = 0;
    const observer = new ResizeObserver(([entry]) => {
      const width = entry.contentRect.width;
      if (Math.abs(width - observedWidth) < 0.5) return;
      observedWidth = width;
      fitTitle();
    });
    observer.observe(container);

    let active = true;
    void document.fonts.ready.then(() => {
      if (active) fitTitle();
    });

    return () => {
      active = false;
      observer.disconnect();
    };
  }, [as, title]);

  return as === "span"
    ? <span ref={inlineRef} className="record-title" title={title}>{title}</span>
    : <h2 ref={headingRef} className="record-title" title={title}>{title}</h2>;
}

function PhotoGlyph() {
  return (
    <svg className="record-photo-glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <circle cx="8.5" cy="9" r="1.5" />
      <path d="m21 15-5-5L5 20" />
    </svg>
  );
}

type RecordEntry = {
  id: string;
  date: string;
  createdAt: string;
  title: string;
  description: string;
  icon?: string;
  mode: "TEXT" | "IMAGE";
  image?: string;
  category?: string;
  relatedGoal?: string;
};

function isRecordEntry(value: unknown): value is RecordEntry {
  if (!value || typeof value !== "object") return false;
  const entry = value as Partial<RecordEntry>;
  return typeof entry.id === "string"
    && typeof entry.date === "string"
    && typeof entry.createdAt === "string"
    && Number.isFinite(new Date(entry.createdAt).getTime())
    && typeof entry.title === "string"
    && typeof entry.description === "string"
    && (entry.icon === undefined || typeof entry.icon === "string")
    && (entry.mode === "TEXT" || entry.mode === "IMAGE")
    && (entry.image === undefined || typeof entry.image === "string")
    && (entry.category === undefined || typeof entry.category === "string")
    && (entry.relatedGoal === undefined || typeof entry.relatedGoal === "string");
}

type JourneyReflection = {
  id: string;
  title: string;
  body: string;
  createdAt: string;
  date?: string;
  category?: string;
  relatedQuest: string;
};

function isJourneyReflection(value: unknown): value is JourneyReflection {
  if (!value || typeof value !== "object") return false;
  const entry = value as Partial<JourneyReflection>;
  return typeof entry.id === "string"
    && typeof entry.title === "string"
    && typeof entry.body === "string"
    && typeof entry.createdAt === "string"
    && Number.isFinite(new Date(entry.createdAt).getTime())
    && typeof entry.relatedQuest === "string"
    && (entry.date === undefined || typeof entry.date === "string")
    && (entry.category === undefined || typeof entry.category === "string");
}

function loadJourneyReflections(userId: string) {
  try {
    const saved = window.localStorage.getItem(`lifeos-reflections-${userId}`);
    if (!saved) return { entries: [] as JourneyReflection[], error: "" };
    const parsed: unknown = JSON.parse(saved);
    if (!Array.isArray(parsed) || !parsed.every(isJourneyReflection)) {
      throw new Error("Saved reflections have an unexpected format.");
    }
    return { entries: parsed, error: "" };
  } catch {
    return { entries: [] as JourneyReflection[], error: "Your reflection milestones couldn't be loaded. Check this browser's storage and try again." };
  }
}

function addDiscretionaryHyphens(text: string) {
  return text.replace(/\S+/gu, (word) => Array.from(word).join("\u00ad"));
}

const DEVELOPMENT_CATEGORIES = ["Intellectual", "Physical", "Personal", "Social", "Creative", "Goal progress", "Life"] as const;

function parseRecordDate(value: string, fallback: string) {
  const isoDate = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (isoDate) {
    const parsed = new Date(Number(isoDate[1]), Number(isoDate[2]) - 1, Number(isoDate[3]), 12);
    if (Number.isFinite(parsed.getTime())) return parsed;
  }
  const enGbDate = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value);
  if (enGbDate) {
    const parsed = new Date(Number(enGbDate[3]), Number(enGbDate[2]) - 1, Number(enGbDate[1]), 12);
    if (Number.isFinite(parsed.getTime())) return parsed;
  }
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) ? parsed : new Date(fallback);
}

type RecordsScreenProps = {
  theme: Theme;
  onNavigate: (label: string) => void;
  userId: string;
  signupDate: string;
  signupStorageError: string;
  progressStorageError: string;
  goal: string;
  chapter: string;
  progressPercent: number;
  completedQuestTitles: string[];
  completionHistory: QuestCompletion[];
  sparks: number;
};

function RecordsScreen({
  theme,
  onNavigate,
  userId,
  signupDate,
  signupStorageError,
  progressStorageError,
  goal,
  chapter,
  progressPercent,
  completedQuestTitles,
  completionHistory,
  sparks,
}: RecordsScreenProps) {
  const recordsStorageKey = `lifeos-records-${userId}`;
  const starredEventsStorageKey = `lifeos-record-stars-${userId}`;
  const [initialData] = useState(() => {
    try {
      const saved = window.localStorage.getItem(recordsStorageKey);
      if (!saved) return { records: [] as RecordEntry[], error: "" };
      const parsed: unknown = JSON.parse(saved);
      if (!Array.isArray(parsed) || !parsed.every(isRecordEntry)) {
        throw new Error("Saved records have an unexpected format.");
      }
      return { records: parsed, error: "" };
    } catch {
      return {
        records: [] as RecordEntry[],
        error: "Your saved records couldn't be loaded. Check this browser's storage and try again.",
      };
    }

  });
  const [initialStarredEvents] = useState(() => {
    try {
      const saved = window.localStorage.getItem(starredEventsStorageKey);
      if (!saved) return { ids: [] as string[], error: "" };
      const parsed: unknown = JSON.parse(saved);
      if (!Array.isArray(parsed) || !parsed.every((id) => typeof id === "string")) {
        throw new Error("Saved starred events have an unexpected format.");
      }
      return { ids: parsed, error: "" };
    } catch {
      return { ids: [] as string[], error: "Your starred events couldn't be loaded. Check this browser's storage and try again." };
    }
  });
  const [initialJourneyReflections] = useState(() => loadJourneyReflections(userId));
  const [records, setRecords] = useState<RecordEntry[]>(initialData.records);
  const [storageError, setStorageError] = useState(initialData.error || initialStarredEvents.error || initialJourneyReflections.error);
  const [starredEventIds, setStarredEventIds] = useState(initialStarredEvents.ids);
  const [journeyReflections, setJourneyReflections] = useState(initialJourneyReflections.entries);
  const [view, setView] = useState<"OVERVIEW" | "JOURNEY" | "EVIDENCE">("OVERVIEW");
  const [recordsInfoOpen, setRecordsInfoOpen] = useState(false);
  const recordsInfoRef = useRef<HTMLDivElement>(null);
  const [createRecordOpen, setCreateRecordOpen] = useState(false);
  const [editingRecordId, setEditingRecordId] = useState<string | null>(null);
  const [recordMode, setRecordMode] = useState<"TEXT" | "IMAGE">("TEXT");
  const [recordDate, setRecordDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [recordTitle, setRecordTitle] = useState("");
  const [recordDescription, setRecordDescription] = useState("");
  const [recordImage, setRecordImage] = useState("");
  const [recordCategory, setRecordCategory] = useState<string>("Personal");
  const [recordGoal, setRecordGoal] = useState("");
  const [selectedGalleryRecord, setSelectedGalleryRecord] = useState<RecordEntry | null>(null);

  useEffect(() => {
    if (!recordsInfoOpen) return;
    const dismissOnOutsideClick = (event: MouseEvent) => {
      if (event.target instanceof Node && !recordsInfoRef.current?.contains(event.target)) {
        setRecordsInfoOpen(false);
      }
    };
    document.addEventListener("click", dismissOnOutsideClick);
    return () => document.removeEventListener("click", dismissOnOutsideClick);
  }, [recordsInfoOpen]);

  const journeyEvents = [
    {
      id: `signup-${userId}`,
      title: "Your journey began",
      description: "You joined LifeOS. Your story is yours to shape.",
      date: signupDate,
      category: "Life",
      relatedGoal: "",
      kind: "start" as const,
      record: undefined,
    },
    ...completionHistory.map((completion, index) => ({
      id: `completion-${completion.kind}-${completion.completedAt}-${index}`,
      title: completion.kind === "chapter" ? "Chapter completed" : "Quest completed",
      description: completion.title,
      date: completion.completedAt,
      category: "Goal progress",
      relatedGoal: goal,
      kind: "milestone" as const,
      record: undefined,
    })),
    ...journeyReflections.map((entry) => ({
      id: `reflection-${entry.id}`,
      title: entry.title,
      description: entry.body,
      date: parseRecordDate(entry.date ?? entry.createdAt, entry.createdAt).toISOString(),
      category: entry.category || "Personal",
      relatedGoal: entry.relatedQuest.startsWith("Goal: ") ? entry.relatedQuest.slice(6) : entry.relatedQuest,
      kind: "reflection" as const,
      record: undefined,
    })),
    ...records.filter((record) => record.mode === "TEXT").map((record) => ({
      id: record.id,
      title: record.title,
      description: record.description,
      date: parseRecordDate(record.date, record.createdAt).toISOString(),
      category: record.category || "Personal",
      relatedGoal: record.relatedGoal || "",
      kind: "record" as const,
      record,
    })),
  ].sort((a, b) => parseRecordDate(a.date, a.date).getTime() - parseRecordDate(b.date, b.date).getTime());
  const journeyGroups = journeyEvents.reduce<Array<{ month: string; events: typeof journeyEvents }>>((groups, event) => {
    const date = parseRecordDate(event.date, event.date);
    const month = new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" }).format(date);
    const group = groups[groups.length - 1];
    if (group?.month === month) group.events.push(event);
    else groups.push({ month, events: [event] });
    return groups;
  }, []);
  const changeRecordsView = (nextView: typeof view) => {
    if (nextView === "JOURNEY") {
      const loaded = loadJourneyReflections(userId);
      setJourneyReflections(loaded.entries);
      if (loaded.error) setStorageError(loaded.error);
    }
    setView(nextView);
  };

  useEffect(() => {
    if (!createRecordOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") resetRecordForm();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [createRecordOpen]);

  useEffect(() => {
    if (!selectedGalleryRecord) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSelectedGalleryRecord(null);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [selectedGalleryRecord]);

  const resetRecordForm = () => {
    setCreateRecordOpen(false);
    setEditingRecordId(null);
    setRecordMode("TEXT");
    setRecordDate(new Date().toISOString().slice(0, 10));
    setRecordTitle("");
    setRecordDescription("");
    setRecordImage("");
    setRecordCategory("Personal");
    setRecordGoal("");
  };

  const openRecordForm = (mode: "TEXT" | "IMAGE", record?: RecordEntry) => {
    setStorageError("");
    setEditingRecordId(record?.id ?? null);
    setRecordMode(record?.mode ?? mode);
    setRecordDate(record?.date ?? new Date().toISOString().slice(0, 10));
    setRecordTitle(record?.title ?? "");
    setRecordDescription(record?.description ?? "");
    setRecordImage(record?.image ?? "");
    setRecordCategory(record?.category ?? "Personal");
    setRecordGoal(record?.relatedGoal ?? "");
    setCreateRecordOpen(true);
  };

  const toggleStarredEvent = (id: string) => {
    const nextStarredIds = starredEventIds.includes(id)
      ? starredEventIds.filter((starredId) => starredId !== id)
      : [...starredEventIds, id];
    try {
      window.localStorage.setItem(starredEventsStorageKey, JSON.stringify(nextStarredIds));
      setStarredEventIds(nextStarredIds);
      setStorageError("");
    } catch {
      setStorageError("This event couldn't be starred. Please check this browser's storage and try again.");
    }
  };

  const savePersonalBestEvent = (event: { title: string; description: string; category: string; relatedGoal: string; date: string }) => {
    const now = new Date();
    const nextRecord: RecordEntry = {
      id: `record-${globalThis.crypto.randomUUID()}`,
      date: event.date,
      createdAt: now.toISOString(),
      title: event.title.toUpperCase(),
      description: event.description,
      mode: "TEXT",
      category: event.category,
      relatedGoal: event.relatedGoal,
    };
    const nextRecords = [...records, nextRecord];
    try {
      window.localStorage.setItem(recordsStorageKey, JSON.stringify(nextRecords));
      setRecords(nextRecords);
      setStorageError("");
    } catch {
      setStorageError("The personal-best event couldn't be added to your Journey. Please check this browser's storage and try again.");
    }
  };

  const saveRecord = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!recordTitle.trim() || (recordMode === "TEXT" && !recordDescription.trim()) || (recordMode === "IMAGE" && !recordImage)) return;
    const existing = records.find((record) => record.id === editingRecordId);
    const nextRecord: RecordEntry = {
      id: existing?.id ?? `record-${globalThis.crypto.randomUUID()}`,
      date: recordDate,
      createdAt: existing?.createdAt ?? new Date().toISOString(),
      title: recordTitle.trim().toUpperCase(),
      description: recordDescription.trim() || "Image record added to the archive.",
      mode: recordMode,
      image: recordImage || undefined,
      category: recordCategory,
      relatedGoal: recordGoal,
    };
    const nextRecords = existing
      ? records.map((record) => record.id === existing.id ? nextRecord : record)
      : [...records, nextRecord];
    try {
      window.localStorage.setItem(recordsStorageKey, JSON.stringify(nextRecords));
      setRecords(nextRecords);
      setStorageError("");
      resetRecordForm();
    } catch {
      setStorageError("This record couldn't be saved. Check this browser's storage and try again.");
    }
  };

  const deleteRecord = (recordId: string) => {
    const record = records.find((current) => current.id === recordId);
    if (!record || !window.confirm(`Delete "${record.title}"? This can't be undone.`)) return;
    const nextRecords = records.filter((current) => current.id !== recordId);
    try {
      window.localStorage.setItem(recordsStorageKey, JSON.stringify(nextRecords));
      setRecords(nextRecords);
      setSelectedGalleryRecord(null);
      setStorageError("");
    } catch {
      setStorageError("This record couldn't be deleted. Check this browser's storage and try again.");
    }
  };
  const handleRecordImage = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") setRecordImage(reader.result);
      else setStorageError("This image couldn't be read. Please choose another image.");
    };
    reader.onerror = () => setStorageError("This image couldn't be read. Please choose another image.");
    reader.readAsDataURL(file);
  };

  return (
    <div className={`records-shell theme-${theme}`}>
      <div className="scanlines" />
      <div className="records-frame">
        <HudCorners bright size={18} />
        <header className="records-header">
          <div className="records-title-row">
            <h1>RECORDS</h1>
            <div className="records-info-wrap" ref={recordsInfoRef}>
              <button
                type="button"
                className="records-info"
                aria-label="About Records"
                aria-expanded={recordsInfoOpen}
                aria-controls="records-info-popover"
                onClick={() => setRecordsInfoOpen((open) => !open)}
              >
                ⓘ
              </button>
              <div id="records-info-popover" className="records-info-popover" role="status" hidden={!recordsInfoOpen}>
                This place proves and acknowledges your achievements.
              </div>
            </div>
          </div>
          <nav className="records-tabs" data-tutorial-target="records-tabs" aria-label="Record views">
            {(["OVERVIEW", "JOURNEY", "EVIDENCE"] as const).map((tab) => <button key={tab} type="button" className={view === tab ? "active" : ""} onClick={() => changeRecordsView(tab)}>{tab}</button>)}
          </nav>
        </header>
        <main className={`records-panel records-${view.toLowerCase()}`}>
          {view === "JOURNEY" && (
            <section className="journey-view" aria-label="Journey">
              <div className="journey-actions">
                <button className="journey-add-event" type="button" onClick={() => openRecordForm("TEXT")}>+ Add a moment</button>
              </div>
              {journeyGroups.length ? (
                <div className="records-timeline">
                  {journeyGroups.map((group) => (
                    <section className="journey-month-group" key={group.month} aria-label={group.month}>
                      <h3>{group.month}</h3>
                      {group.events.map((journeyEvent) => (
                        <article className="record-timeline-item" key={journeyEvent.id}>
                          <span className={`record-node${journeyEvent.kind === "milestone" ? " is-milestone" : ""}`} />
                          <div className="record-card">
                            <div className="record-card-top">
                              <time dateTime={journeyEvent.date}>{new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(parseRecordDate(journeyEvent.date, journeyEvent.date))}</time>
                              <button
                                type="button"
                                className={`journey-star-button${starredEventIds.includes(journeyEvent.id) ? " is-starred" : ""}`}
                                aria-label={`${starredEventIds.includes(journeyEvent.id) ? "Remove from" : "Add to"} starred events: ${journeyEvent.title}`}
                                aria-pressed={starredEventIds.includes(journeyEvent.id)}
                                onClick={() => toggleStarredEvent(journeyEvent.id)}
                              >
                                <span aria-hidden="true">{starredEventIds.includes(journeyEvent.id) ? "★" : "☆"}</span>
                              </button>
                            </div>
                            {journeyEvent.kind === "milestone" && <span className="journey-event-type">LIFEOS MILESTONE</span>}
                            {journeyEvent.kind === "reflection" && <span className="journey-event-type">REFLECTION</span>}
                            <FittedRecordTitle title={journeyEvent.title} />
                            <p>{journeyEvent.description}</p>
                            {(journeyEvent.category || journeyEvent.relatedGoal) && (
                              <div className="journey-event-tags">
                                {journeyEvent.category && <span>{journeyEvent.category}</span>}
                                {journeyEvent.relatedGoal && <span>Goal · {journeyEvent.relatedGoal}</span>}
                              </div>
                            )}
                            {journeyEvent.record?.image && (
                              <button type="button" className="journey-event-image" onClick={() => { if (journeyEvent.record) setSelectedGalleryRecord(journeyEvent.record); }}>
                                <img src={journeyEvent.record.image} alt={`Evidence for ${journeyEvent.title}`} />
                                <span>View evidence</span>
                              </button>
                            )}
                          </div>
                        </article>
                      ))}
                    </section>
                  ))}
                </div>
              ) : (
                <div className="records-empty-state">
                  <h2>No moments yet</h2>
                  <p>Add a moment to begin your Journey.</p>
                </div>
              )}
              {!journeyEvents.some((item) => item.kind !== "start") && (
                <p className="journey-empty-note">Your story is waiting to be written. Meaningful milestones and moments will gather here as you go.</p>
              )}
            </section>
          )}
          {view === "EVIDENCE" && (
            <ProgressScreen
              view="evidence"
              userId={userId}
              chapter={chapter}
              goal={goal}
              progressPercent={progressPercent}
              completedQuestTitles={completedQuestTitles}
              completionHistory={completionHistory}
              sparks={sparks}
              recordEntries={records}
              onAddMemory={() => openRecordForm("IMAGE")}
              onAddResult={() => openRecordForm("TEXT")}
              onEditRecord={(recordId) => {
                const record = records.find((item) => item.id === recordId);
                if (record) openRecordForm(record.mode, record);
              }}
              onDeleteRecord={deleteRecord}
            />
          )}
          {view === "OVERVIEW" && (
            <ProgressScreen
              view="overview"
              userId={userId}
              chapter={chapter}
              goal={goal}
              progressPercent={progressPercent}
              completedQuestTitles={completedQuestTitles}
              completionHistory={completionHistory}
              sparks={sparks}
              onPersonalBest={savePersonalBestEvent}
            />
          )}
          {[storageError, signupStorageError, progressStorageError].filter(Boolean).length > 0 && (
            <p className="records-storage-error" role="alert">{[storageError, signupStorageError, progressStorageError].filter(Boolean).join(" ")}</p>
          )}
        </main>
          {createRecordOpen && (
            <div className="record-create-overlay" role="presentation" onClick={resetRecordForm}>
              <form className="record-create-panel" role="dialog" aria-modal="true" aria-labelledby="new-record-title" onSubmit={saveRecord} onClick={(event) => event.stopPropagation()}>
                <div className="record-create-top"><button type="button" onClick={resetRecordForm}>× CLOSE</button></div>
                <h2 id="new-record-title">{editingRecordId ? "Edit record" : recordMode === "TEXT" ? "Add a moment or result" : "Save a memory"}</h2>
                {storageError && <p className="records-storage-error" role="alert">{storageError}</p>}
                <label><span>DATE:</span><input type="date" value={recordDate} onChange={(event) => setRecordDate(event.target.value)} required /></label>
                <label><span>TITLE:</span><input value={recordTitle} onChange={(event) => setRecordTitle(event.target.value)} placeholder="A moment worth remembering..." maxLength={90} autoFocus required /></label>
                {recordMode === "TEXT" && (
                  <>
                    <label><span>WHAT HAPPENED?</span><textarea value={recordDescription} onChange={(event) => setRecordDescription(event.target.value)} placeholder="Describe what you learned, achieved or want to remember." rows={4} maxLength={2000} required /></label>
                  </>
                )}
                <label>
                  <span>DEVELOPMENT AREA</span>
                  <select value={recordCategory} onChange={(event) => setRecordCategory(event.target.value)}>
                    {DEVELOPMENT_CATEGORIES.map((category) => <option key={category} value={category}>{category}</option>)}
                  </select>
                </label>
                <label>
                  <span>RELATED GOAL (OPTIONAL)</span>
                  <select value={recordGoal} onChange={(event) => setRecordGoal(event.target.value)}>
                    <option value="">No goal connection</option>
                    {goal && <option value={goal}>{goal}</option>}
                  </select>
                </label>
                {recordMode === "IMAGE" ? (
                  <div className="record-image-field">
                    <span>ADD IMAGE:</span>
                    <label className="record-upload">
                      <input type="file" accept="image/*" onChange={handleRecordImage} />
                      {recordImage ? <img src={recordImage} alt="Upload preview" /> : <><span className="record-upload-icon"><PhotoGlyph /></span><span>TAP TO UPLOAD PROOF IMAGE</span></>}
                    </label>
                  </div>
                ) : (
                  <div className="record-image-field">
                    <span>ADD AN IMAGE (OPTIONAL):</span>
                    <label className="record-upload">
                      <input type="file" accept="image/*" onChange={handleRecordImage} />
                      {recordImage ? <img src={recordImage} alt="Upload preview" /> : <><span className="record-upload-icon"><PhotoGlyph /></span><span>ATTACH SUPPORTING EVIDENCE</span></>}
                    </label>
                  </div>
                )}
                <button className="add-record-submit" type="submit" disabled={!recordTitle.trim() || (recordMode === "TEXT" ? !recordDescription.trim() : !recordImage)}>{editingRecordId ? "SAVE CHANGES" : recordMode === "TEXT" ? "SAVE RECORD" : "SAVE MEMORY"}</button>
              </form>
            </div>
          )}
        <BottomNav active="RECORDS" onSelect={onNavigate} theme={theme} />
      </div>
      {selectedGalleryRecord && (
        <div className="record-image-viewer" role="presentation" onClick={() => setSelectedGalleryRecord(null)}>
          <section
            className="record-image-viewer-panel"
            role="dialog"
            aria-modal="true"
            aria-labelledby="record-image-viewer-title"
            onClick={(event) => event.stopPropagation()}
          >
            <button type="button" className="record-image-viewer-close" onClick={() => setSelectedGalleryRecord(null)}>
              Close
            </button>
            <div className="record-image-viewer-photo">
              <img className="record-image-viewer-image" src={selectedGalleryRecord.image} alt={selectedGalleryRecord.title} />
            </div>
            <div className="record-image-viewer-caption">
              <h2 id="record-image-viewer-title">{addDiscretionaryHyphens(selectedGalleryRecord.title)}</h2>
              <time>{selectedGalleryRecord.date}</time>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

function QuestModal({ success, boss, error, theme, comment, sparks, onClose, onComplete, onStartNewGoal }: { success: boolean; boss: boolean; error?: string; theme: Theme; comment: string; sparks: number; onClose: () => void; onComplete: () => void; onStartNewGoal: () => boolean }) {
  return createPortal(
    <div className={`quest-modal theme-${theme}${success ? " success" : ""}${boss ? " boss" : ""}`} role="dialog" aria-modal="true">
      <div className="quest-modal-panel">
        {!success && <button className="quest-modal-close" type="button" aria-label="Close quest" onClick={onClose}>×</button>}
        {!success && <div className="eyebrow">{boss ? "CHAPTER CHALLENGE" : "CURRENT QUEST"}</div>}
        {error && <p className="progress-storage-error" role="alert">{error}</p>}
        {success ? (
          <QuestCompletionScreen boss={boss} comment={comment} sparks={sparks} onContinue={onClose} onStartNewGoal={onStartNewGoal} />
        ) : <button className="complete-quest-btn" type="button" onClick={onComplete}>{boss ? "Complete chapter challenge" : "Mark quest complete"}</button>}
      </div>
    </div>,
    document.body,
  );
}

function QuestCompletionConfetti({ journey }: { journey: boolean }) {
  return (
    <div className={journey ? "journey-finale-confetti" : "quest-completion-confetti"} aria-hidden="true">
      {Array.from({ length: 36 }, (_, index) => (
        <i key={index} style={{ left: `${(index * 37) % 100}%`, animationDelay: `${(index % 9) * -.34}s`, animationDuration: `${3 + (index % 4) * .55}s` }} />
      ))}
    </div>
  );
}

function QuestCompletionScreen({ boss, comment, sparks, onContinue, onStartNewGoal }: { boss: boolean; comment: string; sparks: number; onContinue: () => void; onStartNewGoal: () => boolean }) {
  const [startGoalError, setStartGoalError] = useState("");
  return (
    <main className={`quest-completion-screen${boss ? " is-journey-finale" : " is-quest-finale"}`} aria-label={boss ? "Overall journey completion" : "Quest completion"}>
      <QuestCompletionConfetti journey={boss} />
      <div className="quest-celebration" key={comment}>
        {boss ? <><div className="journey-finale-emblem" aria-hidden="true">✦</div><p className="journey-finale-kicker">OVERALL JOURNEY COMPLETE</p></> : <><div className="quest-completion-emblem" aria-hidden="true">✦</div><p className="quest-completion-kicker">QUEST COMPLETE</p></>}
        <h1 className="quest-completion-heading">{boss ? "Journey Complete!" : "Quest Completed!"}</h1>
        <blockquote className="quest-celebration-comment">{comment}</blockquote>
        <div className="quest-celebration-sparks"><span aria-hidden="true">✦</span><strong>+{sparks}</strong><span>Sparks earned</span></div>
        {boss ? <>
          <p className="journey-new-goal-note">You can create another goal anytime from your profile.</p>
          {startGoalError && <p className="journey-new-goal-error" role="alert">{startGoalError}</p>}
          <button className="quest-celebration-continue" type="button" onClick={() => {
            if (!onStartNewGoal()) setStartGoalError("Your completed journey couldn't be saved just now. Please try again.");
          }}>Create a new goal <span aria-hidden="true">→</span></button>
          <button className="journey-stay-button" type="button" onClick={onContinue}>Stay with this goal</button>
        </> : <button className="quest-celebration-continue" type="button" onClick={onContinue}>Continue <span aria-hidden="true">→</span></button>}
      </div>
    </main>
  );
}

function ReflectionModal({ closing, onClose }: { closing: boolean; onClose: () => void }) {
  return (
    <div className={`reflection-modal${closing ? " closing" : ""}`} role="dialog" aria-modal="true">
      <div className="reflection-modal-panel">
        <button className="reflection-close-btn" type="button" onClick={onClose}>CLOSE</button>
      </div>
    </div>
  );
}

type StoredQuestProgress = { completionHistory: QuestCompletion[] };

function getOrCreateLocalUserId() {
  try {
    const saved = window.localStorage.getItem(ACTIVE_GOAL_ID_KEY);
    if (saved) return saved;
    const userId = globalThis.crypto.randomUUID();
    window.localStorage.setItem(ACTIVE_GOAL_ID_KEY, userId);
    return userId;
  } catch {
    return "guest-local";
  }
}

function getLocalProfileValue(key: string, fallback: string) {
  try {
    return window.localStorage.getItem(key) || fallback;
  } catch {
    return fallback;
  }
}

function isQuestCompletion(value: unknown): value is QuestCompletion {
  if (!value || typeof value !== "object") return false;
  const completion = value as Partial<QuestCompletion>;
  return typeof completion.title === "string"
    && typeof completion.completedAt === "string"
    && Number.isFinite(new Date(completion.completedAt).getTime())
    && (completion.kind === "quest" || completion.kind === "chapter");
}

function loadQuestProgress(userId: string) {
  try {
    const saved = window.localStorage.getItem(`lifeos-progress-${userId}`);
    if (!saved) return { progress: { completionHistory: [] } as StoredQuestProgress, error: "" };
    const parsed: unknown = JSON.parse(saved);
    if (!parsed || typeof parsed !== "object" || !("completionHistory" in parsed)
      || !Array.isArray(parsed.completionHistory) || !parsed.completionHistory.every(isQuestCompletion)) {
      throw new Error("Saved progress has an unexpected format.");
    }
    return { progress: parsed as StoredQuestProgress, error: "" };
  } catch {
    return {
      progress: { completionHistory: [] } as StoredQuestProgress,
      error: "Your saved quest progress couldn't be loaded. Check this browser's storage and try again.",
    };
  }
}

function ProfileSheet({
  onClose,
  onDeleteData,
  onRestartTutorial,
  archives,
  activeGoalId,
  onStartNewGoal,
  onRestoreGoal,
}: {
  onClose: () => void;
  onDeleteData: () => Promise<boolean>;
  onRestartTutorial: () => void;
  archives: ArchivedGoal[];
  activeGoalId: string;
  onStartNewGoal: () => boolean;
  onRestoreGoal: (goal: ArchivedGoal) => boolean;
}) {
  const [name, setName] = useState(() => getLocalProfileValue("lifeos-username", "Guest user"));
  const [email, setEmail] = useState(() => getLocalProfileValue("lifeos-email", ""));
  const [notice, setNotice] = useState("");
  const [accountStatus, setAccountStatus] = useState<"guest" | "active" | null>(null);
  const [accountDialogOpen, setAccountDialogOpen] = useState(false);
  const [accountDialogMode, setAccountDialogMode] = useState<"create" | "signIn">("create");
  const [accountPassword, setAccountPassword] = useState("");
  const [accountBusy, setAccountBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [accountNotice, setAccountNotice] = useState("");
  const [profilePassword, setProfilePassword] = useState("");
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordNotice, setPasswordNotice] = useState("");

  useEffect(() => {
    let active = true;
    void getBackendAccountStatus().then((status) => {
      if (active) setAccountStatus(status);
    }).catch(() => {
      if (active) setAccountStatus(null);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [onClose]);

  const saveName = (value: string) => {
    const next = value.slice(0, 25);
    setName(next);
    try {
      window.localStorage.setItem("lifeos-username", next);
      setNotice("");
    } catch {
      setNotice("Your name couldn't be saved in this browser.");
    }
  };

  const saveEmail = (value: string) => {
    setEmail(value);
    try {
      window.localStorage.setItem("lifeos-email", value);
      setNotice("");
    } catch {
      setNotice("Your email couldn't be saved in this browser.");
    }
  };

  const saveProfilePassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPasswordBusy(true);
    setPasswordNotice("");
    try {
      await updateBackendPassword(profilePassword);
      setProfilePassword("");
      setPasswordNotice("Password saved. You can use it with your email to sign in to LifeOS.");
    } catch (error) {
      setPasswordNotice(error instanceof Error ? error.message : "Your password couldn't be saved. Please try again.");
    } finally {
      setPasswordBusy(false);
    }
  };

  const continueWithAccount = () => {
    setNotice("");
    setAccountNotice("");
    setAccountDialogMode("create");
    setAccountDialogOpen(true);
  };

  const createAccount = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAccountBusy(true);
    setAccountNotice("");
    try {
      const apiBase = (import.meta.env.VITE_API_BASE_URL || "http://localhost:4000").replace(/\/$/, "");
      const token = window.localStorage.getItem("lifeos-api-token-v1");
      const response = await fetch(`${apiBase}/api/auth/upgrade`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ email, password: accountPassword, username: name === "Guest user" ? undefined : name }),
      });
      const result = await response.json() as { token?: string; error?: string };
      if (!response.ok || !result.token) throw new Error(result.error || "Your account couldn't be created. Please try again.");
      window.localStorage.setItem("lifeos-api-token-v1", result.token);
      window.localStorage.setItem("lifeos-email", email);
      setAccountStatus("active");
      setAccountDialogOpen(false);
      setAccountPassword("");
      setNotice("Your account is ready. Your progress is saved.");
    } catch (error) {
      setAccountNotice(error instanceof Error ? error.message : "Your account couldn't be created. Please try again.");
    } finally {
      setAccountBusy(false);
    }
  };

  const signInWithEmail = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAccountBusy(true);
    setAccountNotice("");
    try {
      await signInWithEmailPassword(email, accountPassword);
      window.location.replace("/");
    } catch (error) {
      setAccountNotice(error instanceof Error ? error.message : "Email sign-in could not be completed.");
      setAccountBusy(false);
    }
  };

  const signInWithGoogle = async () => {
    const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;
    const callback = import.meta.env.VITE_GOOGLE_REDIRECT_URI;
    if (!clientId || !callback) {
      setAccountNotice("Google sign-in is not configured for this environment. Set VITE_GOOGLE_CLIENT_ID and VITE_GOOGLE_REDIRECT_URI, then restart the dev server or redeploy.");
      return;
    }
    setGoogleBusy(true);
    setAccountNotice("");
    const state = globalThis.crypto.randomUUID();
    try {
      await prepareGoogleSignIn();
      window.sessionStorage.setItem("lifeos-google-oauth-state", state);
      const googleAuthUrl = `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
        client_id: clientId,
        redirect_uri: callback,
        response_type: "code",
        scope: "openid email profile",
        prompt: "select_account consent",
        state,
      })}`;
      window.location.assign(googleAuthUrl);
    } catch (error) {
      window.sessionStorage.removeItem("lifeos-google-oauth-state");
      setAccountNotice(error instanceof Error ? error.message : "LifeOS could not prepare your account for Google sign-in.");
      setGoogleBusy(false);
    }
  };

  const deleteData = async () => {
    if (!window.confirm("Delete this account and all of its goals and saved data from LifeOS and this device? This can't be undone.")) return;
    setNotice("Deleting account data…");
    if (await onDeleteData()) {
      setName("Guest user");
      setEmail("");
      setNotice("Your account and all saved goal data have been deleted.");
      window.location.reload();
    } else {
      setNotice("Your account couldn't be deleted from LifeOS. Please check the backend connection and try again.");
    }
  };

  const logOut = () => {
    try {
      window.localStorage.removeItem("lifeos-api-token-v1");
      window.localStorage.removeItem(ACTIVE_GOAL_ID_KEY);
      window.localStorage.removeItem(INTRO_COMPLETE_KEY);
      window.localStorage.removeItem(ACTIVE_GOAL_ANSWERS_KEY);
      window.localStorage.removeItem(GOAL_SETUP_IN_PROGRESS_KEY);
      window.localStorage.removeItem("lifeos-username");
      window.localStorage.removeItem("lifeos-email");
      window.sessionStorage.removeItem("lifeos-google-oauth-state");
      window.location.replace("/");
    } catch {
      setNotice("LifeOS couldn't clear this browser session. Please try again.");
    }
  };

  return (
    <div className="profile-sheet-backdrop" role="presentation" onClick={onClose}>
      <section className="profile-sheet" role="dialog" aria-modal="true" aria-labelledby="profile-sheet-title" onClick={(event) => event.stopPropagation()}>
        <header className="profile-sheet-header">
          <span className="profile-sheet-avatar" aria-hidden="true">
            <svg viewBox="0 0 24 24"><circle cx="12" cy="7.5" r="3.5" /><path d="M4.5 20v-1.2a7.5 7.5 0 0 1 15 0V20z" /></svg>
          </span>
          <button className="profile-sheet-close" type="button" aria-label="Close profile" autoFocus onClick={onClose}>×</button>
        </header>
        <main className="profile-sheet-content">
          <h2 id="profile-sheet-title">{name || "Guest user"}</h2>
          {accountStatus === "guest" && <section className="guest-account-card">
            <span className="guest-account-badge">Guest account</span>
            <p>Create an account for the best LifeOS experience:</p>
            <ul><li>Keep your progress</li><li>Continue wherever you are</li><li>Build your story over time</li></ul>
            <button type="button" onClick={continueWithAccount}>Continue with an account</button>
          </section>}

          <h3 className="profile-account-heading">Account information</h3>
          <div className="profile-account-details">
            <details>
              <summary>Name <span aria-hidden="true">›</span></summary>
              <label><span>Your name</span><input value={name} maxLength={25} onChange={(event) => saveName(event.target.value)} /></label>
            </details>
            <details>
              <summary>Email <span aria-hidden="true">›</span></summary>
              <label><span>Email address</span><input type="email" value={email} onChange={(event) => saveEmail(event.target.value)} placeholder="Not added" /></label>
            </details>
            <details>
              <summary>Password <span aria-hidden="true">›</span></summary>
              {accountStatus === "active" ? <form className="profile-password-form" onSubmit={saveProfilePassword}>
                <p className="profile-sheet-note">Set or change your LifeOS password. It is securely stored and never shown here.</p>
                <label><span>New password</span><input type="password" value={profilePassword} onChange={(event) => setProfilePassword(event.target.value)} autoComplete="new-password" minLength={8} required /></label>
                <button type="submit" disabled={passwordBusy || profilePassword.length < 8}>{passwordBusy ? "Saving…" : "Save password"}</button>
                {passwordNotice && <p className="profile-password-notice" role="status">{passwordNotice}</p>}
              </form> : <p className="profile-sheet-note">Create an account first to set a LifeOS password.</p>}
            </details>
            <details>
              <summary>Account plan <span aria-hidden="true">›</span></summary>
              <p className="profile-sheet-note">{accountStatus === "guest" ? "Guest account · Your entries are stored on this device." : accountStatus === "active" ? "Signed-in account · Your LifeOS progress is linked to your account." : "Checking your account status…"}</p>
            </details>
          </div>

          <section className="profile-goal-archive" aria-label="Goal journeys">
            <button className="profile-sheet-restart-tutorial" type="button" onClick={() => {
              if (!onStartNewGoal()) setNotice("Your current goal couldn't be saved just now. Please try again.");
            }}>Start a new goal</button>
            <details>
              <summary>Past goals ({archives.filter((goal) => goal.id !== activeGoalId).length})</summary>
              <div className="profile-archived-goals">
                {archives.filter((goal) => goal.id !== activeGoalId).map((goal) => (
                  <button key={goal.id} type="button" onClick={() => {
                    if (!onRestoreGoal(goal)) setNotice("Your current goal couldn't be saved just now. Please try again.");
                  }}>
                    <strong>{goal.goal || "Untitled goal"}</strong>
                    <span>{goal.completed ? "Completed" : "In progress"} · {new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(goal.archivedAt))}</span>
                    <span>Revisit goal →</span>
                  </button>
                ))}
                {archives.filter((goal) => goal.id !== activeGoalId).length === 0 && <p>No past goals yet.</p>}
              </div>
            </details>
          </section>

          <button className="profile-sheet-restart-tutorial" type="button" onClick={onRestartTutorial}>Restart LifeOS tutorial</button>
          {notice && <p className="profile-sheet-notice" role="status">{notice}</p>}
          {accountStatus === "guest" && <button className="profile-sheet-continue" type="button" onClick={continueWithAccount}>Continue with an account</button>}
          {accountStatus === "active" && <button className="profile-sheet-logout" type="button" onClick={logOut}>Log out</button>}
          <button className="profile-sheet-delete" type="button" onClick={deleteData}>Delete account data</button>
        </main>
      </section>
      {accountDialogOpen && createPortal(<div className="account-dialog-backdrop" role="presentation" onClick={() => setAccountDialogOpen(false)}>
        <section className="account-dialog theme-dark" role="dialog" aria-modal="true" aria-labelledby="account-dialog-title" onClick={(event) => event.stopPropagation()}>
          <button className="account-dialog-close" type="button" aria-label="Close" onClick={() => setAccountDialogOpen(false)}>×</button>
          <h2 id="account-dialog-title">{accountDialogMode === "create" ? "Create your account" : "Sign in to LifeOS"}</h2>
          <p>{accountDialogMode === "create" ? "Keep your LifeOS progress wherever you go." : "Open your account and continue your progress."}</p>
          <form onSubmit={accountDialogMode === "create" ? createAccount : signInWithEmail}>
            <label>Email<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" required /></label>
            <label>Password<input type="password" value={accountPassword} onChange={(event) => setAccountPassword(event.target.value)} autoComplete={accountDialogMode === "create" ? "new-password" : "current-password"} minLength={accountDialogMode === "create" ? 8 : undefined} required /></label>
            <button className="account-dialog-submit" type="submit" disabled={accountBusy}>{accountBusy ? "Please wait…" : accountDialogMode === "create" ? "Create account" : "Sign in"}</button>
          </form>
          <button className="account-dialog-mode-toggle" type="button" onClick={() => { setAccountDialogMode((mode) => mode === "create" ? "signIn" : "create"); setAccountNotice(""); }}>
            {accountDialogMode === "create" ? "Already have an account? Sign in" : "New to LifeOS? Create an account"}
          </button>
          <div className="account-dialog-divider"><span>Or continue with</span></div>
          <button className="account-google-button" type="button" onClick={signInWithGoogle} disabled={googleBusy}><span className="google-mark" aria-hidden="true">G</span>{googleBusy ? "Connecting…" : "Continue with Google"}</button>
          {accountNotice && <p className="account-dialog-notice" role="status">{accountNotice}</p>}
        </section>
      </div>, document.body)}
    </div>
  );
}

export default function HomeScreen({ answers, tutorialReady = true, onStartNewGoal, onRestoreGoal }: Props) {
  const quest = getQuestData(answers);
  const [userId] = useState(getOrCreateLocalUserId);
  const tutorialStorageKey = `lifeos-tutorial-complete-v1-${userId}`;
  const [tutorialStep, setTutorialStep] = useState<number | null>(null);
  const [backendError, setBackendError] = useState("");
  const [lastRewardAmount, setLastRewardAmount] = useState(0);
  const [sparkBalance, setSparkBalance] = useState(() => {
    try { return Math.max(0, Number(window.localStorage.getItem(`lifeos-sparks-${userId}`)) || 0); }
    catch { return 0; }
  });
  const [shownSparkBalance, setShownSparkBalance] = useState(0);
  useEffect(() => {
    let active = true;
    void getBackendSparkBalance().then((balance) => {
      if (!active) return;
      setSparkBalance(balance);
      try { window.localStorage.setItem(`lifeos-sparks-${userId}`, String(balance)); } catch { /* The server remains the source of truth. */ }
    }).catch(() => { /* Keep the cached balance visible if the API is temporarily unavailable. */ });
    return () => { active = false; };
  }, [userId]);
  const [sparkReward, setSparkReward] = useState<SparkReward | null>(null);
  const sparkRewardSequence = useRef(0);
  const pendingSparkUnitsRef = useRef(0);
  const sparkCountTimerRef = useRef<number | null>(null);
  useEffect(() => () => {
    if (sparkCountTimerRef.current !== null) window.clearInterval(sparkCountTimerRef.current);
  }, []);
  const earnSparks = (pieces: SparkPiece[], source: HTMLElement | null, staggerMs = SPARK_STAGGER_MS, finale = false) => {
    const amount = pieces.reduce((sum, piece) => sum + piece.value, 0);
    if (amount <= 0) return;
    const nextBalance = sparkBalance + amount;
    setSparkBalance(nextBalance);
    if (sparkCountTimerRef.current !== null) window.clearInterval(sparkCountTimerRef.current);
    sparkCountTimerRef.current = null;
    pendingSparkUnitsRef.current = amount;
    setShownSparkBalance(0);
    try { window.localStorage.setItem(`lifeos-sparks-${userId}`, String(nextBalance)); } catch { /* Keep this session's progress visible if storage is unavailable. */ }
    const rect = source?.getBoundingClientRect();
    sparkRewardSequence.current += 1;
    setSparkReward({
      id: sparkRewardSequence.current,
      pieces,
      total: amount,
      origin: rect ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 } : { x: window.innerWidth / 2, y: window.innerHeight / 2 },
      staggerMs,
      finale,
    });
    sparkCountTimerRef.current = window.setInterval(() => {
      if (pendingSparkUnitsRef.current <= 0) {
        if (sparkCountTimerRef.current !== null) window.clearInterval(sparkCountTimerRef.current);
        sparkCountTimerRef.current = null;
        return;
      }
      pendingSparkUnitsRef.current -= 1;
      setShownSparkBalance((balance) => balance + 1);
    }, Math.max(1, SPARK_COUNT_UP_DURATION_MS / amount));
  };
  const dismissSparkReward = useCallback(() => {
    setSparkReward(null);
    if (sparkCountTimerRef.current !== null) window.clearInterval(sparkCountTimerRef.current);
    sparkCountTimerRef.current = null;
    pendingSparkUnitsRef.current = 0;
    setShownSparkBalance(0);
  }, []);
  useEffect(() => {
    if (!sparkReward || shownSparkBalance < sparkReward.total) return;
    const timer = window.setTimeout(dismissSparkReward, SPARK_REWARD_HOLD_MS);
    return () => window.clearTimeout(timer);
  }, [sparkReward, shownSparkBalance, dismissSparkReward]);
  const [signupDetails] = useState(() => {
    const key = `lifeos-signup-date-${userId}`;
    const createdAt = new Date().toISOString();
    try {
      const saved = window.localStorage.getItem(key);
      if (saved && Number.isFinite(new Date(saved).getTime())) return { date: saved, error: "" };
      window.localStorage.setItem(key, createdAt);
      return { date: createdAt, error: "" };
    } catch {
      return { date: createdAt, error: "Your journey start date couldn't be saved in this browser." };
    }
  });
  const signupDate = signupDetails.date;
  const signupStorageError = signupDetails.error;
  const [initialQuestProgress] = useState(() => loadQuestProgress(userId));
  const [questProgress, setQuestProgress] = useState(initialQuestProgress.progress);
  const backendQuestTitles = quest.nodes.map((node) => node.title).join("\n");
  useEffect(() => {
    let active = true;
    void getBackendQuestProgress(userId, backendQuestTitles.split("\n").filter(Boolean), "Meet the chapter challenge").then((progress) => {
      if (!active) return;
      setQuestProgress(progress);
      try { window.localStorage.setItem("lifeos-progress-" + userId, JSON.stringify(progress)); } catch { /* The backend remains the source of truth. */ }
    }).catch(() => { /* Keep the browser cache visible if the API is temporarily unavailable. */ });
    return () => { active = false; };
  }, [userId, backendQuestTitles]);
  const [progressStorageError, setProgressStorageError] = useState(initialQuestProgress.error);
  const [archivedGoals] = useState(loadArchivedGoals);
  const [profileOpen, setProfileOpen] = useState(false);
  const profileButtonRef = useRef<HTMLButtonElement>(null);
  const [activeNav, setActiveNav] = useState("HOME");
  const navigateTo = (destination: string) => {
    if (destination === activeNav) return;

    const startViewTransition = (document as ViewTransitionDocument).startViewTransition;
    if (!startViewTransition || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setActiveNav(destination);
      return;
    }

    try {
      startViewTransition.call(document, () => setActiveNav(destination));
    } catch {
      setActiveNav(destination);
    }
  };
  const theme: Theme = "dark";

  useLayoutEffect(() => {
    if (!tutorialReady || tutorialStep !== null) return;
    let completed = false;
    try { completed = window.localStorage.getItem(tutorialStorageKey) === "true"; } catch {
      try { completed = window.sessionStorage.getItem(tutorialStorageKey) === "true"; } catch { /* Start the tutorial when storage is unavailable. */ }
    }
    if (!completed) setTutorialStep(1);
  }, [tutorialReady, tutorialStep, tutorialStorageKey]);

  useLayoutEffect(() => {
    if (tutorialStep === null) return;
    const nextScreen = tutorialScreenForStep(tutorialStep);
    if (activeNav !== nextScreen) setActiveNav(nextScreen);
  }, [tutorialStep, activeNav]);

  const finishTutorial = () => {
    try { window.localStorage.setItem(tutorialStorageKey, "true"); } catch {
      try { window.sessionStorage.setItem(tutorialStorageKey, "true"); } catch { /* Keep the tutorial dismissed for this render. */ }
    }
    setActiveNav("HOME");
    setTutorialStep(null);
  };

  const restartTutorial = () => {
    setProfileOpen(false);
    setActiveNav("HOME");
    setTutorialStep(1);
  };

  const tutorialOverlay = tutorialStep !== null ? (
    <LifeOSTutorial
      step={tutorialStep}
      theme={theme}
      onBack={() => setTutorialStep((current) => current === null ? null : Math.max(1, current - 1))}
      onNext={() => setTutorialStep((current) => current === null ? null : current + 1)}
      onSkip={finishTutorial}
      onFinish={finishTutorial}
    />
  ) : null;
  const [questModal, setQuestModal] = useState<"closed" | "open" | "boss-open" | "success" | "boss-success">("closed");
  const [completionComment, setCompletionComment] = useState(QUEST_COMPLETION_COMMENTS[0]);
  const [reflectionModal, setReflectionModal] = useState<"closed" | "open" | "closing">("closed");
  const [whyOpen, setWhyOpen] = useState(false);
  const [isHolding, setIsHolding] = useState(false);
  const [selectedQuestIndex, setSelectedQuestIndex] = useState(0);
  const questCardRef = useRef<HTMLElement>(null);
  const [traceGeometry, setTraceGeometry] = useState<QuestTraceGeometry>({
    width: 100,
    height: 100,
    borderTop: 1,
    borderLeft: 1,
    radii: {
      topLeft: { x: 19, y: 19 },
      topRight: { x: 19, y: 19 },
      bottomRight: { x: 19, y: 19 },
      bottomLeft: { x: 19, y: 19 },
    },
  });
  const questRouteRef = useRef<SVGPathElement>(null);
  const questDotRef = useRef<SVGCircleElement>(null);
  const questHoldFrameRef = useRef<number | null>(null);
  const questTraceCompleteRef = useRef(false);

  useEffect(() => {
    document.documentElement.dataset.lifeosTheme = theme;
  }, [theme]);

  useLayoutEffect(() => {
    if (activeNav !== "HOME") return;
    const card = questCardRef.current;
    if (!card) return;

    const updateTraceGeometry = () => {
      const geometry = measureQuestTraceGeometry(card);
      if (geometry) setTraceGeometry(geometry);
    };

    updateTraceGeometry();
    const observer = new ResizeObserver(updateTraceGeometry);
    observer.observe(card);
    window.addEventListener("resize", updateTraceGeometry);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", updateTraceGeometry);
    };
  }, [activeNav]);

  useLayoutEffect(() => {
    const path = questRouteRef.current;
    if (!path) return;
    const pathLength = path.getTotalLength();
    path.style.strokeDasharray = `${pathLength} ${pathLength}`;
    if (questHoldFrameRef.current === null) {
      const dot = questDotRef.current;
      if (dot) setQuestTraceProgress(path, dot, 0);
    }
  }, [activeNav, selectedQuestIndex, traceGeometry]);

  useEffect(() => () => {
    if (questHoldFrameRef.current !== null) {
      window.cancelAnimationFrame(questHoldFrameRef.current);
    }
  }, []);

  useEffect(() => {
    if (reflectionModal !== "closing") return;
    const timer = window.setTimeout(() => setReflectionModal("closed"), 220);
    return () => window.clearTimeout(timer);
  }, [reflectionModal]);

  useEffect(() => {
    if (!whyOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setWhyOpen(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [whyOpen]);

  const completionHistory = questProgress.completionHistory;
  const completedQuestTitles = completionHistory
    .filter((completion) => completion.kind === "quest")
    .slice(0, quest.nodes.length)
    .map((completion) => completion.title);
  const completedCount = completedQuestTitles.length;
  const bossCompleted = completionHistory.some((completion) => completion.kind === "chapter");
  const homeStorageNotice = progressStorageError || signupStorageError;
  const totalJourneySteps = quest.nodes.length + 2;
  const currentJourneyStep = Math.min(completedCount + (bossCompleted ? 1 : 0) + 1, totalJourneySteps);
  const progressPct = (currentJourneyStep / totalJourneySteps) * 100;
  const progressPercent = Math.round(progressPct);

  const canAccessBoss = completedCount === quest.nodes.length && !bossCompleted;
  const selectedIsTask = selectedQuestIndex < quest.nodes.length;
  const selectedIsBoss = selectedQuestIndex === quest.nodes.length;
  const selectedIsReflection = selectedQuestIndex === quest.nodes.length + 1;
  const selectedIsComplete = selectedIsTask && selectedQuestIndex < completedCount || selectedIsBoss && bossCompleted;
  useEffect(() => {
    if (!selectedIsComplete) return;
    const completedIndex = selectedQuestIndex;
    const timer = window.setTimeout(() => {
      setSelectedQuestIndex((index) => index === completedIndex
        ? Math.min(index + 1, quest.nodes.length + 1)
        : index);
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [selectedIsComplete, selectedQuestIndex, quest.nodes.length]);
  const selectedIsCurrent = selectedIsTask && selectedQuestIndex === completedCount || selectedIsBoss && canAccessBoss || selectedIsReflection && bossCompleted;
  const selectedIsLocked = !selectedIsComplete && !selectedIsCurrent;
  const selectedStep = selectedIsTask ? quest.nodes[selectedQuestIndex] : null;
  const selectedTitle = selectedStep?.title ?? (selectedIsBoss ? "Meet the chapter challenge" : "Look back with intention");
  const selectedReason = selectedStep?.reason ?? (selectedIsBoss ? "Bring the pieces together and notice how far you've come." : "A moment of reflection helps you carry the useful parts forward.");

  if (activeNav === "MISSIONS") {
    return <><MissionsScreen theme={theme} onNavigate={navigateTo} onEarnSparks={earnSparks} /><SparkRewardPanel key="spark-reward-host" reward={sparkReward} balance={shownSparkBalance} screenKey={activeNav} />{tutorialOverlay}</>;
  }
  if (activeNav === "RECORDS") {
    return (
      <>
      <RecordsScreen
        theme={theme}
        onNavigate={navigateTo}
        userId={userId}
        signupDate={signupDate}
        signupStorageError={signupStorageError}
        progressStorageError={progressStorageError}
        goal={quest.title}
        chapter={quest.chapter}
        progressPercent={progressPercent}
        completedQuestTitles={completedQuestTitles}
        completionHistory={completionHistory}
        sparks={sparkBalance}
      />
      <SparkRewardPanel key="spark-reward-host" reward={sparkReward} balance={shownSparkBalance} screenKey={activeNav} />
      {tutorialOverlay}
      </>
    );
  }

  const saveAndSwitchGoal = (nextId: string) => archiveGoalAndActivate({
    currentId: userId,
    nextId,
    answers: {
      goal: quest.title,
      startingPoint: typeof answers[2] === "string" ? answers[2] : "",
      obstacle: typeof answers[3] === "string" ? answers[3] : "",
    },
    createdAt: signupDate,
    completed: questProgress.completionHistory.some((completion) => completion.kind === "chapter"),
  });

  const startNewGoal = () => {
    const nextId = createGoalId();
    if (!saveAndSwitchGoal(nextId)) return false;
    onStartNewGoal?.(userId);
    return true;
  };

  const restoreArchivedGoal = (goal: ArchivedGoal) => {
    if (!saveAndSwitchGoal(goal.id)) return false;
    onRestoreGoal?.(goal);
    return true;
  };

  const saveQuestCompletion = (completion: QuestCompletion) => {
    const nextProgress = { completionHistory: [...completionHistory, completion] };
    try {
      window.localStorage.setItem(`lifeos-progress-${userId}`, JSON.stringify(nextProgress));
      setQuestProgress(nextProgress);
      setProgressStorageError("");
      return true;
    } catch {
      setProgressStorageError("Your quest couldn't be recorded. Check this browser's storage and try again.");
      return false;
    }
  };

  const deleteLocalUserData = async () => {
    try {
      await deleteBackendAccount();
      const journeyIds = new Set([userId, ...archivedGoals.map((goal) => goal.id)]);
      journeyIds.forEach((journeyId) => {
        window.localStorage.removeItem(`lifeos-records-${journeyId}`);
        window.localStorage.removeItem(`lifeos-record-stars-${journeyId}`);
        window.localStorage.removeItem(`lifeos-reflections-${journeyId}`);
        window.localStorage.removeItem(`lifeos-measurements-${journeyId}`);
        window.localStorage.removeItem(`lifeos-progress-${journeyId}`);
        window.localStorage.removeItem(`lifeos-sparks-${journeyId}`);
        window.localStorage.removeItem(`lifeos-tutorial-complete-v1-${journeyId}`);
        window.localStorage.removeItem(`lifeos-signup-date-${journeyId}`);
      });
      clearArchivedGoalIndex();
      window.localStorage.removeItem(ACTIVE_GOAL_ID_KEY);
      window.localStorage.removeItem(INTRO_COMPLETE_KEY);
      window.localStorage.removeItem(ACTIVE_GOAL_ANSWERS_KEY);
      window.localStorage.removeItem(GOAL_SETUP_IN_PROGRESS_KEY);
      window.localStorage.removeItem("lifeos-username");
      window.localStorage.removeItem("lifeos-email");
      setQuestProgress({ completionHistory: [] });
      setSparkBalance(0);
      setShownSparkBalance(0);
      setProgressStorageError("");
      return true;
    } catch {
      return false;
    }
  };

  const completeSelectedQuest = async () => {
    setBackendError("");
    try {
      const reward = selectedIsBoss
        ? await completeBackendMainQuest(userId)
        : await completeBackendMission(userId, selectedTitle);
      const rewardAmount = reward.sparks;
      const rewardPieces = makeSparkPieces(rewardAmount);
      setLastRewardAmount(rewardAmount);
      setCompletionComment(QUEST_COMPLETION_COMMENTS[Math.floor(Math.random() * QUEST_COMPLETION_COMMENTS.length)]);
      if (selectedIsBoss) {
        if (!saveQuestCompletion({ title: selectedTitle, completedAt: new Date().toISOString(), kind: "chapter" })) {
          setBackendError("The backend recorded this completion, but this browser could not save the celebration state.");
          setQuestModal("boss-open");
          return;
        }
        earnSparks(rewardPieces, questCardRef.current, 16, true);
        setSelectedQuestIndex(quest.nodes.length + 1);
        setQuestModal("boss-success");
        return;
      }
      if (!saveQuestCompletion({ title: selectedTitle, completedAt: new Date().toISOString(), kind: "quest" })) {
        setBackendError("The backend recorded this completion, but this browser could not save the celebration state.");
        setQuestModal("open");
        return;
      }
      earnSparks(rewardPieces, questCardRef.current);
      setSelectedQuestIndex((index) => Math.min(index + 1, quest.nodes.length));
      setQuestModal("success");
    } catch (error) {
      setBackendError(error instanceof Error ? error.message : "The backend could not save this completion.");
      setQuestModal(selectedIsBoss ? "boss-open" : "open");
    }
  };

  const replayJourneyFinale = () => {
    setCompletionComment(QUEST_COMPLETION_COMMENTS[Math.floor(Math.random() * QUEST_COMPLETION_COMMENTS.length)]);
    earnSparks(makeSparkPieces(50), questCardRef.current, 16, true);
    setQuestModal("boss-success");
  };

  const resetQuestTrace = () => {
    if (questHoldFrameRef.current !== null) {
      window.cancelAnimationFrame(questHoldFrameRef.current);
      questHoldFrameRef.current = null;
    }
    const path = questRouteRef.current;
    const dot = questDotRef.current;
    if (path && dot) setQuestTraceProgress(path, dot, 0);
    questTraceCompleteRef.current = false;
    setIsHolding(false);
  };

  const finishQuestHold = (event?: React.PointerEvent<HTMLButtonElement>) => {
    const releasedOnTarget = !event || isPointWithinElement(event.currentTarget, event.clientX, event.clientY);
    const completedTrace = questTraceCompleteRef.current && releasedOnTarget;
    resetQuestTrace();
    if (!completedTrace) return;
    if (!selectedIsCurrent) return;
    if (selectedIsReflection) {
      if (bossCompleted) replayJourneyFinale();
      else setReflectionModal("open");
      return;
    }
    if (selectedIsTask || selectedIsBoss) {
      completeSelectedQuest();
    }
  };

  const startQuestHold = (event?: React.PointerEvent<HTMLButtonElement>) => {
    if ((event && event.button !== 0) || questHoldFrameRef.current !== null || isHolding) return;
    const path = questRouteRef.current;
    const dot = questDotRef.current;
    if (!path || !dot) return;

    const card = questCardRef.current;
    const currentGeometry = card ? measureQuestTraceGeometry(card) : null;
    const svg = path.ownerSVGElement;
    if (currentGeometry && svg) {
      applyQuestTraceGeometry(svg, path, currentGeometry);
      setTraceGeometry(currentGeometry);
    }

    setIsHolding(true);
    questTraceCompleteRef.current = false;
    setQuestTraceProgress(path, dot, 0);

    let startedAt: number | null = null;
    const drawTrace = (timestamp: number) => {
      if (startedAt === null) startedAt = timestamp;
      const progress = Math.min(1, (timestamp - startedAt) / QUEST_TRACE_DURATION_MS);
      setQuestTraceProgress(path, dot, progress);

      if (progress === 1) {
        questTraceCompleteRef.current = true;
        questHoldFrameRef.current = null;
      } else {
        questHoldFrameRef.current = window.requestAnimationFrame(drawTrace);
      }
    };

    questHoldFrameRef.current = window.requestAnimationFrame(drawTrace);
  };

  const cancelQuestHold = () => resetQuestTrace();

  return (
    <>
    <div className={`home-shell home-redesign theme-${theme}`}>
      <div className="home-frame">
        <header className="home-progress">
          <button ref={profileButtonRef} className="home-profile-button" type="button" aria-label="Open profile" aria-haspopup="dialog" aria-expanded={profileOpen} onClick={() => setProfileOpen(true)}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="7.5" r="3.5" /><path d="M4.5 20v-1.2a7.5 7.5 0 0 1 15 0V20z" /></svg>
          </button>
          <h1 className="home-goal" data-tutorial-target="home-goal">I will <strong>{quest.title}</strong>.</h1>
          <div className="home-progress-copy">
            <span>OVERALL JOURNEY · {progressPercent}%</span>
          </div>
          <div className="home-progress-track" role="progressbar" aria-label="Overall journey progress" aria-valuenow={progressPercent} aria-valuemax={100} aria-valuetext={`Step ${currentJourneyStep} of ${totalJourneySteps}`}>
            <span style={{ width: `${progressPct}%` }} />
          </div>
        </header>

        <section className="home-chapter" aria-label="Current chapter">
          <span>CHAPTER {currentJourneyStep}/{totalJourneySteps}</span>
          <h2>{quest.chapter}</h2>
        </section>

        <main className="quest-stage" aria-label="Current quest">
          <article ref={questCardRef} data-tutorial-target="home-challenge" className={`quest-card${selectedIsBoss ? " boss-card" : ""}${selectedIsLocked ? " locked-card" : ""}${selectedIsComplete ? " completed-card" : ""}`}>
            <h2>{selectedTitle}</h2>
            {selectedIsComplete ? (
              <span className="quest-complete-label">✓ &nbsp; QUEST COMPLETE</span>
            ) : selectedIsLocked ? (
              <p className="quest-card-notice">Complete the earlier quests to unlock this step.</p>
            ) : (
              <button
                className={`quest-hold-target${isHolding ? " is-holding" : ""}`}
                type="button"
                aria-label={`Press and hold to begin: ${selectedTitle}`}
                aria-pressed={isHolding}
                onPointerDown={startQuestHold}
                onPointerMove={(event) => {
                  if ((questHoldFrameRef.current !== null || questTraceCompleteRef.current) && !isPointWithinElement(event.currentTarget, event.clientX, event.clientY)) cancelQuestHold();
                }}
                onPointerLeave={cancelQuestHold}
                onPointerUp={(event) => finishQuestHold(event)}
                onPointerCancel={cancelQuestHold}
                onLostPointerCapture={cancelQuestHold}
                onKeyDown={(event) => {
                  if ((event.key === " " || event.key === "Enter") && !event.repeat) {
                    event.preventDefault();
                    startQuestHold();
                  }
                }}
                onKeyUp={(event) => {
                  if (event.key === " " || event.key === "Enter") {
                    event.preventDefault();
                    finishQuestHold();
                  }
                }}
                onBlur={cancelQuestHold}
              >
                <svg
                  viewBox={`0 0 ${traceGeometry.width} ${traceGeometry.height}`}
                  aria-hidden="true"
                  style={{
                    inset: "auto",
                    left: `${-traceGeometry.borderLeft / 2}px`,
                    top: `${-traceGeometry.borderTop / 2}px`,
                    width: `${traceGeometry.width}px`,
                    height: `${traceGeometry.height}px`,
                  }}
                >
                  <path
                    className="quest-hold-route"
                    ref={questRouteRef}
                    d={getQuestTracePath(traceGeometry)}
                  />
                  <circle
                    className="quest-hold-dot"
                    ref={questDotRef}
                    cx={traceGeometry.radii.topLeft.x}
                    cy="0"
                    r="2.25"
                  />
                </svg>
              </button>
            )}
          </article>
          {!selectedIsComplete && <p className={`home-hold-label${isHolding ? " is-holding" : ""}`}>{isHolding ? "KEEP HOLDING" : selectedIsReflection && bossCompleted ? "PRESS AND HOLD TO REPLAY · +50 SPARKS" : "PRESS AND HOLD TO BEGIN"}</p>}
          <button className="why-matters-button" type="button" onClick={() => setWhyOpen(true)}>
            <svg className="why-bulb" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18h6m-5 3h4m-2-20a7 7 0 0 0-4 12.7c.8.5 1 1.3 1 2.3h6c0-1 .2-1.8 1-2.3A7 7 0 0 0 12 1Z" /><path d="M12 1v-1m8 4 1-.6M4 4l-1-.6M22 12h1M1 12H0" /></svg>
            <span>Why this matters?</span>
            <span className="why-chevron" aria-hidden="true">›</span>
          </button>
        </main>

        <BottomNav active={activeNav} onSelect={navigateTo} theme={theme} />
        {homeStorageNotice && <p className="home-storage-error" role="alert">{homeStorageNotice}</p>}
        {profileOpen && <ProfileSheet
          onClose={() => { setProfileOpen(false); profileButtonRef.current?.focus(); }}
          onDeleteData={deleteLocalUserData}
          onRestartTutorial={restartTutorial}
          archives={archivedGoals}
          activeGoalId={userId}
          onStartNewGoal={startNewGoal}
          onRestoreGoal={restoreArchivedGoal}
        />}

        {questModal !== "closed" && (
          <QuestModal
            success={questModal === "success" || questModal === "boss-success"}
            boss={questModal === "boss-open" || questModal === "boss-success"}
            error={backendError || progressStorageError}
            theme={theme}
            comment={completionComment}
            sparks={lastRewardAmount}
            onClose={() => setQuestModal("closed")}
            onComplete={completeSelectedQuest}
            onStartNewGoal={startNewGoal}
          />
        )}

        {reflectionModal !== "closed" && (
          <ReflectionModal closing={reflectionModal === "closing"} onClose={() => setReflectionModal("closing")} />
        )}

        {whyOpen && (
          <div className="why-matters-overlay" role="presentation" onClick={() => setWhyOpen(false)}>
            <section className="why-matters-sheet" role="dialog" aria-modal="true" aria-labelledby="why-matters-title" onClick={(event) => event.stopPropagation()}>
              <button className="why-matters-close" type="button" aria-label="Close" onClick={() => setWhyOpen(false)}>×</button>
              <h2 id="why-matters-title">{selectedTitle}</h2>
              <h3>Why this matters?</h3>
              <p>{selectedReason}</p>
            </section>
          </div>
        )}

      </div>
    </div>
    <SparkRewardPanel key="spark-reward-host" reward={sparkReward} balance={shownSparkBalance} screenKey={activeNav} />
    {tutorialOverlay}
    </>
  );
}
