import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import * as Option from "effect/Option";
import { T, useGT } from "gt-react";
import { AlertCircleIcon, BotIcon, CheckCircle2Icon, MessageSquareIcon, XIcon } from "lucide-react";
import { useEffect } from "react";

import {
  dismissAppCustomizationOverlay,
  rollbackExtensionFromHost,
  setAppCustomizationPanelOpen,
  type AppCustomizationSession,
} from "../extensions/extensionRuntime";
import { threadEnvironment, useEnvironmentThread } from "../state/threads";
import { useOrchestrationCommand } from "../state/use-orchestration-command";
import { Button } from "./ui/button";
import { toastManager } from "./ui/toast";

interface CustomizationProgress {
  readonly phase: "active" | "completed" | "failed";
  readonly percent: number;
  readonly label: string;
}

function deriveCustomizationProgress(
  threadState: ReturnType<typeof useEnvironmentThread>,
  gt: ReturnType<typeof useGT>,
): CustomizationProgress {
  const thread = Option.getOrUndefined(threadState.data);
  if (!thread || thread.runs.length === 0) {
    return {
      phase: "active",
      percent: 15,
      label: gt`Starting agent…`,
    };
  }

  const latestRun = thread.runs[thread.runs.length - 1];
  if (!latestRun) {
    return {
      phase: "active",
      percent: 15,
      label: gt`Starting agent…`,
    };
  }

  if (latestRun.status === "completed") {
    return {
      phase: "completed",
      percent: 100,
      label: gt`App updated!`,
    };
  }

  if (
    latestRun.status === "failed" ||
    latestRun.status === "interrupted" ||
    latestRun.status === "cancelled"
  ) {
    return {
      phase: "failed",
      percent: 100,
      label:
        latestRun.status === "failed" ? gt`Customization hit an error` : gt`Customization stopped`,
    };
  }

  if (
    latestRun.status === "preparing" ||
    latestRun.status === "queued" ||
    latestRun.status === "starting"
  ) {
    return {
      phase: "active",
      percent: 20,
      label: gt`Preparing workspace…`,
    };
  }

  // Inspect turn items from the latest run to estimate progress.
  const runItems = thread.turnItems.filter((item) => item.runId === latestRun.id);
  const serialized = runItems
    .map((item) => {
      if ("toolName" in item && typeof item.toolName === "string") return item.toolName;
      if ("summary" in item && typeof item.summary === "string") return item.summary;
      return "";
    })
    .join(" ");

  const hasCompletedAppEdit = runItems.some(
    (item) =>
      "toolName" in item &&
      (item.toolName === "sandbox_app_edit" || item.toolName === "sandbox_app_rollback") &&
      "status" in item &&
      item.status === "completed",
  );

  if (hasCompletedAppEdit || serialized.includes("sandbox_app_rebuild")) {
    return {
      phase: "active",
      percent: 88,
      label: gt`Rebuilding & reloading app…`,
    };
  }
  if (
    serialized.includes("sandbox_app_edit") ||
    serialized.includes("sandbox_app_rollback") ||
    serialized.includes("edit_file") ||
    serialized.includes("write_file")
  ) {
    return {
      phase: "active",
      percent: 68,
      label: gt`Updating app code…`,
    };
  }
  if (
    serialized.includes("sandbox_app_read") ||
    serialized.includes("sandbox_app_list") ||
    runItems.length > 1
  ) {
    return {
      phase: "active",
      percent: 45,
      label: gt`Inspecting app files…`,
    };
  }

  return {
    phase: "active",
    percent: 32,
    label: gt`Understanding your request…`,
  };
}

