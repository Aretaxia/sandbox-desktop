import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { scopeProjectRef, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type {
  AppActionSummary,
  ExtensionId,
  InstalledExtension,
} from "@t3tools/contracts/extensions";
import { DEFAULT_SERVER_SETTINGS } from "@t3tools/contracts/settings";
import { resolveNewThreadModelSelection } from "@t3tools/shared/usageLimits";
import { useNavigate } from "@tanstack/react-router";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Option from "effect/Option";
import { useGT, useMessages } from "gt-react";
import { useEffect, useRef, useState } from "react";

import { extensionCredentials, extensionEndpointUrl } from "./extensionFetch";
import {
  getActiveSpace,
  resetSpaceLayout,
  resolveSpaceLayout,
  undoSpaceLayout,
  updateSpace,
  updateSpaceLayout,
  useSpacesStore,
  type PinnedWebApp,
  type SpaceLayoutPatch,
} from "../spacesStore";
import { toastManager } from "../components/ui/toast";
import { useComposerDraftStore } from "../composerDraftStore";
import { useNewThreadHandler } from "../hooks/useHandleNewThread";
import { useScratchProject } from "../hooks/useScratchProject";
import { newMessageId, newThreadId, randomUUID } from "../lib/utils";
import {
  isProviderInstancePickerReady,
  providerInstanceEntriesFor,
  resolveProjectDefaultProviderModelSelection,
} from "../providerInstances";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { readProjects, readThreadShell, readThreadShells } from "../state/entities";
import { readConnectedEnvironmentIds, usePrimaryEnvironmentId } from "../state/environments";
import { useEnvironmentQuery } from "../state/query";
import { environmentServerConfigsAtom, serverEnvironment } from "../state/server";
import { readPreparedConnection } from "../state/session";
import { environmentThreadDetails, threadEnvironment } from "../state/threads";
import { useAtomCommand } from "../state/use-atom-command";
import { useOrchestrationCommand } from "../state/use-orchestration-command";
import { buildThreadRouteParams } from "../threadRoutes";
import { DEFAULT_INTERACTION_MODE, DEFAULT_RUNTIME_MODE } from "../types";
import { activateInstalledExtension } from "./extensionLoader";
import {
  configureExtensionHostCallbacks,
  getAppCustomization,
  hideAppThreadInSidebar,
  invokeAppAction,
  isWorkspaceModeEnabled,
  listRegisteredAppActions,
  recordAppSideChatThread,
  registerExtensionAppAction,
  rollbackExtensionFromHost,
  setAppCustomizationSession,
  setExtensionActivationError,
  setInstalledExtensionsSnapshot,
  setWorkspaceMode,
  stripSandboxContextTrailer,
  subscribeExtensionsRegistry,
  unhideAppThreadInSidebar,
  type SandboxAgentModelOption,
  type SandboxAgentThreadMessage,
  type SandboxAgentThreadSnapshot,
} from "./extensionRuntime";

interface ActiveExtensionHandle {
  readonly key: string;
  readonly cleanup: () => void;
}

const activeHandles = new Map<string, ActiveExtensionHandle>();

function serializeRegisteredAppActions(): ReadonlyArray<AppActionSummary> {
  return listRegisteredAppActions().map((action) => ({
    qualifiedId: action.qualifiedId,
    id: action.id,
    extensionId: action.extensionId as ExtensionId,
    title: action.title,
    description: action.description,
    ...(action.inputSchema ? { inputSchema: action.inputSchema } : {}),
    ...(action.readOnly !== undefined ? { readOnly: action.readOnly } : {}),
    ...(action.confirm !== undefined ? { confirm: action.confirm } : {}),
    ...(action.timeoutMs !== undefined ? { timeoutMs: action.timeoutMs } : {}),
    status: "live" as const,
  }));
}

function authHeadersForConnection(
  connection: ReturnType<typeof readPreparedConnection>,
): Record<string, string> | undefined {
  if (connection?.httpAuthorization?._tag !== "Bearer") {
    return undefined;
  }
  return {
    Authorization: ["Bearer", connection.httpAuthorization.token].join(" "),
  };
}

function resolvePreferredAppChatModelSelection(
  environmentId: EnvironmentId,
  projectId: ReturnType<typeof readProjects>[number]["id"],
): ReturnType<typeof resolveProjectDefaultProviderModelSelection> {
  const envConfig = appAtomRegistry.get(environmentServerConfigsAtom).get(environmentId);
  const providers = envConfig?.providers ?? [];
  const settings = envConfig?.settings ?? DEFAULT_SERVER_SETTINGS;

  const draftStore = useComposerDraftStore.getState();
  const stickySelection =
    draftStore.stickyActiveProvider !== null
      ? (draftStore.stickyModelSelectionByProvider[draftStore.stickyActiveProvider] ?? null)
      : null;

  const recentThreadSelection =
    readThreadShells()
      .filter(
        (shell) =>
          shell.environmentId === environmentId &&
          shell.archivedAt === null &&
          shell.modelSelection !== null,
      )
      .toSorted((a, b) => (b.updatedAt ?? b.createdAt).localeCompare(a.updatedAt ?? a.createdAt))[0]
      ?.modelSelection ?? null;

  const preferredSelection =
    stickySelection ??
    recentThreadSelection ??
    resolveProjectDefaultProviderModelSelection(providers, settings, projectId);

  const resolved = resolveNewThreadModelSelection({
    defaultSelection: preferredSelection,
    fallbackSelection: settings.fallbackModelSelection ?? null,
    providers,
    settings,
    projectId,
    now: Date.now(),
  });

  return (
    resolved.selection ??
    preferredSelection ??
    resolveProjectDefaultProviderModelSelection(providers, settings, projectId)
  );
}

export function ExtensionHostCoordinator() {
  const gt = useGT();
  const gtRef = useRef(gt);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps latest translator ref without re-registering sandbox.shell actions
  useEffect(() => {
    gtRef.current = gt;
  }, [gt]);
  const formatMessage = useMessages();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const navigate = useNavigate();
  const handleNewThread = useNewThreadHandler();
  const { scratchEnvironmentId, openScratchProject } = useScratchProject();
  const storageGetCmd = useAtomCommand(serverEnvironment.extensionStorageGet, {
    reportFailure: false,
  });
  const storageSetCmd = useAtomCommand(serverEnvironment.extensionStorageSet, {
    reportFailure: false,
  });
  const rollbackCmd = useAtomCommand(serverEnvironment.rollbackExtension);
  const appActionsSyncCmd = useAtomCommand(serverEnvironment.appActionsSync, {
    reportFailure: false,
  });
  const appActionsRespondCmd = useAtomCommand(serverEnvironment.appActionsRespond, {
    reportFailure: false,
  });
  const startThreadTurnCmd = useOrchestrationCommand(threadEnvironment.startTurn, {
    reportFailure: false,
  });
  const interruptThreadTurnCmd = useOrchestrationCommand(threadEnvironment.interruptTurn, {
    reportFailure: false,
  });
  const [appActionsClientId] = useState(() => `web-${randomUUID()}`);

  const installedResult = useEnvironmentQuery(
    primaryEnvironmentId
      ? serverEnvironment.extensionsInstalled({ environmentId: primaryEnvironmentId, input: {} })
      : null,
    formatMessage,
  );

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- binds host imperative APIs (fetch, navigate, toast) to the module-level extension runtime
  useEffect(() => {
    configureExtensionHostCallbacks({
      fetchExtensionApi: (pathname, init) => {
        const connection = primaryEnvironmentId
          ? readPreparedConnection(primaryEnvironmentId)
          : null;
        if (!connection) {
          return fetch(pathname, init);
        }
        const url = extensionEndpointUrl(connection.httpBaseUrl, pathname);
        const authHeaders = authHeadersForConnection(connection);
        const mergedHeaders =
          authHeaders || init?.headers
            ? {
                ...authHeaders,
                ...(init?.headers as Record<string, string> | undefined),
              }
            : undefined;
        return fetch(url, {
          ...init,
          credentials: extensionCredentials(authHeaders),
          ...(mergedHeaders ? { headers: mergedHeaders } : {}),
        });
      },
      navigate: (to) => {
        void navigate({ to });
      },
      notify: (toast) => {
        toastManager.add(toast);
      },
      storageGet: async (extensionId, key) => {
        if (!primaryEnvironmentId) return {};
        const result = await storageGetCmd({
          environmentId: primaryEnvironmentId,
          input: { id: extensionId as ExtensionId, ...(key ? { key } : {}) },
        });
        return result._tag === "Success" ? result.value.data : {};
      },
      storageSet: async (extensionId, key, value) => {
        if (!primaryEnvironmentId) return {};
        const result = await storageSetCmd({
          environmentId: primaryEnvironmentId,
          input: { id: extensionId as ExtensionId, key, value },
        });
        return result._tag === "Success" ? result.value.data : {};
      },
      rollbackExtension: async (extensionId) => {
        if (!primaryEnvironmentId) {
          throw new Error(gt`No environment connected.`);
        }
        const result = await rollbackCmd({
          environmentId: primaryEnvironmentId,
          input: { id: extensionId as ExtensionId },
        });
        if (result._tag !== "Success") {
          const failure = squashAtomCommandFailure(result);
          throw new Error(
            thrownErrorMessage(failure, formatMessage) ?? gt`Could not restore previous version.`,
          );
        }
        toastManager.add({
          type: "success",
          title: gt`Restored previous version`,
          description: gt`Rolled back ${extensionId} to ${result.value.restoredSnapshotId}.`,
        });
      },
      openAgentWithContext: async ({ extensionId, prompt, context }) => {
        const contextBlock = context
          ? `\n\n[Active Sandbox App Context (${extensionId})]\n${JSON.stringify(context, null, 2)}`
          : `\n\n[Active Sandbox App: ${extensionId}]`;
        const fullPrompt = `${prompt}${contextBlock}`;
        setWorkspaceMode("code");
        const scratchEnvId = scratchEnvironmentId(primaryEnvironmentId);
        if (scratchEnvId) {
          const scratchProject = await openScratchProject(scratchEnvId);
          if (scratchProject) {
            const opened = await handleNewThread(
              scopeProjectRef(scratchProject.environmentId, scratchProject.id),
              { prompt: fullPrompt },
            );
            if (opened !== null) return;
          }
        }
        const activeProjects = readProjects().filter((p) => p.archivedAt == null);
        const connectedIds = readConnectedEnvironmentIds();
        const preferred =
          activeProjects.find((p) => connectedIds.includes(p.environmentId)) ?? activeProjects[0];
        if (preferred) {
          await handleNewThread(scopeProjectRef(preferred.environmentId, preferred.id), {
            prompt: fullPrompt,
          });
        }
      },
      listAgentModels: async () => {
        const envId = primaryEnvironmentId;
        if (!envId) return [];
        const envConfig = appAtomRegistry.get(environmentServerConfigsAtom).get(envId);
        if (!envConfig) return [];
        const entries = providerInstanceEntriesFor(
          envConfig.providers ?? [],
          envConfig.settings ?? DEFAULT_SERVER_SETTINGS,
          null,
        ).filter(isProviderInstancePickerReady);
        const options: Array<SandboxAgentModelOption> = [];
        for (const entry of entries) {
          for (const model of entry.models) {
            if (model.isLegacy) continue;
            options.push({
              instanceId: entry.instanceId,
              providerName: entry.displayName,
              model: model.slug,
              label: model.shortName ?? model.name,
              ...(model.isDefault ? { isDefault: true } : {}),
            });
          }
        }
        return options;
      },
      sendAgentMessageInPlace: async ({
        extensionId,
        environmentId: requestedEnvId,
        threadId: requestedThreadId,
        title,
        prompt,
        modelSelection: requestedModelSelection,
        context,
        hideFromSidebar = true,
      }) => {
        const contextBlock = context
          ? `\n\n<sandbox_app_context app="${extensionId}">\n${JSON.stringify(context)}\n</sandbox_app_context>`
          : "";
        const fullPrompt = `${prompt}${contextBlock}`;

        let targetEnvironmentId: EnvironmentId | null = null;
        let targetThreadId: ThreadId | null = null;
        let bootstrap:
          | {
              readonly createThread: {
                readonly projectId: ReturnType<typeof readProjects>[number]["id"];
                readonly title: string;
                readonly modelSelection: NonNullable<
                  ReturnType<typeof resolveProjectDefaultProviderModelSelection>
                >;
                readonly runtimeMode: typeof DEFAULT_RUNTIME_MODE;
                readonly interactionMode: typeof DEFAULT_INTERACTION_MODE;
                readonly branch: null;
                readonly worktreePath: null;
                readonly createdAt: string;
              };
            }
          | undefined;
        let modelSelection: ReturnType<typeof resolveProjectDefaultProviderModelSelection> =
          requestedModelSelection
            ? {
                instanceId: ProviderInstanceId.make(requestedModelSelection.instanceId),
                model: requestedModelSelection.model,
              }
            : null;
        let createdAt: string | undefined;

        const candidateEnvId = (requestedEnvId ?? primaryEnvironmentId) as EnvironmentId | null;
        if (requestedThreadId && candidateEnvId) {
          const existingShell = readThreadShell(
            scopeThreadRef(candidateEnvId, requestedThreadId as ThreadId),
          );
          if (existingShell) {
            targetEnvironmentId = candidateEnvId;
            targetThreadId = requestedThreadId as ThreadId;
          }
        }

        if (!targetEnvironmentId || !targetThreadId) {
          let targetProject = null as ReturnType<typeof readProjects>[number] | null;
          const scratchEnvId = scratchEnvironmentId(primaryEnvironmentId);
          if (scratchEnvId) {
            const scratchProject = await openScratchProject(scratchEnvId);
            if (scratchProject) {
              targetProject = scratchProject;
            }
          }
          if (!targetProject) {
            const activeProjects = readProjects().filter((p) => p.archivedAt == null);
            const connectedIds = readConnectedEnvironmentIds();
            targetProject =
              activeProjects.find((p) => connectedIds.includes(p.environmentId)) ??
              activeProjects[0] ??
              null;
          }
          if (!targetProject) {
            throw new Error(gt`No project available to start chat.`);
          }

          if (!modelSelection) {
            modelSelection = resolvePreferredAppChatModelSelection(
              targetProject.environmentId,
              targetProject.id,
            );
          }
          if (!modelSelection) {
            throw new Error(gt`No AI provider is configured yet.`);
          }
          createdAt = new Date().toISOString();
          bootstrap = {
            createThread: {
              projectId: targetProject.id,
              title: title?.trim() || gt`Chat · ${extensionId}`,
              modelSelection,
              runtimeMode: DEFAULT_RUNTIME_MODE,
              interactionMode: DEFAULT_INTERACTION_MODE,
              branch: null,
              worktreePath: null,
              createdAt,
            },
          };
          targetEnvironmentId = targetProject.environmentId;
          targetThreadId = newThreadId();
        }

        if (hideFromSidebar) {
          hideAppThreadInSidebar(targetEnvironmentId, targetThreadId);
        }

        const turnResult = await startThreadTurnCmd({
          environmentId: targetEnvironmentId,
          input: {
            threadId: targetThreadId,
            message: {
              messageId: newMessageId(),
              role: "user",
              text: fullPrompt,
              attachments: [],
            },
            ...(modelSelection ? { modelSelection } : {}),
            runtimeMode: DEFAULT_RUNTIME_MODE,
            interactionMode: DEFAULT_INTERACTION_MODE,
            ...(bootstrap
              ? { bootstrap, ...(createdAt !== undefined ? { createdAt } : {}) }
              : { dispatchMode: "queue" }),
          },
        });
        if (turnResult._tag !== "Success") {
          const failure = squashAtomCommandFailure(turnResult);
          throw new Error(
            thrownErrorMessage(failure, formatMessage) ?? gt`Could not send message.`,
          );
        }

        return { environmentId: targetEnvironmentId, threadId: targetThreadId };
      },
      subscribeAgentThread: ({ environmentId: requestedEnvId, threadId }, listener) => {
        const envId = (requestedEnvId ?? primaryEnvironmentId) as EnvironmentId | null;
        if (!envId) {
          listener({
            environmentId: "",
            threadId,
            status: "idle",
            messages: [],
          });
          return () => {};
        }
        const atom = environmentThreadDetails.stateAtom({
          environmentId: envId,
          threadId: threadId as ThreadId,
        });
        const emit = () => {
          const state = appAtomRegistry.get(atom);
          const thread = Option.getOrUndefined(state.data);
          const errorMessage = Option.getOrUndefined(state.error)?.message;
          const messages: Array<SandboxAgentThreadMessage> = [];
          if (thread) {
            for (const item of thread.turnItems) {
              if (item.type === "user_message") {
                const cleaned = stripSandboxContextTrailer(item.text);
                if (!cleaned) continue;
                messages.push({
                  id: item.messageId,
                  role: "user",
                  text: cleaned,
                  streaming: false,
                });
              } else if (item.type === "assistant_message") {
                if (!item.text && !item.streaming) continue;
                messages.push({
                  id: item.messageId,
                  role: "assistant",
                  text: item.text,
                  streaming: item.streaming,
                });
              }
            }
          }
          const latestRun = thread?.runs[thread.runs.length - 1];
          const runStatus = latestRun?.status;
          const running =
            runStatus === "preparing" ||
            runStatus === "queued" ||
            runStatus === "starting" ||
            runStatus === "running";
          const failed = runStatus === "failed";
          const snapshot: SandboxAgentThreadSnapshot = {
            environmentId: envId,
            threadId,
            status: running ? "running" : failed || errorMessage ? "error" : "idle",
            messages,
            ...(errorMessage
              ? { error: errorMessage }
              : failed
                ? { error: gt`The reply failed.` }
                : {}),
          };
          listener(snapshot);
        };
        return appAtomRegistry.subscribe(atom, emit, { immediate: true });
      },
      interruptAgentThread: async ({ environmentId: requestedEnvId, threadId }) => {
        const envId = (requestedEnvId ?? primaryEnvironmentId) as EnvironmentId | null;
        if (!envId) return;
        await interruptThreadTurnCmd({
          environmentId: envId,
          input: { threadId: threadId as ThreadId },
        });
      },
      openAgentThread: ({ environmentId: requestedEnvId, threadId }) => {
        const envId = (requestedEnvId ?? primaryEnvironmentId) as EnvironmentId | null;
        if (!envId) return;
        unhideAppThreadInSidebar(envId, threadId);
        setWorkspaceMode("code");
        void navigate({
          to: "/$environmentId/$threadId",
          params: buildThreadRouteParams(scopeThreadRef(envId, threadId as ThreadId)),
        });
      },
      customizeExtensionInPlace: async ({
        extensionId,
        appLabel,
        request,
        prompt,
        modelSelection: requestedModelSelection,
        context,
      }) => {
        const contextBlock = context
          ? `\n\n[Active Sandbox App Context (${extensionId})]\n${JSON.stringify(context, null, 2)}`
          : `\n\n[Active Sandbox App: ${extensionId}]`;
        const fullPrompt = `${prompt}${contextBlock}`;

        const existing = getAppCustomization(extensionId);
        let targetEnvironmentId: EnvironmentId | null = null;
        let targetThreadId: ThreadId | null = null;
        let bootstrap:
          | {
              readonly createThread: {
                readonly projectId: ReturnType<typeof readProjects>[number]["id"];
                readonly title: string;
                readonly modelSelection: NonNullable<
                  ReturnType<typeof resolveProjectDefaultProviderModelSelection>
                >;
                readonly runtimeMode: typeof DEFAULT_RUNTIME_MODE;
                readonly interactionMode: typeof DEFAULT_INTERACTION_MODE;
                readonly branch: null;
                readonly worktreePath: null;
                readonly createdAt: string;
              };
            }
          | undefined;
        let modelSelection: ReturnType<typeof resolveProjectDefaultProviderModelSelection> =
          requestedModelSelection
            ? {
                instanceId: ProviderInstanceId.make(requestedModelSelection.instanceId),
                model: requestedModelSelection.model,
              }
            : null;
        let createdAt: string | undefined;

        if (existing?.environmentId && existing?.threadId) {
          const existingShell = readThreadShell(
            scopeThreadRef(existing.environmentId as EnvironmentId, existing.threadId as ThreadId),
          );
          if (existingShell) {
            targetEnvironmentId = existing.environmentId as EnvironmentId;
            targetThreadId = existing.threadId as ThreadId;
          }
        }

        if (!targetEnvironmentId || !targetThreadId) {
          let targetProject = null as ReturnType<typeof readProjects>[number] | null;
          const scratchEnvId = scratchEnvironmentId(primaryEnvironmentId);
          if (scratchEnvId) {
            const scratchProject = await openScratchProject(scratchEnvId);
            if (scratchProject) {
              targetProject = scratchProject;
            }
          }
          if (!targetProject) {
            const activeProjects = readProjects().filter((p) => p.archivedAt == null);
            const connectedIds = readConnectedEnvironmentIds();
            targetProject =
              activeProjects.find((p) => connectedIds.includes(p.environmentId)) ??
              activeProjects[0] ??
              null;
          }
          if (!targetProject) {
            throw new Error(gt`No project available to run customization.`);
          }

          if (!modelSelection) {
            modelSelection = resolvePreferredAppChatModelSelection(
              targetProject.environmentId,
              targetProject.id,
            );
          }
          if (!modelSelection) {
            throw new Error(gt`No AI provider is configured yet.`);
          }
          createdAt = new Date().toISOString();
          bootstrap = {
            createThread: {
              projectId: targetProject.id,
              title: gt`${{ app: appLabel }} · Side Chat`,
              modelSelection,
              runtimeMode: DEFAULT_RUNTIME_MODE,
              interactionMode: DEFAULT_INTERACTION_MODE,
              branch: null,
              worktreePath: null,
              createdAt,
            },
          };
          targetEnvironmentId = targetProject.environmentId;
          targetThreadId = newThreadId();
        }

        hideAppThreadInSidebar(targetEnvironmentId, targetThreadId);

        const turnResult = await startThreadTurnCmd({
          environmentId: targetEnvironmentId,
          input: {
            threadId: targetThreadId,
            message: {
              messageId: newMessageId(),
              role: "user",
              text: fullPrompt,
              attachments: [],
            },
            ...(modelSelection ? { modelSelection } : {}),
            runtimeMode: DEFAULT_RUNTIME_MODE,
            interactionMode: DEFAULT_INTERACTION_MODE,
            ...(bootstrap && createdAt !== undefined
              ? { bootstrap, createdAt }
              : { dispatchMode: "queue" }),
          },
        });
        if (turnResult._tag !== "Success") {
          const failure = squashAtomCommandFailure(turnResult);
          throw new Error(
            thrownErrorMessage(failure, formatMessage) ?? gt`Could not send customization request.`,
          );
        }

        const now = Date.now();
        recordAppSideChatThread({
          extensionId,
          environmentId: targetEnvironmentId,
          threadId: targetThreadId,
          title: request.trim().slice(0, 72) || appLabel,
          updatedAt: now,
        });

        setAppCustomizationSession({
          extensionId,
          appLabel,
          environmentId: targetEnvironmentId,
          threadId: targetThreadId,
          request,
          startedAt: now,
          panelOpen: true,
          dismissedOverlay: true,
        });
      },
    });
  }, [
    formatMessage,
    gt,
    handleNewThread,
    interruptThreadTurnCmd,
    navigate,
    openScratchProject,
    primaryEnvironmentId,
    rollbackCmd,
    scratchEnvironmentId,
    startThreadTurnCmd,
    storageGetCmd,
    storageSetCmd,
  ]);

  const extensions = installedResult.data?.extensions ?? null;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- loads and disposes external ESM extension bundles as server installed extensions change
  useEffect(() => {
    if (!primaryEnvironmentId || extensions === null) {
      return;
    }
    setInstalledExtensionsSnapshot(extensions);

    const connection = readPreparedConnection(primaryEnvironmentId);
    if (!connection) return;
    const authHeaders = authHeadersForConnection(connection);

    const desiredById = new Map<string, InstalledExtension>();
    for (const ext of extensions) {
      if (ext.enabled) {
        desiredById.set(ext.manifest.id, ext);
      }
    }

    for (const [extId, handle] of activeHandles) {
      const desired = desiredById.get(extId);
      const desiredKey = desired ? `${desired.manifest.version}:${desired.updatedAt}` : null;
      if (desiredKey !== handle.key) {
        if (desired) {
          toastManager.add({
            type: "success",
            title: gt`${{ app: desired.manifest.name }} updated`,
            description: gt`Your changes are live.`,
            actionProps: {
              children: gt`Undo`,
              onClick: () => {
                void rollbackExtensionFromHost(desired.manifest.id).catch(() => undefined);
              },
            },
          });
        }
        activeHandles.delete(extId);
        handle.cleanup();
      }
    }

    for (const [extId, ext] of desiredById) {
      const nextKey = `${ext.manifest.version}:${ext.updatedAt}`;
      if (activeHandles.get(extId)?.key === nextKey) continue;

      let cleaned = false;
      let innerCleanup: (() => void) | undefined;
      const stubCleanup = () => {
        cleaned = true;
        innerCleanup?.();
      };
      activeHandles.set(extId, { key: nextKey, cleanup: stubCleanup });
      setExtensionActivationError(extId, null);

      void activateInstalledExtension(ext, {
        httpBaseUrl: connection.httpBaseUrl,
        ...(authHeaders ? { authHeaders } : {}),
      })
        .then((cleanup) => {
          if (cleaned || activeHandles.get(extId)?.key !== nextKey) {
            cleanup();
            return;
          }
          innerCleanup = cleanup;
          setExtensionActivationError(extId, null);
        })
        .catch((error) => {
          if (activeHandles.get(extId)?.key === nextKey) {
            activeHandles.delete(extId);
          }
          const message = error instanceof Error ? error.message : String(error);
          setExtensionActivationError(extId, message);
          console.error(`Failed activating extension "${extId}":`, error);
          toastManager.add({
            type: "error",
            title: gt`Could not start ${ext.manifest.name}`,
            description: message,
          });
        });
    }
  }, [extensions, gt, primaryEnvironmentId]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- bridges registered sdk.actions to the server MCP AppActionBridge over the authenticated WS RPC stream
  useEffect(() => {
    if (!primaryEnvironmentId) return;
    const initialActions = serializeRegisteredAppActions();
    let lastSyncedJson = JSON.stringify(initialActions);
    let activeConnectionId: string | null = null;
    let isFocused = typeof document !== "undefined" ? document.hasFocus() : false;
    let lastActiveAt = isFocused ? Date.now() : 0;
    const seenRequestIds = new Set<string>();

    const syncIfChanged = (force = false) => {
      if (!activeConnectionId) return;
      const nextActions = serializeRegisteredAppActions();
      const nextJson = JSON.stringify(nextActions);
      if (!force && nextJson === lastSyncedJson) return;
      lastSyncedJson = nextJson;
      void appActionsSyncCmd({
        environmentId: primaryEnvironmentId,
        input: {
          clientId: appActionsClientId,
          connectionId: activeConnectionId,
          actions: [...nextActions],
          focused: isFocused,
          lastActiveAt,
        },
      });
    };

    const handleFocus = () => {
      isFocused = true;
      lastActiveAt = Date.now();
      syncIfChanged(true);
    };
    const handleBlur = () => {
      if (!isFocused) return;
      isFocused = false;
      syncIfChanged(true);
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible" && document.hasFocus()) {
        handleFocus();
      } else if (document.visibilityState === "hidden") {
        handleBlur();
      }
    };

    window.addEventListener("focus", handleFocus);
    window.addEventListener("blur", handleBlur);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    const streamAtom = serverEnvironment.appActionsStream({
      environmentId: primaryEnvironmentId,
      input: {
        clientId: appActionsClientId,
        actions: [...initialActions],
        focused: isFocused,
        lastActiveAt,
      },
    });
    const unmountStream = appAtomRegistry.mount(streamAtom);
    const unsubscribeStream = appAtomRegistry.subscribe(streamAtom, (result) => {
      if (!AsyncResult.isSuccess(result)) return;
      const event = result.value;
      if (event.type === "connected") {
        activeConnectionId = event.connectionId;
        syncIfChanged(false);
        return;
      }
      if (event.type === "wake") {
        const alreadyRegistered = listRegisteredAppActions().some(
          (action) => action.qualifiedId === event.qualifiedId,
        );
        if (alreadyRegistered) {
          syncIfChanged(true);
          return;
        }
        const appMode = `app:${event.extensionId}` as const;
        if (isWorkspaceModeEnabled(appMode)) {
          setWorkspaceMode(appMode);
        }
        return;
      }
      if (event.type === "invoke") {
        if (seenRequestIds.has(event.requestId)) return;
        seenRequestIds.add(event.requestId);
        void invokeAppAction(
          event.qualifiedId,
          event.input,
          event.timeoutMs !== undefined ? { timeoutMs: event.timeoutMs } : undefined,
        ).then((outcome) => {
          seenRequestIds.delete(event.requestId);
          void appActionsRespondCmd({
            environmentId: primaryEnvironmentId,
            input: {
              clientId: appActionsClientId,
              connectionId: event.connectionId,
              requestId: event.requestId,
              ok: outcome.ok,
              ...(outcome.ok ? { result: outcome.result } : { error: outcome.error }),
              durationMs: outcome.durationMs,
            },
          });
        });
      }
    });
    const unsubscribeRegistry = subscribeExtensionsRegistry(() => {
      syncIfChanged(false);
    });

    return () => {
      window.removeEventListener("focus", handleFocus);
      window.removeEventListener("blur", handleBlur);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      unsubscribeRegistry();
      unsubscribeStream();
      unmountStream();
    };
  }, [appActionsClientId, appActionsRespondCmd, appActionsSyncCmd, primaryEnvironmentId]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers built-in sandbox.shell Space customization actions so MCP tools can read/configure/reset Spaces safely
  useEffect(() => {
    const t = gtRef.current;
    const unregisterRead = registerExtensionAppAction("sandbox.shell", {
      id: "space.read",
      title: t`Read Space configuration`,
      description: t`Inspect active Space layout, all Spaces, pinned apps/websites, and registered widgets/actions.`,
      readOnly: true,
      run: (rawInput) => {
        const requestedId =
          rawInput && typeof rawInput === "object" && "spaceId" in rawInput
            ? typeof (rawInput as { spaceId?: unknown }).spaceId === "string"
              ? (rawInput as { spaceId: string }).spaceId
              : undefined
            : undefined;
        const state = useSpacesStore.getState();
        const target =
          (requestedId ? state.spaces.find((entry) => entry.id === requestedId) : undefined) ??
          getActiveSpace(state);
        return {
          activeSpaceId: state.activeSpaceId,
          space: {
            ...target,
            layout: resolveSpaceLayout(target),
          },
          spaces: state.spaces.map((entry) => ({
            id: entry.id,
            name: entry.name,
            icon: entry.icon,
            accentColor: entry.accentColor,
            primaryAppId: entry.primaryAppId,
          })),
          registeredActions: listRegisteredAppActions().map((action) => ({
            qualifiedId: action.qualifiedId,
            title: action.title,
            description: action.description,
            readOnly: action.readOnly,
          })),
        };
      },
    });
    const unregisterConfigure = registerExtensionAppAction("sandbox.shell", {
      id: "space.configure",
      title: t`Configure Space layout`,
      description: t`Update a Space's sidebar sections, omniBarMode, chatProminence, autoTuckImmersive, topBarMode, pinnedGlances, homeGrid, themeId, or pinnedWebApps. Snapshots previousLayout for Undo.`,
      run: (rawInput) => {
        if (!rawInput || typeof rawInput !== "object") {
          throw new Error("Expected configuration object.");
        }
        const input = rawInput as {
          spaceId?: string;
          name?: string;
          themeId?: string;
          accentColor?: string;
          primaryAppId?: string | null;
          pinnedWebApps?: readonly PinnedWebApp[];
          layout?: SpaceLayoutPatch;
        };
        const state = useSpacesStore.getState();
        const target =
          (input.spaceId ? state.spaces.find((entry) => entry.id === input.spaceId) : undefined) ??
          getActiveSpace(state);
        const spacePatch = {
          ...(typeof input.name === "string" && input.name.trim() ? { name: input.name } : {}),
          ...(typeof input.themeId === "string" ? { themeId: input.themeId } : {}),
          ...(typeof input.accentColor === "string" ? { accentColor: input.accentColor } : {}),
          ...(input.primaryAppId === null || typeof input.primaryAppId === "string"
            ? { primaryAppId: input.primaryAppId }
            : {}),
          ...(Array.isArray(input.pinnedWebApps) ? { pinnedWebApps: input.pinnedWebApps } : {}),
        };
        if (Object.keys(spacePatch).length > 0) {
          updateSpace(target.id, spacePatch);
        }
        const nextLayout = input.layout
          ? updateSpaceLayout(target.id, input.layout)
          : resolveSpaceLayout(target);
        toastManager.add({
          type: "success",
          title: gtRef.current`Updated ${{ space: input.name ?? target.name }}`,
          actionProps: {
            children: gtRef.current`Undo`,
            onClick: () => {
              undoSpaceLayout(target.id);
            },
          },
        });
        return { spaceId: target.id, layout: nextLayout };
      },
    });
    const unregisterReset = registerExtensionAppAction("sandbox.shell", {
      id: "space.reset",
      title: t`Reset or undo Space layout`,
      description: t`Revert last Space layout edit ('undo') or restore template default ('default').`,
      run: (rawInput) => {
        const input = (rawInput && typeof rawInput === "object" ? rawInput : {}) as {
          spaceId?: string;
          mode?: "undo" | "default";
        };
        const state = useSpacesStore.getState();
        const target =
          (input.spaceId ? state.spaces.find((entry) => entry.id === input.spaceId) : undefined) ??
          getActiveSpace(state);
        if (input.mode === "undo") {
          const undone = undoSpaceLayout(target.id);
          return { spaceId: target.id, mode: "undo", undone };
        }
        const layout = resetSpaceLayout(target.id);
        toastManager.add({
          type: "info",
          title: gtRef.current`Reset ${{ space: target.name }} layout to default`,
        });
        return { spaceId: target.id, mode: "default", layout };
      },
    });
    return () => {
      unregisterRead();
      unregisterConfigure();
      unregisterReset();
    };
  }, []);

  return null;
}
