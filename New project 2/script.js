const STORAGE_KEY = "onlyGainsAppState";
const APP_SCHEMA_VERSION = 6;
const SUPABASE_URL = "https://gfziwhblyafgxbgptqyo.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_dpMzOIw6RUH-bi-ySBFjpA_XVfHtj-R";
const BETA_CIRCLE_ID = "c769af17-6d63-41aa-8293-a4fd74d586f8";
const DEFAULT_BETA_CIRCLE_NAME = "Only Gains Beta";
const DEFAULT_BETA_CIRCLE_INVITE_CODE = "BETAOG01";
const DEFAULT_BETA_CIRCLE_ID = BETA_CIRCLE_ID;
const ADMIN_RESET_PASSWORD = "CHANGE_ME_NOW";
const MAX_ACTIVITY_ITEMS = 10;
const INITIAL_ACTIVITY_ITEMS = 3;
const INITIAL_LEADERBOARD_ITEMS = 3;
const DEFAULT_MONTHLY_GOALS = {
  pressups: 300,
  running: 25
};
const FIXED_MONTHLY_PRESSUPS_TARGET = 2000;
const INACTIVITY_COOLDOWN_HOURS = 12;
const INACTIVITY_MESSAGES = {
  level1: [
    "Still watching?",
    "You scrolling or training?",
    "Stop watching. Start working.",
    "You've checked 3 times. Still no reps."
  ],
  level2: [
    "Stop spectating. Get involved.",
    "Watching gains won't give you gains.",
    "This isn't Netflix. Move."
  ],
  level3: [
    "Comfort is winning right now.",
    "You said you'd show up. This ain't it.",
    "Nobody cares. Do the work."
  ],
  level4: [
    "Peeping tom of gains. Still doing nothing.",
    "You love watching others win, huh?",
    "Stay soft or get to work."
  ],
  level5: [
    "Two days off? The board noticed.",
    "Still watching?",
    "Leaderboard won't change itself."
  ]
};
const STOCK_AVATARS = ["💪", "🔥", "🦍", "🐺", "🐅", "⚡", "🏃", "🛡️", "🧱", "🚀", "🥊", "🏆"];
const AVATAR_COLORS = ["#ff8a3d", "#ff5b62", "#47d7ff", "#3f8cff", "#53d18f", "#f5b942"];
const DEFAULT_AVATAR_COLOR = AVATAR_COLORS[0];
const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December"
];

// This static app now supports two modes:
// 1. local mode for single-device use
// 2. shared Supabase mode for live circle leaderboards
//
// Submissions stay the source of truth in both modes.
const ACTIVITY_CONFIG = {
  pressups: {
    label: "Press Ups",
    unit: "reps",
    inputLabel: "press ups",
    badgeClass: "is-warm",
    scoreClass: "is-warm",
    requiresWholeNumber: true
  },
  running: {
    label: "KM Ran",
    unit: "km",
    inputLabel: "km",
    badgeClass: "is-cool",
    scoreClass: "is-cool",
    requiresWholeNumber: false
  }
};

const ACTIVITY_TYPES = Object.keys(ACTIVITY_CONFIG);
let supabaseClient = null;
let authSession = null;
let authSyncPromise = null;
let syncRequestPromise = null;
let syncPollIntervalId = null;
let betaBootstrapPromise = null;
let syncState = "idle";
let syncStateError = "";
let messageTimeoutId = null;
let celebrationTimeoutId = null;
let activeViewName = "dashboard";
let pendingSubmissionDeletionId = "";
const CELEBRATION_MESSAGES = [
  "This is what you're building."
];
const dashboardUiState = {
  showFullLeaderboard: false,
  showAllActivity: false,
  statsExpanded: false
};
const activityModalState = {
  activityType: "pressups",
  editingSubmissionId: ""
};
let hasShownInactivityNudgeThisSession = false;
let adminToolsUnlocked = false;
const BADGE_DEFINITIONS = {
  liveTitles: {
    mostActiveThisWeek: {
      id: "most_active_this_week",
      label: "Most Active This Week",
      icon: "⚡",
      styleClass: "is-live"
    },
    circleLeader: {
      id: "circle_leader",
      label: "Circle Leader",
      icon: "👑",
      styleClass: "is-live"
    }
  },
  sessionMedals: {
    firstBlood: {
      id: "first_blood",
      label: "First Blood",
      icon: "🎯",
      description: "First ever live submission"
    },
    doubleTap: {
      id: "double_tap",
      label: "Double Tap",
      icon: "⚡",
      description: "2 live sessions in one day"
    },
    tripleStack: {
      id: "triple_stack",
      label: "Triple Stack",
      icon: "🔥",
      description: "3 live sessions in one day"
    }
  }
};

function createId(prefix = "og") {
  if (window.crypto && typeof window.crypto.randomUUID === "function") {
    return `${prefix}-${window.crypto.randomUUID()}`;
  }

  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function roundRunningValue(value) {
  return Math.round(value * 100) / 100;
}

function formatAmount(activityType, value) {
  if (activityType === "pressups") {
    return Math.round(value).toLocaleString();
  }

  const roundedValue = roundRunningValue(value);
  const minimumFractionDigits = Number.isInteger(roundedValue) ? 0 : 1;

  return roundedValue.toLocaleString(undefined, {
    minimumFractionDigits,
    maximumFractionDigits: 2
  });
}

function getCurrentDateParts() {
  const now = new Date();

  return {
    year: now.getFullYear(),
    month: now.getMonth() + 1
  };
}

function getMonthKey(year, month) {
  return `${year}-${String(month).padStart(2, "0")}`;
}

function formatMonthLabel(year, month) {
  return `${MONTH_NAMES[month - 1]} ${year}`;
}

function normalizeActivityType(activityType) {
  if (activityType === "pressUps") {
    return "pressups";
  }

  if (activityType === "kmRan") {
    return "running";
  }

  return ACTIVITY_TYPES.includes(activityType) ? activityType : "pressups";
}

function createUser(
  id,
  name,
  submissions = [],
  monthlyGoals = {},
  goalChangeHistory = {},
  avatar = "",
  avatarColor = DEFAULT_AVATAR_COLOR,
  createdAt = new Date().toISOString()
) {
  return {
    id,
    name,
    submissions,
    monthlyGoals,
    goalChangeHistory,
    avatar,
    avatarColor,
    createdAt
  };
}

function createSubmission({
  id,
  userId,
  userName,
  activityType,
  value,
  createdAt,
  activityDate,
  source = "live",
  note = ""
}) {
  const normalizedActivityType = normalizeActivityType(activityType);
  const effectiveActivityDate = activityDate || createdAt;
  const activityDateObject = new Date(effectiveActivityDate);
  const normalizedValue = normalizedActivityType === "running"
    ? roundRunningValue(value)
    : Math.round(value);

  return {
    id,
    userId,
    userName,
    activityType: normalizedActivityType,
    value: normalizedValue,
    unit: ACTIVITY_CONFIG[normalizedActivityType].unit,
    source,
    note,
    createdAt,
    activityDate: activityDateObject.toISOString(),
    year: activityDateObject.getFullYear(),
    month: activityDateObject.getMonth() + 1
  };
}

function createDefaultState() {
  const { year, month } = getCurrentDateParts();
  const monthKey = getMonthKey(year, month);
  const normalizedSupabaseUrl = normalizeSupabaseUrl(SUPABASE_URL);

  return {
    schemaVersion: APP_SCHEMA_VERSION,
    leaderboardView: {
      activityType: "pressups",
      period: "month"
    },
    backendConfig: {
      provider: "supabase",
      url: normalizedSupabaseUrl,
      anonKey: SUPABASE_PUBLISHABLE_KEY
    },
    backendConnection: {
      status: "not_connected",
      lastCheckedAt: "",
      lastError: ""
    },
    auth: {
      userId: "",
      email: "",
      status: "signed_out",
      localMigrationCompletedForUserId: ""
    },
    currentCircle: {
      id: "",
      name: "",
      inviteCode: "",
      createdBy: ""
    },
    inactivity: {
      lastSubmissionAt: "",
      lastOpenedAt: "",
      openCountSinceLastSubmit: 0,
      lastEasterEggAt: ""
    },
    pendingMigration: null,
    circleUsers: [],
    lastSyncedAt: "",
    currentUser: createUser(
      createId("user"),
      "",
      [],
      {
        pressups: { [monthKey]: DEFAULT_MONTHLY_GOALS.pressups },
        running: { [monthKey]: DEFAULT_MONTHLY_GOALS.running }
      },
      {
        pressups: {},
        running: {}
      }
    )
  };
}

function normalizeSubmission(rawSubmission, fallbackUser) {
  const createdAt = rawSubmission.createdAt || rawSubmission.submittedAt || new Date().toISOString();
  const activityDate = rawSubmission.activityDate || createdAt;
  const activityType = normalizeActivityType(rawSubmission.activityType);
  const rawValue = typeof rawSubmission.value === "number"
    ? rawSubmission.value
    : Number(rawSubmission.amount || rawSubmission.count || 0);

  return createSubmission({
    id: rawSubmission.id || `${fallbackUser.id}-${new Date(createdAt).getTime()}-${activityType}`,
    userId: rawSubmission.userId || fallbackUser.id,
    userName: rawSubmission.userName || fallbackUser.name || "",
    activityType,
    value: rawValue,
    createdAt,
    activityDate,
    source: rawSubmission.source || "live",
    note: rawSubmission.note || ""
  });
}

function ensureUserShape(rawUser = {}) {
  const normalizedMonthlyGoals = {
    pressups: {},
    running: {}
  };
  const normalizedGoalChangeHistory = {
    pressups: {},
    running: {}
  };

  if (rawUser.monthlyGoals && !rawUser.monthlyGoals.pressups && !rawUser.monthlyGoals.running) {
    normalizedMonthlyGoals.pressups = rawUser.monthlyGoals;
  } else if (rawUser.monthlyGoals) {
    normalizedMonthlyGoals.pressups = rawUser.monthlyGoals.pressups || {};
    normalizedMonthlyGoals.running = rawUser.monthlyGoals.running || {};
  }

  if (rawUser.goalChangeHistory && !rawUser.goalChangeHistory.pressups && !rawUser.goalChangeHistory.running) {
    normalizedGoalChangeHistory.pressups = rawUser.goalChangeHistory;
  } else if (rawUser.goalChangeHistory) {
    normalizedGoalChangeHistory.pressups = rawUser.goalChangeHistory.pressups || {};
    normalizedGoalChangeHistory.running = rawUser.goalChangeHistory.running || {};
  }

  const baseUser = createUser(
    rawUser.id || createId("user"),
    rawUser.name || "",
    [],
    normalizedMonthlyGoals,
    normalizedGoalChangeHistory,
    rawUser.avatar || "",
    rawUser.avatarColor || DEFAULT_AVATAR_COLOR,
    rawUser.createdAt || new Date().toISOString()
  );

  const submissions = Array.isArray(rawUser.submissions)
    ? rawUser.submissions.map((submission) => normalizeSubmission(submission, baseUser))
    : [];

  return createUser(
    baseUser.id,
    baseUser.name,
    submissions,
    baseUser.monthlyGoals,
    baseUser.goalChangeHistory,
    baseUser.avatar,
    baseUser.avatarColor,
    baseUser.createdAt
  );
}

function getLegacyMonthTotals(rawUser) {
  const legacyMonthlyTotals = rawUser.monthlyTotals || {};
  const activityTotals = rawUser.activities || {};

  return {
    pressups: activityTotals.pressUps?.monthly || activityTotals.pressups?.monthly || legacyMonthlyTotals || {},
    running: activityTotals.kmRan?.monthly || activityTotals.running?.monthly || {}
  };
}

function getLegacyYearTotals(rawUser) {
  const legacyYearlyTotals = rawUser.yearlyTotals || {};
  const activityTotals = rawUser.activities || {};

  return {
    pressups: activityTotals.pressUps?.yearly || activityTotals.pressups?.yearly || legacyYearlyTotals || {},
    running: activityTotals.kmRan?.yearly || activityTotals.running?.yearly || {}
  };
}

function calculatePeriodTotal(submissions, userId, activityType, year, month = null) {
  return submissions.reduce((total, submission) => {
    if (submission.userId !== userId || submission.activityType !== activityType || submission.year !== year) {
      return total;
    }

    if (month !== null && submission.month !== month) {
      return total;
    }

    return total + submission.value;
  }, 0);
}

function createMigrationSubmission({
  userId,
  userName,
  activityType,
  value,
  year,
  month,
  migrationKey,
  label
}) {
  const createdAt = new Date(year, month - 1, 1, 12, 0, 0).toISOString();

  return createSubmission({
    id: `migration-${migrationKey}`,
    userId,
    userName,
    activityType,
    value,
    createdAt,
    activityDate: createdAt,
    source: `migration:${label}`
  });
}

function migrateLegacyTotalsIntoSubmissions(user, rawUser) {
  const migratedSubmissions = [...user.submissions];
  const monthlyTotals = getLegacyMonthTotals(rawUser);
  const yearlyTotals = getLegacyYearTotals(rawUser);

  ACTIVITY_TYPES.forEach((activityType) => {
    Object.entries(monthlyTotals[activityType]).forEach(([monthKey, totalValue]) => {
      const [yearText, monthText] = monthKey.split("-");
      const year = Number(yearText);
      const month = Number(monthText);
      const total = Number(totalValue);

      if (!Number.isFinite(total) || total <= 0) {
        return;
      }

      const existingTotal = calculatePeriodTotal(migratedSubmissions, user.id, activityType, year, month);
      const difference = activityType === "running"
        ? roundRunningValue(total - existingTotal)
        : Math.round(total - existingTotal);

      if (difference <= 0) {
        return;
      }

      migratedSubmissions.push(
        createMigrationSubmission({
          userId: user.id,
          userName: user.name || "",
          activityType,
          value: difference,
          year,
          month,
          migrationKey: `${user.id}-${activityType}-${monthKey}`,
          label: "monthly-total"
        })
      );
    });

    Object.entries(yearlyTotals[activityType]).forEach(([yearText, totalValue]) => {
      const year = Number(yearText);
      const total = Number(totalValue);

      if (!Number.isFinite(total) || total <= 0) {
        return;
      }

      const existingYearTotal = calculatePeriodTotal(migratedSubmissions, user.id, activityType, year);
      const difference = activityType === "running"
        ? roundRunningValue(total - existingYearTotal)
        : Math.round(total - existingYearTotal);

      if (difference <= 0) {
        return;
      }

      migratedSubmissions.push(
        createMigrationSubmission({
          userId: user.id,
          userName: user.name || "",
          activityType,
          value: difference,
          year,
          month: 1,
          migrationKey: `${user.id}-${activityType}-${year}-yearly`,
          label: "yearly-adjustment"
        })
      );
    });
  });

  return migratedSubmissions;
}

function normalizeLeaderboardView(savedState) {
  if (savedState.leaderboardView && typeof savedState.leaderboardView === "object") {
    return {
      activityType: normalizeActivityType(savedState.leaderboardView.activityType),
      period: savedState.leaderboardView.period === "year" ? "year" : "month"
    };
  }

  return {
    activityType: "pressups",
    period: savedState.leaderboardView === "year" ? "year" : "month"
  };
}

function hydrateState(savedState) {
  const fallbackState = createDefaultState();
  let savedCurrentUser = savedState.currentUser;

  if (!savedCurrentUser && Array.isArray(savedState.users)) {
    const legacyCurrentUserId = savedState.currentUserId || fallbackState.currentUser.id;
    savedCurrentUser = savedState.users.find((user) => user.id === legacyCurrentUserId);
  }

  const currentUser = ensureUserShape(savedCurrentUser || fallbackState.currentUser);
  const schemaVersion = typeof savedState.schemaVersion === "number" ? savedState.schemaVersion : 0;

  if (schemaVersion < APP_SCHEMA_VERSION) {
    currentUser.submissions = migrateLegacyTotalsIntoSubmissions(currentUser, savedCurrentUser || {});
  }

  const inferredLastSubmissionAt = savedState.inactivity?.lastSubmissionAt || getLatestLiveSubmissionAt(currentUser.submissions);
  const normalizedSupabaseUrl = normalizeSupabaseUrl(savedState.backendConfig?.url || SUPABASE_URL || fallbackState.backendConfig.url);
  const normalizedBuiltInUrl = normalizeSupabaseUrl(SUPABASE_URL);

  return {
    schemaVersion: APP_SCHEMA_VERSION,
    leaderboardView: normalizeLeaderboardView(savedState),
    backendConfig: {
      provider: "supabase",
      url: normalizedBuiltInUrl || normalizedSupabaseUrl,
      anonKey: SUPABASE_PUBLISHABLE_KEY
    },
    auth: {
      userId: savedState.auth?.userId || "",
      email: savedState.auth?.email || "",
      status: savedState.auth?.status || "signed_out",
      localMigrationCompletedForUserId: savedState.auth?.localMigrationCompletedForUserId || ""
    },
    backendConnection: {
      status: savedState.backendConnection?.status || "not_connected",
      lastCheckedAt: savedState.backendConnection?.lastCheckedAt || "",
      lastError: savedState.backendConnection?.lastError || ""
    },
    currentCircle: {
      id: savedState.currentCircle?.id || "",
      name: savedState.currentCircle?.name || "",
      inviteCode: savedState.currentCircle?.inviteCode || "",
      createdBy: savedState.currentCircle?.createdBy || ""
    },
    inactivity: {
      lastSubmissionAt: inferredLastSubmissionAt,
      lastOpenedAt: savedState.inactivity?.lastOpenedAt || "",
      openCountSinceLastSubmit: Number(savedState.inactivity?.openCountSinceLastSubmit || 0),
      lastEasterEggAt: savedState.inactivity?.lastEasterEggAt || ""
    },
    pendingMigration: savedState.pendingMigration || null,
    circleUsers: Array.isArray(savedState.circleUsers)
      ? savedState.circleUsers.map((user) => ensureUserShape(user))
      : [],
    lastSyncedAt: savedState.lastSyncedAt || "",
    currentUser
  };
}

function loadState() {
  const savedState = localStorage.getItem(STORAGE_KEY);

  if (!savedState) {
    return createDefaultState();
  }

  try {
    const parsedState = JSON.parse(savedState);
    const hydratedState = hydrateState(parsedState);

    if (parsedState.schemaVersion !== APP_SCHEMA_VERSION) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(hydratedState));
    }

    return hydratedState;
  } catch (error) {
    console.error("Failed to parse saved state:", error);
    return createDefaultState();
  }
}

