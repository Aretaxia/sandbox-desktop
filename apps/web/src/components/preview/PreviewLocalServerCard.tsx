import type { MergedProjectDevServer } from "@t3tools/client-runtime/preview/dev-servers";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { msg, T, useGT, useMessages } from "gt-react";
import { Loader2Icon, PlayIcon, SquareIcon } from "lucide-react";

import { Button } from "~/components/ui/button";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { cn } from "~/lib/utils";
import type { MessageResolver } from "../../i18n/messages";
import { DiscoveryListRow } from "../ui/discovery-list";

import { devServerStatusDotClass, devServerStatusLabel } from "./DevServerSwitcherPopover";
import { PreviewFaviconIcon } from "./PreviewFaviconIcon";
import type { PreviewableServer } from "./useDiscoveredLocalServers";

interface Props {
  threadRef: ScopedThreadRef;
  server: PreviewableServer;
  disabled: boolean;
  onOpen: () => void;
}

export function PreviewLocalServerCard({ threadRef, server, disabled, onOpen }: Props) {
  const m = useMessages();
  const subtitle = describeServer(server, m);
  return (
    <DiscoveryListRow
      onClick={onOpen}
      disabled={disabled}
      icon={<PreviewFaviconIcon threadRef={threadRef} url={server.requestedUrl} />}
      title={subtitle}
      description={`${server.host}:${server.port}`}
    />
  );
}

interface ProjectServerCardProps {
  readonly server: MergedProjectDevServer;
  readonly busy: boolean;
  readonly disabled: boolean;
  readonly onOpen: () => void;
  readonly onStop?: (() => void) | undefined;
}

export function PreviewProjectServerCard({
  server,
  busy,
  disabled,
  onOpen,
  onStop,
}: ProjectServerCardProps) {
  const gt = useGT();
  const m = useMessages();
  const isRunning = server.status === "ready" || server.status === "starting";
  const statusText = devServerStatusLabel(server.status, m);
  const details = [
    statusText,
    server.port ? `:${server.port}` : null,
    server.script ? server.script : null,
  ]
    .filter((part): part is string => part !== null)
    .join(" · ");

  return (
    <div className="group relative flex w-full items-center gap-2 px-3 py-2.5 transition-colors hover:bg-accent/40">
      <button
        type="button"
        onClick={onOpen}
        disabled={disabled || busy}
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-64"
      >
        <span
          className={cn("size-2 shrink-0 rounded-full", devServerStatusDotClass(server.status))}
          aria-hidden
        />
        <div className="flex min-w-0 flex-1 flex-col">
          <span dir="auto" className="truncate text-sm font-medium text-foreground">
            {server.projectTitle}
          </span>
          <span dir="auto" className="truncate text-xs text-muted-foreground">
            {details}
          </span>
          {server.status === "failed" && server.error ? (
            <span dir="auto" className="truncate text-xs text-destructive">
              {server.error}
            </span>
          ) : null}
        </div>
      </button>
      <div className="flex shrink-0 items-center gap-1">
        <Button
          type="button"
          size="xs"
          variant={server.status === "ready" ? "secondary" : "outline"}
          disabled={disabled || busy}
          onClick={onOpen}
        >
          {busy ? (
            <Loader2Icon className="size-3 motion-safe:animate-spin" />
          ) : server.status === "ready" ? (
            <T>Preview</T>
          ) : (
            <>
              <PlayIcon className="size-3" />
              <T>Wake &amp; Preview</T>
            </>
          )}
        </Button>
        {isRunning && onStop ? (
          <SharedTooltipTrigger
            render={
              <Button
                type="button"
                size="icon-xs"
                variant="ghost-muted"
                disabled={busy}
                aria-label={gt`Stop ${{ project: server.projectTitle }}`}
                onClick={onStop}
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
}

function describeServer(server: PreviewableServer, resolve: MessageResolver): string {
  if (server.processName) return server.processName;
  return resolve(msg({ context: "a local server is listening on a port" })`Listening`);
}
