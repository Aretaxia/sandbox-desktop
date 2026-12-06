import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import {
  openTagEnd,
  stylePatch,
  type LiveAt,
  type LiveChange,
} from "@sandbox/design/live-edit/class-patch";
import { literalText } from "@sandbox/design/live-edit/literal-text";
import { moveNode, reorderSibling, type Place } from "@sandbox/design/live-edit/move-node";
import { styleAttr } from "@sandbox/design/live-edit/style-attr";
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

const LiveTargetSchema = Schema.Struct({
  componentName: Schema.optional(Schema.NullOr(Schema.String)),
  tagName: Schema.String,
  className: Schema.optional(Schema.NullOr(Schema.String)),
  textPreview: Schema.optional(Schema.NullOr(Schema.String)),
  selector: Schema.optional(Schema.NullOr(Schema.String)),
});

export type SandboxDesignTarget = typeof LiveTargetSchema.Type;

export const SandboxDesignApplyRequestSchema = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("style"),
    workspaceRoot: Schema.String,
    at: Schema.optional(LiveAtSchema),
    target: Schema.optional(LiveTargetSchema),
    css: Schema.optional(Schema.Record(Schema.String, Schema.String)),
    change: Schema.optional(
      Schema.Struct({
        prop: Schema.String,
        family: Schema.optional(Schema.String),
        value: Schema.String,
        side: Schema.optional(Schema.String),
        was: Schema.optional(Schema.String),
        viewport: Schema.optional(Schema.Number),
        state: Schema.optional(Schema.String),
        variant: Schema.optional(Schema.String),
      }),
    ),
  }),
  Schema.Struct({
    kind: Schema.Literal("text"),
    workspaceRoot: Schema.String,
    at: Schema.optional(LiveAtSchema),
    target: Schema.optional(LiveTargetSchema),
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
  Schema.Struct({
    kind: Schema.Literal("reorder-sibling"),
    workspaceRoot: Schema.String,
    at: Schema.optional(LiveAtSchema),
    target: Schema.optional(LiveTargetSchema),
    direction: Schema.Literals(["up", "down"]),
  }),
  Schema.Struct({
    kind: Schema.Literal("restore"),
    workspaceRoot: Schema.String,
    files: Schema.Array(
      Schema.Struct({
        path: Schema.String,
        content: Schema.String,
      }),
    ),
  }),
]);

export type SandboxDesignApplyRequest = typeof SandboxDesignApplyRequestSchema.Type;

export interface SandboxDesignFileSnapshot {
  readonly path: string;
  readonly before: string;
  readonly after: string;
}

export type SandboxDesignApplyResponse =
  | {
      readonly ok: true;
      readonly written: ReadonlyArray<string>;
      readonly snapshots: ReadonlyArray<SandboxDesignFileSnapshot>;
      readonly resolvedAt?: LiveAt | undefined;
    }
  | { readonly ok: false; readonly reason: string };

function isWithinRoot(
  pathSvc: Path.Path,
  realRoot: string,
  realCandidate: string,
  platform: string,
): boolean {
  const normRoot = platform === "win32" ? realRoot.toLowerCase() : realRoot;
  const normCandidate = platform === "win32" ? realCandidate.toLowerCase() : realCandidate;
  const rootPrefix = normRoot.endsWith(pathSvc.sep) ? normRoot : `${normRoot}${pathSvc.sep}`;
  return normCandidate === normRoot || normCandidate.startsWith(rootPrefix);
}

const resolveWorkspaceRoot = Effect.fnUntraced(function* (workspaceRoot: string) {
  const fs = yield* FileSystem.FileSystem;
  const pathSvc = yield* Path.Path;
  if (!workspaceRoot || workspaceRoot.includes("\0") || !pathSvc.isAbsolute(workspaceRoot)) {
    return yield* new SandboxDesignApplyError({ message: "Invalid workspaceRoot" });
  }
  const info = yield* fs
    .stat(workspaceRoot)
    .pipe(
      Effect.mapError(
        (cause) => new SandboxDesignApplyError({ message: "workspaceRoot not found", cause }),
      ),
    );
  if (info.type !== "Directory") {
    return yield* new SandboxDesignApplyError({ message: "workspaceRoot is not a directory" });
  }
  return yield* fs
    .realPath(workspaceRoot)
    .pipe(
      Effect.mapError(
        (cause) =>
          new SandboxDesignApplyError({ message: "Could not resolve workspaceRoot", cause }),
      ),
    );
});