function getLatestLiveSubmissionAt(submissions) {
  const latestLiveSubmission = [...submissions]
    .filter((submission) => submission.source !== "manual_backfill" && !String(submission.source).startsWith("migration:"))
    .sort((leftEntry, rightEntry) => new Date(rightEntry.createdAt) - new Date(leftEntry.createdAt))[0];

  return latestLiveSubmission ? latestLiveSubmission.createdAt : "";
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function getAuthUser() {
  return authSession?.user || null;
}

function isAuthenticated() {
  return Boolean(getAuthUser());
}

function getAuthUserId() {
  return getAuthUser()?.id || "";
}

function getAuthUserEmail() {
  return getAuthUser()?.email || state.auth.email || "";
}

function hasLocalProfileSnapshot(user = state.currentUser) {
  return Boolean(
    user &&
    (
      user.name.trim() ||
      user.avatar ||
      user.submissions.length > 0
    )
  );
}

function cloneSerializable(value) {
  return JSON.parse(JSON.stringify(value));
}

function setBackendConnectionStatus(status, errorMessage = "") {
  state.backendConnection.status = status;
  state.backendConnection.lastCheckedAt = new Date().toISOString();
  state.backendConnection.lastError = errorMessage;
  saveState();
}

function hasBackendConfig() {
  return Boolean(state.backendConfig.url && state.backendConfig.anonKey);
}

function canSyncCircle() {
  return Boolean(isAuthenticated() && hasBackendConfig() && state.currentCircle.id);
}

function formatSyncTime(isoDate) {
  if (!isoDate) {
    return "Not synced yet";
  }

  const elapsedSeconds = Math.max(0, Math.round((Date.now() - new Date(isoDate).getTime()) / 1000));

  if (elapsedSeconds < 15) {
    return "Synced just now";
  }

  if (elapsedSeconds < 60) {
    return `Last synced ${elapsedSeconds}s ago`;
  }

  const elapsedMinutes = Math.round(elapsedSeconds / 60);

  if (elapsedMinutes === 1) {
    return "Last synced 1 minute ago";
  }

  if (elapsedMinutes < 60) {
    return `Last synced ${elapsedMinutes} minutes ago`;
  }

  return `Last synced ${formatSubmissionDate(isoDate)}`;
}

function renderSyncStatus() {
  if (!syncStatusText) {
    return;
  }

  syncStatusText.className = "sync-status-text";
  const liveConfigured = hasBackendConfig() || state.backendConnection.status === "connected";

  if (!liveConfigured) {
    syncStatusText.textContent = "Local mode only";
    return;
  }

  if (syncState === "syncing") {
    syncStatusText.textContent = "Syncing...";
    syncStatusText.classList.add("is-syncing");
    return;
  }

  if (syncState === "failed") {
    syncStatusText.textContent = syncStateError ? `Sync failed: ${syncStateError}` : "Sync failed";
    syncStatusText.classList.add("is-failed");
    return;
  }

  if (!state.currentCircle.id) {
    syncStatusText.textContent = isAuthenticated()
      ? "Connecting to shared beta leaderboard..."
      : "Waiting for sign-in";
    return;
  }

  if (!state.lastSyncedAt) {
    syncStatusText.textContent = "Waiting to sync";
    return;
  }

  syncStatusText.textContent = formatSyncTime(state.lastSyncedAt);
  syncStatusText.classList.add("is-synced");
}

function maybeBootstrapSharedBeta(reason = "render") {
  if (
    betaBootstrapPromise
    || authSyncPromise
    || syncRequestPromise
    || !isAuthenticated()
    || !hasBackendConfig()
    || state.currentCircle.id
  ) {
    return;
  }

  betaBootstrapPromise = (async () => {
    try {
      logLeaderboardDebug("Bootstrapping shared beta leaderboard", {
        reason,
        authUserId: getAuthUserId(),
        activeCircleId: state.currentCircle.id || null
      });

      const ready = await ensureSharedBetaReady({ fetchData: true });

      if (ready) {
        setBackendConnectionStatus("connected");
        renderApp();
      }
    } catch (error) {
      logSupabaseError(`Shared beta bootstrap failed during ${reason}`, error);
      setBackendConnectionStatus("failed", error.message || "Shared beta setup failed.");
      setSyncState("failed", error.message || "Shared beta setup failed.");
      renderLaunchSetup();
      renderSyncStatus();
    } finally {
      betaBootstrapPromise = null;
    }
  })();
}

function setSyncState(nextState, errorMessage = "") {
  syncState = nextState;
  syncStateError = errorMessage;
  renderSyncStatus();
}

function stopCircleSyncPolling() {
  if (syncPollIntervalId) {
    window.clearInterval(syncPollIntervalId);
    syncPollIntervalId = null;
  }
}

function startCircleSyncPolling() {
  stopCircleSyncPolling();

  if (!canSyncCircle()) {
    renderSyncStatus();
    return;
  }

  syncPollIntervalId = window.setInterval(() => {
    if (document.hidden || syncRequestPromise) {
      return;
    }

    void syncCircleData({
      reason: "poll",
      silent: true,
      notifyOnFailure: false,
      skipProfileSync: true
    });
  }, 25000);
}

function ensureCurrentMonthGoal(user) {
  const { year, month } = getCurrentDateParts();
  const monthKey = getMonthKey(year, month);
  let didChange = false;

  ACTIVITY_TYPES.forEach((activityType) => {
    if (!user.monthlyGoals[activityType]) {
      user.monthlyGoals[activityType] = {};
      didChange = true;
    }

    if (!user.goalChangeHistory[activityType]) {
      user.goalChangeHistory[activityType] = {};
      didChange = true;
    }

    if (!(monthKey in user.monthlyGoals[activityType])) {
      user.monthlyGoals[activityType][monthKey] = DEFAULT_MONTHLY_GOALS[activityType];
      didChange = true;
    }
  });

  return didChange;
}

function getCurrentMonthGoal(user, activityType) {
  if (activityType === "pressups") {
    return FIXED_MONTHLY_PRESSUPS_TARGET;
  }

  const { year, month } = getCurrentDateParts();
  const monthKey = getMonthKey(year, month);
  const goal = user.monthlyGoals[activityType]?.[monthKey];

  return Number.isFinite(goal) && goal > 0 ? goal : DEFAULT_MONTHLY_GOALS[activityType];
}

function hasUsedMonthlyGoalChange(user, activityType) {
  if (activityType === "pressups") {
    return true;
  }

  const { year, month } = getCurrentDateParts();
  return getMonthKey(year, month) in (user.goalChangeHistory[activityType] || {});
}

function getCurrentUserHasProfile() {
  return Boolean(state.currentUser.name.trim());
}

function getCircleUsers() {
  if (state.currentCircle.id) {
    return [state.currentUser, ...state.circleUsers];
  }

  return getCurrentUserHasProfile() ? [state.currentUser] : [];
}

function getLeaderboardTotal(user, activityType, period) {
  const { year, month } = getCurrentDateParts();

  if (period === "year") {
    return calculatePeriodTotal(user.submissions, user.id, activityType, year);
  }

  return calculatePeriodTotal(user.submissions, user.id, activityType, year, month);
}

function getDerivedTotal(user, activityType, period) {
  return getLeaderboardTotal(user, activityType, period);
}

function validateName(name) {
  if (!name.trim()) {
    return "Please enter your name before joining the Circle of Gains.";
  }

  return "";
}

function validateActivityValue(activityType, rawValue) {
  const config = ACTIVITY_CONFIG[activityType];

  if (!rawValue.trim()) {
    return `Enter your ${config.inputLabel} before saving.`;
  }

  const value = Number(rawValue);

  if (!Number.isFinite(value)) {
    return `Enter a valid ${config.inputLabel} value.`;
  }

  if (value <= 0) {
    return `${config.label} needs to be greater than zero.`;
  }

  if (config.requiresWholeNumber && !Number.isInteger(value)) {
    return "Press ups must be whole numbers only.";
  }

  if (activityType === "running") {
    const decimalPart = rawValue.split(".")[1];

    if (decimalPart && decimalPart.length > 2) {
      return "KM entries can include up to 2 decimal places.";
    }
  }

  return "";
}

function validateGoal(rawValue) {
  if (!rawValue.trim()) {
    return "Enter a monthly goal before saving it.";
  }

  const value = Number(rawValue);

  if (value <= 0) {
    return "Your monthly goal needs to be at least 1.";
  }

  return "";
}

function validateActivityGoal(activityType, rawValue) {
  const baseError = validateGoal(rawValue);

  if (baseError) {
    return baseError;
  }

  const value = Number(rawValue);

  if (activityType === "pressups" && !Number.isInteger(value)) {
    return "Use a whole number for your monthly press-up goal.";
  }

  if (activityType === "running") {
    const decimalPart = rawValue.split(".")[1];

    if (decimalPart && decimalPart.length > 2) {
      return "Use up to 2 decimal places for your monthly running goal.";
    }
  }

  return "";
}

function validateBackfillValues(year, month, pressupsValue, runningValue) {
  const now = new Date();
  const selectedDate = new Date(year, month - 1, 1);
  const currentMonthStart = new Date(now.getFullYear(), now.getMonth(), 1);

  if (selectedDate > currentMonthStart) {
    return "Backfill can only target the current month or earlier months.";
  }

  if (!pressupsValue.trim() && !runningValue.trim()) {
    return "Enter a press-up total, a KM total, or both before saving a backfill.";
  }

  if (pressupsValue.trim()) {
    const pressupsNumber = Number(pressupsValue);

    if (!Number.isFinite(pressupsNumber) || pressupsNumber < 0 || !Number.isInteger(pressupsNumber)) {
      return "Backfilled press ups must be zero or a whole number.";
    }
  }

  if (runningValue.trim()) {
    const runningNumber = Number(runningValue);

    if (!Number.isFinite(runningNumber) || runningNumber < 0) {
      return "Backfilled KM must be zero or greater.";
    }

    const decimalPart = runningValue.split(".")[1];

    if (decimalPart && decimalPart.length > 2) {
      return "Backfilled KM can include up to 2 decimal places.";
    }
  }

  const hasPositiveValue = (pressupsValue.trim() && Number(pressupsValue) > 0)
    || (runningValue.trim() && Number(runningValue) > 0);

  if (!hasPositiveValue) {
    return "Backfill needs at least one value greater than zero.";
  }

  return "";
}

function showMessage(message, type) {
  if (messageTimeoutId) {
    window.clearTimeout(messageTimeoutId);
  }

  messageBox.textContent = message;
  messageBox.className = "message-box message-box-toast is-visible";

  if (type) {
    messageBox.classList.add(type === "error" ? "is-error" : "is-success");
  }

  messageTimeoutId = window.setTimeout(() => {
    messageBox.className = "message-box message-box-toast";
    messageBox.textContent = "";
  }, 3200);
}

function getHoursSince(isoDate) {
  if (!isoDate) {
    return Infinity;
  }

  return Math.max(0, (Date.now() - new Date(isoDate).getTime()) / (1000 * 60 * 60));
}

function ensureInactivityStateForCurrentUser() {
  const authUserId = getAuthUserId() || state.currentUser.id || "";

  if (!state.inactivity.userId) {
    state.inactivity.userId = authUserId;
    return;
  }

  if (authUserId && state.inactivity.userId !== authUserId) {
    state.inactivity = {
      userId: authUserId,
      lastSubmissionAt: "",
      lastOpenedAt: "",
      openCountSinceLastSubmit: 0,
      lastEasterEggAt: ""
    };
    hasShownInactivityNudgeThisSession = false;
    saveState();
  }
}

function getDaysSince(isoDate) {
  return Math.floor(getHoursSince(isoDate) / 24);
}

function formatRelativeShort(isoDate) {
  const hours = getHoursSince(isoDate);

  if (hours < 1) {
    const minutes = Math.max(1, Math.floor(hours * 60));
    return `${minutes}m ago`;
  }

  if (hours < 24) {
    return `${Math.floor(hours)}h ago`;
  }

  if (hours < 48) {
    return formatSubmissionDate(isoDate);
  }

  return `${Math.floor(hours / 24)}d ago`;
}

function pickRandomMessage(messages) {
  return messages[Math.floor(Math.random() * messages.length)];
}

function getInactivityNudgeMessage() {
  // The nudge stays lightweight: one short message per session and a 12-hour cooldown.
  ensureInactivityStateForCurrentUser();
  const { lastSubmissionAt, openCountSinceLastSubmit, lastEasterEggAt } = state.inactivity;
  const hoursSinceLastSubmit = getHoursSince(lastSubmissionAt);
  const daysSinceLastSubmit = getDaysSince(lastSubmissionAt);
  const hoursSinceLastNudge = getHoursSince(lastEasterEggAt);

  if (hasShownInactivityNudgeThisSession || hoursSinceLastNudge < INACTIVITY_COOLDOWN_HOURS) {
    return "";
  }

  if (daysSinceLastSubmit >= 3 && openCountSinceLastSubmit >= 3) {
    return pickRandomMessage(INACTIVITY_MESSAGES.level5);
  }

  if (daysSinceLastSubmit >= 3) {
    return pickRandomMessage(INACTIVITY_MESSAGES.level4);
  }

  if (daysSinceLastSubmit >= 2) {
    return pickRandomMessage(INACTIVITY_MESSAGES.level3);
  }

  if (daysSinceLastSubmit >= 1) {
    return pickRandomMessage(INACTIVITY_MESSAGES.level2);
  }

  if (openCountSinceLastSubmit >= 3) {
    return pickRandomMessage(INACTIVITY_MESSAGES.level1);
  }

  return "";
}

function renderInactivityNudge() {
  const message = getInactivityNudgeMessage();

  if (!message) {
    inactivityNudge.classList.add("is-hidden");
    inactivityNudge.textContent = "";
    return;
  }

  inactivityNudge.textContent = message;
  inactivityNudge.classList.remove("is-hidden");
  hasShownInactivityNudgeThisSession = true;
  state.inactivity.lastEasterEggAt = new Date().toISOString();
  saveState();
}

function registerAppOpen() {
  ensureInactivityStateForCurrentUser();
  state.inactivity.lastOpenedAt = new Date().toISOString();
  state.inactivity.openCountSinceLastSubmit += 1;
  saveState();
}

function registerLeaderboardView() {
  ensureInactivityStateForCurrentUser();
  state.inactivity.openCountSinceLastSubmit += 1;
  saveState();
}

function registerActivitySubmission(createdAt) {
  ensureInactivityStateForCurrentUser();
  state.inactivity.lastSubmissionAt = createdAt;
  state.inactivity.openCountSinceLastSubmit = 0;
  saveState();
}

function getActivityToastMessage(activityType, rawValue, submission) {
  const amount = activityType === "pressups"
    ? `🔥 +${formatAmount(activityType, Number(rawValue))} reps logged`
    : `🏃 +${formatAmount(activityType, Number(rawValue))} km added`;
  const streakStats = calculateStreakStats(state.currentUser.submissions);
  const leaderboardSummary = getLeaderboardSummary(activityType, "month");

  return `${amount} • ${streakStats.current > 0 ? `⚡ ${streakStats.current}-day streak` : "Ready for the next one"} • #${leaderboardSummary.rank || 1} this month`;
}

function getSubmissionToastMessage(activityType, rawValue, previousRank, submission) {
  const primaryLine = activityType === "pressups"
    ? `${formatAmount(activityType, Number(rawValue))} reps. No excuses.`
    : `${formatAmount(activityType, Number(rawValue))} km. Work logged.`;
  const streakStats = calculateStreakStats(state.currentUser.submissions);
  const leaderboardSummary = getLeaderboardSummary(activityType, "month");
  const rewardBits = [primaryLine];

  if (previousRank > 0 && leaderboardSummary.rank > 0 && leaderboardSummary.rank < previousRank) {
    rewardBits.push(`Moved to #${leaderboardSummary.rank}`);
  } else if (streakStats.current > 0) {
    rewardBits.push("Streak secured");
  }

  rewardBits.push(`#${leaderboardSummary.rank || 1} this month`);
  return rewardBits.join(" • ");
}

function logSupabaseError(context, error) {
  console.error(`[Only Gains] ${context}`, error);
}

function logLeaderboardDebug(label, payload) {
  console.log(`[Only Gains] ${label}`, payload);
}

function getInitials(name) {
  const trimmedName = name.trim();

  if (!trimmedName) {
    return "OG";
  }

  return trimmedName
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");
}

function createAvatarElement(user, sizeClass = "") {
  const avatarElement = document.createElement("div");
  avatarElement.className = `avatar ${sizeClass}`.trim();
  avatarElement.style.setProperty("--avatar-accent", user.avatarColor || DEFAULT_AVATAR_COLOR);
  avatarElement.setAttribute("aria-hidden", "true");

  if (user.avatar) {
    avatarElement.textContent = user.avatar;
    return avatarElement;
  }

  const fallback = document.createElement("span");
  fallback.className = "avatar-fallback";
  fallback.textContent = getInitials(user.name || "");
  avatarElement.appendChild(fallback);

  return avatarElement;
}

function renderUserAvatar(targetElement, user, sizeClass = "") {
  targetElement.innerHTML = "";
  targetElement.appendChild(createAvatarElement(user, sizeClass));
}

function renderAvatarPickers() {
  avatarPicker.innerHTML = "";
  colorPicker.innerHTML = "";

  STOCK_AVATARS.forEach((avatar) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "avatar-choice";
    button.textContent = avatar;
    button.classList.toggle("is-active", state.currentUser.avatar === avatar);
    button.setAttribute("aria-pressed", String(state.currentUser.avatar === avatar));
    button.addEventListener("click", () => {
      state.currentUser.avatar = avatar;
      renderAvatarPickers();
      saveState();
      renderIdentity();
    });
    avatarPicker.appendChild(button);
  });

  AVATAR_COLORS.forEach((color) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "color-choice";
    button.style.background = `linear-gradient(135deg, ${color}, rgba(255,255,255,0.12))`;
    button.classList.toggle("is-active", (state.currentUser.avatarColor || DEFAULT_AVATAR_COLOR) === color);
    button.setAttribute("aria-pressed", String((state.currentUser.avatarColor || DEFAULT_AVATAR_COLOR) === color));
    button.addEventListener("click", () => {
      state.currentUser.avatarColor = color;
      renderAvatarPickers();
      saveState();
      renderIdentity();
    });
      colorPicker.appendChild(button);
    });
}

function getDefaultProfileName(email) {
  const emailPrefix = (email || "").split("@")[0].trim();
  return emailPrefix ? emailPrefix.slice(0, 24) : "Only Gains Athlete";
}

function renderAuthGate() {
  const loggedIn = isAuthenticated();
  authView.classList.toggle("is-hidden", loggedIn);
  appTopbar.classList.toggle("is-hidden", !loggedIn);

  if (!loggedIn) {
    dashboardView.classList.add("is-hidden");
    settingsView.classList.add("is-hidden");
    return;
  }

  setActiveView(activeViewName);
}

function renderAuthStatusMessage(message, type = "") {
  authMessage.textContent = message;
  authMessage.className = "settings-note auth-message";

  if (type === "error") {
    authMessage.classList.add("is-error");
  } else if (type === "success") {
    authMessage.classList.add("is-success");
  }
}

function renderAccountSection() {
  const loggedIn = isAuthenticated();
  accountEmailText.textContent = loggedIn ? `Logged in as ${getAuthUserEmail()}` : "Not logged in.";
  accountStatusText.textContent = loggedIn
    ? "Your account now owns your profile, memberships, and new submissions."
    : "Sign in to keep your profile and leaderboard synced across devices.";
  logoutButton.disabled = !loggedIn;

  const pendingMigration = state.pendingMigration;
  const canShowMigration = loggedIn && pendingMigration && pendingMigration.oldUserId && pendingMigration.oldUserId !== getAuthUserId();
  migrationCard.classList.toggle("is-hidden", !canShowMigration);

  if (canShowMigration) {
    const submissionCount = pendingMigration.user?.submissions?.length || 0;
    migrationCopy.textContent = submissionCount > 0
      ? `We found ${submissionCount} saved local ${submissionCount === 1 ? "entry" : "entries"} on this device. Migrate them into your account so you do not lose them.`
      : "We found a local profile on this device. Migrate it into your signed-in account so you do not lose it.";
  }
}

function renderAdminTools() {
  if (!adminToolsLock || !adminToolsActions || !adminResetNote) {
    return;
  }

  adminToolsLock.classList.toggle("is-hidden", adminToolsUnlocked);
  adminToolsActions.classList.toggle("is-hidden", !adminToolsUnlocked);
  adminPasswordInput.value = "";
  resetBetaSubmissionsButton.disabled = !state.currentCircle.id;

  if (!adminToolsUnlocked) {
    adminResetNote.textContent = "This only deletes submissions for the active beta leaderboard. Profiles, auth, memberships, avatars, and circle setup stay intact.";
    return;
  }

  const activeCircleId = state.currentCircle.id || DEFAULT_BETA_CIRCLE_ID;
  adminResetNote.textContent = activeCircleId
    ? `Active beta circle: ${state.currentCircle.name || DEFAULT_BETA_CIRCLE_NAME}. If bulk delete is blocked, run: delete from submissions where circle_id = '${activeCircleId}';`
    : "The beta leaderboard is still getting ready. Once active, you can reset its submissions here.";
}

function setActiveView(viewName) {
  activeViewName = viewName;

  if (!isAuthenticated()) {
    return;
  }

  const isSettingsView = viewName === "settings";
  dashboardView.classList.toggle("is-hidden", isSettingsView);
  settingsView.classList.toggle("is-hidden", !isSettingsView);
  dashboardNavButton.classList.toggle("is-active", !isSettingsView);
  settingsNavButton.classList.toggle("is-active", isSettingsView);
  dashboardNavButton.setAttribute("aria-pressed", String(!isSettingsView));
  settingsNavButton.setAttribute("aria-pressed", String(isSettingsView));
}

