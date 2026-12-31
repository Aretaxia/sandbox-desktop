import type { HomeWidgetElement } from "@t3tools/contracts/homeWidget";
import { isThreadWorking } from "@t3tools/client-runtime/state/thread-inbox";
import {
  CalendarIcon,
  CheckIcon,
  ClockIcon,
  MinusIcon,
  PauseIcon,
  PlayIcon,
  PlusIcon,
  RotateCcwIcon,
  TargetIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import { T, useGT, Var } from "gt-react";
import { useEffect, useState } from "react";

import { cn } from "../../lib/utils";
import {
  isThreadVisibleInSpace,
  useSpacesStore,
  type Space,
  type SpaceGlanceConfig,
} from "../../spacesStore";
import {
  daysUntilDate,
  formatTimerSeconds,
  getDefaultSpaceWidgetData,
  updateSpaceWidgetData,
  useSpaceWidgetsStore,
  type StarterWidgetId,
} from "../../spaceWidgetsStore";
import { useVisibleThreadShells } from "../../state/entities";
import { switchSpace } from "../../workspaceTabsStore";
import { useRouter } from "@tanstack/react-router";
import { setWorkspaceMode } from "../../extensions/extensionRuntime";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Input } from "../ui/input";

export interface CrossSpaceSummary {
  readonly space: Space;
  readonly working: number;
  readonly waiting: number;
  readonly done: number;
}

export function useCrossSpaceSummary(targetSpaceId?: string): CrossSpaceSummary | null {
  const spaces = useSpacesStore((state) => state.spaces);
  const threadSpaceByKey = useSpacesStore((state) => state.threadSpaceByKey);
  const threads = useVisibleThreadShells();
  const target = targetSpaceId ? spaces.find((space) => space.id === targetSpaceId) : spaces[0];
  if (!target) return null;
  let working = 0;
  let waiting = 0;
  let done = 0;
  for (const thread of threads) {
    if (thread.archivedAt != null) continue;
    if (!isThreadVisibleInSpace(thread, target, threadSpaceByKey)) continue;
    if (
      thread.hasPendingApprovals ||
      thread.hasPendingUserInput ||
      thread.pendingSubagentRequest != null
    ) {
      waiting += 1;
    } else if (isThreadWorking(thread)) {
      working += 1;
    } else if (thread.settledAt === null && thread.latestRun?.status === "completed") {
      done += 1;
    }
  }
  return { space: target, working, waiting, done };
}

function useSpaceTimerTicker(space: Space) {
  const storedWidgetData = useSpaceWidgetsStore((state) => state.bySpaceId[space.id]);
  const widgetData = storedWidgetData ?? getDefaultSpaceWidgetData(space.templateId);
  const running = widgetData.timerRunning;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- advances the active Space focus timer once per second only while running
  useEffect(() => {
    if (!running) return;
    const interval = window.setInterval(() => {
      updateSpaceWidgetData(
        space.id,
        (current) => {
          if (!current.timerRunning) return current;
          if (current.timerRemainingSeconds <= 1) {
            return { ...current, timerRemainingSeconds: 0, timerRunning: false };
          }
          return { ...current, timerRemainingSeconds: current.timerRemainingSeconds - 1 };
        },
        space.templateId,
      );
    }, 1000);
    return () => window.clearInterval(interval);
  }, [running, space.id, space.templateId]);

  const toggle = () => {
    updateSpaceWidgetData(
      space.id,
      (current) => ({
        ...current,
        timerRemainingSeconds:
          current.timerRemainingSeconds === 0
            ? current.timerDurationSeconds
            : current.timerRemainingSeconds,
        timerRunning: !current.timerRunning,
      }),
      space.templateId,
    );
  };

  const reset = () => {
    updateSpaceWidgetData(
      space.id,
      (current) => ({
        ...current,
        timerRunning: false,
        timerRemainingSeconds: current.timerDurationSeconds,
      }),
      space.templateId,
    );
  };

  return { widgetData, toggle, reset };
}

