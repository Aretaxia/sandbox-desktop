import * as NodeChildProcess from "node:child_process";
import * as NodeNet from "node:net";

export type ManagedPreviewServerStatus = "idle" | "starting" | "running" | "error" | "no-script";

export interface ManagedPreviewServerSnapshot {
  readonly status: ManagedPreviewServerStatus;
  readonly workspaceRoot: string;
  readonly url: string | null;
  readonly port: number | null;
  readonly command: string | null;
  readonly error: string | null;
}

export interface DetectedDevCommand {
  readonly bin: string;
  readonly args: ReadonlyArray<string>;
  readonly displayCommand: string;
  readonly scriptBody: string;
}

export type PackageManager = "pnpm" | "bun" | "yarn" | "npm";

const ANSI_PATTERN = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*[A-Za-z]`, "g");
const LOCAL_URL_PATTERN =
  /https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):(\d{2,5})(?:\/[^\s"'<>]*)?/i;

export function stripAnsi(value: string): string {
  return value.replace(ANSI_PATTERN, "");
}

export function extractLocalPreviewUrl(outputChunk: string): string | null {
  const clean = stripAnsi(outputChunk);
  const match = LOCAL_URL_PATTERN.exec(clean);
  if (!match?.[0]) return null;
  try {
    const parsed = new URL(match[0]);
    const host =
      parsed.hostname === "[::1]" || parsed.hostname === "127.0.0.1"
        ? "localhost"
        : parsed.hostname;
    return `${parsed.protocol}//${host}:${parsed.port}`;
  } catch {
    return null;
  }
}

export function detectPackageManagerFromFiles(fileNames: ReadonlySet<string>): PackageManager {
  if (fileNames.has("pnpm-lock.yaml")) return "pnpm";
  if (fileNames.has("bun.lock") || fileNames.has("bun.lockb")) return "bun";
  if (fileNames.has("yarn.lock")) return "yarn";
  return "npm";
}

function splitShellWords(command: string): string[] {
  const tokens: string[] = [];
  let current = "";
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < command.length; i += 1) {
    const ch = command[i] ?? "";
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (/\s/.test(ch)) {
      if (current) {
        tokens.push(current);
        current = "";
      }
      continue;
    }
    current += ch;
  }
  if (current) tokens.push(current);
  return tokens;
}

function portFlagsForScript(scriptBody: string, port: number): ReadonlyArray<string> {
  const lower = scriptBody.toLowerCase();
  if (/(?:^|\s)(?:--port(?:=|\s|$)|-p(?:\s|$))/.test(lower)) {
    return [];
  }
  if (/\bnext\b/.test(lower)) {
    return ["-p", String(port)];
  }
  if (/\b(vite|astro|nuxt|react-router|remix|svelte-kit|parcel)\b/.test(lower)) {
    return ["--port", String(port)];
  }
  return [];
}

export function buildDevCommandFromPackageJson(input: {
  readonly packageJsonRaw: string;
  readonly packageManager: PackageManager;
  readonly port: number;
  readonly customCommand?: string | undefined;
}): DetectedDevCommand | null {
  const custom = input.customCommand?.trim();
  if (custom) {
    const parts = splitShellWords(custom);
    const [bin, ...rest] = parts;
    if (!bin) return null;
    const flags = portFlagsForScript(custom, input.port);
    return {
      bin,
      args: [...rest, ...flags],
      displayCommand: custom,
      scriptBody: custom,
    };
  }

  let parsed: { scripts?: Record<string, unknown> } | null = null;
  try {
    parsed = JSON.parse(input.packageJsonRaw) as { scripts?: Record<string, unknown> };
  } catch {
    return null;
  }
  const scripts = parsed?.scripts;
  if (!scripts || typeof scripts !== "object") return null;

  const preferred = ["dev", "start", "preview"] as const;
  let chosenName: string | null = null;
  let chosenBody: string | null = null;
  for (const name of preferred) {
    const candidate = scripts[name];
    if (typeof candidate === "string" && candidate.trim()) {
      chosenName = name;
      chosenBody = candidate.trim();
      break;
    }
  }
  if (!chosenName || !chosenBody) return null;

  const flags = portFlagsForScript(chosenBody, input.port);
  const bin = input.packageManager;
  const baseArgs = bin === "yarn" ? [chosenName] : ["run", chosenName];
  const args =
    flags.length === 0
      ? baseArgs
      : bin === "npm"
        ? [...baseArgs, "--", ...flags]
        : [...baseArgs, ...flags];

  return {
    bin,
    args,
    displayCommand: `${bin} ${baseArgs.join(" ")}`,
    scriptBody: chosenBody,
  };
}

