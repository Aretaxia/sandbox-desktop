import { useNavigate } from "@tanstack/react-router";
import {
  ArrowRightIcon,
  CalendarIcon,
  CheckSquareIcon,
  CompassIcon,
  FileTextIcon,
  HomeIcon,
  InboxIcon,
  PlusIcon,
  SendIcon,
  SlidersHorizontalIcon,
  StarIcon,
  TargetIcon,
  Trash2Icon,
} from "lucide-react";
import { T, useGT, Var } from "gt-react";
import { type FormEvent, useState } from "react";

import { isElectron } from "../../env";
import { useStartGeneralChat } from "../../hooks/useStartGeneralChat";
import { cn } from "../../lib/utils";
import { getActiveSpace, openCustomizeSpaceDialog, useSpacesStore } from "../../spacesStore";
import {
  addDailyEvent,
  addDailyHabit,
  addDailyNote,
  addDailyTask,
  captureDailyInbox,
  deleteDailyEvent,
  deleteDailyHabit,
  deleteDailyInboxItem,
  deleteDailyNote,
  deleteDailyTask,
  moveInboxToNote,
  promoteInboxToTask,
  setActiveDailyNoteId,
  setDailyFocusView,
  todayIsoDate,
  toggleDailyHabitToday,
  toggleDailyTask,
  toggleDailyTaskTop3,
  updateDailyNote,
  useDailyFocusStore,
  type DailyFocusView,
} from "../../dailyFocusStore";
import { SpaceFocusTimerPill } from "../home/SpaceWidgets";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Input } from "../ui/input";
import { SidebarInset } from "../ui/sidebar";

export function DailyFocusSidebarNav({ onOpenApp }: { readonly onOpenApp?: () => void }) {
  const gt = useGT();
  const activeView = useDailyFocusStore((state) => state.activeView);
  const openTasksCount = useDailyFocusStore(
    (state) => state.tasks.filter((task) => !task.done).length,
  );
  const inboxCount = useDailyFocusStore((state) => state.inbox.length);

  const items: ReadonlyArray<{
    readonly id: DailyFocusView;
    readonly label: string;
    readonly Icon: typeof HomeIcon;
    readonly count?: number;
  }> = [
    { id: "home", label: gt`Home`, Icon: HomeIcon },
    { id: "tasks", label: gt`Tasks`, Icon: CheckSquareIcon, count: openTasksCount },
    { id: "habits", label: gt`Habits`, Icon: TargetIcon },
    { id: "notes", label: gt`Notes`, Icon: FileTextIcon },
    { id: "inbox", label: gt`Inbox`, Icon: InboxIcon, count: inboxCount },
  ];

  return (
    <nav aria-label={gt`Daily Focus views`} className="flex flex-col gap-0.5">
      {items.map((item) => {
        const isActive = activeView === item.id;
        return (
          <button
            key={item.id}
            type="button"
            aria-current={isActive ? "page" : undefined}
            onClick={() => {
              setDailyFocusView(item.id);
              onOpenApp?.();
            }}
            className={cn(
              "flex h-8 w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 text-left text-xs font-medium transition-colors",
              isActive
                ? "bg-sidebar-row-hover text-sidebar-foreground shadow-xs"
                : "text-sidebar-muted-foreground hover:bg-sidebar-row-hover/60 hover:text-sidebar-foreground",
            )}
          >
            <item.Icon className="size-3.5 shrink-0" />
            <span className="min-w-0 flex-1 truncate">{item.label}</span>
            {item.count !== undefined && item.count > 0 ? (
              <span className="shrink-0 tabular-nums text-2xs text-sidebar-muted-foreground">
                {item.count}
              </span>
            ) : null}
          </button>
        );
      })}
    </nav>
  );
}

