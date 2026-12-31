import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, it } from "@effect/vitest";
import type { ExtensionId } from "@t3tools/contracts/extensions";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Result from "effect/Result";
import * as Scope from "effect/Scope";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";

import * as ServerConfig from "../config.ts";
import { resolveUnpackedEsbuildCandidates } from "./extensionBundler.ts";
import { loadExtensionCatalog } from "./extensionCatalog.ts";
import * as ExtensionManagerService from "./ExtensionManagerService.ts";

const makeHttpClientLayer = (handler: (url: string) => Response) =>
  Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make((request) =>
      Effect.succeed(HttpClientResponse.fromWeb(request, handler(request.url))),
    ),
  );

const withExtensionManager = <A, E>(
  body: Effect.Effect<
    A,
    E,
    | ExtensionManagerService.ExtensionManagerService
    | FileSystem.FileSystem
    | Path.Path
    | Scope.Scope
  >,
  httpHandler: (url: string) => Response = () => new Response("not found", { status: 404 }),
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "t3code-extensions-" });

    return yield* body.pipe(
      Effect.provide(
        ExtensionManagerService.layer.pipe(
          Layer.provideMerge(ServerConfig.layerTest(process.cwd(), baseDir)),
          Layer.provideMerge(makeHttpClientLayer(httpHandler)),
        ),
      ),
    );
  }).pipe(Effect.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)));

