const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || "http://localhost:4000").replace(/\/$/, "");
const TOKEN_KEY = "lifeos-api-token-v1";
const ACTIVE_GOAL_KEY = "lifeos-local-user-id";
const PENDING_GOAL_KEY = "lifeos-pending-backend-goal-v1";

type ApiErrorBody = { error?: string };
export type GoalSetupInput = { goal: string; startingPoint: string; obstacle: string };

export async function checkBackendHealth() {
  const response = await fetch(`${API_BASE_URL}/health`, { cache: "no-store" });
  if (!response.ok) return false;
  const result = await response.json() as { status?: string };
  return result.status === "ok";
}

async function request<T>(path: string, init: RequestInit = {}, authenticated = true): Promise<T> {
  const token = authenticated ? localStorage.getItem(TOKEN_KEY) : null;
  const response = await fetch(`${API_BASE_URL}${path}`, {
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
  localStorage.setItem(ACTIVE_GOAL_KEY, goalId);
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
