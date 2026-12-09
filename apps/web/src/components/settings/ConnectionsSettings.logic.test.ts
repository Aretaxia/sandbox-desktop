import { describe, expect, it } from "vite-plus/test";
import {
  isServerNetworkAccessible,
  resolveCurrentOriginPairingUrl,
  selectQrEndpointOption,
  togglePairingScopeSelection,
} from "./ConnectionsSettings.logic";
import { buildSandboxMobilePairingLinks, collectSandboxMobileRoutes } from "./pairingUrls";

describe("togglePairingScopeSelection", () => {
  it.each([
    {
      label: "adds terminal:read when terminal:operate is selected",
      current: ["orchestration:read"],
      scope: "terminal:operate",
      checked: true,
      expected: ["orchestration:read", "terminal:operate", "terminal:read"],
    },
    {
      label: "drops terminal:operate when terminal:read is cleared",
      current: ["terminal:read", "terminal:operate", "relay:read"],
      scope: "terminal:read",
      checked: false,
      expected: ["relay:read"],
    },
    {
      label: "toggles unrelated scopes on their own",
      current: ["terminal:read"],
      scope: "filesystem:read",
      checked: true,
      expected: ["terminal:read", "filesystem:read"],
    },
  ] as const)("$label", ({ current, scope, checked, expected }) => {
    expect(togglePairingScopeSelection(current, scope, checked)).toEqual(expected);
  });
});

describe("resolveCurrentOriginPairingUrl", () => {
  it.each([
    ["t3code://app/settings/connections", null],
    ["http://127.0.0.1:3774/settings", null],
    ["https://host.example.ts.net/settings", "https://host.example.ts.net/pair#token=abc"],
  ])("from %s", (href, expected) => {
    expect(resolveCurrentOriginPairingUrl("abc", href)).toBe(expected);
  });
});

describe("selectQrEndpointOption", () => {
  const options = [
    {
      id: "desktop-loopback:4780",
      preferenceKey: "desktop-core:loopback:http",
      qrShareable: false,
    },
    {
      id: "tailscale-ip:http://100.84.12.7:4780",
      preferenceKey: "tailscale:ip:http",
      qrShareable: true,
    },
    {
      id: "tailscale-ip:http://100.84.12.8:4780",
      preferenceKey: "tailscale:ip:http",
      qrShareable: true,
    },
    {
      id: "desktop-lan:http://192.168.1.42:4780",
      preferenceKey: "desktop-core:lan:http",
      qrShareable: true,
    },
  ];

  it("skips non-QR-shareable options in the fallback so the panel never opens on loopback", () => {
    expect(selectQrEndpointOption(options, "tailscale-ip:gone", "nope")?.id).toBe(
      "tailscale-ip:http://100.84.12.7:4780",
    );
  });
});

describe("isServerNetworkAccessible", () => {
  const served = [{ kind: "tailnet", httpBaseUrl: "https://host.example.ts.net:8443/" }] as const;
  it.each([
    { authPolicy: "remote-reachable", directEndpoints: undefined, expected: true },
    { authPolicy: "loopback-browser", directEndpoints: undefined, expected: false },
    { authPolicy: "loopback-browser", directEndpoints: served, expected: true },
  ] as const)("$authPolicy with $directEndpoints.length endpoints", (row) => {
    expect(isServerNetworkAccessible(row)).toBe(row.expected);
  });
});

describe("buildSandboxMobilePairingLinks", () => {
  it("excludes loopback/unavailable endpoints, orders LAN -> Tailscale -> Relay, and puts token in fragment", () => {
    const routes = collectSandboxMobileRoutes({
      endpoints: [
        {
          id: "loopback",
          label: "Loopback",
          provider: { id: "desktop-core", label: "Local", kind: "core", isAddon: false },
          httpBaseUrl: "http://127.0.0.1:3773",
          wsBaseUrl: "ws://127.0.0.1:3773",
          reachability: "loopback",
          compatibility: { hostedHttpsApp: "mixed-content-blocked", desktopApp: "compatible" },
          source: "desktop-core",
          status: "available",
        },
        {
          id: "tailscale-https",
          label: "Tailscale HTTPS",
          provider: { id: "tailscale", label: "Tailscale", kind: "private-network", isAddon: true },
          httpBaseUrl: "https://zephyr.tailnet.ts.net/",
          wsBaseUrl: "wss://zephyr.tailnet.ts.net/",
          reachability: "private-network",
          compatibility: { hostedHttpsApp: "compatible", desktopApp: "compatible" },
          source: "desktop-addon",
          status: "available",
        },
        {
          id: "lan-1",
          label: "LAN",
          provider: { id: "desktop-core", label: "LAN", kind: "core", isAddon: false },
          httpBaseUrl: "http://192.168.1.42:3773/",
          wsBaseUrl: "ws://192.168.1.42:3773/",
          reachability: "lan",
          compatibility: { hostedHttpsApp: "mixed-content-blocked", desktopApp: "compatible" },
          source: "desktop-core",
          status: "available",
        },
      ],
      tunnelHostname: "zephyr.t3coderelay.com",
    });

    expect(routes).toEqual([
      { kind: "lan", url: "http://192.168.1.42:3773" },
      { kind: "tailscale", url: "https://zephyr.tailnet.ts.net" },
      { kind: "relay", url: "https://zephyr.t3coderelay.com" },
    ]);

    const links = buildSandboxMobilePairingLinks({
      environmentId: "env-zephyr",
      label: "Zephyr",
      credential: "ABCD-EFGH-IJKL",
      routes,
    });

    expect(links.deepLink.startsWith("sandbox://pair?")).toBe(true);
    expect(links.deepLink).toContain("#token=ABCD-EFGH-IJKL");
    expect(links.deepLink.split("#")[0]).not.toContain("ABCD-EFGH-IJKL");
    expect(links.fallbackUrl.startsWith("https://sandbox.aretaxia.com/app/code?pair=")).toBe(true);
    expect(links.fallbackUrl).toContain("#token=ABCD-EFGH-IJKL");
    expect(links.fallbackUrl.split("#")[0]).not.toContain("ABCD-EFGH-IJKL");
  });
});
