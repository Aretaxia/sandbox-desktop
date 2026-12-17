import type { EnvironmentId, ScopedThreadRef } from "@t3tools/contracts";
import {
  HTML_RENDER_COLUMN_WIDTH,
  HTML_RENDER_FULLSCREEN_PARAM,
  htmlRenderFileName,
  htmlRenderFrameHeight,
  type HtmlRenderReference,
} from "@t3tools/shared/htmlRender";
import { T, useGT, Var } from "gt-react";
import { Maximize2Icon, PaletteIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { useExtensionArtifactActions } from "~/extensions/extensionRuntime";
import { useAssetUrlRefresh } from "~/assets/assetUrls";
import { useLongLivedAssetUrl } from "~/assets/longLivedAssetUrls";

import { HtmlRenderDocument } from "../files/BrowserDocumentFrame";
import { Button } from "../ui/button";
import { toastManager } from "../ui/toast";
import { HtmlRenderDialog } from "./HtmlRenderDialog";
import { observeResize } from "~/lib/observeResize";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

const MIN_URL_LIFE_MS = 5 * 60_000;
const MAX_MEASURED_CONTENT_HEIGHTS = 200;

// The height each render's page last reported, so a remounted frame opens at it before its page loads.
const measuredContentHeights = new Map<string, number>();

function rememberContentHeight(attachmentId: string, height: number) {
  measuredContentHeights.delete(attachmentId);
  measuredContentHeights.set(attachmentId, height);
  if (measuredContentHeights.size > MAX_MEASURED_CONTENT_HEIGHTS) {
    const oldest = measuredContentHeights.keys().next().value;
    if (oldest !== undefined) measuredContentHeights.delete(oldest);
  }
}

export function HtmlRenderFrame(props: {
  readonly environmentId: EnvironmentId;
  readonly htmlRender: HtmlRenderReference;
  readonly threadRef: ScopedThreadRef | undefined;
  readonly workspaceRoot?: string | undefined;
  readonly onFullscreenChange?: (fullscreen: boolean) => void;
}) {
  const gt = useGT();
  const artifactActions = useExtensionArtifactActions("html-render");
  const [openingDesign, setOpeningDesign] = useState(false);
  const { attachmentId, title } = props.htmlRender;
  const [width, setWidth] = useState(HTML_RENDER_COLUMN_WIDTH);
  const observeBox = (box: HTMLDivElement) => {
    setWidth(box.clientWidth);
    return observeResize(box, ([entry]) => {
      if (entry) setWidth(entry.contentRect.width);
    });
  };
  // Client fonts can exceed the server-measured height and cause nested scrolling.
  const [contentHeight, setContentHeight] = useState(() =>
    measuredContentHeights.get(attachmentId),
  );
  const height = htmlRenderFrameHeight(props.htmlRender, width, contentHeight);
  const fileName = htmlRenderFileName(title);
  const resource = {
    _tag: "attachment" as const,
    attachmentId,
    fileName,
    mimeType: "text/html",
    disposition: "inline" as const,
  };
  // The frame keeps the first URL it loads, so later mints do not reload the page.
  const [loaded, setLoaded] = useState<{ src: string; expiresAt: number } | null>(null);
  const assetUrl = useLongLivedAssetUrl(loaded === null ? props.environmentId : null, resource);
  if (loaded === null && assetUrl._tag === "Success") {
    setLoaded({ src: assetUrl.url, expiresAt: assetUrl.expiresAt });
  }
  const src = loaded?.src ?? null;
  const failed = loaded === null && assetUrl._tag === "Failure";
  const refresh = useAssetUrlRefresh(props.environmentId, resource);
  const [expandedSrc, setExpandedSrc] = useState<string | null>(null);
  const { onFullscreenChange } = props;

  // Tied to the viewer's lifetime: unmounting while expanded must still release
  // the timeline's follow pin, which a close handler alone never reaches.
  const expanded = expandedSrc !== null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- holds the parent's fullscreen pin while expanded and releases it on collapse or unmount
  useEffect(() => {
    if (!expanded) return;
    onFullscreenChange?.(true);
    return () => onFullscreenChange?.(false);
  }, [expanded, onFullscreenChange]);

  return (
    <div ref={observeBox} className="group/html-render relative" style={{ height }}>
      {src !== null ? (
        <>
          <HtmlRenderDocument
            src={src}
            title={title}
            threadRef={props.threadRef}
            className="block size-full"
            containScroll
            onContentHeight={(height) => {
              rememberContentHeight(attachmentId, height);
              setContentHeight(height);
            }}
            onFullscreenChange={onFullscreenChange}
          />
          <div className="absolute end-2 top-2 flex items-center gap-1 opacity-90 transition-opacity duration-150 focus-within:opacity-100 group-hover/html-render:opacity-100">
            {artifactActions.map((action) => (
              <Button
                key={`${action.extensionId}:${action.id}`}
                type="button"
                size="xs"
                variant="glass"
                disabled={openingDesign}
                onClick={() => {
                  setOpeningDesign(true);
                  void Promise.resolve(
                    action.run({
                      target: "html-render",
                      environmentId: props.environmentId,
                      workspaceRoot: props.workspaceRoot ?? null,
                      title: title || gt`Visual`,
                      readHtml: async () => {
                        const targetUrl =
                          loaded !== null && loaded.expiresAt - Date.now() > MIN_URL_LIFE_MS
                            ? src
                            : await refresh().catch(() => null);
                        if (!targetUrl) return null;
                        const res = await fetch(targetUrl).catch(() => null);
                        return res?.ok ? await res.text().catch(() => null) : null;
                      },
                      width: Math.max(
                        240,
                        Math.min(2400, Math.round(width || HTML_RENDER_COLUMN_WIDTH)),
                      ),
                      height: Math.max(240, Math.min(2400, Math.round(height || 640))),
                    }),
                  )
                    .catch((error) => {
                      toastManager.add({
                        type: "error",
                        title: gt`Could not open visual`,
                        description:
                          error instanceof Error
                            ? error.message
                            : gt`Could not open visual in ${action.label}.`,
                      });
                    })
                    .finally(() => {
                      setOpeningDesign(false);
                    });
                }}
              >
                <PaletteIcon />
                <span>
                  <Var>{action.label}</Var>
                </span>
              </Button>
            ))}
            <SharedTooltipTrigger
              render={
                <Button
                  aria-label={gt`Open full screen`}
                  size="icon-xs"
                  variant="glass"
                  onClick={async () => {
                    const url =
                      loaded !== null && loaded.expiresAt - Date.now() > MIN_URL_LIFE_MS
                        ? src
                        : await refresh().catch(() => null);
                    if (url !== null) {
                      const fullscreenUrl = new URL(url, window.location.href);
                      fullscreenUrl.searchParams.set(HTML_RENDER_FULLSCREEN_PARAM, "");
                      setExpandedSrc(fullscreenUrl.href);
                    } else
                      toastManager.add({
                        type: "error",
                        title: gt`Page unavailable`,
                        description: gt`Reconnect to the environment and try again.`,
                      });
                  }}
                />
              }
              label={
                <>
                  <T>Open full screen</T>
                </>
              }
              side="left"
            >
              <Maximize2Icon className="size-3.5" />
            </SharedTooltipTrigger>
          </div>
          {expandedSrc !== null ? (
            <HtmlRenderDialog
              src={expandedSrc}
              htmlRender={props.htmlRender}
              threadRef={props.threadRef}
              onClose={() => setExpandedSrc(null)}
            />
          ) : null}
        </>
      ) : failed ? (
        <p className="flex size-full items-center justify-center text-muted-foreground text-xs">
          <T>
            Unable to load <Var>{title}</Var>
          </T>
        </p>
      ) : null}
    </div>
  );
}
