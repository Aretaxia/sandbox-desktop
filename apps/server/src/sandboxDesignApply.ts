import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import {
  offsetOf,
  openTagEnd,
  removeClassToken,
  stylePatch,
  stylePatchCss,
  type LiveAt,
  type LiveChange,
} from "@sandbox/design/live-edit/class-patch";
import { literalText } from "@sandbox/design/live-edit/literal-text";
import { patchImageSrc } from "@sandbox/design/live-edit/image-src";
import { moveAcross } from "@sandbox/design/live-edit/move-into";
import {
  insertSnippetAt,
  reorderSibling,
  reorderSiblingToIndex,
  type Place,
} from "@sandbox/design/live-edit/move-node";
import { deleteNode, duplicateNode } from "@sandbox/design/live-edit/structure";
import { buildInsertSnippet } from "@sandbox/design/live-edit/insert-presets";
import { styleAttr } from "@sandbox/design/live-edit/style-attr";
import type { FileChange, ReadFile } from "@sandbox/design/live-edit/files";
import { resolveViaDevServerSourceMap } from "./sandboxDesignSourceMap.ts";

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
  alt: Schema.optional(Schema.NullOr(Schema.String)),
  textPreview: Schema.optional(Schema.NullOr(Schema.String)),
  selector: Schema.optional(Schema.NullOr(Schema.String)),
});

export type SandboxDesignTarget = typeof LiveTargetSchema.Type;

