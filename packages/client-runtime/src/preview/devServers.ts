import type { DiscoveredLocalServer } from "@t3tools/contracts/preview";
import { isLoopbackHost } from "@t3tools/shared/preview";

export type ProjectDevServerStatus = "starting" | "ready" | "sleeping" | "failed" | "stopped";

export type ProjectDevServerKind = "dev-script" | "static-html" | "none";

export interface ProjectDevServerDescriptor {
  readonly id: string;
  readonly title: string;
  readonly workspaceRoot: string;
  readonly archivedAt?: string | null | undefined;
}

export interface ManagedDevServerInput {
  readonly projectId: string;
  readonly workspaceRoot: string;
  readonly kind: ProjectDevServerKind;
  readonly status: ProjectDevServerStatus;
  readonly port: number | null;
  readonly url: string | null;
  readonly script: string | null;
  readonly error: string | null;
}

export interface DiscoveredPortInput extends DiscoveredLocalServer {
  readonly requestedUrl: string;
}

export interface MergedProjectDevServer {
  readonly projectId: string;
  readonly projectTitle: string;
  readonly workspaceRoot: string;
  readonly kind: ProjectDevServerKind;
  readonly status: ProjectDevServerStatus;
  readonly port: number | null;
  readonly url: string | null;
  readonly requestedUrl: string | null;
  readonly script: string | null;
  readonly error: string | null;
  readonly source: "managed" | "configured";
}

export interface OtherLocalPort extends DiscoveredLocalServer {
  readonly requestedUrl: string;
  readonly source: "configured" | "scanner";
}

export interface MergeProjectDevServersInput {
  readonly projects: ReadonlyArray<ProjectDevServerDescriptor>;
  readonly managedServers: ReadonlyArray<ManagedDevServerInput>;
  readonly discoveredPorts: ReadonlyArray<DiscoveredPortInput>;
  readonly configuredUrls?: ReadonlyArray<string> | undefined;
}

export interface MergedProjectDevServersResult {
  readonly projectServers: ReadonlyArray<MergedProjectDevServer>;
  readonly otherPorts: ReadonlyArray<OtherLocalPort>;
}

const STATUS_RANK: Record<ProjectDevServerStatus, number> = {
  ready: 0,
  starting: 1,
  sleeping: 2,
  failed: 3,
  stopped: 4,
};

export function normalizeWorkspacePath(raw: string): string {
  const slashes = raw.trim().replaceAll("\\", "/");
  if (!slashes) return "";
  const stripped =
    slashes === "/" || /^[A-Za-z]:\/+$/.test(slashes)
      ? slashes.replace(/\/+$/, "/")
      : slashes.replace(/\/+$/, "");
  return /^[A-Za-z]:\//.test(stripped) ? stripped.toLowerCase() : stripped;
}

function workspaceBasename(raw: string): string {
  const normalized = raw.trim().replaceAll("\\", "/").replace(/\/+$/, "");
  if (!normalized) return raw;
  const lastSlash = normalized.lastIndexOf("/");
  return lastSlash >= 0 ? normalized.slice(lastSlash + 1) || normalized : normalized;
}

function parseLoopbackUrl(raw: string | null | undefined): {
  readonly host: string;
  readonly port: number;
  readonly url: string;
} | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    if (!isLoopbackHost(parsed.hostname)) return null;
    const port = parsed.port
      ? Number.parseInt(parsed.port, 10)
      : parsed.protocol === "http:"
        ? 80
        : 443;
    if (!Number.isFinite(port) || port <= 0) return null;
    return { host: parsed.hostname, port, url: parsed.href };
  } catch {
    return null;
  }
}

export function findProjectServerForUrl(
  projectServers: ReadonlyArray<MergedProjectDevServer>,
  rawUrl: string | null | undefined,
): MergedProjectDevServer | null {
  const parsed = parseLoopbackUrl(rawUrl);
  if (!parsed) return null;
  return projectServers.find((server) => server.port === parsed.port) ?? null;
}