const resolveContainedSourceFile = Effect.fnUntraced(function* (realRoot: string, file: string) {
  const fs = yield* FileSystem.FileSystem;
  const pathSvc = yield* Path.Path;
  const platform = yield* HostProcess.Platform;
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
  const realCandidate = yield* fs
    .realPath(candidate)
    .pipe(
      Effect.mapError(
        (cause) => new SandboxDesignApplyError({ message: "Source file not found", cause }),
      ),
    );
  if (!isWithinRoot(pathSvc, realRoot, realCandidate, platform)) {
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
  const snapshots: SandboxDesignFileSnapshot[] = [];
  for (const change of changes) {
    if (change.encoding === "base64") {
      return yield* new SandboxDesignApplyError({
        message: "Binary file writes are not supported",
      });
    }
    const targetPath = yield* resolveContainedSourceFile(realRoot, change.path);
    yield* fs
      .writeFileString(targetPath, change.after)
      .pipe(
        Effect.mapError(
          (cause) => new SandboxDesignApplyError({ message: "Failed to write source file", cause }),
        ),
      );
    written.push(targetPath);
    snapshots.push({ path: targetPath, before: change.before, after: change.after });
  }
  return { written, snapshots };
});

const SKIP_SCAN_DIRS = new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  ".next",
  "android",
  "ios",
  "coverage",
  ".t3",
  "out",
  ".turbo",
]);

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeMatchText(value: string): string {
  return value.replace(/\s+/g, " ").replace(/[’‘]/g, "'").replace(/[“”]/g, '"').trim();
}

function offsetToLiveAt(text: string, offset: number, file: string): LiveAt {
  const before = text.slice(0, Math.max(0, offset)).split("\n");
  return {
    file,
    line: before.length,
    col: (before[before.length - 1]?.length ?? 0) + 1,
  };
}

const WORKSPACE_FILE_CACHE_TTL_MS = 15_000;
const workspaceFileCache = new Map<
  string,
  { readonly expiresAt: number; readonly files: ReadonlyArray<string> }
>();

const walkWorkspaceFiles = Effect.fnUntraced(function* (
  realRoot: string,
  extensions: ReadonlySet<string>,
  maxFiles = 500,
) {
  const cacheKey = `${realRoot}|${[...extensions].sort().join(",")}|${maxFiles}`;
  const now = yield* Clock.currentTimeMillis;
  const cached = workspaceFileCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return cached.files;
  }

  const fs = yield* FileSystem.FileSystem;
  const pathSvc = yield* Path.Path;
  const results: string[] = [];
  const queue: string[] = [realRoot];

  while (queue.length > 0 && results.length < maxFiles) {
    const dir = queue.shift()!;
    const entries = yield* fs.readDirectory(dir).pipe(Effect.orElseSucceed(() => [] as string[]));
    const ordered =
      dir === realRoot
        ? [...entries].sort((a, b) => (a === "src" ? -1 : b === "src" ? 1 : a.localeCompare(b)))
        : entries;
    for (const entry of ordered) {
      if (results.length >= maxFiles) break;
      if (entry.startsWith(".") || SKIP_SCAN_DIRS.has(entry)) continue;
      const fullPath = pathSvc.join(dir, entry);
      const stat = yield* fs.stat(fullPath).pipe(Effect.orElseSucceed(() => null));
      if (!stat) continue;
      if (stat.type === "Directory") {
        queue.push(fullPath);
      } else if (stat.type === "File") {
        const ext = pathSvc.extname(entry).toLowerCase();
        if (extensions.has(ext)) {
          results.push(pathSvc.relative(realRoot, fullPath).replace(/\\/g, "/"));
        }
      }
    }
  }
  workspaceFileCache.set(cacheKey, {
    expiresAt: now + WORKSPACE_FILE_CACHE_TTL_MS,
    files: results,
  });
  return results;
});

function sourceContainsNeedle(source: string, propName: string, needlePrefix: string): boolean {
  const pattern = new RegExp(
    `\\b${escapeRegExp(propName)}\\b\\s*[:=]\\s*(?:(['"\`])([\\s\\S]{3,800}?)\\1|<>([\\s\\S]{3,500}?)</>)`,
    "g",
  );
  for (const m of source.matchAll(pattern)) {
    const raw = (m[2] ?? m[3] ?? "").replace(/<[^>]*>/g, " ");
    if (normalizeMatchText(raw).includes(needlePrefix)) {
      return true;
    }
  }
  return false;
}

const JSX_EXTENSIONS = new Set([".tsx", ".jsx"]);
const TEXT_FALLBACK_EXTENSIONS = new Set([".tsx", ".jsx", ".ts", ".js"]);