function getSortedLeaderboardUsers() {
  const { activityType, period } = state.leaderboardView;
  const secondaryPeriod = period === "month" ? "year" : "month";

  return [...getCircleUsers()].sort((leftUser, rightUser) => {
    const primaryDifference = getLeaderboardTotal(rightUser, activityType, period)
      - getLeaderboardTotal(leftUser, activityType, period);

    if (primaryDifference !== 0) {
      return primaryDifference;
    }

    const secondaryDifference = getLeaderboardTotal(rightUser, activityType, secondaryPeriod)
      - getLeaderboardTotal(leftUser, activityType, secondaryPeriod);

    if (secondaryDifference !== 0) {
      return secondaryDifference;
    }

    return (leftUser.name || "").localeCompare(rightUser.name || "");
  });
}

function getLeaderboardSummary(activityType, period, targetUserId = state.currentUser.id) {
  const sortedUsers = getSortedLeaderboardUsers();
  const currentIndex = sortedUsers.findIndex((user) => user.id === targetUserId);
  const currentUser = sortedUsers[currentIndex];
  const nextUser = currentIndex > 0 ? sortedUsers[currentIndex - 1] : null;

  return {
    rank: currentIndex >= 0 ? currentIndex + 1 : 0,
    totalUsers: sortedUsers.length,
    currentTotal: currentUser ? getLeaderboardTotal(currentUser, activityType, period) : 0,
    nextUser,
    gapToNext: nextUser && currentUser
      ? getLeaderboardTotal(nextUser, activityType, period) - getLeaderboardTotal(currentUser, activityType, period)
      : 0
  };
}

function getLeaderboardComparisonText(activityType, period) {
  // Compare the current user against the nearest athlete around them in the active leaderboard view.
  const sortedUsers = getSortedLeaderboardUsers();
  const currentIndex = sortedUsers.findIndex((user) => user.id === state.currentUser.id);
  const currentUser = sortedUsers[currentIndex];

  if (!currentUser || currentIndex < 0) {
    return "One more entry can change the order.";
  }

  const unitLabel = activityType === "pressups" ? "reps" : "km";
  const currentTotal = getLeaderboardTotal(currentUser, activityType, period);
  const userAbove = currentIndex > 0 ? sortedUsers[currentIndex - 1] : null;
  const userBelow = currentIndex < sortedUsers.length - 1 ? sortedUsers[currentIndex + 1] : null;
  const aboveTotal = userAbove ? getLeaderboardTotal(userAbove, activityType, period) : null;
  const belowTotal = userBelow ? getLeaderboardTotal(userBelow, activityType, period) : null;

  if (userAbove && aboveTotal === currentTotal) {
    return "You're tied — next entry decides it.";
  }

  if (userBelow && belowTotal === currentTotal) {
    return "You're tied — next entry decides it.";
  }

  if (userAbove && aboveTotal > currentTotal) {
    const gap = aboveTotal - currentTotal;
    return `You are ${formatAmount(activityType, gap)} ${unitLabel} behind ${userAbove.name} — catch them.`;
  }

  if (userBelow && currentTotal > belowTotal) {
    const lead = currentTotal - belowTotal;
    return `You are ${formatAmount(activityType, lead)} ${unitLabel} ahead — don't slip.`;
  }

  return "You're tied — next entry decides it.";
}

function getLatestVisibleFriendSubmission() {
  return state.circleUsers
    .flatMap((user) => user.submissions
      .filter((submission) => submission.source !== "manual_backfill")
      .map((submission) => ({
        userName: user.name || "Someone",
        createdAt: submission.createdAt
      })))
    .sort((leftEntry, rightEntry) => new Date(rightEntry.createdAt) - new Date(leftEntry.createdAt))[0] || null;
}

function getLatestEffortEntry() {
  const users = getCircleUsers();
  const liveEntries = users.flatMap((user) =>
    user.submissions
      .filter((submission) => submission.source !== "manual_backfill")
      .map((submission) => ({ user, submission }))
  );
  const fallbackEntries = users.flatMap((user) =>
    user.submissions
      .filter((submission) => submission.source === "manual_backfill")
      .map((submission) => ({ user, submission }))
  );
  const entries = liveEntries.length > 0 ? liveEntries : fallbackEntries;

  return entries.sort((leftEntry, rightEntry) => new Date(rightEntry.submission.createdAt) - new Date(leftEntry.submission.createdAt))[0] || null;
}

function renderLatestEffort() {
  const latestEffortEntry = getLatestEffortEntry();

  if (!latestEffortEntry) {
    renderUserAvatar(latestEffortAvatar, state.currentUser || createUser("latest-effort", "Only Gains"));
    latestEffortText.textContent = "No competition yet. Be the one they have to chase.";
    latestEffortTime.textContent = "Last logged: waiting for the next session.";
    latestEffortTime.classList.remove("is-stale");
    return;
  }

  const { user, submission } = latestEffortEntry;
  renderUserAvatar(latestEffortAvatar, user, "is-small");

  if (submission.source === "manual_backfill") {
    latestEffortText.textContent = submission.activityType === "running"
      ? `${user.name || "Someone"} backfilled ${formatAmount("running", submission.value)} km`
      : `${user.name || "Someone"} backfilled ${formatAmount("pressups", submission.value)} press ups`;
  } else {
    latestEffortText.textContent = submission.activityType === "running"
      ? `${user.name || "Someone"} just ran ${formatAmount("running", submission.value)} km`
      : `${user.name || "Someone"} just logged ${formatAmount("pressups", submission.value)} press ups`;
  }

  latestEffortTime.textContent = `Last logged: ${formatRelativeShort(submission.createdAt)}`;
  latestEffortTime.classList.toggle("is-stale", getHoursSince(submission.createdAt) >= 24);
}

function renderDailyStatusLine() {
  if (!dailyStatusLine) {
    return;
  }

  const latestLiveSubmissionAt = state.inactivity.lastSubmissionAt || getLatestLiveSubmissionAt(state.currentUser.submissions);
  const hoursSinceLastSubmit = getHoursSince(latestLiveSubmissionAt);
  const hasLoggedToday = Number.isFinite(hoursSinceLastSubmit) && hoursSinceLastSubmit < 24 && getDaysSince(latestLiveSubmissionAt) === 0;
  const latestFriendSubmission = getLatestVisibleFriendSubmission();

  if (!getCurrentUserHasProfile()) {
    dailyStatusLine.textContent = "Save your profile and start the pressure.";
    return;
  }

  if (!hasLoggedToday) {
    dailyStatusLine.textContent = hoursSinceLastSubmit >= 24 ? "Streak at risk — log today." : "You haven't logged today.";
    return;
  }

  if (latestFriendSubmission && getHoursSince(latestFriendSubmission.createdAt) < 12) {
    dailyStatusLine.textContent = `${latestFriendSubmission.userName} logged ${formatRelativeShort(latestFriendSubmission.createdAt)}.`;
    return;
  }

  dailyStatusLine.textContent = "You're on track today.";
}

function getMotivationalMessage(activityType, amountAdded) {
  const config = ACTIVITY_CONFIG[activityType];
  const currentMonthTotal = getDerivedTotal(state.currentUser, activityType, "month");
  const monthlyGoal = getCurrentMonthGoal(state.currentUser, activityType);
  const goalPercent = Math.round(Math.min((currentMonthTotal / monthlyGoal) * 100, 100));
  const leaderboardSummary = getLeaderboardSummary(activityType, "month");

  const actionLine = activityType === "pressups"
    ? `+${formatAmount(activityType, amountAdded)} reps added.`
    : `+${formatAmount(activityType, amountAdded)} km added.`;
  const goalLine = activityType === "pressups"
    ? `You are ${goalPercent}% toward your press-up goal.`
    : `You are ${goalPercent}% toward your running goal.`;

  let rankLine = leaderboardSummary.rank > 0
    ? `You are currently #${leaderboardSummary.rank} this month for ${config.label.toLowerCase()}.`
    : "Your Circle is waiting for more members.";

  if (leaderboardSummary.rank === 1) {
    rankLine = `You are currently #1 this month for ${config.label.toLowerCase()}.`;
  }

  let chaseLine = "Keep logging sessions to set the pace.";

  if (leaderboardSummary.nextUser && leaderboardSummary.gapToNext > 0) {
    chaseLine = activityType === "pressups"
      ? `${formatAmount(activityType, leaderboardSummary.gapToNext)} reps to catch ${leaderboardSummary.nextUser.name}.`
      : `${formatAmount(activityType, leaderboardSummary.gapToNext)} km to catch ${leaderboardSummary.nextUser.name}.`;
  }

  return `${actionLine} ${goalLine} ${rankLine} ${chaseLine}`;
}

function getPostSubmissionMessage(activityType, amountAdded, newSubmission) {
  const medalUnlocks = detectSessionMedals(state.currentUser, newSubmission);
  const streakStats = calculateStreakStats(state.currentUser.submissions);
  const rewardLines = [];

  medalUnlocks.forEach((badge) => {
    rewardLines.push(`${badge.icon} ${badge.label} unlocked.`);
  });

  if (streakStats.current > 0) {
    rewardLines.push(`🔥 ${streakStats.current}-day streak active.`);
  }

  rewardLines.push(getMotivationalMessage(activityType, amountAdded));
  return rewardLines.join(" ");
}

function saveCurrentUserName() {
  const nextName = nameInput.value.trim();
  const nameError = validateName(nextName);

  if (nameError) {
    showMessage(nameError, "error");
    return false;
  }

  state.currentUser.name = nextName;
  state.currentUser.avatarColor = state.currentUser.avatarColor || DEFAULT_AVATAR_COLOR;
  return true;
}

function addSubmissionToUser(user, activityType, rawValue, options = {}) {
  const now = new Date();
  const value = activityType === "running"
    ? roundRunningValue(Number(rawValue))
    : Math.round(Number(rawValue));
  const createdAt = options.createdAt || now.toISOString();
  const activityDate = options.activityDate || createdAt;
  const source = options.source || "live";
  const note = options.note || "";

  const submission = createSubmission({
    id: options.id || createId("submission"),
    userId: user.id,
    userName: user.name || "",
    activityType,
    value,
    createdAt,
    activityDate,
    source,
    note
  });

  user.submissions = [submission, ...user.submissions];
  return submission;
}

function getBackfillSubmissionId(userId, year, month, activityType) {
  return `backfill-${userId}-${year}-${month}-${activityType}`;
}

function findBackfillSubmission(user, activityType, year, month) {
  return user.submissions.find((submission) =>
    submission.source === "manual_backfill"
    && submission.activityType === activityType
    && submission.year === year
    && submission.month === month
  ) || null;
}

function replaceBackfillSubmission(user, activityType, year, month, rawValue, note) {
  user.submissions = user.submissions.filter((submission) =>
    !(submission.source === "manual_backfill"
      && submission.activityType === activityType
      && submission.year === year
      && submission.month === month)
  );

  if (Number(rawValue) <= 0) {
    return null;
  }

  const activityDate = new Date(year, month - 1, 1, 12, 0, 0).toISOString();

  return addSubmissionToUser(user, activityType, rawValue, {
    id: getBackfillSubmissionId(user.id, year, month, activityType),
    createdAt: new Date().toISOString(),
    activityDate,
    source: "manual_backfill",
    note
  });
}

function formatSubmissionDate(isoDate) {
  const submissionDate = new Date(isoDate);
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const yesterdayStart = new Date(todayStart);
  yesterdayStart.setDate(todayStart.getDate() - 1);
  const submissionStart = new Date(submissionDate.getFullYear(), submissionDate.getMonth(), submissionDate.getDate());

  const timeLabel = submissionDate.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit"
  });

  if (submissionStart.getTime() === todayStart.getTime()) {
    return `Today ${timeLabel}`;
  }

  if (submissionStart.getTime() === yesterdayStart.getTime()) {
    return `Yesterday ${timeLabel}`;
  }

  return submissionDate.toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
}

function getDateKeyFromSubmission(submission) {
  const sourceDate = submission.activityDate || submission.createdAt;
  const createdDate = new Date(sourceDate);
  return `${createdDate.getFullYear()}-${String(createdDate.getMonth() + 1).padStart(2, "0")}-${String(createdDate.getDate()).padStart(2, "0")}`;
}

function parseDateKey(dateKey) {
  const [yearText, monthText, dayText] = dateKey.split("-");
  return new Date(Number(yearText), Number(monthText) - 1, Number(dayText));
}

function getLiveSubmissions(submissions) {
  return submissions.filter((submission) => submission.source !== "manual_backfill");
}

function getSubmissionsForDate(submissions, dateKey) {
  return getLiveSubmissions(submissions).filter((submission) => getDateKeyFromSubmission(submission) === dateKey);
}

function getSubmissionsInLastSevenDays(submissions, referenceDate = new Date()) {
  const startDate = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate() - 6);
  return getLiveSubmissions(submissions).filter((submission) => {
    const submissionDate = new Date(submission.activityDate || submission.createdAt);
    return submissionDate >= startDate && submissionDate <= referenceDate;
  });
}

function getStartOfWeek(referenceDate = new Date()) {
  const start = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate());
  const day = start.getDay();
  const difference = day === 0 ? 6 : day - 1;
  start.setDate(start.getDate() - difference);
  return start;
}

function calculateStreakStats(submissions) {
  const uniqueDays = [...new Set(getLiveSubmissions(submissions).map(getDateKeyFromSubmission))].sort().reverse();

  if (uniqueDays.length === 0) {
    return { current: 0, best: 0 };
  }

  let best = 1;
  let runningBest = 1;

  for (let index = 1; index < uniqueDays.length; index += 1) {
    const previousDate = parseDateKey(uniqueDays[index - 1]);
    const currentDate = parseDateKey(uniqueDays[index]);
    const difference = Math.round((previousDate - currentDate) / 86400000);

    if (difference === 1) {
      runningBest += 1;
      best = Math.max(best, runningBest);
    } else {
      runningBest = 1;
    }
  }

  const todayKey = getDateKeyFromSubmission({ createdAt: new Date().toISOString() });

  if (uniqueDays[0] !== todayKey) {
    return { current: 0, best };
  }

  let current = 1;

  for (let index = 1; index < uniqueDays.length; index += 1) {
    const previousDate = parseDateKey(uniqueDays[index - 1]);
    const currentDate = parseDateKey(uniqueDays[index]);
    const difference = Math.round((previousDate - currentDate) / 86400000);

    if (difference === 1) {
      current += 1;
    } else {
      break;
    }
  }

  return { current, best: Math.max(best, current) };
}

function detectSessionMedals(user, newSubmission) {
  if (!newSubmission || newSubmission.source === "manual_backfill") {
    return [];
  }

  const todaySubmissions = getSubmissionsForDate(user.submissions, getDateKeyFromSubmission(newSubmission));
  const medals = [];

  if (getLiveSubmissions(user.submissions).length === 1) {
    medals.push(BADGE_DEFINITIONS.sessionMedals.firstBlood);
  }

  if (todaySubmissions.length === 2) {
    medals.push(BADGE_DEFINITIONS.sessionMedals.doubleTap);
  }

  if (todaySubmissions.length === 3) {
    medals.push(BADGE_DEFINITIONS.sessionMedals.tripleStack);
  }

  return medals;
}

function getEarnedSessionMedals(user) {
  const liveSubmissions = getLiveSubmissions(user.submissions);
  const earnedMedals = [];

  if (liveSubmissions.length > 0) {
    earnedMedals.push(BADGE_DEFINITIONS.sessionMedals.firstBlood);
  }

  const submissionsPerDay = liveSubmissions.reduce((map, submission) => {
    const dateKey = getDateKeyFromSubmission(submission);
    map[dateKey] = (map[dateKey] || 0) + 1;
    return map;
  }, {});

  const dayCounts = Object.values(submissionsPerDay);

  if (dayCounts.some((count) => count >= 2)) {
    earnedMedals.push(BADGE_DEFINITIONS.sessionMedals.doubleTap);
  }

  if (dayCounts.some((count) => count >= 3)) {
    earnedMedals.push(BADGE_DEFINITIONS.sessionMedals.tripleStack);
  }

  return earnedMedals;
}

function calculateMostActiveThisWeekUser(users) {
  const rankedUsers = [...users].map((user) => ({
    user,
    submissionCount: getSubmissionsInLastSevenDays(user.submissions).length
  }));

  rankedUsers.sort((leftEntry, rightEntry) => {
    if (rightEntry.submissionCount !== leftEntry.submissionCount) {
      return rightEntry.submissionCount - leftEntry.submissionCount;
    }

    return (leftEntry.user.name || "").localeCompare(rightEntry.user.name || "");
  });

  return rankedUsers[0] && rankedUsers[0].submissionCount > 0 ? rankedUsers[0].user : null;
}

function getLiveTitlesForUser(user, activityType = state.leaderboardView.activityType, period = state.leaderboardView.period) {
  const titles = [];
  const users = getCircleUsers();
  const mostActiveUser = calculateMostActiveThisWeekUser(users);
  const leaderboardUsers = getSortedLeaderboardUsers();

  if (mostActiveUser && mostActiveUser.id === user.id) {
    titles.push(BADGE_DEFINITIONS.liveTitles.mostActiveThisWeek);
  }

  if (leaderboardUsers[0] && leaderboardUsers[0].id === user.id && getLeaderboardTotal(user, activityType, period) > 0) {
    titles.push(BADGE_DEFINITIONS.liveTitles.circleLeader);
  }

  return titles;
}

function getPrimaryHeroBadge(user) {
  const liveTitles = getLiveTitlesForUser(user);

  if (liveTitles.length > 0) {
    return liveTitles[0];
  }

  const earnedMedals = getEarnedSessionMedals(user);
  return earnedMedals[earnedMedals.length - 1] || null;
}

function getCurrentBackfillMap() {
  return state.currentUser.submissions
    .filter((submission) => submission.source === "manual_backfill")
    .reduce((map, submission) => {
      const monthKey = getMonthKey(submission.year, submission.month);

      if (!map[monthKey]) {
        map[monthKey] = {
          year: submission.year,
          month: submission.month,
          pressups: 0,
          running: 0,
          note: submission.note || "",
          createdAt: submission.createdAt
        };
      }

      map[monthKey][submission.activityType] = submission.value;
      map[monthKey].note = submission.note || map[monthKey].note;
      map[monthKey].createdAt = submission.createdAt;
      return map;
    }, {});
}

function renderBackfillHistory() {
  const backfillMap = getCurrentBackfillMap();
  const entries = Object.values(backfillMap).sort((leftEntry, rightEntry) => {
    const leftKey = getMonthKey(leftEntry.year, leftEntry.month);
    const rightKey = getMonthKey(rightEntry.year, rightEntry.month);
    return rightKey.localeCompare(leftKey);
  });

  backfillList.innerHTML = "";

  if (entries.length === 0) {
    const emptyState = document.createElement("p");
    emptyState.className = "leaderboard-empty";
    emptyState.textContent = "No backfills yet. Earlier totals you add here will stay visible to your Circle.";
    backfillList.appendChild(emptyState);
    return;
  }

  entries.forEach((entry) => {
    const card = document.createElement("article");
    card.className = "backfill-item";

    const title = document.createElement("p");
    title.className = "backfill-title";
    title.textContent = formatMonthLabel(entry.year, entry.month);

    const totals = document.createElement("p");
    totals.className = "backfill-meta";
    totals.textContent = `${formatAmount("pressups", entry.pressups)} reps · ${formatAmount("running", entry.running)} km`;

    const meta = document.createElement("p");
    meta.className = "backfill-meta";
    meta.textContent = `Saved ${formatSubmissionDate(entry.createdAt)}${entry.note ? ` · ${entry.note}` : ""}`;

    card.append(title, totals, meta);
    backfillList.appendChild(card);
  });
}

function populateBackfillSelectors() {
  const currentYear = new Date().getFullYear();

  backfillMonthInput.innerHTML = MONTH_NAMES.map((monthName, index) =>
    `<option value="${index + 1}">${monthName}</option>`
  ).join("");

  backfillYearInput.innerHTML = [currentYear - 1, currentYear]
    .map((year) => `<option value="${year}">${year}</option>`)
    .join("");

  backfillMonthInput.value = String(new Date().getMonth() + 1);
  backfillYearInput.value = String(currentYear);
}