export function mergeProjectDevServers(
  input: MergeProjectDevServersInput,
): MergedProjectDevServersResult {
  const projectById = new Map<string, ProjectDevServerDescriptor>();
  const projectByRoot = new Map<string, ProjectDevServerDescriptor>();

  for (const project of input.projects) {
    if (!projectById.has(project.id)) {
      projectById.set(project.id, project);
    }
    const normalizedRoot = normalizeWorkspacePath(project.workspaceRoot);
    if (!normalizedRoot) continue;
    const existing = projectByRoot.get(normalizedRoot);
    if (!existing || (existing.archivedAt && !project.archivedAt)) {
      projectByRoot.set(normalizedRoot, project);
    }
  }

  const discoveredByPort = new Map<number, DiscoveredPortInput>();
  for (const discovered of input.discoveredPorts) {
    if (!discoveredByPort.has(discovered.port)) {
      discoveredByPort.set(discovered.port, discovered);
    }
  }

  const configuredByPort = new Map<
    number,
    { readonly host: string; readonly port: number; readonly url: string }
  >();
  for (const rawUrl of input.configuredUrls ?? []) {
    const parsed = parseLoopbackUrl(rawUrl);
    if (parsed && !configuredByPort.has(parsed.port)) {
      configuredByPort.set(parsed.port, parsed);
    }
  }

  const dedupedManaged = new Map<string, MergedProjectDevServer>();
  const claimedPorts = new Set<number>();

  for (const server of input.managedServers) {
    const normalizedRoot = normalizeWorkspacePath(server.workspaceRoot);
    const matchedProject =
      projectById.get(server.projectId) ??
      (normalizedRoot ? projectByRoot.get(normalizedRoot) : undefined);
    const projectTitle =
      matchedProject?.title.trim() || workspaceBasename(server.workspaceRoot) || server.projectId;
    const resolvedPort = server.port ?? parseLoopbackUrl(server.url)?.port ?? null;
    const livePort = resolvedPort !== null ? discoveredByPort.get(resolvedPort) : undefined;
    const requestedUrl = server.url ?? livePort?.requestedUrl ?? null;
    const resolvedUrl = livePort?.url ?? server.url ?? null;

    const entry: MergedProjectDevServer = {
      projectId: server.projectId,
      projectTitle,
      workspaceRoot: server.workspaceRoot,
      kind: server.kind,
      status: server.status,
      port: resolvedPort,
      url: resolvedUrl,
      requestedUrl,
      script: server.script,
      error: server.error,
      source: "managed",
    };

    const dedupeKey = server.projectId || normalizedRoot;
    const existing = dedupedManaged.get(dedupeKey);
    if (!existing || STATUS_RANK[entry.status] < STATUS_RANK[existing.status]) {
      dedupedManaged.set(dedupeKey, entry);
    }
  }

  const projectServers = [...dedupedManaged.values()].sort((a, b) => {
    const rankDiff = STATUS_RANK[a.status] - STATUS_RANK[b.status];
    if (rankDiff !== 0) return rankDiff;
    const titleDiff = a.projectTitle.localeCompare(b.projectTitle, undefined, {
      sensitivity: "base",
    });
    if (titleDiff !== 0) return titleDiff;
    return (a.port ?? Number.MAX_SAFE_INTEGER) - (b.port ?? Number.MAX_SAFE_INTEGER);
  });

  for (const server of projectServers) {
    if (server.port !== null && (server.status === "ready" || server.status === "starting")) {
      claimedPorts.add(server.port);
    }
  }

  const seenOtherPorts = new Set<number>();
  const otherPorts: OtherLocalPort[] = [];
  for (const discovered of input.discoveredPorts) {
    if (claimedPorts.has(discovered.port) || seenOtherPorts.has(discovered.port)) {
      continue;
    }
    seenOtherPorts.add(discovered.port);
    const configured = configuredByPort.get(discovered.port);
    otherPorts.push({
      ...discovered,
      source: configured ? "configured" : "scanner",
    });
  }

  otherPorts.sort((a, b) => {
    if (a.source !== b.source) {
      return a.source === "configured" ? -1 : 1;
    }
    return a.port - b.port;
  });

  return { projectServers, otherPorts };
}
