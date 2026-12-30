import type { AdvertisedEndpoint } from "@t3tools/contracts";
import { setPairingTokenOnUrl } from "@t3tools/shared/remote";

import { configuredHostedAppUrl } from "../../hostedPairing";

export const DEFAULT_SANDBOX_MOBILE_WEB_URL = "https://sandbox.aretaxia.com";
const MAX_SANDBOX_MOBILE_ROUTES = 4;

export type SandboxMobileRouteKind = "lan" | "tailscale" | "relay";

export interface SandboxMobileRouteHint {
  readonly kind: SandboxMobileRouteKind;
  readonly url: string;
}

export interface SandboxMobilePairingLinks {
  readonly deepLink: string;
  readonly fallbackUrl: string;
  readonly routes: ReadonlyArray<SandboxMobileRouteHint>;
}

function encodeBase64UrlUtf8(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/gu, "-").replace(/\//gu, "_").replace(/=+$/u, "");
}

function normalizeOriginUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

export function collectSandboxMobileRoutes(input: {
  readonly endpoints: ReadonlyArray<AdvertisedEndpoint>;
  readonly tunnelHostname?: string | null;
}): ReadonlyArray<SandboxMobileRouteHint> {
  const seen = new Set<string>();
  const lan: SandboxMobileRouteHint[] = [];
  const tailscale: SandboxMobileRouteHint[] = [];
  const relay: SandboxMobileRouteHint[] = [];

  for (const endpoint of input.endpoints) {
    if (endpoint.status === "unavailable" || endpoint.reachability === "loopback") {
      continue;
    }
    const url = normalizeOriginUrl(endpoint.httpBaseUrl);
    if (!url || seen.has(url)) continue;
    seen.add(url);

    const isTailscale =
      endpoint.provider.id.toLowerCase().includes("tailscale") ||
      url.toLowerCase().includes(".ts.net") ||
      (endpoint.reachability === "private-network" && url.startsWith("https://"));

    if (isTailscale) {
      tailscale.push({ kind: "tailscale", url });
    } else if (endpoint.provider.kind === "tunnel") {
      relay.push({ kind: "relay", url });
    } else {
      lan.push({ kind: "lan", url });
    }
  }

  const rawTunnel = input.tunnelHostname?.trim();
  if (rawTunnel) {
    const tunnelUrl = normalizeOriginUrl(
      /^https?:\/\//i.test(rawTunnel) ? rawTunnel : `https://${rawTunnel}`,
    );
    if (tunnelUrl && !seen.has(tunnelUrl)) {
      seen.add(tunnelUrl);
      relay.push({ kind: "relay", url: tunnelUrl });
    }
  }

  return [...lan, ...tailscale, ...relay].slice(0, MAX_SANDBOX_MOBILE_ROUTES);
}

export function buildSandboxMobilePairingLinks(input: {
  readonly environmentId: string;
  readonly label: string;
  readonly credential: string;
  readonly routes: ReadonlyArray<SandboxMobileRouteHint>;
  readonly webAppUrl?: string;
}): SandboxMobilePairingLinks {
  const trimmedLabel = input.label.trim() || "Sandbox Desktop";
  const encodedRoutes = encodeBase64UrlUtf8(JSON.stringify(input.routes));
  const deepLinkParams = new URLSearchParams({
    v: "1",
    env: input.environmentId,
    name: trimmedLabel,
    routes: encodedRoutes,
  });
  const tokenHash = new URLSearchParams([["token", input.credential]]).toString();
  const deepLink = `sandbox://pair?${deepLinkParams.toString()}#${tokenHash}`;

  const fallbackPayload = encodeBase64UrlUtf8(
    JSON.stringify({
      v: 1,
      env: input.environmentId,
      name: trimmedLabel,
      routes: input.routes,
    }),
  );
  const fallbackBase = new URL("/app/code", input.webAppUrl ?? DEFAULT_SANDBOX_MOBILE_WEB_URL);
  fallbackBase.searchParams.set("pair", fallbackPayload);
  fallbackBase.hash = tokenHash;

  return {
    deepLink,
    fallbackUrl: fallbackBase.toString(),
    routes: input.routes,
  };
}

export function resolveDesktopPairingUrl(endpointUrl: string, credential: string): string {
  const url = new URL(endpointUrl);
  url.pathname = "/pair";
  return setPairingTokenOnUrl(url, credential).toString();
}

export function resolveHostedPairingUrl(endpointUrl: string, credential: string): string | null {
  const endpoint = new URL(endpointUrl);
  if (endpoint.protocol !== "https:") {
    return null;
  }

  const url = new URL("/pair", configuredHostedAppUrl());
  url.searchParams.set("host", endpointUrl);
  return setPairingTokenOnUrl(url, credential).toString();
}