function syncBackfillFormToExistingMonth() {
  const year = Number(backfillYearInput.value);
  const month = Number(backfillMonthInput.value);
  const monthKey = getMonthKey(year, month);
  const existingEntry = getCurrentBackfillMap()[monthKey];

  if (existingEntry) {
    backfillPressupsInput.value = existingEntry.pressups ? String(existingEntry.pressups) : "";
    backfillRunningInput.value = existingEntry.running ? String(existingEntry.running) : "";
    backfillNoteInput.value = existingEntry.note || "";
    backfillWarningText.textContent = `A backfill already exists for ${formatMonthLabel(year, month)}. Saving will replace it instead of creating a duplicate.`;
    return;
  }

  backfillPressupsInput.value = "";
  backfillRunningInput.value = "";
  backfillNoteInput.value = "";
  backfillWarningText.textContent = `Backfills for ${formatMonthLabel(year, month)} save as visible manual entries and count toward leaderboard totals.`;
}

function createBadgeElement(badge, className) {
  const element = document.createElement("span");
  element.className = className;

  if (badge.styleClass) {
    element.classList.add(badge.styleClass);
  }

  element.textContent = `${badge.icon} ${badge.label}`;
  return element;
}

function renderIdentity() {
  nameInput.value = state.currentUser.name;
  renderUserAvatar(headerProfileAvatar, state.currentUser);
  renderUserAvatar(heroAvatar, state.currentUser);
  renderUserAvatar(streakAvatar, state.currentUser, "is-small");
  renderUserAvatar(weeklyAvatar, state.currentUser, "is-small");
  renderUserAvatar(settingsProfileAvatar, state.currentUser);
  headerProfileName.textContent = state.currentUser.name || "Your profile";
  heroProfileName.textContent = state.currentUser.name || "Your profile";
  settingsProfileName.textContent = state.currentUser.name || "Your profile";
  renderAvatarPickers();
  renderAccountSection();
}

function renderLaunchSetup() {
  applyBuiltInSupabaseConfig();
  supabaseUrlInput.value = state.backendConfig.url;
  supabaseKeyInput.value = state.backendConfig.anonKey;
  circleNameInput.value = state.currentCircle.createdBy === state.currentUser.id ? state.currentCircle.name : "";

  if (document.activeElement !== inviteCodeInput) {
    const activeInviteCode = normalizeInviteCode(state.currentCircle.inviteCode || "");
    const draftedInviteCode = normalizeInviteCode(inviteCodeInput.value || "");
    inviteCodeInput.value = draftedInviteCode && draftedInviteCode !== activeInviteCode ? inviteCodeInput.value : "";
  }

  updateLaunchSetupControls();
}

function updateLaunchSetupControls() {
  const hasBackendConfig = Boolean(state.backendConfig.url && state.backendConfig.anonKey);
  const canCreateCircle = hasBackendConfig && getCurrentUserHasProfile() && circleNameInput.value.trim().length > 0;
  const canJoinCircle = hasBackendConfig && getCurrentUserHasProfile() && !state.currentCircle.id && inviteCodeInput.value.trim().length > 0;
  backendStatusBadge.className = "settings-status-badge";

  if (!state.backendConfig.url || !state.backendConfig.anonKey) {
    backendStatusBadge.textContent = "Not connected";
    backendStatusText.textContent = "Live sync is not connected yet. localStorage cannot create a shared leaderboard across devices.";
  } else if (state.backendConnection.status === "connected") {
    backendStatusBadge.textContent = "Connected";
    backendStatusBadge.classList.add("is-connected");
    backendStatusText.textContent = `Supabase responded successfully${state.backendConnection.lastCheckedAt ? ` - Checked ${formatSubmissionDate(state.backendConnection.lastCheckedAt)}` : ""}.`;
    backendStatusText.textContent = `Supabase responded successfully${state.backendConnection.lastCheckedAt ? ` - Checked ${formatSubmissionDate(state.backendConnection.lastCheckedAt)}` : ""}.`;
  } else if (state.backendConnection.status === "failed") {
    backendStatusBadge.textContent = "Failed connection";
    backendStatusBadge.classList.add("is-failed");
    backendStatusText.textContent = state.backendConnection.lastError
      ? `Supabase test failed: ${state.backendConnection.lastError}`
      : "Supabase connection failed. The app will keep working in local mode.";
  } else {
    backendStatusBadge.textContent = "Not connected";
    backendStatusText.textContent = "Supabase credentials are saved, but the connection has not been tested yet.";
  }

  circleStatusText.textContent = state.currentCircle.id
    ? `Connected to ${state.currentCircle.name} · Invite code ${state.currentCircle.inviteCode}`
    : "Create a circle or join one with an invite code to unlock the shared leaderboard.";

  createCircleButton.disabled = !canCreateCircle;
  connectBackendButton.disabled = false;
  testBackendButton.disabled = !hasBackendConfig;
  joinCircleButton.disabled = !hasBackendConfig || !getCurrentUserHasProfile() || !inviteCodeInput.value.trim();
  syncCircleButton.disabled = !hasBackendConfig || !state.currentCircle.id || syncState === "syncing";
}

function renderPersonalStats() {
  pressUpsMonthTotalElement.textContent = formatAmount("pressups", getDerivedTotal(state.currentUser, "pressups", "month"));
  pressUpsYearTotalElement.textContent = formatAmount("pressups", getDerivedTotal(state.currentUser, "pressups", "year"));
  kmMonthTotalElement.textContent = formatAmount("running", getDerivedTotal(state.currentUser, "running", "month"));
  kmYearTotalElement.textContent = formatAmount("running", getDerivedTotal(state.currentUser, "running", "year"));
}

function renderProgress() {
  const pressupsMonthTotal = getDerivedTotal(state.currentUser, "pressups", "month");
  const runningMonthTotal = getDerivedTotal(state.currentUser, "running", "month");
  const pressupsGoal = getCurrentMonthGoal(state.currentUser, "pressups");
  const runningGoal = getCurrentMonthGoal(state.currentUser, "running");
  const pressupsPercent = Math.min((pressupsMonthTotal / pressupsGoal) * 100, 100);
  const runningPercent = Math.min((runningMonthTotal / runningGoal) * 100, 100);
  const pressupsRemaining = Math.max(pressupsGoal - pressupsMonthTotal, 0);
  const runningRemaining = Math.max(runningGoal - runningMonthTotal, 0);

  pressupsProgressFill.style.width = `${pressupsPercent}%`;
  runningProgressFill.style.width = `${runningPercent}%`;
  pressupsProgressPercentElement.textContent = `${Math.round(pressupsPercent)}%`;
  runningProgressPercentElement.textContent = `${Math.round(runningPercent)}%`;
  heroGoalValue.textContent = `${formatAmount("pressups", pressupsGoal)} reps · ${formatAmount("running", runningGoal)} km`;

  pressupsProgressText.textContent = pressupsRemaining === 0
    ? `${formatAmount("pressups", pressupsMonthTotal)} of ${formatAmount("pressups", pressupsGoal)} press ups. Goal reached.`
    : `${formatAmount("pressups", pressupsMonthTotal)} of ${formatAmount("pressups", pressupsGoal)} press ups. ${formatAmount("pressups", pressupsRemaining)} to go.`;

  runningProgressText.textContent = runningRemaining === 0
    ? `${formatAmount("running", runningMonthTotal)} of ${formatAmount("running", runningGoal)} km. Goal reached.`
    : `${formatAmount("running", runningMonthTotal)} of ${formatAmount("running", runningGoal)} km. ${formatAmount("running", runningRemaining)} to go.`;
}

function renderHeroStatus() {
  const users = getCircleUsers();
  const pressupsSummary = getLeaderboardSummary("pressups", "month");
  const pressupsGoal = getCurrentMonthGoal(state.currentUser, "pressups");
  const pressupsMonthTotal = getDerivedTotal(state.currentUser, "pressups", "month");
  const streakStats = calculateStreakStats(state.currentUser.submissions);
  const progressPercent = Math.round(Math.min((pressupsMonthTotal / pressupsGoal) * 100, 100));
  const primaryBadge = getPrimaryHeroBadge(state.currentUser);
  const liveTitles = getLiveTitlesForUser(state.currentUser);

  if (!getCurrentUserHasProfile()) {
    heroProfileLabel.textContent = "Save your profile";
    heroRankLabel.textContent = "Add your name to begin";
    heroStreakLabel.textContent = "0-day streak";
    heroActiveBadge.textContent = "No active title yet";
    heroProfileStreak.textContent = "0-day streak";
    heroWeeklyTitleLabel.textContent = "Most Active This Week";
    heroStatusText.textContent = "Save your profile to enter the shared beta leaderboard.";
    compactRankLabel.textContent = "Add your name";
    compactStreakLabel.textContent = "0-day streak";
    compactBadgeLabel.textContent = "No active badge";
    return;
  }

  heroProfileLabel.textContent = state.currentCircle.id
    ? (pressupsSummary.rank === 1 ? "You're leading the circle" : "You've been overtaken")
    : "Launch ready";
  heroRankLabel.textContent = state.currentCircle.id
    ? `#${pressupsSummary.rank || 1} in press ups`
    : `${users.length} athlete${users.length === 1 ? "" : "s"} in view`;
  heroStreakLabel.textContent = `${streakStats.current}-day streak`;
  heroProfileStreak.textContent = `${streakStats.current}-day streak`;
  heroProfileStreak.className = `mini-badge mini-badge-soft${streakStats.current > 0 ? " is-flame" : ""}`;
  heroActiveBadge.textContent = primaryBadge ? `${primaryBadge.icon} ${primaryBadge.label}` : "No active title yet";
  heroActiveBadge.className = `mini-badge${primaryBadge?.styleClass ? ` ${primaryBadge.styleClass}` : " mini-badge-soft"}`;
  heroWeeklyTitleLabel.textContent = liveTitles.some((badge) => badge.id === BADGE_DEFINITIONS.liveTitles.mostActiveThisWeek.id)
    ? `${BADGE_DEFINITIONS.liveTitles.mostActiveThisWeek.icon} ${BADGE_DEFINITIONS.liveTitles.mostActiveThisWeek.label}`
    : "Keep pushing this week";
  compactRankLabel.textContent = state.currentCircle.id
    ? `#${pressupsSummary.rank || 1} this month`
    : "Solo mode";
  compactStreakLabel.textContent = `${streakStats.current}-day streak`;
  compactBadgeLabel.textContent = primaryBadge ? `${primaryBadge.icon} ${primaryBadge.label}` : "No active badge";

  if (!state.currentCircle.id) {
    heroStatusText.textContent = "We're preparing the shared beta leaderboard.";
    return;
  }

  if (pressupsSummary.totalUsers <= 1) {
    heroStatusText.textContent = "No competition yet. Be the one they have to chase.";
    return;
  }

  if (pressupsSummary.rank === 1) {
    heroStatusText.textContent = `You're leading the circle. They're chasing you. ${progressPercent}% of the 2,000-rep target is done.`;
    return;
  }

  if (pressupsSummary.nextUser && pressupsSummary.gapToNext > 0) {
    heroStatusText.textContent = `${formatAmount("pressups", pressupsSummary.gapToNext)} press ups to catch ${pressupsSummary.nextUser.name}.`;
    return;
  }

  heroStatusText.textContent = `You are currently #${pressupsSummary.rank} this month and ${progressPercent}% of the way to your press-up goal. One more session changes the board.`;
}

function renderGoalManager() {
  const pressupsGoal = getCurrentMonthGoal(state.currentUser, "pressups");
  const runningGoal = getCurrentMonthGoal(state.currentUser, "running");
  const pressupsLocked = true;
  const runningLocked = hasUsedMonthlyGoalChange(state.currentUser, "running");

  pressupsGoalInput.value = pressupsGoal;
  runningGoalInput.value = runningGoal;
  pressupsGoalInput.disabled = pressupsLocked;
  pressupsGoalInput.readOnly = true;
  runningGoalInput.disabled = runningLocked;
  pressupsGoalButton.disabled = pressupsLocked;
  runningGoalButton.disabled = runningLocked;
  pressupsGoalButton.textContent = "Fixed Target";
  pressupsGoalForm.classList.toggle("is-locked", pressupsLocked);
  runningGoalForm.classList.toggle("is-locked", runningLocked);

  pressupsGoalHelperText.textContent = pressupsLocked
    ? "Fixed group target: 2,000 reps."
    : "You can update your press-up goal once per calendar month.";

  runningGoalHelperText.textContent = runningLocked
    ? "You have already changed this month's running goal. You can change it again next month."
    : "You can update your running goal once per calendar month.";
}

function renderStatsSection() {
  statsContent.classList.toggle("is-collapsed", !dashboardUiState.statsExpanded);
  statsToggleButton.setAttribute("aria-expanded", String(dashboardUiState.statsExpanded));
  statsToggleButton.textContent = dashboardUiState.statsExpanded ? "Hide stats" : "Show stats";
}

function renderStreaks() {
  const streakStats = calculateStreakStats(state.currentUser.submissions);
  const milestones = [1, 3, 7, 14, 21, 30];
  const nextMilestone = milestones.find((milestone) => streakStats.current < milestone) || (milestones[milestones.length - 1] + 7);
  const previousMilestone = [...milestones].reverse().find((milestone) => milestone <= streakStats.current) || 0;
  const streakProgressPercent = nextMilestone === previousMilestone
    ? 100
    : Math.max(0, Math.min(((streakStats.current - previousMilestone) / (nextMilestone - previousMilestone)) * 100, 100));
  let streakMessage = "Everyone starts somewhere.";

  if (streakStats.current >= 14) {
    streakMessage = "You don't miss.";
  } else if (streakStats.current >= 7) {
    streakMessage = "You're building momentum.";
  } else if (streakStats.current >= 3) {
    streakMessage = "Now it's getting real.";
  } else if (streakStats.current >= 1) {
    streakMessage = "Everyone starts somewhere.";
  }

  currentStreakElement.textContent = `${streakStats.current}`;
  bestStreakElement.textContent = `${streakStats.best}`;
  currentStreakElement.classList.toggle("is-flame", streakStats.current > 0);

  streakHelperText.textContent = streakStats.current > 0
    ? streakMessage
    : "Log press ups or KM today to start a new streak.";
  streakMilestoneText.textContent = `Streak: ${streakStats.current} / ${nextMilestone} day${nextMilestone === 1 ? "" : "s"} - next milestone`;
  streakProgressFill.style.width = `${streakProgressPercent}%`;
}

function renderWeeklySummary() {
  const startOfWeek = getStartOfWeek();
  const endOfWeek = new Date(startOfWeek);
  endOfWeek.setDate(startOfWeek.getDate() + 7);

  const weeklySubmissions = state.currentUser.submissions.filter((submission) => {
    if (submission.source === "manual_backfill") {
      return false;
    }

    const submissionDate = new Date(submission.activityDate || submission.createdAt);
    return submissionDate >= startOfWeek && submissionDate < endOfWeek;
  });

  const pressupsTotal = weeklySubmissions
    .filter((submission) => submission.activityType === "pressups")
    .reduce((total, submission) => total + submission.value, 0);

  const runningTotal = weeklySubmissions
    .filter((submission) => submission.activityType === "running")
    .reduce((total, submission) => total + submission.value, 0);

  const activeDays = new Set(weeklySubmissions.map(getDateKeyFromSubmission)).size;

  weeklyPressupsTotalElement.textContent = `${formatAmount("pressups", pressupsTotal)} reps`;
  weeklyRunningTotalElement.textContent = `${formatAmount("running", runningTotal)} km`;
  weeklyActiveDaysElement.textContent = `${activeDays}`;
}

function getLastSevenDaysData(activityType) {
  const days = [];
  const today = new Date();

  for (let index = 6; index >= 0; index -= 1) {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() - index);
    const dayKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

    const total = state.currentUser.submissions.reduce((sum, submission) => {
      if (submission.source === "manual_backfill" || submission.activityType !== activityType) {
        return sum;
      }

      return getDateKeyFromSubmission(submission) === dayKey ? sum + submission.value : sum;
    }, 0);

    days.push({
      label: date.toLocaleDateString([], { weekday: "short" }),
      total: activityType === "running" ? roundRunningValue(total) : total
    });
  }

  return days;
}

function renderChart(chartElement, activityType, totalElement) {
  const data = getLastSevenDaysData(activityType);
  const highestValue = Math.max(...data.map((entry) => entry.total), 0);
  const total = data.reduce((sum, entry) => sum + entry.total, 0);

  totalElement.textContent = activityType === "running"
    ? `${formatAmount(activityType, total)} km`
    : `${formatAmount(activityType, total)} reps`;

  chartElement.innerHTML = "";

  data.forEach((entry) => {
    const day = document.createElement("div");
    day.className = "chart-day";

    const value = document.createElement("p");
    value.className = "chart-day-value";
    value.textContent = formatAmount(activityType, entry.total);

    const barWrap = document.createElement("div");
    barWrap.className = "chart-bar-wrap";

    const bar = document.createElement("div");
    bar.className = activityType === "running" ? "chart-bar is-cool" : "chart-bar";

    const heightPercent = highestValue === 0 ? 6 : Math.max((entry.total / highestValue) * 100, 6);
    bar.style.height = `${heightPercent}%`;

    const label = document.createElement("p");
    label.className = "chart-day-label";
    label.textContent = entry.label;

    barWrap.appendChild(bar);
    day.append(value, barWrap, label);
    chartElement.appendChild(day);
  });
}

function renderCharts() {
  renderChart(pressupsChartElement, "pressups", pressupsChartTotalElement);
  renderChart(runningChartElement, "running", runningChartTotalElement);
}

function renderActivityLog() {
  const submissions = [...state.currentUser.submissions]
    .sort((leftEntry, rightEntry) => new Date(rightEntry.createdAt) - new Date(leftEntry.createdAt))
    .slice(0, dashboardUiState.showAllActivity ? MAX_ACTIVITY_ITEMS : INITIAL_ACTIVITY_ITEMS);

  activityList.innerHTML = "";
  activityExpandButton.textContent = dashboardUiState.showAllActivity ? "Show fewer" : "See more";
  activityExpandButton.setAttribute("aria-expanded", String(dashboardUiState.showAllActivity));
  activityExpandButton.disabled = state.currentUser.submissions.length <= INITIAL_ACTIVITY_ITEMS;

  if (submissions.length === 0) {
    const emptyState = document.createElement("p");
    emptyState.className = "activity-empty";
    emptyState.textContent = "Your recent live and backfilled activity will show up here after your first entry.";
    activityList.appendChild(emptyState);
    return;
  }

  submissions.forEach((submission) => {
    const config = ACTIVITY_CONFIG[submission.activityType];
    const item = document.createElement("article");
    item.className = "activity-item";
    item.classList.add("is-removable");
    item.setAttribute("role", "button");
    item.setAttribute("tabindex", "0");

    const main = document.createElement("div");
    main.className = "activity-main";

    const avatar = createAvatarElement(state.currentUser, "is-small");
    const details = document.createElement("div");

    const count = document.createElement("p");
    count.className = "activity-count";

    if (submission.source === "manual_backfill") {
      count.textContent = submission.activityType === "running"
        ? `Backfilled ${formatAmount("running", submission.value)} km for ${MONTH_NAMES[submission.month - 1]}`
        : `Backfilled ${formatAmount("pressups", submission.value)} press ups for ${MONTH_NAMES[submission.month - 1]}`;
    } else {
      count.textContent = submission.activityType === "running"
        ? `${state.currentUser.name || "You"} showed up. ${formatAmount(submission.activityType, submission.value)} km logged.`
        : `${state.currentUser.name || "You"} showed up. ${formatAmount(submission.activityType, submission.value)} reps logged.`;
    }

    const date = document.createElement("p");
    date.className = "activity-date";
    date.textContent = submission.source === "manual_backfill"
      ? `${formatMonthLabel(submission.year, submission.month)} · Saved ${formatSubmissionDate(submission.createdAt)}`
      : formatSubmissionDate(submission.createdAt);

      const tag = document.createElement("span");
      tag.className = `activity-tag ${config.badgeClass}`;
      tag.textContent = submission.source === "manual_backfill" ? "Manual Backfill" : config.label;

      details.append(count, date);
      main.append(avatar, details);
      item.append(main, tag);
      item.addEventListener("click", () => openDeleteSubmissionModal(submission.id));
      item.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          openDeleteSubmissionModal(submission.id);
        }
      });
      activityList.appendChild(item);
    });
}

