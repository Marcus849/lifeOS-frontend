import { ACTIVE_GOAL_ANSWERS_KEY, ACTIVE_GOAL_ID_KEY, GOAL_SETUP_IN_PROGRESS_KEY, INTRO_COMPLETE_KEY, clearArchivedGoalIndex, loadArchivedGoals } from "./goal-journeys";

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || "http://localhost:4000").replace(/\/$/, "");
const backendUrl = new URL(API_BASE_URL);
const isLoopbackBackend = backendUrl.hostname === "localhost" || backendUrl.hostname === "127.0.0.1";
const needsLoopbackPermission = window.location.protocol === "https:" && isLoopbackBackend;
export const usesLoopbackBackendFromHttps = needsLoopbackPermission;

// On an HTTPS Netlify page, browsers that implement Local Network Access require
// the request to declare that its HTTP target is the user's loopback device.
export function apiFetch(input: RequestInfo | URL, init: RequestInit = {}) {
  const targetAddressSpace = needsLoopbackPermission ? { targetAddressSpace: "loopback" } : {};
  return fetch(input, { ...init, ...targetAddressSpace } as RequestInit);
}
// The client ID is public OAuth configuration, so the Netlify preview can use
// the same client even when its build does not have VITE_* variables configured.
export const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID || "980281715681-94un2j8tsjid2qlstf3qvvn222dqslj3.apps.googleusercontent.com";
const currentOriginCallback = `${window.location.origin}/auth/google/callback`;
const isLocalDevelopmentHost = window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1";
export const GOOGLE_REDIRECT_URI = isLocalDevelopmentHost
  ? import.meta.env.VITE_GOOGLE_REDIRECT_URI || currentOriginCallback
  : currentOriginCallback;
const TOKEN_KEY = "lifeos-api-token-v1";
const PENDING_GOAL_KEY = "lifeos-pending-backend-goal-v1";

type ApiErrorBody = { error?: string };
export type GoalSetupInput = { goal: string; startingPoint: string; obstacle: string };

export async function checkBackendHealth() {
  const response = await apiFetch(`${API_BASE_URL}/health`, { cache: "no-store" });
  if (!response.ok) return false;
  const result = await response.json() as { status?: string };
  return result.status === "ok";
}

