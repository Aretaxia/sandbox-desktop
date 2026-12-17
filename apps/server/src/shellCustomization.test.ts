import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Scope from "effect/Scope";

import * as ServerConfig from "./config.ts";
import * as Settings from "./serverSettings.ts";
import * as ShellCustomization from "./shellCustomization.ts";

const withShellCustomization = <A, E>(
  body: Effect.Effect<A, E, ShellCustomization.ShellCustomizationService | Scope.Scope>,
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "t3code-shell-customization-" });

    return yield* body.pipe(
      Effect.provide(
        ShellCustomization.layer.pipe(
          Layer.provideMerge(ServerConfig.layerTest(process.cwd(), baseDir)),
          Layer.provideMerge(Settings.layerTest()),
        ),
      ),
    );
  }).pipe(Effect.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)));

describe("ShellCustomizationService", () => {
  it.effect("reads defaults, saves restore points on customize, and rolls back", () =>
    withShellCustomization(
      Effect.gen(function* () {
        const shell = yield* ShellCustomization.ShellCustomizationService;
        const initial = yield* shell.read();
        expect(initial.current.homeViewMode).toBe("sandbox-home");
        expect(initial.restorePoints).toEqual([]);

        const first = yield* shell.customize({
          homeViewMode: "classic-build",
          shellOverrides: { density: "compact", pinnedItems: ["notepad"] },
          reason: "Compact classic view",
        });
        expect(first.previous.homeViewMode).toBe("sandbox-home");
        expect(first.current.homeViewMode).toBe("classic-build");
        expect(first.current.shellOverrides.density).toBe("compact");
        expect(first.current.shellOverrides.pinnedItems).toEqual(["notepad"]);

        const second = yield* shell.customize({
          homeTarget: { kind: "mini-app", id: "notepad" },
          reason: "Pin notepad as home",
        });
        expect(second.current.homeTarget).toEqual({ kind: "mini-app", id: "notepad" });

        const rolledBackLatest = yield* shell.rollback();
        expect(rolledBackLatest.restoredFromId).toBe(second.restorePointId);
        expect(rolledBackLatest.current.homeTarget).toEqual({ kind: "default" });
        expect(rolledBackLatest.current.homeViewMode).toBe("classic-build");

        const rolledBackFirst = yield* shell.rollback(first.restorePointId);
        expect(rolledBackFirst.restoredFromId).toBe(first.restorePointId);
        expect(rolledBackFirst.current.homeViewMode).toBe("sandbox-home");
        expect(rolledBackFirst.current.shellOverrides.pinnedItems).toEqual([]);
      }),
    ),
  );

  it.effect("fails with ShellRestorePointNotFoundError when history is empty", () =>
    withShellCustomization(
      Effect.gen(function* () {
        const shell = yield* ShellCustomization.ShellCustomizationService;
        const exit = yield* Effect.exit(shell.rollback("missing-id"));
        assert.isTrue(exit._tag === "Failure");
      }),
    ),
  );
});
