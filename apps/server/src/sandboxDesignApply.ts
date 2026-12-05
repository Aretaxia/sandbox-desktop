import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import { stylePatch, type LiveChange } from "@sandbox/design/live-edit/class-patch";
import { literalText } from "@sandbox/design/live-edit/literal-text";
import { moveNode, type Place } from "@sandbox/design/live-edit/move-node";
import type { FileChange, ReadFile } from "@sandbox/design/live-edit/files";

const ALLOWED_SOURCE_EXTENSIONS = new Set([
  ".tsx",
  ".ts",
  ".jsx",
  ".js",
  ".mjs",
  ".cjs",
  ".html",
  ".svelte",
  ".vue",
  ".astro",
  ".css",
  ".scss",
  ".mdx",
]);

export class SandboxDesignApplyError extends Schema.TaggedError<SandboxDesignApplyError>()(
  "SandboxDesignApplyError",
  {
    message: Schema.String,
    cause: Schema.optional(Schema.Defect()),
  },
) {}

const LiveAtSchema = Schema.Struct({
  file: Schema.String,
  line: Schema.Number,
  col: Schema.Number,
});

export const SandboxDesignApplyRequestSchema = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("style"),
    workspaceRoot: Schema.String,
    at: LiveAtSchema,
    change: Schema.Struct({
      prop: Schema.String,
      family: Schema.optional(Schema.String),
      value: Schema.String,
      side: Schema.optional(Schema.String),
      was: Schema.optional(Schema.String),
      viewport: Schema.optional(Schema.Number),
      state: Schema.optional(Schema.String),
      variant: Schema.optional(Schema.String),
    }),
  }),
  Schema.Struct({
    kind: Schema.Literal("text"),
    workspaceRoot: Schema.String,
    at: LiveAtSchema,
    value: Schema.String,
    was: Schema.optional(Schema.String),
    instance: Schema.optional(Schema.Number),
  }),
  Schema.Struct({
    kind: Schema.Literal("move"),
    workspaceRoot: Schema.String,
    from: LiveAtSchema,
    to: LiveAtSchema,
    place: Schema.Literals(["before", "after", "inside"]),
  }),
]);

export type SandboxDesignApplyRequest = typeof SandboxDesignApplyRequestSchema.Type;

export type SandboxDesignApplyResponse =
  | { readonly ok: true; readonly written: ReadonlyArray<string> }
  | { readonly ok: false; readonly reason: string };

function isWithinRoot(pathSvc: Path.Path, realRoot: string, realCandidate: string): boolean {
  const normRoot = process.platform === "win32" ? realRoot.toLowerCase() : realRoot;
  const normCandidate = process.platform === "win32" ? realCandidate.toLowerCase() : realCandidate;
  const rootPrefix = normRoot.endsWith(pathSvc.sep) ? normRoot : `${normRoot}${pathSvc.sep}`;
  return normCandidate === normRoot || normCandidate.startsWith(rootPrefix);
}

const resolveWorkspaceRoot = Effect.fnUntraced(function* (workspaceRoot: string) {
  const fs = yield* FileSystem.FileSystem;
  const pathSvc = yield* Path.Path;
  if (!workspaceRoot || workspaceRoot.includes("\0") || !pathSvc.isAbsolute(workspaceRoot)) {
    return yield* new SandboxDesignApplyError({ message: "Invalid workspaceRoot" });
  }
  const info = yield* fs.stat(workspaceRoot).pipe(
    Effect.mapError(
      (cause) => new SandboxDesignApplyError({ message: "workspaceRoot not found", cause }),
    ),
  );
  if (info.type !== "Directory") {
    return yield* new SandboxDesignApplyError({ message: "workspaceRoot is not a directory" });
  }
  return yield* fs.realPath(workspaceRoot).pipe(
    Effect.mapError(
      (cause) =>
        new SandboxDesignApplyError({ message: "Could not resolve workspaceRoot", cause }),
    ),
  );
});