export function DailyFocusHomeCard({ onOpen }: { readonly onOpen: () => void }) {
  const openTasks = useDailyFocusStore((state) => state.tasks.filter((task) => !task.done).length);
  const doneHabits = useDailyFocusStore(
    (state) => state.habits.filter((habit) => habit.completedDates.includes(todayIsoDate())).length,
  );
  const totalHabits = useDailyFocusStore((state) => state.habits.length);

  return (
    <button
      type="button"
      onClick={() => {
        setDailyFocusView("home");
        onOpen();
      }}
      className="flex w-full cursor-pointer flex-col gap-2 rounded-2xl border border-border/75 bg-card/65 p-4 text-left transition-colors hover:border-border"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
          <TargetIcon className="size-4 text-primary" />
          <T>Daily Focus</T>
        </span>
        <span className="text-2xs tabular-nums text-muted-foreground">
          <Var>{openTasks}</Var> <T>tasks open</T>
        </span>
      </div>
      <p className="text-xs text-muted-foreground tabular-nums">
        <T>
          Habits today: <Var>{doneHabits}</Var> / <Var>{totalHabits}</Var>
        </T>
      </p>
    </button>
  );
}

function greetingForHour(hour: number, gt: ReturnType<typeof useGT>): string {
  if (hour < 12) return gt`Good morning`;
  if (hour < 18) return gt`Good afternoon`;
  return gt`Good evening`;
}

