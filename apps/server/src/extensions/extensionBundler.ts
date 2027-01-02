import * as NodeURL from "node:url";

import { ExtensionOperationError } from "@t3tools/contracts/extensions";
import * as HostProcess from "@t3tools/shared/HostProcess";
import type * as Esbuild from "esbuild";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import type * as Path from "effect/Path";

const HOST_EXTERNAL_NAMESPACE = "sandbox-host-external";
const HOST_EMPTY_CSS_NAMESPACE = "sandbox-host-empty-css";
const HOST_EXTERNAL_TARGETS = new Set([
  "react",
  "react-dom",
  "react/jsx-runtime",
  "react/jsx-dev-runtime",
  "lucide-react",
]);

function isInsideAsarPath(filePath: string): boolean {
  return /\.asar(?:[\\/]|$)/i.test(filePath);
}

export function resolveUnpackedEsbuildCandidates(input: {
  readonly path: Path.Path;
  readonly platform: NodeJS.Platform;
  readonly arch: string;
  readonly resourcesPath?: string | undefined;
  readonly modulePath?: string | undefined;
}): ReadonlyArray<string> {
  const exe = input.platform === "win32" ? "esbuild.exe" : "esbuild";
  const platformPkg = `@esbuild/${input.platform}-${input.arch}`;
  const roots = new Set<string>();
  const resourcesPath =
    input.resourcesPath ??
    (process as NodeJS.Process & { readonly resourcesPath?: string }).resourcesPath;
  if (resourcesPath) {
    // Windows packages the server inside server.asar; macOS/Linux use app.asar.
    roots.add(input.path.join(resourcesPath, "server.asar.unpacked"));
    roots.add(input.path.join(resourcesPath, "app.asar.unpacked"));
  }
  const modulePath = input.modulePath ?? NodeURL.fileURLToPath(import.meta.url);
  const asarMatch = /^(.*?\.asar)[\\/]/i.exec(modulePath);
  if (asarMatch?.[1]) {
    roots.add(`${asarMatch[1]}.unpacked`);
  }
  const candidates: Array<string> = [];
  for (const root of roots) {
    if (input.platform === "win32") {
      // @esbuild/win32-* ships esbuild.exe at the package root rather than under bin/.
      candidates.push(input.path.join(root, "node_modules", platformPkg, exe));
      candidates.push(input.path.join(root, "node_modules", platformPkg, "bin", exe));
    } else {
      candidates.push(input.path.join(root, "node_modules", platformPkg, "bin", exe));
      candidates.push(input.path.join(root, "node_modules", platformPkg, exe));
    }
    candidates.push(input.path.join(root, "node_modules", "esbuild", "bin", exe));
  }
  return candidates;
}

function readEsbuildBinaryPath(): string | undefined {
  return process.env.ESBUILD_BINARY_PATH;
}

function setEsbuildBinaryPath(binaryPath: string): void {
  process.env.ESBUILD_BINARY_PATH = binaryPath;
}

// Packaged Electron cannot spawn binaries from inside *.asar, so point esbuild at *.asar.unpacked.
const ensureUnpackedEsbuildBinary = Effect.fn("ExtensionBundler.ensureUnpackedEsbuildBinary")(
  function* (path: Path.Path) {
    const fs = yield* FileSystem.FileSystem;
    const platform = yield* HostProcess.Platform;
    const arch = yield* HostProcess.Architecture;
    const current = readEsbuildBinaryPath();
    if (current && !isInsideAsarPath(current)) {
      const exists = yield* fs.exists(current).pipe(Effect.orElseSucceed(() => false));
      if (exists) return;
    }
    for (const candidate of resolveUnpackedEsbuildCandidates({ path, platform, arch })) {
      const exists = yield* fs.exists(candidate).pipe(Effect.orElseSucceed(() => false));
      if (exists) {
        setEsbuildBinaryPath(candidate);
        return;
      }
    }
  },
);

