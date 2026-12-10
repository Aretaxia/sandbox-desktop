import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import {
  DEFAULT_SERVER_SETTINGS,
  EnvironmentId,
  ProjectId,
  ProviderInstanceId,
  ThreadId,
} from "@t3tools/contracts";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Stream from "effect/Stream";

import * as HtmlRender from "../../../htmlRender/HtmlRender.ts";
import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as Preview from "../../../preview/Manager.ts";
import * as SandboxDesignService from "../../../preview/SandboxDesignService.ts";
import * as ServerBrowser from "../../../preview/ServerBrowser.ts";
import * as ProjectService from "../../../project/ProjectService.ts";
import * as ServerSettings from "../../../serverSettings.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import * as McpToolAccessTestkit from "../../McpToolAccess.testkit.ts";
import * as PreviewAutomationBroker from "../../PreviewAutomationBroker.ts";
import * as SandboxDesignHandlers from "./handlers.ts";
import { SandboxDesignToolkit } from "./tools.ts";

const makeTestHarness = Effect.fn("test.makeSandboxDesignHarness")(function* (input: {
  readonly workspaceRoot: string;
  readonly sandboxSelfTestEnabled?: boolean;
  readonly registerSandboxDesktopProject?: boolean;
  readonly hasInitialTab?: boolean;
}) {
  const projectId = ProjectId.make("sandbox-design-test-project");
  const sandboxDesktopProjectId = ProjectId.make("sandbox-desktop-project");
  const threadId = ThreadId.make("sandbox-design-test-thread");
  const tabId = "tab-design-1";
  const previewUrl = "http://localhost:5173";

  const scope: McpInvocationContext.McpInvocationScope = {
    environmentId: EnvironmentId.make("sandbox-design-env"),
    requestNamespace: "sandbox-design-session",
    thread: {
      threadId,
      providerSessionId: "sandbox-design-session",
      providerInstanceId: ProviderInstanceId.make("codex"),
    },
    client: undefined,
    capabilities: new Set(["preview"]),
    issuedAt: 0,
  };

  const platformLayer = Layer.succeed(HostProcess.Platform, "win32" as NodeJS.Platform);

  const designService = yield* SandboxDesignService.make.pipe(
    Effect.provide(Layer.mergeAll(NodeServices.layer, platformLayer)),
  );

  const mockBrowser = Layer.mock(ServerBrowser.ServerBrowser)({
    inspectDesignContext: () =>
      Effect.succeed({
        route: "/libraries?tab=featured",
        title: "Bookshare",
        theme: "dark" as const,
      }),
    inspectDesignLayers: () =>
      Effect.succeed({
        layers: [
          {
            id: "layer-1",
            tag: "h1",
            label: "HeroHeading",
            selector: "main > h1.hero-title",
            componentName: "HeroHeading",
            textPreview: "Welcome to Bookshare",
            children: [],
          },
        ],
        pages: [{ path: "/", label: "Home" }],
      }),
    selectDesignElement: ({ selector }) => {
      selectedSelectors.push(selector);
      return Effect.succeed({
        label: "HeroHeading",
        selector,
        tagName: selector.includes("subtitle") ? "p" : "h1",
        componentName: "HeroHeading",
        className: selector.includes("subtitle") ? "subtitle" : "hero-title text-2xl",
        textPreview: selector.includes("subtitle") ? "World" : "Welcome to Bookshare",
        breadcrumb: ["main", selector],
        source: null,
        rect: { left: 10, top: 20, width: 300, height: 48 },
      });
    },
    pickDesignElement: ({ x, y }) =>
      Effect.succeed({
        label: "CtaButton",
        selector: "button.cta",
        tagName: "button",
        componentName: "CtaButton",
        className: "cta px-4 py-2",
        textPreview: "Get Started",
        breadcrumb: ["main", "button.cta"],
        source: null,
        rect: { left: x, top: y, width: 140, height: 40 },
      }),
    mutateDesignElement: () => Effect.succeed({ ok: true }),
  });

  const openedUrls: Array<string> = [];
  const resizeCalls: Array<unknown> = [];
  const selectedSelectors: Array<string> = [];
  const mockBroker = Layer.mock(PreviewAutomationBroker.PreviewAutomationBroker)({
    invoke: (<A = unknown>(
      req: Parameters<PreviewAutomationBroker.PreviewAutomationBroker["Service"]["invoke"]>[0],
    ) => {
      if (req.operation === "resize") {
        resizeCalls.push(req.input);
        return Effect.succeed({ result: {} } as A);
      }
      const url = (req.input as { url?: string } | undefined)?.url;
      if (url) openedUrls.push(url);
      return Effect.succeed({
        result: { tabId: "tab-opened-1", url: url ?? previewUrl },
      } as A);
    }) as PreviewAutomationBroker.PreviewAutomationBroker["Service"]["invoke"],
  });

  const mockPreview = Layer.mock(Preview.PreviewManager)({
    list: () =>
      Effect.succeed({
        sessions:
          input.hasInitialTab === false
            ? []
            : [
                {
                  tabId,
                  threadId,
                  runtime: "server",
                  navStatus: { _tag: "Success", url: previewUrl, title: "Home" },
                } as never,
              ],
      } as never),
  });

  const mockThreads = Layer.mock(ThreadManagementService.ThreadManagementService)({
    getThreadShell: (id) =>
      Effect.succeed({
        ...McpToolAccessTestkit.liveThreadShell(id),
        projectId,
        worktreePath: null,
      }),
  });

  const mockProjects = Layer.mock(ProjectService.ProjectService)({
    getById: (id) =>
      Effect.succeedSome({
        id,
        title: "Bookshare",
        workspaceRoot: input.workspaceRoot,
      } as never),
    listShells: () =>
      Effect.succeed(
        input.registerSandboxDesktopProject
          ? ([
              {
                id: sandboxDesktopProjectId,
                title: "Sandbox Desktop",
                workspaceRoot: "C:\\sandbox-desktop",
              },
            ] as never)
          : [],
      ),
  });

  const mockSettings = Layer.mock(ServerSettings.ServerSettingsService)({
    getSettings: Effect.succeed({
      ...DEFAULT_SERVER_SETTINGS,
      sandboxSelfTestEnabled: input.sandboxSelfTestEnabled ?? false,
    }),
  });

  const mockHtmlRender = Layer.mock(HtmlRender.HtmlRender)({
    cropImageRegions: (cropInput) =>
      Effect.succeed({
        width: cropInput.width,
        height: cropInput.height,
        crops: cropInput.boxes.map((box) => ({
          id: box.id,
          x: box.x,
          y: box.y,
          width: box.width,
          height: box.height,
          pngBase64:
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
        })),
        ...(cropInput.cleanPlate
          ? {
              cleanPlateBase64:
                "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
            }
          : {}),
      }),
  });

  const layerDependencies = Layer.mergeAll(
    NodeServices.layer,
    platformLayer,
    mockBrowser,
    mockBroker,
    mockPreview,
    mockThreads,
    mockProjects,
    mockSettings,
    mockHtmlRender,
    Layer.succeed(SandboxDesignService.SandboxDesignService, designService),
    Layer.succeed(McpInvocationContext.McpInvocationContext, scope),
  );

  const toolkit = yield* SandboxDesignToolkit.pipe(
    Effect.provide(
      McpToolAccess.HandlersLayer.layer(SandboxDesignHandlers.layer).pipe(
        Layer.provide(layerDependencies),
      ),
    ),
  );

  const call = <Name extends keyof (typeof SandboxDesignToolkit)["tools"]>(
    name: Name,
    params: Parameters<typeof toolkit.handle<Name>>[1],
  ) =>
    toolkit
      .handle(name, params)
      .pipe(Stream.unwrap, Stream.runCollect, Effect.provide(layerDependencies));

  return {
    call,
    designService,
    threadId,
    tabId,
    previewUrl,
    sandboxDesktopProjectId,
    openedUrls,
    resizeCalls,
    selectedSelectors,
  };
});

