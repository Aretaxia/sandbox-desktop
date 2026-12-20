import { T, useGT } from "gt-react";
import { SquareIcon } from "lucide-react";
import { useEffect, useEffectEvent, useState } from "react";

import {
  type DevServerEntrySnapshot,
  listDevServers,
  stopAllDevServers,
  stopDevServer,
} from "../preview/devServersClient";
import { Button } from "./ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "./ui/popover";

const POLL_INTERVAL_MS = 10_000;

function basename(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts.at(-1) ?? path;
}

export function DevServersStatusPill() {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const [servers, setServers] = useState<ReadonlyArray<DevServerEntrySnapshot>>([]);
  const [busyId, setBusyId] = useState<string | null>(null);

  const pollServers = useEffectEvent(async () => {
    try {
      const next = await listDevServers();
      setServers(next);
    } catch {
      // Ignore transient poll errors while server restarts.
    }
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- polls the server dev-server registry while mounted
  useEffect(() => {
    const initial = window.setTimeout(() => {
      void pollServers();
    }, 0);
    const timer = window.setInterval(() => {
      void pollServers();
    }, POLL_INTERVAL_MS);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(timer);
    };
  }, []);

  const running = servers.filter(
    (entry) =>
      entry.kind === "dev-script" && (entry.status === "ready" || entry.status === "starting"),
  );
  const sleeping = servers.filter(
    (entry) => entry.kind === "dev-script" && entry.status === "sleeping",
  );

  if (running.length === 0 && sleeping.length === 0) {
    return null;
  }

  const refresh = async () => {
    try {
      const next = await listDevServers();
      setServers(next);
    } catch {
      // Ignore transient refresh errors.
    }
  };

  const handleStopOne = async (projectId: string) => {
    setBusyId(projectId);
    try {
      await stopDevServer(projectId);
      await refresh();
    } finally {
      setBusyId(null);
    }
  };

  const handleStopAll = async () => {
    setBusyId("__all__");
    try {
      await stopAllDevServers();
      await refresh();
      setOpen(false);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            type="button"
            size="xs"
            variant="ghost-muted"
            aria-label={gt`Live preview servers`}
          />
        }
      >
        <span
          className={
            running.length > 0
              ? "size-1.5 rounded-full bg-success"
              : "size-1.5 rounded-full bg-muted-foreground/50"
          }
        />
        <span>
          {running.length > 0 ? gt`${running.length} live` : gt`${sleeping.length} sleeping`}
        </span>
      </PopoverTrigger>
      <PopoverPopup align="end" className="w-72">
        <div className="mb-1.5 flex items-center justify-between px-1">
          <span className="text-xs font-medium text-foreground">
            <T>Preview servers</T>
          </span>
          {running.length > 1 ? (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              disabled={busyId !== null}
              onClick={() => {
                void handleStopAll();
              }}
            >
              <T>Stop all</T>
            </Button>
          ) : null}
        </div>
        <div className="flex flex-col gap-1">
          {[...running, ...sleeping].map((entry) => {
            const isActive = entry.status === "ready" || entry.status === "starting";
            const name = basename(entry.workspaceRoot);
            return (
              <div
                key={entry.projectId}
                className="flex items-center justify-between gap-2 rounded-md border border-border/60 bg-muted/30 px-2 py-1.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs font-medium text-foreground">{name}</div>
                  <div className="text-2xs text-muted-foreground">
                    {isActive
                      ? `${entry.status}${entry.port ? ` · :${entry.port}` : ""}`
                      : gt`Sleeping (RAM freed)`}
                  </div>
                </div>
                {isActive ? (
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    disabled={busyId !== null}
                    aria-label={gt`Stop ${{ name }}`}
                    onClick={() => {
                      void handleStopOne(entry.projectId);
                    }}
                  >
                    <SquareIcon className="size-3" />
                    <T>Stop</T>
                  </Button>
                ) : null}
              </div>
            );
          })}
        </div>
      </PopoverPopup>
    </Popover>
  );
}