describe("ExtensionManagerService", () => {
  it("normalizes GitHub and manifest remote URLs", () => {
    expect(
      ExtensionManagerService.normalizeExtensionRemoteUrl("https://github.com/acme/design-pack"),
    ).toEqual({
      downloadUrl: "https://codeload.github.com/acme/design-pack/tar.gz/HEAD",
      kind: "tarball",
    });
    expect(
      ExtensionManagerService.normalizeExtensionRemoteUrl(
        "https://github.com/acme/templates/tree/main/apps/writing-app",
      ),
    ).toEqual({
      downloadUrl: "https://codeload.github.com/acme/templates/tar.gz/main",
      kind: "tarball",
      subpath: "apps/writing-app",
    });
    expect(
      ExtensionManagerService.normalizeExtensionRemoteUrl(
        "https://example.com/ext/sandbox-extension.json",
      ),
    ).toEqual({
      downloadUrl: "https://example.com/ext/sandbox-extension.json",
      kind: "manifest-json",
    });
  });

  it.effect(
    "installs from a local extension directory, resolves assets safely, toggles, and uninstalls",
    () =>
      withExtensionManager(
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const manager = yield* ExtensionManagerService.ExtensionManagerService;

          expect(manager.isExtensionEnabled("sandbox.design" as ExtensionId)).toBe(false);
          expect(manager.isToolEnabled("t3_theme_read")).toBe(true);

          const extSrc = yield* fs.makeTempDirectoryScoped({ prefix: "ext-src-" });
          yield* fs.makeDirectory(path.join(extSrc, "dist"), { recursive: true });
          yield* fs.writeFileString(
            path.join(extSrc, "sandbox-extension.json"),
            JSON.stringify({
              id: "sandbox.design",
              name: "Design Mode",
              version: "1.0.0",
              description: "External design suite.",
              permissions: ["ui.slots", "mcp.tools"],
              slots: [{ kind: "workspace-mode", id: "design", label: "Design" }],
              mcpTools: ["sandbox_design_status"],
              entry: { ui: "dist/ui.mjs" },
            }),
          );
          yield* fs.writeFileString(
            path.join(extSrc, "dist", "ui.mjs"),
            "export default { id: 'design' };\n",
          );

          const installed = yield* manager.install({ source: { kind: "local", path: extSrc } });
          expect(installed.extension.manifest.id).toBe("sandbox.design");
          expect(installed.extensions).toHaveLength(1);
          expect(manager.isExtensionEnabled("sandbox.design" as ExtensionId)).toBe(true);
          expect(manager.isToolEnabled("sandbox_design_status")).toBe(true);

          const asset = yield* manager.resolveAsset({
            id: "sandbox.design",
            version: "1.0.0",
            relativePath: "dist/ui.mjs",
          });
          expect(asset?.mimeType).toContain("javascript");

          const traversal = yield* manager.resolveAsset({
            id: "sandbox.design",
            version: "1.0.0",
            relativePath: "../../secrets.json",
          });
          expect(traversal).toBeNull();

          yield* manager.setEnabled({ id: "sandbox.design" as ExtensionId, enabled: false });
          expect(manager.isToolEnabled("sandbox_design_status")).toBe(false);
          expect(
            yield* manager.resolveAsset({
              id: "sandbox.design",
              version: "1.0.0",
              relativePath: "dist/ui.mjs",
            }),
          ).toBeNull();

          const uninstalled = yield* manager.uninstall({ id: "sandbox.design" as ExtensionId });
          expect(uninstalled.extensions).toEqual([]);
        }),
      ),
  );

  it.effect("installs from a remote manifest URL and downloads declared entry assets", () =>
    withExtensionManager(
      Effect.gen(function* () {
        const manager = yield* ExtensionManagerService.ExtensionManagerService;
        const result = yield* manager.install({
          source: {
            kind: "url",
            url: "https://extensions.example.com/notepad/sandbox-extension.json",
          },
        });
        expect(result.extension.manifest.id).toBe("community.notepad");
        const resolved = yield* manager.resolveAsset({
          id: "community.notepad",
          version: "0.2.0",
          relativePath: "dist/ui.mjs",
        });
        expect(resolved?.filePath.replaceAll("\\", "/")).toContain("dist/ui.mjs");
      }),
      (url) => {
        if (url === "https://extensions.example.com/notepad/sandbox-extension.json") {
          return Response.json({
            id: "community.notepad",
            name: "Community Notepad",
            version: "0.2.0",
            description: "Quick notes panel.",
            permissions: ["ui.slots"],
            slots: [{ kind: "home-card", id: "notepad", label: "Notepad" }],
            entry: { ui: "dist/ui.mjs", css: "dist/ui.css" },
          });
        }
        if (url === "https://extensions.example.com/notepad/dist/ui.mjs") {
          return new Response("export default { id: 'community.notepad' };", { status: 200 });
        }
        if (url === "https://extensions.example.com/notepad/dist/ui.css") {
          return new Response(".notepad { color: inherit; }", { status: 200 });
        }
        return new Response("not found", { status: 404 });
      },
    ),
  );

  it.effect(
    "compiles source-editable apps on install, edits with snapshots, rolls back, and keeps storage isolated",
    () =>
      withExtensionManager(
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const manager = yield* ExtensionManagerService.ExtensionManagerService;

          const extSrc = yield* fs.makeTempDirectoryScoped({ prefix: "ext-malleable-" });
          yield* fs.makeDirectory(path.join(extSrc, "src"), { recursive: true });
          yield* fs.writeFileString(
            path.join(extSrc, "sandbox-extension.json"),
            JSON.stringify({
              id: "community.writer",
              name: "Writer Studio",
              version: "1.0.0",
              description: "Malleable writing workspace.",
              permissions: ["ui.slots", "storage.local", "agent.context"],
              slots: [{ kind: "workspace-mode", id: "writer", label: "Writer" }],
              entry: { source: "src/ui.tsx", ui: "dist/ui.mjs" },
            }),
          );
          yield* fs.writeFileString(
            path.join(extSrc, "src", "ui.tsx"),
            `import { useState } from "react";
export default {
  id: "community.writer",
  activate() {
    const _v = 1;
    void useState;
  },
};
`,
          );

          const installed = yield* manager.install({ source: { kind: "local", path: extSrc } });
          expect(installed.extension.malleable).toBe(true);
          const compiledAsset = yield* manager.resolveAsset({
            id: "community.writer",
            version: "1.0.0",
            relativePath: "dist/ui.mjs",
          });
          expect(compiledAsset?.filePath.replaceAll("\\", "/")).toContain("dist/ui.mjs");

          yield* manager.setStorage({
            id: "community.writer" as ExtensionId,
            key: "drafts",
            value: [{ title: "Chapter 1" }],
          });

          const edited = yield* manager.editFile({
            id: "community.writer" as ExtensionId,
            relativePath: "src/ui.tsx",
            content: `export default { id: "community.writer", activate() { return () => {}; } };\n`,
            reason: "Simplify activate",
          });
          expect(edited.snapshotId).toBeTruthy();

          const rolledBack = yield* manager.rollback({
            id: "community.writer" as ExtensionId,
          });
          expect(rolledBack.restoredSnapshotId).toBe(edited.snapshotId);
          const restoredSource = yield* manager.readFile({
            id: "community.writer" as ExtensionId,
            relativePath: "src/ui.tsx",
          });
          expect(restoredSource).toContain("const _v = 1");

          const stored = yield* manager.getStorage({
            id: "community.writer" as ExtensionId,
            key: "drafts",
          });
          expect(stored.data).toEqual({ drafts: [{ title: "Chapter 1" }] });
        }),
      ),
  );

  it.effect(
    "fetches remote catalog with ETag caching, resolves local overrides, and enforces approvedPermissions",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const stateDir = yield* fs.makeTempDirectoryScoped({ prefix: "ext-catalog-state-" });
        const repoDir = yield* fs.makeTempDirectoryScoped({ prefix: "ext-catalog-repo-" });
        const appDir = path.join(repoDir, "apps", "demo-app");
        yield* fs.makeDirectory(path.join(appDir, "dist"), { recursive: true });
        yield* fs.writeFileString(
          path.join(appDir, "sandbox-extension.json"),
          JSON.stringify({
            id: "community.demo",
            name: "Demo App",
            version: "0.1.0",
            description: "Demo app",
            permissions: ["ui.slots", "network.fetch"],
            slots: [{ kind: "home-card", id: "demo-card" }],
            entry: { ui: "dist/ui.mjs" },
          }),
        );
        yield* fs.writeFileString(path.join(appDir, "dist", "ui.mjs"), "export default {};\n");
        const catalogPath = path.join(repoDir, "catalog.json");
        const catalogDoc = {
          schemaVersion: 1,
          generatedAt: "2026-12-17T00:00:00.000Z",
          entries: [
            {
              id: "community.demo",
              name: "Demo App",
              description: "Demo app",
              version: "0.1.0",
              tier: "community",
              permissions: ["ui.slots", "network.fetch"],
              source: {
                type: "git",
                repo: "alice/demo",
                commitSha: "0123456789abcdef0123456789abcdef01234567",
                subpath: "apps/demo-app",
              },
            },
          ],
        };
        yield* fs.writeFileString(catalogPath, JSON.stringify(catalogDoc));

        let mode: "ok" | "not-modified" | "offline" = "ok";
        const client = HttpClient.make((request) => {
          if (mode === "offline") {
            return Effect.succeed(
              HttpClientResponse.fromWeb(request, new Response("down", { status: 503 })),
            );
          }
          if (mode === "not-modified") {
            expect(request.headers["if-none-match"]).toBe('W/"v1"');
            return Effect.succeed(
              HttpClientResponse.fromWeb(request, new Response(null, { status: 304 })),
            );
          }
          return Effect.succeed(
            HttpClientResponse.fromWeb(
              request,
              new Response(JSON.stringify(catalogDoc), {
                status: 200,
                headers: { etag: 'W/"v1"' },
              }),
            ),
          );
        });

        const fresh = yield* loadExtensionCatalog({
          fs,
          path,
          httpClient: client,
          stateDir,
          forceRefresh: true,
        });
        expect(fresh.catalogSource).toBe("remote");
        expect(fresh.stale).toBe(false);
        expect(fresh.entries).toHaveLength(1);

        mode = "not-modified";
        const revalidated = yield* loadExtensionCatalog({
          fs,
          path,
          httpClient: client,
          stateDir,
          forceRefresh: true,
        });
        expect(revalidated.catalogSource).toBe("remote");
        expect(revalidated.stale).toBe(false);

        mode = "offline";
        const staleCache = yield* loadExtensionCatalog({
          fs,
          path,
          httpClient: client,
          stateDir,
          forceRefresh: true,
        });
        expect(staleCache.catalogSource).toBe("cache");
        expect(staleCache.stale).toBe(true);

        const localOverride = yield* loadExtensionCatalog({
          fs,
          path,
          httpClient: client,
          stateDir,
          overrideUrl: catalogPath,
        });
        expect(localOverride.catalogSource).toBe("override");
        expect(localOverride.entries[0]?.localPath).toBe(appDir);

        yield* withExtensionManager(
          Effect.gen(function* () {
            const manager = yield* ExtensionManagerService.ExtensionManagerService;
            const mismatch = yield* manager
              .install({
                source: { kind: "local", path: appDir },
                approvedPermissions: ["ui.slots"],
              })
              .pipe(Effect.result);
            expect(Result.isFailure(mismatch)).toBe(true);
            if (Result.isFailure(mismatch)) {
              expect(mismatch.failure.reason).toBe("permission_mismatch");
            }
          }),
        );
      }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect("resolves unpacked esbuild candidates for Windows server.asar and Unix app.asar", () =>
    Effect.gen(function* () {
      const path = yield* Path.Path;
      const winCandidates = resolveUnpackedEsbuildCandidates({
        path,
        platform: "win32",
        arch: "x64",
        resourcesPath: "C:\\Apps\\t3code\\resources",
        modulePath: "C:\\Apps\\t3code\\resources\\server.asar\\apps\\server\\dist\\bin.mjs",
      }).map((candidate) => candidate.replaceAll("\\", "/"));

      expect(winCandidates[0]).toContain(
        "server.asar.unpacked/node_modules/@esbuild/win32-x64/esbuild.exe",
      );

      const macCandidates = resolveUnpackedEsbuildCandidates({
        path,
        platform: "darwin",
        arch: "arm64",
        resourcesPath: "/Applications/T3 Code.app/Contents/Resources",
        modulePath:
          "/Applications/T3 Code.app/Contents/Resources/app.asar/apps/server/dist/bin.mjs",
      }).map((candidate) => candidate.replaceAll("\\", "/"));

      expect(macCandidates).toContain(
        "/Applications/T3 Code.app/Contents/Resources/app.asar.unpacked/node_modules/@esbuild/darwin-arm64/bin/esbuild",
      );
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect(
    "keeps the live extension intact when editFile fails to compile and supports full React shims",
    () =>
      withExtensionManager(
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const manager = yield* ExtensionManagerService.ExtensionManagerService;

          const extSrc = yield* fs.makeTempDirectoryScoped({ prefix: "ext-safe-edit-" });
          yield* fs.makeDirectory(path.join(extSrc, "src"), { recursive: true });
          yield* fs.writeFileString(
            path.join(extSrc, "sandbox-extension.json"),
            JSON.stringify({
              id: "community.safe-edit",
              name: "Safe Edit",
              version: "1.0.0",
              description: "Tests atomic edit-compile-swap and React shims.",
              permissions: ["ui.slots"],
              slots: [{ kind: "workspace-mode", id: "safe-edit", label: "Safe Edit" }],
              entry: { source: "src/ui.tsx", ui: "dist/ui.mjs" },
            }),
          );
          yield* fs.writeFileString(
            path.join(extSrc, "src", "ui.tsx"),
            `import { createContext, memo, useContext, useId, useLayoutEffect, useReducer } from "react";
const Ctx = createContext(0);
export default {
  id: "community.safe-edit",
  activate() {
    void [Ctx, memo, useContext, useId, useLayoutEffect, useReducer];
  },
};
`,
          );

          yield* manager.install({ source: { kind: "local", path: extSrc } });

          const failed = yield* manager
            .editFile({
              id: "community.safe-edit" as ExtensionId,
              relativePath: "src/ui.tsx",
              content: "export default {{{ broken syntax",
              reason: "Broken edit",
            })
            .pipe(Effect.result);

          expect(Result.isFailure(failed)).toBe(true);
          if (Result.isFailure(failed)) {
            expect(failed.failure.reason).toBe("build_failed");
          }

          const currentSource = yield* manager.readFile({
            id: "community.safe-edit" as ExtensionId,
            relativePath: "src/ui.tsx",
          });
          expect(currentSource).toContain("createContext");
          expect(currentSource).not.toContain("broken syntax");

          const snapshots = yield* manager.listSnapshots({
            id: "community.safe-edit" as ExtensionId,
          });
          expect(snapshots).toHaveLength(0);
        }),
      ),
  );

  it.effect(
    "syncs standalone src/ui.css into dist/ui.css on edit without clobbering direct dist edits or bundled CSS",
    () =>
      withExtensionManager(
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const manager = yield* ExtensionManagerService.ExtensionManagerService;

          const standaloneSrc = yield* fs.makeTempDirectoryScoped({ prefix: "ext-css-sync-" });
          yield* fs.makeDirectory(path.join(standaloneSrc, "src"), { recursive: true });
          yield* fs.makeDirectory(path.join(standaloneSrc, "dist"), { recursive: true });
          yield* fs.writeFileString(
            path.join(standaloneSrc, "sandbox-extension.json"),
            JSON.stringify({
              id: "community.css-sync",
              name: "CSS Sync",
              version: "1.0.0",
              description: "Tests standalone CSS syncing.",
              permissions: ["ui.slots"],
              slots: [{ kind: "workspace-mode", id: "css-sync", label: "CSS Sync" }],
              entry: { source: "src/ui.tsx", ui: "dist/ui.mjs", css: "dist/ui.css" },
            }),
          );
          yield* fs.writeFileString(
            path.join(standaloneSrc, "src", "ui.tsx"),
            `export default { id: "community.css-sync", activate() { return () => {}; } };\n`,
          );
          yield* fs.writeFileString(
            path.join(standaloneSrc, "src", "ui.css"),
            ".fw-body { display: flex; }\n",
          );
          yield* fs.writeFileString(
            path.join(standaloneSrc, "dist", "ui.css"),
            ".fw-root { display: flex; }\n",
          );

          yield* manager.install({ source: { kind: "local", path: standaloneSrc } });
          yield* manager.editFile({
            id: "community.css-sync" as ExtensionId,
            relativePath: "src/ui.css",
            content: ".fw-body { display: flex; flex: 1; }\n",
          });
          expect(
            yield* manager.readFile({
              id: "community.css-sync" as ExtensionId,
              relativePath: "dist/ui.css",
            }),
          ).toBe(".fw-body { display: flex; flex: 1; }\n");

          yield* manager.editFile({
            id: "community.css-sync" as ExtensionId,
            relativePath: "dist/ui.css",
            content: ".fw-body { display: block; }\n",
          });
          expect(
            yield* manager.readFile({
              id: "community.css-sync" as ExtensionId,
              relativePath: "dist/ui.css",
            }),
          ).toBe(".fw-body { display: block; }\n");

          const bundledSrc = yield* fs.makeTempDirectoryScoped({ prefix: "ext-css-bundled-" });
          yield* fs.makeDirectory(path.join(bundledSrc, "src"), { recursive: true });
          yield* fs.writeFileString(
            path.join(bundledSrc, "sandbox-extension.json"),
            JSON.stringify({
              id: "community.css-bundled",
              name: "CSS Bundled",
              version: "1.0.0",
              description: "Tests bundled CSS preservation.",
              permissions: ["ui.slots"],
              slots: [{ kind: "workspace-mode", id: "css-bundled", label: "CSS Bundled" }],
              entry: { source: "src/ui.tsx", ui: "dist/ui.mjs", css: "dist/ui.css" },
            }),
          );
          yield* fs.writeFileString(
            path.join(bundledSrc, "src", "ui.tsx"),
            `import "./ui.css";\nexport default { id: "community.css-bundled", activate() { return () => {}; } };\n`,
          );
          yield* fs.writeFileString(
            path.join(bundledSrc, "src", "ui.css"),
            ".bundled {\n  display: flex;\n}\n",
          );

          yield* manager.install({ source: { kind: "local", path: bundledSrc } });
          yield* manager.editFile({
            id: "community.css-bundled" as ExtensionId,
            relativePath: "src/ui.css",
            content: ".bundled {\n  color: red;\n}\n",
          });
          expect(
            yield* manager.readFile({
              id: "community.css-bundled" as ExtensionId,
              relativePath: "dist/ui.css",
            }),
          ).toContain(".bundled{color:red}");
        }),
      ),
  );
});