it("isAppBundlePath blocks app bundles and allows normal workspaces", () => {
  expect(
    SandboxDesignService.isAppBundlePath(
      "C:\\Users\\dev\\AppData\\Local\\Programs\\sandbox\\resources\\app.asar",
      {
        platform: "win32",
      },
    ),
  ).toBe(true);
  expect(
    SandboxDesignService.isAppBundlePath("/Applications/Sandbox.app/Contents/Resources", {
      platform: "darwin",
    }),
  ).toBe(true);
  expect(
    SandboxDesignService.isAppBundlePath("C:\\Users\\dev\\AppData\\Local\\Programs\\sandbox", {
      platform: "win32",
      execPath: "C:\\Users\\dev\\AppData\\Local\\Programs\\sandbox\\Sandbox.exe",
    }),
  ).toBe(true);
  expect(
    SandboxDesignService.isAppBundlePath("C:\\Users\\dev\\Documents\\GitHub\\Bookshare-V1", {
      platform: "win32",
      execPath: "C:\\Users\\dev\\AppData\\Local\\Programs\\sandbox\\Sandbox.exe",
    }),
  ).toBe(false);
});

it.effect("status and control sync live state and gate selfTestHint on the Labs toggle", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const tempDir = yield* fs.makeTempDirectoryScoped({ prefix: "sandbox-design-mcp-" });

    const offHarness = yield* makeTestHarness({
      workspaceRoot: tempDir,
      sandboxSelfTestEnabled: false,
      registerSandboxDesktopProject: true,
    });

    const eventsFiber = yield* offHarness.designService
      .subscribe(offHarness.threadId)
      .pipe(Stream.take(1), Stream.runCollect, Effect.forkChild);
    yield* Effect.yieldNow;

    const updated = yield* offHarness.call("sandbox_design_control", {
      mode: "design",
      dragMode: "freeform",
      viewport: "mobile",
    });
    expect(updated.at(-1)?.result).toMatchObject({
      mode: "design",
      dragMode: "freeform",
      viewport: "mobile",
      workspaceRoot: tempDir,
      selfTestEnabled: false,
    });
    expect(updated.at(-1)?.result).not.toHaveProperty("selfTestHint");

    const receivedEvents = yield* Fiber.join(eventsFiber);
    expect([...receivedEvents]).toHaveLength(1);
    expect([...receivedEvents][0]).toMatchObject({
      mode: "design",
      dragMode: "freeform",
      viewport: "mobile",
    });

    const onHarness = yield* makeTestHarness({
      workspaceRoot: tempDir,
      sandboxSelfTestEnabled: true,
      registerSandboxDesktopProject: true,
    });
    const status = yield* onHarness.call("sandbox_design_status", {});
    expect(status.at(-1)?.result).toMatchObject({
      selfTestEnabled: true,
      route: "/libraries?tab=featured",
      theme: "dark",
    });
    expect(
      String((status.at(-1)?.result as { selfTestHint?: string } | undefined)?.selfTestHint),
    ).toContain("Sandbox Desktop");
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect("inspect resolves layers, matches by text, and syncs selected element", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const tempDir = yield* fs.makeTempDirectoryScoped({ prefix: "sandbox-design-inspect-" });
    const harness = yield* makeTestHarness({ workspaceRoot: tempDir });

    const inspected = yield* harness.call("sandbox_design_inspect", {
      includeLayers: true,
      text: "Bookshare",
    });
    expect(inspected.at(-1)?.result).toMatchObject({
      tabId: harness.tabId,
      selectedElement: {
        selector: "main > h1.hero-title",
        tagName: "h1",
        componentName: "HeroHeading",
      },
    });

    const status = yield* harness.call("sandbox_design_status", {});
    expect(status.at(-1)?.result).toMatchObject({
      selectedElement: {
        selector: "main > h1.hero-title",
      },
    });
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect(
  "edit and reorder persist to workspaceRoot, block app bundle writes, and emit selfTestHint on failure",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const tempDir = yield* fs.makeTempDirectoryScoped({ prefix: "sandbox-design-edit-" });
      const filePath = path.join(tempDir, "src", "App.tsx");
      yield* fs.makeDirectory(path.dirname(filePath), { recursive: true });
      yield* fs.writeFileString(
        filePath,
        [
          "export function App() {",
          "  return (",
          "    <main>",
          '      <h1 className="hero-title">Hello</h1>',
          '      <p className="subtitle">World</p>',
          "    </main>",
          "  );",
          "}",
          "",
        ].join("\n"),
      );

      const harness = yield* makeTestHarness({
        workspaceRoot: tempDir,
        sandboxSelfTestEnabled: true,
        registerSandboxDesktopProject: true,
      });

      const editRes = yield* harness.call("sandbox_design_edit", {
        kind: "text",
        selector: "main > h1.hero-title",
        text: "Hello Sandbox",
        was: "Hello",
        at: { file: "src/App.tsx", line: 4, col: 7 },
      });
      expect(editRes.at(-1)?.result).toMatchObject({
        ok: true,
        status: "saved",
        previewMutated: true,
      });
      const afterEdit = yield* fs.readFileString(filePath);
      expect(afterEdit).toContain("Hello Sandbox");

      const reorderRes = yield* harness.call("sandbox_design_reorder", {
        selector: "main > h1.hero-title",
        direction: "down",
        at: { file: "src/App.tsx", line: 4, col: 7 },
      });
      expect(reorderRes.at(-1)?.result).toMatchObject({
        ok: true,
        status: "saved",
        previewMutated: true,
      });
      const afterReorder = yield* fs.readFileString(filePath);
      expect(afterReorder.indexOf("subtitle")).toBeLessThan(afterReorder.indexOf("hero-title"));

      const unmatchedRes = yield* harness.call("sandbox_design_reorder", {
        selector: "#nonexistent",
        direction: "down",
        at: { file: "src/DoesNotExist.tsx", line: 1, col: 1 },
      });
      expect(unmatchedRes.at(-1)?.result).toMatchObject({
        ok: false,
        previewMutated: false,
      });

      // Style change without `family` falls back to inline CSS cleanly instead of crashing
      const styleNoFamily = yield* harness.call("sandbox_design_edit", {
        kind: "style",
        selector: "main > p.subtitle",
        change: { prop: "opacity", value: "0.9" },
        at: { file: "src/App.tsx", line: 4, col: 7 },
      });
      expect(styleNoFamily.at(-1)?.result).toMatchObject({
        ok: true,
        status: "saved",
        previewMutated: true,
      });
      expect(harness.selectedSelectors).toContain("main > p.subtitle");
      expect(
        String(
          (unmatchedRes.at(-1)?.result as { selfTestHint?: string } | undefined)?.selfTestHint,
        ),
      ).toContain("Sandbox Desktop");

      // Workspace lock: refuse app-bundle path
      const lockedHarness = yield* makeTestHarness({
        workspaceRoot: "C:\\Users\\dev\\AppData\\Local\\Programs\\sandbox\\resources\\app.asar",
      });
      const blocked = yield* lockedHarness.call("sandbox_design_edit", {
        kind: "text",
        text: "nope",
      });
      expect(blocked.at(-1)?.result).toMatchObject({
        _tag: "OrchestratorMcpFailure",
        code: "invalid_request",
      });
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect("control guides when no preview tab is open and auto-opens when url is passed", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const tempDir = yield* fs.makeTempDirectoryScoped({ prefix: "sandbox-design-url-" });
    const harness = yield* makeTestHarness({
      workspaceRoot: tempDir,
      hasInitialTab: false,
    });

    const noTab = yield* harness.call("sandbox_design_control", { mode: "design" });
    expect(noTab.at(-1)?.result).toMatchObject({
      mode: "design",
      tabId: null,
    });
    expect(String((noTab.at(-1)?.result as { hint?: string } | undefined)?.hint)).toContain(
      "No preview tab is open yet",
    );

    const withUrl = yield* harness.call("sandbox_design_control", {
      mode: "design",
      viewport: "mobile",
      url: "https://example.com/pricing",
    });
    expect(harness.openedUrls).toEqual(["https://example.com/pricing"]);
    expect(harness.resizeCalls).toEqual([{ mode: "freeform", width: 390, height: 844 }]);
    expect(withUrl.at(-1)?.result).toMatchObject({
      mode: "design",
      viewport: "mobile",
      tabId: "tab-opened-1",
      previewUrl: "https://example.com/pricing",
      route: "/libraries?tab=featured",
      theme: "dark",
    });
    expect(withUrl.at(-1)?.result).not.toHaveProperty("hint");

    // Fast unreachable local dev-server feedback
    const unreachable = yield* harness.call("sandbox_design_control", {
      mode: "design",
      url: "http://127.0.0.1:1",
    });
    expect(unreachable.at(-1)?.result).toMatchObject({
      _tag: "OrchestratorMcpFailure",
      code: "invalid_request",
    });
    expect(
      String((unreachable.at(-1)?.result as { message?: string } | undefined)?.message),
    ).toContain("Dev server is not reachable at http://127.0.0.1:1");
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect(
  "decompose_image crops photo bboxes into assets, writes clean-plate, and builds layered HTML",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const tempDir = yield* fs.makeTempDirectoryScoped({ prefix: "sandbox-design-decompose-" });
      const harness = yield* makeTestHarness({ workspaceRoot: tempDir });
      const tinyPng = Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
        "base64",
      );
      const imagePath = path.join(tempDir, "poster.png");
      yield* fs.writeFile(imagePath, tinyPng);

      const res = yield* harness.call("sandbox_design_decompose_image", {
        scope: "project",
        imagePath,
        title: "Decomposed Poster",
        width: 1080,
        height: 1350,
        backgroundColor: "#f8fafc",
        cleanPlate: true,
        layers: [
          {
            id: "hero-photo",
            kind: "image",
            x: 80,
            y: 120,
            width: 920,
            height: 520,
            borderRadius: "24px",
          },
          {
            kind: "heading",
            x: 80,
            y: 700,
            width: 920,
            height: 120,
            text: "Summer Release",
            fontSize: 56,
            color: "#0f172a",
          },
          {
            kind: "button",
            x: 80,
            y: 860,
            width: 240,
            height: 56,
            text: "Explore",
          },
        ],
      });

      const payload = res.at(-1)?.result as {
        ok?: boolean;
        fileName?: string;
        layerCount?: number;
        assetPaths?: string[];
      };
      expect(payload.ok).toBe(true);
      expect(payload.layerCount).toBe(3);
      expect(payload.assetPaths?.length).toBe(2);

      const doc = yield* harness.designService.readArtboardDocument({
        scope: "project",
        fileName: payload.fileName!,
        workspaceRoot: tempDir,
      });
      expect(doc.content).toContain("Summer Release");
      expect(doc.content).toContain("<button");
      expect(doc.content).toContain('data-sandbox-layer-kind="clean-plate"');
      expect(doc.content).toContain('data-sandbox-layer-kind="image"');
    }).pipe(Effect.provide(NodeServices.layer)),
);