function renderAchievements() {
  const earnedMedals = getEarnedSessionMedals(state.currentUser);
  const liveTitles = getLiveTitlesForUser(state.currentUser);

  achievementsList.innerHTML = "";
  achievementsList.classList.remove("is-empty");

  if (earnedMedals.length === 0 && liveTitles.length === 0) {
    achievementsList.classList.add("is-empty");
    achievementsList.innerHTML = '<p class="leaderboard-empty">Your first medals will unlock after live submissions start landing.</p>';
    return;
  }

  [...liveTitles, ...earnedMedals].forEach((badge) => {
    achievementsList.appendChild(createBadgeElement(
      badge,
      `achievement-badge${badge.id === BADGE_DEFINITIONS.sessionMedals.tripleStack.id ? " is-flame" : ""}`
    ));
  });
}

function renderLeaderboardEmptyState(message) {
  leaderboardList.innerHTML = "";
  const ghostRow = document.createElement("article");
  ghostRow.className = "leaderboard-row";
  ghostRow.innerHTML = `
    <div class="leaderboard-athlete">
      <span class="leaderboard-rank">1</span>
      <div class="leaderboard-athlete-main">
        <div class="avatar is-leaderboard"><span class="avatar-fallback">?</span></div>
        <div class="leaderboard-name-wrap">
          <p class="leaderboard-name">Open spot</p>
          <p class="leaderboard-meta">Be the one they have to chase.</p>
        </div>
      </div>
    </div>
    <div class="leaderboard-score-wrap">
      <p class="leaderboard-score is-warm">0</p>
      <p class="leaderboard-score-secondary">Waiting for the first log</p>
    </div>
  `;
  leaderboardList.appendChild(ghostRow);
  const emptyState = document.createElement("p");
  emptyState.className = "leaderboard-empty";
  emptyState.textContent = message;
  leaderboardList.appendChild(emptyState);
}

function renderLeaderboard() {
  const { activityType, period } = state.leaderboardView;
  const config = ACTIVITY_CONFIG[activityType];
  const secondaryPeriod = period === "month" ? "year" : "month";
  const sortedUsers = getSortedLeaderboardUsers();
  const visibleUsers = dashboardUiState.showFullLeaderboard ? sortedUsers : sortedUsers.slice(0, INITIAL_LEADERBOARD_ITEMS);
  const usersWithAnySubmission = sortedUsers.filter((user) => user.submissions.length > 0);
  const hiddenUsersCount = Math.max(sortedUsers.length - INITIAL_LEADERBOARD_ITEMS, 0);
  const defaultCompareText = "No competition yet. Be the one they have to chase.";

  logLeaderboardDebug("Computed leaderboard rows", {
    authUserId: getAuthUserId(),
    activeCircleId: state.currentCircle.id || null,
    activityType,
    period,
    totalUsers: sortedUsers.length,
    usersWithAnySubmission: usersWithAnySubmission.length,
    rows: sortedUsers.map((user) => ({
      id: user.id,
      name: user.name,
      monthPressups: getLeaderboardTotal(user, "pressups", "month"),
      yearPressups: getLeaderboardTotal(user, "pressups", "year"),
      monthRunning: getLeaderboardTotal(user, "running", "month"),
      yearRunning: getLeaderboardTotal(user, "running", "year"),
      submissions: user.submissions.length
    }))
  });

  leaderboardDescription.textContent = `Ranking by ${period === "month" ? "monthly" : "yearly"} ${config.label.toLowerCase()}.`;
  if (leaderboardCompareText) {
    leaderboardCompareText.textContent = getLeaderboardComparisonText(activityType, period);
  }
  leaderboardExpandButton.textContent = dashboardUiState.showFullLeaderboard
    ? "Show top 3"
    : `View full leaderboard${hiddenUsersCount > 0 ? ` (+${hiddenUsersCount} more)` : " →"}`;
  leaderboardExpandButton.setAttribute("aria-expanded", String(dashboardUiState.showFullLeaderboard));
  leaderboardExpandButton.disabled = sortedUsers.length <= INITIAL_LEADERBOARD_ITEMS;

  pressUpsToggle.classList.toggle("is-active", activityType === "pressups");
  kmToggle.classList.toggle("is-active", activityType === "running");
  monthToggle.classList.toggle("is-active", period === "month");
  yearToggle.classList.toggle("is-active", period === "year");

  pressUpsToggle.setAttribute("aria-pressed", String(activityType === "pressups"));
  kmToggle.setAttribute("aria-pressed", String(activityType === "running"));
  monthToggle.setAttribute("aria-pressed", String(period === "month"));
  yearToggle.setAttribute("aria-pressed", String(period === "year"));

  if (!getCurrentUserHasProfile()) {
    leaderboardExpandButton.disabled = true;
    if (leaderboardCompareText) {
      leaderboardCompareText.textContent = "Save your profile to start chasing the board.";
    }
    renderLeaderboardEmptyState("Save your profile to join the shared beta leaderboard.");
    return;
  }

  if (!state.currentCircle.id) {
    if (sortedUsers.length === 1) {
      leaderboardExpandButton.disabled = true;
      if (leaderboardCompareText) {
        leaderboardCompareText.textContent = defaultCompareText;
      }
      renderLeaderboardEmptyState("No competition yet. Be the one they have to chase.");
      return;
    }
  }

  if (sortedUsers.length <= 1 || usersWithAnySubmission.length === 0) {
    leaderboardExpandButton.disabled = true;
    if (leaderboardCompareText) {
      leaderboardCompareText.textContent = defaultCompareText;
    }
    renderLeaderboardEmptyState("No competition yet. Be the one they have to chase.");
    return;
  }

  leaderboardList.innerHTML = "";

  visibleUsers.forEach((user, index) => {
    const trueIndex = sortedUsers.findIndex((candidate) => candidate.id === user.id);
    const row = document.createElement("article");
    row.className = "leaderboard-row";

    if (user.id === state.currentUser.id) {
      row.classList.add("is-current-user");
    }

    const athlete = document.createElement("div");
    athlete.className = "leaderboard-athlete";

    const rank = document.createElement("span");
    rank.className = "leaderboard-rank";
    rank.textContent = String(trueIndex + 1);

    const athleteMain = document.createElement("div");
    athleteMain.className = "leaderboard-athlete-main";

    const avatar = createAvatarElement(user, "is-leaderboard");
    const nameWrap = document.createElement("div");
    nameWrap.className = "leaderboard-name-wrap";

    const name = document.createElement("span");
    name.className = "leaderboard-name";
    name.textContent = user.name || "Unnamed";

    const meta = document.createElement("p");
    meta.className = "leaderboard-meta";
    meta.textContent = `${config.label} focus`;

    nameWrap.append(name, meta);

    const rowBadges = getLiveTitlesForUser(user, activityType, period);

    if (rowBadges.length > 0) {
      const badgeRow = document.createElement("div");
      badgeRow.className = "leaderboard-badge-row";
      rowBadges.slice(0, 2).forEach((badge) => {
        badgeRow.appendChild(createBadgeElement(badge, "leaderboard-mini-badge"));
      });
      nameWrap.appendChild(badgeRow);
    }

    if (user.id === state.currentUser.id) {
      const badge = document.createElement("span");
      badge.className = "leaderboard-badge";
      badge.textContent = "You";
      nameWrap.appendChild(badge);
    }

    athleteMain.append(avatar, nameWrap);
    athlete.append(rank, athleteMain);

    const score = document.createElement("span");
    score.className = `leaderboard-score ${config.scoreClass}`;
    score.textContent = `${formatAmount(activityType, getLeaderboardTotal(user, activityType, period))} ${config.unit}`;

    const context = document.createElement("span");
    context.className = "leaderboard-context";
    context.textContent = `${secondaryPeriod === "month" ? "Year" : "Month"} ${formatAmount(activityType, getLeaderboardTotal(user, activityType, secondaryPeriod))}`;

    row.append(athlete, score, context);
    leaderboardList.appendChild(row);
  });
}

function renderApp() {
  renderAuthGate();

  if (!isAuthenticated()) {
    renderAccountSection();
    renderAdminTools();
    return;
  }

  if (ensureCurrentMonthGoal(state.currentUser)) {
    saveState();
  }

  renderIdentity();
  renderLaunchSetup();
  renderDailyStatusLine();
  renderLatestEffort();
  renderInactivityNudge();
  renderStatsSection();
  renderPersonalStats();
  renderProgress();
  renderHeroStatus();
  renderGoalManager();
  renderStreaks();
  renderWeeklySummary();
  renderCharts();
  renderActivityLog();
  renderAchievements();
  renderLeaderboard();
  renderBackfillHistory();
  renderSyncStatus();
  renderAdminTools();
  maybeBootstrapSharedBeta("render-app");
}

function setLeaderboardActivityType(activityType) {
  state.leaderboardView.activityType = activityType;
  registerLeaderboardView();
  saveState();
  renderLeaderboard();
}

function setLeaderboardPeriod(period) {
  state.leaderboardView.period = period;
  registerLeaderboardView();
  saveState();
  renderLeaderboard();
}

function normalizeInviteCode(value) {
  return value.trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
}

function normalizeSupabaseUrl(value) {
  return value
    .trim()
    .replace(/\/rest\/v1\/?$/i, "")
    .replace(/\/+$/g, "");
}

function applyBuiltInSupabaseConfig() {
  const normalizedUrl = normalizeSupabaseUrl(SUPABASE_URL);
  const didChange = state.backendConfig.url !== normalizedUrl || state.backendConfig.anonKey !== SUPABASE_PUBLISHABLE_KEY;

  state.backendConfig.url = normalizedUrl;
  state.backendConfig.anonKey = SUPABASE_PUBLISHABLE_KEY;

  logLeaderboardDebug("Supabase config detected", {
    provider: "supabase",
    url: normalizedUrl,
    hasPublishableKey: Boolean(SUPABASE_PUBLISHABLE_KEY)
  });

  if (didChange) {
    supabaseClient = null;
    saveState();
  }
}

function copyTextToClipboard(text) {
  if (!text) {
    return Promise.reject(new Error("Nothing to copy."));
  }

  if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    return navigator.clipboard.writeText(text);
  }

  const fallbackField = document.createElement("textarea");
  fallbackField.value = text;
  fallbackField.setAttribute("readonly", "");
  fallbackField.style.position = "absolute";
  fallbackField.style.left = "-9999px";
  document.body.appendChild(fallbackField);
  fallbackField.select();

  try {
    document.execCommand("copy");
    document.body.removeChild(fallbackField);
    return Promise.resolve();
  } catch (error) {
    document.body.removeChild(fallbackField);
    return Promise.reject(error);
  }
}

function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) {
    return;
  }

  if (window.location.protocol === "file:") {
    return;
  }

  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./service-worker.js").catch((error) => {
      console.warn("[Only Gains] Service worker registration failed.", error);
    });
  });
}

function buildInviteCodeSeed(circleName) {
  const cleanedName = circleName.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return (cleanedName || "GAIN").slice(0, 4).padEnd(4, "X");
}

function ensureSupabaseClient() {
  const normalizedUrl = normalizeSupabaseUrl(state.backendConfig.url);

  if (!normalizedUrl || !state.backendConfig.anonKey) {
    throw new Error("The built-in live leaderboard config is missing.");
  }

  if (!window.supabase || typeof window.supabase.createClient !== "function") {
    throw new Error("The Supabase browser client did not load.");
  }

  if (state.backendConfig.url !== normalizedUrl) {
    state.backendConfig.url = normalizedUrl;
    saveState();
  }

  if (!supabaseClient) {
    console.log("[Only Gains] Creating Supabase client with base URL:", normalizedUrl);
    supabaseClient = window.supabase.createClient(normalizedUrl, state.backendConfig.anonKey);
  }

  return supabaseClient;
}

async function testSupabaseConnection() {
  const normalizedUrl = normalizeSupabaseUrl(state.backendConfig.url);

  console.log("[Only Gains] Testing Supabase connection with base URL:", normalizedUrl);
  const client = ensureSupabaseClient();
  const tablesToCheck = ["profiles", "circles", "circle_memberships", "submissions"];

  for (const tableName of tablesToCheck) {
    const response = await client.from(tableName).select("*", { head: true, count: "exact" }).limit(1);

    if (response.error) {
      throw new Error(`${tableName}: ${response.error.message}`);
    }
  }

  return true;
}

function mapAuthError(error, mode = "login") {
  const message = error?.message || "";
  const normalizedMessage = message.toLowerCase();

  if (normalizedMessage.includes("invalid login credentials")) {
    return "That email or password did not match. Try again.";
  }

  if (normalizedMessage.includes("email rate limit")) {
    return "Too many auth emails were requested. Give it a moment and try again.";
  }

  if (normalizedMessage.includes("user already registered")) {
    return "An account with that email already exists. Try logging in instead.";
  }

  if (normalizedMessage.includes("password should be at least")) {
    return "Choose a stronger password with at least 8 characters.";
  }

  if (normalizedMessage.includes("email not confirmed")) {
    return "Check your inbox and confirm your email before logging in.";
  }

  if (normalizedMessage.includes("network")) {
    return "We couldn't reach Supabase right now. Check your connection and try again.";
  }

  return mode === "signup"
    ? "We couldn't create that account right now."
    : "We couldn't log you in right now.";
}

function createPendingMigrationDraft() {
  if (!hasLocalProfileSnapshot()) {
    return null;
  }

  return {
    oldUserId: state.currentUser.id,
    user: cloneSerializable(state.currentUser),
    currentCircle: cloneSerializable(state.currentCircle),
    createdAt: new Date().toISOString()
  };
}

function queuePendingMigrationForAuthUser(authUser) {
  if (!authUser) {
    return;
  }

  if (state.currentUser.id === authUser.id) {
    return;
  }

  if (state.auth.localMigrationCompletedForUserId === authUser.id) {
    return;
  }

  const draft = createPendingMigrationDraft();

  if (!draft) {
    return;
  }

  state.pendingMigration = draft;
  saveState();
}

async function fetchProfileRecordById(userId) {
  const client = ensureSupabaseClient();
  const { data, error } = await client.from("profiles").select("*").eq("id", userId).maybeSingle();

  if (error) {
    logSupabaseError("Profile fetch failed", { userId, error });
    throw error;
  }

  return data || null;
}

async function fetchCircleRecordById(circleId) {
  const client = ensureSupabaseClient();
  const { data, error } = await client.from("circles").select("*").eq("id", circleId).maybeSingle();

  if (error) {
    logSupabaseError("Circle fetch failed", { circleId, error });
    throw error;
  }

  return data || null;
}

async function persistActiveCircleToProfile(circleId) {
  if (!isAuthenticated()) {
    return;
  }

  const client = ensureSupabaseClient();
  const { error } = await client.from("profiles").update({ active_circle_id: circleId || null }).eq("id", getAuthUserId());

  if (error) {
    const normalizedMessage = (error.message || "").toLowerCase();

    if (normalizedMessage.includes("active_circle_id") || error.code === "PGRST204" || error.code === "42703") {
      return;
    }

    logSupabaseError("Active circle update failed", { circleId, error });
    throw error;
  }
}

function mapCircleRecordToState(circleRecord) {
  if (!circleRecord) {
    return {
      id: "",
      name: "",
      inviteCode: "",
      createdBy: ""
    };
  }

  return {
    id: circleRecord.id,
    name: circleRecord.name,
    inviteCode: circleRecord.invite_code,
    createdBy: circleRecord.created_by
  };
}

async function ensureBetaCircleAssignment() {
  if (!isAuthenticated()) {
    return null;
  }

  logLeaderboardDebug("Resolving beta circle", {
    authUserId: getAuthUserId(),
    activeCircleId: state.currentCircle.id || null,
    betaCircleId: DEFAULT_BETA_CIRCLE_ID || null,
    betaInviteCode: DEFAULT_BETA_CIRCLE_INVITE_CODE
  });

  if (!DEFAULT_BETA_CIRCLE_ID) {
    throw new Error("The shared beta circle id is missing.");
  }

  const client = ensureSupabaseClient();
  const membershipInsertResponse = await client
    .from("circle_memberships")
    .upsert({
      circle_id: DEFAULT_BETA_CIRCLE_ID,
      user_id: getAuthUserId(),
      role: "member"
    });

  if (membershipInsertResponse.error) {
    logSupabaseError("Beta membership insert failed", membershipInsertResponse.error);
    throw new Error(membershipInsertResponse.error.message || "We couldn't connect you to the shared beta leaderboard.");
  }

  let betaCircle = {
    id: DEFAULT_BETA_CIRCLE_ID,
    name: DEFAULT_BETA_CIRCLE_NAME,
    invite_code: DEFAULT_BETA_CIRCLE_INVITE_CODE,
    created_by: ""
  };

  try {
    const fetchedBetaCircle = await fetchCircleRecordById(DEFAULT_BETA_CIRCLE_ID);

    if (fetchedBetaCircle) {
      betaCircle = fetchedBetaCircle;
    }
  } catch (error) {
    logSupabaseError("Beta circle fetch after membership upsert failed", error);
  }

  await persistActiveCircleToProfile(DEFAULT_BETA_CIRCLE_ID);
  state.currentCircle = mapCircleRecordToState(betaCircle);
  logLeaderboardDebug("Beta circle resolved", {
    authUserId: getAuthUserId(),
    activeCircleId: state.currentCircle.id,
    betaCircleId: DEFAULT_BETA_CIRCLE_ID
  });
  return betaCircle;
}

async function ensureSharedBetaReady(options = {}) {
  const { fetchData = true } = options;

  if (!isAuthenticated() || !hasBackendConfig()) {
    return false;
  }

  const betaCircle = await ensureBetaCircleAssignment();

  if (!betaCircle) {
    return false;
  }

  state.currentCircle = mapCircleRecordToState(betaCircle);

  if (fetchData) {
    await fetchCircleData(state.currentCircle.id);
  }

  return true;
}

async function loadActiveCircleForCurrentUser(profileRecord = null) {
  if (!isAuthenticated()) {
    state.currentCircle = {
      id: "",
      name: "",
      inviteCode: "",
      createdBy: ""
    };
    state.circleUsers = [];
    return;
  }

  const betaCircle = await ensureBetaCircleAssignment();

  if (!betaCircle) {
    state.currentCircle = {
      id: "",
      name: "",
      inviteCode: "",
      createdBy: ""
    };
    state.circleUsers = [];
    state.currentUser.submissions = [];
    state.lastSyncedAt = "";
    saveState();
    return;
  }

  await fetchCircleData(betaCircle.id);
}

async function loadAuthenticatedUserProfile(authUser) {
  queuePendingMigrationForAuthUser(authUser);
  const remoteProfile = await fetchProfileRecordById(authUser.id);
  const pendingMigrationUser = state.pendingMigration?.user || {};
  const fallbackName = remoteProfile?.name || pendingMigrationUser.name || state.currentUser.name || getDefaultProfileName(authUser.email);
  const fallbackAvatar = remoteProfile?.avatar || pendingMigrationUser.avatar || state.currentUser.avatar || "";
  const fallbackAccentColor = remoteProfile?.accent_color || pendingMigrationUser.avatarColor || state.currentUser.avatarColor || DEFAULT_AVATAR_COLOR;

  state.currentUser = ensureUserShape({
    ...state.currentUser,
    id: authUser.id,
    name: fallbackName,
    avatar: fallbackAvatar,
    avatarColor: fallbackAccentColor,
    createdAt: remoteProfile?.created_at || authUser.created_at || state.currentUser.createdAt
  });

  await syncProfileToBackend();
  await loadActiveCircleForCurrentUser(remoteProfile);
  saveState();
}

