import {
  OrchestratorMcpFailure,
  type SandboxDesignSelectedElement,
  type SandboxDesignSessionState,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as PreviewManager from "../../../preview/Manager.ts";
import * as SandboxDesignService from "../../../preview/SandboxDesignService.ts";
import * as ServerBrowser from "../../../preview/ServerBrowser.ts";
import * as ProjectService from "../../../project/ProjectService.ts";
import { applySandboxDesignEdit } from "../../../sandboxDesignApply.ts";
import * as ServerSettings from "../../../serverSettings.ts";
import { requireThreadMcpCapability } from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import * as PreviewAutomationBroker from "../../PreviewAutomationBroker.ts";
import { SandboxDesignToolkit } from "./tools.ts";

interface LayerNodeLike {
  readonly selector?: string;
  readonly tagName?: string;
  readonly componentName?: string | null;
  readonly textPreview?: string | null;
  readonly children?: ReadonlyArray<LayerNodeLike>;
}

function findLayerSelectorByText(
  layers: ReadonlyArray<LayerNodeLike>,
  needle: string,
): string | null {
  const query = needle.trim().toLowerCase();
  if (!query) return null;
  const walk = (nodes: ReadonlyArray<LayerNodeLike>): string | null => {
    for (const node of nodes) {
      const haystacks = [node.textPreview, node.componentName, node.tagName, node.selector].filter(
        (value): value is string => typeof value === "string" && value.length > 0,
      );
      if (node.selector && haystacks.some((value) => value.toLowerCase().includes(query))) {
        return node.selector;
      }
      if (node.children && node.children.length > 0) {
        const match = walk(node.children);
        if (match) return match;
      }
    }
    return null;
  };
  return walk(layers);
}

function toSelectedElement(
  picked: ServerBrowser.ServerBrowserDesignPickedElement,
): SandboxDesignSelectedElement {
  return {
    selector: picked.selector ?? "",
    tagName: picked.tagName,
    componentName: picked.componentName ?? null,
    className: picked.className ?? null,
    textPreview: picked.textPreview ?? null,
    source: picked.source ?? null,
    rect: picked.rect
      ? {
          x: picked.rect.left,
          y: picked.rect.top,
          width: picked.rect.width,
          height: picked.rect.height,
        }
      : null,
  };
}

function resolveTabUrl(
  tab: { readonly navStatus?: { readonly _tag: string; readonly url?: string } } | null,
): string | null {
  if (!tab?.navStatus) return null;
  return typeof tab.navStatus.url === "string" ? tab.navStatus.url : null;
}

const resolveThreadWorkspaceRoot = Effect.fn("SandboxDesignToolkit.resolveThreadWorkspaceRoot")(
  function* (
    threadId: Parameters<
      ThreadManagementService.ThreadManagementService["Service"]["getThreadShell"]
    >[0],
  ) {
    const threads = yield* ThreadManagementService.ThreadManagementService;
    const projects = yield* ProjectService.ProjectService;
    const shell = yield* threads.getThreadShell(threadId).pipe(Effect.option);
    if (Option.isNone(shell) || shell.value === null) return null;
    if (shell.value.worktreePath) {
      return shell.value.worktreePath;
    }
    const project = yield* projects
      .getById(shell.value.projectId)
      .pipe(Effect.orElseSucceed(() => Option.none()));
    return Option.isSome(project) ? project.value.workspaceRoot : null;
  },
);

const resolveActivePreviewTab = Effect.fn("SandboxDesignToolkit.resolveActivePreviewTab")(
  function* (
    threadId: Parameters<PreviewManager.PreviewManager["Service"]["list"]>[0]["threadId"],
    requestedTabId: string | undefined,
  ) {
    const preview = yield* PreviewManager.PreviewManager;
    const listed = yield* preview
      .list({ threadId })
      .pipe(Effect.orElseSucceed(() => ({ sessions: [] })));
    if (requestedTabId) {
      const match = listed.sessions.find((session) => session.tabId === requestedTabId);
      if (match) return match;
    }
    return (
      listed.sessions.find((session) => session.runtime === "server") ?? listed.sessions[0] ?? null
    );
  },
);

const resolveSelfTestContext = Effect.fn("SandboxDesignToolkit.resolveSelfTestContext")(
  function* () {
    const settingsService = yield* ServerSettings.ServerSettingsService;
    const projects = yield* ProjectService.ProjectService;
    const settings = yield* settingsService.getSettings.pipe(Effect.option);
    const selfTestEnabled =
      Option.isSome(settings) && settings.value.sandboxSelfTestEnabled === true;
    if (!selfTestEnabled) {
      return { selfTestEnabled: false } satisfies SandboxDesignService.SandboxDesignSelfTestContext;
    }
    const shells = yield* projects.listShells().pipe(Effect.orElseSucceed(() => []));
    const sandboxDesktopProject = shells.find((project) => {
      const title = project.title.toLowerCase();
      const root = project.workspaceRoot.toLowerCase();
      return title.includes("sandbox desktop") || root.includes("sandbox-desktop");
    });
    if (!sandboxDesktopProject) {
      return { selfTestEnabled: true } satisfies SandboxDesignService.SandboxDesignSelfTestContext;
    }
    return {
      selfTestEnabled: true,
      sandboxDesktopProjectId: sandboxDesktopProject.id,
      sandboxDesktopTitle: sandboxDesktopProject.title,
      selfTestHint: SandboxDesignService.buildSelfTestHint({
        sandboxDesktopProjectId: sandboxDesktopProject.id,
        sandboxDesktopTitle: sandboxDesktopProject.title,
      }),
    } satisfies SandboxDesignService.SandboxDesignSelfTestContext;
  },
);

const ensurePreviewTabWithOptionalUrl = Effect.fn(
  "SandboxDesignToolkit.ensurePreviewTabWithOptionalUrl",
)(function* (
  scope: Parameters<
    PreviewAutomationBroker.PreviewAutomationBroker["Service"]["invoke"]
  >[0]["scope"],
  requestedTabId: string | undefined,
  url: string | undefined,
) {
  const trimmedUrl = url?.trim();
  if (trimmedUrl) {
    const broker = yield* PreviewAutomationBroker.PreviewAutomationBroker;
    const opened = yield* broker
      .invoke({
        scope,
        operation: "open",
        input: {
          url: trimmedUrl,
          open: true,
          show: true,
          reuseExistingTab: true,
        },
      })
      .pipe(Effect.option);
    if (Option.isSome(opened)) {
      const openedResult = opened.value.result as
        | { readonly tabId?: string | null; readonly url?: string | null }
        | undefined;
      if (openedResult?.tabId) {
        return {
          tabId: openedResult.tabId,
          navStatus: { _tag: "Success", url: openedResult.url ?? trimmedUrl },
        };
      }
    }
  }
  return yield* resolveActivePreviewTab(scope.thread.threadId, requestedTabId);
});

function viewportToResizeInput(viewport: "fill" | "desktop" | "tablet" | "mobile") {
  if (viewport === "fill") {
    return { mode: "fill" as const };
  }
  if (viewport === "desktop") {
    return { mode: "freeform" as const, width: 1280, height: 800 };
  }
  if (viewport === "tablet") {
    return { mode: "freeform" as const, width: 768, height: 1024 };
  }
  return { mode: "freeform" as const, width: 390, height: 844 };
}

const resolveTargetElement = Effect.fn("SandboxDesignToolkit.resolveTargetElement")(function* (
  threadId: string,
  tab: {
    readonly tabId: string;
    readonly navStatus?: { readonly _tag: string; readonly url?: string };
  } | null,
  state: SandboxDesignSessionState,
  requestedSelector: string | undefined,
) {
  const browser = yield* ServerBrowser.ServerBrowser;
  const designService = yield* SandboxDesignService.SandboxDesignService;
  const trimmedSelector = requestedSelector?.trim();
  if (!trimmedSelector) {
    return state.selectedElement;
  }
  if (state.selectedElement?.selector === trimmedSelector) {
    return state.selectedElement;
  }
  if (tab) {
    const picked = yield* browser.selectDesignElement({
      threadId,
      tabId: tab.tabId,
      selector: trimmedSelector,
      skipScroll: true,
    });
    if (picked) {
      const selected = toSelectedElement(picked);
      yield* designService.updateState(threadId, {
        tabId: tab.tabId,
        previewUrl: resolveTabUrl(tab),
        selectedElement: selected,
      });
      return selected;
    }
  }
  return null;
});

function formatStatusResponse(
  state: SandboxDesignSessionState,
  workspaceRoot: string | null,
  tab: {
    readonly tabId: string;
    readonly navStatus?: { readonly _tag: string; readonly url?: string };
  } | null,
  selfTest: SandboxDesignService.SandboxDesignSelfTestContext,
  hint?: string,
) {
  const tabUrl = resolveTabUrl(tab);
  return {
    version: state.version,
    mode: state.mode,
    dragMode: state.dragMode,
    viewport: state.viewport,
    previewUrl: tabUrl ?? state.previewUrl,
    tabId: tab?.tabId ?? state.tabId,
    workspaceRoot: workspaceRoot ?? state.workspaceRoot,
    selectedElement: state.selectedElement,
    lastOutcome: state.lastOutcome,
    selfTestEnabled: selfTest.selfTestEnabled,
    ...(selfTest.selfTestHint ? { selfTestHint: selfTest.selfTestHint } : {}),
    ...(hint ? { hint } : {}),
  };
}

export const layer = McpToolAccess.toLayer(SandboxDesignToolkit, {
  sandbox_design_status: McpToolAccess.readsAsCaller((input) =>
    Effect.gen(function* () {
      const scope = yield* requireThreadMcpCapability("preview");
      const designService = yield* SandboxDesignService.SandboxDesignService;
      const [state, workspaceRoot, tab, selfTest] = yield* Effect.all([
        designService.getState(scope.thread.threadId),
        resolveThreadWorkspaceRoot(scope.thread.threadId),
        resolveActivePreviewTab(scope.thread.threadId, input.tabId),
        resolveSelfTestContext(),
      ]);
      return formatStatusResponse(state, workspaceRoot, tab, selfTest);
    }),
  ),

  sandbox_design_control: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const scope = yield* requireThreadMcpCapability("preview");
      const designService = yield* SandboxDesignService.SandboxDesignService;
      const [workspaceRoot, tab, selfTest] = yield* Effect.all([
        resolveThreadWorkspaceRoot(scope.thread.threadId),
        ensurePreviewTabWithOptionalUrl(scope, input.tabId, input.url),
        resolveSelfTestContext(),
      ]);
      if (input.viewport !== undefined && tab) {
        const broker = yield* PreviewAutomationBroker.PreviewAutomationBroker;
        yield* broker
          .invoke({
            scope,
            operation: "resize",
            tabId: tab.tabId as never,
            input: viewportToResizeInput(input.viewport),
          })
          .pipe(Effect.ignore);
      }
      const tabUrl = resolveTabUrl(tab);
      const next = yield* designService.updateState(scope.thread.threadId, {
        ...(input.mode !== undefined ? { mode: input.mode } : {}),
        ...(input.dragMode !== undefined ? { dragMode: input.dragMode } : {}),
        ...(input.viewport !== undefined ? { viewport: input.viewport } : {}),
        ...(tab ? { tabId: tab.tabId, previewUrl: tabUrl } : {}),
        ...(workspaceRoot ? { workspaceRoot } : {}),
      });
      const hint =
        !tab && !next.tabId
          ? 'No preview tab is open yet. Pass `url` (e.g. "http://localhost:3000") to sandbox_design_control or call preview_open first.'
          : undefined;
      return formatStatusResponse(next, workspaceRoot, tab, selfTest, hint);
    }),
  ),

  sandbox_design_inspect: McpToolAccess.readsAsCaller((input) =>
    Effect.gen(function* () {
      const scope = yield* requireThreadMcpCapability("preview");
      const browser = yield* ServerBrowser.ServerBrowser;
      const designService = yield* SandboxDesignService.SandboxDesignService;
      const [tab, selfTest, currentState] = yield* Effect.all([
        ensurePreviewTabWithOptionalUrl(scope, input.tabId, input.url),
        resolveSelfTestContext(),
        designService.getState(scope.thread.threadId),
      ]);
      if (!tab) {
        return yield* new OrchestratorMcpFailure({
          code: "invalid_request",
          message:
            'No active preview tab found for this thread. Pass `url` (e.g. "http://localhost:3000") to sandbox_design_control/sandbox_design_inspect or call preview_open first.' +
            (selfTest.selfTestHint ? ` ${selfTest.selfTestHint}` : ""),
        });
      }

      const wantLayers = input.includeLayers === true || Boolean(input.text);
      const layersResult = wantLayers
        ? yield* browser.inspectDesignLayers({
            threadId: scope.thread.threadId,
            tabId: tab.tabId,
          })
        : null;

      let picked: ServerBrowser.ServerBrowserDesignPickedElement | null = null;
      if (input.selector) {
        picked = yield* browser.selectDesignElement({
          threadId: scope.thread.threadId,
          tabId: tab.tabId,
          selector: input.selector,
        });
      } else if (input.x !== undefined && input.y !== undefined) {
        picked = yield* browser.pickDesignElement({
          threadId: scope.thread.threadId,
          tabId: tab.tabId,
          x: input.x,
          y: input.y,
          mode: "pick",
          drillDown: input.drillDown,
        });
      } else if (input.text && layersResult) {
        const matchedSelector = findLayerSelectorByText(
          layersResult.layers as ReadonlyArray<LayerNodeLike>,
          input.text,
        );
        if (matchedSelector) {
          picked = yield* browser.selectDesignElement({
            threadId: scope.thread.threadId,
            tabId: tab.tabId,
            selector: matchedSelector,
          });
        }
      }

      const tabUrl = resolveTabUrl(tab);
      const selectedElement = picked ? toSelectedElement(picked) : currentState.selectedElement;
      if (picked) {
        yield* designService.updateState(scope.thread.threadId, {
          tabId: tab.tabId,
          previewUrl: tabUrl,
          selectedElement,
        });
      }

      return {
        tabId: tab.tabId,
        previewUrl: tabUrl,
        ...(layersResult
          ? {
              layers: [...layersResult.layers],
              pages: [...layersResult.pages],
            }
          : {}),
        selectedElement,
        ...(selfTest.selfTestHint &&
        !picked &&
        (input.selector || input.text || (input.x !== undefined && input.y !== undefined))
          ? { selfTestHint: selfTest.selfTestHint }
          : {}),
      };
    }),
  ),

  sandbox_design_edit: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const scope = yield* requireThreadMcpCapability("preview");
      const browser = yield* ServerBrowser.ServerBrowser;
      const designService = yield* SandboxDesignService.SandboxDesignService;
      const [rawWorkspaceRoot, tab, state, selfTest] = yield* Effect.all([
        resolveThreadWorkspaceRoot(scope.thread.threadId),
        resolveActivePreviewTab(scope.thread.threadId, input.tabId),
        designService.getState(scope.thread.threadId),
        resolveSelfTestContext(),
      ]);

      if (!rawWorkspaceRoot) {
        return yield* new OrchestratorMcpFailure({
          code: "invalid_request",
          message: "Active thread has no workspaceRoot to apply Sandbox Design edits.",
        });
      }

      const workspaceRoot = yield* designService.assertWorkspaceAllowed(rawWorkspaceRoot).pipe(
        Effect.mapError(
          (err) =>
            new OrchestratorMcpFailure({
              code: "invalid_request",
              message: err.message,
            }),
        ),
      );

      const resolvedElement = yield* resolveTargetElement(
        scope.thread.threadId,
        tab,
        state,
        input.selector,
      );
      const effectiveSelector = input.selector ?? resolvedElement?.selector;
      const effectiveAt = input.at ?? resolvedElement?.source ?? undefined;
      const target = resolvedElement
        ? {
            componentName: resolvedElement.componentName ?? null,
            tagName: resolvedElement.tagName,
            className: resolvedElement.className ?? null,
            textPreview: resolvedElement.textPreview ?? null,
            selector: effectiveSelector,
          }
        : undefined;

      const tabUrl = resolveTabUrl(tab);
      const applyRequest =
        input.kind === "text"
          ? {
              kind: "text" as const,
              workspaceRoot,
              ...(tabUrl ? { previewUrl: tabUrl } : {}),
              ...(effectiveAt ? { at: effectiveAt } : {}),
              ...(target ? { target } : {}),
              value: input.text ?? "",
              ...(input.was !== undefined ? { was: input.was } : {}),
            }
          : {
              kind: "style" as const,
              workspaceRoot,
              ...(tabUrl ? { previewUrl: tabUrl } : {}),
              ...(effectiveAt ? { at: effectiveAt } : {}),
              ...(target ? { target } : {}),
              ...(input.css ? { css: input.css } : {}),
              ...(input.change ? { change: input.change } : {}),
            };

      const outcome = yield* applySandboxDesignEdit(applyRequest).pipe(
        Effect.catch((error) =>
          Effect.succeed({
            ok: false as const,
            status: "skipped" as const,
            reason: error.message,
          }),
        ),
      );

      let previewMutated = false;
      if (outcome.ok && tab && effectiveSelector) {
        const previewResult = yield* browser.mutateDesignElement({
          threadId: scope.thread.threadId,
          tabId: tab.tabId,
          selector: effectiveSelector,
          kind: input.kind === "text" ? "text" : "css",
          ...(input.css
            ? { css: input.css }
            : input.change
              ? { css: { [input.change.prop]: input.change.value } }
              : {}),
          ...(input.text !== undefined ? { text: input.text } : {}),
        });
        previewMutated = previewResult.ok;
      }

      const fallbackReason =
        outcome.ok && "fallbackReason" in outcome ? outcome.fallbackReason : undefined;
      const resolvedAt = outcome.ok && "resolvedAt" in outcome ? outcome.resolvedAt : undefined;
      const outcomeSelector = outcome.ok && "selector" in outcome ? outcome.selector : undefined;

      yield* designService.recordOutcome(
        scope.thread.threadId,
        outcome.ok
          ? {
              status: outcome.status,
              mode: outcome.mode,
              written: [...outcome.written],
              ...(fallbackReason ? { fallbackReason } : {}),
            }
          : {
              status: outcome.status,
              reason: outcome.reason,
            },
      );

      if (outcome.ok) {
        return {
          ok: true,
          status: outcome.status,
          mode: outcome.mode,
          written: [...outcome.written],
          ...(fallbackReason ? { fallbackReason } : {}),
          ...(resolvedAt ? { resolvedAt } : {}),
          ...(outcomeSelector ? { selector: outcomeSelector } : {}),
          previewMutated,
        };
      }

      return {
        ok: false,
        status: outcome.status,
        reason: outcome.reason,
        previewMutated,
        ...(selfTest.selfTestHint ? { selfTestHint: selfTest.selfTestHint } : {}),
      };
    }),
  ),

  sandbox_design_reorder: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const scope = yield* requireThreadMcpCapability("preview");
      const browser = yield* ServerBrowser.ServerBrowser;
      const designService = yield* SandboxDesignService.SandboxDesignService;
      const [rawWorkspaceRoot, tab, state, selfTest] = yield* Effect.all([
        resolveThreadWorkspaceRoot(scope.thread.threadId),
        resolveActivePreviewTab(scope.thread.threadId, input.tabId),
        designService.getState(scope.thread.threadId),
        resolveSelfTestContext(),
      ]);

      if (!rawWorkspaceRoot) {
        return yield* new OrchestratorMcpFailure({
          code: "invalid_request",
          message: "Active thread has no workspaceRoot to apply Sandbox Design sibling reorders.",
        });
      }

      const workspaceRoot = yield* designService.assertWorkspaceAllowed(rawWorkspaceRoot).pipe(
        Effect.mapError(
          (err) =>
            new OrchestratorMcpFailure({
              code: "invalid_request",
              message: err.message,
            }),
        ),
      );

      const resolvedElement = yield* resolveTargetElement(
        scope.thread.threadId,
        tab,
        state,
        input.selector,
      );
      const effectiveSelector = input.selector ?? resolvedElement?.selector;
      const effectiveAt = input.at ?? resolvedElement?.source ?? undefined;
      const target = resolvedElement
        ? {
            componentName: resolvedElement.componentName ?? null,
            tagName: resolvedElement.tagName,
            className: resolvedElement.className ?? null,
            textPreview: resolvedElement.textPreview ?? null,
            selector: effectiveSelector,
          }
        : undefined;

      const tabUrl = resolveTabUrl(tab);
      const outcome = yield* applySandboxDesignEdit({
        kind: "reorder-sibling",
        workspaceRoot,
        ...(tabUrl ? { previewUrl: tabUrl } : {}),
        ...(effectiveAt ? { at: effectiveAt } : {}),
        ...(target ? { target } : {}),
        ...(input.direction ? { direction: input.direction } : {}),
        ...(input.fromIndex !== undefined ? { fromIndex: input.fromIndex } : {}),
        ...(input.toIndex !== undefined ? { toIndex: input.toIndex } : {}),
      }).pipe(
        Effect.catch((error) =>
          Effect.succeed({
            ok: false as const,
            status: "skipped" as const,
            reason: error.message,
          }),
        ),
      );

      let previewMutated = false;
      if (outcome.ok && tab && effectiveSelector) {
        const previewResult = yield* browser.mutateDesignElement({
          threadId: scope.thread.threadId,
          tabId: tab.tabId,
          selector: effectiveSelector,
          kind: "reorder-sibling",
          ...(input.direction ? { direction: input.direction } : {}),
          ...(input.toIndex !== undefined ? { toIndex: input.toIndex } : {}),
        });
        previewMutated = previewResult.ok;
      }

      const fallbackReason =
        outcome.ok && "fallbackReason" in outcome ? outcome.fallbackReason : undefined;
      const resolvedAt = outcome.ok && "resolvedAt" in outcome ? outcome.resolvedAt : undefined;
      const outcomeSelector = outcome.ok && "selector" in outcome ? outcome.selector : undefined;

      yield* designService.recordOutcome(
        scope.thread.threadId,
        outcome.ok
          ? {
              status: outcome.status,
              mode: outcome.mode,
              written: [...outcome.written],
              ...(fallbackReason ? { fallbackReason } : {}),
            }
          : {
              status: outcome.status,
              reason: outcome.reason,
            },
      );

      if (outcome.ok) {
        return {
          ok: true,
          status: outcome.status,
          mode: outcome.mode,
          written: [...outcome.written],
          ...(fallbackReason ? { fallbackReason } : {}),
          ...(resolvedAt ? { resolvedAt } : {}),
          ...(outcomeSelector ? { selector: outcomeSelector } : {}),
          previewMutated,
        };
      }

      return {
        ok: false,
        status: outcome.status,
        reason: outcome.reason,
        previewMutated,
        ...(selfTest.selfTestHint ? { selfTestHint: selfTest.selfTestHint } : {}),
      };
    }),
  ),
});
