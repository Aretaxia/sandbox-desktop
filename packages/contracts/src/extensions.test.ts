import * as Schema from "effect/Schema";
import { describe, expect, it } from "vite-plus/test";

import {
  AuthSettingsWriteScope,
  checkExtensionCompatibility,
  clientRpcRequiredScopes,
  ExtensionCatalogDocument,
  ExtensionInstallInput,
  ExtensionManifest,
  getExtensionUpdateState,
  type InstalledExtension,
  WS_METHODS,
} from "./index.ts";

const decodeManifest = Schema.decodeUnknownSync(ExtensionManifest);
const decodeInstallInput = Schema.decodeUnknownSync(ExtensionInstallInput);
const decodeCatalogDocument = Schema.decodeUnknownSync(ExtensionCatalogDocument);

describe("extension contracts", () => {
  it("decodes a valid sandbox-extension manifest", () => {
    const manifest = decodeManifest({
      id: "sandbox.design",
      name: "Design Mode",
      version: "1.0.0",
      description: "Visual artboard canvas, inspector, and live edit bridge.",
      author: "T3 Sandbox",
      category: "design",
      badge: "Official",
      starterPreset: "design",
      permissions: ["ui.slots", "workspace.read", "workspace.write", "preview.bridge", "mcp.tools"],
      slots: [
        { kind: "workspace-mode", id: "design", label: "Design" },
        { kind: "sidebar", id: "design-sidebar" },
        { kind: "main-canvas", id: "design-canvas" },
      ],
      mcpTools: ["sandbox_design_status", "sandbox_design_edit"],
      entry: {
        ui: "dist/ui.mjs",
        css: "dist/ui.css",
      },
    });

    expect(manifest.id).toBe("sandbox.design");
    expect(manifest.permissions).toContain("preview.bridge");
    expect(manifest.slots).toHaveLength(3);
  });

  it("rejects invalid extension IDs and enforces guarded RPC scopes", () => {
    expect(
      decodeInstallInput({
        source: { kind: "url", url: "https://github.com/example/my-extension" },
      }).source.kind,
    ).toBe("url");

    expect(() =>
      decodeManifest({
        id: "../bad-id",
        name: "Bad",
        version: "1.0.0",
        description: "Invalid",
        permissions: [],
        slots: [],
        entry: {},
      }),
    ).toThrow();

    expect(clientRpcRequiredScopes(WS_METHODS.extensionsInstall, {})).toEqual([
      AuthSettingsWriteScope,
    ]);
    expect(clientRpcRequiredScopes(WS_METHODS.extensionsUninstall, {})).toEqual([
      AuthSettingsWriteScope,
    ]);
  });

  it("decodes catalog.json documents and computes compatibility and update state", () => {
    const doc = decodeCatalogDocument({
      schemaVersion: 1,
      generatedAt: "2026-12-17T00:00:00.000Z",
      entries: [
        {
          id: "sandbox.design",
          name: "Design Mode",
          tagline: "Visual layout inspector and artboards",
          description: "Full Design Mode suite",
          version: "0.2.0",
          tier: "official",
          featured: true,
          author: { name: "Sandbox", github: "Aretaxia" },
          icon: "palette",
          tags: ["design"],
          surfaces: ["web", "desktop"],
          minSdkVersion: "0.1.0",
          permissions: ["ui.slots", "mcp.tools", "network.fetch"],
          repositoryUrl: "https://github.com/Aretaxia/sandbox-apps",
          source: {
            type: "tarball",
            url: "https://github.com/Aretaxia/sandbox-apps/releases/download/sandbox-design@0.2.0/sandbox-design-0.2.0.tgz",
            integrity: "sha256-abc123",
          },
        },
      ],
    });
    expect(doc.entries).toHaveLength(1);
    expect(checkExtensionCompatibility({ minSdkVersion: "0.1.0" }, "0.1.0")).toBe("compatible");
    expect(checkExtensionCompatibility({ minSdkVersion: "0.2.0" }, "0.1.0")).toBe(
      "requires-sandbox-update",
    );
    expect(checkExtensionCompatibility({ maxSdkVersion: "0.0.9" }, "0.1.0")).toBe("incompatible");

    const installed: InstalledExtension = {
      manifest: {
        id: "sandbox.design" as InstalledExtension["manifest"]["id"],
        name: "Design Mode",
        version: "0.1.0",
        description: "Old",
        permissions: ["ui.slots", "mcp.tools"],
        slots: [],
        entry: { ui: "dist/ui.mjs" },
      },
      enabled: true,
      source: {
        kind: "catalog",
        extensionId: "sandbox.design" as InstalledExtension["manifest"]["id"],
      },
      installedAt: "2026-12-17T00:00:00.000Z",
      updatedAt: "2026-12-17T00:00:00.000Z",
      assetBasePath: "/api/extensions/sandbox.design/0.1.0",
      sourceRepo: "https://github.com/community/design",
    };

    const update = getExtensionUpdateState(
      {
        manifest: {
          ...installed.manifest,
          version: "0.2.0",
          permissions: ["ui.slots", "mcp.tools", "network.fetch"],
        },
        repositoryUrl: "https://github.com/Aretaxia/sandbox-apps",
      },
      installed,
    );
    expect(update).toEqual({
      hasUpdate: true,
      addedPermissions: ["network.fetch"],
      repoChanged: true,
    });
  });
});