export function AppCustomizationOverlay({
  session,
}: {
  readonly session: AppCustomizationSession;
}) {
  const gt = useGT();
  const threadState = useEnvironmentThread(
    session.environmentId as EnvironmentId,
    session.threadId as ThreadId,
  );
  const interruptTurn = useOrchestrationCommand(threadEnvironment.interruptTurn, {
    reportFailure: false,
  });

  const progress = deriveCustomizationProgress(threadState, gt);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- auto-dismisses the completed overlay after a brief confirmation beat and offers one-click undo
  useEffect(() => {
    if (progress.phase !== "completed" || session.dismissedOverlay) return;
    const timer = window.setTimeout(() => {
      dismissAppCustomizationOverlay(session.extensionId);
      toastManager.add({
        type: "success",
        title: gt`${{ app: session.appLabel }} updated`,
        description: session.request,
        actionProps: {
          children: gt`Revert`,
          onClick: () => {
            void rollbackExtensionFromHost(session.extensionId).catch(() => undefined);
          },
        },
      });
    }, 1400);
    return () => window.clearTimeout(timer);
  }, [
    gt,
    progress.phase,
    session.appLabel,
    session.dismissedOverlay,
    session.extensionId,
    session.request,
  ]);

  if (session.dismissedOverlay) {
    return null;
  }

  const handleCancel = () => {
    if (progress.phase === "active") {
      void interruptTurn({
        environmentId: session.environmentId as EnvironmentId,
        input: { threadId: session.threadId as ThreadId },
      });
    }
    dismissAppCustomizationOverlay(session.extensionId);
  };

  // When the right-hand chat side panel is open, keep the mini-app unobstructed
  // and show only a compact bottom-left status pill while active.
  if (session.panelOpen) {
    if (progress.phase !== "active") return null;
    return (
      <div className="pointer-events-none absolute bottom-3 left-3 z-20 flex items-center">
        <div className="pointer-events-auto flex items-center gap-2 rounded-full border border-border/80 bg-background/90 px-3 py-1.5 text-xs shadow-sm backdrop-blur-md">
          <BotIcon className="size-3.5 text-primary" />
          <span role="status" aria-live="polite" className="font-medium text-foreground">
            {progress.label}
          </span>
          <span className="tabular-nums text-muted-foreground">{progress.percent}%</span>
        </div>
      </div>
    );
  }

  return (
    <div
      data-sandbox-customization-overlay=""
      className="absolute inset-0 z-10 flex items-center justify-center bg-background/55 p-6 backdrop-blur-md"
    >
      {/* Subtle static skeleton layout behind the progress card */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-6 flex flex-col gap-4 opacity-25"
      >
        <div className="h-8 w-56 rounded-lg bg-muted/80" />
        <div className="grid flex-1 grid-cols-3 gap-4">
          <div className="col-span-2 flex flex-col gap-3 rounded-xl border border-border/40 bg-muted/40 p-4">
            <div className="h-5 w-2/3 rounded-md bg-muted/80" />
            <div className="h-4 w-full rounded-md bg-muted/60" />
            <div className="h-4 w-5/6 rounded-md bg-muted/60" />
            <div className="mt-4 h-28 w-full rounded-lg bg-muted/50" />
          </div>
          <div className="flex flex-col gap-3 rounded-xl border border-border/40 bg-muted/40 p-4">
            <div className="h-5 w-1/2 rounded-md bg-muted/80" />
            <div className="h-16 w-full rounded-lg bg-muted/60" />
            <div className="h-16 w-full rounded-lg bg-muted/50" />
          </div>
        </div>
      </div>

      {/* Centered live progress card */}
      <div className="relative z-10 flex w-full max-w-md flex-col gap-3 rounded-xl border border-border bg-popover/95 p-4 shadow-lg backdrop-blur-md">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 flex-1 items-start gap-2">
            {progress.phase === "completed" ? (
              <CheckCircle2Icon className="mt-0.5 size-4 shrink-0 text-primary" />
            ) : progress.phase === "failed" ? (
              <AlertCircleIcon className="mt-0.5 size-4 shrink-0 text-destructive" />
            ) : (
              <BotIcon className="mt-0.5 size-4 shrink-0 text-primary" />
            )}
            <div className="min-w-0">
              <div className="text-xs font-medium text-foreground">
                {gt`Customizing ${{ app: session.appLabel }}`}
              </div>
              <p className="line-clamp-3 wrap-anywhere text-2xs text-muted-foreground">
                {session.request}
              </p>
            </div>
          </div>
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            aria-label={gt`Dismiss`}
            onClick={() => dismissAppCustomizationOverlay(session.extensionId)}
          >
            <XIcon className="size-3.5" />
          </Button>
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-2xs">
            <span role="status" aria-live="polite" className="font-medium text-foreground">
              {progress.label}
            </span>
            <span className="tabular-nums text-muted-foreground">{progress.percent}%</span>
          </div>
          <div
            role="progressbar"
            aria-label={gt`Customization progress`}
            aria-valuetext={`${progress.label} (${progress.percent}%)`}
            aria-valuenow={progress.percent}
            aria-valuemin={0}
            aria-valuemax={100}
            className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
          >
            <div
              className={`h-full w-full origin-left rounded-full transition-transform duration-300 ease-out motion-reduce:transition-none ${
                progress.phase === "failed" ? "bg-destructive" : "bg-primary"
              }`}
              style={{ transform: `scaleX(${progress.percent / 100})` }}
            />
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 pt-0.5">
          <Button
            type="button"
            size="xs"
            variant="outline"
            onClick={() => setAppCustomizationPanelOpen(session.extensionId, true)}
          >
            <MessageSquareIcon className="size-3" />
            <T>View in chat</T>
          </Button>
          {progress.phase === "active" ? (
            <Button type="button" size="xs" variant="ghost" onClick={handleCancel}>
              <T>Cancel</T>
            </Button>
          ) : (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              onClick={() => dismissAppCustomizationOverlay(session.extensionId)}
            >
              <T>Dismiss</T>
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