const resolveContainedSourceFile = Effect.fnUntraced(function* (realRoot: string, file: string) {
  const fs = yield* FileSystem.FileSystem;
  const pathSvc = yield* Path.Path;
  if (!file || file.includes("\0")) {
    return yield* new SandboxDesignApplyError({ message: "Invalid source file path" });
  }
  const candidate = pathSvc.resolve(realRoot, file);
  const ext = pathSvc.extname(candidate).toLowerCase();
  if (!ALLOWED_SOURCE_EXTENSIONS.has(ext)) {
    return yield* new SandboxDesignApplyError({
      message: `Unsupported source file extension: ${ext || "(none)"}`,
    });
  }
  const realCandidate = yield* fs.realPath(candidate).pipe(
    Effect.mapError(
      (cause) => new SandboxDesignApplyError({ message: "Source file not found", cause }),
    ),
  );
  if (!isWithinRoot(pathSvc, realRoot, realCandidate)) {
    return yield* new SandboxDesignApplyError({ message: "Source file escapes workspace root" });
  }
  return realCandidate;
});

const writeChanges = Effect.fnUntraced(function* (
  realRoot: string,
  changes: ReadonlyArray<FileChange>,
) {
  const fs = yield* FileSystem.FileSystem;
  const written: string[] = [];
  for (const change of changes) {
    if (change.encoding === "base64") {
      return yield* new SandboxDesignApplyError({
        message: "Binary file writes are not supported",
      });
    }
    const targetPath = yield* resolveContainedSourceFile(realRoot, change.path);
    yield* fs.writeFileString(targetPath, change.after).pipe(
      Effect.mapError(
        (cause) => new SandboxDesignApplyError({ message: "Failed to write source file", cause }),
      ),
    );
    written.push(targetPath);
  }
  return written;
});

export const applySandboxDesignEdit = Effect.fnUntraced(function* (
  payload: SandboxDesignApplyRequest,
) {
  const fs = yield* FileSystem.FileSystem;
  const pathSvc = yield* Path.Path;
  const realRoot = yield* resolveWorkspaceRoot(payload.workspaceRoot);

  const services = yield* Effect.context<FileSystem.FileSystem | Path.Path>();
  const runWithServices = Effect.runPromiseWith(services);
  const read: ReadFile = (file) =>
    runWithServices(
      Effect.gen(function* () {
        const targetPath = yield* resolveContainedSourceFile(realRoot, file);
        return yield* fs.readFileString(targetPath);
      }),
    );

  if (payload.kind === "style") {
    const result = yield* Effect.tryPromise({
      try: () => stylePatch(read, payload.at, payload.change as LiveChange),
      catch: (cause) =>
        new SandboxDesignApplyError({
          message: cause instanceof Error ? cause.message : String(cause),
          cause,
        }),
    });
    if (result.files.length === 0) {
      return {
        ok: false as const,
        reason: result.skipped[0] ?? "No matching element or style change.",
      };
    }
    const written = yield* writeChanges(realRoot, result.files);
    return { ok: true as const, written };
  }

  if (payload.kind === "text") {
    const result = yield* Effect.tryPromise({
      try: () =>
        literalText(read, payload.at, payload.value, payload.was, payload.instance),
      catch: (cause) =>
        new SandboxDesignApplyError({
          message: cause instanceof Error ? cause.message : String(cause),
          cause,
        }),
    });
    if (!result.ok) {
      return { ok: false as const, reason: result.reason };
    }
    const written = yield* writeChanges(realRoot, result.changes);
    return { ok: true as const, written };
  }

  const result = yield* Effect.tryPromise({
    try: () => moveNode(read, payload.from, payload.to, payload.place as Place),
    catch: (cause) =>
      new SandboxDesignApplyError({
        message: cause instanceof Error ? cause.message : String(cause),
        cause,
      }),
  });
  if (!result.ok) {
    return { ok: false as const, reason: result.reason };
  }
  const written = yield* writeChanges(realRoot, [result.change]);
  return { ok: true as const, written };
});
