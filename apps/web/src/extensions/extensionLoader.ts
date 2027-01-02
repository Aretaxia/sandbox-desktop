import type { InstalledExtension } from "@t3tools/contracts/extensions";

import { extensionCredentials, extensionEndpointUrl } from "./extensionFetch";
import {
  clearPendingInlineModule,
  createExtensionSdk,
  installExtensionRuntimeGlobal,
  registerPendingInlineModule,
  type SandboxExtensionModule,
  unregisterExtensionContributions,
} from "./extensionRuntime";

interface ExtensionConnectionInfo {
  readonly httpBaseUrl: string;
  readonly authHeaders?: Record<string, string>;
}

function hasCustomAuthHeader(authHeaders?: Record<string, string>): boolean {
  if (!authHeaders) return false;
  return Object.entries(authHeaders).some(
    ([key, value]) => key.toLowerCase() === "authorization" && value.trim().length > 0,
  );
}

function normalizeLoadedModule(loaded: unknown): SandboxExtensionModule | null {
  if (!loaded || typeof loaded !== "object") return null;
  const candidate =
    "default" in loaded && loaded.default && typeof loaded.default === "object"
      ? loaded.default
      : loaded;
  if (
    candidate &&
    typeof candidate === "object" &&
    "activate" in candidate &&
    typeof (candidate as { activate?: unknown }).activate === "function"
  ) {
    return candidate as SandboxExtensionModule;
  }
  return null;
}

async function importViaInlineModuleScript(
  extensionId: string,
  code: string,
): Promise<SandboxExtensionModule> {
  const key = `${extensionId}:${Date.now()}:${Math.random().toString(36).slice(2)}`;
  const scriptEl = document.createElement("script");
  scriptEl.type = "module";

  const exportDefaultPattern = /\bexport\s+default\s+/;
  const exportNamedAsDefaultPattern =
    /\bexport\s*\{[^}]*\b([A-Za-z_$][\w$]*)\s+as\s+default\b[^}]*\}\s*;?/;

  let rewritten: string;
  if (exportDefaultPattern.test(code)) {
    rewritten = code.replace(exportDefaultPattern, `const __sandboxExtDefaultExport__ = `);
  } else {
    const match = exportNamedAsDefaultPattern.exec(code);
    if (!match?.[1]) {
      throw new Error(`Extension "${extensionId}" module must have a default export.`);
    }
    rewritten = `${code}\nconst __sandboxExtDefaultExport__ = ${match[1]};`;
  }
  scriptEl.textContent = `${rewritten}\nglobalThis.__SANDBOX_EXTENSION_RUNTIME__?.registerInlineModule?.(${JSON.stringify(key)}, __sandboxExtDefaultExport__);\n`;

  return await new Promise<SandboxExtensionModule>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      clearPendingInlineModule(key);
      scriptEl.remove();
      reject(new Error(`Timed out evaluating inline extension module for "${extensionId}".`));
    }, 5_000);

    registerPendingInlineModule(key, (mod) => {
      window.clearTimeout(timer);
      scriptEl.remove();
      resolve(mod);
    });

    scriptEl.onerror = () => {
      window.clearTimeout(timer);
      clearPendingInlineModule(key);
      scriptEl.remove();
      reject(new Error(`Failed evaluating extension script for "${extensionId}".`));
    };
    document.head.appendChild(scriptEl);
  });
}

async function importExtensionModuleFromUrl(
  extensionId: string,
  assetUrl: string,
  connection: ExtensionConnectionInfo,
): Promise<SandboxExtensionModule> {
  installExtensionRuntimeGlobal();

  // Same-origin HTTP without bearer headers can load directly as an ES module.
  if (!hasCustomAuthHeader(connection.authHeaders)) {
    try {
      const mod = normalizeLoadedModule(await import(/* @vite-ignore */ assetUrl));
      if (mod) return mod;
    } catch {
      // Fall through to authenticated fetch + Blob/inline module loading.
    }
  }

  const response = await fetch(assetUrl, {
    credentials: extensionCredentials(connection.authHeaders),
    ...(connection.authHeaders ? { headers: connection.authHeaders } : {}),
  });
  if (!response.ok) {
    throw new Error(`Failed to fetch extension entry (${response.status} ${response.statusText}).`);
  }
  const code = await response.text();

  let blobError: unknown = null;
  const blobUrl = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
  try {
    const mod = normalizeLoadedModule(await import(/* @vite-ignore */ blobUrl));
    if (mod) return mod;
  } catch (error) {
    blobError = error;
    // Electron desktop CSP or stricter browsers may disallow blob: module imports; fall back below.
  } finally {
    URL.revokeObjectURL(blobUrl);
  }

  const shouldFallbackToInline =
    blobError === null ||
    (blobError instanceof Error &&
      /Failed to fetch dynamically imported module|Importing a module script failed|Content Security Policy|blocked/i.test(
        blobError.message,
      ));
  if (!shouldFallbackToInline) {
    throw blobError;
  }

  return await importViaInlineModuleScript(extensionId, code);
}

export async function activateInstalledExtension(
  extension: InstalledExtension,
  connection: ExtensionConnectionInfo,
): Promise<() => void> {
  const { manifest, assetBasePath } = extension;
  let disposed = false;
  let deactivateFn: (() => void) | void;
  let styleEl: HTMLStyleElement | null = null;

  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    try {
      deactivateFn?.();
    } finally {
      unregisterExtensionContributions(manifest.id);
      styleEl?.remove();
      styleEl = null;
    }
  };

  try {
    if (manifest.entry.css) {
      const cssUrl = extensionEndpointUrl(
        connection.httpBaseUrl,
        `${assetBasePath}/${manifest.entry.css}?v=${encodeURIComponent(extension.updatedAt)}`,
      );
      const cssRes = await fetch(cssUrl, {
        credentials: extensionCredentials(connection.authHeaders),
        ...(connection.authHeaders ? { headers: connection.authHeaders } : {}),
      });
      if (cssRes.ok && !disposed) {
        const cssText = await cssRes.text();
        styleEl = document.createElement("style");
        styleEl.dataset.sandboxExtensionCss = manifest.id;
        // Declare the host's exact CSS cascade layer order first so extension CSS
        // inserted before index.css never flips @layer base above @layer utilities.
        styleEl.textContent = `@layer properties, theme, base, clerk, components, utilities;\n${cssText}`;
        // Insert before host stylesheets so extension Tailwind @layer utilities
        // never override host responsive/container-query utilities (e.g. Settings).
        const firstHostStyle = document.head.querySelector(
          'link[rel="stylesheet"], style:not([data-sandbox-extension-css])',
        );
        if (firstHostStyle) {
          document.head.insertBefore(styleEl, firstHostStyle);
        } else {
          document.head.appendChild(styleEl);
        }
      }
    }

    if (manifest.entry.ui && !disposed) {
      const uiUrl = extensionEndpointUrl(
        connection.httpBaseUrl,
        `${assetBasePath}/${manifest.entry.ui}?v=${encodeURIComponent(extension.updatedAt)}`,
      );
      const mod = await importExtensionModuleFromUrl(manifest.id, uiUrl, connection);
      if (disposed) {
        cleanup();
        return cleanup;
      }
      const sdk = createExtensionSdk(manifest.id);
      deactivateFn = await mod.activate(sdk);
      if (disposed) {
        deactivateFn?.();
      }
    }
  } catch (error) {
    cleanup();
    throw error;
  }

  return cleanup;
}