export const SandboxDesignApplyRequestSchema = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("style"),
    workspaceRoot: Schema.String,
    previewUrl: Schema.optional(Schema.String),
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
    previewUrl: Schema.optional(Schema.String),
    at: Schema.optional(LiveAtSchema),
    target: Schema.optional(LiveTargetSchema),
    value: Schema.String,
    was: Schema.optional(Schema.String),
    instance: Schema.optional(Schema.Number),
  }),
  Schema.Struct({
    kind: Schema.Literal("move"),
    workspaceRoot: Schema.String,
    previewUrl: Schema.optional(Schema.String),
    from: Schema.optional(LiveAtSchema),
    fromTarget: Schema.optional(LiveTargetSchema),
    to: Schema.optional(LiveAtSchema),
    toTarget: Schema.optional(LiveTargetSchema),
    place: Schema.Literals(["before", "after", "inside"]),
  }),
  Schema.Struct({
    kind: Schema.Literal("reorder-sibling"),
    workspaceRoot: Schema.String,
    previewUrl: Schema.optional(Schema.String),
    at: Schema.optional(LiveAtSchema),
    target: Schema.optional(LiveTargetSchema),
    direction: Schema.optional(Schema.Literals(["up", "down"])),
    fromIndex: Schema.optional(Schema.Number),
    toIndex: Schema.optional(Schema.Number),
  }),
  Schema.Struct({
    kind: Schema.Literal("insert"),
    workspaceRoot: Schema.String,
    previewUrl: Schema.optional(Schema.String),
    at: Schema.optional(LiveAtSchema),
    target: Schema.optional(LiveTargetSchema),
    elementKind: Schema.String,
    place: Schema.optional(Schema.Literals(["before", "after", "inside"])),
    text: Schema.optional(Schema.String),
    imageSrc: Schema.optional(Schema.String),
  }),
  Schema.Struct({
    kind: Schema.Literal("duplicate"),
    workspaceRoot: Schema.String,
    previewUrl: Schema.optional(Schema.String),
    at: Schema.optional(LiveAtSchema),
    target: Schema.optional(LiveTargetSchema),
  }),
  Schema.Struct({
    kind: Schema.Literal("delete"),
    workspaceRoot: Schema.String,
    previewUrl: Schema.optional(Schema.String),
    at: Schema.optional(LiveAtSchema),
    target: Schema.optional(LiveTargetSchema),
  }),
  Schema.Struct({
    kind: Schema.Literal("remove-class"),
    workspaceRoot: Schema.String,
    previewUrl: Schema.optional(Schema.String),
    at: Schema.optional(LiveAtSchema),
    target: Schema.optional(LiveTargetSchema),
    className: Schema.String,
  }),
  Schema.Struct({
    kind: Schema.Literal("image"),
    workspaceRoot: Schema.String,
    previewUrl: Schema.optional(Schema.String),
    at: Schema.optional(LiveAtSchema),
    target: Schema.optional(LiveTargetSchema),
    imageSrc: Schema.String,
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

export type SandboxDesignSaveMode = "jsx" | "css-fallback" | "text-fallback" | "restore";

export type SandboxDesignApplyResponse =
  | {
      readonly ok: true;
      readonly status: "saved" | "css-fallback";
      readonly mode: SandboxDesignSaveMode;
      readonly written: ReadonlyArray<string>;
      readonly snapshots: ReadonlyArray<SandboxDesignFileSnapshot>;
      readonly resolvedAt?: LiveAt | undefined;
      readonly selector?: string | undefined;
      readonly fallbackReason?: string | undefined;
    }
  | {
      readonly ok: false;
      readonly status: "unmatched" | "skipped";
      readonly reason: string;
    };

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

function textMatchesNeedle(rawWithTags: string, needlePrefix: string): boolean {
  const spaced = normalizeMatchText(rawWithTags.replace(/<[^>]*>/g, " "));
  if (spaced.includes(needlePrefix)) return true;
  const compactNeedle = needlePrefix.replace(/\s+/g, "");
  if (compactNeedle.length >= 6) {
    const compactRaw = normalizeMatchText(rawWithTags.replace(/<[^>]*>/g, "")).replace(/\s+/g, "");
    if (compactRaw.includes(compactNeedle)) return true;
  }
  return false;
}

function sourceContainsNeedle(source: string, propName: string, needlePrefix: string): boolean {
  const pattern = new RegExp(
    `\\b${escapeRegExp(propName)}\\b\\s*[:=]\\s*(?:(['"\`])([\\s\\S]{3,800}?)\\1|(?:\\(\\s*)?<>([\\s\\S]{3,500}?)</>)`,
    "g",
  );
  for (const m of source.matchAll(pattern)) {
    const raw = m[2] ?? m[3] ?? "";
    if (textMatchesNeedle(raw, needlePrefix)) {
      return true;
    }
  }
  return false;
}

function hasTopLevelComma(openTag: string): boolean {
  let quote = "";
  let depth = 0;
  for (let i = 1; i < openTag.length - 1; i += 1) {
    const ch = openTag[i]!;
    if (quote) {
      if (ch === "\\" && i + 1 < openTag.length) {
        i += 1;
        continue;
      }
      if (ch === quote) quote = "";
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
    } else if (ch === "{" || ch === "(" || ch === "[") {
      depth += 1;
    } else if ((ch === "}" || ch === ")" || ch === "]") && depth > 0) {
      depth -= 1;
    } else if (ch === "," && depth === 0) {
      return true;
    }
  }
  return false;
}

function matchAttrValueNeedle(
  openTag: string,
  source: string,
  attrNames: ReadonlyArray<string>,
  needle: string,
  needlePrefix: string,
): boolean {
  if (needlePrefix.length < 2) return false;
  const namesGroup = attrNames.map(escapeRegExp).join("|");
  const attrPattern = new RegExp(
    `\\b(?:${namesGroup})=(?:(['"])((?:\\\\.|(?!\\1)[^\\\\\\r\\n])*?)\\1|\\{\\s*(['"\`])((?:\\\\.|(?!\\3)[^\\\\\\r\\n])*?)\\3\\s*\\}|\\{([A-Za-z_$][\\w$.]*)\\})`,
    "g",
  );
  for (const match of openTag.matchAll(attrPattern)) {
    const literal = match[2] ?? match[4];
    if (literal !== undefined) {
      const norm = normalizeMatchText(literal);
      if (
        norm.length >= 2 &&
        (norm.includes(needlePrefix) || (norm.length >= 4 && needle.includes(norm.slice(0, 32))))
      ) {
        return true;
      }
      continue;
    }
    const expr = match[5];
    const propName = expr?.split(".").pop();
    if (
      propName &&
      needlePrefix.length >= 3 &&
      sourceContainsNeedle(source, propName, needlePrefix)
    ) {
      return true;
    }
  }
  return false;
}

interface ResolvedJsxTarget {
  readonly at: LiveAt;
  readonly tagName: string;
  readonly isCustomComponent: boolean;
  readonly fileSource: string;
  readonly offset: number;
}

const JSX_EXTENSIONS = new Set([".tsx", ".jsx", ".vue", ".svelte"]);
const TEXT_FALLBACK_EXTENSIONS = new Set([".tsx", ".jsx", ".ts", ".js", ".vue", ".svelte"]);
const CSS_EXTENSIONS = new Set([".css"]);

const TAILWIND_PACKAGES = [
  "tailwindcss",
  "@tailwindcss/vite",
  "@tailwindcss/postcss",
  "@tailwindcss/cli",
  "@tailwindcss/webpack",
  "tailwind-merge",
] as const;

const TAILWIND_CONFIG_FILES = [
  "tailwind.config.ts",
  "tailwind.config.js",
  "tailwind.config.mjs",
  "tailwind.config.cjs",
] as const;

const TAILWIND_CSS_DIRECTIVE_RE =
  /@import\s+(?:url\(\s*)?["']tailwindcss["']|@tailwind\s+(?:base|components|utilities)\b/;

const tailwindWorkspaceCache = new Map<
  string,
  { readonly expiresAt: number; readonly isTailwind: boolean }
>();

function packageJsonHasTailwind(raw: string): boolean {
  try {
    const parsed = JSON.parse(raw) as {
      readonly dependencies?: Record<string, unknown>;
      readonly devDependencies?: Record<string, unknown>;
      readonly peerDependencies?: Record<string, unknown>;
    };
    const allDeps = {
      ...parsed.dependencies,
      ...parsed.devDependencies,
      ...parsed.peerDependencies,
    };
    return TAILWIND_PACKAGES.some((pkg) => Object.prototype.hasOwnProperty.call(allDeps, pkg));
  } catch {
    return false;
  }
}

const isTailwindWorkspace = Effect.fnUntraced(function* (realRoot: string, targetRelFile?: string) {
  const fs = yield* FileSystem.FileSystem;
  const pathSvc = yield* Path.Path;
  const platform = yield* HostProcess.Platform;
  const targetDir = targetRelFile
    ? pathSvc.dirname(pathSvc.resolve(realRoot, targetRelFile))
    : realRoot;
  const cacheKey = `${realRoot}|${targetDir}`;
  const now = yield* Clock.currentTimeMillis;
  const cached = tailwindWorkspaceCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return cached.isTailwind;
  }

  const dirsToCheck: string[] = [];
  let cursor = isWithinRoot(pathSvc, realRoot, targetDir, platform) ? targetDir : realRoot;
  while (isWithinRoot(pathSvc, realRoot, cursor, platform)) {
    dirsToCheck.push(cursor);
    if (normalizePathForCompare(cursor, platform) === normalizePathForCompare(realRoot, platform)) {
      break;
    }
    const parent = pathSvc.dirname(cursor);
    if (parent === cursor) break;
    cursor = parent;
  }

  let detected = false;
  for (const dir of dirsToCheck) {
    for (const cfg of TAILWIND_CONFIG_FILES) {
      const exists = yield* fs
        .exists(pathSvc.join(dir, cfg))
        .pipe(Effect.orElseSucceed(() => false));
      if (exists) {
        detected = true;
        break;
      }
    }
    if (detected) break;
    const pkgRaw = yield* fs
      .readFileString(pathSvc.join(dir, "package.json"))
      .pipe(Effect.orElseSucceed(() => ""));
    if (pkgRaw && packageJsonHasTailwind(pkgRaw)) {
      detected = true;
      break;
    }
  }

  if (!detected) {
    for (const sheet of PREFERRED_GLOBAL_SHEETS) {
      const candidate = pathSvc.resolve(realRoot, sheet);
      const cssRaw = yield* fs.readFileString(candidate).pipe(Effect.orElseSucceed(() => ""));
      if (cssRaw && TAILWIND_CSS_DIRECTIVE_RE.test(cssRaw)) {
        detected = true;
        break;
      }
    }
  }

  tailwindWorkspaceCache.set(cacheKey, {
    expiresAt: now + WORKSPACE_FILE_CACHE_TTL_MS,
    isTailwind: detected,
  });
  return detected;
});

function normalizePathForCompare(value: string, platform: string): string {
  const normalized = value.replaceAll("\\", "/").replace(/\/+$/, "");
  return platform === "win32" ? normalized.toLowerCase() : normalized;
}

const resolveTargetInWorkspace = Effect.fnUntraced(function* (
  realRoot: string,
  target: SandboxDesignTarget,
  preferredFile?: string,
) {
  const fs = yield* FileSystem.FileSystem;
  const pathSvc = yield* Path.Path;
  const tagName = target.tagName.trim();
  if (!tagName) return null;

  const files = yield* walkWorkspaceFiles(realRoot, JSX_EXTENSIONS);
  const compName = target.componentName?.trim() || "";
  const normalizedPreferred = preferredFile?.replace(/\\/g, "/") || "";
  const sortedFiles =
    compName || normalizedPreferred
      ? [...files].sort((a, b) => {
          const aPref = normalizedPreferred && a === normalizedPreferred ? 0 : 1;
          const bPref = normalizedPreferred && b === normalizedPreferred ? 0 : 1;
          if (aPref !== bPref) return aPref - bPref;
          if (!compName) return 0;
          const aHit = a.toLowerCase().includes(compName.toLowerCase()) ? 0 : 1;
          const bHit = b.toLowerCase().includes(compName.toLowerCase()) ? 0 : 1;
          return aHit - bHit;
        })
      : files;

  const selectorSegments = (target.selector ?? "")
    .split(">")
    .map((s) => s.trim())
    .filter(Boolean);
  const lastSeg = selectorSegments.at(-1) ?? "";
  const parentSeg = selectorSegments.length >= 2 ? (selectorSegments.at(-2) ?? "") : "";
  const parentId = parentSeg.match(/#([\w-]+)/)?.[1] ?? "";
  const parentTag = parentSeg.match(/^([a-zA-Z][\w-]*)/)?.[1]?.toLowerCase() ?? "";
  const parentClasses = [...parentSeg.matchAll(/\.([\w-]+)/g)]
    .map((m) => m[1]!)
    .filter((tok) => tok.length >= 2 && isSemanticClassToken(tok));
  const targetId = lastSeg.match(/#([\w-]+)/)?.[1] ?? "";
  const nthMatch = lastSeg.match(/:nth-of-type\((\d+)\)/);
  const nthIndex = nthMatch ? Number.parseInt(nthMatch[1]!, 10) : 0;
  const classTokens = (target.className ?? "").split(/\s+/).filter((c) => c.length >= 2);
  const needle = normalizeMatchText(target.textPreview ?? "").slice(0, 80);
  const needlePrefix = needle.slice(0, 36);
  const altNeedle = normalizeMatchText(target.alt ?? "").slice(0, 80);
  const altPrefix = altNeedle.slice(0, 36);

  // Match either the literal HTML tag or any PascalCase custom React component (including Member.Sub).
  const tagPattern = new RegExp(
    `<(${escapeRegExp(tagName)}|[A-Z][A-Za-z0-9_]*(?:\\.[A-Z][A-Za-z0-9_]*)*)(?=[\\s/>])`,
    "g",
  );
  let bestScore = 0;
  let bestFile = "";
  let bestSource = "";
  let bestMatches: Array<{ start: number; score: number; matchedTag: string }> = [];

  for (const relPath of sortedFiles) {
    const fullPath = pathSvc.resolve(realRoot, relPath);
    const source = yield* fs.readFileString(fullPath).pipe(Effect.orElseSucceed(() => ""));
    if (!source) continue;

    let fileBonus = normalizedPreferred && relPath === normalizedPreferred ? 40 : 0;
    if (compName) {
      const stem =
        relPath
          .split("/")
          .pop()
          ?.replace(/\.[^.]+$/, "") ?? "";
      if (stem.toLowerCase() === compName.toLowerCase()) fileBonus += 30;
      else if (
        new RegExp(`\\b(?:function|const|class)\\s+${escapeRegExp(compName)}\\b`).test(source)
      ) {
        fileBonus += 25;
      }
    }

    const candidates: Array<{ start: number; score: number; matchedTag: string }> = [];
    for (const match of source.matchAll(tagPattern)) {
      const matchedTag = match[1]!;
      const isCustom = /^[A-Z]/.test(matchedTag);
      const start = match.index;
      if (start > 0 && /[A-Za-z0-9_$]/.test(source[start - 1]!)) continue;
      const tagEnd = openTagEnd(source, start);
      if (tagEnd < 0) continue;
      const openTag = source.slice(start, tagEnd + 1);
      if (isCustom && hasTopLevelComma(openTag)) continue;

      const isSelfClosing = openTag.endsWith("/>");
      const closeIdx = isSelfClosing ? -1 : source.indexOf(`</${matchedTag}>`, tagEnd + 1);
      if (isCustom && !isSelfClosing && closeIdx < 0 && !openTag.includes("=")) continue;

      const innerSnippet = isSelfClosing
        ? ""
        : source.slice(tagEnd + 1, closeIdx >= 0 ? Math.min(closeIdx, tagEnd + 400) : tagEnd + 400);

      let identifierScore = 0;
      if (
        targetId &&
        new RegExp(`\\bid=(?:"${escapeRegExp(targetId)}"|'${escapeRegExp(targetId)}')`).test(
          openTag,
        )
      ) {
        identifierScore += 80;
      }

      let matchedClasses = 0;
      for (const tok of classTokens) {
        if (new RegExp(`(?:^|[\\s"'\`{])${escapeRegExp(tok)}(?:$|[\\s"'\`}])`).test(openTag)) {
          matchedClasses += 1;
          identifierScore += matchedClasses === 1 ? 100 : 10;
          if (tok.length >= 10) identifierScore += 5;
        }
      }

      if (
        altPrefix.length >= 2 &&
        matchAttrValueNeedle(openTag, source, ["alt"], altNeedle, altPrefix)
      ) {
        identifierScore += 85;
      } else if (
        tagName === "img" &&
        needlePrefix.length >= 3 &&
        matchAttrValueNeedle(openTag, source, ["alt"], needle, needlePrefix)
      ) {
        identifierScore += 80;
      }

      if (needlePrefix.length >= 3) {
        let matchedText = false;
        if (innerSnippet) {
          const plainInner = normalizeMatchText(innerSnippet.replace(/<[^>]*>/g, " "));
          if (
            plainInner.length >= 3 &&
            (textMatchesNeedle(innerSnippet, needlePrefix) ||
              (plainInner.length >= 6 && needle.includes(plainInner.slice(0, 32))))
          ) {
            identifierScore += 65;
            matchedText = true;
          } else {
            for (const expr of innerSnippet.matchAll(/\{([A-Za-z_$][\w$.]*)\}/g)) {
              const propName = expr[1]!.split(".").pop();
              if (propName && sourceContainsNeedle(source, propName, needlePrefix)) {
                identifierScore += 110;
                matchedText = true;
                break;
              }
            }
          }
        }
        if (
          !matchedText &&
          isCustom &&
          matchAttrValueNeedle(
            openTag,
            source,
            ["label", "title", "text", "caption", "placeholder", "aria-label"],
            needle,
            needlePrefix,
          )
        ) {
          identifierScore += 60;
        }
      }

      if (identifierScore <= 0) continue;

      let score = fileBonus + identifierScore;
      if (isCustom && compName) {
        if (matchedTag === compName) {
          score += 55;
        } else if (matchedTag.endsWith(`.${compName}`)) {
          score += 45;
        }
      } else if (!isCustom && matchedTag === tagName) {
        score += 20;
      }

      if (classTokens.length === 0 && /\b(?:class|className)\s*=/.test(openTag)) {
        score -= 30;
      }

      if (parentId || parentClasses.length > 0 || parentTag) {
        const ancestorWindow = source.slice(Math.max(0, start - 600), start);
        if (
          parentId &&
          new RegExp(`\\bid=(?:"${escapeRegExp(parentId)}"|'${escapeRegExp(parentId)}')`).test(
            ancestorWindow,
          )
        ) {
          score += 50;
        }
        if (parentClasses.some((tok) => ancestorWindow.includes(tok))) {
          score += 45;
        } else if (
          parentTag &&
          new RegExp(`<${escapeRegExp(parentTag)}(?=[\\s>])`, "i").test(ancestorWindow)
        ) {
          score += 15;
        }
      }

      candidates.push({ start, score, matchedTag });
    }

    if (candidates.length === 0) continue;
    const localMax = Math.max(...candidates.map((c) => c.score));
    if (localMax > bestScore) {
      bestScore = localMax;
      bestFile = relPath;
      bestSource = source;
      bestMatches = candidates
        .filter((c) => c.score >= localMax - 5)
        .sort((a, b) => b.score - a.score);
    }
  }

  if (bestMatches.length === 0 || !bestFile) return null;
  if (bestMatches.length > 1 && nthIndex < 1 && bestMatches[0]!.score === bestMatches[1]!.score) {
    return null;
  }
  const picked =
    bestMatches.length > 1 && nthIndex >= 1
      ? bestMatches[Math.min(nthIndex - 1, bestMatches.length - 1)]!
      : bestMatches[0]!;
  return {
    at: offsetToLiveAt(bestSource, picked.start, bestFile),
    tagName: picked.matchedTag,
    isCustomComponent: /^[A-Z]/.test(picked.matchedTag),
    fileSource: bestSource,
    offset: picked.start,
  } satisfies ResolvedJsxTarget;
});

function isInsideMapCallback(source: string, targetOffset: number): boolean {
  const limit = Math.min(source.length, Math.max(0, targetOffset));
  const parenStack: boolean[] = [];
  let i = 0;

  while (i < limit) {
    const ch = source[i]!;
    if (ch === "'" || ch === '"' || ch === "`") {
      const quote = ch;
      i += 1;
      while (i < limit) {
        if (source[i] === "\\") {
          i += 2;
          continue;
        }
        if (source[i] === quote) {
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }
    if (ch === "/" && source[i + 1] === "/") {
      i += 2;
      while (i < limit && source[i] !== "\n") i += 1;
      continue;
    }
    if (ch === "/" && source[i + 1] === "*") {
      i += 2;
      while (i < limit && !(source[i] === "*" && source[i + 1] === "/")) i += 1;
      i += 2;
      continue;
    }
    if (ch === "(") {
      const before = source.slice(Math.max(0, i - 24), i);
      const isMapCall = /\.\s*(?:map|flatMap)\s*$/.test(before);
      parenStack.push(isMapCall);
      i += 1;
      continue;
    }
    if (ch === ")") {
      parenStack.pop();
      i += 1;
      continue;
    }
    i += 1;
  }

  return parenStack.some(Boolean);
}

function readBalanced(
  source: string,
  openIndex: number,
  openChar: string,
  closeChar: string,
): string | null {
  if (source[openIndex] !== openChar) return null;
  let depth = 0;
  let quote = "";
  for (let i = openIndex; i < source.length; i += 1) {
    const ch = source[i]!;
    if (quote) {
      if (ch === "\\") {
        i += 1;
        continue;
      }
      if (ch === quote) quote = "";
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") {
      quote = ch;
    } else if (ch === openChar) {
      depth += 1;
    } else if (ch === closeChar) {
      depth -= 1;
      if (depth === 0) {
        return source.slice(openIndex, i + 1);
      }
    }
  }
  return null;
}

function checkComponentSignatureAcceptsProp(
  source: string,
  componentName: string,
  propName: "style" | "className",
): boolean | null {
  const simpleName = componentName.split(".").pop() ?? componentName;
  const escapedName = escapeRegExp(simpleName);
  const patterns = [
    new RegExp(`\\bfunction\\s+${escapedName}\\s*(?:<[^>]*>)?\\s*\\(`),
    new RegExp(
      `\\bconst\\s+${escapedName}\\s*(?::[^=]+)?=\\s*(?:(?:React\\.)?(?:memo|forwardRef)\\s*(?:<[^>]*>)?\\s*\\(\\s*)*(?:function(?:\\s+[A-Za-z_$][\\w$]*)?\\s*)?(?:<[^>]*>)?\\s*\\(`,
    ),
  ];

  for (const pattern of patterns) {
    const match = source.match(pattern);
    if (!match || match.index === undefined) continue;
    const parenIdx = match.index + match[0].length - 1;
    const paramsBlock = readBalanced(source, parenIdx, "(", ")");
    if (!paramsBlock) continue;
    const inner = paramsBlock.slice(1, -1).trim();
    if (!inner) return false;

    if (inner.startsWith("{")) {
      const destructured = readBalanced(inner, 0, "{", "}");
      if (!destructured) return true;
      if (/\.\.\.\s*[A-Za-z_$][\w$]*/.test(destructured)) return true;
      return new RegExp(`\\b${escapeRegExp(propName)}\\b`).test(destructured);
    }

    const firstParamMatch = inner.match(/^([A-Za-z_$][\w$]*)/);
    if (!firstParamMatch?.[1]) return true;
    const paramName = firstParamMatch[1];
    const bodyWindow = source.slice(
      parenIdx + paramsBlock.length,
      parenIdx + paramsBlock.length + 2500,
    );
    const escapedParam = escapeRegExp(paramName);
    if (
      new RegExp(`\\.\\.\\.\\s*${escapedParam}\\b`).test(bodyWindow) ||
      new RegExp(`\\b${escapedParam}\\s*\\??\\.\\s*${escapeRegExp(propName)}\\b`).test(
        bodyWindow,
      ) ||
      new RegExp(`\\b${escapedParam}\\s*\\[\\s*['"]${escapeRegExp(propName)}['"]\\s*\\]`).test(
        bodyWindow,
      )
    ) {
      return true;
    }
    const destructFromParam = bodyWindow.match(
      new RegExp(`\\{([\\s\\S]{0,400}?)\\}\\s*=\\s*${escapedParam}\\b`),
    );
    if (destructFromParam?.[1]) {
      const fields = destructFromParam[1];
      if (/\.\.\.\s*[A-Za-z_$][\w$]*/.test(fields)) return true;
      if (new RegExp(`\\b${escapeRegExp(propName)}\\b`).test(fields)) return true;
    }
    return false;
  }

  return null;
}

const IMPORT_RESOLUTION_CANDIDATES = [
  "",
  ".tsx",
  ".ts",
  ".jsx",
  ".js",
  "/index.tsx",
  "/index.ts",
  "/index.jsx",
  "/index.js",
] as const;

const componentAcceptsProp = Effect.fnUntraced(function* (
  realRoot: string,
  usageFile: string,
  usageSource: string,
  componentName: string,
  propName: "style" | "className",
) {
  const inlineResult = checkComponentSignatureAcceptsProp(usageSource, componentName, propName);
  if (inlineResult !== null) return inlineResult;

  const fs = yield* FileSystem.FileSystem;
  const pathSvc = yield* Path.Path;
  const rootName = componentName.split(".")[0]!;
  const escapedRoot = escapeRegExp(rootName);

  const importPattern = new RegExp(
    `import\\s+(?:${escapedRoot}\\b(?:\\s*,\\s*\\{[^}]*\\})?|\\{[^}]*\\b(?:(?:[A-Za-z_$][\\w$]*\\s+as\\s+)?${escapedRoot})\\b[^}]*\\})\\s+from\\s+['"]([^'"]+)['"]`,
  );
  const importMatch = usageSource.match(importPattern);
  const spec = importMatch?.[1];
  if (!spec) return true;

  const isRelative = spec.startsWith("./") || spec.startsWith("../");
  const isAlias = spec.startsWith("@/") || spec.startsWith("~/");
  if (!isRelative && !isAlias) return true;

  const usageDir = pathSvc.dirname(usageFile);
  const basePath = isAlias
    ? `src/${spec.slice(2)}`
    : pathSvc.join(usageDir, spec).replace(/\\/g, "/");

  for (const suffix of IMPORT_RESOLUTION_CANDIDATES) {
    const candidateRel = `${basePath}${suffix}`;
    const resolved = yield* resolveContainedSourceFile(realRoot, candidateRel).pipe(
      Effect.orElseSucceed(() => ""),
    );
    if (!resolved) continue;
    const defSource = yield* fs.readFileString(resolved).pipe(Effect.orElseSucceed(() => ""));
    if (!defSource) continue;
    const defResult = checkComponentSignatureAcceptsProp(defSource, componentName, propName);
    if (defResult !== null) return defResult;
  }

  return true;
});

const UTILITY_CLASS_RE =
  /^(?:flex|inline-flex|grid|inline-grid|block|inline-block|inline|hidden|contents|relative|absolute|fixed|sticky|static|container|mx-auto|my-auto|sr-only|not-sr-only|truncate|(?:min-|max-)?(?:w|h|size)-|(?:p|px|py|pt|pr|pb|pl|m|mx|my|mt|mr|mb|ml|gap|space-[xy]|inset|top|right|bottom|left|z|order|col|row|flex|grow|shrink|basis|items|justify|self|content|place|text|font|leading|tracking|bg|border|rounded|shadow|ring|outline|opacity|transition|duration|ease|animate|scale|rotate|translate|cursor|select|pointer-events|overflow|whitespace|break|align)(?:$|-))/i;

const UNSAFE_SELECTOR_RE = /[{};@\r\n]|\/\*|\*\//;

function isSemanticClassToken(token: string): boolean {
  const clean = token.replace(/\\(.)/g, "$1").trim();
  if (clean.length < 2) return false;
  if (clean.includes(":")) return false;
  return !UTILITY_CLASS_RE.test(clean);
}

function buildSafeCssFallbackSelector(target: SandboxDesignTarget | undefined): string | null {
  if (!target) return null;
  const rawSelector = target.selector?.trim() ?? "";
  if (rawSelector && rawSelector.length <= 240 && !UNSAFE_SELECTOR_RE.test(rawSelector)) {
    const hasId = /#[A-Za-z_-][\w\\-]*/.test(rawSelector);
    if (hasId) return rawSelector;

    const classMatches = [...rawSelector.matchAll(/\.([A-Za-z_-][\w\\-]*)/g)].map((m) => m[1]!);
    const hasSemanticClass = classMatches.some(isSemanticClassToken);
    if (hasSemanticClass) return rawSelector;
  }

  const classTokens = (target.className ?? "").split(/\s+/).filter(Boolean);
  const semantic = classTokens.find(isSemanticClassToken);
  if (semantic && !UNSAFE_SELECTOR_RE.test(semantic)) {
    const tag = target.tagName.trim().toLowerCase();
    const safeTag = /^[a-z][a-z0-9-]*$/.test(tag) ? tag : "";
    return safeTag ? `${safeTag}.${semantic}` : `.${semantic}`;
  }

  return null;
}

const PREFERRED_GLOBAL_SHEETS = [
  "src/index.css",
  "src/app.css",
  "src/App.css",
  "src/styles.css",
  "src/style.css",
  "src/global.css",
  "src/styles/global.css",
  "src/styles/globals.css",
  "src/styles/app.css",
  "src/assets/main.css",
  "app/globals.css",
  "src/app/globals.css",
  "styles/globals.css",
  "app/app.css",
] as const;

const ENTRY_FILES = [
  "src/main.tsx",
  "src/main.ts",
  "src/main.jsx",
  "src/main.js",
  "src/App.tsx",
  "src/App.jsx",
  "app/layout.tsx",
  "app/layout.jsx",
  "src/app/layout.tsx",
  "src/app/layout.jsx",
] as const;

const CSS_IMPORT_RE = /import\s+['"]([^'"]+\.css)['"]/g;

function resolveImportedRelPath(fromFile: string, spec: string): string | null {
  if (spec.endsWith(".module.css")) return null;
  if (spec.startsWith("@/") || spec.startsWith("~/")) {
    return `src/${spec.slice(2)}`;
  }
  if (!spec.startsWith("./") && !spec.startsWith("../")) {
    return null;
  }
  const parts = fromFile.replace(/\\/g, "/").split("/").slice(0, -1);
  for (const piece of spec.split("/")) {
    if (piece === "..") {
      if (parts.length === 0) return null;
      parts.pop();
    } else if (piece !== "." && piece !== "") {
      parts.push(piece);
    }
  }
  return parts.join("/");
}

const resolveFallbackStylesheet = Effect.fnUntraced(function* (
  realRoot: string,
  preferredSourceFile: string | null,
) {
  const fs = yield* FileSystem.FileSystem;

  const tryExistingSheet = Effect.fnUntraced(function* (relPath: string) {
    if (!relPath || relPath.endsWith(".module.css")) return null;
    const resolved = yield* resolveContainedSourceFile(realRoot, relPath).pipe(
      Effect.orElseSucceed(() => ""),
    );
    if (!resolved) return null;
    return relPath.replace(/\\/g, "/");
  });

  if (preferredSourceFile) {
    const sourcePath = yield* resolveContainedSourceFile(realRoot, preferredSourceFile).pipe(
      Effect.orElseSucceed(() => ""),
    );
    if (sourcePath) {
      const source = yield* fs.readFileString(sourcePath).pipe(Effect.orElseSucceed(() => ""));
      for (const match of source.matchAll(CSS_IMPORT_RE)) {
        const rel = resolveImportedRelPath(preferredSourceFile, match[1]!);
        if (!rel) continue;
        const found = yield* tryExistingSheet(rel);
        if (found) return found;
      }
    }
  }

  for (const candidate of PREFERRED_GLOBAL_SHEETS) {
    const found = yield* tryExistingSheet(candidate);
    if (found) return found;
  }

  for (const entry of ENTRY_FILES) {
    const entryPath = yield* resolveContainedSourceFile(realRoot, entry).pipe(
      Effect.orElseSucceed(() => ""),
    );
    if (!entryPath) continue;
    const entrySource = yield* fs.readFileString(entryPath).pipe(Effect.orElseSucceed(() => ""));
    for (const match of entrySource.matchAll(CSS_IMPORT_RE)) {
      const rel = resolveImportedRelPath(entry, match[1]!);
      if (!rel) continue;
      const found = yield* tryExistingSheet(rel);
      if (found) return found;
    }
  }

  const allCss = yield* walkWorkspaceFiles(realRoot, CSS_EXTENSIONS);
  const nonModuleCss = allCss.filter((f) => !f.endsWith(".module.css"));
  if (nonModuleCss.length === 0) return null;

  const ranked = [...nonModuleCss].sort((a, b) => {
    const score = (p: string) => {
      const base = p.split("/").pop()?.toLowerCase() ?? "";
      if (base === "index.css" || base === "globals.css" || base === "global.css") return 0;
      if (
        base === "app.css" ||
        base === "styles.css" ||
        base === "style.css" ||
        base === "main.css"
      ) {
        return 1;
      }
      return 2;
    };
    const diff = score(a) - score(b);
    return diff !== 0 ? diff : a.length - b.length;
  });
  return ranked[0] ?? null;
});

function parseCssDeclarations(block: string): Map<string, string> {
  const decls = new Map<string, string>();
  for (const part of block.split(";")) {
    const colon = part.indexOf(":");
    if (colon <= 0) continue;
    const prop = part.slice(0, colon).trim();
    const val = part.slice(colon + 1).trim();
    if (prop && val) decls.set(prop, val);
  }
  return decls;
}

function formatCssRule(selector: string, decls: ReadonlyMap<string, string>, indent = ""): string {
  const lines = [...decls].map(([prop, value]) => `${indent}  ${prop}: ${value};`);
  return `${indent}${selector} {\n${lines.join("\n")}\n${indent}}`;
}

function upsertCssRule(body: string, selector: string, css: Record<string, string>): string {
  const rulePattern = new RegExp(`(^|\\n)([ \\t]*)${escapeRegExp(selector)}\\s*\\{([^}]*)\\}`, "g");
  const matches = [...body.matchAll(rulePattern)];
  // Only match top-level rules (not inside @media blocks).
  const topLevel = matches
    .filter((m) => {
      let depth = 0;
      for (let i = 0; i < m.index; i += 1) {
        if (body[i] === "{") depth += 1;
        else if (body[i] === "}" && depth > 0) depth -= 1;
      }
      return depth === 0;
    })
    .pop();

  const decls = topLevel ? parseCssDeclarations(topLevel[3]!) : new Map<string, string>();
  for (const [prop, value] of Object.entries(css)) {
    if (value === "") decls.delete(prop);
    else decls.set(prop, value);
  }

  if (topLevel) {
    if (decls.size === 0) {
      return (
        body.slice(0, topLevel.index) +
        body.slice(topLevel.index + topLevel[0].length).replace(/^\n(?=\s*\n)/, "")
      );
    }
    const replacement = formatCssRule(selector, decls, topLevel[2]!);
    return (
      body.slice(0, topLevel.index) +
      topLevel[1]! +
      replacement +
      body.slice(topLevel.index + topLevel[0].length)
    );
  }

  if (decls.size === 0) return body;
  const head = body.trimEnd();
  return `${head}${head ? "\n\n" : ""}${formatCssRule(selector, decls)}\n`;
}

const applyCssFallback = Effect.fnUntraced(function* (
  realRoot: string,
  target: SandboxDesignTarget | undefined,
  css: Record<string, string> | undefined,
  preferredSourceFile: string | null,
  fallbackReason: string,
) {
  if (!css || Object.keys(css).length === 0) {
    return {
      ok: false as const,
      status: "skipped" as const,
      reason: `Applied live in preview. ${fallbackReason} (no CSS properties to fall back).`,
    };
  }

  const selector = buildSafeCssFallbackSelector(target);
  if (!selector) {
    return {
      ok: false as const,
      status: "unmatched" as const,
      reason: `Applied live in preview. ${fallbackReason} and no specific CSS selector is available.`,
    };
  }

  const sheetRelPath = yield* resolveFallbackStylesheet(realRoot, preferredSourceFile);
  if (!sheetRelPath) {
    return {
      ok: false as const,
      status: "skipped" as const,
      reason: `Applied live in preview. ${fallbackReason} and no project stylesheet was found for CSS fallback.`,
    };
  }

  const fs = yield* FileSystem.FileSystem;
  const fullSheetPath = yield* resolveContainedSourceFile(realRoot, sheetRelPath);
  const before = yield* fs
    .readFileString(fullSheetPath)
    .pipe(
      Effect.mapError(
        (cause) => new SandboxDesignApplyError({ message: "Failed to read stylesheet", cause }),
      ),
    );
  const after = upsertCssRule(before, selector, css);
  if (after === before) {
    return {
      ok: true as const,
      status: "css-fallback" as const,
      mode: "css-fallback" as const,
      written: [] as ReadonlyArray<string>,
      snapshots: [] as ReadonlyArray<SandboxDesignFileSnapshot>,
      resolvedAt: { file: sheetRelPath, line: 1, col: 1 },
      selector,
      fallbackReason,
    };
  }

  const { written, snapshots } = yield* writeChanges(realRoot, [
    { path: sheetRelPath, before, after },
  ]);
  const ruleIdx = after.lastIndexOf(selector);
  const resolvedAt =
    ruleIdx >= 0
      ? offsetToLiveAt(after, ruleIdx, sheetRelPath)
      : ({ file: sheetRelPath, line: 1, col: 1 } satisfies LiveAt);

  return {
    ok: true as const,
    status: "css-fallback" as const,
    mode: "css-fallback" as const,
    written,
    snapshots,
    resolvedAt,
    selector,
    fallbackReason,
  };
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
        status: "saved" as const,
        mode: "text-fallback" as const,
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
        status: "saved" as const,
        mode: "text-fallback" as const,
        written,
        snapshots,
        resolvedAt: offsetToLiveAt(after, match.index, relPath),
      };
    }
  }

  return null;
});

function normalizeExplicitAtFile(rawFile: string): string {
  let file = rawFile.trim();
  if (/^https?:\/\//i.test(file)) {
    try {
      const url = new URL(file);
      file = decodeURIComponent(url.pathname).replace(/^\/+/, "");
    } catch {
      return file;
    }
  } else if (file.startsWith("file:///")) {
    try {
      file = decodeURIComponent(file.slice("file://".length));
    } catch {
      file = file.slice("file://".length);
    }
    if (/^\/[A-Za-z]:\//.test(file)) {
      file = file.slice(1);
    }
  }
  if (file.startsWith("/@fs/")) {
    file = file.slice("/@fs/".length);
  }
  const queryIdx = file.indexOf("?");
  if (queryIdx >= 0) file = file.slice(0, queryIdx);
  return file;
}

function findTagOnLine(
  lines: ReadonlyArray<string>,
  lineNumber1: number,
  targetCol0: number,
  expectedTagLower?: string,
): number {
  const lineText = lines[lineNumber1 - 1];
  if (!lineText) return -1;
  const lineStart = lines.slice(0, lineNumber1 - 1).reduce((sum, l) => sum + l.length + 1, 0);
  let bestOffset = -1;
  let bestDist = Number.POSITIVE_INFINITY;
  for (let idx = lineText.indexOf("<"); idx >= 0; idx = lineText.indexOf("<", idx + 1)) {
    const nextCh = lineText[idx + 1];
    if (!nextCh || !/[A-Za-z]/.test(nextCh)) continue;
    if (expectedTagLower) {
      const tagMatch = lineText.slice(idx).match(/^<([A-Za-z][A-Za-z0-9_.-]*)/);
      const tag = tagMatch?.[1];
      if (!tag) continue;
      const isCustom = /^[A-Z]/.test(tag);
      if (!isCustom && tag.toLowerCase() !== expectedTagLower) continue;
    }
    const dist = Math.abs(idx - targetCol0);
    if (dist < bestDist) {
      bestDist = dist;
      bestOffset = lineStart + idx;
    }
  }
  return bestOffset;
}

function inspectTagAtLocation(
  source: string,
  at: LiveAt,
  options?: { readonly expectedTagName?: string; readonly searchNearbyLines?: boolean },
): {
  readonly at: LiveAt;
  readonly offset: number;
  readonly tagName: string;
  readonly isCustomComponent: boolean;
} | null {
  const expectedTagLower = options?.expectedTagName?.trim().toLowerCase() || undefined;
  const initial = offsetOf(source, at);
  let start = initial;
  const initialMatchesTag =
    start >= 0 &&
    source[start] === "<" &&
    (!expectedTagLower ||
      (() => {
        const m = source.slice(start, start + 64).match(/^<([A-Za-z][A-Za-z0-9_.-]*)/);
        const tag = m?.[1];
        if (!tag) return false;
        if (tag.toLowerCase() === expectedTagLower) return true;
        if (/^[A-Z]/.test(tag)) {
          // If the exact native HTML tag exists on the same line (e.g. `<button>...<ArrowRight /></button>`),
          // prefer the native tag over a nested PascalCase icon/child component.
          const lines = source.split("\n");
          const exactOnLine = findTagOnLine(
            lines,
            at.line,
            Math.max(0, at.col - 1),
            expectedTagLower,
          );
          return exactOnLine < 0;
        }
        return false;
      })());

  if (!initialMatchesTag) {
    const lines = source.split("\n");
    const targetCol = Math.max(0, at.col - 1);
    let bestOffset = findTagOnLine(lines, at.line, targetCol, expectedTagLower);
    if (bestOffset < 0 && options?.searchNearbyLines && expectedTagLower) {
      for (const delta of [1, -1, 2, -2, 3, -3]) {
        const candidateLine = at.line + delta;
        if (candidateLine < 1 || candidateLine > lines.length) continue;
        bestOffset = findTagOnLine(lines, candidateLine, targetCol, expectedTagLower);
        if (bestOffset >= 0) break;
      }
    }
    if (bestOffset < 0 && !expectedTagLower) {
      bestOffset = findTagOnLine(lines, at.line, targetCol);
    }
    if (bestOffset < 0) return null;
    start = bestOffset;
  }
  const end = openTagEnd(source, start);
  if (end < 0) return null;
  const openTag = source.slice(start, end + 1);
  const tagMatch = openTag.match(/^<([A-Za-z][A-Za-z0-9_.-]*)/);
  if (!tagMatch?.[1]) return null;
  const adjustedAt = start === initial ? at : offsetToLiveAt(source, start, at.file);
  return {
    at: adjustedAt,
    offset: start,
    tagName: tagMatch[1],
    isCustomComponent: /^[A-Z]/.test(tagMatch[1]),
  };
}

function inspectedMatchesTarget(
  fileSource: string,
  inspected: NonNullable<ReturnType<typeof inspectTagAtLocation>>,
  target: SandboxDesignTarget | undefined,
): boolean {
  if (!target) return true;
  if (
    target.tagName &&
    !inspected.isCustomComponent &&
    inspected.tagName.toLowerCase() !== target.tagName.trim().toLowerCase()
  ) {
    return false;
  }
  const tagEnd = openTagEnd(fileSource, inspected.offset);
  if (tagEnd < 0) return false;
  const openTag = fileSource.slice(inspected.offset, tagEnd + 1);
  if (
    inspected.isCustomComponent &&
    openTag.endsWith("/>") &&
    target.tagName &&
    /^[a-z]/.test(target.tagName.trim()) &&
    target.textPreview &&
    normalizeMatchText(target.textPreview).length >= 3 &&
    target.componentName !== inspected.tagName
  ) {
    return false;
  }
  if (!openTag.endsWith("/>") && target.textPreview) {
    const needle = normalizeMatchText(target.textPreview).slice(0, 36);
    if (needle.length >= 4) {
      const closeIdx = fileSource.indexOf(`</${inspected.tagName}>`, tagEnd + 1);
      if (closeIdx >= 0 && closeIdx - tagEnd <= 400) {
        const inner = fileSource.slice(tagEnd + 1, closeIdx);
        const hasDynamicExpr = /\{[^}]+\}/.test(inner);
        if (!hasDynamicExpr && inner.trim().length >= 3 && !textMatchesNeedle(inner, needle)) {
          return false;
        }
      }
    }
  }
  return true;
}

const UNRESOLVED_SOURCE_REASON =
  "Applied live in preview. Could not match a static JSX element on disk.";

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
        const targetPath = yield* resolveContainedSourceFile(realRoot, file).pipe(
          Effect.catchIf(
            (err) =>
              err.message === "Source file not found" ||
              err.message.startsWith("Unsupported source file extension"),
            () => Effect.succeed(""),
          ),
        );
        if (!targetPath) return null;
        return yield* fs.readFileString(targetPath).pipe(Effect.orElseSucceed(() => null));
      }),
    );

  const resolveExplicitOrWorkspaceTarget = Effect.fnUntraced(function* (
    explicitAt: LiveAt | undefined,
    target: SandboxDesignTarget | undefined,
    previewUrl?: string,
    preferredFileHint?: string,
  ) {
    let preferredFile: string | undefined = preferredFileHint;
    if (explicitAt) {
      const normalizedFile = normalizeExplicitAtFile(explicitAt.file);
      const isNodeModules = /(?:^|[\\/])node_modules(?:[\\/]|$)/.test(normalizedFile);
      if (!isNodeModules) {
        const candidateFile =
          !target || !normalizedFile.startsWith("/")
            ? normalizedFile
            : normalizedFile.replace(/^\/+/, "");
        let resolvedPath = yield* resolveContainedSourceFile(realRoot, candidateFile).pipe(
          Effect.catch((err) => {
            // Preserve strict containment failure when explicit `at` is used without target fallback.
            if (!target) return Effect.fail(err);
            return Effect.succeed("");
          }),
        );
        if (!resolvedPath && target) {
          // Support monorepos where Vite serves `/src/...` from a sub-package like `apps/web/src/...`.
          const suffix = candidateFile.replace(/\\/g, "/").replace(/^\/+/, "");
          if (suffix && !pathSvc.isAbsolute(candidateFile) && !/^[A-Za-z]:\//.test(suffix)) {
            const workspaceFiles = yield* walkWorkspaceFiles(realRoot, TEXT_FALLBACK_EXTENSIONS);
            const suffixMatch = workspaceFiles.find(
              (rel) => rel === suffix || rel.endsWith(`/${suffix}`),
            );
            if (suffixMatch) {
              resolvedPath = yield* resolveContainedSourceFile(realRoot, suffixMatch).pipe(
                Effect.orElseSucceed(() => ""),
              );
            }
          }
        }
        if (!resolvedPath) {
          return { kind: "mismatch" as const, reportedFile: normalizedFile };
        }
        const relFile = pathSvc.relative(realRoot, resolvedPath).replace(/\\/g, "/");
        preferredFile = relFile;
        const fileSource = yield* fs
          .readFileString(resolvedPath)
          .pipe(Effect.orElseSucceed(() => ""));
        let inspected = inspectTagAtLocation(
          fileSource,
          {
            file: relFile,
            line: explicitAt.line,
            col: explicitAt.col,
          },
          target?.tagName ? { expectedTagName: target.tagName } : undefined,
        );
        if ((!inspected || !inspectedMatchesTarget(fileSource, inspected, target)) && previewUrl) {
          const mapped = yield* Effect.tryPromise({
            try: () =>
              resolveViaDevServerSourceMap(
                previewUrl,
                explicitAt.file,
                explicitAt.line,
                explicitAt.col,
              ),
            catch: () => null,
          }).pipe(Effect.orElseSucceed(() => null));
          if (mapped) {
            inspected = inspectTagAtLocation(
              fileSource,
              {
                file: relFile,
                line: mapped.line,
                col: mapped.col,
              },
              {
                ...(target?.tagName ? { expectedTagName: target.tagName } : {}),
                searchNearbyLines: true,
              },
            );
          }
        }
        if (inspected && inspectedMatchesTarget(fileSource, inspected, target)) {
          // If explicit `at` points inside a reusable wrapper component whose open tag
          // doesn't contain the element's className, prefer a matching callsite in the workspace.
          if (!inspected.isCustomComponent && target?.componentName && target.className) {
            const tagEnd = openTagEnd(fileSource, inspected.offset);
            const openTag = tagEnd >= 0 ? fileSource.slice(inspected.offset, tagEnd + 1) : "";
            const semanticClasses = target.className
              .split(/\s+/)
              .filter((tok) => tok.length >= 2 && isSemanticClassToken(tok));
            const openTagHasClass = semanticClasses.some((tok) => openTag.includes(tok));
            if (semanticClasses.length > 0 && !openTagHasClass) {
              const callsite = yield* resolveTargetInWorkspace(realRoot, target, preferredFile);
              if (callsite && callsite.isCustomComponent) {
                return { kind: "resolved" as const, target: callsite };
              }
            }
          }
          return {
            kind: "resolved" as const,
            target: {
              at: inspected.at,
              tagName: inspected.tagName,
              isCustomComponent: inspected.isCustomComponent,
              fileSource,
              offset: inspected.offset,
            },
          };
        }
        if (!target) {
          return {
            kind: "resolved" as const,
            target: {
              at: { file: relFile, line: explicitAt.line, col: explicitAt.col },
              tagName: "",
              isCustomComponent: false,
              fileSource,
              offset: Math.max(0, offsetOf(fileSource, explicitAt)),
            },
          };
        }
      }
    }
    if (!target) return null;
    const matched = yield* resolveTargetInWorkspace(realRoot, target, preferredFile);
    return matched ? { kind: "resolved" as const, target: matched } : null;
  });

  const formatWorkspaceMismatchReason = (reportedFile: string) =>
    `Applied live in preview only. Source file "${reportedFile}" was not found in workspace "${realRoot}". Open the matching project to save changes to disk.`;

  if (payload.kind === "style") {
    const resolution = yield* resolveExplicitOrWorkspaceTarget(
      payload.at,
      payload.target,
      payload.previewUrl,
    );
    if (resolution?.kind === "mismatch") {
      return {
        ok: false as const,
        status: "unmatched" as const,
        reason: formatWorkspaceMismatchReason(resolution.reportedFile),
      };
    }
    const resolved = resolution?.target ?? null;
    if (!resolved) {
      if (payload.css && Object.keys(payload.css).length > 0) {
        return yield* applyCssFallback(
          realRoot,
          payload.target,
          payload.css,
          null,
          "Could not match a static JSX element on disk",
        );
      }
      return { ok: false as const, status: "unmatched" as const, reason: UNRESOLVED_SOURCE_REASON };
    }

    const tailwindProject = yield* isTailwindWorkspace(realRoot, resolved.at.file);
    const hasCssPayload = Boolean(payload.css && Object.keys(payload.css).length > 0);
    let unsafeJsxReason: string | null = null;

    if (resolved.fileSource && isInsideMapCallback(resolved.fileSource, resolved.offset)) {
      unsafeJsxReason = "Element is rendered inside a .map() loop";
    } else if (resolved.isCustomComponent && resolved.fileSource) {
      if (hasCssPayload && tailwindProject) {
        const forwardsClassName = yield* componentAcceptsProp(
          realRoot,
          resolved.at.file,
          resolved.fileSource,
          resolved.tagName,
          "className",
        );
        const forwardsStyle = yield* componentAcceptsProp(
          realRoot,
          resolved.at.file,
          resolved.fileSource,
          resolved.tagName,
          "style",
        );
        if (!forwardsClassName && !forwardsStyle) {
          unsafeJsxReason = `<${resolved.tagName}> does not forward className or style`;
        }
      } else {
        const propToCheck = hasCssPayload ? "style" : "className";
        const forwards = yield* componentAcceptsProp(
          realRoot,
          resolved.at.file,
          resolved.fileSource,
          resolved.tagName,
          propToCheck,
        );
        if (!forwards) {
          unsafeJsxReason = `<${resolved.tagName}> does not forward ${propToCheck}`;
        }
      }
    }

    if (unsafeJsxReason) {
      return yield* applyCssFallback(
        realRoot,
        payload.target,
        payload.css,
        resolved.at.file,
        unsafeJsxReason,
      );
    }

    if (payload.css && Object.keys(payload.css).length > 0) {
      const css = { ...payload.css };

      if (tailwindProject) {
        const acceptsClassName =
          !resolved.isCustomComponent ||
          !resolved.fileSource ||
          (yield* componentAcceptsProp(
            realRoot,
            resolved.at.file,
            resolved.fileSource,
            resolved.tagName,
            "className",
          ));

        if (acceptsClassName) {
          const originalSource =
            resolved.fileSource || (yield* Effect.promise(() => read(resolved.at.file))) || "";
          const openTagSnippet = (() => {
            const start = offsetOf(originalSource, resolved.at);
            const end = start >= 0 ? openTagEnd(originalSource, start) : -1;
            return end >= 0 ? originalSource.slice(start, end + 1) : "";
          })();
          const tailwindCss: Record<string, string> = { ...css };
          let preserveLayoutHide = false;
          // Preserve existing flex/grid/inline display classes when hiding so unhiding restores layout.
          if (
            tailwindCss.display === "none" &&
            /\b(?:flex|inline-flex|grid|inline-grid|inline-block|inline|contents|flow-root)\b/.test(
              openTagSnippet,
            )
          ) {
            delete tailwindCss.display;
            preserveLayoutHide = true;
          }
          const twResult = yield* Effect.tryPromise({
            try: () => stylePatchCss(read, resolved.at, tailwindCss),
            catch: (cause) =>
              new SandboxDesignApplyError({
                message: cause instanceof Error ? cause.message : String(cause),
                cause,
              }),
          });
          if (preserveLayoutHide) {
            twResult.remainingCss.display = "none";
          }

          if (twResult.patchedProps.length > 0) {
            let currentAfter = twResult.files[0]?.after ?? originalSource;
            const clearInline: Record<string, string> = {};
            for (const patchedProp of twResult.patchedProps) {
              clearInline[patchedProp] = "";
            }
            const remainingKeys = Object.keys(twResult.remainingCss);
            const hasStyleLiteral = /\sstyle=/.test(
              (() => {
                const start = offsetOf(currentAfter, resolved.at);
                const end = start >= 0 ? openTagEnd(currentAfter, start) : -1;
                return end >= 0 ? currentAfter.slice(start, end + 1) : "";
              })(),
            );

            if (hasStyleLiteral || remainingKeys.length > 0) {
              const acceptsStyle =
                !resolved.isCustomComponent ||
                !resolved.fileSource ||
                (yield* componentAcceptsProp(
                  realRoot,
                  resolved.at.file,
                  resolved.fileSource,
                  resolved.tagName,
                  "style",
                ));
              const inlineUpdates: Record<string, string> = {
                ...(hasStyleLiteral ? clearInline : {}),
                ...(acceptsStyle ? twResult.remainingCss : {}),
              };
              if (Object.keys(inlineUpdates).length > 0) {
                const memRead: ReadFile = async (file) =>
                  file === resolved.at.file ? currentAfter : read(file);
                const inlineRes = yield* Effect.tryPromise({
                  try: () => styleAttr(memRead, resolved.at, inlineUpdates),
                  catch: (cause) =>
                    new SandboxDesignApplyError({
                      message: cause instanceof Error ? cause.message : String(cause),
                      cause,
                    }),
                });
                if (inlineRes.ok) {
                  currentAfter = inlineRes.change.after;
                }
              }
            }

            if (currentAfter === originalSource) {
              return {
                ok: true as const,
                status: "saved" as const,
                mode: "jsx" as const,
                written: [] as ReadonlyArray<string>,
                snapshots: [] as ReadonlyArray<SandboxDesignFileSnapshot>,
                resolvedAt: resolved.at,
              };
            }
            const { written, snapshots } = yield* writeChanges(realRoot, [
              { path: resolved.at.file, before: originalSource, after: currentAfter },
            ]);
            return {
              ok: true as const,
              status: "saved" as const,
              mode: "jsx" as const,
              written,
              snapshots,
              resolvedAt: resolved.at,
            };
          }
        }
      }

      if (resolved.isCustomComponent && resolved.fileSource) {
        const acceptsStyle = yield* componentAcceptsProp(
          realRoot,
          resolved.at.file,
          resolved.fileSource,
          resolved.tagName,
          "style",
        );
        if (!acceptsStyle) {
          return yield* applyCssFallback(
            realRoot,
            payload.target,
            payload.css,
            resolved.at.file,
            `<${resolved.tagName}> does not forward style`,
          );
        }
      }

      const result = yield* Effect.tryPromise({
        try: () => styleAttr(read, resolved.at, css),
        catch: (cause) =>
          new SandboxDesignApplyError({
            message: cause instanceof Error ? cause.message : String(cause),
            cause,
          }),
      });
      if (!result.ok) {
        return yield* applyCssFallback(
          realRoot,
          payload.target,
          payload.css,
          resolved.at.file,
          result.reason,
        );
      }
      const { written, snapshots } = yield* writeChanges(realRoot, [result.change]);
      return {
        ok: true as const,
        status: "saved" as const,
        mode: "jsx" as const,
        written,
        snapshots,
        resolvedAt: resolved.at,
      };
    }

    if (!payload.change) {
      return { ok: false as const, status: "skipped" as const, reason: "Missing style change." };
    }
    const change = payload.change;
    const result = yield* Effect.tryPromise({
      try: () => stylePatch(read, resolved.at, change as LiveChange),
      catch: (cause) =>
        new SandboxDesignApplyError({
          message: cause instanceof Error ? cause.message : String(cause),
          cause,
        }),
    });
    if (result.files.length === 0) {
      if (change.prop && change.prop !== "class" && change.value.trim().length > 0) {
        if (tailwindProject) {
          const twFallback = yield* Effect.tryPromise({
            try: () => stylePatchCss(read, resolved.at, { [change.prop]: change.value }),
            catch: (cause) =>
              new SandboxDesignApplyError({
                message: cause instanceof Error ? cause.message : String(cause),
                cause,
              }),
          });
          if (twFallback.files.length > 0) {
            const { written, snapshots } = yield* writeChanges(realRoot, twFallback.files);
            return {
              ok: true as const,
              status: "saved" as const,
              mode: "jsx" as const,
              written,
              snapshots,
              resolvedAt: resolved.at,
            };
          }
        }
        const inlineFallback = yield* Effect.tryPromise({
          try: () => styleAttr(read, resolved.at, { [change.prop]: change.value }),
          catch: (cause) =>
            new SandboxDesignApplyError({
              message: cause instanceof Error ? cause.message : String(cause),
              cause,
            }),
        });
        if (inlineFallback.ok) {
          const { written, snapshots } = yield* writeChanges(realRoot, [inlineFallback.change]);
          return {
            ok: true as const,
            status: "saved" as const,
            mode: "jsx" as const,
            written,
            snapshots,
            resolvedAt: resolved.at,
          };
        }
      }
      return {
        ok: false as const,
        status: "skipped" as const,
        reason: result.skipped[0] ?? "No matching element or style change.",
      };
    }
    const { written, snapshots } = yield* writeChanges(realRoot, result.files);
    return {
      ok: true as const,
      status: "saved" as const,
      mode: "jsx" as const,
      written,
      snapshots,
      resolvedAt: resolved.at,
    };
  }

  if (payload.kind === "text") {
    const resolution = yield* resolveExplicitOrWorkspaceTarget(
      payload.at,
      payload.target,
      payload.previewUrl,
    );
    if (resolution?.kind === "mismatch") {
      return {
        ok: false as const,
        status: "unmatched" as const,
        reason: formatWorkspaceMismatchReason(resolution.reportedFile),
      };
    }
    const resolved = resolution?.target ?? null;
    if (resolved) {
      const result = yield* Effect.tryPromise({
        try: () => literalText(read, resolved.at, payload.value, payload.was, payload.instance),
        catch: (cause) =>
          new SandboxDesignApplyError({
            message: cause instanceof Error ? cause.message : String(cause),
            cause,
          }),
      });
      if (result.ok) {
        const { written, snapshots } = yield* writeChanges(realRoot, result.changes);
        return {
          ok: true as const,
          status: "saved" as const,
          mode: "jsx" as const,
          written,
          snapshots,
          resolvedAt: resolved.at,
        };
      }
    }
    if (payload.was) {
      const fallback = yield* replaceTextLiteralFallback(
        realRoot,
        resolved?.at.file ?? null,
        payload.target,
        payload.was,
        payload.value,
      );
      if (fallback) {
        return fallback;
      }
    }
    return { ok: false as const, status: "unmatched" as const, reason: UNRESOLVED_SOURCE_REASON };
  }

  if (payload.kind === "image") {
    const resolution = yield* resolveExplicitOrWorkspaceTarget(
      payload.at,
      payload.target,
      payload.previewUrl,
    );
    if (resolution?.kind === "mismatch") {
      return {
        ok: false as const,
        status: "unmatched" as const,
        reason: formatWorkspaceMismatchReason(resolution.reportedFile),
      };
    }
    const resolved = resolution?.target ?? null;
    if (!resolved) {
      return { ok: false as const, status: "unmatched" as const, reason: UNRESOLVED_SOURCE_REASON };
    }
    const result = yield* Effect.tryPromise({
      try: () => patchImageSrc(read, resolved.at, payload.imageSrc),
      catch: (cause) =>
        new SandboxDesignApplyError({
          message: cause instanceof Error ? cause.message : String(cause),
          cause,
        }),
    });
    if (!result.ok) {
      return { ok: false as const, status: "skipped" as const, reason: result.reason };
    }
    const { written, snapshots } = yield* writeChanges(realRoot, [result.change]);
    return {
      ok: true as const,
      status: "saved" as const,
      mode: "jsx" as const,
      written,
      snapshots,
      resolvedAt: resolved.at,
    };
  }

  if (payload.kind === "insert") {
    const resolution = yield* resolveExplicitOrWorkspaceTarget(
      payload.at,
      payload.target,
      payload.previewUrl,
    );
    if (resolution?.kind === "mismatch") {
      return {
        ok: false as const,
        status: "unmatched" as const,
        reason: formatWorkspaceMismatchReason(resolution.reportedFile),
      };
    }
    const resolved = resolution?.target ?? null;
    if (!resolved) {
      return { ok: false as const, status: "unmatched" as const, reason: UNRESOLVED_SOURCE_REASON };
    }
    const ext = pathSvc.extname(resolved.at.file).toLowerCase();
    const snippetFormat =
      ext === ".html" || ext === ".svelte" || ext === ".vue" || ext === ".astro" ? "html" : "jsx";
    const snippet = buildInsertSnippet(payload.elementKind, snippetFormat, {
      text: payload.text,
      imageSrc: payload.imageSrc,
    });
    const result = yield* Effect.tryPromise({
      try: () => insertSnippetAt(read, resolved.at, snippet, (payload.place ?? "after") as Place),
      catch: (cause) =>
        new SandboxDesignApplyError({
          message: cause instanceof Error ? cause.message : String(cause),
          cause,
        }),
    });
    if (!result.ok) {
      return { ok: false as const, status: "skipped" as const, reason: result.reason };
    }
    const { written, snapshots } = yield* writeChanges(realRoot, [result.change]);
    return {
      ok: true as const,
      status: "saved" as const,
      mode: "jsx" as const,
      written,
      snapshots,
      resolvedAt: resolved.at,
    };
  }

  if (payload.kind === "duplicate" || payload.kind === "delete") {
    const resolution = yield* resolveExplicitOrWorkspaceTarget(
      payload.at,
      payload.target,
      payload.previewUrl,
    );
    if (resolution?.kind === "mismatch") {
      return {
        ok: false as const,
        status: "unmatched" as const,
        reason: formatWorkspaceMismatchReason(resolution.reportedFile),
      };
    }
    const resolved = resolution?.target ?? null;
    if (!resolved) {
      return { ok: false as const, status: "unmatched" as const, reason: UNRESOLVED_SOURCE_REASON };
    }
    const DYNAMIC_LIST_REASON =
      "Dynamic list item: style freely here, or ask AI to change structure";
    if (resolved.fileSource && isInsideMapCallback(resolved.fileSource, resolved.offset)) {
      return {
        ok: false as const,
        status: "skipped" as const,
        reason: DYNAMIC_LIST_REASON,
      };
    }
    const result = yield* Effect.tryPromise({
      try: () =>
        payload.kind === "duplicate"
          ? duplicateNode(read, resolved.at)
          : deleteNode(read, resolved.at),
      catch: (cause) =>
        new SandboxDesignApplyError({
          message: cause instanceof Error ? cause.message : String(cause),
          cause,
        }),
    });
    if (!result.ok) {
      const isDynamic = result.reason.includes(".map()") || result.reason.includes("{#each}");
      return {
        ok: false as const,
        status: "skipped" as const,
        reason: isDynamic ? DYNAMIC_LIST_REASON : result.reason,
      };
    }
    const { written, snapshots } = yield* writeChanges(realRoot, [result.change]);
    return {
      ok: true as const,
      status: "saved" as const,
      mode: "jsx" as const,
      written,
      snapshots,
      resolvedAt: resolved.at,
    };
  }

  if (payload.kind === "remove-class") {
    const resolution = yield* resolveExplicitOrWorkspaceTarget(
      payload.at,
      payload.target,
      payload.previewUrl,
    );
    if (resolution?.kind === "mismatch") {
      return {
        ok: false as const,
        status: "unmatched" as const,
        reason: formatWorkspaceMismatchReason(resolution.reportedFile),
      };
    }
    const resolved = resolution?.target ?? null;
    if (!resolved) {
      return { ok: false as const, status: "unmatched" as const, reason: UNRESOLVED_SOURCE_REASON };
    }
    const result = yield* Effect.tryPromise({
      try: () => removeClassToken(read, resolved.at, payload.className),
      catch: (cause) =>
        new SandboxDesignApplyError({
          message: cause instanceof Error ? cause.message : String(cause),
          cause,
        }),
    });
    if (result.files.length === 0) {
      return {
        ok: false as const,
        status: "skipped" as const,
        reason: result.skipped[0] ?? `Class "${payload.className}" was not found on this element.`,
      };
    }
    const { written, snapshots } = yield* writeChanges(realRoot, result.files);
    return {
      ok: true as const,
      status: "saved" as const,
      mode: "jsx" as const,
      written,
      snapshots,
      resolvedAt: resolved.at,
    };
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
    return {
      ok: true as const,
      status: "saved" as const,
      mode: "restore" as const,
      written,
      snapshots,
      resolvedAt: undefined,
    };
  }

  if (payload.kind === "reorder-sibling") {
    const resolution = yield* resolveExplicitOrWorkspaceTarget(
      payload.at,
      payload.target,
      payload.previewUrl,
    );
    if (resolution?.kind === "mismatch") {
      return {
        ok: false as const,
        status: "unmatched" as const,
        reason: formatWorkspaceMismatchReason(resolution.reportedFile),
      };
    }
    const resolved = resolution?.target ?? null;
    if (!resolved) {
      return { ok: false as const, status: "unmatched" as const, reason: UNRESOLVED_SOURCE_REASON };
    }
    const DYNAMIC_LIST_REASON =
      "Dynamic list item: style freely here, or ask AI to change structure";
    if (resolved.fileSource && isInsideMapCallback(resolved.fileSource, resolved.offset)) {
      return {
        ok: false as const,
        status: "skipped" as const,
        reason: DYNAMIC_LIST_REASON,
      };
    }
    const result = yield* Effect.tryPromise({
      try: async () => {
        if (typeof payload.toIndex === "number" && Number.isInteger(payload.toIndex)) {
          return await reorderSiblingToIndex(read, resolved.at, payload.toIndex, payload.fromIndex);
        }
        if (payload.direction) {
          return await reorderSibling(read, resolved.at, payload.direction);
        }
        return { ok: false as const, reason: "Missing reorder target." };
      },
      catch: (cause) =>
        new SandboxDesignApplyError({
          message: cause instanceof Error ? cause.message : String(cause),
          cause,
        }),
    });
    if (!result.ok) {
      const isDynamic = result.reason.includes(".map()") || result.reason.includes("{#each}");
      return {
        ok: false as const,
        status: "skipped" as const,
        reason: isDynamic ? DYNAMIC_LIST_REASON : result.reason,
      };
    }
    const { written, snapshots } = yield* writeChanges(realRoot, [result.change]);
    return {
      ok: true as const,
      status: "saved" as const,
      mode: "jsx" as const,
      written,
      snapshots,
      resolvedAt: resolved.at,
    };
  }

  const fromResolution = yield* resolveExplicitOrWorkspaceTarget(
    payload.from,
    payload.fromTarget,
    payload.previewUrl,
  );
  if (fromResolution?.kind === "mismatch") {
    return {
      ok: false as const,
      status: "unmatched" as const,
      reason: formatWorkspaceMismatchReason(fromResolution.reportedFile),
    };
  }
  const fromResolved = fromResolution?.target ?? null;
  if (!fromResolved) {
    return { ok: false as const, status: "unmatched" as const, reason: UNRESOLVED_SOURCE_REASON };
  }

  const toResolution = yield* resolveExplicitOrWorkspaceTarget(
    payload.to,
    payload.toTarget,
    payload.previewUrl,
    fromResolved.at.file,
  );
  if (toResolution?.kind === "mismatch") {
    return {
      ok: false as const,
      status: "unmatched" as const,
      reason: formatWorkspaceMismatchReason(toResolution.reportedFile),
    };
  }
  const toResolved = toResolution?.target ?? null;
  if (!toResolved) {
    return { ok: false as const, status: "unmatched" as const, reason: UNRESOLVED_SOURCE_REASON };
  }

  const DYNAMIC_MOVE_REASON = "Dynamic list item: style freely here, or ask AI to change structure";
  if (
    fromResolved.fileSource &&
    isInsideMapCallback(fromResolved.fileSource, fromResolved.offset)
  ) {
    return {
      ok: false as const,
      status: "skipped" as const,
      reason: DYNAMIC_MOVE_REASON,
    };
  }

  const result = yield* Effect.tryPromise({
    try: () => moveAcross(read, fromResolved.at, toResolved.at, payload.place as Place),
    catch: (cause) =>
      new SandboxDesignApplyError({
        message: cause instanceof Error ? cause.message : String(cause),
        cause,
      }),
  });
  if (!result.ok) {
    const isDynamic = result.reason.includes(".map()") || result.reason.includes("{#each}");
    return {
      ok: false as const,
      status: "skipped" as const,
      reason: isDynamic ? DYNAMIC_MOVE_REASON : result.reason,
    };
  }
  const { written, snapshots } = yield* writeChanges(realRoot, result.changes);
  return {
    ok: true as const,
    status: "saved" as const,
    mode: "jsx" as const,
    written,
    snapshots,
    resolvedAt: fromResolved.at,
  };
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