async function request<T>(path: string, init: RequestInit = {}, authenticated = true): Promise<T> {
  const token = authenticated ? localStorage.getItem(TOKEN_KEY) : null;
  const response = await apiFetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: {
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...init.headers,
    },
  });
  if (!response.ok) {
    let message = `LifeOS API request failed (${response.status})`;
    try { message = (await response.json() as ApiErrorBody).error || message; } catch { /* Use the HTTP status when the response is not JSON. */ }
    throw new Error(message);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

let guestSessionPromise: Promise<void> | null = null;
async function ensureGuestSession() {
  if (localStorage.getItem(TOKEN_KEY)) return;
  if (!guestSessionPromise) {
    guestSessionPromise = request<{ token: string }>("/api/auth/guest", { method: "POST", body: JSON.stringify({}) }, false)
      .then((session) => { localStorage.setItem(TOKEN_KEY, session.token); })
      .finally(() => { guestSessionPromise = null; });
  }
  await guestSessionPromise;
}

export async function prepareGoogleSignIn() {
  await ensureGuestSession();
}

export async function updateBackendPassword(password: string) {
  await ensureGuestSession();
  await request<{ saved: boolean }>("/api/auth/password", {
    method: "PUT",
    body: JSON.stringify({ password }),
  });
}

export async function getBackendAccountStatus() {
  await ensureGuestSession();
  const result = await request<{ user: { accountStatus: string } }>("/api/auth/me");
  return result.user.accountStatus === "guest" ? "guest" as const : "active" as const;
}

export type BackendUserMission = {
  id: number;
  title: string;
  notes: string;
  type: "Task" | "Habit" | "Daily";
  category: string;
  rank: string;
  dueDate: string | null;
  completed: boolean;
  checklist: Array<{ id: number; text: string; completed: boolean }>;
};

export type UserMissionInput = {
  title: string;
  notes?: string;
  type: BackendUserMission["type"];
  category?: string;
  rank?: string;
  dueDate?: string | null;
  checklist?: Array<{ text: string; completed?: boolean }>;
};

export async function getBackendUserMissions() {
  await ensureGuestSession();
  return request<BackendUserMission[]>("/api/user-missions");
}

export async function createBackendUserMission(mission: UserMissionInput) {
  await ensureGuestSession();
  return request<BackendUserMission>("/api/user-missions", { method: "POST", body: JSON.stringify(mission) });
}

export async function updateBackendUserMission(id: string, mission: Partial<UserMissionInput>) {
  await ensureGuestSession();
  return request<BackendUserMission>(`/api/user-missions/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(mission) });
}

export async function deleteBackendUserMission(id: string) {
  await ensureGuestSession();
  return request<void>(`/api/user-missions/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export async function setBackendUserMissionCompletion(id: string, completed: boolean) {
  await ensureGuestSession();
  const result = await request<{ mission: BackendUserMission }>(`/api/user-missions/${encodeURIComponent(id)}/completion`, {
    method: "PUT",
    body: JSON.stringify({ completed }),
  });
  return result.mission;
}

type AuthenticatedAccount = {
  token: string;
  user?: { id?: number; email?: string | null; username?: string };
  guestDataDiscarded?: boolean;
  accountSwitched?: boolean;
};

async function activateAuthenticatedAccount(result: AuthenticatedAccount) {
  if (result.accountSwitched || result.guestDataDiscarded) {
    const previousGoalIds = new Set([
      localStorage.getItem(ACTIVE_GOAL_ID_KEY),
      ...loadArchivedGoals().map((goal) => goal.id),
    ].filter((id): id is string => Boolean(id)));
    for (const previousGoalId of previousGoalIds) {
      for (const key of [
        `lifeos-records-${previousGoalId}`,
        `lifeos-record-stars-${previousGoalId}`,
        `lifeos-reflections-${previousGoalId}`,
        `lifeos-measurements-${previousGoalId}`,
        `lifeos-progress-${previousGoalId}`,
        `lifeos-sparks-${previousGoalId}`,
        `lifeos-tutorial-complete-v1-${previousGoalId}`,
        `lifeos-signup-date-${previousGoalId}`,
      ]) localStorage.removeItem(key);
    }
    clearArchivedGoalIndex();
    localStorage.removeItem(PENDING_GOAL_KEY);
    localStorage.removeItem(ACTIVE_GOAL_ID_KEY);
    localStorage.removeItem(ACTIVE_GOAL_ANSWERS_KEY);
    localStorage.removeItem(INTRO_COMPLETE_KEY);
    localStorage.removeItem(GOAL_SETUP_IN_PROGRESS_KEY);
  }

  localStorage.setItem(TOKEN_KEY, result.token);
  if (result.user?.email) localStorage.setItem("lifeos-email", result.user.email);
  if (result.user?.username) localStorage.setItem("lifeos-username", result.user.username);

  let goals: Array<{
    id: string;
    title: string;
    startingPoint?: string | null;
    obstacle?: string | null;
    status: string;
  }> = [];
  try {
    goals = await request<typeof goals>("/api/goals");
  } catch {
    // Sign-in has succeeded; if goals are unavailable, let LifeOS open the intro.
  }
  const activeGoal = goals.find((goal) => goal.status === "active") ?? goals[0];
  if (activeGoal) {
    localStorage.setItem(ACTIVE_GOAL_ID_KEY, activeGoal.id);
    localStorage.setItem(ACTIVE_GOAL_ANSWERS_KEY, JSON.stringify({
      goal: activeGoal.title,
      startingPoint: activeGoal.startingPoint ?? "",
      obstacle: activeGoal.obstacle ?? "",
    }));
    localStorage.setItem(INTRO_COMPLETE_KEY, "true");
    localStorage.removeItem(GOAL_SETUP_IN_PROGRESS_KEY);
  } else {
    localStorage.removeItem(ACTIVE_GOAL_ID_KEY);
    localStorage.removeItem(ACTIVE_GOAL_ANSWERS_KEY);
    localStorage.removeItem(INTRO_COMPLETE_KEY);
    localStorage.removeItem(GOAL_SETUP_IN_PROGRESS_KEY);
  }
}

export async function signInWithEmailPassword(email: string, password: string) {
  await ensureGuestSession();
  const token = localStorage.getItem(TOKEN_KEY);
  const response = await apiFetch(`${API_BASE_URL}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ email, password }),
  });
  const result = await response.json() as AuthenticatedAccount & { error?: string };
  if (!response.ok || !result.token) throw new Error(result.error || "Email sign-in could not be completed.");
  await activateAuthenticatedAccount(result);
}

export async function completeGoogleSignIn(code: string, state: string) {
  const expectedState = sessionStorage.getItem("lifeos-google-oauth-state");
  if (!expectedState || state !== expectedState) throw new Error("Google sign-in could not be verified. Please start again.");
  await ensureGuestSession();
  const token = localStorage.getItem(TOKEN_KEY);
  const response = await apiFetch(`${API_BASE_URL}/api/auth/google`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ code, state, redirectUri: GOOGLE_REDIRECT_URI }),
  });
  const result = await response.json() as AuthenticatedAccount & { error?: string };
  if (!response.ok || !result.token) throw new Error(result.error || "Google sign-in could not be completed.");
  sessionStorage.removeItem("lifeos-google-oauth-state");
  await activateAuthenticatedAccount(result);
}

type MissionRow = { id: string; title: string; status: string };
type Journey = { journey: unknown; chapters?: Array<{ id: string }> };
type JourneyVersion = { id: string; status: string };

async function createBackendGoalOnce(input: GoalSetupInput) {
  await ensureGuestSession();
  const normalizedGoal = input.goal.trim();
  let pending: { goal: string; id: string } | null = null;
  try { pending = JSON.parse(localStorage.getItem(PENDING_GOAL_KEY) || "null") as typeof pending; } catch { pending = null; }
  let goalId = pending?.goal === normalizedGoal ? pending.id : "";
  if (!goalId) {
    const created = await request<{ id: string }>("/api/onboarding", {
      method: "POST",
      body: JSON.stringify({ goal: normalizedGoal, startingPoint: input.startingPoint, obstacle: input.obstacle }),
    });
    goalId = created.id;
    localStorage.setItem(PENDING_GOAL_KEY, JSON.stringify({ goal: normalizedGoal, id: goalId }));
  }

  let journey = await request<Journey>(`/api/journey?goalId=${encodeURIComponent(goalId)}`);
  if (!journey.journey) {
    const versions = await request<JourneyVersion[]>(`/api/goals/${goalId}/journey-versions`);
    let proposed = versions.find((version) => version.status === "proposed");
    if (!proposed) {
      const created = await request<{ version: { id: string } }>(`/api/goals/${goalId}/journey-versions`, {
        method: "POST",
        body: JSON.stringify({
          provider: "lifeos-template",
          model: "deterministic-v1",
          promptVersion: "frontend-pathway-v1",
          changeSummary: "Starter pathway based on the goal details provided in the app.",
          mainQuest: { title: `Make meaningful progress on ${normalizedGoal}`, description: "Complete the practical steps in your pathway." },
          chapters: [{
            key: "first-steps",
            title: "Build momentum",
            description: "Turn the goal into small, practical actions.",
            weight: 1,
            milestones: [],
          }],
        }),
      });
      proposed = { id: created.version.id, status: "proposed" };
    }
    await request(`/api/goals/${goalId}/journey-versions/${proposed.id}/approve`, { method: "POST" });
    journey = await request<Journey>(`/api/journey?goalId=${encodeURIComponent(goalId)}`);
  }

  const chapterId = journey.chapters?.[0]?.id;
  if (!chapterId) throw new Error("The backend approved the goal but did not return its pathway chapter.");
  const existingMissions = await request<MissionRow[]>(`/api/missions?goalId=${encodeURIComponent(goalId)}`);
  const isBusinessGoal = /\b(business|startup|company|customers?)\b/i.test(normalizedGoal);
  const steps = [
    isBusinessGoal ? "Talk to 3 potential customers" : "Define your direction",
    "Name the friction",
    "Make a plan that fits",
    "Take one practical step",
    "Notice what changed",
    "Choose what comes next",
  ];
  for (const title of steps) {
    if (existingMissions.some((mission) => mission.title.toLowerCase() === title.toLowerCase())) continue;
    await request("/api/missions", {
      method: "POST",
      body: JSON.stringify({ goalId, chapterId, title, type: "task", difficulty: "medium" }),
    });
    existingMissions.push({ id: "created", title, status: "active" });
  }
  localStorage.setItem(ACTIVE_GOAL_ID_KEY, goalId);
  try { localStorage.removeItem(PENDING_GOAL_KEY); } catch { /* The active backend goal is already saved. */ }
  return goalId;
}

let goalSetupPromise: Promise<string> | null = null;
export function createBackendGoal(input: GoalSetupInput) {
  if (!goalSetupPromise) {
    goalSetupPromise = createBackendGoalOnce(input).finally(() => { goalSetupPromise = null; });
  }
  return goalSetupPromise;
}

export async function getBackendGoalTitle(goalId: string) {
  await ensureGuestSession();
  const snapshot = await request<{
    goal?: { title?: string; statement?: string };
    journey?: { goal?: { title?: string; statement?: string } };
  }>(`/api/journey?goalId=${encodeURIComponent(goalId)}`);
  const goal = snapshot.goal ?? snapshot.journey?.goal;
  const title = goal?.title?.trim();
  if (title) return title;
  return goal?.statement?.match(/^I will\s+(.+?)(?:[.!?]|$)/i)?.[1]?.trim() ?? "";
}

export async function deleteBackendAccount() {
  await ensureGuestSession();
  await request<void>("/api/account", {
    method: "DELETE",
    body: JSON.stringify({}),
  });
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(PENDING_GOAL_KEY);
  guestSessionPromise = null;
}

export async function getBackendQuestProgress(goalId: string, questTitles: string[], mainQuestTitle: string) {
  await ensureGuestSession();
  const [missions, goals] = await Promise.all([
    request<MissionRow[]>(`/api/missions?goalId=${encodeURIComponent(goalId)}`),
    request<Array<{ id: string; status: string }>>("/api/goals"),
  ]);
  const completedMissions = await Promise.all(questTitles.map(async (title) => {
    const mission = missions.find((item) => item.title.toLowerCase() === title.toLowerCase());
    if (!mission || mission.status !== "completed") return null;
    const completions = await request<Array<{ completedAt: string; status: string }>>(`/api/missions/${mission.id}/completions`);
    const completion = completions.find((item) => item.status === "completed");
    return completion ? { title, completedAt: completion.completedAt, kind: "quest" as const } : null;
  }));
  const history = completedMissions.filter((item): item is NonNullable<typeof item> => item !== null);
  if (goals.find((goal) => goal.id === goalId)?.status === "completed") {
    history.push({ title: mainQuestTitle, completedAt: new Date().toISOString(), kind: "chapter" });
  }
  return { completionHistory: history };
}

export async function getBackendSparkBalance() {
  await ensureGuestSession();
  const result = await request<{ total: number }>("/api/sparks");
  if (!Number.isFinite(result.total)) throw new Error("The backend returned an invalid Sparks balance.");
  return result.total;
}

export async function completeBackendMission(goalId: string, title: string) {
  await ensureGuestSession();
  const missions = await request<MissionRow[]>(`/api/missions?goalId=${encodeURIComponent(goalId)}`);
  const mission = missions.find((item) => item.title.toLowerCase() === title.toLowerCase());
  if (!mission) throw new Error(`Could not find the backend mission “${title}”.`);
  const idempotencyKey = `frontend-mission-${goalId}-${mission.id}`;
  const result = await request<{ sparks?: number; amount?: number }>(`/api/missions/${mission.id}/completions`, {
    method: "POST",
    body: JSON.stringify({ idempotencyKey }),
  });
  const sparks = result.sparks ?? result.amount;
  if (typeof sparks !== "number") throw new Error("The backend did not return the mission Sparks reward.");
  return { sparks };
}

export async function completeBackendMainQuest(goalId: string) {
  await ensureGuestSession();
  const result = await request<{ sparks?: number; amount?: number }>(`/api/goals/${goalId}/main-quest/completions`, {
    method: "POST",
    body: JSON.stringify({ idempotencyKey: `frontend-main-quest-${goalId}` }),
  });
  const sparks = result.sparks ?? result.amount;
  if (typeof sparks !== "number") throw new Error("The backend did not return the main quest Sparks reward.");
  return { sparks };
}