export function SpaceFocusTimerPill({ space }: { readonly space: Space }) {
  const gt = useGT();
  const { widgetData, toggle } = useSpaceTimerTicker(space);
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={widgetData.timerRunning ? gt`Pause focus timer` : gt`Start focus timer`}
      className={cn(
        "inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium tabular-nums transition-colors [-webkit-app-region:no-drag]",
        widgetData.timerRunning
          ? "border-primary/40 bg-primary/10 text-foreground"
          : "border-border/70 bg-muted/35 text-muted-foreground hover:border-border hover:text-foreground",
      )}
    >
      <span
        aria-hidden
        className={cn(
          "size-1.5 rounded-full",
          widgetData.timerRunning ? "bg-primary" : "bg-muted-foreground/60",
        )}
      />
      <span>{formatTimerSeconds(widgetData.timerRemainingSeconds)}</span>
      {widgetData.timerRunning ? (
        <PauseIcon className="size-3 shrink-0" />
      ) : (
        <PlayIcon className="size-3 shrink-0" />
      )}
    </button>
  );
}

export function SpaceGlanceStrip({
  space,
  glance,
  onRemove,
}: {
  readonly space: Space;
  readonly glance: SpaceGlanceConfig;
  readonly onRemove?: () => void;
}) {
  const gt = useGT();
  const router = useRouter();
  const { widgetData, toggle } = useSpaceTimerTicker(space);
  const crossSpace = useCrossSpaceSummary(
    glance.kind === "cross-space-status"
      ? (glance.spaceId ?? widgetData.crossSpaceTargetId)
      : undefined,
  );

  const removeButton = onRemove ? (
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation();
        onRemove();
      }}
      aria-label={gt`Remove glance`}
      className="ml-auto hidden size-4 shrink-0 cursor-pointer items-center justify-center rounded text-sidebar-muted-foreground/70 hover:bg-sidebar-row-hover hover:text-sidebar-foreground group-hover/glance:inline-flex"
    >
      <XIcon className="size-2.5" />
    </button>
  ) : null;

  if (glance.kind === "focus-timer") {
    return (
      <div className="group/glance flex h-7 items-center gap-2 rounded-md px-2 text-2xs transition-colors hover:bg-sidebar-row-hover">
        <button
          type="button"
          onClick={toggle}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
        >
          <span
            aria-hidden
            className={cn(
              "size-1.5 shrink-0 rounded-full",
              widgetData.timerRunning ? "bg-primary" : "bg-sidebar-muted-foreground/60",
            )}
          />
          <span className="truncate font-medium text-sidebar-foreground/90">
            {glance.label ?? gt`Focus Timer`}
          </span>
          <span className="ml-auto shrink-0 tabular-nums text-sidebar-muted-foreground">
            {formatTimerSeconds(widgetData.timerRemainingSeconds)}
          </span>
        </button>
        {removeButton}
      </div>
    );
  }

  if (glance.kind === "goal") {
    const pct =
      widgetData.goalTarget > 0
        ? Math.min(100, Math.round((widgetData.goalValue / widgetData.goalTarget) * 100))
        : 0;
    return (
      <div className="group/glance flex flex-col gap-1 rounded-md px-2 py-1.5 text-2xs transition-colors hover:bg-sidebar-row-hover">
        <div className="flex items-center gap-2">
          <TargetIcon className="size-3 shrink-0 text-sidebar-muted-foreground" />
          <span className="truncate font-medium text-sidebar-foreground/90">
            {glance.label ?? widgetData.goalLabel}
          </span>
          <span className="ml-auto shrink-0 tabular-nums text-sidebar-muted-foreground">
            {widgetData.goalValue} / {widgetData.goalTarget}
          </span>
          {removeButton}
        </div>
        <div className="h-1 w-full overflow-hidden rounded-full bg-sidebar-border/60">
          <div
            className="h-full rounded-full bg-primary transition-[width]"
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>
    );
  }

  if (glance.kind === "next-event") {
    return (
      <div className="group/glance flex h-7 items-center gap-2 rounded-md px-2 text-2xs transition-colors hover:bg-sidebar-row-hover">
        <CalendarIcon className="size-3 shrink-0 text-sidebar-muted-foreground" />
        <span className="truncate text-sidebar-foreground/90">
          {glance.label ? `${glance.label} · ` : ""}
          <span className="text-sidebar-muted-foreground">{glance.detail ?? gt`No events`}</span>
        </span>
        {removeButton}
      </div>
    );
  }

  if (glance.kind === "cross-space-status" && crossSpace) {
    const parts: string[] = [];
    if (crossSpace.waiting > 0) parts.push(`${crossSpace.waiting} waiting`);
    if (crossSpace.working > 0) parts.push(`${crossSpace.working} running`);
    if (crossSpace.done > 0) parts.push(`${crossSpace.done} done`);
    const statusText = parts.length > 0 ? parts.join(" · ") : gt`All quiet`;
    return (
      <div className="group/glance flex h-7 items-center gap-2 rounded-md px-2 text-2xs transition-colors hover:bg-sidebar-row-hover">
        <button
          type="button"
          onClick={() =>
            switchSpace(crossSpace.space.id, {
              navigate: (options) => router.navigate(options),
              setWorkspaceMode,
            })
          }
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
        >
          <span
            aria-hidden
            className="size-2 shrink-0 rounded-full"
            style={{ backgroundColor: crossSpace.space.accentColor ?? "var(--primary)" }}
          />
          <span className="truncate font-medium text-sidebar-foreground/90">
            {glance.label ?? crossSpace.space.name}
          </span>
          <span className="ml-auto truncate text-sidebar-muted-foreground">{statusText}</span>
        </button>
        {removeButton}
      </div>
    );
  }

  if (glance.kind === "widget" && glance.widgetId === "countdown") {
    const days = daysUntilDate(widgetData.countdownTargetDate);
    return (
      <div className="group/glance flex h-7 items-center gap-2 rounded-md px-2 text-2xs transition-colors hover:bg-sidebar-row-hover">
        <ClockIcon className="size-3 shrink-0 text-sidebar-muted-foreground" />
        <span className="truncate font-medium text-sidebar-foreground/90">
          {glance.label ?? widgetData.countdownLabel}
        </span>
        <span className="ml-auto shrink-0 tabular-nums text-sidebar-muted-foreground">{days}d</span>
        {removeButton}
      </div>
    );
  }

  return (
    <div className="group/glance flex h-7 items-center gap-2 rounded-md px-2 text-2xs text-sidebar-muted-foreground">
      <span className="truncate">{glance.label ?? glance.detail ?? gt`Widget`}</span>
      {removeButton}
    </div>
  );
}

