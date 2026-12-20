import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

import {
  buildDevServerCommand,
  detectDefaultMaxRunning,
  detectPackageManagerFromFiles,
  makeDevServerManager,
  sanitizeChildEnv,
  selectDevScript,
} from "./DevServerManager.ts";

const testLayer = NodeServices.layer;

describe("DevServerManager helpers", () => {
  it("caps live dev servers to 2 on 8 GB machines and 3 on larger machines", () => {
    expect(detectDefaultMaxRunning(8 * 1024 * 1024 * 1024)).toBe(2);
    expect(detectDefaultMaxRunning(16 * 1024 * 1024 * 1024)).toBe(3);
  });

  it("strips secret env vars and injects dynamic port bindings", () => {
    const env = sanitizeChildEnv(
      {
        PATH: "/usr/bin",
        HOME: "/Users/test",
        OPENAI_API_KEY: "sk-secret",
        DATABASE_URL: "postgres://secret",
      },
      54321,
    );
    expect(env.PATH).toBe("/usr/bin");
    expect(env.HOME).toBe("/Users/test");
    expect(env.PORT).toBe("54321");
    expect(env.HOST).toBe("127.0.0.1");
    expect(env.BROWSER).toBe("none");
    expect(env.OPENAI_API_KEY).toBeUndefined();
    expect(env.DATABASE_URL).toBeUndefined();
  });

  it("selects dev scripts by priority and respects preferredScript", () => {
    const scripts = { start: "node index.js", dev: "vite", custom: "node custom.js" };
    expect(selectDevScript(scripts)).toEqual({ name: "dev", command: "vite" });
    expect(selectDevScript(scripts, "custom")).toEqual({
      name: "custom",
      command: "node custom.js",
    });
    expect(selectDevScript({ test: "vitest" })).toBeNull();
  });

  it("builds framework-specific port flags per package manager", () => {
    expect(buildDevServerCommand("pnpm", "dev", "vite", 4001)).toEqual({
      command: "pnpm",
      args: ["run", "dev", "--port", "4001", "--strictPort", "--host", "127.0.0.1"],
    });
    expect(buildDevServerCommand("npm", "dev", "next dev", 4002)).toEqual({
      command: "npm",
      args: ["run", "dev", "--", "--port", "4002", "--hostname", "127.0.0.1"],
    });
    expect(buildDevServerCommand("bun", "start", "node server.js", 4003)).toEqual({
      command: "bun",
      args: ["run", "start"],
    });
  });

  it("detects package manager from lockfiles", () => {
    expect(detectPackageManagerFromFiles(new Set(["bun.lock"]))).toBe("bun");
    expect(detectPackageManagerFromFiles(new Set(["pnpm-lock.yaml"]))).toBe("pnpm");
    expect(detectPackageManagerFromFiles(new Set(["yarn.lock"]))).toBe("yarn");
    expect(detectPackageManagerFromFiles(new Set())).toBe("npm");
  });
});

describe("DevServerManager lifecycle", () => {
  it.effect("inspects dev-script, static-html, and empty scratch directories", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const devDir = yield* fs.makeTempDirectoryScoped({ prefix: "dsm-dev-" });
        const staticDir = yield* fs.makeTempDirectoryScoped({ prefix: "dsm-static-" });
        const scratchDir = yield* fs.makeTempDirectoryScoped({ prefix: "dsm-scratch-" });

        yield* fs.writeFileString(
          path.join(devDir, "package.json"),
          JSON.stringify({ scripts: { dev: "vite" } }),
        );
        yield* fs.writeFileString(path.join(devDir, "pnpm-lock.yaml"), "");

        yield* fs.makeDirectory(path.join(staticDir, "public"));
        yield* fs.writeFileString(path.join(staticDir, "public", "index.html"), "<h1>Hi</h1>");

        const manager = yield* makeDevServerManager({ startSweepTimer: false });
        const dev = yield* manager.inspectProject(devDir);
        const stat = yield* manager.inspectProject(staticDir);
        const scratch = yield* manager.inspectProject(scratchDir);

        expect(dev.kind).toBe("dev-script");
        expect(dev.packageManager).toBe("pnpm");
        expect(dev.script).toBe("dev");

        expect(stat.kind).toBe("static-html");
        expect(stat.staticDir).toBe(path.join(staticDir, "public"));

        expect(scratch.kind).toBe("none");
      }),
    ).pipe(Effect.provide(testLayer)),
  );

  it.live("allocates isolated ports and sleeps the oldest server when exceeding maxRunning", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const serverScript =
          "const http = require('node:http'); const s = http.createServer((_, r) => { r.writeHead(200); r.end('ok'); }); s.listen(Number(process.env.PORT), '127.0.0.1');";
        const projA = yield* fs.makeTempDirectoryScoped({ prefix: "dsm-a-" });
        const projB = yield* fs.makeTempDirectoryScoped({ prefix: "dsm-b-" });

        for (const dir of [projA, projB]) {
          yield* fs.writeFileString(path.join(dir, "server.js"), serverScript);
          yield* fs.writeFileString(
            path.join(dir, "package.json"),
            JSON.stringify({ scripts: { dev: "node server.js" } }),
          );
        }

        const manager = yield* makeDevServerManager({
          maxRunning: 1,
          startSweepTimer: false,
          readyTimeoutMs: 10_000,
        });
        const a = yield* manager.start({ projectId: "a", workspaceRoot: projA });
        const b = yield* manager.start({ projectId: "b", workspaceRoot: projB });
        const list = yield* manager.list();

        expect(a.status).toBe("ready");
        expect(a.port).toBeGreaterThan(0);
        expect(b.status).toBe("ready");
        expect(b.port).toBeGreaterThan(0);
        expect(b.port).not.toBe(a.port);

        const aAfter = list.find((entry) => entry.projectId === "a");
        const bAfter = list.find((entry) => entry.projectId === "b");
        expect(aAfter?.status).toBe("sleeping");
        expect(aAfter?.pid).toBeNull();
        expect(bAfter?.status).toBe("ready");
      }),
    ).pipe(Effect.provide(testLayer)),
  );
});
