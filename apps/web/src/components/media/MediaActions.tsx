import { GENERIC_MIME_TYPES, imageMimeTypeFromBytes } from "@t3tools/shared/image";
import { FrameIcon } from "lucide-react";
import { T } from "gt-react";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  requestDesignCreateArtboard,
  requestDesignOpenArtboard,
  setDesignWorkspaceMode,
  type DesignArtboardSummary,
} from "@sandbox/design/react/designWorkspaceStore";
import { designEndpointUrl, designFetchInit } from "../preview/designFetch";
import { contextMenuSourceOf } from "../../contextMenuSource";
import {
  formatFilePathForClipboard,
  type MediaActionId,
} from "@t3tools/client-runtime/media-actions";
import {
  mediaReferenceFileName,
  type MediaReference,
} from "@t3tools/client-runtime/media-reference";
import { resolveAssetUrl } from "@t3tools/client-runtime/state/assets";
import { settlePromise, squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import {
  AuthFilesystemReadScope,
  type AssetResource,
  type ContextMenuItem,
  type EnvironmentId,
  sessionGrantsScope,
  type SessionGrantInput,
  type ContextMenuSource,
} from "@t3tools/contracts";
import { AsyncResult } from "effect/reactivity";
import { msg } from "gt-react";
import { useRef, useState, type ReactElement } from "react";

import { writeTextToClipboard } from "../../hooks/useCopyToClipboard";
import { readLocalApi } from "../../localApi";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { assetEnvironment } from "../../state/assets";
import { useEnvironmentQuery } from "../../state/query";
import { environmentSession, readPreparedConnection } from "../../state/session";
import { m } from "../../i18n/messages";
import { useAtomQueryRunner } from "../../state/use-atom-query-runner";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { downloadMedia, readMediaBlob, readMediaPng } from "./mediaContent";
import { focusedClipboard } from "../../threadPopoutStore";

export interface MediaActionSource {
  readonly kind: "image" | "video";
  readonly name: string;
  readonly src: string | null;
  readonly copyImageSrc?: string;
  readonly reference?: MediaReference;
  readonly asset?: { readonly environmentId: EnvironmentId; readonly resource: AssetResource };
  readonly environmentId?: EnvironmentId;
  readonly workspaceRoot?: string | undefined;
  readonly htmlSourcePath?: string | undefined;
  readonly onOpenFile?: () => void;
}

function mediaFileName(source: MediaActionSource): string {
  return (
    (source.reference && mediaReferenceFileName(source.reference)) || source.name || source.kind
  );
}

function allowsHostMedia(session: SessionGrantInput | null) {
  return session === null || sessionGrantsScope(session, AuthFilesystemReadScope);
}

function canReadHostMedia(environmentId: EnvironmentId | null): boolean {
  if (environmentId === null) return true;
  const result = appAtomRegistry.get(environmentSession.sessionStateAtom(environmentId));
  return result._tag !== "Failure" && allowsHostMedia(AsyncResult.getOrElse(result, () => null));
}

export function useMediaActions(source: MediaActionSource) {
  const hostEnvironmentId =
    source.asset &&
    (source.asset.resource._tag === "workspace-file" || source.asset.resource._tag === "media-file")
      ? source.asset.environmentId
      : null;
  const fileSession = useEnvironmentQuery(
    hostEnvironmentId === null ? null : environmentSession.sessionStateAtom(hostEnvironmentId),
  );
  const canReadMedia =
    hostEnvironmentId === null ||
    (fileSession.error === null && fileSession.data !== null && allowsHostMedia(fileSession.data));
  const assertCanReadMedia = () => {
    if (!canReadHostMedia(hostEnvironmentId)) {
      throw new Error(m(msg("This connection cannot read host files.")));
    }
  };
  const createAssetUrl = useAtomQueryRunner(assetEnvironment.createUrl, {
    reportFailure: false,
    refresh: true,
  });
  const actionUrl = async () => {
    assertCanReadMedia();
    if (!source.asset) {
      if (!source.src) {
        throw new Error(m(msg("This media is unavailable. Try reopening the preview.")));
      }
      return source.src;
    }
    const { environmentId, resource } = source.asset;
    const connection = readPreparedConnection(environmentId);
    if (!connection) throw new Error(m(msg("Reconnect to this environment and try again.")));
    const result = await createAssetUrl({ environmentId, input: { resource } });
    if (result._tag === "Failure") throw squashAtomCommandFailure(result);
    assertCanReadMedia();
    const url = resolveAssetUrl(connection.httpBaseUrl, result.value.relativeUrl);
    if (!url) throw new Error(m(msg("The environment returned an invalid media URL.")));
    return url;
  };
  const save = async () => {
    await downloadMedia(await actionUrl(), mediaFileName(source));
  };
  const copyImage = async () => {
    assertCanReadMedia();
    const desktop = typeof window === "undefined" ? undefined : window.desktopBridge;
    if (desktop) {
      const png = await readMediaPng(source.copyImageSrc ?? (await actionUrl()));
      await desktop.writeClipboardPng(new Uint8Array(await png.arrayBuffer()));
      return;
    }
    if (!focusedClipboard()?.write || typeof ClipboardItem === "undefined") {
      throw new Error(
        m(msg("Image copying is unavailable. Use a secure browser connection or save the image.")),
      );
    }
    // Start the clipboard write in the user gesture; fetching/decoding may finish later.
    const png = source.copyImageSrc
      ? readMediaPng(source.copyImageSrc)
      : actionUrl().then(readMediaPng);
    await focusedClipboard().write([new ClipboardItem({ "image/png": png })]);
  };
  const readAttachmentFile = async () => {
    const blob = await readMediaBlob(await actionUrl());
    const reportedType = blob.type.split(";", 1)[0]?.trim() ?? "";
    const sniffedType =
      source.kind === "image" && (!reportedType || GENERIC_MIME_TYPES.has(reportedType))
        ? imageMimeTypeFromBytes(new Uint8Array(await blob.slice(0, 12).arrayBuffer()))
        : null;
    return new File([blob], mediaFileName(source), { type: sniffedType ?? reportedType });
  };
  const editInDesignMode = async () => {
    const resolvedEnvId = source.environmentId ?? source.asset?.environmentId ?? null;
    const imagePath = source.reference?.kind === "file" ? source.reference.path : undefined;
    const title = mediaFileName(source).replace(/\.[^.]+$/, "") || "Poster";
    const resolvedScope = source.workspaceRoot ? ("project" as const) : ("studio" as const);

    if (resolvedEnvId && (imagePath || source.htmlSourcePath)) {
      const connection = readPreparedConnection(resolvedEnvId);
      if (connection?.httpBaseUrl) {
        const authHeaders: Record<string, string> =
          connection.httpAuthorization?._tag === "Bearer"
            ? { Authorization: ["Bearer", connection.httpAuthorization.token].join(" ") }
            : {};
        const resolved = await fetch(
          designEndpointUrl(connection.httpBaseUrl, "/api/sandbox-design/artboards/resolve-source"),
          designFetchInit(
            {
              scope: resolvedScope,
              ...(source.workspaceRoot ? { workspaceRoot: source.workspaceRoot } : {}),
              ...(imagePath ? { imagePath } : {}),
              ...(source.htmlSourcePath ? { htmlSourcePath: source.htmlSourcePath } : {}),
              title,
            },
            authHeaders,
          ),
        )
          .then(async (res) =>
            res.ok
              ? ((await res.json().catch(() => null)) as {
                  readonly ok?: boolean;
                  readonly matched?: boolean;
                  readonly artboard?: DesignArtboardSummary;
                } | null)
              : null,
          )
          .catch(() => null);
        if (resolved?.ok && resolved.matched && resolved.artboard) {
          requestDesignOpenArtboard(resolved.artboard);
          setDesignWorkspaceMode("design");
          return;
        }
      }
    }

    const url = await actionUrl();
    const blob = await readMediaBlob(url);
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === "string") resolve(reader.result);
        else reject(new Error("Could not read image data."));
      };
      reader.onerror = () => reject(reader.error ?? new Error("Could not read image data."));
      reader.readAsDataURL(blob);
    });
    const dims = await new Promise<{ width: number; height: number } | null>((resolve) => {
      const img = new Image();
      img.onload = () => {
        if (img.naturalWidth > 0 && img.naturalHeight > 0) {
          resolve({ width: img.naturalWidth, height: img.naturalHeight });
        } else {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = dataUrl;
    });
    const fittedDims = (() => {
      if (!dims) return { width: 1080, height: 1350 };
      let width = dims.width;
      let height = dims.height;
      const largest = Math.max(width, height);
      if (largest > 2048) {
        const scale = 2048 / largest;
        width = Math.round(width * scale);
        height = Math.round(height * scale);
      }
      const smallest = Math.min(width, height);
      if (smallest < 120) {
        const scale = 120 / smallest;
        width = Math.round(width * scale);
        height = Math.round(height * scale);
      }
      return {
        width: Math.max(120, Math.min(4096, width)),
        height: Math.max(120, Math.min(4096, height)),
      };
    })();
    requestDesignCreateArtboard({
      scope: resolvedScope,
      title,
      preset: "custom",
      width: fittedDims.width,
      height: fittedDims.height,
      initialImageSrc: dataUrl,
    });
    setDesignWorkspaceMode("design");
  };
  return {
    save,
    copyImage,
    readAttachmentFile,
    editInDesignMode,
    canReadMedia,
    assertCanReadMedia,
  };
}

