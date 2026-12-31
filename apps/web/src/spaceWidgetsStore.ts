import { create } from "zustand";

import type { SpaceId } from "./spacesStore";

export const SPACE_WIDGETS_STORAGE_KEY = "sandbox:space-widgets:v1";

export type StarterWidgetId =
  | "top3"
  | "focus-timer"
  | "goal-ring"
  | "quick-note"
  | "countdown"
  | "cross-space-status";

export interface Top3TaskItem {
  readonly id: string;
  readonly text: string;
  readonly done: boolean;
}

export interface SpaceWidgetData {
  readonly top3: readonly Top3TaskItem[];
  readonly goalLabel: string;
  readonly goalValue: number;
  readonly goalTarget: number;
  readonly goalUnit: string;
  readonly quickNote: string;
  readonly countdownLabel: string;
  readonly countdownTargetDate: string;
  readonly timerDurationSeconds: number;
  readonly timerRemainingSeconds: number;
  readonly timerRunning: boolean;
  readonly crossSpaceTargetId: SpaceId;
}

interface SpaceWidgetsState {
  readonly bySpaceId: Readonly<Record<SpaceId, SpaceWidgetData>>;
}

function defaultCountdownIso(): string {
  const target = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);
  return target.toISOString().slice(0, 10);
}