function hostExternalShimSource(specifier: string): string {
  if (specifier === "lucide-react") {
    return "module.exports = globalThis.__SANDBOX_EXTENSION_RUNTIME__.LucideReact;";
  }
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
      "export const version = rd().version;",
      "export const createPortal = (...args) => rd().createPortal(...args);",
      "export const flushSync = (...args) => rd().flushSync(...args);",
      "export const preconnect = (...args) => rd().preconnect(...args);",
      "export const prefetchDNS = (...args) => rd().prefetchDNS(...args);",
      "export const preinit = (...args) => rd().preinit(...args);",
      "export const preinitModule = (...args) => rd().preinitModule(...args);",
      "export const preload = (...args) => rd().preload(...args);",
      "export const preloadModule = (...args) => rd().preloadModule(...args);",
      "export const requestFormReset = (...args) => rd().requestFormReset(...args);",
      "export const useFormState = (...args) => rd().useFormState(...args);",
      "export const useFormStatus = (...args) => rd().useFormStatus(...args);",
    ].join("\n");
  }
  return [
    "const R = () => globalThis.__SANDBOX_EXTENSION_RUNTIME__.React;",
    "export default R();",
    "export const Children = R().Children;",
    "export const Component = R().Component;",
    "export const Fragment = R().Fragment;",
    "export const Profiler = R().Profiler;",
    "export const PureComponent = R().PureComponent;",
    "export const StrictMode = R().StrictMode;",
    "export const Suspense = R().Suspense;",
    "export const version = R().version;",
    "export const cache = (...args) => R().cache(...args);",
    "export const cloneElement = (...args) => R().cloneElement(...args);",
    "export const createContext = (...args) => R().createContext(...args);",
    "export const createElement = (...args) => R().createElement(...args);",
    "export const createRef = (...args) => R().createRef(...args);",
    "export const forwardRef = (...args) => R().forwardRef(...args);",
    "export const isValidElement = (...args) => R().isValidElement(...args);",
    "export const lazy = (...args) => R().lazy(...args);",
    "export const memo = (...args) => R().memo(...args);",
    "export const startTransition = (...args) => R().startTransition(...args);",
    "export const use = (...args) => R().use(...args);",
    "export const useActionState = (...args) => R().useActionState(...args);",
    "export const useCallback = (...args) => R().useCallback(...args);",
    "export const useContext = (...args) => R().useContext(...args);",
    "export const useDebugValue = (...args) => R().useDebugValue(...args);",
    "export const useDeferredValue = (...args) => R().useDeferredValue(...args);",
    "export const useEffect = (...args) => R().useEffect(...args);",
    "export const useId = (...args) => R().useId(...args);",
    "export const useImperativeHandle = (...args) => R().useImperativeHandle(...args);",
    "export const useInsertionEffect = (...args) => R().useInsertionEffect(...args);",
    "export const useLayoutEffect = (...args) => R().useLayoutEffect(...args);",
    "export const useMemo = (...args) => R().useMemo(...args);",
    "export const useOptimistic = (...args) => R().useOptimistic(...args);",
    "export const useReducer = (...args) => R().useReducer(...args);",
    "export const useRef = (...args) => R().useRef(...args);",
    "export const useState = (...args) => R().useState(...args);",
    "export const useSyncExternalStore = (...args) => R().useSyncExternalStore(...args);",
    "export const useTransition = (...args) => R().useTransition(...args);",
  ].join("\n");
}

function sandboxHostExternalsPlugin(): Esbuild.Plugin {
  return {
    name: "sandbox-extension-host-externals",
    setup(build) {
      build.onResolve(
        { filter: /^(?:react(?:-dom)?(?:\/jsx(?:-dev)?-runtime)?|lucide-react)$/ },
        (args) => {
          if (!HOST_EXTERNAL_TARGETS.has(args.path)) return null;
          return { path: args.path, namespace: HOST_EXTERNAL_NAMESPACE };
        },
      );
      build.onLoad({ filter: /.*/, namespace: HOST_EXTERNAL_NAMESPACE }, (args) => ({
        contents: hostExternalShimSource(args.path),
        loader: "js",
      }));
      // Host web bundle already provides Tailwind v4 theme + utilities; avoid failing
      // live esbuild recompiles when an extension's CSS has `@import "tailwindcss/..."`.
      build.onResolve({ filter: /^tailwindcss(?:\/.*)?$/ }, (args) => ({
        path: args.path,
        namespace: HOST_EMPTY_CSS_NAMESPACE,
      }));
      build.onLoad({ filter: /.*/, namespace: HOST_EMPTY_CSS_NAMESPACE }, () => ({
        contents: "",
        loader: "css",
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
  yield* ensureUnpackedEsbuildBinary(input.path);
  return yield* Effect.tryPromise({
    try: async () => {
      const esbuild = await import("esbuild");
      const startedAt = performance.now();
      const result = await esbuild.build({
        entryPoints: [entryPoint],
        outfile,
        absWorkingDir: input.packageDir,
        bundle: true,
        format: "esm",
        platform: "browser",
        target: ["es2022"],
        jsx: "automatic",
        minify: true,
        metafile: true,
        logLevel: "silent",
        plugins: [sandboxHostExternalsPlugin()],
      });
      const emittedPaths = Object.keys(result.metafile.outputs).map((output) =>
        input.path.resolve(input.packageDir, output),
      );
      return {
        outputPath: outfile,
        emittedPaths,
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
  yield* ensureUnpackedEsbuildBinary(input.path);
  return yield* Effect.tryPromise({
    try: async () => {
      const esbuild = await import("esbuild");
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
