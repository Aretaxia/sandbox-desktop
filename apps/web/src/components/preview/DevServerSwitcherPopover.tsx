import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  findProjectServerForUrl,
  type MergedProjectDevServer,
  type ProjectDevServerStatus,
} from "@t3tools/client-runtime/preview/dev-servers";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { msg, T, useGT, useMessages } from "gt-react";
import { Loader2Icon, PlayIcon, RadioTowerIcon, SquareIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { toastManager } from "~/components/ui/toast";
import type { MessageResolver } from "~/i18n/messages";
import { cn } from "~/lib/utils";
import { useProjectDevServers } from "./useProjectDevServers";

interface DevServerSwitcherPopoverProps {
  readonly currentUrl?: string | undefined;
  readonly environmentId?: EnvironmentId | null | undefined;
  readonly configuredUrls?: ReadonlyArray<string> | undefined;
  readonly onOpenUrl: (url: string, title?: string) => void;
  readonly side?: "top" | "bottom" | undefined;
  readonly align?: "start" | "center" | "end" | undefined;
  readonly className?: string | undefined;
}

const STATUS_LABELS = {
  ready: msg({ context: "dev server status" })`Ready`,
  starting: msg({ context: "dev server status" })`Starting`,
  sleeping: msg({ context: "dev server status" })`Sleeping`,
  failed: msg({ context: "dev server status" })`Failed`,
  stopped: msg({ context: "dev server status" })`Stopped`,
} as const;

export function devServerStatusDotClass(status: ProjectDevServerStatus): string {
  switch (status) {
    case "ready":
      return "bg-success";
    case "starting":
      return "bg-warning";
    case "failed":
      return "bg-destructive";
    case "sleeping":
    case "stopped":
      return "bg-muted-foreground/50";
  }
}

export function devServerStatusLabel(
  status: ProjectDevServerStatus,
  resolve: MessageResolver,
): string {
  return resolve(STATUS_LABELS[status]);
}

export function DevServerSwitcherPopover({
  currentUrl,
  environmentId,
  configuredUrls,
  onOpenUrl,
  side = "bottom",
  align = "start",
  className,
}: DevServerSwitcherPopoverProps) {
  const gt = useGT();
  const messages = useMessages();
  const [open, setOpen] = useState(false);
  const { projectServers, otherPorts, busyProjectId, refresh, startAndResolveUrl, stop } =
    useProjectDevServers({
      environmentId,
      configuredUrls,
    });

  if (projectServers.length === 0 && otherPorts.length === 0) {
    return null;
  }

  const activeProjectServer = findProjectServerForUrl(projectServers, currentUrl);
  const hasReady =
    projectServers.some((server) => server.status === "ready") || otherPorts.length > 0;
  const hasStarting = projectServers.some((server) => server.status === "starting");
  const triggerDotClass = hasReady
    ? "bg-success"
    : hasStarting
      ? "bg-warning"
      : "bg-muted-foreground/50";

  const handleOpenProjectServer = async (server: MergedProjectDevServer) => {
    if (server.status === "ready" && (server.requestedUrl || server.url)) {
      onOpenUrl(server.requestedUrl ?? server.url!, server.projectTitle);
      setOpen(false);
      return;
    }
    try {
      const url = await startAndResolveUrl(server);
      onOpenUrl(url, server.projectTitle);
      setOpen(false);
    } catch (error) {
      toastManager.add({
        type: "error",
        title: gt`Could not start dev server`,
        description: thrownErrorMessage(error, messages) ?? gt`An error occurred.`,
      });
    }
  };

  const handleStopServer = async (server: MergedProjectDevServer) => {
    try {
      await stop(server.projectId);
    } catch (error) {
      toastManager.add({
        type: "error",
        title: gt`Could not stop dev server`,
        description: thrownErrorMessage(error, messages) ?? gt`An error occurred.`,
      });
    }
  };

  return (
    <Popover
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (nextOpen) {
          void refresh();
        }
      }}
    >
      <SharedTooltipTrigger
        render={
          <PopoverTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size={activeProjectServer?.port ? "xs" : "icon-xs"}
                aria-label={gt`Project dev servers`}
                className={cn("shrink-0 [-webkit-app-region:no-drag]", className)}
              />
            }
          />
        }
        label={gt`Project dev servers`}
        side={side}
        disabled={open}
      >
        <span className={cn("size-1.5 shrink-0 rounded-full", triggerDotClass)} aria-hidden />
        {activeProjectServer?.port ? (
          <span className="font-mono text-2xs">:{activeProjectServer.port}</span>
        ) : (
          <RadioTowerIcon className="size-3.5" />
        )}
      </SharedTooltipTrigger>
      <PopoverPopup side={side} align={align} width="sm" padding="compact" className="w-76">
        <div className="flex flex-col gap-2.5">
          {projectServers.length > 0 ? (
            <div className="flex flex-col gap-1">
              <div className="px-1 text-3xs font-medium uppercase tracking-wider text-muted-foreground">
                <T>Project dev servers</T>
              </div>
              <div className="flex flex-col gap-0.5">
                {projectServers.map((server) => {
                  const isBusy = busyProjectId === server.projectId || server.status === "starting";
                  const isRunning = server.status === "ready" || server.status === "starting";
                  const isCurrent = activeProjectServer?.projectId === server.projectId;
                  return (
                    <div
                      key={server.projectId}
                      className={cn(
                        "flex items-center gap-2 rounded-md px-1.5 py-1.5 transition-colors hover:bg-accent/50",
                        isCurrent && "bg-accent/60",
                      )}
                    >
                      <span
                        className={cn(
                          "size-1.5 shrink-0 rounded-full",
                          devServerStatusDotClass(server.status),
                        )}
                        aria-hidden
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-xs font-medium text-foreground">
                            {server.projectTitle}
                          </span>
                          {server.port ? (
                            <span className="shrink-0 font-mono text-3xs text-muted-foreground">
                              :{server.port}
                            </span>
                          ) : null}
                        </div>
                        <div className="flex items-center gap-1.5 text-3xs text-muted-foreground">
                          <span>{devServerStatusLabel(server.status, messages)}</span>
                          {server.script ? (
                            <span className="truncate font-mono opacity-80">{server.script}</span>
                          ) : null}
                        </div>
                        {server.status === "failed" && server.error ? (
                          <div className="truncate text-3xs text-destructive">{server.error}</div>
                        ) : null}
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <Button
                          type="button"
                          size="xs"
                          variant={server.status === "ready" ? "secondary" : "outline"}
                          disabled={isBusy}
                          onClick={() => void handleOpenProjectServer(server)}
                        >
                          {isBusy ? (
                            <Loader2Icon className="size-3 motion-safe:animate-spin" />
                          ) : server.status === "ready" ? (
                            <T>Preview</T>
                          ) : (
                            <>
                              <PlayIcon className="size-2.5" />
                              <T>Wake</T>
                            </>
                          )}
                        </Button>
                        {isRunning ? (
                          <SharedTooltipTrigger
                            render={
                              <Button
                                type="button"
                                size="icon-xs"
                                variant="ghost-muted"
                                disabled={busyProjectId === server.projectId}
                                aria-label={gt`Stop ${{ project: server.projectTitle }}`}
                                onClick={() => void handleStopServer(server)}
                              />
                            }
                            label={gt`Stop server`}
                          >
                            <SquareIcon className="size-3" />
                          </SharedTooltipTrigger>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}

          {otherPorts.length > 0 ? (
            <div className="flex flex-col gap-1">
              <div className="px-1 text-3xs font-medium uppercase tracking-wider text-muted-foreground">
                <T>Other local ports</T>
              </div>
              <div className="flex flex-col gap-0.5">
                {otherPorts.map((port) => (
                  <button
                    key={`${port.host}:${port.port}`}
                    type="button"
                    onClick={() => {
                      onOpenUrl(port.requestedUrl, port.processName ?? `localhost:${port.port}`);
                      setOpen(false);
                    }}
                    className="flex w-full cursor-pointer items-center gap-2 rounded-md px-1.5 py-1.5 text-left transition-colors hover:bg-accent/50"
                  >
                    <span className="size-1.5 shrink-0 rounded-full bg-success" aria-hidden />
                    <span className="min-w-0 flex-1 truncate text-xs font-medium text-foreground">
                      {port.processName ||
                        messages(
                          msg({ context: "a local server is listening on a port" })`Listening`,
                        )}
                    </span>
                    <span className="shrink-0 font-mono text-2xs text-muted-foreground">
                      {port.host}:{port.port}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </PopoverPopup>
    </Popover>
  );
}
