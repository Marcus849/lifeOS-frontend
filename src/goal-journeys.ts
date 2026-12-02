export type GoalAnswers = {
  goal: string;
  startingPoint: string;
  obstacle: string;
};

export type ArchivedGoal = GoalAnswers & {
  id: string;
  createdAt: string;
  archivedAt: string;
  completed: boolean;
};

export const ACTIVE_GOAL_ID_KEY = "lifeos-local-user-id";
export const INTRO_COMPLETE_KEY = "lifeos-introduction-complete-v1";
export const ACTIVE_GOAL_ANSWERS_KEY = "lifeos-active-goal-answers-v1";
export const GOAL_SETUP_IN_PROGRESS_KEY = "lifeos-goal-setup-in-progress-v1";
const ACCOUNT_ID_KEY = "lifeos-local-account-id";

function archivesKey() {
  let accountId = window.localStorage.getItem(ACCOUNT_ID_KEY);
  if (!accountId) {
    accountId = globalThis.crypto.randomUUID();
    window.localStorage.setItem(ACCOUNT_ID_KEY, accountId);
  }
  return `lifeos-goal-archives-${accountId}`;
}

function isArchivedGoal(value: unknown): value is ArchivedGoal {
  if (!value || typeof value !== "object") return false;
  const goal = value as Partial<ArchivedGoal>;
  return typeof goal.id === "string"
    && typeof goal.goal === "string"
    && typeof goal.startingPoint === "string"
    && typeof goal.obstacle === "string"
    && typeof goal.createdAt === "string"
    && typeof goal.archivedAt === "string"
    && typeof goal.completed === "boolean";
}

export function loadArchivedGoals() {
  try {
    const key = archivesKey();
    const stored = window.localStorage.getItem(key);
    if (!stored) return [] as ArchivedGoal[];
    const parsed: unknown = JSON.parse(stored);
    return Array.isArray(parsed) && parsed.every(isArchivedGoal) ? parsed as ArchivedGoal[] : [];
  } catch {
    return [] as ArchivedGoal[];
  }
}

export function clearArchivedGoalIndex() {
  try {
    window.localStorage.removeItem(archivesKey());
    window.localStorage.removeItem(ACCOUNT_ID_KEY);
    return true;
  } catch {
    return false;
  }
}

export function createGoalId() {
  return globalThis.crypto.randomUUID();
}

export function archiveGoalAndActivate(input: {
  currentId: string;
  nextId: string;
  answers: GoalAnswers;
  createdAt: string;
  completed: boolean;
}) {
  let key = "";
  let previousArchives: string | null = null;
  let previousActiveId: string | null = null;
  try {
    key = archivesKey();
    previousArchives = window.localStorage.getItem(key);
    previousActiveId = window.localStorage.getItem(ACTIVE_GOAL_ID_KEY);
    const previous = previousArchives ? JSON.parse(previousArchives) as unknown : [];
    const archives = Array.isArray(previous) && previous.every(isArchivedGoal)
      ? previous as ArchivedGoal[]
      : [];
    const archived: ArchivedGoal = {
      ...input.answers,
      id: input.currentId,
      createdAt: input.createdAt,
      archivedAt: new Date().toISOString(),
      completed: input.completed,
    };
    window.localStorage.setItem(key, JSON.stringify([archived, ...archives.filter((item) => item.id !== archived.id)]));
    window.localStorage.setItem(ACTIVE_GOAL_ID_KEY, input.nextId);
    return true;
  } catch {
    try {
      if (key) {
        if (previousArchives === null) window.localStorage.removeItem(key);
        else window.localStorage.setItem(key, previousArchives);
      }
      if (previousActiveId === null) window.localStorage.removeItem(ACTIVE_GOAL_ID_KEY);
      else window.localStorage.setItem(ACTIVE_GOAL_ID_KEY, previousActiveId);
    } catch {
      // Keep the original storage error as the operation result.
    }
    return false;
  }
}
