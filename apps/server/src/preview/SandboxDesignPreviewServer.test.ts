import * as NodeFSP from "node:fs/promises";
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
});
