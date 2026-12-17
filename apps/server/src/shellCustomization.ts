import {
  HomeTarget,
  HomeViewMode,
  type ServerSettings,
  ShellOverrides,
  type ShellOverridesPatch,
  StarterPreset,
  TrimmedNonEmptyString,
} from "@t3tools/contracts";
import * as HostProcess from "@t3tools/shared/HostProcess";
import { writeFileStringAtomically } from "@t3tools/shared/atomicWrite";
import { fromJsonStringPretty } from "@t3tools/shared/schemaJson";
import * as Context from "effect/Context";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";

import * as ServerConfig from "./config.ts";
import * as Settings from "./serverSettings.ts";

const MAX_SHELL_RESTORE_POINTS = 20;

export const ShellStateSnapshot = Schema.Struct({
  homeViewMode: HomeViewMode,
  homeTarget: HomeTarget,
  activeStarterPreset: Schema.NullOr(StarterPreset),
  shellOverrides: ShellOverrides,
});
export type ShellStateSnapshot = typeof ShellStateSnapshot.Type;

export const ShellRestorePoint = Schema.Struct({
  id: TrimmedNonEmptyString,
  createdAt: Schema.String,
  reason: Schema.String,
  state: ShellStateSnapshot,
});
export type ShellRestorePoint = typeof ShellRestorePoint.Type;

const ShellHistoryFile = Schema.Struct({
  snapshots: Schema.Array(ShellRestorePoint),
});

const decodeShellHistoryJson = Schema.decodeUnknownEffect(Schema.fromJsonString(ShellHistoryFile));
const encodeShellHistoryJson = Schema.encodeEffect(fromJsonStringPretty(ShellHistoryFile));

export class ShellCustomizationError extends Schema.TaggedError<ShellCustomizationError>()(
  "ShellCustomizationError",
  {
    operation: Schema.Literals(["read", "customize", "rollback"]),
    detail: Schema.String,
    cause: Schema.optional(Schema.Defect()),
  },
) {
  override get message(): string {
    return `Shell ${this.operation} failed: ${this.detail}`;
  }
}

export class ShellRestorePointNotFoundError extends Schema.TaggedError<ShellRestorePointNotFoundError>()(
  "ShellRestorePointNotFoundError",
  {
    restorePointId: Schema.optional(Schema.String),
  },
) {
  override get message(): string {
    return this.restorePointId === undefined
      ? "No shell restore points are available to roll back to."
      : `Shell restore point "${this.restorePointId}" was not found.`;
  }
}

export interface ShellCustomizeInput {
  readonly homeViewMode?: HomeViewMode | undefined;
  readonly homeTarget?: HomeTarget | undefined;
  readonly activeStarterPreset?: StarterPreset | null | undefined;
  readonly shellOverrides?: ShellOverridesPatch | undefined;
  readonly reason?: string | undefined;
}

const pickShellState = (
  settings: Pick<
    ServerSettings,
    "homeViewMode" | "homeTarget" | "activeStarterPreset" | "shellOverrides"
  >,
): ShellStateSnapshot => ({
  homeViewMode: settings.homeViewMode,
  homeTarget: settings.homeTarget,
  activeStarterPreset: settings.activeStarterPreset,
  shellOverrides: settings.shellOverrides,
});

export class ShellCustomizationService extends Context.Service<
  ShellCustomizationService,
  {
    readonly read: () => Effect.Effect<
      {
        readonly current: ShellStateSnapshot;
        readonly restorePoints: ReadonlyArray<{
          readonly id: string;
          readonly createdAt: string;
          readonly reason: string;
        }>;
      },
      ShellCustomizationError
    >;
    readonly customize: (input: ShellCustomizeInput) => Effect.Effect<
      {
        readonly previous: ShellStateSnapshot;
        readonly current: ShellStateSnapshot;
        readonly restorePointId: string;
      },
      ShellCustomizationError
    >;
    readonly rollback: (restorePointId?: string) => Effect.Effect<
      {
        readonly restoredFromId: string;
        readonly current: ShellStateSnapshot;
      },
      ShellCustomizationError | ShellRestorePointNotFoundError
    >;
  }
>()("t3/shellCustomization/ShellCustomizationService") {}

