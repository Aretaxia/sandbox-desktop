import type {
  SandboxDesignSaveOutcome,
  SandboxDesignSessionState,
  SandboxDesignStatePatch,
} from "@t3tools/contracts";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as PubSub from "effect/PubSub";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";

export class SandboxDesignWorkspaceLockError extends Schema.TaggedError<SandboxDesignWorkspaceLockError>()(
  "SandboxDesignWorkspaceLockError",
  {
    message: Schema.String,
  },
) {}

export interface SandboxDesignStateEvent {
  readonly threadId: string;
  readonly state: SandboxDesignSessionState;
}

export interface SandboxDesignSelfTestContext {
  readonly selfTestEnabled: boolean;
  readonly sandboxDesktopProjectId?: string | undefined;
  readonly sandboxDesktopTitle?: string | undefined;
  readonly selfTestHint?: string | undefined;
}

const DEFAULT_STATE = (updatedAt: string): SandboxDesignSessionState => ({
  version: 0,
  mode: "code",
  dragMode: "blocks",
  viewport: "fill",
  previewUrl: null,
  tabId: null,
  workspaceRoot: null,
  selectedElement: null,
  lastOutcome: null,
  updatedAt,
});

function normalizePathForCompare(value: string, platform: string): string {
  const normalized = value.replaceAll("\\", "/").replace(/\/+$/, "");
  return platform === "win32" ? normalized.toLowerCase() : normalized;
}

function isInsideDirectory(candidate: string, parent: string, platform: string): boolean {
  const normCandidate = normalizePathForCompare(candidate, platform);
  const normParent = normalizePathForCompare(parent, platform);
  if (!normParent) return false;
  return normCandidate === normParent || normCandidate.startsWith(`${normParent}/`);
}

export function isAppBundlePath(
  workspaceRoot: string,
  input: {
    readonly platform: string;
    readonly resourcesPath?: string | undefined;
    readonly execPath?: string | undefined;
  },
): boolean {
  const norm = normalizePathForCompare(workspaceRoot, input.platform);
  const lower = norm.toLowerCase();
  if (lower.includes(".asar") || lower.includes(".app/contents/resources")) {
    return true;
  }
  if (
    input.resourcesPath &&
    isInsideDirectory(workspaceRoot, input.resourcesPath, input.platform)
  ) {
    return true;
  }
  if (input.execPath) {
    const execLower = normalizePathForCompare(input.execPath, input.platform).toLowerCase();
    const isInstalledDesktopBinary =
      execLower.includes("/programs/sandbox/") ||
      execLower.includes("/programs/t3code/") ||
      execLower.includes(".app/contents/macos/");
    if (isInstalledDesktopBinary) {
      const execNorm = normalizePathForCompare(input.execPath, input.platform);
      const execDir = execNorm.slice(0, execNorm.lastIndexOf("/"));
      if (execDir && isInsideDirectory(workspaceRoot, execDir, input.platform)) {
        return true;
      }
    }
  }
  return false;
}

export function buildSelfTestHint(input: {
  readonly sandboxDesktopProjectId?: string | undefined;
  readonly sandboxDesktopTitle?: string | undefined;
}): string {
  const projectRef = input.sandboxDesktopProjectId
    ? `"${input.sandboxDesktopTitle ?? "Sandbox Desktop"}" (projectId: ${input.sandboxDesktopProjectId})`
    : '"Sandbox Desktop"';
  return `Self-Test & Auto-Fix Sandbox is enabled. If a sandbox_design_* tool fails, returns unmatched/skipped unexpectedly, or misbehaves, report the exact tool input/output and hand off the bug fix to a thread in the ${projectRef} project.`;
}

export class SandboxDesignService extends Context.Service<
  SandboxDesignService,
  {
    readonly getState: (threadId: string) => Effect.Effect<SandboxDesignSessionState>;
    readonly updateState: (
      threadId: string,
      patch: SandboxDesignStatePatch,
    ) => Effect.Effect<SandboxDesignSessionState>;
    readonly recordOutcome: (
      threadId: string,
      outcome: Omit<SandboxDesignSaveOutcome, "updatedAt">,
    ) => Effect.Effect<SandboxDesignSessionState>;
    readonly subscribe: (threadId: string) => Stream.Stream<SandboxDesignSessionState>;
    readonly assertWorkspaceAllowed: (
      workspaceRoot: string,
    ) => Effect.Effect<string, SandboxDesignWorkspaceLockError>;
  }