const resolveTargetInWorkspace = Effect.fnUntraced(function* (
  realRoot: string,
  target: SandboxDesignTarget,
) {
  const fs = yield* FileSystem.FileSystem;
  const pathSvc = yield* Path.Path;
  const tagName = target.tagName.trim();
  if (!tagName) return null;

  const files = yield* walkWorkspaceFiles(realRoot, JSX_EXTENSIONS);
  const compName = target.componentName?.trim() || "";
  const sortedFiles = compName
    ? [...files].sort((a, b) => {
        const aHit = a.toLowerCase().includes(compName.toLowerCase()) ? 0 : 1;
        const bHit = b.toLowerCase().includes(compName.toLowerCase()) ? 0 : 1;
        return aHit - bHit;
      })
    : files;

  const lastSeg = target.selector?.split(">").pop()?.trim() ?? "";
  const targetId = lastSeg.match(/#([\w-]+)/)?.[1] ?? "";
  const nthMatch = lastSeg.match(/:nth-of-type\((\d+)\)/);
  const nthIndex = nthMatch ? Number.parseInt(nthMatch[1]!, 10) : 0;
  const classTokens = (target.className ?? "").split(/\s+/).filter((c) => c.length >= 2);
  const needle = normalizeMatchText(target.textPreview ?? "").slice(0, 80);
  const needlePrefix = needle.slice(0, 36);

  const tagPattern = new RegExp(`<${escapeRegExp(tagName)}(?=[\\s/>])`, "g");
  let bestScore = 0;
  let bestFile = "";
  let bestSource = "";
  let bestMatches: Array<{ start: number; score: number }> = [];

  for (const relPath of sortedFiles) {
    const fullPath = pathSvc.resolve(realRoot, relPath);
    const source = yield* fs.readFileString(fullPath).pipe(Effect.orElseSucceed(() => ""));
    if (!source) continue;

    let fileBonus = 0;
    if (compName) {
      const stem =
        relPath
          .split("/")
          .pop()
          ?.replace(/\.[^.]+$/, "") ?? "";
      if (stem.toLowerCase() === compName.toLowerCase()) fileBonus = 30;
      else if (
        new RegExp(`\\b(?:function|const|class)\\s+${escapeRegExp(compName)}\\b`).test(source)
      ) {
        fileBonus = 25;
      }
    }

    const candidates: Array<{ start: number; score: number }> = [];
    for (const match of source.matchAll(tagPattern)) {
      const start = match.index;
      if (start > 0 && /[A-Za-z0-9_$]/.test(source[start - 1]!)) continue;
      const tagEnd = openTagEnd(source, start);
      if (tagEnd < 0) continue;
      const openTag = source.slice(start, tagEnd + 1);
      const isSelfClosing = openTag.endsWith("/>");
      const closeIdx = isSelfClosing ? -1 : source.indexOf(`</${tagName}>`, tagEnd + 1);
      const innerSnippet = isSelfClosing
        ? ""
        : source.slice(tagEnd + 1, closeIdx >= 0 ? Math.min(closeIdx, tagEnd + 400) : tagEnd + 400);

      let score = fileBonus;
      if (
        targetId &&
        new RegExp(`\\bid=(?:"${escapeRegExp(targetId)}"|'${escapeRegExp(targetId)}')`).test(
          openTag,
        )
      ) {
        score += 80;
      }

      let matchedClass = false;
      for (const tok of classTokens) {
        if (new RegExp(`(?:^|[\\s"'\`{])${escapeRegExp(tok)}(?:$|[\\s"'\`}])`).test(openTag)) {
          if (!matchedClass) {
            score += 100;
            matchedClass = true;
          }
          if (tok.length >= 10) score += 5;
        }
      }

      if (needlePrefix.length >= 3 && innerSnippet) {
        const plainInner = normalizeMatchText(innerSnippet.replace(/<[^>]*>/g, " "));
        if (
          plainInner.length >= 3 &&
          (plainInner.includes(needlePrefix) ||
            (plainInner.length >= 6 && needle.includes(plainInner.slice(0, 32))))
        ) {
          score += 65;
        } else {
          for (const expr of innerSnippet.matchAll(/\{([A-Za-z_$][\w$.]*)\}/g)) {
            const propName = expr[1]!.split(".").pop();
            if (propName && sourceContainsNeedle(source, propName, needlePrefix)) {
              score += 110;
              break;
            }
          }
        }
      }

      if (score > fileBonus) {
        candidates.push({ start, score });
      }
    }

    if (candidates.length === 0) continue;
    const localMax = Math.max(...candidates.map((c) => c.score));
    if (localMax > bestScore) {
      bestScore = localMax;
      bestFile = relPath;
      bestSource = source;
      bestMatches = candidates.filter((c) => c.score >= localMax - 5);
    }
  }

  if (bestMatches.length === 0 || !bestFile) return null;
  const picked =
    bestMatches.length > 1 && nthIndex >= 1
      ? bestMatches[Math.min(nthIndex - 1, bestMatches.length - 1)]!
      : bestMatches[0]!;
  return offsetToLiveAt(bestSource, picked.start, bestFile);
});

function escapeForQuote(value: string, quote: string): string {
  const safe = value
    .replace(/\\/g, "\\\\")
    .split(quote)
    .join(`\\${quote}`)
    .replace(/\r/g, "\\r")
    .replace(/\n/g, "\\n");
  return quote === "`" ? safe.replace(/\$\{/g, "\\${") : safe;
}

const replaceTextLiteralFallback = Effect.fnUntraced(function* (
  realRoot: string,
  preferredFile: string | null,
  target: SandboxDesignTarget | undefined,
  was: string,
  nextValue: string,
) {
  const fs = yield* FileSystem.FileSystem;
  const wasNorm = normalizeMatchText(was);
  if (wasNorm.length < 3) return null;
  const wasPrefix = wasNorm.slice(0, 48);

  const allFiles = yield* walkWorkspaceFiles(realRoot, TEXT_FALLBACK_EXTENSIONS);
  const compName = target?.componentName?.trim().toLowerCase() ?? "";
  const ordered = Array.from(
    new Set([
      ...(preferredFile ? [preferredFile] : []),
      ...(compName ? allFiles.filter((f) => f.toLowerCase().includes(compName)) : []),
      ...allFiles,
    ]),
  );

  const stringPattern = /(['"`])((?:\\.|(?!\1)[^\\\r\n])*?)\1/g;
  const jsxTextPattern = />([^<>{}]+)</g;

  for (const relPath of ordered) {
    const fullPath = yield* resolveContainedSourceFile(realRoot, relPath).pipe(
      Effect.orElseSucceed(() => ""),
    );
    if (!fullPath) continue;
    const source = yield* fs.readFileString(fullPath).pipe(Effect.orElseSucceed(() => ""));
    if (!source) continue;

    for (const match of source.matchAll(stringPattern)) {
      const quote = match[1]!;
      const body = match[2]!;
      if (body.length < 3) continue;
      const bodyNorm = normalizeMatchText(body);
      const exact = bodyNorm === wasNorm;
      const prefix =
        wasNorm.length >= 16 &&
        bodyNorm.length >= 16 &&
        (bodyNorm.startsWith(wasPrefix) || wasNorm.startsWith(bodyNorm.slice(0, 48)));
      if (!exact && !prefix) continue;
      const start = match.index + 1;
      const end = start + body.length;
      const after = source.slice(0, start) + escapeForQuote(nextValue, quote) + source.slice(end);
      const { written, snapshots } = yield* writeChanges(realRoot, [
        { path: relPath, before: source, after },
      ]);
      return {
        ok: true as const,
        written,
        snapshots,
        resolvedAt: offsetToLiveAt(after, match.index, relPath),
      };
    }

    for (const match of source.matchAll(jsxTextPattern)) {
      const raw = match[1]!;
      if (!raw.trim()) continue;
      if (normalizeMatchText(raw) !== wasNorm) continue;
      const lead = raw.match(/^\s*/)?.[0] ?? "";
      const trail = raw.match(/\s*$/)?.[0] ?? "";
      const start = match.index + 1;
      const end = start + raw.length;
      const after = source.slice(0, start) + lead + nextValue + trail + source.slice(end);
      const { written, snapshots } = yield* writeChanges(realRoot, [
        { path: relPath, before: source, after },
      ]);
      return {
        ok: true as const,
        written,
        snapshots,
        resolvedAt: offsetToLiveAt(after, match.index, relPath),
      };
    }
  }

  return null;
});

const UNRESOLVED_SOURCE_REASON =
  "Applied live in preview. Could not match a static JSX element on disk.";

export const applySandboxDesignEdit = Effect.fnUntraced(function* (
  payload: SandboxDesignApplyRequest,
) {
  const fs = yield* FileSystem.FileSystem;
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

  const resolveAt = Effect.fnUntraced(function* (
    explicitAt: LiveAt | undefined,
    target: SandboxDesignTarget | undefined,
  ) {
    if (explicitAt) return explicitAt;
    if (!target) return null;
    return yield* resolveTargetInWorkspace(realRoot, target);
  });

  if (payload.kind === "style") {
    const resolvedAt = yield* resolveAt(payload.at, payload.target);
    if (!resolvedAt) {
      return { ok: false as const, reason: UNRESOLVED_SOURCE_REASON };
    }
    if (payload.css && Object.keys(payload.css).length > 0) {
      const css = { ...payload.css };
      const result = yield* Effect.tryPromise({
        try: () => styleAttr(read, resolvedAt, css),
        catch: (cause) =>
          new SandboxDesignApplyError({
            message: cause instanceof Error ? cause.message : String(cause),
            cause,
          }),
      });
      if (!result.ok) {
        return { ok: false as const, reason: result.reason };
      }
      const { written, snapshots } = yield* writeChanges(realRoot, [result.change]);
      return { ok: true as const, written, snapshots, resolvedAt };
    }
    if (!payload.change) {
      return { ok: false as const, reason: "Missing style change." };
    }
    const change = payload.change;
    const result = yield* Effect.tryPromise({
      try: () => stylePatch(read, resolvedAt, change as LiveChange),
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
    const { written, snapshots } = yield* writeChanges(realRoot, result.files);
    return { ok: true as const, written, snapshots, resolvedAt };
  }

  if (payload.kind === "text") {
    const resolvedAt = yield* resolveAt(payload.at, payload.target);
    if (resolvedAt) {
      const result = yield* Effect.tryPromise({
        try: () => literalText(read, resolvedAt, payload.value, payload.was, payload.instance),
        catch: (cause) =>
          new SandboxDesignApplyError({
            message: cause instanceof Error ? cause.message : String(cause),
            cause,
          }),
      });
      if (result.ok) {
        const { written, snapshots } = yield* writeChanges(realRoot, result.changes);
        return { ok: true as const, written, snapshots, resolvedAt };
      }
    }
    if (payload.was) {
      const fallback = yield* replaceTextLiteralFallback(
        realRoot,
        resolvedAt?.file ?? null,
        payload.target,
        payload.was,
        payload.value,
      );
      if (fallback) {
        return fallback;
      }
    }
    return { ok: false as const, reason: UNRESOLVED_SOURCE_REASON };
  }

  if (payload.kind === "restore") {
    const changes: FileChange[] = [];
    for (const file of payload.files) {
      const targetPath = yield* resolveContainedSourceFile(realRoot, file.path);
      const before = yield* fs
        .readFileString(targetPath)
        .pipe(
          Effect.mapError(
            (cause) =>
              new SandboxDesignApplyError({ message: "Failed to read source file", cause }),
          ),
        );
      changes.push({ path: targetPath, before, after: file.content });
    }
    const { written, snapshots } = yield* writeChanges(realRoot, changes);
    return { ok: true as const, written, snapshots, resolvedAt: undefined };
  }

  if (payload.kind === "reorder-sibling") {
    const resolvedAt = yield* resolveAt(payload.at, payload.target);
    if (!resolvedAt) {
      return { ok: false as const, reason: UNRESOLVED_SOURCE_REASON };
    }
    const result = yield* Effect.tryPromise({
      try: () => reorderSibling(read, resolvedAt, payload.direction),
      catch: (cause) =>
        new SandboxDesignApplyError({
          message: cause instanceof Error ? cause.message : String(cause),
          cause,
        }),
    });
    if (!result.ok) {
      return { ok: false as const, reason: result.reason };
    }
    const { written, snapshots } = yield* writeChanges(realRoot, [result.change]);
    return { ok: true as const, written, snapshots, resolvedAt };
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
  const { written, snapshots } = yield* writeChanges(realRoot, [result.change]);
  return { ok: true as const, written, snapshots, resolvedAt: undefined };
});

const MAX_DIFF_CHARS = 32_768;

export const readSandboxDesignDiff = Effect.fnUntraced(function* (workspaceRoot: string) {
  const realRoot = yield* resolveWorkspaceRoot(workspaceRoot);
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const rawDiff = yield* spawner
    .string(
      ChildProcess.make("git", ["diff", "--no-color", "--unified=2"], {
        cwd: realRoot,
        stdin: "ignore",
      }),
      { includeStderr: false },
    )
    .pipe(Effect.orElseSucceed(() => ""));
  const diff =
    rawDiff.length > MAX_DIFF_CHARS
      ? `${rawDiff.slice(0, MAX_DIFF_CHARS)}\n... (diff truncated)`
      : rawDiff;
  return { ok: true as const, diff };
});
