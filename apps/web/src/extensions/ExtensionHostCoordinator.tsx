import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import type { ExtensionId, InstalledExtension } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";
import { useEffect } from "react";

import { extensionCredentials, extensionEndpointUrl } from "./extensionFetch";
import { toastManager } from "../components/ui/toast";
import { useNewThreadHandler } from "../hooks/useHandleNewThread";
import { useScratchProject } from "../hooks/useScratchProject";
import { useProjects } from "../state/entities";
import { useConnectedEnvironmentIds, usePrimaryEnvironmentId } from "../state/environments";
import { useEnvironmentQuery } from "../state/query";
import { serverEnvironment } from "../state/server";
import { readPreparedConnection } from "../state/session";
import { useAtomCommand } from "../state/use-atom-command";
import { activateInstalledExtension } from "./extensionLoader";
import {
  configureExtensionHostCallbacks,
  setExtensionActivationError,
  setInstalledExtensionsSnapshot,
  setWorkspaceMode,
} from "./extensionRuntime";

interface ActiveExtensionHandle {
  readonly key: string;
  readonly cleanup: () => void;
}

const activeHandles = new Map<string, ActiveExtensionHandle>();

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

export function ExtensionHostCoordinator() {
  const gt = useGT();
  const formatMessage = useMessages();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const navigate = useNavigate();
  const projects = useProjects();
  const connected = useConnectedEnvironmentIds();
  const handleNewThread = useNewThreadHandler();
  const { scratchEnvironmentId, openScratchProject } = useScratchProject();
  const storageGetCmd = useAtomCommand(serverEnvironment.extensionStorageGet, {
    reportFailure: false,
  });
  const storageSetCmd = useAtomCommand(serverEnvironment.extensionStorageSet, {
    reportFailure: false,
  });
  const rollbackCmd = useAtomCommand(serverEnvironment.rollbackExtension);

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
        if (!primaryEnvironmentId) return;
        const result = await rollbackCmd({
          environmentId: primaryEnvironmentId,
          input: { id: extensionId as ExtensionId },
        });
        if (result._tag === "Success") {
          toastManager.add({
            type: "success",
            title: gt`Restored previous version`,
            description: gt`Rolled back ${extensionId} to ${result.value.restoredSnapshotId}.`,
          });
        }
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
        const activeProjects = projects.filter((p) => p.archivedAt == null);
        const preferred =
          activeProjects.find((p) => connected.includes(p.environmentId)) ?? activeProjects[0];
        if (preferred) {
          await handleNewThread(scopeProjectRef(preferred.environmentId, preferred.id), {
            prompt: fullPrompt,
          });
        }
      },
    });
  }, [
    connected,
    gt,
    handleNewThread,
    navigate,
    openScratchProject,
    primaryEnvironmentId,
    projects,
    rollbackCmd,
    scratchEnvironmentId,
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

  return null;
}