export function SpaceStarterWidgetCard({
  space,
  widgetId,
}: {
  readonly space: Space;
  readonly widgetId: StarterWidgetId;
}) {
  const gt = useGT();
  const router = useRouter();
  const { widgetData, toggle, reset } = useSpaceTimerTicker(space);
  const [newTaskText, setNewTaskText] = useState("");
  const crossSpace = useCrossSpaceSummary(
    widgetId === "cross-space-status" ? widgetData.crossSpaceTargetId : undefined,
  );

  if (widgetId === "top3") {
    const addTask = () => {
      const trimmed = newTaskText.trim();
      if (!trimmed) return;
      updateSpaceWidgetData(
        space.id,
        (current) => ({
          ...current,
          top3: [
            ...current.top3,
            { id: `task-${Date.now().toString(36)}`, text: trimmed, done: false },
          ].slice(0, 8),
        }),
        space.templateId,
      );
      setNewTaskText("");
    };
    return (
      <section className="flex flex-col gap-3 rounded-2xl border border-border/75 bg-card/65 p-4">
        <div className="flex items-center justify-between">
          <h3 className="text-2xs font-medium uppercase tracking-wider text-muted-foreground">
            <T>Today&apos;s Top 3</T>
          </h3>
          <span className="text-2xs tabular-nums text-muted-foreground">
            {widgetData.top3.filter((item) => item.done).length} / {widgetData.top3.length}
          </span>
        </div>
        <div className="flex flex-col gap-1.5">
          {widgetData.top3.map((task) => (
            <div key={task.id} className="group/task flex items-center gap-2.5 py-0.5">
              <Checkbox
                checked={task.done}
                onCheckedChange={(checked) =>
                  updateSpaceWidgetData(
                    space.id,
                    (current) => ({
                      ...current,
                      top3: current.top3.map((item) =>
                        item.id === task.id ? { ...item, done: Boolean(checked) } : item,
                      ),
                    }),
                    space.templateId,
                  )
                }
              />
              <span
                className={cn(
                  "min-w-0 flex-1 truncate text-sm",
                  task.done ? "text-muted-foreground line-through" : "text-foreground",
                )}
              >
                {task.text}
              </span>
              <button
                type="button"
                aria-label={gt`Delete task`}
                onClick={() =>
                  updateSpaceWidgetData(
                    space.id,
                    (current) => ({
                      ...current,
                      top3: current.top3.filter((item) => item.id !== task.id),
                    }),
                    space.templateId,
                  )
                }
                className="hidden size-5 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground group-hover/task:inline-flex"
              >
                <Trash2Icon className="size-3" />
              </button>
            </div>
          ))}
        </div>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            addTask();
          }}
          className="flex items-center gap-1.5"
        >
          <Input
            size="sm"
            value={newTaskText}
            onChange={(event) => setNewTaskText(event.target.value)}
            placeholder={gt`Add a task…`}
            className="flex-1"
          />
          <Button type="submit" size="xs" variant="outline" disabled={!newTaskText.trim()}>
            <PlusIcon className="size-3" />
            <T>Add</T>
          </Button>
        </form>
      </section>
    );
  }

  if (widgetId === "quick-note") {
    return (
      <section className="flex flex-col gap-2.5 rounded-2xl border border-border/75 bg-card/65 p-4">
        <h3 className="text-2xs font-medium uppercase tracking-wider text-muted-foreground">
          <T>Quick Capture</T>
        </h3>
        <textarea
          rows={3}
          value={widgetData.quickNote}
          onChange={(event) => {
            const next = event.target.value;
            updateSpaceWidgetData(
              space.id,
              (current) => ({ ...current, quickNote: next }),
              space.templateId,
            );
          }}
          placeholder={gt`Jot down a thought, link, or idea…`}
          className="w-full resize-none rounded-lg border border-border/60 bg-background/40 px-3 py-2 text-sm text-foreground outline-hidden placeholder:text-muted-foreground/70 focus-visible:border-ring/60"
        />
      </section>
    );
  }

  if (widgetId === "goal-ring") {
    const pct =
      widgetData.goalTarget > 0
        ? Math.min(100, Math.round((widgetData.goalValue / widgetData.goalTarget) * 100))
        : 0;
    const radius = 28;
    const circumference = 2 * Math.PI * radius;
    const dashOffset = circumference - (pct / 100) * circumference;
    const step = widgetData.goalUnit === "words" ? 100 : 1;
    return (
      <section className="flex flex-col gap-3 rounded-2xl border border-border/75 bg-card/65 p-4">
        <h3 className="text-2xs font-medium uppercase tracking-wider text-muted-foreground">
          {widgetData.goalLabel}
        </h3>
        <div className="flex items-center gap-4">
          <div className="relative flex size-16 shrink-0 items-center justify-center">
            <svg viewBox="0 0 68 68" className="size-16 -rotate-90" aria-hidden>
              <circle
                cx="34"
                cy="34"
                r={radius}
                fill="none"
                stroke="currentColor"
                strokeWidth="5"
                className="text-muted/70"
              />
              <circle
                cx="34"
                cy="34"
                r={radius}
                fill="none"
                stroke="currentColor"
                strokeWidth="5"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
                className="text-primary transition-[stroke-dashoffset]"
              />
            </svg>
            <span className="absolute text-xs font-semibold tabular-nums text-foreground">
              {pct}%
            </span>
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <div className="text-sm font-semibold tabular-nums text-foreground">
              {widgetData.goalValue} / {widgetData.goalTarget}{" "}
              <span className="font-normal text-muted-foreground">{widgetData.goalUnit}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                size="xs"
                variant="outline"
                aria-label={gt`Decrease progress`}
                onClick={() =>
                  updateSpaceWidgetData(
                    space.id,
                    (current) => ({
                      ...current,
                      goalValue: Math.max(0, current.goalValue - step),
                    }),
                    space.templateId,
                  )
                }
              >
                <MinusIcon className="size-3" />
              </Button>
              <Button
                type="button"
                size="xs"
                variant="outline"
                aria-label={gt`Increase progress`}
                onClick={() =>
                  updateSpaceWidgetData(
                    space.id,
                    (current) => ({ ...current, goalValue: current.goalValue + step }),
                    space.templateId,
                  )
                }
              >
                <PlusIcon className="size-3" />
              </Button>
            </div>
          </div>
        </div>
      </section>
    );
  }

  if (widgetId === "focus-timer") {
    return (
      <section className="flex flex-col gap-3 rounded-2xl border border-border/75 bg-card/65 p-4">
        <h3 className="text-2xs font-medium uppercase tracking-wider text-muted-foreground">
          <T>Focus Timer</T>
        </h3>
        <div className="flex items-center justify-between gap-2">
          <span className="text-2xl font-semibold tabular-nums tracking-tight text-foreground">
            {formatTimerSeconds(widgetData.timerRemainingSeconds)}
          </span>
          <div className="flex items-center gap-1.5">
            <Button type="button" size="xs" variant="default" onClick={toggle}>
              {widgetData.timerRunning ? (
                <>
                  <PauseIcon className="size-3" />
                  <T>Pause</T>
                </>
              ) : (
                <>
                  <PlayIcon className="size-3" />
                  <T>Start</T>
                </>
              )}
            </Button>
            <Button
              type="button"
              size="xs"
              variant="ghost"
              aria-label={gt`Reset timer`}
              onClick={reset}
            >
              <RotateCcwIcon className="size-3" />
            </Button>
          </div>
        </div>
      </section>
    );
  }

  if (widgetId === "countdown") {
    const days = daysUntilDate(widgetData.countdownTargetDate);
    return (
      <section className="flex flex-col gap-2 rounded-2xl border border-border/75 bg-card/65 p-4">
        <h3 className="text-2xs font-medium uppercase tracking-wider text-muted-foreground">
          {widgetData.countdownLabel}
        </h3>
        <div className="flex items-baseline gap-2">
          <span className="text-2xl font-semibold tabular-nums text-foreground">{days}</span>
          <span className="text-xs text-muted-foreground">
            <T>days remaining</T>
          </span>
        </div>
        <span className="text-2xs text-muted-foreground">{widgetData.countdownTargetDate}</span>
      </section>
    );
  }

  if (widgetId === "cross-space-status" && crossSpace) {
    return (
      <section className="flex flex-col gap-2.5 rounded-2xl border border-border/75 bg-card/65 p-4">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-2 text-2xs font-medium uppercase tracking-wider text-muted-foreground">
            <span
              aria-hidden
              className="size-2 rounded-full"
              style={{ backgroundColor: crossSpace.space.accentColor ?? "var(--primary)" }}
            />
            <Var>{crossSpace.space.name}</Var>
          </span>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            onClick={() =>
              switchSpace(crossSpace.space.id, {
                navigate: (options) => router.navigate(options),
                setWorkspaceMode,
              })
            }
          >
            <T>Open</T>
          </Button>
        </div>
        <div className="flex flex-wrap gap-3 text-xs text-muted-foreground tabular-nums">
          <span>
            <strong className="text-foreground">{crossSpace.working}</strong> <T>running</T>
          </span>
          <span>
            <strong className="text-foreground">{crossSpace.waiting}</strong> <T>waiting</T>
          </span>
          <span>
            <strong className="text-foreground">{crossSpace.done}</strong> <T>done</T>
          </span>
        </div>
      </section>
    );
  }

  return null;
}

