import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import type { ExtensionId } from "@t3tools/contracts";
import { useGT, useMessages } from "gt-react";
import { useState } from "react";

import { toastManager } from "../components/ui/toast";
import { useEnvironments, usePrimaryEnvironmentId } from "../state/environments";
import { serverEnvironment } from "../state/server";
import { useAtomCommand } from "../state/use-atom-command";

export function useSyncExtensionToLinkedMachines() {
  const gt = useGT();
  const formatMessage = useMessages();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const { environments } = useEnvironments();
  const exportSourceCmd = useAtomCommand(serverEnvironment.exportExtensionSource, {
    reportFailure: false,
  });
  const applySourceCmd = useAtomCommand(serverEnvironment.applyExtensionSource, {
    reportFailure: false,
  });
  const [syncingExtensionId, setSyncingExtensionId] = useState<ExtensionId | null>(null);

  const linkedTargets = environments.filter(
    (env) => env.environmentId !== primaryEnvironmentId && env.connection.phase === "connected",
  );

  const syncExtension = async (extensionId: ExtensionId, appName: string) => {
    if (!primaryEnvironmentId || linkedTargets.length === 0 || syncingExtensionId !== null) {
      return { ok: false as const, syncedCount: 0 };
    }
    setSyncingExtensionId(extensionId);
    try {
      const exported = await exportSourceCmd({
        environmentId: primaryEnvironmentId,
        input: { id: extensionId },
      });
      if (exported._tag !== "Success") {
        const message =
          thrownErrorMessage(squashAtomCommandFailure(exported), formatMessage) ??
          gt`Could not export app source files.`;
        toastManager.add({
          type: "error",
          title: gt`Could not sync ${{ app: appName }}`,
          description: message,
        });
        return { ok: false as const, syncedCount: 0 };
      }
      if (exported.value.files.length === 0) {
        toastManager.add({
          type: "info",
          title: gt`Nothing to sync`,
          description: gt`${{ app: appName }} has no editable source files.`,
        });
        return { ok: false as const, syncedCount: 0 };
      }

      const sourceFiles = exported.value.files.map((file) => ({
        relativePath: file.relativePath,
        content: file.content,
      }));
      const sourceLabel =
        environments.find((env) => env.environmentId === primaryEnvironmentId)?.label ??
        gt`primary machine`;

      const outcomes = await Promise.all(
        linkedTargets.map(async (target) => {
          const applied = await applySourceCmd({
            environmentId: target.environmentId,
            input: {
              id: extensionId,
              files: sourceFiles,
              reason: `Synced from ${sourceLabel}`,
            },
          });
          if (applied._tag === "Success") {
            return {
              label: target.label,
              ok: true as const,
              durationMs: applied.value.durationMs,
            };
          }
          return {
            label: target.label,
            ok: false as const,
            error:
              thrownErrorMessage(squashAtomCommandFailure(applied), formatMessage) ??
              gt`Sync failed`,
          };
        }),
      );

      const succeeded = outcomes.filter((item) => item.ok);
      const failed = outcomes.filter((item) => !item.ok);

      if (succeeded.length > 0) {
        const names = succeeded.map((item) => item.label).join(", ");
        const maxDuration = Math.max(...succeeded.map((item) => item.durationMs ?? 0));
        toastManager.add({
          type: "success",
          title: gt`Synced ${{ app: appName }}`,
          description:
            maxDuration > 0
              ? gt`Updated on ${{ targets: names }} (${{ ms: String(Math.round(maxDuration)) }}ms).`
              : gt`Updated on ${{ targets: names }}.`,
        });
      }

      if (failed.length > 0) {
        toastManager.add({
          type: "error",
          title: gt`Some machines could not sync ${{ app: appName }}`,
          description: failed.map((item) => `${item.label}: ${item.error}`).join(" · "),
        });
      }

      return { ok: failed.length === 0 && succeeded.length > 0, syncedCount: succeeded.length };
    } finally {
      setSyncingExtensionId(null);
    }
  };

  return {
    linkedTargets,
    syncingExtensionId,
    syncExtension,
  };
}
