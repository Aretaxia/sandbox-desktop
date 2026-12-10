import type { ComposerPathSearchTarget } from "@t3tools/client-runtime/state/threads";
import { type ProjectEntry } from "@t3tools/contracts";
import { useEffect, useState } from "react";
import { msg, useMessages } from "gt-react";

import { basenameOfPath } from "../../pierre-icons";
import { useEnvironmentBearerToken, useEnvironmentHttpBaseUrl } from "~/state/environments";
import { designCredentials, designEndpointUrl } from "../preview/designFetch";
import type { ComposerCommandItem } from "./ComposerCommandMenu";

export interface DesignMentionAsset {
  readonly id: string;
  readonly name: string;
  readonly title: string;
  readonly kind: "artboard" | "asset";
  readonly scope: "project" | "studio";
  readonly relativePath: string;
  readonly fullPath: string;
  readonly url: string;
  readonly width?: number | undefined;
  readonly height?: number | undefined;
}

const MAX_DESIGN_MENTION_RESULTS = 12;
const EMPTY_DESIGN_ASSETS: ReadonlyArray<DesignMentionAsset> = [];

export function filterAndMapDesignMentionAssets(options: {
  readonly assets: ReadonlyArray<DesignMentionAsset>;
  readonly query: string;
  readonly existingPaths: ReadonlySet<string>;
  readonly studioLabel: string;
  readonly searchTarget: ComposerPathSearchTarget;
}): ReadonlyArray<Extract<ComposerCommandItem, { type: "path" }>> {
  const q = options.query.trim().toLowerCase();
  const seen = new Set(options.existingPaths);
  const out: Array<Extract<ComposerCommandItem, { type: "path" }>> = [];

  for (const asset of options.assets) {
    if (!asset.relativePath || seen.has(asset.relativePath)) continue;
    if (q.length > 0) {
      const haystacks = [
        asset.name,
        asset.title,
        asset.relativePath,
        asset.scope,
        asset.kind,
        asset.scope === "studio" ? "sandbox studio" : "design",
      ];
      if (!haystacks.some((value) => value.toLowerCase().includes(q))) {
        continue;
      }
    }
    seen.add(asset.relativePath);
    const parentDir = asset.relativePath
      .slice(0, Math.max(0, asset.relativePath.lastIndexOf("/")))
      .normalize("NFC");
    const sizeText =
      typeof asset.width === "number" && typeof asset.height === "number"
        ? `${asset.width}x${asset.height}`
        : null;
    const description =
      asset.scope === "studio"
        ? sizeText
          ? `${options.studioLabel} · ${sizeText}`
          : options.studioLabel
        : sizeText
          ? `${parentDir} · ${sizeText}`
          : parentDir;
    out.push({
      id: `path:file:${asset.relativePath}`,
      type: "path",
      path: asset.relativePath,
      pathKind: "file" satisfies ProjectEntry["kind"],
      searchTarget: options.searchTarget,
      label: basenameOfPath(asset.relativePath).normalize("NFC"),
      description,
    });
    if (out.length >= MAX_DESIGN_MENTION_RESULTS) break;
  }

  return out;
}

export function useDesignMentionAssets(options: {
  readonly enabled: boolean;
  readonly environmentId: ComposerPathSearchTarget["environmentId"];
  readonly workspaceRoot: string | null;
}) {
  const messages = useMessages();
  const studioLabel = messages(msg("Sandbox Studio"));
  const environmentHttpBaseUrl = useEnvironmentHttpBaseUrl(options.environmentId);
  const environmentBearerToken = useEnvironmentBearerToken(options.environmentId);
  const scopeKey = `${options.environmentId}:${options.workspaceRoot ?? ""}:${environmentHttpBaseUrl ?? ""}`;
  const [loaded, setLoaded] = useState<{
    readonly scopeKey: string;
    readonly assets: ReadonlyArray<DesignMentionAsset>;
  } | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- fetches saved .sandbox/design artboards and assets on demand only while @ mention menu is active
  useEffect(() => {
    if (!options.enabled || !environmentHttpBaseUrl) return;
    let cancelled = false;
    const params = new URLSearchParams();
    if (options.workspaceRoot) {
      params.set("workspaceRoot", options.workspaceRoot);
    }
    const query = params.toString();
    const endpoint = designEndpointUrl(
      environmentHttpBaseUrl,
      `/api/sandbox-design/assets${query ? `?${query}` : ""}`,
    );
    const authHeaders: Record<string, string> = environmentBearerToken
      ? { Authorization: ["Bearer", environmentBearerToken].join(" ") }
      : {};
    void fetch(endpoint, {
      credentials: designCredentials(authHeaders),
      headers: authHeaders,
    })
      .then(async (res) => {
        if (!res.ok) return null;
        return (await res.json().catch(() => null)) as {
          readonly ok?: boolean;
          readonly assets?: ReadonlyArray<DesignMentionAsset>;
        } | null;
      })
      .then((data) => {
        if (cancelled || !data?.ok || !Array.isArray(data.assets)) return;
        setLoaded({ scopeKey, assets: data.assets });
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, [
    options.enabled,
    environmentHttpBaseUrl,
    environmentBearerToken,
    options.workspaceRoot,
    scopeKey,
  ]);

  const assets =
    options.enabled && loaded?.scopeKey === scopeKey ? loaded.assets : EMPTY_DESIGN_ASSETS;

  return {
    assets,
    studioLabel,
  };
}