export function MediaActions({
  source,
  children,
  showTooltip = true,
}: {
  source: MediaActionSource;
  children: ReactElement;
  showTooltip?: boolean;
}) {
  const { save, copyImage, editInDesignMode, canReadMedia, assertCanReadMedia } =
    useMediaActions(source);
  const [tooltipOpen, setTooltipOpen] = useState(false);
  const menuOpen = useRef(false);
  const reference = source.reference;
  const tooltip = reference?.kind === "file" ? reference.path : (reference?.url ?? source.name);

  const showMenu = async (position: { x: number; y: number }, menuSource: ContextMenuSource) => {
    const api = readLocalApi();
    if (!api || menuOpen.current) return;
    menuOpen.current = true;
    setTooltipOpen(false);
    let failureTitle = m(msg("Could not open media menu"));
    let progressToast: ReturnType<typeof toastManager.add> | undefined;
    const result = await settlePromise(async () => {
      const isImage = source.kind === "image";
      const unavailable = !canReadMedia || (source.src === null && source.asset === undefined);
      const canCopyImage =
        typeof navigator !== "undefined" &&
        Boolean(focusedClipboard()?.write) &&
        typeof ClipboardItem !== "undefined";
      const items: ContextMenuItem<MediaActionId | "edit-in-design-mode">[] = [];
      if (reference?.kind === "file") {
        items.push({ id: "copy-full-path", label: m(msg("Copy full path")) });
        if (reference.relativePath)
          items.push({ id: "copy-relative-path", label: m(msg("Copy relative path")) });
      } else if (reference?.kind === "url") {
        items.push({ id: "copy-url", label: m(msg("Copy URL")) });
      }
      if (source.onOpenFile)
        items.push({
          id: "open-file",
          label: m(msg("Open in file viewer")),
          disabled: !canReadMedia,
        });
      items.push({
        id: "save",
        label: isImage ? m(msg("Save image")) : m(msg("Save video")),
        disabled: unavailable,
      });
      if (source.kind === "image") {
        items.push({
          id: "copy-image",
          label: m(msg("Copy image")),
          disabled: unavailable || !canCopyImage,
        });
        items.push({
          id: "edit-in-design-mode",
          label: m(msg("Edit in Design")),
          disabled: unavailable,
        });
      }

      const action = await api.contextMenu.show(items, position, menuSource);
      if (!action) return;
      failureTitle =
        action === "copy-full-path"
          ? m(msg("Could not copy full path"))
          : action === "copy-relative-path"
            ? m(msg("Could not copy relative path"))
            : action === "copy-url"
              ? m(msg("Could not copy url"))
              : action === "open-file"
                ? m(msg("Could not open in file viewer"))
                : action === "save"
                  ? isImage
                    ? m(msg("Could not save image"))
                    : m(msg("Could not save video"))
                  : action === "copy-image"
                    ? m(msg("Could not copy image"))
                    : action === "edit-in-design-mode"
                      ? m(msg("Could not open in Design Mode"))
                      : m(msg("Could not complete media action"));
      const text =
        action === "copy-full-path" && reference?.kind === "file"
          ? reference.path
          : action === "copy-relative-path" && reference?.kind === "file"
            ? reference.relativePath
            : action === "copy-url" && reference?.kind === "url"
              ? reference.url
              : undefined;
      if (text !== undefined) {
        const clipboardText =
          reference?.kind === "file" ? formatFilePathForClipboard(text, reference.path) : text;
        await writeTextToClipboard(
          clipboardText,
          reference?.kind === "file"
            ? {
                target: "file path",
                unavailableMessage: msg("Clipboard API is unavailable while copying file path."),
                failureMessage: msg("Failed to copy file path to the clipboard."),
              }
            : {
                target: "URL",
                unavailableMessage: msg("Clipboard API is unavailable while copying URL."),
                failureMessage: msg("Failed to copy URL to the clipboard."),
              },
        );
      } else if (action === "open-file") {
        assertCanReadMedia();
        source.onOpenFile?.();
      } else if (action === "edit-in-design-mode") {
        progressToast = toastManager.add({
          type: "loading",
          title: m(msg("Opening in Design Mode…")),
        });
        await editInDesignMode();
        toastManager.close(progressToast);
      } else if (action === "save" || action === "copy-image") {
        progressToast = toastManager.add({
          type: "loading",
          title:
            action === "save"
              ? isImage
                ? m(msg("Preparing image download…"))
                : m(msg("Preparing video download…"))
              : m(msg("Copying image…")),
        });
        await (action === "save" ? save() : copyImage());
        toastManager.close(progressToast);
      }
    });
    if (AsyncResult.isFailure(result)) {
      const error = squashAtomCommandFailure(result);
      const toast = stackedThreadToast({
        type: "error",
        title: failureTitle,
        description: thrownErrorMessage(error, m) ?? m(msg("The media action failed.")),
      });
      if (progressToast) toastManager.update(progressToast, toast);
      else toastManager.add(toast);
    }
    menuOpen.current = false;
  };

  const unavailable = !canReadMedia || (source.src === null && source.asset === undefined);

  return (
    <div className="group/media relative inline-flex max-w-full">
      <Tooltip disabled={!showTooltip} open={tooltipOpen} onOpenChange={setTooltipOpen}>
        <TooltipTrigger
          render={children}
          tabIndex={0}
          onContextMenu={(event) => {
            if (event.defaultPrevented) return;
            event.preventDefault();
            event.stopPropagation();
            const bounds = event.currentTarget.getBoundingClientRect();
            void showMenu(
              event.clientX === 0 && event.clientY === 0
                ? { x: bounds.left, y: bounds.bottom }
                : { x: event.clientX, y: event.clientY },
              contextMenuSourceOf(event),
            );
          }}
          onKeyDown={(event) => {
            if (
              event.defaultPrevented ||
              !(event.key === "ContextMenu" || (event.shiftKey && event.key === "F10"))
            )
              return;
            event.preventDefault();
            event.stopPropagation();
            const bounds = event.currentTarget.getBoundingClientRect();
            void showMenu({ x: bounds.left, y: bounds.bottom }, "keyboard");
          }}
        />
        <TooltipPopup variant={reference?.kind === "file" ? "path" : "code"}>
          {tooltip}
        </TooltipPopup>
      </Tooltip>
      {source.kind === "image" && !unavailable ? (
        <button
          type="button"
          data-sandbox-open-in-design
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            void editInDesignMode().catch((error) => {
              toastManager.add(
                stackedThreadToast({
                  type: "error",
                  title: m(msg("Could not open in Design Mode")),
                  description: thrownErrorMessage(error, m) ?? m(msg("The media action failed.")),
                }),
              );
            });
          }}
          className="absolute right-2 bottom-2 z-10 inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border border-border/80 bg-card/95 px-2.5 text-2xs font-medium text-foreground opacity-0 shadow-md backdrop-blur-sm transition-opacity group-hover/media:opacity-100 hover:border-primary/60 hover:bg-card focus-visible:opacity-100"
        >
          <FrameIcon className="size-3 text-primary" />
          <span>
            <T>Open in Design</T>
          </span>
        </button>
      ) : null}
    </div>
  );
}