async function syncAuthSession(session) {
  if (authSyncPromise) {
    await authSyncPromise;
  }

  authSyncPromise = (async () => {
    authSession = session;
    logLeaderboardDebug("Auth session changed", {
      authUserId: session?.user?.id || null,
      email: session?.user?.email || null,
      status: session?.user ? "authenticated" : "signed_out"
    });
    state.auth.userId = session?.user?.id || "";
    state.auth.email = session?.user?.email || "";
    state.auth.status = session?.user ? "authenticated" : "signed_out";

    if (!session?.user) {
      adminToolsUnlocked = false;
      state.currentUser = createDefaultState().currentUser;
      state.currentCircle = {
        id: "",
        name: "",
        inviteCode: "",
        createdBy: ""
      };
      state.circleUsers = [];
      state.lastSyncedAt = "";
      stopCircleSyncPolling();
      saveState();
      renderAuthStatusMessage("Use your email and password to keep your profile and leaderboard synced across devices.");
      renderApp();
      return;
    }

    try {
      await loadAuthenticatedUserProfile(session.user);
      setBackendConnectionStatus("connected");
      renderAuthStatusMessage("Your account is ready. You can log activity from any device.", "success");
      renderApp();
      startCircleSyncPolling();

      if (canSyncCircle()) {
        void syncCircleData({
          reason: "auth-session",
          silent: true,
          notifyOnFailure: false,
          skipProfileSync: true
        });
      } else {
        maybeBootstrapSharedBeta("auth-session");
      }
    } catch (error) {
      logSupabaseError("Auth session bootstrap failed", error);
      setBackendConnectionStatus("failed", error.message || "Auth bootstrap failed.");
      renderAuthStatusMessage("We signed you in, but we could not load your profile yet.", "error");
      renderApp();
    } finally {
      saveState();
    }
  })();

  try {
    await authSyncPromise;
  } finally {
    authSyncPromise = null;
  }
}

async function initializeAuth() {
  const client = ensureSupabaseClient();
  client.auth.onAuthStateChange((event, session) => {
    void syncAuthSession(session);
  });

  const { data, error } = await client.auth.getSession();

  if (error) {
    logSupabaseError("Supabase auth session fetch failed", error);
    renderAuthStatusMessage("We could not restore your session. Try logging in again.", "error");
    return;
  }

  await syncAuthSession(data.session);
}

async function generateUniqueInviteCode(circleName) {
  const client = ensureSupabaseClient();
  const seed = buildInviteCodeSeed(circleName);

  for (let attempt = 0; attempt < 8; attempt += 1) {
    const suffix = Math.random().toString(36).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(2, 6).padEnd(4, "7");
    const inviteCode = normalizeInviteCode(`${seed}${suffix}`);

    if (!inviteCode) {
      continue;
    }

    const existingCircleResponse = await client
      .from("circles")
      .select("id")
      .eq("invite_code", inviteCode)
      .maybeSingle();

    if (existingCircleResponse.error) {
      throw existingCircleResponse.error;
    }

    if (!existingCircleResponse.data) {
      return inviteCode;
    }
  }

  throw new Error("We couldn't generate a unique invite code. Please try again.");
}

function upsertProfilePayload() {
  const authUserId = getAuthUserId();
  return {
    id: authUserId || state.currentUser.id,
    name: state.currentUser.name || getDefaultProfileName(getAuthUserEmail()),
    avatar: state.currentUser.avatar || "",
    accent_color: state.currentUser.avatarColor || DEFAULT_AVATAR_COLOR,
    created_at: state.currentUser.createdAt
  };
}

async function syncProfileToBackend() {
  if (!isAuthenticated()) {
    throw new Error("Log in before connecting live sync.");
  }

  const client = ensureSupabaseClient();
  const profilePayload = upsertProfilePayload();
  logLeaderboardDebug("Profile upsert starting", {
    table: "profiles",
    authUserId: getAuthUserId(),
    profileId: profilePayload.id
  });
  const { error } = await client.from("profiles").upsert(profilePayload);

  if (error) {
    logSupabaseError("Profile upsert failed", { profilePayload, error });
    throw error;
  }

  state.currentUser.id = profilePayload.id;
  state.currentUser.name = profilePayload.name;
  logLeaderboardDebug("Profile upsert succeeded", {
    table: "profiles",
    authUserId: getAuthUserId(),
    profileId: profilePayload.id
  });
}

async function fetchCircleData(circleId) {
  const client = ensureSupabaseClient();
  const effectiveCircleId = BETA_CIRCLE_ID || circleId;
  logLeaderboardDebug("Fetching circle data", {
    table: "circle_memberships/profiles/submissions",
    authUserId: getAuthUserId(),
    activeCircleId: state.currentCircle.id || null,
    requestedCircleId: circleId,
    effectiveCircleId
  });
  const membershipResponse = await client
    .from("circle_memberships")
    .select("circle_id, user_id, role, joined_at")
    .eq("circle_id", effectiveCircleId);

  if (membershipResponse.error) {
    logSupabaseError("Circle membership fetch failed", { table: "circle_memberships", circleId: effectiveCircleId, error: membershipResponse.error });
    throw membershipResponse.error;
  }

  const memberships = membershipResponse.data || [];
  const userIds = memberships.map((membership) => membership.user_id);

  const profileResponse = userIds.length === 0
    ? { data: [], error: null }
    : await client.from("profiles").select("*").in("id", userIds);

  if (profileResponse.error) {
    logSupabaseError("Profile fetch for circle failed", { circleId, userIds, error: profileResponse.error });
    throw profileResponse.error;
  }

  const submissionResponse = await client
    .from("submissions")
    .select("*")
    .eq("circle_id", effectiveCircleId)
    .order("created_at", { ascending: false });

  if (submissionResponse.error) {
    logSupabaseError("Submission fetch for circle failed", { table: "submissions", circleId: effectiveCircleId, error: submissionResponse.error });
    throw submissionResponse.error;
  }

  const profilesById = new Map((profileResponse.data || []).map((profile) => [profile.id, profile]));
  const submissionsByUserId = new Map();

  (submissionResponse.data || []).forEach((row) => {
    const userSubmissions = submissionsByUserId.get(row.user_id) || [];
    userSubmissions.push(
      createSubmission({
        id: row.id,
        userId: row.user_id,
        userName: profilesById.get(row.user_id)?.name || "",
        activityType: row.activity_type,
        value: Number(row.value),
        createdAt: row.created_at,
        activityDate: row.activity_date,
        source: row.source || "live",
        note: row.note || ""
      })
    );
    submissionsByUserId.set(row.user_id, userSubmissions);
  });

  const allUsers = memberships.map((membership) => {
    const profile = profilesById.get(membership.user_id) || {};
    return ensureUserShape({
      id: membership.user_id,
      name: profile.name || "",
      avatar: profile.avatar || "",
      avatarColor: profile.accent_color || DEFAULT_AVATAR_COLOR,
      createdAt: profile.created_at || new Date().toISOString(),
      submissions: submissionsByUserId.get(membership.user_id) || [],
      monthlyGoals: membership.user_id === state.currentUser.id ? state.currentUser.monthlyGoals : {},
      goalChangeHistory: membership.user_id === state.currentUser.id ? state.currentUser.goalChangeHistory : {}
    });
  });

  const remoteCurrentUser = allUsers.find((user) => user.id === state.currentUser.id);
  const currentUserSubmissions = remoteCurrentUser ? remoteCurrentUser.submissions : [];

  logLeaderboardDebug("Circle data fetched", {
    authUserId: getAuthUserId(),
    activeCircleId: effectiveCircleId,
    membershipCount: memberships.length,
    profileCount: (profileResponse.data || []).length,
    remoteSubmissionCount: (submissionResponse.data || []).length,
    remoteCurrentUserFound: Boolean(remoteCurrentUser),
    remoteUsers: allUsers.map((user) => ({
      id: user.id,
      name: user.name,
      submissions: user.submissions.length
    }))
  });

  state.currentUser.submissions = currentUserSubmissions;
  state.circleUsers = allUsers.filter((user) => user.id !== state.currentUser.id);
  state.currentCircle.id = effectiveCircleId;
  state.lastSyncedAt = new Date().toISOString();
  saveState();
  setSyncState("synced");
}

async function deleteSubmissionFromBackend(submissionId) {
  const client = ensureSupabaseClient();
  const { error } = await client.from("submissions").delete().eq("id", submissionId);

  if (error) {
    logSupabaseError("Submission delete failed", { submissionId, error });
    throw error;
  }
}

async function deleteAllSubmissionsForCircle(circleId) {
  const client = ensureSupabaseClient();
  const { error } = await client.from("submissions").delete().eq("circle_id", circleId);

  if (error) {
    logSupabaseError("Beta submission reset failed", { circleId, error });
    throw error;
  }
}

async function syncCircleData(options = {}) {
  const {
    reason = "manual",
    silent = true,
    notifyOnFailure = !silent,
    skipProfileSync = false
  } = options;

  if (syncRequestPromise) {
    return syncRequestPromise;
  }

  setSyncState("syncing");
  updateLaunchSetupControls();

  syncRequestPromise = (async () => {
    try {
      if (!skipProfileSync) {
        await syncProfileToBackend();
      }

      const readyForSync = await ensureSharedBetaReady({ fetchData: false });

      if (!readyForSync || !state.currentCircle.id) {
        setSyncState("idle");
        return false;
      }

      await fetchCircleData(state.currentCircle.id);
      setBackendConnectionStatus("connected");
      renderApp();

      if (!silent) {
        showMessage("Circle data synced from Supabase.", "success");
      }

      return true;
    } catch (error) {
      logSupabaseError(`Circle sync failed during ${reason}`, error);
      setBackendConnectionStatus("failed", error.message || "Circle sync failed.");
      setSyncState("failed", error.message || "Retry in a moment.");
      renderLaunchSetup();
      renderSyncStatus();

      if (notifyOnFailure) {
        showMessage("Live sync hit a snag. Your local data is still safe, and you can retry with Sync Circle.", "error");
      }

      return false;
    } finally {
      syncRequestPromise = null;
      updateLaunchSetupControls();
    }
  })();

  return syncRequestPromise;
}

async function createCircle() {
  if (!isAuthenticated()) {
    throw new Error("Log in before creating a circle.");
  }

  if (!getCurrentUserHasProfile()) {
    throw new Error("Save your profile before creating a circle.");
  }

  const circleName = circleNameInput.value.trim();

  if (!circleName) {
    throw new Error("Enter a circle name before creating one.");
  }

  await syncProfileToBackend();
  const client = ensureSupabaseClient();
  const inviteCode = await generateUniqueInviteCode(circleName);

  if (!inviteCode) {
    throw new Error("We couldn't generate an invite code for this circle.");
  }

  const circlePayload = {
      name: circleName,
      invite_code: inviteCode,
      created_by: getAuthUserId()
    };

  if (!circlePayload.created_by) {
    throw new Error("Your profile is missing a valid user id.");
  }

  const circleResponse = await client
    .from("circles")
    .insert(circlePayload)
    .select()
    .single();

  if (circleResponse.error) {
    logSupabaseError("Circle insert failed", { circlePayload, error: circleResponse.error });
    throw circleResponse.error;
  }

  const membershipPayload = {
      circle_id: circleResponse.data.id,
      user_id: getAuthUserId(),
      role: "owner"
    };
  const membershipResponse = await client.from("circle_memberships").upsert(membershipPayload);

  if (membershipResponse.error) {
    logSupabaseError("Circle membership insert failed", { membershipPayload, error: membershipResponse.error });
    throw membershipResponse.error;
  }

  state.currentCircle = {
    id: circleResponse.data.id,
    name: circleResponse.data.name,
    inviteCode: circleResponse.data.invite_code,
    createdBy: circleResponse.data.created_by
  };

  await persistActiveCircleToProfile(state.currentCircle.id);
  await fetchCircleData(state.currentCircle.id);
  setBackendConnectionStatus("connected");
  startCircleSyncPolling();
  return state.currentCircle;
}

async function joinCircle() {
  if (!isAuthenticated()) {
    throw new Error("Log in before joining a circle.");
  }

  if (!getCurrentUserHasProfile()) {
    throw new Error("Save your profile before joining a circle.");
  }

  const inviteCode = normalizeInviteCode(inviteCodeInput.value);

  if (!inviteCode) {
    throw new Error("Enter an invite code before joining a circle.");
  }

  await syncProfileToBackend();
  const client = ensureSupabaseClient();
  const circleResponse = await client
    .from("circles")
    .select("*")
    .eq("invite_code", inviteCode)
    .single();

  if (circleResponse.error) {
    throw new Error("That invite code was not found.");
  }

  const existingMembershipResponse = await client
    .from("circle_memberships")
    .select("circle_id, user_id, role")
    .eq("circle_id", circleResponse.data.id)
    .eq("user_id", getAuthUserId())
    .maybeSingle();

  if (existingMembershipResponse.error) {
    throw existingMembershipResponse.error;
  }

  const isAlreadyActiveCircle = state.currentCircle.id === circleResponse.data.id;
  const hasExistingMembership = Boolean(existingMembershipResponse.data);

  if (!hasExistingMembership) {
    const membershipResponse = await client.from("circle_memberships").insert({
      circle_id: circleResponse.data.id,
      user_id: getAuthUserId(),
      role: "member"
    });

    if (membershipResponse.error) {
      throw membershipResponse.error;
    }
  }

  state.currentCircle = {
    id: circleResponse.data.id,
    name: circleResponse.data.name,
    inviteCode: circleResponse.data.invite_code,
    createdBy: circleResponse.data.created_by
  };

  await persistActiveCircleToProfile(state.currentCircle.id);
  await fetchCircleData(state.currentCircle.id);
  setBackendConnectionStatus("connected");
  startCircleSyncPolling();

  return {
    circle: state.currentCircle,
    alreadyActive: isAlreadyActiveCircle,
    usedExistingMembership: hasExistingMembership
  };
}

async function saveLiveSubmission(submission, circleId) {
  const client = ensureSupabaseClient();
  const effectiveCircleId = BETA_CIRCLE_ID || circleId;
  const submissionPayload = {
    id: submission.id,
    user_id: submission.userId,
    circle_id: effectiveCircleId,
    activity_type: submission.activityType,
    value: submission.value,
    unit: submission.unit,
    source: submission.source,
    note: submission.note,
    created_at: submission.createdAt,
    activity_date: submission.activityDate,
    year: submission.year,
    month: submission.month
  };
  logLeaderboardDebug("Saving live submission", {
    table: "submissions",
    authUserId: getAuthUserId(),
    activeCircleId: state.currentCircle.id || null,
    submissionCircleId: effectiveCircleId,
    submissionId: submission.id,
    activityType: submission.activityType,
    value: submission.value
  });
  const { error } = await client.from("submissions").upsert(submissionPayload);

  if (error) {
    logSupabaseError("Live submission upsert failed", { submissionPayload, error });
    throw error;
  }

  logLeaderboardDebug("Live submission upsert succeeded", {
    table: "submissions",
    authUserId: getAuthUserId(),
    submissionId: submission.id,
    circleId: effectiveCircleId
  });
}

async function saveCurrentUserProfileAndMaybeSync() {
  if (!isAuthenticated()) {
    throw new Error("Log in to keep your profile and gains synced.");
  }

  if (!saveCurrentUserName()) {
    return false;
  }

  saveState();

  if (state.backendConfig.url && state.backendConfig.anonKey) {
    try {
      await syncProfileToBackend();
      await ensureSharedBetaReady({ fetchData: false });
      setBackendConnectionStatus("connected");
    } catch (error) {
      setBackendConnectionStatus("failed", error.message || "Profile sync failed.");
      throw error;
    }
  }

  return true;
}

async function migrateLegacyRemoteIdentity(oldUserId, nextUserId) {
  if (!oldUserId || !nextUserId || oldUserId === nextUserId) {
    return;
  }

  const client = ensureSupabaseClient();
  const membershipResponse = await client
    .from("circle_memberships")
    .select("circle_id, user_id, role, joined_at")
    .eq("user_id", oldUserId);

  if (membershipResponse.error) {
    logSupabaseError("Legacy membership fetch failed", { oldUserId, error: membershipResponse.error });
    throw membershipResponse.error;
  }

  for (const membership of membershipResponse.data || []) {
    const existingMembershipResponse = await client
      .from("circle_memberships")
      .select("circle_id, user_id")
      .eq("circle_id", membership.circle_id)
      .eq("user_id", nextUserId)
      .maybeSingle();

    if (existingMembershipResponse.error) {
      throw existingMembershipResponse.error;
    }

    if (!existingMembershipResponse.data) {
      const insertResponse = await client.from("circle_memberships").insert({
        circle_id: membership.circle_id,
        user_id: nextUserId,
        role: membership.role,
        joined_at: membership.joined_at
      });

      if (insertResponse.error) {
        throw insertResponse.error;
      }
    }
  }

  const circlesUpdateResponse = await client.from("circles").update({ created_by: nextUserId }).eq("created_by", oldUserId);

  if (circlesUpdateResponse.error) {
    throw circlesUpdateResponse.error;
  }

  const submissionsUpdateResponse = await client.from("submissions").update({ user_id: nextUserId }).eq("user_id", oldUserId);

  if (submissionsUpdateResponse.error) {
    throw submissionsUpdateResponse.error;
  }

  const membershipDeleteResponse = await client.from("circle_memberships").delete().eq("user_id", oldUserId);

  if (membershipDeleteResponse.error) {
    throw membershipDeleteResponse.error;
  }
}

async function handleLocalMigration() {
  if (!isAuthenticated()) {
    showMessage("Log in before migrating local data.", "error");
    return;
  }

  if (!state.pendingMigration) {
    showMessage("There is no local data waiting to be migrated.", "error");
    return;
  }

  try {
    const draft = state.pendingMigration;
    const authUserId = getAuthUserId();

    state.currentUser = ensureUserShape({
      ...state.currentUser,
      id: authUserId,
      name: state.currentUser.name || draft.user.name || getDefaultProfileName(getAuthUserEmail()),
      avatar: state.currentUser.avatar || draft.user.avatar || "",
      avatarColor: state.currentUser.avatarColor || draft.user.avatarColor || DEFAULT_AVATAR_COLOR,
      createdAt: state.currentUser.createdAt || draft.user.createdAt
    });

    state.currentUser.monthlyGoals = draft.user.monthlyGoals || state.currentUser.monthlyGoals;
    state.currentUser.goalChangeHistory = draft.user.goalChangeHistory || state.currentUser.goalChangeHistory;

    await syncProfileToBackend();
    await migrateLegacyRemoteIdentity(draft.oldUserId, authUserId);

    if (!state.currentCircle.id && draft.currentCircle?.id) {
      state.currentCircle = draft.currentCircle;
      await persistActiveCircleToProfile(state.currentCircle.id);
    }

    const localOnlySubmissions = (draft.user.submissions || []).filter((submission) => submission.source === "local");
    const draftSubmissions = (draft.user.submissions || []).map((submission) => createSubmission({
      ...submission,
      id: submission.id,
      userId: authUserId,
      userName: state.currentUser.name
    }));

    if (!state.currentCircle.id && draftSubmissions.length > 0) {
      state.currentUser.submissions = draftSubmissions;
    }

    if (state.currentCircle.id && localOnlySubmissions.length > 0) {
      for (const submission of localOnlySubmissions) {
        const migratedSubmission = createSubmission({
          ...submission,
          id: `migrated-${authUserId}-${submission.id}`,
          userId: authUserId,
          userName: state.currentUser.name,
          source: "live"
        });

        await saveLiveSubmission(migratedSubmission, state.currentCircle.id);
      }
    }

    if (state.currentCircle.id) {
      await fetchCircleData(state.currentCircle.id);
    }

    state.auth.localMigrationCompletedForUserId = authUserId;
    state.pendingMigration = null;
    saveState();
    renderApp();
    showMessage("Local profile data migrated into your account.", "success");
  } catch (error) {
    logSupabaseError("Local migration failed", error);
    showMessage(error.message || "We couldn't migrate that local data right now.", "error");
  }
}

async function handleAuthAction(mode) {
  const email = authEmailInput.value.trim();
  const password = authPasswordInput.value;

  if (!email) {
    renderAuthStatusMessage("Enter your email to continue.", "error");
    return;
  }

  if (!password) {
    renderAuthStatusMessage("Enter your password to continue.", "error");
    return;
  }

  if (mode === "signup" && password.length < 8) {
    renderAuthStatusMessage("Choose a stronger password with at least 8 characters.", "error");
    return;
  }

  const client = ensureSupabaseClient();
  authSignupButton.disabled = true;
  authLoginButton.disabled = true;
  renderAuthStatusMessage(mode === "signup" ? "Creating your account..." : "Logging you in...");

  try {
    const response = mode === "signup"
      ? await client.auth.signUp({
        email,
        password
      })
      : await client.auth.signInWithPassword({
        email,
        password
      });

    if (response.error) {
      renderAuthStatusMessage(mapAuthError(response.error, mode), "error");
      return;
    }

    if (mode === "signup" && !response.data.session) {
      renderAuthStatusMessage("Account created. Check your inbox and confirm your email before logging in.", "success");
      return;
    }

    authPasswordInput.value = "";
    renderAuthStatusMessage(mode === "signup" ? "Account created. Loading your dashboard..." : "Login successful. Loading your dashboard...", "success");
  } catch (error) {
    renderAuthStatusMessage(mapAuthError(error, mode), "error");
  } finally {
    authSignupButton.disabled = false;
    authLoginButton.disabled = false;
  }
}

