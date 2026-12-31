import { create } from "zustand";

export const DAILY_FOCUS_STORAGE_KEY = "sandbox:daily-focus:v1";

export type DailyFocusView = "home" | "tasks" | "habits" | "notes" | "inbox";

export interface DailyTask {
  readonly id: string;
  readonly title: string;
  readonly done: boolean;
  readonly top3: boolean;
  readonly dueDate?: string | undefined;
  readonly createdAt: string;
}

export interface DailyHabit {
  readonly id: string;
  readonly label: string;
  readonly streak: number;
  readonly completedDates: readonly string[];
}

export interface DailyNote {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  readonly updatedAt: string;
}

export interface DailyInboxItem {
  readonly id: string;
  readonly text: string;
  readonly createdAt: string;
}

export interface DailyEvent {
  readonly id: string;
  readonly whenLabel: string;
  readonly title: string;
}

export interface DailyFocusState {
  readonly activeView: DailyFocusView;
  readonly tasks: readonly DailyTask[];
  readonly habits: readonly DailyHabit[];
  readonly notes: readonly DailyNote[];
  readonly inbox: readonly DailyInboxItem[];
  readonly events: readonly DailyEvent[];
  readonly activeNoteId: string | null;
}

export function todayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function createInitialDailyFocusState(): DailyFocusState {
  const today = todayIsoDate();
  const nowIso = new Date().toISOString();
  // oxlint-disable t3code/no-untranslated-copy -- user-editable starter data persisted to localStorage
  return {
    activeView: "home",
    tasks: [
      {
        id: "task-1",
        title: "Finish product pitch outline",
        done: true,
        top3: true,
        dueDate: today,
        createdAt: nowIso,
      },
      {
        id: "task-2",
        title: "Review Reading Room layout",
        done: false,
        top3: true,
        dueDate: today,
        createdAt: nowIso,
      },
      {
        id: "task-3",
        title: "Reply to Alex on Q1 roadmap",
        done: false,
        top3: true,
        dueDate: today,
        createdAt: nowIso,
      },
    ],
    habits: [
      { id: "hab-1", label: "Drink water", streak: 6, completedDates: [today] },
      { id: "hab-2", label: "Exercise 30m", streak: 4, completedDates: [today] },
      { id: "hab-3", label: "Read 20 pages", streak: 12, completedDates: [] },
      { id: "hab-4", label: "Evening journal", streak: 3, completedDates: [] },
    ],
    notes: [
      {
        id: "note-1",
        title: "Q1 Planning notes",
        body: "Focus on keeping every Space calm on day one and letting AI shape layouts progressively.\n\n- Ship Daily Focus & Reading Room\n- Test auto-tuck with Designer",
        updatedAt: nowIso,
      },
    ],
    inbox: [
      { id: "inb-1", text: "Minimalist onboarding flow ideas", createdAt: nowIso },
      { id: "inb-2", text: "Check Arc keyboard shortcuts", createdAt: nowIso },
    ],
    events: [
      { id: "evt-1", whenLabel: "Tomorrow", title: "Team sync 10:00 AM" },
      { id: "evt-2", whenLabel: "Mon", title: "Draft newsletter" },
    ],
    activeNoteId: "note-1",
  };
  // oxlint-enable t3code/no-untranslated-copy
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function loadDailyFocusState(): DailyFocusState {
  if (typeof window === "undefined") return createInitialDailyFocusState();
  try {
    const raw = window.localStorage.getItem(DAILY_FOCUS_STORAGE_KEY);
    if (!raw) return createInitialDailyFocusState();
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return createInitialDailyFocusState();
    const fallback = createInitialDailyFocusState();
    const view = parsed.activeView;
    const activeView: DailyFocusView =
      view === "home" ||
      view === "tasks" ||
      view === "habits" ||
      view === "notes" ||
      view === "inbox"
        ? view
        : "home";
    return {
      activeView,
      tasks: Array.isArray(parsed.tasks) ? (parsed.tasks as DailyTask[]) : fallback.tasks,
      habits: Array.isArray(parsed.habits) ? (parsed.habits as DailyHabit[]) : fallback.habits,
      notes: Array.isArray(parsed.notes) ? (parsed.notes as DailyNote[]) : fallback.notes,
      inbox: Array.isArray(parsed.inbox) ? (parsed.inbox as DailyInboxItem[]) : fallback.inbox,
      events: Array.isArray(parsed.events) ? (parsed.events as DailyEvent[]) : fallback.events,
      activeNoteId:
        typeof parsed.activeNoteId === "string" ? parsed.activeNoteId : fallback.activeNoteId,
    };
  } catch {
    return createInitialDailyFocusState();
  }
}

export const useDailyFocusStore = create<DailyFocusState>(() => loadDailyFocusState());

useDailyFocusStore.subscribe((state) => {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(DAILY_FOCUS_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota or privacy-mode errors.
  }
});

export function setDailyFocusView(view: DailyFocusView): void {
  useDailyFocusStore.setState({ activeView: view });
}

export function addDailyTask(input: {
  readonly title: string;
  readonly top3?: boolean;
  readonly dueDate?: string;
}): DailyTask | null {
  const trimmed = input.title.trim();
  if (!trimmed) return null;
  const task: DailyTask = {
    id: `task-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    title: trimmed,
    done: false,
    top3: input.top3 ?? false,
    ...(input.dueDate ? { dueDate: input.dueDate } : { dueDate: todayIsoDate() }),
    createdAt: new Date().toISOString(),
  };
  useDailyFocusStore.setState((state) => ({
    tasks: [task, ...state.tasks],
  }));
  return task;
}

export function toggleDailyTask(taskId: string): void {
  useDailyFocusStore.setState((state) => ({
    tasks: state.tasks.map((task) => (task.id === taskId ? { ...task, done: !task.done } : task)),
  }));
}

export function toggleDailyTaskTop3(taskId: string): void {
  useDailyFocusStore.setState((state) => ({
    tasks: state.tasks.map((task) => (task.id === taskId ? { ...task, top3: !task.top3 } : task)),
  }));
}

export function deleteDailyTask(taskId: string): void {
  useDailyFocusStore.setState((state) => ({
    tasks: state.tasks.filter((task) => task.id !== taskId),
  }));
}

export function addDailyHabit(label: string): DailyHabit | null {
  const trimmed = label.trim();
  if (!trimmed) return null;
  const habit: DailyHabit = {
    id: `hab-${Date.now().toString(36)}`,
    label: trimmed,
    streak: 0,
    completedDates: [],
  };
  useDailyFocusStore.setState((state) => ({
    habits: [...state.habits, habit],
  }));
  return habit;
}

export function toggleDailyHabitToday(habitId: string): void {
  const today = todayIsoDate();
  useDailyFocusStore.setState((state) => ({
    habits: state.habits.map((habit) => {
      if (habit.id !== habitId) return habit;
      const doneToday = habit.completedDates.includes(today);
      return {
        ...habit,
        completedDates: doneToday
          ? habit.completedDates.filter((date) => date !== today)
          : [...habit.completedDates, today],
        streak: doneToday ? Math.max(0, habit.streak - 1) : habit.streak + 1,
      };
    }),
  }));
}

export function deleteDailyHabit(habitId: string): void {
  useDailyFocusStore.setState((state) => ({
    habits: state.habits.filter((habit) => habit.id !== habitId),
  }));
}

export function addDailyNote(input?: {
  readonly title?: string;
  readonly body?: string;
}): DailyNote {
  const note: DailyNote = {
    id: `note-${Date.now().toString(36)}`,
    // oxlint-disable-next-line t3code/no-untranslated-copy -- user-editable default note title persisted to localStorage
    title: input?.title?.trim() || "Untitled note",
    body: input?.body ?? "",
    updatedAt: new Date().toISOString(),
  };
  useDailyFocusStore.setState((state) => ({
    notes: [note, ...state.notes],
    activeNoteId: note.id,
  }));
  return note;
}

export function updateDailyNote(
  noteId: string,
  patch: { readonly title?: string; readonly body?: string },
): void {
  useDailyFocusStore.setState((state) => ({
    notes: state.notes.map((note) =>
      note.id === noteId
        ? {
            ...note,
            ...(patch.title !== undefined ? { title: patch.title } : {}),
            ...(patch.body !== undefined ? { body: patch.body } : {}),
            updatedAt: new Date().toISOString(),
          }
        : note,
    ),
  }));
}

export function deleteDailyNote(noteId: string): void {
  useDailyFocusStore.setState((state) => {
    const nextNotes = state.notes.filter((note) => note.id !== noteId);
    return {
      notes: nextNotes,
      activeNoteId: state.activeNoteId === noteId ? (nextNotes[0]?.id ?? null) : state.activeNoteId,
    };
  });
}

export function setActiveDailyNoteId(noteId: string | null): void {
  useDailyFocusStore.setState({ activeNoteId: noteId });
}

export function captureDailyInbox(text: string): DailyInboxItem | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const item: DailyInboxItem = {
    id: `inb-${Date.now().toString(36)}`,
    text: trimmed,
    createdAt: new Date().toISOString(),
  };
  useDailyFocusStore.setState((state) => ({
    inbox: [item, ...state.inbox],
  }));
  return item;
}

export function promoteInboxToTask(inboxId: string, top3 = false): void {
  const item = useDailyFocusStore.getState().inbox.find((entry) => entry.id === inboxId);
  if (!item) return;
  addDailyTask({ title: item.text, top3 });
  deleteDailyInboxItem(inboxId);
}

export function moveInboxToNote(inboxId: string): void {
  const item = useDailyFocusStore.getState().inbox.find((entry) => entry.id === inboxId);
  if (!item) return;
  addDailyNote({ title: item.text.slice(0, 48), body: item.text });
  deleteDailyInboxItem(inboxId);
}

export function deleteDailyInboxItem(inboxId: string): void {
  useDailyFocusStore.setState((state) => ({
    inbox: state.inbox.filter((item) => item.id !== inboxId),
  }));
}

export function addDailyEvent(whenLabel: string, title: string): DailyEvent | null {
  const trimmedTitle = title.trim();
  if (!trimmedTitle) return null;
  const event: DailyEvent = {
    id: `evt-${Date.now().toString(36)}`,
    // oxlint-disable-next-line t3code/no-untranslated-copy -- user-editable default event label persisted to localStorage
    whenLabel: whenLabel.trim() || "Upcoming",
    title: trimmedTitle,
  };
  useDailyFocusStore.setState((state) => ({
    events: [...state.events, event],
  }));
  return event;
}

export function deleteDailyEvent(eventId: string): void {
  useDailyFocusStore.setState((state) => ({
    events: state.events.filter((event) => event.id !== eventId),
  }));
}