const make = Effect.gen(function* () {
  const config = yield* ServerConfig.ServerConfig;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const platform = yield* HostProcess.Platform;
  const random = yield* SecureRandom.SecureRandom;
  const serverSettings = yield* Settings.ServerSettingsService;
  const historyPath = path.join(config.stateDir, "shell-history.json");
  const writeSemaphore = yield* Semaphore.make(1);

  const readSnapshots = Effect.fnUntraced(function* () {
    const exists = yield* fs.exists(historyPath).pipe(Effect.orElseSucceed(() => false));
    if (!exists) return [] as ReadonlyArray<ShellRestorePoint>;
    const raw = yield* fs.readFileString(historyPath).pipe(Effect.orElseSucceed(() => ""));
    if (!raw.trim()) return [] as ReadonlyArray<ShellRestorePoint>;
    return yield* decodeShellHistoryJson(raw).pipe(
      Effect.map((file) => file.snapshots),
      Effect.orElseSucceed(() => [] as ReadonlyArray<ShellRestorePoint>),
    );
  });

  const writeSnapshots = Effect.fnUntraced(function* (
    operation: "customize" | "rollback",
    snapshots: ReadonlyArray<ShellRestorePoint>,
  ) {
    const encoded = yield* encodeShellHistoryJson({
      snapshots: snapshots.slice(-MAX_SHELL_RESTORE_POINTS),
    }).pipe(
      Effect.mapError(
        (cause) =>
          new ShellCustomizationError({
            operation,
            detail: "Could not encode shell restore history.",
            cause,
          }),
      ),
    );
    yield* writeFileStringAtomically({
      filePath: historyPath,
      contents: encoded,
    }).pipe(
      Effect.provideService(FileSystem.FileSystem, fs),
      Effect.provideService(Path.Path, path),
      Effect.provideService(HostProcess.Platform, platform),
      Effect.mapError(
        (cause) =>
          new ShellCustomizationError({
            operation,
            detail: "Could not write shell restore history.",
            cause,
          }),
      ),
    );
  });

  const read: ShellCustomizationService["Service"]["read"] = Effect.fn(
    "ShellCustomizationService.read",
  )(function* () {
    const settings = yield* serverSettings.getSettings.pipe(
      Effect.mapError(
        (cause) =>
          new ShellCustomizationError({
            operation: "read",
            detail: "Could not read server settings.",
            cause,
          }),
      ),
    );
    const snapshots = yield* writeSemaphore.withPermits(1)(readSnapshots());
    return {
      current: pickShellState(settings),
      restorePoints: [...snapshots].reverse().map(({ id, createdAt, reason }) => ({
        id,
        createdAt,
        reason,
      })),
    };
  });

  const customize: ShellCustomizationService["Service"]["customize"] = Effect.fn(
    "ShellCustomizationService.customize",
  )(function* (input) {
    if (
      input.homeViewMode === undefined &&
      input.homeTarget === undefined &&
      input.activeStarterPreset === undefined &&
      input.shellOverrides === undefined
    ) {
      return yield* new ShellCustomizationError({
        operation: "customize",
        detail:
          "Provide at least one field (`homeViewMode`, `homeTarget`, `activeStarterPreset`, or `shellOverrides`).",
      });
    }

    return yield* writeSemaphore.withPermits(1)(
      Effect.gen(function* () {
        const beforeSettings = yield* serverSettings.getSettings.pipe(
          Effect.mapError(
            (cause) =>
              new ShellCustomizationError({
                operation: "customize",
                detail: "Could not read current shell settings.",
                cause,
              }),
          ),
        );
        const previous = pickShellState(beforeSettings);
        const restorePointId = TrimmedNonEmptyString.make(
          yield* random.uuidV4().pipe(Effect.orDie),
        );
        const now = yield* DateTime.now;
        const snapshot: ShellRestorePoint = {
          id: restorePointId,
          createdAt: DateTime.formatIso(now),
          reason: input.reason?.trim() || "Shell customization",
          state: previous,
        };
        const existing = yield* readSnapshots();

        const updatedSettings = yield* serverSettings
          .updateSettings({
            ...(input.homeViewMode === undefined ? {} : { homeViewMode: input.homeViewMode }),
            ...(input.homeTarget === undefined ? {} : { homeTarget: input.homeTarget }),
            ...(input.activeStarterPreset === undefined
              ? {}
              : { activeStarterPreset: input.activeStarterPreset }),
            ...(input.shellOverrides === undefined ? {} : { shellOverrides: input.shellOverrides }),
          })
          .pipe(
            Effect.mapError(
              (cause) =>
                new ShellCustomizationError({
                  operation: "customize",
                  detail: cause.message,
                  cause,
                }),
            ),
          );

        yield* writeSnapshots("customize", [...existing, snapshot]);
        return {
          previous,
          current: pickShellState(updatedSettings),
          restorePointId,
        };
      }),
    );
  });

  const rollback: ShellCustomizationService["Service"]["rollback"] = Effect.fn(
    "ShellCustomizationService.rollback",
  )(function* (restorePointId) {
    return yield* writeSemaphore.withPermits(1)(
      Effect.gen(function* () {
        const snapshots = yield* readSnapshots();
        const targetIndex =
          restorePointId === undefined
            ? snapshots.length - 1
            : snapshots.findIndex((entry) => entry.id === restorePointId);
        const target = targetIndex >= 0 ? snapshots[targetIndex] : undefined;
        if (target === undefined) {
          return yield* new ShellRestorePointNotFoundError(
            restorePointId === undefined ? {} : { restorePointId },
          );
        }

        const updatedSettings = yield* serverSettings
          .updateSettings({
            homeViewMode: target.state.homeViewMode,
            homeTarget: target.state.homeTarget,
            activeStarterPreset: target.state.activeStarterPreset,
            shellOverrides: target.state.shellOverrides,
          })
          .pipe(
            Effect.mapError(
              (cause) =>
                new ShellCustomizationError({
                  operation: "rollback",
                  detail: cause.message,
                  cause,
                }),
            ),
          );

        yield* writeSnapshots("rollback", snapshots.slice(0, targetIndex));
        return {
          restoredFromId: target.id,
          current: pickShellState(updatedSettings),
        };
      }),
    );
  });

  return ShellCustomizationService.of({
    read,
    customize,
    rollback,
  });
});

export const layer = Layer.effect(ShellCustomizationService, make);
