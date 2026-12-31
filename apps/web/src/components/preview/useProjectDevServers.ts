import {
  mergeProjectDevServers,
  type MergedProjectDevServer,
  type OtherLocalPort,
} from "@t3tools/client-runtime/preview/dev-servers";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { useEffect, useRef, useState } from "react";

import { resolveDiscoveredServerUrl } from "~/browser/browserTargetResolver";
import { useDiscoveredPortsState } from "~/portDiscoveryState";
import {
  listDevServers,
  startDevServer,
  stopDevServer,
  type DevServerEntrySnapshot,
} from "~/preview/devServersClient";
import { useProjects } from "~/state/entities";
import { usePrimaryEnvironmentId } from "~/state/environments";

const DEFAULT_POLL_INTERVAL_MS = 10_000;
const WAKE_POLL_INTERVAL_MS = 500;
const WAKE_TIMEOUT_MS = 15_000;

export interface UseProjectDevServersInput {
  readonly environmentId?: EnvironmentId | null | undefined;
  readonly configuredUrls?: ReadonlyArray<string> | undefined;
  readonly enabled?: boolean | undefined;
  readonly pollIntervalMs?: number | undefined;
}

export interface UseProjectDevServersResult {
  readonly projectServers: ReadonlyArray<MergedProjectDevServer>;
  readonly otherPorts: ReadonlyArray<OtherLocalPort>;
  readonly busyProjectId: string | null;
  readonly refresh: () => Promise<ReadonlyArray<DevServerEntrySnapshot>>;
  readonly startAndResolveUrl: (
    server: Pick<MergedProjectDevServer, "projectId" | "workspaceRoot" | "script">,
  ) => Promise<string>;
  readonly stop: (projectId: string) => Promise<void>;
}

function upsertManagedServer(
  list: ReadonlyArray<DevServerEntrySnapshot>,
  next: DevServerEntrySnapshot,
): ReadonlyArray<DevServerEntrySnapshot> {
  const index = list.findIndex((entry) => entry.projectId === next.projectId);
  if (index === -1) return [...list, next];
  return list.map((entry, idx) => (idx === index ? next : entry));
}

export function useProjectDevServers(
  input?: UseProjectDevServersInput,
): UseProjectDevServersResult {
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const environmentId = input?.environmentId ?? primaryEnvironmentId;
  const enabled = input?.enabled ?? true;
  const pollIntervalMs = input?.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;

  const projects = useProjects();
  const scannerState = useDiscoveredPortsState(
    enabled ? environmentId : null,
    input?.configuredUrls,
  );
  const [managedServers, setManagedServers] = useState<ReadonlyArray<DevServerEntrySnapshot>>([]);
  const [busyProjectId, setBusyProjectId] = useState<string | null>(null);
  const mountedRef = useRef(true);

  const refresh = async (): Promise<ReadonlyArray<DevServerEntrySnapshot>> => {
    try {
      const servers = await listDevServers();
      if (mountedRef.current) {
        setManagedServers(servers);
      }
      return servers;
    } catch {
      return [];
    }
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- polls managed dev servers from the local server while preview UI is mounted
  useEffect(() => {
    mountedRef.current = true;
    if (!enabled) {
      return () => {
        mountedRef.current = false;
      };
    }
    let cancelled = false;
    const poll = () => {
      void listDevServers()
        .then((servers) => {
          if (!cancelled && mountedRef.current) {
            setManagedServers(servers);
          }
        })
        .catch(() => {});
    };
    poll();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        poll();
      }
    }, pollIntervalMs);
    return () => {
      cancelled = true;
      mountedRef.current = false;
      window.clearInterval(timer);
    };
  }, [enabled, pollIntervalMs]);

  const startAndResolveUrl = async (
    server: Pick<MergedProjectDevServer, "projectId" | "workspaceRoot" | "script">,
  ): Promise<string> => {
    setBusyProjectId(server.projectId);
    try {
      const started = await startDevServer({
        projectId: server.projectId,
        workspaceRoot: server.workspaceRoot,
        ...(server.script ? { preferredScript: server.script } : {}),
      });
      if (mountedRef.current) {
        setManagedServers((prev) => upsertManagedServer(prev, started));
      }
      if (started.status === "ready" && started.url) {
        return started.url;
      }
      if (started.status === "failed") {
        throw new Error(started.error ?? "Dev server failed to start");
      }
      const deadline = Date.now() + WAKE_TIMEOUT_MS;
      while (Date.now() < deadline) {
        await new Promise((resolve) => window.setTimeout(resolve, WAKE_POLL_INTERVAL_MS));
        const latest = await refresh();
        const current = latest.find((entry) => entry.projectId === server.projectId);
        if (!current) continue;
        if (current.status === "ready" && current.url) {
          return current.url;
        }
        if (current.status === "failed") {
          throw new Error(current.error ?? "Dev server failed to start");
        }
        if (current.status === "stopped") {
          throw new Error("Dev server stopped before becoming ready");
        }
      }
      throw new Error("Timed out waiting for dev server to become ready");
    } finally {
      if (mountedRef.current) {
        setBusyProjectId((current) => (current === server.projectId ? null : current));
      }
    }
  };

  const stop = async (projectId: string): Promise<void> => {
    setBusyProjectId(projectId);
    try {
      const updated = await stopDevServer(projectId);
      if (mountedRef.current) {
        if (updated) {
          setManagedServers((prev) => upsertManagedServer(prev, updated));
        } else {
          await refresh();
        }
      }
    } finally {
      if (mountedRef.current) {
        setBusyProjectId((current) => (current === projectId ? null : current));
      }
    }
  };

  const discoveredPorts = scannerState.servers.map((server) => ({
    ...server,
    url: environmentId ? resolveDiscoveredServerUrl(environmentId, server.url) : server.url,
    requestedUrl: server.url,
  }));

  const merged = mergeProjectDevServers({
    projects: projects.map((project) => ({
      id: project.id,
      title: project.title,
      workspaceRoot: project.workspaceRoot,
      archivedAt: project.archivedAt,
    })),
    managedServers,
    discoveredPorts,
    configuredUrls: input?.configuredUrls,
  });

  return {
    projectServers: merged.projectServers,
    otherPorts: merged.otherPorts,
    busyProjectId,
    refresh,
    startAndResolveUrl,
    stop,
  };
}