export function createDefaultSpaceWidgetData(templateId?: string): SpaceWidgetData {
  const isReading = templateId === "reading-room";
  const isWriting = templateId === "writing";
  const isStudy = templateId === "study-hall";
  // oxlint-disable t3code/no-untranslated-copy -- user-editable default seed data persisted to localStorage
  return {
    top3: isStudy
      ? [
          { id: "t1", text: "Review lecture notes", done: false },
          { id: "t2", text: "Complete practice set", done: false },
          { id: "t3", text: "15m flashcard recall", done: false },
        ]
      : [
          { id: "t1", text: "Pick today's main priority", done: false },
          { id: "t2", text: "Review open notes or drafts", done: false },
          { id: "t3", text: "Wrap up and plan tomorrow", done: false },
        ],
    goalLabel: isReading ? "2026 Reading Goal" : isWriting ? "Daily Word Goal" : "Daily Habits",
    goalValue: 0,
    goalTarget: isReading ? 24 : isWriting ? 1000 : 4,
    goalUnit: isReading ? "books" : isWriting ? "words" : "done",
    quickNote: "",
    countdownLabel: isStudy ? "Next Exam" : "Upcoming Milestone",
    countdownTargetDate: defaultCountdownIso(),
    timerDurationSeconds: 25 * 60,
    timerRemainingSeconds: 25 * 60,
    timerRunning: false,
    crossSpaceTargetId: "default",
  };
  // oxlint-enable t3code/no-untranslated-copy
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseSpaceWidgetData(value: unknown): SpaceWidgetData | null {
  if (!isRecord(value)) return null;
  const fallback = createDefaultSpaceWidgetData();
  const top3 = Array.isArray(value.top3)
    ? value.top3
        .filter(
          (item): item is Top3TaskItem =>
            isRecord(item) &&
            typeof item.id === "string" &&
            typeof item.text === "string" &&
            typeof item.done === "boolean",
        )
        .slice(0, 8)
    : fallback.top3;
  const timerDurationSeconds =
    typeof value.timerDurationSeconds === "number" && value.timerDurationSeconds > 0
      ? Math.round(value.timerDurationSeconds)
      : fallback.timerDurationSeconds;
  const timerRemainingSeconds =
    typeof value.timerRemainingSeconds === "number" && value.timerRemainingSeconds >= 0
      ? Math.min(Math.round(value.timerRemainingSeconds), timerDurationSeconds)
      : timerDurationSeconds;
  return {
    top3,
    goalLabel: typeof value.goalLabel === "string" ? value.goalLabel : fallback.goalLabel,
    goalValue:
      typeof value.goalValue === "number" && Number.isFinite(value.goalValue)
        ? Math.max(0, Math.round(value.goalValue))
        : fallback.goalValue,
    goalTarget:
      typeof value.goalTarget === "number" &&
      Number.isFinite(value.goalTarget) &&
      value.goalTarget > 0
        ? Math.round(value.goalTarget)
        : fallback.goalTarget,
    goalUnit: typeof value.goalUnit === "string" ? value.goalUnit : fallback.goalUnit,
    quickNote: typeof value.quickNote === "string" ? value.quickNote : "",
    countdownLabel:
      typeof value.countdownLabel === "string" ? value.countdownLabel : fallback.countdownLabel,
    countdownTargetDate:
      typeof value.countdownTargetDate === "string"
        ? value.countdownTargetDate
        : fallback.countdownTargetDate,
    timerDurationSeconds,
    timerRemainingSeconds,
    timerRunning: false,
    crossSpaceTargetId:
      typeof value.crossSpaceTargetId === "string" && value.crossSpaceTargetId.trim()
        ? value.crossSpaceTargetId
        : "default",
  };
}

function loadSpaceWidgetsState(): SpaceWidgetsState {
  if (typeof window === "undefined") return { bySpaceId: {} };
  try {
    const raw = window.localStorage.getItem(SPACE_WIDGETS_STORAGE_KEY);
    if (!raw) return { bySpaceId: {} };
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return { bySpaceId: {} };
    const bySpaceId: Record<SpaceId, SpaceWidgetData> = {};
    for (const [spaceId, data] of Object.entries(parsed)) {
      const normalized = parseSpaceWidgetData(data);
      if (normalized) bySpaceId[spaceId] = normalized;
    }
    return { bySpaceId };
  } catch {
    return { bySpaceId: {} };
  }
}

export const useSpaceWidgetsStore = create<SpaceWidgetsState>(() => loadSpaceWidgetsState());

useSpaceWidgetsStore.subscribe((state) => {
  if (typeof window === "undefined") return;
  try {
    const serializable: Record<string, SpaceWidgetData> = {};
    for (const [spaceId, data] of Object.entries(state.bySpaceId)) {
      serializable[spaceId] = { ...data, timerRunning: false };
    }
    window.localStorage.setItem(SPACE_WIDGETS_STORAGE_KEY, JSON.stringify(serializable));
  } catch {
    // Ignore storage quota or privacy-mode errors.
  }
});

const defaultWidgetDataCache = new Map<string, SpaceWidgetData>();

export function getDefaultSpaceWidgetData(templateId?: string): SpaceWidgetData {
  const key = templateId ?? "__default__";
  const cached = defaultWidgetDataCache.get(key);
  if (cached) return cached;
  const created = createDefaultSpaceWidgetData(templateId);
  defaultWidgetDataCache.set(key, created);
  return created;
}

export function getSpaceWidgetData(
  spaceId: SpaceId,
  templateId?: string,
  state: SpaceWidgetsState = useSpaceWidgetsStore.getState(),
): SpaceWidgetData {
  return state.bySpaceId[spaceId] ?? getDefaultSpaceWidgetData(templateId);
}

export function updateSpaceWidgetData(
  spaceId: SpaceId,
  updater: (current: SpaceWidgetData) => SpaceWidgetData,
  templateId?: string,
): void {
  useSpaceWidgetsStore.setState((state) => {
    const current = state.bySpaceId[spaceId] ?? getDefaultSpaceWidgetData(templateId);
    const next = updater(current);
    return {
      bySpaceId: {
        ...state.bySpaceId,
        [spaceId]: next,
      },
    };
  });
}

export function formatTimerSeconds(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(clamped / 60);
  const seconds = clamped % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export function daysUntilDate(targetDateIso: string): number {
  const parsed = new Date(`${targetDateIso}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return 0;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.max(0, Math.ceil((parsed.getTime() - today.getTime()) / (24 * 60 * 60 * 1000)));
}
