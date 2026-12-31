import { describe, expect, it } from "vite-plus/test";

import {
  findProjectServerForUrl,
  mergeProjectDevServers,
  normalizeWorkspacePath,
  type DiscoveredPortInput,
  type ManagedDevServerInput,
  type ProjectDevServerDescriptor,
} from "./devServers.js";

const makePort = (overrides: Partial<DiscoveredPortInput> = {}): DiscoveredPortInput => ({
  host: "localhost",
  port: 5173,
  url: "http://localhost:5173",
  requestedUrl: "http://localhost:5173",
  processName: "vite",
  pid: 1234,
  terminal: null,
  ...overrides,
});

const makeManaged = (overrides: Partial<ManagedDevServerInput> = {}): ManagedDevServerInput => ({
  projectId: "proj-1",
  workspaceRoot: "/workspace/my-app",
  kind: "dev-script",
  status: "ready",
  port: 5173,
  url: "http://127.0.0.1:5173",
  script: "dev",
  error: null,
  ...overrides,
});

describe("normalizeWorkspacePath", () => {
  it("normalizes Windows and POSIX separators and trailing slashes", () => {
    expect(normalizeWorkspacePath("C:\\Users\\Dev\\MyApp\\")).toBe("c:/users/dev/myapp");
    expect(normalizeWorkspacePath("c:/Users/Dev/MyApp")).toBe("c:/users/dev/myapp");
    expect(normalizeWorkspacePath("/home/dev/my-app/")).toBe("/home/dev/my-app");
    expect(normalizeWorkspacePath("/")).toBe("/");
  });
});

describe("mergeProjectDevServers", () => {
  it("matches projects by projectId or normalized Windows/POSIX workspaceRoot and falls back to basename", () => {
    const projects: ProjectDevServerDescriptor[] = [
      { id: "proj-win", title: "Sandbox Web", workspaceRoot: "C:\\Users\\Dev\\sandbox-web\\" },
      { id: "proj-posix", title: "Docs Site", workspaceRoot: "/Users/dev/docs-site" },
    ];

    const result = mergeProjectDevServers({
      projects,
      managedServers: [
        makeManaged({
          projectId: "different-id",
          workspaceRoot: "c:/users/dev/sandbox-web",
          port: 3000,
          url: "http://localhost:3000",
        }),
        makeManaged({
          projectId: "proj-posix",
          workspaceRoot: "/Users/dev/other-path",
          port: 4000,
          url: "http://localhost:4000",
        }),
        makeManaged({
          projectId: "unknown-proj",
          workspaceRoot: "D:\\Projects\\landing-page\\",
          port: 4321,
          url: "http://localhost:4321",
        }),
      ],
      discoveredPorts: [],
    });

    expect(result.projectServers.map((entry) => entry.projectTitle)).toEqual([
      "Docs Site",
      "landing-page",
      "Sandbox Web",
    ]);
  });

  it("deduplicates listening ports already owned by active managed servers and preserves unmatched ports", () => {
    const result = mergeProjectDevServers({
      projects: [{ id: "proj-1", title: "App", workspaceRoot: "/workspace/app" }],
      managedServers: [
        makeManaged({
          projectId: "proj-1",
          workspaceRoot: "/workspace/app",
          status: "ready",
          port: 5173,
          url: "http://127.0.0.1:5173",
        }),
      ],
      discoveredPorts: [
        makePort({
          port: 5173,
          url: "http://127.0.0.1:5173",
          requestedUrl: "http://localhost:5173",
        }),
        makePort({
          port: 8080,
          url: "http://localhost:8080",
          requestedUrl: "http://localhost:8080",
          processName: "python",
        }),
        makePort({
          port: 3000,
          url: "http://localhost:3000",
          requestedUrl: "http://localhost:3000",
          processName: "next",
        }),
      ],
      configuredUrls: ["http://127.0.0.1:8080"],
    });

    expect(result.projectServers).toHaveLength(1);
    expect(result.projectServers[0]?.port).toBe(5173);
    expect(result.otherPorts.map((entry) => ({ port: entry.port, source: entry.source }))).toEqual([
      { port: 8080, source: "configured" },
      { port: 3000, source: "scanner" },
    ]);
  });

  it("sorts project servers by ready -> starting -> sleeping -> failed -> stopped", () => {
    const result = mergeProjectDevServers({
      projects: [],
      managedServers: [
        makeManaged({
          projectId: "p-stopped",
          workspaceRoot: "/a/StoppedApp",
          status: "stopped",
          port: null,
          url: null,
        }),
        makeManaged({
          projectId: "p-failed",
          workspaceRoot: "/a/FailedApp",
          status: "failed",
          port: null,
          url: null,
          error: "exit 1",
        }),
        makeManaged({
          projectId: "p-sleeping",
          workspaceRoot: "/a/SleepApp",
          status: "sleeping",
          port: 3001,
          url: null,
        }),
        makeManaged({
          projectId: "p-starting",
          workspaceRoot: "/a/StartApp",
          status: "starting",
          port: 3002,
          url: null,
        }),
        makeManaged({
          projectId: "p-ready",
          workspaceRoot: "/a/ReadyApp",
          status: "ready",
          port: 3003,
          url: "http://localhost:3003",
        }),
      ],
      discoveredPorts: [],
    });

    expect(result.projectServers.map((entry) => entry.status)).toEqual([
      "ready",
      "starting",
      "sleeping",
      "failed",
      "stopped",
    ]);
  });

  it("finds a matching project server for a loopback preview URL", () => {
    const { projectServers } = mergeProjectDevServers({
      projects: [{ id: "p1", title: "Web", workspaceRoot: "/web" }],
      managedServers: [makeManaged({ projectId: "p1", workspaceRoot: "/web", port: 5173 })],
      discoveredPorts: [],
    });

    expect(
      findProjectServerForUrl(projectServers, "http://127.0.0.1:5173/dashboard")?.projectId,
    ).toBe("p1");
    expect(findProjectServerForUrl(projectServers, "https://example.com")).toBeNull();
  });
});