async function handleLogout() {
  try {
    const client = ensureSupabaseClient();
    await client.auth.signOut();
    authPasswordInput.value = "";
    renderAuthStatusMessage("You have been logged out.");
  } catch (error) {
    renderAuthStatusMessage("We couldn't log you out right now.", "error");
  }
}

async function handleNameSubmit(event) {
  event.preventDefault();

  try {
    const didSave = await saveCurrentUserProfileAndMaybeSync();

    if (!didSave) {
      return;
    }

    renderApp();
    showMessage(`Nice work, ${state.currentUser.name}. Your beta leaderboard profile is ready.`, "success");
  } catch (error) {
    showMessage(error.message || "We couldn't save your profile right now.", "error");
  }
}

async function submitActivity(activityType, rawValue, note = "") {
  try {
    const didSave = await saveCurrentUserProfileAndMaybeSync();

    if (!didSave) {
      return;
    }

    const trimmedValue = rawValue.trim();
    const valueError = validateActivityValue(activityType, trimmedValue);

    if (valueError) {
      showMessage(valueError, "error");
      return;
    }

    if (hasBackendConfig() && isAuthenticated() && !state.currentCircle.id) {
      await ensureSharedBetaReady({ fetchData: false });
    }

    const previousSubmissions = [...state.currentUser.submissions];
    const previousRank = getLeaderboardSummary(activityType, "month").rank;
    const submission = addSubmissionToUser(state.currentUser, activityType, trimmedValue, {
      note,
      source: state.currentCircle.id ? "live" : "local"
    });

    if (state.currentCircle.id) {
      try {
        await saveLiveSubmission(submission, state.currentCircle.id);
      } catch (error) {
        state.currentUser.submissions = previousSubmissions;
        throw error;
      }

      saveState();
      void syncCircleData({
        reason: `${activityType}-submission`,
        silent: true,
        notifyOnFailure: true,
        skipProfileSync: true
      });
    } else {
      saveState();
    }

    const previousHoursSinceSubmission = getHoursSince(state.inactivity.lastSubmissionAt);
    registerActivitySubmission(submission.createdAt);
    renderApp();
    closeActivityModal();

    if (submission.source === "live") {
      showCelebrationPopup();
    }

    const baseMessage = getSubmissionToastMessage(activityType, trimmedValue, previousRank, submission);
    const finalMessage = previousHoursSinceSubmission >= 48
      ? `${baseMessage} • Back from the dead. Respect.`
      : baseMessage;
    showMessage(finalMessage, "success");
  } catch (error) {
    logSupabaseError("Activity submission failed", error);
    if (state.currentCircle.id && hasBackendConfig()) {
      setSyncState("failed", error.message || "Submission sync failed.");
      renderLaunchSetup();
      renderSyncStatus();
    }
    showMessage(error.message || "We couldn't save that activity right now.", "error");
  }
}

function configureActivityModal(activityType) {
  activityModalState.activityType = activityType;
  const config = ACTIVITY_CONFIG[activityType];
  const isRunning = activityType === "running";
  const editingSubmission = activityModalState.editingSubmissionId
    ? state.currentUser.submissions.find((submission) => submission.id === activityModalState.editingSubmissionId)
    : null;

  activityModalTitle.textContent = editingSubmission
    ? (isRunning ? "Edit KM entry" : "Edit rep entry")
    : (isRunning ? "Log KM ran" : "Log press ups");
  activityModalCopy.textContent = editingSubmission
    ? "Fix the details and keep your history accurate."
    : (isRunning
      ? "Add your latest run distance and keep the board moving."
      : "Add your latest rep count and keep the board moving.");
  activityModalInput.value = editingSubmission ? String(editingSubmission.value) : "";
  activityModalNote.value = editingSubmission ? (editingSubmission.note || "") : "";
  activityModalInput.placeholder = isRunning ? "6.5" : "20";
  activityModalInput.min = isRunning ? "0.01" : "1";
  activityModalInput.step = isRunning ? "0.01" : "1";
  activityModalInput.inputMode = isRunning ? "decimal" : "numeric";
  activityModalSubmit.textContent = editingSubmission ? "Save Changes" : (isRunning ? "Add KM" : "Add Reps");
  activityModalSubmit.className = isRunning ? "primary-button accent-alt-button" : "primary-button";
  activityModalInput.setAttribute("aria-label", `${config.label} amount`);
}

function openActivityModal(activityType) {
  configureActivityModal(activityType);
  activityModal.classList.remove("is-hidden");
  activityModal.setAttribute("aria-hidden", "false");
  document.body.classList.add("is-modal-open");
  window.setTimeout(() => activityModalInput.focus(), 30);
}

function closeActivityModal() {
  activityModal.classList.add("is-hidden");
  activityModal.setAttribute("aria-hidden", "true");
  document.body.classList.remove("is-modal-open");
  activityModalInput.value = "";
  activityModalNote.value = "";
  activityModalState.editingSubmissionId = "";
}

function showCelebrationPopup() {
  if (!celebrationPopup || !celebrationImage || celebrationImage.dataset.failed === "true") {
    return false;
  }

  if (celebrationTimeoutId) {
    window.clearTimeout(celebrationTimeoutId);
  }

  celebrationText.textContent = CELEBRATION_MESSAGES[Math.floor(Math.random() * CELEBRATION_MESSAGES.length)];
  celebrationPopup.classList.remove("is-hidden");
  celebrationPopup.setAttribute("aria-hidden", "false");
  window.requestAnimationFrame(() => {
    celebrationPopup.classList.add("is-active");
  });
  celebrationTimeoutId = window.setTimeout(() => {
    celebrationPopup.classList.remove("is-active");
    window.setTimeout(() => {
      celebrationPopup.classList.add("is-hidden");
      celebrationPopup.setAttribute("aria-hidden", "true");
    }, 220);
  }, 1800);
  return true;
}

function openDeleteSubmissionModal(submissionId) {
  const submission = state.currentUser.submissions.find((entry) => entry.id === submissionId);

  if (!submission) {
    return;
  }

  pendingSubmissionDeletionId = submissionId;
  deleteSubmissionDetailsText.textContent = submission.source === "manual_backfill"
    ? `${submission.activityType === "running" ? formatAmount("running", submission.value) + " km" : formatAmount("pressups", submission.value) + " press ups"} · Manual backfill · ${formatMonthLabel(submission.year, submission.month)}`
    : `${submission.activityType === "running" ? formatAmount("running", submission.value) + " km" : formatAmount("pressups", submission.value) + " press ups"} · ${formatSubmissionDate(submission.createdAt)}`;
  deleteSubmissionModal.classList.remove("is-hidden");
  deleteSubmissionModal.setAttribute("aria-hidden", "false");
  document.body.classList.add("is-modal-open");
}

function closeDeleteSubmissionModal() {
  pendingSubmissionDeletionId = "";
  deleteSubmissionModal.classList.add("is-hidden");
  deleteSubmissionModal.setAttribute("aria-hidden", "true");
  document.body.classList.remove("is-modal-open");
}

function openEditSubmissionModal(submissionId) {
  const submission = state.currentUser.submissions.find((entry) => entry.id === submissionId);

  if (!submission) {
    return;
  }

  closeDeleteSubmissionModal();
  activityModalState.editingSubmissionId = submissionId;
  openActivityModal(submission.activityType);
}

async function handleActivityModalSubmit(event) {
  event.preventDefault();

  if (activityModalState.editingSubmissionId) {
    await updateSubmission(activityModalState.editingSubmissionId, activityModalInput.value, activityModalNote.value.trim());
    return;
  }

  await submitActivity(activityModalState.activityType, activityModalInput.value, activityModalNote.value.trim());
}

function handleGoalSubmit(event, activityType, inputElement) {
  event.preventDefault();

  if (activityType === "pressups") {
    showMessage("Monthly press-up target is fixed at 2,000 reps for everyone.", "error");
    return;
  }

  if (hasUsedMonthlyGoalChange(state.currentUser, activityType)) {
    showMessage(`This month's ${ACTIVITY_CONFIG[activityType].label.toLowerCase()} goal is locked. You can change it again next month.`, "error");
    return;
  }

  const rawGoal = inputElement.value.trim();
  const goalError = validateActivityGoal(activityType, rawGoal);

  if (goalError) {
    showMessage(goalError, "error");
    return;
  }

  const { year, month } = getCurrentDateParts();
  const monthKey = getMonthKey(year, month);
  const goalValue = activityType === "running" ? roundRunningValue(Number(rawGoal)) : Number(rawGoal);

  state.currentUser.monthlyGoals[activityType][monthKey] = goalValue;
  state.currentUser.goalChangeHistory[activityType][monthKey] = new Date().toISOString();
  saveState();
  renderApp();
  showMessage(`Monthly ${ACTIVITY_CONFIG[activityType].label.toLowerCase()} goal updated to ${formatAmount(activityType, goalValue)} ${ACTIVITY_CONFIG[activityType].unit}. It is now locked for this month.`, "success");
}

function handleBackendConnect(event) {
  event.preventDefault();
  state.backendConfig.url = normalizeSupabaseUrl(supabaseUrlInput.value);
  state.backendConfig.anonKey = supabaseKeyInput.value.trim();
  state.backendConnection.status = state.backendConfig.url && state.backendConfig.anonKey ? "not_connected" : "not_connected";
  state.backendConnection.lastCheckedAt = "";
  state.backendConnection.lastError = "";
  state.lastSyncedAt = "";
  supabaseClient = null;
  setSyncState("idle");
  saveState();
  renderLaunchSetup();
  renderSyncStatus();
  startCircleSyncPolling();
  showMessage("Live leaderboard settings are built in for beta.", "success");
}

async function handleTestBackendConnection() {
  if (!state.backendConfig.url || !state.backendConfig.anonKey) {
    setBackendConnectionStatus("not_connected");
    renderLaunchSetup();
    showMessage("Add your Supabase URL and anon key before testing the connection.", "error");
    return;
  }

  try {
    await testSupabaseConnection();
    setBackendConnectionStatus("connected");
    setSyncState("idle");
    renderLaunchSetup();
    renderSyncStatus();
    startCircleSyncPolling();
    showMessage("Supabase connection succeeded. The required tables are reachable with your current permissions.", "success");
  } catch (error) {
    setBackendConnectionStatus("failed", error.message || "Connection test failed.");
    setSyncState("failed", error.message || "Connection test failed.");
    renderLaunchSetup();
    renderSyncStatus();
    showMessage("Supabase connection failed. The app will stay in local mode until this is fixed.", "error");
  }
}

async function handleCreateCircle() {
  try {
    const createdCircle = await createCircle();
    renderApp();
    showMessage(`Circle created: ${createdCircle.name}. Invite code: ${createdCircle.inviteCode}.`, "success");
  } catch (error) {
    logSupabaseError("Create circle flow failed", error);
    if (state.backendConfig.url && state.backendConfig.anonKey) {
      setBackendConnectionStatus("failed", error.message || "Circle creation failed.");
      setSyncState("failed", error.message || "Circle creation failed.");
      renderLaunchSetup();
      renderSyncStatus();
    }
    showMessage(error.message || "We couldn't create your circle right now.", "error");
  }
}

async function handleJoinCircle() {
  try {
    const joinResult = await joinCircle();
    renderApp();

    if (joinResult.alreadyActive) {
      showMessage("You're already in this circle.", "success");
      return;
    }

    showMessage(`You joined ${state.currentCircle.name}. The live leaderboard is ready.`, "success");
  } catch (error) {
    logSupabaseError("Join circle flow failed", error);
    if (state.backendConfig.url && state.backendConfig.anonKey) {
      setBackendConnectionStatus("failed", error.message || "Join circle failed.");
      setSyncState("failed", error.message || "Join circle failed.");
      renderLaunchSetup();
      renderSyncStatus();
    }
    showMessage(error.message || "We couldn't join that circle right now.", "error");
  }
}

async function handleSyncCircle() {
  if (!state.currentCircle.id) {
    showMessage("The shared beta leaderboard is still getting ready.", "error");
    return;
  }

  await syncCircleData({
    reason: "manual",
    silent: false,
    notifyOnFailure: true,
    skipProfileSync: true
  });
}

function renderLaunchSetup() {
  applyBuiltInSupabaseConfig();
  supabaseUrlInput.value = state.backendConfig.url;
  supabaseKeyInput.value = state.backendConfig.anonKey;
  circleNameInput.value = "";
  inviteCodeInput.value = "";
  backendForm.hidden = true;
  createCircleButton.hidden = true;
  joinCircleButton.hidden = true;
  syncCircleButton.hidden = true;
  if (circleSwitchText) {
    circleSwitchText.hidden = true;
  }

  updateLaunchSetupControls();
}

function updateLaunchSetupControls() {
  const hasBackendConfig = Boolean(state.backendConfig.url && state.backendConfig.anonKey);
  const hasProfile = getCurrentUserHasProfile();
  backendStatusBadge.className = "settings-status-badge";

  if (!state.backendConfig.url || !state.backendConfig.anonKey) {
    backendStatusBadge.textContent = "Not connected";
    backendStatusText.textContent = "Live sync is not connected yet. localStorage cannot create a shared leaderboard across devices.";
  } else if (state.backendConnection.status === "connected") {
    backendStatusBadge.textContent = "Connected";
    backendStatusBadge.classList.add("is-connected");
    backendStatusText.textContent = `Supabase responded successfully${state.backendConnection.lastCheckedAt ? ` - Checked ${formatSubmissionDate(state.backendConnection.lastCheckedAt)}` : ""}.`;
  } else if (state.backendConnection.status === "failed") {
    backendStatusBadge.textContent = "Failed connection";
    backendStatusBadge.classList.add("is-failed");
    backendStatusText.textContent = state.backendConnection.lastError
      ? `Supabase test failed: ${state.backendConnection.lastError}`
      : "Supabase connection failed. The app will keep working in local mode.";
  } else {
    backendStatusBadge.textContent = "Connected";
    backendStatusBadge.classList.add("is-connected");
    backendStatusText.textContent = "You're on the shared Only Gains Beta leaderboard.";
  }

  if (!hasProfile) {
    circleStatusText.textContent = "Save your profile first.";
  } else if (state.currentCircle.id || state.backendConnection.status === "connected") {
    circleStatusText.textContent = "You're on the shared Only Gains Beta leaderboard.";
  } else {
    circleStatusText.textContent = "We'll place you on the shared Only Gains Beta leaderboard automatically.";
  }

  if (circleSwitchText) {
    circleSwitchText.hidden = true;
  }

  testBackendButton.disabled = !hasBackendConfig;
  createCircleButton.disabled = true;
  joinCircleButton.disabled = true;
  syncCircleButton.disabled = true;
  copyInviteCodeButton.disabled = true;

  [
    [checkProfile, hasProfile],
    [checkLive, state.backendConnection.status === "connected" || hasBackendConfig],
    [checkCircle, Boolean(state.currentCircle.id || state.backendConnection.status === "connected")],
    [checkReady, Boolean(hasProfile && (state.currentCircle.id || state.backendConnection.status === "connected"))]
  ].forEach(([element, isComplete]) => {
    element.classList.toggle("is-complete", isComplete);
  });

  circleSummaryCard.classList.toggle("is-hidden", !(state.currentCircle.id || state.backendConnection.status === "connected"));
  circleSummaryName.textContent = state.currentCircle.name || DEFAULT_BETA_CIRCLE_NAME;
  circleSummaryCode.textContent = "Shared beta leaderboard";
}

function handleBackendConnect(event) {
  event.preventDefault();
  applyBuiltInSupabaseConfig();
  state.backendConnection.status = "not_connected";
  state.backendConnection.lastCheckedAt = "";
  state.backendConnection.lastError = "";
  state.lastSyncedAt = "";
  supabaseClient = null;
  setSyncState("idle");
  saveState();
  renderLaunchSetup();
  renderSyncStatus();
  startCircleSyncPolling();
  showMessage("Live leaderboard is already built in for beta.", "success");
}

function openAdminResetModal() {
  if (!state.currentCircle.id) {
    showMessage("The shared beta leaderboard is still getting ready.", "error");
    return;
  }

  adminResetConfirmInput.value = "";
  adminResetModal.classList.remove("is-hidden");
  adminResetModal.setAttribute("aria-hidden", "false");
  document.body.classList.add("is-modal-open");
  window.setTimeout(() => adminResetConfirmInput.focus(), 30);
}

function closeAdminResetModal() {
  adminResetModal.classList.add("is-hidden");
  adminResetModal.setAttribute("aria-hidden", "true");
  document.body.classList.remove("is-modal-open");
  adminResetConfirmInput.value = "";
}

function handleAdminToolsUnlock() {
  if (adminPasswordInput.value !== ADMIN_RESET_PASSWORD) {
    showMessage("Admin password not recognised.", "error");
    return;
  }

  adminToolsUnlocked = true;
  renderAdminTools();
  showMessage("Admin tools unlocked for this session.", "success");
}

async function handleAdminResetSubmit(event) {
  event.preventDefault();

  if (adminResetConfirmInput.value.trim() !== "RESET") {
    showMessage("Type RESET to confirm the beta reset.", "error");
    return;
  }

  const activeCircleId = state.currentCircle.id || DEFAULT_BETA_CIRCLE_ID;

  if (!activeCircleId) {
    showMessage("The active beta circle is not ready yet.", "error");
    return;
  }

  try {
    await deleteAllSubmissionsForCircle(activeCircleId);

    state.currentUser.submissions = [];
    state.circleUsers = state.circleUsers.map((user) => ensureUserShape({
      ...user,
      submissions: []
    }));
    saveState();
    closeAdminResetModal();
    renderApp();

    if (canSyncCircle()) {
      await syncCircleData({
        reason: "admin-reset",
        silent: true,
        notifyOnFailure: false,
        skipProfileSync: true
      });
    }

    showMessage("Beta submissions reset.", "success");
  } catch (error) {
    closeAdminResetModal();
    renderAdminTools();
    adminResetNote.textContent = `Reset failed. Admin delete requires updated RLS or manual Supabase cleanup. SQL: delete from submissions where circle_id = '${activeCircleId}';`;
    showMessage("Reset failed. Admin delete requires updated RLS or manual Supabase cleanup.", "error");
  }
}

async function handleTestBackendConnection() {
  applyBuiltInSupabaseConfig();

  if (!state.backendConfig.url || !state.backendConfig.anonKey) {
    setBackendConnectionStatus("not_connected");
    renderLaunchSetup();
    showMessage("The built-in live leaderboard config is missing.", "error");
    return;
  }

  try {
    await testSupabaseConnection();
    if (isAuthenticated()) {
      await ensureSharedBetaReady({ fetchData: true });
      renderApp();
    }
    setBackendConnectionStatus("connected");
    setSyncState("idle");
    renderLaunchSetup();
    renderSyncStatus();
    startCircleSyncPolling();
    showMessage("Supabase connection succeeded. The required tables are reachable with your current permissions.", "success");
  } catch (error) {
    setBackendConnectionStatus("failed", error.message || "Connection test failed.");
    setSyncState("failed", error.message || "Connection test failed.");
    renderLaunchSetup();
    renderSyncStatus();
    showMessage("Supabase connection failed. The app will stay in local mode until this is fixed.", "error");
  }
}

async function handleCopyInviteCode() {
  showMessage("The beta leaderboard is shared automatically for all beta users.", "success");
}