function isTcpPortAvailable(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = NodeNet.createServer();
    server.unref();
    server.once("error", () => resolve(false));
    server.listen({ port, host: "127.0.0.1" }, () => {
      server.close(() => resolve(true));
    });
  });
}

export async function findAvailablePreviewPort(
  reservedPorts: ReadonlySet<number>,
  startPort = 5173,
  endPort = 5299,
): Promise<number> {
  for (let port = startPort; port <= endPort; port += 1) {
    if (reservedPorts.has(port)) continue;
    if (await isTcpPortAvailable(port)) {
      return port;
    }
  }
  return startPort;
}

const PROBE_TIMEOUT_MS = 2500;

async function probeSingleHttpUrl(url: string, signal: AbortSignal): Promise<void> {
  const response = await fetch(url, { method: "GET", signal });
  if (response.status < 100) {
    throw new Error(`Unexpected status ${response.status}`);
  }
}

export async function probeHttpServerReady(url: string): Promise<boolean> {
  const urls = [url];
  try {
    const parsed = new URL(url);
    if (parsed.hostname === "localhost") {
      parsed.hostname = "127.0.0.1";
      urls.push(parsed.toString());
    }
  } catch {
    // keep original url
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  try {
    await Promise.any(urls.map((candidate) => probeSingleHttpUrl(candidate, controller.signal)));
    controller.abort();
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export interface RunningPreviewProcess {
  readonly child: NodeChildProcess.ChildProcess;
  readonly stop: () => void;
}

export function spawnPreviewDevProcess(input: {
  readonly workspaceRoot: string;
  readonly bin: string;
  readonly args: ReadonlyArray<string>;
  readonly port: number;
  readonly platform: string;
  readonly onOutput: (chunk: string) => void;
  readonly onExit: (code: number | null) => void;
}): RunningPreviewProcess {
  const isWindows = input.platform === "win32";
  const child = NodeChildProcess.spawn(input.bin, [...input.args], {
    cwd: input.workspaceRoot,
    env: {
      ...process.env,
      PORT: String(input.port),
      BROWSER: "none",
      FORCE_COLOR: "0",
    },
    detached: !isWindows,
    shell: isWindows,
    stdio: ["ignore", "pipe", "pipe"],
  });

  child.stdout?.on("data", (buf: Buffer) => input.onOutput(buf.toString("utf8")));
  child.stderr?.on("data", (buf: Buffer) => input.onOutput(buf.toString("utf8")));
  child.on("exit", (code) => input.onExit(code));
  child.on("error", (err) => {
    input.onOutput(err.message);
    input.onExit(1);
  });

  const stop = () => {
    if (child.killed || child.exitCode !== null) return;
    if (isWindows && child.pid) {
      try {
        const killer = NodeChildProcess.spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], {
          stdio: "ignore",
          windowsHide: true,
        });
        killer.on("error", () => {});
        killer.unref();
        return;
      } catch {
        // fallback to direct kill
      }
    }
    if (!isWindows && child.pid) {
      try {
        process.kill(-child.pid, "SIGTERM");
        return;
      } catch {
        // fallback to direct kill
      }
    }
    try {
      child.kill("SIGTERM");
    } catch {
      // ignore already exited
    }
  };

  return { child, stop };
}
