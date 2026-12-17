import { ExtensionOperationError } from "@t3tools/contracts";
import * as esbuild from "esbuild";
import * as Effect from "effect/Effect";
import type * as Path from "effect/Path";

const HOST_EXTERNAL_NAMESPACE = "sandbox-host-external";
const HOST_EXTERNAL_TARGETS = new Set([
  "react",
  "react-dom",
  "react/jsx-runtime",
  "react/jsx-dev-runtime",
]);

function hostExternalShimSource(specifier: string): string {
  if (specifier === "react/jsx-runtime" || specifier === "react/jsx-dev-runtime") {
    return [
      "const rt = () => globalThis.__SANDBOX_EXTENSION_RUNTIME__.jsxRuntime;",
      "export const Fragment = rt().Fragment;",
      "export const jsx = (...args) => rt().jsx(...args);",
      "export const jsxs = (...args) => rt().jsxs(...args);",
      "export const jsxDEV = (...args) => (rt().jsxDEV ?? rt().jsx)(...args);",
    ].join("\n");
  }
  if (specifier === "react-dom") {
    return [
      "const rd = () => globalThis.__SANDBOX_EXTENSION_RUNTIME__.ReactDOM;",
      "export default rd();",
      "export const createPortal = (...args) => rd().createPortal(...args);",
      "export const flushSync = (...args) => rd().flushSync(...args);",
    ].join("\n");
  }
  return [
    "const R = () => globalThis.__SANDBOX_EXTENSION_RUNTIME__.React;",
    "export default R();",
    "export const Component = R().Component;",
    "export const Fragment = R().Fragment;",
    "export const Suspense = R().Suspense;",
    "export const createElement = (...args) => R().createElement(...args);",
    "export const lazy = (...args) => R().lazy(...args);",
    "export const useCallback = (...args) => R().useCallback(...args);",
    "export const useEffect = (...args) => R().useEffect(...args);",
    "export const useMemo = (...args) => R().useMemo(...args);",
    "export const useRef = (...args) => R().useRef(...args);",
    "export const useState = (...args) => R().useState(...args);",
    "export const useSyncExternalStore = (...args) => R().useSyncExternalStore(...args);",
  ].join("\n");
}

function sandboxHostExternalsPlugin(): esbuild.Plugin {
  return {
    name: "sandbox-extension-host-externals",
    setup(build) {
      build.onResolve({ filter: /^react(-dom)?(\/jsx(-dev)?-runtime)?$/ }, (args) => {
        if (!HOST_EXTERNAL_TARGETS.has(args.path)) return null;
        return { path: args.path, namespace: HOST_EXTERNAL_NAMESPACE };
      });
      build.onLoad({ filter: /.*/, namespace: HOST_EXTERNAL_NAMESPACE }, (args) => ({
        contents: hostExternalShimSource(args.path),
        loader: "js",
      }));
    },
  };
}

function formatBuildFailure(cause: unknown): string {
  if (cause && typeof cause === "object" && "errors" in cause && Array.isArray(cause.errors)) {
    const messages = (
      cause.errors as ReadonlyArray<{
        readonly text?: string;
        readonly location?: {
          readonly file?: string;
          readonly line?: number;
          readonly column?: number;
        };
      }>
    )
      .slice(0, 5)
      .map((err) => {
        const loc = err.location?.file
          ? `${err.location.file}:${err.location.line ?? 0}:${err.location.column ?? 0} `
          : "";
        return `${loc}${err.text ?? "Unknown build error"}`;
      });
    if (messages.length > 0) return messages.join("\n");
  }
  return cause instanceof Error ? cause.message : String(cause);
}

export function isSourceExtensionEntry(relativePath: string | undefined): boolean {
  if (!relativePath) return false;
  return /\.(tsx?|jsx)$/i.test(relativePath);
}

export const bundleExtensionSource = Effect.fn("ExtensionBundler.bundle")(function* (input: {
  readonly path: Path.Path;
  readonly packageDir: string;
  readonly sourceRelativePath: string;
  readonly outRelativePath: string;
}) {
  const entryPoint = input.path.resolve(input.packageDir, input.sourceRelativePath);
  const outfile = input.path.resolve(input.packageDir, input.outRelativePath);
  return yield* Effect.tryPromise({
    try: async () => {
      const startedAt = performance.now();
      await esbuild.build({
        entryPoints: [entryPoint],
        outfile,
        bundle: true,
        format: "esm",
        platform: "browser",
        target: ["es2022"],
        jsx: "automatic",
        minify: true,
        logLevel: "silent",
        plugins: [sandboxHostExternalsPlugin()],
      });
      return {
        outputPath: outfile,
        durationMs: Math.max(1, Math.round(performance.now() - startedAt)),
      };
    },
    catch: (cause) =>
      new ExtensionOperationError({
        reason: "build_failed",
        message: `Failed to compile extension source (${input.sourceRelativePath}): ${formatBuildFailure(cause)}`,
        cause,
      }),
  });
});

export const bundleExtensionServer = Effect.fn("ExtensionBundler.bundleServer")(function* (input: {
  readonly path: Path.Path;
  readonly packageDir: string;
  readonly sourceRelativePath: string;
  readonly outRelativePath: string;
}) {
  const entryPoint = input.path.resolve(input.packageDir, input.sourceRelativePath);
  const outfile = input.path.resolve(input.packageDir, input.outRelativePath);
  return yield* Effect.tryPromise({
    try: async () => {
      const startedAt = performance.now();
      await esbuild.build({
        entryPoints: [entryPoint],
        outfile,
        bundle: true,
        format: "esm",
        platform: "node",
        target: ["node22"],
        external: ["node:*", "fsevents", "playwright-core", "sharp", "esbuild"],
        logLevel: "silent",
      });
      return {
        outputPath: outfile,
        durationMs: Math.max(1, Math.round(performance.now() - startedAt)),
      };
    },
    catch: (cause) =>
      new ExtensionOperationError({
        reason: "build_failed",
        message: `Failed to compile extension server (${input.sourceRelativePath}): ${formatBuildFailure(cause)}`,
        cause,
      }),
  });
});
