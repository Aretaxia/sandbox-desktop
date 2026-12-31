import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { DesktopPreviewBridge, DesktopPreviewWebviewConfig } from "@t3tools/contracts/ipc";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";

import { previewBridge } from "~/components/preview/previewBridge";
import { environmentCatalog } from "~/connection/catalog";

import { tunnelsEnvironmentLoopback } from "./browserTargetResolver";

const PREVIEW_CONFIG_STALE_TIME_MS = 5 * 60_000;
const PREVIEW_CONFIG_IDLE_TTL_MS = 10 * 60_000;

export class PreviewWebviewBridgeUnavailableError extends Schema.TaggedError<PreviewWebviewBridgeUnavailableError>()(
  "PreviewWebviewBridgeUnavailableError",
  { environmentId: Schema.String },
) {
  override get message(): string {
    return `Desktop preview configuration is unavailable for environment "${this.environmentId}".`;
  }
}

export class PreviewWebviewConfigLoadError extends Schema.TaggedError<PreviewWebviewConfigLoadError>()(
  "PreviewWebviewConfigLoadError",
  {
    environmentId: Schema.String,
    cause: Schema.Defect(),
  },
) {
  override get message(): string {
    return `Failed to load desktop preview configuration for environment "${this.environmentId}".`;
  }
}

export const PreviewWebviewConfigError = Schema.Union([
  PreviewWebviewBridgeUnavailableError,
  PreviewWebviewConfigLoadError,
]);
export type PreviewWebviewConfigError = typeof PreviewWebviewConfigError.Type;

type PreviewConfigBridge = Pick<DesktopPreviewBridge, "getPreviewConfig">;

const loadPreviewWebviewConfig = (
  environmentId: EnvironmentId,
  profileId: string | undefined,
  tunnelLoopback: boolean,
  bridge: PreviewConfigBridge | null = previewBridge,
): Effect.Effect<DesktopPreviewWebviewConfig, PreviewWebviewConfigError> => {
  if (bridge === null) {
    return Effect.fail(new PreviewWebviewBridgeUnavailableError({ environmentId }));
  }

  return Effect.tryPromise({
    try: () => bridge.getPreviewConfig(environmentId, profileId, tunnelLoopback),
    catch: (cause) => new PreviewWebviewConfigLoadError({ environmentId, cause }),
  });
};

// Atom.family needs a primitive key; keep profile last so delimiter-containing ids round-trip.
const CONFIG_KEY_DELIMITER = "\u0000";

const configKey = (environmentId: EnvironmentId, profileId: string | undefined): string =>
  `${environmentId}${CONFIG_KEY_DELIMITER}${profileId ?? ""}`;

const parseConfigKey = (key: string): { environmentId: EnvironmentId; profileId?: string } => {
  const delimiter = key.indexOf(CONFIG_KEY_DELIMITER);
  const environmentId = (delimiter === -1 ? key : key.slice(0, delimiter)) as EnvironmentId;
  const profileId = delimiter === -1 ? "" : key.slice(delimiter + CONFIG_KEY_DELIMITER.length);
  return {
    environmentId,
    ...(profileId === "" ? {} : { profileId }),
  };
};

const previewWebviewConfigAtom = Atom.family((key: string) => {
  const { environmentId, profileId } = parseConfigKey(key);
  // The catalog knows the target before the environment connects, and a change re-routes the partition.
  return Atom.make((get) =>
    loadPreviewWebviewConfig(
      environmentId,
      profileId,
      tunnelsEnvironmentLoopback(
        get(environmentCatalog.catalogValueAtom).entries.get(environmentId)?.target,
      ),
    ),
  ).pipe(
    Atom.swr({
      staleTime: PREVIEW_CONFIG_STALE_TIME_MS,
      revalidateOnMount: true,
    }),
    Atom.setIdleTTL(PREVIEW_CONFIG_IDLE_TTL_MS),
    Atom.withLabel(`preview:webview-config:${key}`),
  );
});

export type PreviewWebviewConfigState =
  | { readonly status: "loading"; readonly retry: () => void }
  | {
      readonly status: "ready";
      readonly config: DesktopPreviewWebviewConfig;
      readonly retry: () => void;
    }
  | { readonly status: "error"; readonly message: string; readonly retry: () => void };

export function usePreviewWebviewConfig(
  environmentId: EnvironmentId,
  profileId?: string,
): PreviewWebviewConfigState {
  const atom = previewWebviewConfigAtom(configKey(environmentId, profileId));
  const result = useAtomValue(atom);
  const retry = useAtomRefresh(atom);
  if (AsyncResult.isSuccess(result)) {
    return { status: "ready", config: result.value, retry };
  }
  if (AsyncResult.isFailure(result)) {
    const previous = AsyncResult.getOrElse(result, () => null);
    if (previous !== null) {
      return { status: "ready", config: previous, retry };
    }
    const squashed = Cause.squash(result.cause);
    const message = squashed instanceof Error ? squashed.message : String(squashed);
    return { status: "error", message, retry };
  }
  return { status: "loading", retry };
}
