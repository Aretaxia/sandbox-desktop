export type DevServerStatus = "starting" | "ready" | "sleeping" | "failed" | "stopped";

export type ProjectPreviewKind = "dev-script" | "static-html" | "none";

export interface DevServerEntrySnapshot {
  readonly projectId: string;
  readonly workspaceRoot: string;
  readonly kind: ProjectPreviewKind;
  readonly status: DevServerStatus;
  readonly port: number | null;
  readonly url: string | null;
  readonly script: string | null;
  readonly packageManager: "pnpm" | "bun" | "yarn" | "npm" | null;
  readonly staticDir: string | null;
  readonly pid: number | null;
  readonly startedAt: number | null;
  readonly lastAccessedAt: number;
  readonly error: string | null;
  readonly logs: ReadonlyArray<string>;
}

export interface ProjectPreviewInspection {
  readonly workspaceRoot: string;
  readonly kind: ProjectPreviewKind;
  readonly script: string | null;
  readonly scriptCommand: string | null;
  readonly packageManager: "pnpm" | "bun" | "yarn" | "npm" | null;
  readonly staticDir: string | null;
  readonly reason: string | null;
}

async function postJson<T>(url: string, body: Record<string, unknown>): Promise<T> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    throw new Error(`Dev server request failed (${response.status})`);
  }
  return (await response.json()) as T;
}

export async function listDevServers(): Promise<ReadonlyArray<DevServerEntrySnapshot>> {
  const response = await fetch("/api/preview/dev-servers", { method: "GET" });
  if (!response.ok) return [];
  const data = (await response.json()) as { readonly servers?: DevServerEntrySnapshot[] };
  return data.servers ?? [];
}

export async function inspectProjectPreview(
  workspaceRoot: string,
  preferredScript?: string,
): Promise<ProjectPreviewInspection> {
  const data = await postJson<{ readonly inspection: ProjectPreviewInspection }>(
    "/api/preview/dev-servers/inspect",
    { workspaceRoot, ...(preferredScript ? { preferredScript } : {}) },
  );
  return data.inspection;
}

export async function startDevServer(input: {
  readonly projectId: string;
  readonly workspaceRoot: string;
  readonly preferredScript?: string;
}): Promise<DevServerEntrySnapshot> {
  const data = await postJson<{ readonly server: DevServerEntrySnapshot }>(
    "/api/preview/dev-servers/start",
    input,
  );
  return data.server;
}

export async function stopDevServer(projectId: string): Promise<DevServerEntrySnapshot | null> {
  const data = await postJson<{ readonly server: DevServerEntrySnapshot | null }>(
    "/api/preview/dev-servers/stop",
    { projectId },
  );
  return data.server;
}

export async function stopAllDevServers(): Promise<void> {
  await postJson("/api/preview/dev-servers/stop-all", {});
}

export function touchDevServer(projectId: string): void {
  void postJson("/api/preview/dev-servers/touch", { projectId }).catch(() => {});
}

export function stopDevServerOnTabClose(projectId: string): void {
  void stopDevServer(projectId).catch(() => {});
}