const TONE_CLASS_NAME: Record<string, string> = {
  primary: "text-primary",
  secondary: "text-muted-foreground",
  accent: "text-foreground",
  success: "text-emerald-500",
  warning: "text-amber-500",
  danger: "text-destructive",
};

export function HomeWidgetElementsRenderer({
  elements,
  density,
}: {
  readonly elements: readonly HomeWidgetElement[];
  readonly density: "card" | "glance";
}) {
  return (
    <div className={cn("flex flex-col", density === "card" ? "gap-2.5" : "gap-1")}>
      {elements.map((element, index) => {
        const key = `${element.type}:${index}`;
        switch (element.type) {
          case "text": {
            const toneClass = element.tone ? TONE_CLASS_NAME[element.tone] : undefined;
            if (element.style === "metric") {
              return (
                <div
                  key={key}
                  className={cn(
                    "font-semibold tabular-nums",
                    density === "card" ? "text-xl" : "text-xs",
                    toneClass ?? "text-foreground",
                  )}
                >
                  {element.text}
                </div>
              );
            }
            if (element.style === "title") {
              return (
                <div
                  key={key}
                  className={cn("text-sm font-medium", toneClass ?? "text-foreground")}
                >
                  {element.text}
                </div>
              );
            }
            return (
              <div
                key={key}
                className={cn(
                  element.style === "caption" ? "text-2xs" : "text-xs",
                  toneClass ?? "text-muted-foreground",
                )}
              >
                {element.text}
              </div>
            );
          }
          case "gauge": {
            const pct = Math.max(0, Math.min(100, Math.round(element.value * 100)));
            return (
              <div key={key} className="flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2 text-2xs">
                  <span className="truncate text-foreground/90">{element.label}</span>
                  <span className="shrink-0 tabular-nums text-muted-foreground">
                    {element.valueText ?? `${pct}%`}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                  <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
                </div>
              </div>
            );
          }
          case "list":
            return (
              <ul key={key} className="flex flex-col gap-1">
                {element.items.map((item) => (
                  <li
                    key={`${key}:${item.text}:${item.detail ?? ""}`}
                    className="flex items-center gap-2 text-xs"
                  >
                    {item.done !== undefined ? (
                      <span
                        className={cn(
                          "inline-flex size-3.5 shrink-0 items-center justify-center rounded border",
                          item.done
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border",
                        )}
                      >
                        {item.done ? <CheckIcon className="size-2.5" /> : null}
                      </span>
                    ) : null}
                    <span
                      className={cn(
                        "truncate",
                        item.done ? "text-muted-foreground line-through" : "text-foreground",
                      )}
                    >
                      {item.text}
                    </span>
                    {item.detail ? (
                      <span className="ml-auto shrink-0 text-2xs text-muted-foreground">
                        {item.detail}
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            );
          case "counter":
            return (
              <div key={key} className="flex items-center justify-between gap-2 text-xs">
                <span className="text-muted-foreground">{element.label}</span>
                <span className="font-semibold tabular-nums text-foreground">{element.value}</span>
              </div>
            );
          case "button":
            return (
              <Button
                key={key}
                type="button"
                size="xs"
                variant="outline"
                onClick={() => {
                  if (element.action.type === "url") {
                    window.open(element.action.url, "_blank", "noopener,noreferrer");
                  }
                }}
              >
                {element.label}
              </Button>
            );
          case "row":
            return (
              <div
                key={key}
                className="grid gap-2"
                style={{ gridTemplateColumns: `repeat(${element.items.length}, minmax(0, 1fr))` }}
              >
                {element.items.map((child) => (
                  <HomeWidgetElementsRenderer
                    key={`${key}:${child.type}:${JSON.stringify(child)}`}
                    elements={[child]}
                    density={density}
                  />
                ))}
              </div>
            );
        }
      })}
    </div>
  );
}