>()("t3/preview/SandboxDesignService") {}

export const make = Effect.gen(function* () {
  const path = yield* Path.Path;
  const platform = yield* HostProcess.Platform;
  const statesRef = yield* Ref.make(new Map<string, SandboxDesignSessionState>());
  const pubsub = yield* PubSub.unbounded<SandboxDesignStateEvent>();

  const nowIso = Effect.map(DateTime.now, DateTime.formatIso);

  const getState = Effect.fn("SandboxDesignService.getState")(function* (threadId: string) {
    const existing = (yield* Ref.get(statesRef)).get(threadId);
    if (existing) return existing;
    return DEFAULT_STATE(yield* nowIso);
  });

  const updateState = Effect.fn("SandboxDesignService.updateState")(function* (
    threadId: string,
    patch: SandboxDesignStatePatch,
  ) {
    const updatedAt = yield* nowIso;
    const next = yield* Ref.modify(statesRef, (map) => {
      const current = map.get(threadId) ?? DEFAULT_STATE(updatedAt);
      const updated: SandboxDesignSessionState = {
        version: current.version + 1,
        mode: patch.mode ?? current.mode,
        dragMode: patch.dragMode ?? current.dragMode,
        viewport: patch.viewport ?? current.viewport,
        previewUrl: patch.previewUrl !== undefined ? patch.previewUrl : current.previewUrl,
        tabId: patch.tabId !== undefined ? patch.tabId : current.tabId,
        workspaceRoot:
          patch.workspaceRoot !== undefined ? patch.workspaceRoot : current.workspaceRoot,
        selectedElement:
          patch.selectedElement !== undefined ? patch.selectedElement : current.selectedElement,
        lastOutcome: patch.lastOutcome !== undefined ? patch.lastOutcome : current.lastOutcome,
        updatedAt,
      };
      const nextMap = new Map(map);
      nextMap.set(threadId, updated);
      return [updated, nextMap] as const;
    });
    yield* PubSub.publish(pubsub, { threadId, state: next });
    return next;
  });

  const recordOutcome = Effect.fn("SandboxDesignService.recordOutcome")(function* (
    threadId: string,
    outcome: Omit<SandboxDesignSaveOutcome, "updatedAt">,
  ) {
    const updatedAt = yield* nowIso;
    return yield* updateState(threadId, {
      lastOutcome: {
        ...outcome,
        updatedAt,
      },
    });
  });

  const subscribe = (threadId: string): Stream.Stream<SandboxDesignSessionState> =>
    Stream.fromPubSub(pubsub).pipe(
      Stream.filter((event) => event.threadId === threadId),
      Stream.map((event) => event.state),
    );

  const assertWorkspaceAllowed = Effect.fn("SandboxDesignService.assertWorkspaceAllowed")(
    function* (workspaceRoot: string) {
      const trimmed = workspaceRoot.trim();
      if (!trimmed || trimmed.includes("\0") || !path.isAbsolute(trimmed)) {
        return yield* new SandboxDesignWorkspaceLockError({
          message: "Active thread has no valid absolute workspaceRoot for Design Mode writes.",
        });
      }
      const resourcesPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath;
      const execPath = process.execPath;
      if (isAppBundlePath(trimmed, { platform, resourcesPath, execPath })) {
        return yield* new SandboxDesignWorkspaceLockError({
          message:
            "Refused to write into the installed app bundle. sandbox_design_* tools may only write inside the active thread's workspaceRoot.",
        });
      }
      return trimmed;
    },
  );

  return SandboxDesignService.of({
    getState,
    updateState,
    recordOutcome,
    subscribe,
    assertWorkspaceAllowed,
  });
});

export const layer = Layer.effect(SandboxDesignService, make);
