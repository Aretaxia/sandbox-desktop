import * as NodeFSP from "node:fs/promises";
import * as NodeHttp from "node:http";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { describe, expect } from "vitest";
import {
  buildDevCommandFromPackageJson,
  detectPackageManagerFromFiles,
  extractLocalPreviewUrl,
  probeHttpServerReady,
} from "./SandboxDesignPreviewServer";
import * as SandboxDesignService from "./SandboxDesignService.ts";

describe("SandboxDesignPreviewServer helpers", () => {
  it("detects package manager lockfiles in priority order", () => {
    expect(detectPackageManagerFromFiles(new Set(["pnpm-lock.yaml", "package-lock.json"]))).toBe(
      "pnpm",
    );
    expect(detectPackageManagerFromFiles(new Set(["bun.lock"]))).toBe("bun");
    expect(detectPackageManagerFromFiles(new Set(["yarn.lock"]))).toBe("yarn");
    expect(detectPackageManagerFromFiles(new Set(["package.json"]))).toBe("npm");
  });

  it("builds a framework-aware dev command with an isolated port", () => {
    const viteCmd = buildDevCommandFromPackageJson({
      packageJsonRaw: JSON.stringify({ scripts: { dev: "vite" } }),
      packageManager: "pnpm",
      port: 5179,
    });
    expect(viteCmd).toEqual({
      bin: "pnpm",
      args: ["run", "dev", "--port", "5179"],
      displayCommand: "pnpm run dev",
      scriptBody: "vite",
    });

    const nextCmd = buildDevCommandFromPackageJson({
      packageJsonRaw: JSON.stringify({ scripts: { dev: "next dev" } }),
      packageManager: "npm",
      port: 5180,
    });
    expect(nextCmd?.args).toEqual(["run", "dev", "--", "-p", "5180"]);

    const strictPortViteCmd = buildDevCommandFromPackageJson({
      packageJsonRaw: JSON.stringify({ scripts: { dev: "vite --port=3000 --strictPort" } }),
      packageManager: "pnpm",
      port: 5173,
    });
    expect(strictPortViteCmd?.args).toEqual(["run", "dev"]);

    const explicitPortViteCmd = buildDevCommandFromPackageJson({
      packageJsonRaw: JSON.stringify({ scripts: { dev: "vite --port 4000" } }),
      packageManager: "pnpm",
      port: 5173,
    });
    expect(explicitPortViteCmd?.args).toEqual(["run", "dev"]);

    const explicitNextCmd = buildDevCommandFromPackageJson({
      packageJsonRaw: JSON.stringify({ scripts: { dev: "next dev -p 4000" } }),
      packageManager: "npm",
      port: 5180,
    });
    expect(explicitNextCmd?.args).toEqual(["run", "dev"]);
  });

  it("extracts localhost preview URLs even when ANSI codes are present", () => {
    const banner = "\u001b[32m  ➜  Local:   \u001b[36mhttp://127.0.0.1:5174/\u001b[0m";
    expect(extractLocalPreviewUrl(banner)).toBe("http://localhost:5174");
  });
});