export function DailyFocusCanvas() {
  const gt = useGT();
  const navigate = useNavigate();
  const startGeneralChat = useStartGeneralChat();
  const activeSpace = useSpacesStore(getActiveSpace);
  const activeView = useDailyFocusStore((state) => state.activeView);
  const tasks = useDailyFocusStore((state) => state.tasks);
  const habits = useDailyFocusStore((state) => state.habits);
  const notes = useDailyFocusStore((state) => state.notes);
  const inbox = useDailyFocusStore((state) => state.inbox);
  const events = useDailyFocusStore((state) => state.events);
  const activeNoteId = useDailyFocusStore((state) => state.activeNoteId);

  const [intent, setIntent] = useState("");
  const [newTaskText, setNewTaskText] = useState("");
  const [newHabitText, setNewHabitText] = useState("");
  const [captureText, setCaptureText] = useState("");
  const [newEventWhen, setNewEventWhen] = useState("");
  const [newEventTitle, setNewEventTitle] = useState("");
  const [taskFilter, setTaskFilter] = useState<"open" | "all" | "done">("open");

  const [formattedDate] = useState(() =>
    new Intl.DateTimeFormat(undefined, {
      weekday: "long",
      month: "short",
      day: "numeric",
    }).format(new Date()),
  );
  const [greetingHour] = useState(() => new Date().getHours());
  const today = todayIsoDate();

  const top3Tasks = tasks.filter((task) => task.top3).slice(0, 3);
  const doneHabitsCount = habits.filter((habit) => habit.completedDates.includes(today)).length;
  const habitsPct = habits.length > 0 ? Math.round((doneHabitsCount / habits.length) * 100) : 0;

  const filteredTasks = tasks.filter((task) => {
    if (taskFilter === "open") return !task.done;
    if (taskFilter === "done") return task.done;
    return true;
  });

  const activeNote = notes.find((note) => note.id === activeNoteId) ?? notes[0] ?? null;

  const handleIntentSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = intent.trim();
    if (!trimmed) return;
    if (/^add task:|^task:/i.test(trimmed)) {
      addDailyTask({ title: trimmed.replace(/^(add task:|task:)/i, "").trim(), top3: true });
      setIntent("");
      return;
    }
    if (/^note:|^capture:/i.test(trimmed)) {
      captureDailyInbox(trimmed.replace(/^(note:|capture:)/i, "").trim());
      setIntent("");
      return;
    }
    void startGeneralChat({ prompt: trimmed }).then((opened) => {
      if (opened) setIntent("");
    });
  };

  return (
    <SidebarInset role="main" className="h-dvh min-h-0 overflow-hidden overscroll-y-none">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-x-hidden bg-background">
        <WorkspacePageHeader
          electron={isElectron}
          className={cn(!isElectron && "border-b border-border/50")}
        >
          <div className="flex w-full min-w-0 items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <span className="truncate text-sm font-medium text-foreground">
                {activeView === "home" ? (
                  <T>Daily Focus</T>
                ) : activeView === "tasks" ? (
                  <T>Tasks</T>
                ) : activeView === "habits" ? (
                  <T>Habits</T>
                ) : activeView === "notes" ? (
                  <T>Notes</T>
                ) : (
                  <T>Inbox</T>
                )}
              </span>
            </div>
            <div className="flex items-center gap-1.5 [-webkit-app-region:no-drag]">
              <SpaceFocusTimerPill space={activeSpace} />
              <Button
                type="button"
                size="xs"
                variant="ghost"
                onClick={() => openCustomizeSpaceDialog(activeSpace.id)}
              >
                <SlidersHorizontalIcon className="size-3.5" />
                <T>Customize</T>
              </Button>
              <Button
                type="button"
                size="xs"
                variant="ghost"
                onClick={() => void navigate({ to: "/discover" })}
              >
                <CompassIcon className="size-3.5" />
                <T>Discover</T>
              </Button>
            </div>
          </div>
        </WorkspacePageHeader>

        <div className="flex-1 overflow-y-auto px-6 py-7 scrollbar-gutter-both sm:px-10">
          <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
            {activeView === "home" ? (
              <>
                <header className="flex flex-col gap-1">
                  <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
                    {greetingForHour(greetingHour, gt)}
                  </h1>
                  <p className="text-sm text-muted-foreground">{formattedDate}</p>
                </header>

                <form
                  onSubmit={handleIntentSubmit}
                  className="flex h-12 items-center gap-2 rounded-2xl border border-border/80 bg-card/75 px-3.5 shadow-xs transition-colors focus-within:border-ring/60"
                >
                  <SendIcon className="size-4 shrink-0 text-muted-foreground" />
                  <input
                    type="text"
                    value={intent}
                    onChange={(event) => setIntent(event.target.value)}
                    placeholder={gt`Ask Sandbox anything, or type "task: ..." to add for today`}
                    className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-hidden placeholder:text-muted-foreground/75"
                  />
                  <Button type="submit" size="icon-sm" disabled={!intent.trim()}>
                    <ArrowRightIcon className="size-3.5" />
                  </Button>
                </form>

                <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
                  <div className="flex min-w-0 flex-col gap-4">
                    <section className="flex flex-col gap-3 rounded-2xl border border-border/75 bg-card/65 p-5">
                      <div className="flex items-center justify-between gap-2">
                        <h2 className="text-2xs font-medium uppercase tracking-wider text-muted-foreground">
                          <T>Today&apos;s Top 3</T>
                        </h2>
                        <button
                          type="button"
                          onClick={() => setDailyFocusView("tasks")}
                          className="cursor-pointer text-2xs text-muted-foreground hover:text-foreground"
                        >
                          <T>All tasks</T>
                        </button>
                      </div>
                      <div className="flex flex-col gap-2">
                        {top3Tasks.map((task) => (
                          <div key={task.id} className="group/row flex items-center gap-2.5 py-0.5">
                            <Checkbox
                              checked={task.done}
                              onCheckedChange={() => toggleDailyTask(task.id)}
                            />
                            <span
                              className={cn(
                                "min-w-0 flex-1 truncate text-sm",
                                task.done
                                  ? "text-muted-foreground line-through"
                                  : "text-foreground",
                              )}
                            >
                              {task.title}
                            </span>
                            {!task.done ? (
                              <span
                                aria-hidden
                                className="size-2 shrink-0 rounded-full bg-primary/80"
                              />
                            ) : null}
                          </div>
                        ))}
                      </div>
                      <form
                        onSubmit={(event) => {
                          event.preventDefault();
                          if (!newTaskText.trim()) return;
                          addDailyTask({ title: newTaskText, top3: true });
                          setNewTaskText("");
                        }}
                        className="flex items-center gap-2 pt-1"
                      >
                        <Input
                          size="sm"
                          value={newTaskText}
                          onChange={(event) => setNewTaskText(event.target.value)}
                          placeholder={gt`Add task`}
                          className="flex-1"
                        />
                        <Button
                          type="submit"
                          size="xs"
                          variant="outline"
                          disabled={!newTaskText.trim()}
                        >
                          <PlusIcon className="size-3" />
                          <T>Add</T>
                        </Button>
                      </form>
                    </section>

                    <section className="flex flex-col gap-3 rounded-2xl border border-border/75 bg-card/65 p-5">
                      <div className="flex items-center justify-between gap-2">
                        <h2 className="text-2xs font-medium uppercase tracking-wider text-muted-foreground">
                          <T>Quick Capture</T>
                        </h2>
                        <button
                          type="button"
                          onClick={() => setDailyFocusView("inbox")}
                          className="cursor-pointer text-2xs text-muted-foreground hover:text-foreground"
                        >
                          <T>Inbox</T> ({inbox.length})
                        </button>
                      </div>
                      <form
                        onSubmit={(event) => {
                          event.preventDefault();
                          if (!captureText.trim()) return;
                          captureDailyInbox(captureText);
                          setCaptureText("");
                        }}
                        className="flex flex-col gap-2"
                      >
                        <textarea
                          rows={2}
                          value={captureText}
                          onChange={(event) => setCaptureText(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key === "Enter" && !event.shiftKey) {
                              event.preventDefault();
                              if (!captureText.trim()) return;
                              captureDailyInbox(captureText);
                              setCaptureText("");
                            }
                          }}
                          placeholder={gt`Jot down a thought, link, or idea...`}
                          className="w-full resize-none rounded-lg border border-border/60 bg-background/40 px-3 py-2 text-sm text-foreground outline-hidden placeholder:text-muted-foreground/70 focus-visible:border-ring/60"
                        />
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-3xs text-muted-foreground">
                            <T>Press Enter to save to Inbox</T>
                          </span>
                          <Button
                            type="submit"
                            size="xs"
                            variant="outline"
                            disabled={!captureText.trim()}
                          >
                            <T>Save</T>
                          </Button>
                        </div>
                      </form>
                      {inbox.slice(0, 3).map((item) => (
                        <div key={item.id} className="truncate text-xs text-muted-foreground">
                          · {item.text}
                        </div>
                      ))}
                    </section>
                  </div>

                  <div className="flex min-w-0 flex-col gap-4">
                    <section className="flex flex-col gap-3 rounded-2xl border border-border/75 bg-card/65 p-5">
                      <div className="flex items-center justify-between gap-2">
                        <h2 className="text-2xs font-medium uppercase tracking-wider text-muted-foreground">
                          <T>Daily Habits</T>
                        </h2>
                        <button
                          type="button"
                          onClick={() => setDailyFocusView("habits")}
                          className="cursor-pointer text-2xs text-muted-foreground hover:text-foreground"
                        >
                          <T>Manage</T>
                        </button>
                      </div>
                      <div className="flex flex-col gap-2">
                        {habits.map((habit) => {
                          const doneToday = habit.completedDates.includes(today);
                          return (
                            <div key={habit.id} className="flex items-center gap-2.5 text-sm">
                              <Checkbox
                                checked={doneToday}
                                onCheckedChange={() => toggleDailyHabitToday(habit.id)}
                              />
                              <span
                                className={cn(
                                  "min-w-0 flex-1 truncate",
                                  doneToday ? "text-foreground" : "text-muted-foreground",
                                )}
                              >
                                {habit.label}
                              </span>
                              <span className="shrink-0 tabular-nums text-2xs text-muted-foreground">
                                {habit.streak}d
                              </span>
                            </div>
                          );
                        })}
                      </div>
                      <div className="space-y-1 pt-1">
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                          <div
                            className="h-full rounded-full bg-success transition-[width]"
                            style={{ width: `${habitsPct}%` }}
                          />
                        </div>
                        <p className="text-2xs tabular-nums text-muted-foreground">
                          <T>
                            <Var>{doneHabitsCount}</Var> of <Var>{habits.length}</Var> done
                          </T>
                        </p>
                      </div>
                    </section>

                    <section className="flex flex-col gap-3 rounded-2xl border border-border/75 bg-card/65 p-5">
                      <h2 className="text-2xs font-medium uppercase tracking-wider text-muted-foreground">
                        <T>Upcoming</T>
                      </h2>
                      <div className="flex flex-col gap-2">
                        {events.map((evt) => (
                          <div key={evt.id} className="flex items-center gap-2 text-xs">
                            <CalendarIcon className="size-3.5 shrink-0 text-muted-foreground" />
                            <span className="shrink-0 font-medium text-muted-foreground">
                              {evt.whenLabel}
                            </span>
                            <span className="min-w-0 truncate text-foreground">{evt.title}</span>
                          </div>
                        ))}
                      </div>
                    </section>
                  </div>
                </div>

                {notes.length > 0 ? (
                  <section className="flex flex-col gap-2">
                    <h2 className="text-2xs font-medium uppercase tracking-wider text-muted-foreground">
                      <T>Pick up where you left off</T>
                    </h2>
                    <div className="flex flex-wrap gap-2">
                      {notes.slice(0, 4).map((note) => (
                        <button
                          key={note.id}
                          type="button"
                          onClick={() => {
                            setActiveDailyNoteId(note.id);
                            setDailyFocusView("notes");
                          }}
                          className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-border/70 bg-card/55 px-3.5 py-2 text-xs font-medium text-foreground transition-colors hover:border-border hover:bg-card"
                        >
                          <FileTextIcon className="size-3.5 text-muted-foreground" />
                          <span>{note.title}</span>
                        </button>
                      ))}
                    </div>
                  </section>
                ) : null}
              </>
            ) : null}

            {activeView === "tasks" ? (
              <div className="flex flex-col gap-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex gap-1">
                    {(["open", "all", "done"] as const).map((filter) => (
                      <Button
                        key={filter}
                        type="button"
                        size="xs"
                        variant={taskFilter === filter ? "default" : "outline"}
                        onClick={() => setTaskFilter(filter)}
                      >
                        {filter === "open" ? (
                          <T>Open</T>
                        ) : filter === "done" ? (
                          <T>Done</T>
                        ) : (
                          <T>All</T>
                        )}
                      </Button>
                    ))}
                  </div>
                </div>
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (!newTaskText.trim()) return;
                    addDailyTask({ title: newTaskText, top3: false });
                    setNewTaskText("");
                  }}
                  className="flex gap-2"
                >
                  <Input
                    size="sm"
                    value={newTaskText}
                    onChange={(event) => setNewTaskText(event.target.value)}
                    placeholder={gt`Add a new task...`}
                    className="flex-1"
                  />
                  <Button type="submit" size="sm" disabled={!newTaskText.trim()}>
                    <PlusIcon className="size-3.5" />
                    <T>Add task</T>
                  </Button>
                </form>
                <div className="flex flex-col gap-1.5">
                  {filteredTasks.map((task) => (
                    <div
                      key={task.id}
                      className="flex items-center gap-2.5 rounded-xl border border-border/65 bg-card/55 px-3.5 py-2.5"
                    >
                      <Checkbox
                        checked={task.done}
                        onCheckedChange={() => toggleDailyTask(task.id)}
                      />
                      <span
                        className={cn(
                          "min-w-0 flex-1 text-sm",
                          task.done ? "text-muted-foreground line-through" : "text-foreground",
                        )}
                      >
                        {task.title}
                      </span>
                      <Button
                        type="button"
                        size="icon-micro"
                        variant="ghost"
                        aria-label={gt`Pin to Today's Top 3`}
                        onClick={() => toggleDailyTaskTop3(task.id)}
                      >
                        <StarIcon
                          className={cn(
                            "size-3.5",
                            task.top3 ? "fill-warning text-warning" : "text-muted-foreground",
                          )}
                        />
                      </Button>
                      <Button
                        type="button"
                        size="icon-micro"
                        variant="ghost"
                        aria-label={gt`Delete task`}
                        onClick={() => deleteDailyTask(task.id)}
                      >
                        <Trash2Icon className="size-3.5 text-muted-foreground" />
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {activeView === "habits" ? (
              <div className="flex flex-col gap-4">
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (!newHabitText.trim()) return;
                    addDailyHabit(newHabitText);
                    setNewHabitText("");
                  }}
                  className="flex gap-2"
                >
                  <Input
                    size="sm"
                    value={newHabitText}
                    onChange={(event) => setNewHabitText(event.target.value)}
                    placeholder={gt`Add a daily habit (e.g. Meditate 10m)...`}
                    className="flex-1"
                  />
                  <Button type="submit" size="sm" disabled={!newHabitText.trim()}>
                    <PlusIcon className="size-3.5" />
                    <T>Add habit</T>
                  </Button>
                </form>
                <div className="flex flex-col gap-2">
                  {habits.map((habit) => {
                    const doneToday = habit.completedDates.includes(today);
                    return (
                      <div
                        key={habit.id}
                        className="flex items-center gap-3 rounded-xl border border-border/65 bg-card/55 px-4 py-3"
                      >
                        <Checkbox
                          checked={doneToday}
                          onCheckedChange={() => toggleDailyHabitToday(habit.id)}
                        />
                        <span className="min-w-0 flex-1 text-sm font-medium text-foreground">
                          {habit.label}
                        </span>
                        <span className="tabular-nums text-xs text-muted-foreground">
                          {habit.streak}d <T>streak</T>
                        </span>
                        <Button
                          type="button"
                          size="icon-micro"
                          variant="ghost"
                          aria-label={gt`Delete habit`}
                          onClick={() => deleteDailyHabit(habit.id)}
                        >
                          <Trash2Icon className="size-3.5 text-muted-foreground" />
                        </Button>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : null}

            {activeView === "notes" ? (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-[240px_1fr]">
                <div className="flex flex-col gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => addDailyNote()}
                    className="w-full"
                  >
                    <PlusIcon className="size-3.5" />
                    <T>New note</T>
                  </Button>
                  <div className="flex flex-col gap-1">
                    {notes.map((note) => (
                      <button
                        key={note.id}
                        type="button"
                        onClick={() => setActiveDailyNoteId(note.id)}
                        className={cn(
                          "flex cursor-pointer items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs transition-colors",
                          activeNote?.id === note.id
                            ? "bg-accent text-foreground font-medium"
                            : "text-muted-foreground hover:bg-accent/50 hover:text-foreground",
                        )}
                      >
                        <span className="truncate">{note.title}</span>
                      </button>
                    ))}
                  </div>
                </div>
                {activeNote ? (
                  <div className="flex flex-col gap-3 rounded-2xl border border-border/75 bg-card/55 p-5">
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={activeNote.title}
                        onChange={(event) =>
                          updateDailyNote(activeNote.id, { title: event.target.value })
                        }
                        className="min-w-0 flex-1 bg-transparent text-lg font-semibold text-foreground outline-hidden"
                      />
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="ghost"
                        aria-label={gt`Delete note`}
                        onClick={() => deleteDailyNote(activeNote.id)}
                      >
                        <Trash2Icon className="size-3.5 text-muted-foreground" />
                      </Button>
                    </div>
                    <textarea
                      rows={14}
                      value={activeNote.body}
                      onChange={(event) =>
                        updateDailyNote(activeNote.id, { body: event.target.value })
                      }
                      placeholder={gt`Write freely...`}
                      className="min-h-64 w-full resize-y bg-transparent text-sm leading-relaxed text-foreground outline-hidden placeholder:text-muted-foreground/60"
                    />
                  </div>
                ) : null}
              </div>
            ) : null}

            {activeView === "inbox" ? (
              <div className="flex flex-col gap-4">
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (!captureText.trim()) return;
                    captureDailyInbox(captureText);
                    setCaptureText("");
                  }}
                  className="flex gap-2"
                >
                  <Input
                    size="sm"
                    value={captureText}
                    onChange={(event) => setCaptureText(event.target.value)}
                    placeholder={gt`Capture a thought, link, or reminder...`}
                    className="flex-1"
                  />
                  <Button type="submit" size="sm" disabled={!captureText.trim()}>
                    <PlusIcon className="size-3.5" />
                    <T>Capture</T>
                  </Button>
                </form>

                <div className="flex flex-col gap-2">
                  {inbox.map((item) => (
                    <div
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/65 bg-card/55 px-4 py-3"
                    >
                      <span className="min-w-0 flex-1 text-sm text-foreground">{item.text}</span>
                      <div className="flex items-center gap-1.5">
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          onClick={() => promoteInboxToTask(item.id, true)}
                        >
                          <T>To Task</T>
                        </Button>
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          onClick={() => moveInboxToNote(item.id)}
                        >
                          <T>To Note</T>
                        </Button>
                        <Button
                          type="button"
                          size="icon-micro"
                          variant="ghost"
                          aria-label={gt`Delete item`}
                          onClick={() => deleteDailyInboxItem(item.id)}
                        >
                          <Trash2Icon className="size-3.5 text-muted-foreground" />
                        </Button>
                      </div>
                    </div>
                  ))}
                  {inbox.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-border/70 px-4 py-8 text-center text-xs text-muted-foreground">
                      <T>Inbox is clear.</T>
                    </p>
                  ) : null}
                </div>

                <section className="flex flex-col gap-2 pt-4">
                  <h3 className="text-2xs font-medium uppercase tracking-wider text-muted-foreground">
                    <T>Upcoming events</T>
                  </h3>
                  <form
                    onSubmit={(event) => {
                      event.preventDefault();
                      if (!newEventTitle.trim()) return;
                      addDailyEvent(newEventWhen, newEventTitle);
                      setNewEventWhen("");
                      setNewEventTitle("");
                    }}
                    className="flex gap-2"
                  >
                    <Input
                      size="sm"
                      value={newEventWhen}
                      onChange={(event) => setNewEventWhen(event.target.value)}
                      placeholder={gt`When (e.g. Fri)`}
                      className="w-32"
                    />
                    <Input
                      size="sm"
                      value={newEventTitle}
                      onChange={(event) => setNewEventTitle(event.target.value)}
                      placeholder={gt`Event title...`}
                      className="flex-1"
                    />
                    <Button type="submit" size="sm" disabled={!newEventTitle.trim()}>
                      <T>Add</T>
                    </Button>
                  </form>
                  {events.map((evt) => (
                    <div
                      key={evt.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-border/60 px-3 py-2 text-xs"
                    >
                      <span>
                        <strong className="text-muted-foreground">{evt.whenLabel}</strong> ·{" "}
                        {evt.title}
                      </span>
                      <Button
                        type="button"
                        size="icon-micro"
                        variant="ghost"
                        aria-label={gt`Delete event`}
                        onClick={() => deleteDailyEvent(evt.id)}
                      >
                        <Trash2Icon className="size-3" />
                      </Button>
                    </div>
                  ))}
                </section>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </SidebarInset>
  );
}