async function handleConfirmDeleteSubmission() {
  if (!pendingSubmissionDeletionId) {
    closeDeleteSubmissionModal();
    return;
  }

  const submission = state.currentUser.submissions.find((entry) => entry.id === pendingSubmissionDeletionId);

  if (!submission) {
    closeDeleteSubmissionModal();
    return;
  }

  const previousSubmissions = [...state.currentUser.submissions];
  state.currentUser.submissions = state.currentUser.submissions.filter((entry) => entry.id !== pendingSubmissionDeletionId);
  saveState();

  try {
    if (state.currentCircle.id && submission.source !== "local") {
      await deleteSubmissionFromBackend(submission.id);
    }

    closeDeleteSubmissionModal();
    renderApp();

    if (state.currentCircle.id) {
      void syncCircleData({
        reason: "submission-delete",
        silent: true,
        notifyOnFailure: true,
        skipProfileSync: true
      });
    }

    showMessage("Submission removed.", "success");
  } catch (error) {
    state.currentUser.submissions = previousSubmissions;
    saveState();
    renderApp();
    logSupabaseError("Submission delete failed", error);
    closeDeleteSubmissionModal();
    showMessage("Could not remove submission. Try again.", "error");
  }
}

async function updateSubmission(submissionId, rawValue, note = "") {
  const submission = state.currentUser.submissions.find((entry) => entry.id === submissionId);

  if (!submission) {
    showMessage("Could not find that submission.", "error");
    return;
  }

  const trimmedValue = rawValue.trim();
  const valueError = validateActivityValue(submission.activityType, trimmedValue);

  if (valueError) {
    showMessage(valueError, "error");
    return;
  }

  const previousSubmissions = [...state.currentUser.submissions];
  const updatedSubmission = createSubmission({
    id: submission.id,
    userId: submission.userId,
    userName: state.currentUser.name || submission.userName,
    activityType: submission.activityType,
    value: Number(trimmedValue),
    createdAt: submission.createdAt,
    activityDate: submission.activityDate,
    source: submission.source,
    note
  });

  state.currentUser.submissions = state.currentUser.submissions.map((entry) =>
    entry.id === submissionId ? updatedSubmission : entry
  );
  saveState();

  try {
    if (state.currentCircle.id && submission.source !== "local") {
      await saveLiveSubmission(updatedSubmission, state.currentCircle.id);
      void syncCircleData({
        reason: "submission-edit",
        silent: true,
        notifyOnFailure: true,
        skipProfileSync: true
      });
    }

    renderApp();
    closeActivityModal();
    showMessage("Entry updated.", "success");
  } catch (error) {
    state.currentUser.submissions = previousSubmissions;
    saveState();
    renderApp();
    logSupabaseError("Submission edit failed", error);
    showMessage("Could not update submission. Try again.", "error");
  }
}

async function handleBackfillSubmit(event) {
  event.preventDefault();

  try {
    const didSave = await saveCurrentUserProfileAndMaybeSync();

    if (!didSave) {
      return;
    }

    const year = Number(backfillYearInput.value);
    const month = Number(backfillMonthInput.value);
    const pressupsValue = backfillPressupsInput.value.trim();
    const runningValue = backfillRunningInput.value.trim();
    const note = backfillNoteInput.value.trim();
    const validationError = validateBackfillValues(year, month, pressupsValue, runningValue);

    if (validationError) {
      showMessage(validationError, "error");
      return;
    }

    const monthLabel = formatMonthLabel(year, month);
    const confirmationMessage = `Save manual backfill for ${monthLabel}? This will replace any earlier backfill for that month and it will affect the leaderboard.`;

    if (!window.confirm(confirmationMessage)) {
      return;
    }

    const previousSubmissions = [...state.currentUser.submissions];
    const existingPressupsBackfill = findBackfillSubmission(state.currentUser, "pressups", year, month);
    const existingRunningBackfill = findBackfillSubmission(state.currentUser, "running", year, month);
    const pressupsSubmission = replaceBackfillSubmission(state.currentUser, "pressups", year, month, pressupsValue || "0", note);
    const runningSubmission = replaceBackfillSubmission(state.currentUser, "running", year, month, runningValue || "0", note);

    saveState();

    if (state.currentCircle.id) {
      try {
        if (pressupsSubmission) {
          await saveLiveSubmission(pressupsSubmission, state.currentCircle.id);
        } else if (existingPressupsBackfill) {
          await deleteSubmissionFromBackend(existingPressupsBackfill.id);
        }

        if (runningSubmission) {
          await saveLiveSubmission(runningSubmission, state.currentCircle.id);
        } else if (existingRunningBackfill) {
          await deleteSubmissionFromBackend(existingRunningBackfill.id);
        }
      } catch (error) {
        state.currentUser.submissions = previousSubmissions;
        saveState();
        renderApp();
        throw error;
      }

      void syncCircleData({
        reason: "backfill",
        silent: true,
        notifyOnFailure: true,
        skipProfileSync: true
      });
    }

    renderApp();
    syncBackfillFormToExistingMonth();
    showMessage(`Manual backfill saved for ${monthLabel}.`, "success");
  } catch (error) {
    logSupabaseError("Backfill save failed", error);
    if (state.backendConfig.url && state.backendConfig.anonKey) {
      setBackendConnectionStatus("failed", error.message || "Backfill sync failed.");
      setSyncState("failed", error.message || "Backfill sync failed.");
      renderLaunchSetup();
      renderSyncStatus();
    }
    showMessage(error.message || "We couldn't save that backfill right now.", "error");
  }
}

const state = loadState();
applyBuiltInSupabaseConfig();

const authView = document.querySelector("#auth-view");
const authForm = document.querySelector("#auth-form");
const authEmailInput = document.querySelector("#auth-email-input");
const authPasswordInput = document.querySelector("#auth-password-input");
const authSignupButton = document.querySelector("#auth-signup-button");
const authLoginButton = document.querySelector("#auth-login-button");
const authMessage = document.querySelector("#auth-message");
const appTopbar = document.querySelector(".app-topbar");
const dashboardView = document.querySelector("#dashboard-view");
const settingsView = document.querySelector("#settings-view");
const dashboardNavButton = document.querySelector("#dashboard-nav-button");
const settingsNavButton = document.querySelector("#settings-nav-button");
const headerProfileButton = document.querySelector("#header-profile-button");
const headerProfileAvatar = document.querySelector("#header-profile-avatar");
const headerProfileName = document.querySelector("#header-profile-name");
const heroAvatar = document.querySelector("#hero-avatar");
const heroProfileLabel = document.querySelector("#hero-profile-label");
const heroProfileName = document.querySelector("#hero-profile-name");
const heroActiveBadge = document.querySelector("#hero-active-badge");
const heroProfileStreak = document.querySelector("#hero-profile-streak");
const heroRankLabel = document.querySelector("#hero-rank-label");
const heroStreakLabel = document.querySelector("#hero-streak-label");
const heroWeeklyTitleLabel = document.querySelector("#hero-weekly-title-label");
const compactRankLabel = document.querySelector("#compact-rank-label");
const compactStreakLabel = document.querySelector("#compact-streak-label");
const compactBadgeLabel = document.querySelector("#compact-badge-label");
const dailyStatusLine = document.querySelector("#daily-status-line");
const latestEffortAvatar = document.querySelector("#latest-effort-avatar");
const latestEffortText = document.querySelector("#latest-effort-text");
const latestEffortTime = document.querySelector("#latest-effort-time");
const settingsBackButton = document.querySelector("#settings-back-button");
const streakAvatar = document.querySelector("#streak-avatar");
const weeklyAvatar = document.querySelector("#weekly-avatar");
const settingsProfileAvatar = document.querySelector("#settings-profile-avatar");
const settingsProfileName = document.querySelector("#settings-profile-name");
const accountEmailText = document.querySelector("#account-email-text");
const accountStatusText = document.querySelector("#account-status-text");
const migrationCard = document.querySelector("#migration-card");
const migrationCopy = document.querySelector("#migration-copy");
const migrateLocalDataButton = document.querySelector("#migrate-local-data-button");
const logoutButton = document.querySelector("#logout-button");
const nameForm = document.querySelector("#name-form");
const backendForm = document.querySelector("#backend-form");
const quickPressupsButton = document.querySelector("#quick-pressups-button");
const quickKmButton = document.querySelector("#quick-km-button");
const inactivityNudge = document.querySelector("#inactivity-nudge");
const quickLogButtons = Array.from(document.querySelectorAll("[data-quick-activity]"));
const activityModal = document.querySelector("#activity-modal");
const activityModalBackdrop = document.querySelector("#activity-modal-backdrop");
const activityModalClose = document.querySelector("#activity-modal-close");
const activityModalForm = document.querySelector("#activity-modal-form");
const activityModalTitle = document.querySelector("#activity-modal-title");
const activityModalCopy = document.querySelector("#activity-modal-copy");
const activityModalInput = document.querySelector("#activity-modal-input");
const activityModalNote = document.querySelector("#activity-modal-note");
const activityModalSubmit = document.querySelector("#activity-modal-submit");
const celebrationPopup = document.querySelector("#celebration-popup");
const celebrationImage = document.querySelector("#celebration-image");
const celebrationText = document.querySelector("#celebration-text");
const deleteSubmissionModal = document.querySelector("#delete-submission-modal");
const deleteSubmissionBackdrop = document.querySelector("#delete-submission-backdrop");
const deleteSubmissionClose = document.querySelector("#delete-submission-close");
const deleteSubmissionDetailsText = document.querySelector("#delete-submission-details-text");
const cancelDeleteSubmissionButton = document.querySelector("#cancel-delete-submission-button");
const confirmDeleteSubmissionButton = document.querySelector("#confirm-delete-submission-button");
const editSubmissionButton = document.querySelector("#edit-submission-button");
const adminToolsLock = document.querySelector("#admin-tools-lock");
const adminToolsActions = document.querySelector("#admin-tools-actions");
const adminPasswordInput = document.querySelector("#admin-password-input");
const unlockAdminToolsButton = document.querySelector("#unlock-admin-tools-button");
const adminResetNote = document.querySelector("#admin-reset-note");
const resetBetaSubmissionsButton = document.querySelector("#reset-beta-submissions-button");
const adminResetModal = document.querySelector("#admin-reset-modal");
const adminResetBackdrop = document.querySelector("#admin-reset-backdrop");
const adminResetClose = document.querySelector("#admin-reset-close");
const adminResetForm = document.querySelector("#admin-reset-form");
const adminResetConfirmInput = document.querySelector("#admin-reset-confirm-input");
const cancelAdminResetButton = document.querySelector("#cancel-admin-reset-button");
const pressupsGoalForm = document.querySelector("#pressups-goal-form");
const runningGoalForm = document.querySelector("#running-goal-form");
const backfillForm = document.querySelector("#backfill-form");
const nameInput = document.querySelector("#name-input");
const avatarPicker = document.querySelector("#avatar-picker");
const colorPicker = document.querySelector("#color-picker");
const supabaseUrlInput = document.querySelector("#supabase-url-input");
const supabaseKeyInput = document.querySelector("#supabase-key-input");
const circleNameInput = document.querySelector("#circle-name-input");
const inviteCodeInput = document.querySelector("#invite-code-input");
const connectBackendButton = document.querySelector("#connect-backend-button");
const testBackendButton = document.querySelector("#test-backend-button");
const createCircleButton = document.querySelector("#create-circle-button");
const joinCircleButton = document.querySelector("#join-circle-button");
const syncCircleButton = document.querySelector("#sync-circle-button");
const backendStatusBadge = document.querySelector("#backend-status-badge");
const backendStatusText = document.querySelector("#backend-status-text");
const circleStatusText = document.querySelector("#circle-status-text");
const circleSwitchText = document.querySelector("#circle-switch-text");
const checkProfile = document.querySelector("#check-profile");
const checkLive = document.querySelector("#check-live");
const checkCircle = document.querySelector("#check-circle");
const checkReady = document.querySelector("#check-ready");
const circleSummaryCard = document.querySelector("#circle-summary-card");
const circleSummaryName = document.querySelector("#circle-summary-name");
const circleSummaryCode = document.querySelector("#circle-summary-code");
const copyInviteCodeButton = document.querySelector("#copy-invite-code-button");
const backfillMonthInput = document.querySelector("#backfill-month-input");
const backfillYearInput = document.querySelector("#backfill-year-input");
const backfillPressupsInput = document.querySelector("#backfill-pressups-input");
const backfillRunningInput = document.querySelector("#backfill-running-input");
const backfillNoteInput = document.querySelector("#backfill-note-input");
const backfillWarningText = document.querySelector("#backfill-warning-text");
const backfillList = document.querySelector("#backfill-list");
const pressupsGoalInput = document.querySelector("#pressups-goal-input");
const runningGoalInput = document.querySelector("#running-goal-input");
const pressupsGoalButton = document.querySelector("#pressups-goal-button");
const runningGoalButton = document.querySelector("#running-goal-button");
const heroGoalValue = document.querySelector("#hero-goal-value");
const pressUpsMonthTotalElement = document.querySelector("#pressups-month-total");
const pressUpsYearTotalElement = document.querySelector("#pressups-year-total");
const kmMonthTotalElement = document.querySelector("#km-month-total");
const kmYearTotalElement = document.querySelector("#km-year-total");
const pressupsProgressFill = document.querySelector("#pressups-progress-fill");
const runningProgressFill = document.querySelector("#running-progress-fill");
const pressupsProgressPercentElement = document.querySelector("#pressups-progress-percent");
const runningProgressPercentElement = document.querySelector("#running-progress-percent");
const pressupsProgressText = document.querySelector("#pressups-progress-text");
const runningProgressText = document.querySelector("#running-progress-text");
const pressupsGoalHelperText = document.querySelector("#pressups-goal-helper-text");
const runningGoalHelperText = document.querySelector("#running-goal-helper-text");
const heroStatusText = document.querySelector("#hero-status-text");
const currentStreakElement = document.querySelector("#current-streak");
const bestStreakElement = document.querySelector("#best-streak");
const streakHelperText = document.querySelector("#streak-helper-text");
const streakMilestoneText = document.querySelector("#streak-milestone-text");
const streakProgressFill = document.querySelector("#streak-progress-fill");
const weeklyPressupsTotalElement = document.querySelector("#weekly-pressups-total");
const weeklyRunningTotalElement = document.querySelector("#weekly-running-total");
const weeklyActiveDaysElement = document.querySelector("#weekly-active-days");
const pressupsChartElement = document.querySelector("#pressups-chart");
const runningChartElement = document.querySelector("#running-chart");
const pressupsChartTotalElement = document.querySelector("#pressups-chart-total");
const runningChartTotalElement = document.querySelector("#running-chart-total");
const activityList = document.querySelector("#activity-list");
const achievementsList = document.querySelector("#achievements-list");
const leaderboardList = document.querySelector("#leaderboard-list");
const leaderboardDescription = document.querySelector("#leaderboard-description");
const leaderboardCompareText = document.querySelector("#leaderboard-compare-text");
const leaderboardExpandButton = document.querySelector("#leaderboard-expand-button");
const activityExpandButton = document.querySelector("#activity-expand-button");
const statsToggleButton = document.querySelector("#stats-toggle-button");
const statsContent = document.querySelector("#stats-content");
const syncStatusText = document.querySelector("#sync-status-text");
const pressUpsToggle = document.querySelector("#pressups-toggle");
const kmToggle = document.querySelector("#km-toggle");
const monthToggle = document.querySelector("#month-toggle");
const yearToggle = document.querySelector("#year-toggle");
const messageBox = document.querySelector("#message-box");

registerAppOpen();

populateBackfillSelectors();
syncBackfillFormToExistingMonth();

authForm.addEventListener("submit", (event) => event.preventDefault());
authSignupButton.addEventListener("click", () => {
  void handleAuthAction("signup");
});
authLoginButton.addEventListener("click", () => {
  void handleAuthAction("login");
});
logoutButton.addEventListener("click", () => {
  void handleLogout();
});
migrateLocalDataButton.addEventListener("click", () => {
  void handleLocalMigration();
});
quickLogButtons.forEach((button) => {
  button.addEventListener("click", () => {
    void submitActivity(button.dataset.quickActivity, button.dataset.quickValue, "");
  });
});
nameForm.addEventListener("submit", handleNameSubmit);
backendForm.addEventListener("submit", handleBackendConnect);
testBackendButton.addEventListener("click", handleTestBackendConnection);
createCircleButton.addEventListener("click", handleCreateCircle);
joinCircleButton.addEventListener("click", handleJoinCircle);
syncCircleButton.addEventListener("click", handleSyncCircle);
copyInviteCodeButton.addEventListener("click", handleCopyInviteCode);
backfillForm.addEventListener("submit", handleBackfillSubmit);
activityModalForm.addEventListener("submit", handleActivityModalSubmit);
deleteSubmissionClose.addEventListener("click", closeDeleteSubmissionModal);
deleteSubmissionBackdrop.addEventListener("click", closeDeleteSubmissionModal);
cancelDeleteSubmissionButton.addEventListener("click", closeDeleteSubmissionModal);
confirmDeleteSubmissionButton.addEventListener("click", () => {
  void handleConfirmDeleteSubmission();
});
editSubmissionButton.addEventListener("click", () => {
  openEditSubmissionModal(pendingSubmissionDeletionId);
});
unlockAdminToolsButton.addEventListener("click", handleAdminToolsUnlock);
resetBetaSubmissionsButton.addEventListener("click", openAdminResetModal);
adminResetClose.addEventListener("click", closeAdminResetModal);
adminResetBackdrop.addEventListener("click", closeAdminResetModal);
cancelAdminResetButton.addEventListener("click", closeAdminResetModal);
adminResetForm.addEventListener("submit", (event) => {
  void handleAdminResetSubmit(event);
});
celebrationImage.addEventListener("error", () => {
  celebrationImage.dataset.failed = "true";
});
pressupsGoalForm.addEventListener("submit", (event) => handleGoalSubmit(event, "pressups", pressupsGoalInput));
runningGoalForm.addEventListener("submit", (event) => handleGoalSubmit(event, "running", runningGoalInput));
pressUpsToggle.addEventListener("click", () => setLeaderboardActivityType("pressups"));
kmToggle.addEventListener("click", () => setLeaderboardActivityType("running"));
monthToggle.addEventListener("click", () => setLeaderboardPeriod("month"));
yearToggle.addEventListener("click", () => setLeaderboardPeriod("year"));
dashboardNavButton.addEventListener("click", () => setActiveView("dashboard"));
settingsNavButton.addEventListener("click", () => setActiveView("settings"));
headerProfileButton.addEventListener("click", () => setActiveView("settings"));
settingsBackButton.addEventListener("click", () => setActiveView("dashboard"));
backfillMonthInput.addEventListener("change", syncBackfillFormToExistingMonth);
backfillYearInput.addEventListener("change", syncBackfillFormToExistingMonth);
nameInput.addEventListener("input", updateLaunchSetupControls);
supabaseUrlInput.addEventListener("input", updateLaunchSetupControls);
supabaseKeyInput.addEventListener("input", updateLaunchSetupControls);
circleNameInput.addEventListener("input", updateLaunchSetupControls);
inviteCodeInput.addEventListener("input", updateLaunchSetupControls);
quickPressupsButton.addEventListener("click", () => openActivityModal("pressups"));
quickKmButton.addEventListener("click", () => openActivityModal("running"));
activityModalClose.addEventListener("click", closeActivityModal);
activityModalBackdrop.addEventListener("click", closeActivityModal);
leaderboardExpandButton.addEventListener("click", () => {
  dashboardUiState.showFullLeaderboard = !dashboardUiState.showFullLeaderboard;
  registerLeaderboardView();
  renderLeaderboard();
});
activityExpandButton.addEventListener("click", () => {
  dashboardUiState.showAllActivity = !dashboardUiState.showAllActivity;
  renderActivityLog();
});
statsToggleButton.addEventListener("click", () => {
  dashboardUiState.statsExpanded = !dashboardUiState.statsExpanded;
  renderStatsSection();
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && canSyncCircle()) {
    void syncCircleData({
      reason: "visibility-return",
      silent: true,
      notifyOnFailure: false,
      skipProfileSync: true
    });
  }
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !activityModal.classList.contains("is-hidden")) {
    closeActivityModal();
  } else if (event.key === "Escape" && !deleteSubmissionModal.classList.contains("is-hidden")) {
    closeDeleteSubmissionModal();
  } else if (event.key === "Escape" && !adminResetModal.classList.contains("is-hidden")) {
    closeAdminResetModal();
  }
});

setActiveView("dashboard");
renderApp();
registerServiceWorker();
void initializeAuth();