describe("SandboxDesignService artboards", () => {
  it.effect(
    "creates, lists, reads with live reload, saves, and deletes project and studio artboards",
    () =>
      Effect.gen(function* () {
        const tmpBase = yield* Effect.promise(() =>
          NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "t3-artboards-")),
        );
        const workspaceRoot = NodePath.join(tmpBase, "project");
        const studioDir = NodePath.join(tmpBase, "studio");
        yield* Effect.promise(() => NodeFSP.mkdir(workspaceRoot, { recursive: true }));
        const prevStudioDir = process.env.SANDBOX_STUDIO_DIR;
        process.env.SANDBOX_STUDIO_DIR = studioDir;

        yield* Effect.addFinalizer(() =>
          Effect.promise(async () => {
            if (prevStudioDir === undefined) {
              delete process.env.SANDBOX_STUDIO_DIR;
            } else {
              process.env.SANDBOX_STUDIO_DIR = prevStudioDir;
            }
            await NodeFSP.rm(tmpBase, { recursive: true, force: true });
          }),
        );

        const service = yield* SandboxDesignService.make;

        const projectBoard = yield* service.createArtboard({
          scope: "project",
          workspaceRoot,
          title: "Launch Poster!",
          preset: "4:5",
        });
        expect(projectBoard.scope).toBe("project");
        expect(projectBoard.fileName).toBe("launch-poster.html");
        expect(projectBoard.width).toBe(1080);
        expect(projectBoard.height).toBe(1350);

        const studioBoard = yield* service.createArtboard({
          scope: "studio",
          title: "Personal Note",
          preset: "1:1",
        });
        expect(studioBoard.scope).toBe("studio");
        expect(studioBoard.width).toBe(1080);
        expect(studioBoard.height).toBe(1080);

        const listed = yield* service.listArtboards(workspaceRoot);
        expect(listed.map((b) => b.id)).toEqual(
          expect.arrayContaining([projectBoard.id, studioBoard.id]),
        );

        const readDoc = yield* service.readArtboardDocument({
          scope: "project",
          fileName: projectBoard.fileName,
          workspaceRoot,
        });
        expect(readDoc.servedContent).toContain("data-sandbox-artboard-reload");
        expect(readDoc.content).not.toContain("data-sandbox-artboard-reload");
        expect(readDoc.content).toContain("background: #141416;");

        yield* service.saveArtboardHtml({
          scope: "project",
          fileName: projectBoard.fileName,
          workspaceRoot,
          html: `${readDoc.servedContent}\n<!-- edited -->`,
        });
        const afterSave = yield* service.readArtboardDocument({
          scope: "project",
          fileName: projectBoard.fileName,
          workspaceRoot,
        });
        expect(afterSave.content).toContain("<!-- edited -->");
        expect(afterSave.content).not.toContain("data-sandbox-artboard-reload");

        yield* service.deleteArtboard({
          scope: "project",
          fileName: projectBoard.fileName,
          workspaceRoot,
        });
        const remaining = yield* service.listArtboards(workspaceRoot);
        expect(remaining.some((b) => b.id === projectBoard.id)).toBe(false);
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  it("treats any HTTP status >= 100 (including 500) as a ready preview server", async () => {
    const server = NodeHttp.createServer((_req, res) => {
      res.writeHead(500, { "Content-Type": "text/plain" });
      res.end("SSR Error");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const addr = server.address();
      if (!addr || typeof addr === "string") {
        throw new Error("Expected numeric ephemeral port");
      }
      await expect(probeHttpServerReady(`http://127.0.0.1:${addr.port}/`)).resolves.toBe(true);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
    }
  });

  it.effect("injects fit-scaling at serve time, strips it cleanly, and resizes artboards", () =>
    Effect.gen(function* () {
      const tmpBase = yield* Effect.promise(() =>
        NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "t3-artboards-fit-")),
      );
      const workspaceRoot = NodePath.join(tmpBase, "project");
      const studioDir = NodePath.join(tmpBase, "studio");
      yield* Effect.promise(() => NodeFSP.mkdir(workspaceRoot, { recursive: true }));
      const prevStudioDir = process.env.SANDBOX_STUDIO_DIR;
      process.env.SANDBOX_STUDIO_DIR = studioDir;

      yield* Effect.addFinalizer(() =>
        Effect.promise(async () => {
          if (prevStudioDir === undefined) {
            delete process.env.SANDBOX_STUDIO_DIR;
          } else {
            process.env.SANDBOX_STUDIO_DIR = prevStudioDir;
          }
          await NodeFSP.rm(tmpBase, { recursive: true, force: true });
        }),
      );

      const service = yield* SandboxDesignService.make;
      const ogBoard = yield* service.createArtboard({
        scope: "project",
        workspaceRoot,
        title: "Launch OG",
        preset: "og",
      });
      expect(ogBoard.width).toBe(1200);
      expect(ogBoard.height).toBe(630);

      const doc = yield* service.readArtboardDocument({
        scope: "project",
        fileName: ogBoard.fileName,
        workspaceRoot,
      });
      expect(doc.servedContent).toContain("data-sandbox-artboard-fit");
      expect(doc.content).not.toContain("data-sandbox-artboard-fit");

      const resized = yield* service.resizeArtboard({
        scope: "project",
        fileName: ogBoard.fileName,
        workspaceRoot,
        preset: "1:1",
      });
      expect(resized.width).toBe(1080);
      expect(resized.height).toBe(1080);
      expect(resized.preset).toBe("1:1");
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  it.effect(
    "resolves companion HTML source without flattening, stores data:image sources cleanly in assets/, and lists @ assets",
    () =>
      Effect.gen(function* () {
        const tmpBase = yield* Effect.promise(() =>
          NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "t3-design-resolve-")),
        );
        const workspaceRoot = NodePath.join(tmpBase, "project");
        const studioDir = NodePath.join(tmpBase, "studio");
        yield* Effect.promise(() => NodeFSP.mkdir(workspaceRoot, { recursive: true }));
        const prevStudioDir = process.env.SANDBOX_STUDIO_DIR;
        process.env.SANDBOX_STUDIO_DIR = studioDir;

        yield* Effect.addFinalizer(() =>
          Effect.promise(async () => {
            if (prevStudioDir === undefined) {
              delete process.env.SANDBOX_STUDIO_DIR;
            } else {
              process.env.SANDBOX_STUDIO_DIR = prevStudioDir;
            }
            await NodeFSP.rm(tmpBase, { recursive: true, force: true });
          }),
        );

        const service = yield* SandboxDesignService.make;
        const htmlPath = NodePath.join(workspaceRoot, "hero-card.html");
        const pngPath = NodePath.join(workspaceRoot, "hero-card.preview.png");
        yield* Effect.promise(() =>
          NodeFSP.writeFile(
            htmlPath,
            "<!doctype html><html><head><title>Hero Card</title></head><body><section><h1>Launch Ready</h1></section></body></html>",
          ),
        );

        const resolved = yield* service.resolveHtmlSourceForImage({
          imagePath: pngPath,
          workspaceRoot,
          width: 1200,
          height: 630,
        });
        expect(resolved.matched).toBe(true);
        if (!resolved.matched) return;
        expect(resolved.artboard.title).toBe("Hero Card");
        const importedDoc = yield* service.readArtboardDocument({
          scope: "project",
          fileName: resolved.artboard.fileName,
          workspaceRoot,
        });
        expect(importedDoc.content).toContain("Launch Ready");

        // Second resolution should hit existing artboard cleanly without duplicating.
        const secondResolve = yield* service.resolveHtmlSourceForImage({
          imagePath: pngPath,
          workspaceRoot,
        });
        expect(secondResolve.matched).toBe(true);
        if (secondResolve.matched) {
          expect(secondResolve.artboard.id).toBe(resolved.artboard.id);
        }

        // Non-HTML standalone screenshot returns matched: false and stores data:image/png into assets/.
        const unmatched = yield* service.resolveHtmlSourceForImage({
          imagePath: NodePath.join(workspaceRoot, "random-shot.png"),
          workspaceRoot,
        });
        expect(unmatched.matched).toBe(false);

        const rasterBoard = yield* service.createArtboard({
          scope: "project",
          workspaceRoot,
          title: "Snapshot",
          preset: "custom",
          width: 640,
          height: 480,
          initialImageSrc:
            "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
        });
        const rasterDoc = yield* service.readArtboardDocument({
          scope: "project",
          fileName: rasterBoard.fileName,
          workspaceRoot,
        });
        expect(rasterDoc.content).toContain("/api/sandbox-design/artboard-file/project/assets/");
        expect(rasterDoc.content).not.toContain("data:image/png;base64");

        const assets = yield* service.listDesignAssets(workspaceRoot);
        expect(
          assets.some((a) => a.relativePath === `.sandbox/design/${resolved.artboard.fileName}`),
        ).toBe(true);
        expect(
          assets.some((a) => a.relativePath.startsWith(".sandbox/design/assets/snapshot-source")),
        ).toBe(true);
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );
});
