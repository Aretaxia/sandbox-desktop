import {
  AuthOrchestrationOperateScope,
  AuthOrchestrationReadScope,
  SandboxDesignStatePatch,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import {
  HttpRouter,
  HttpServerRequest,
  HttpServerRespondable,
  HttpServerResponse,
} from "effect/http";

import { authenticateRawRouteWithScope } from "../http.ts";
import * as HtmlRender from "../htmlRender/HtmlRender.ts";
import { executeDecomposeArtboard } from "./sandboxDesignDecompose.ts";
import * as SandboxDesignService from "./SandboxDesignService.ts";
import * as ServerBrowser from "./ServerBrowser.ts";

const decodeSandboxDesignLayersRequest = Schema.decodeUnknownEffect(
  Schema.Struct({
    threadId: Schema.String,
    tabId: Schema.String,
  }),
);

const decodeSandboxDesignPickRequest = Schema.decodeUnknownEffect(
  Schema.Struct({
    threadId: Schema.String,
    tabId: Schema.String,
    x: Schema.Number,
    y: Schema.Number,
    mode: Schema.optional(Schema.Literals(["pick", "hover"])),
    drillDown: Schema.optional(Schema.Boolean),
  }),
);

const decodeSandboxDesignSelectRequest = Schema.decodeUnknownEffect(
  Schema.Struct({
    threadId: Schema.String,
    tabId: Schema.String,
    selector: Schema.String,
    skipScroll: Schema.optional(Schema.Boolean),
    waitForSettled: Schema.optional(Schema.Boolean),
  }),
);

const decodeSandboxDesignMutateRequest = Schema.decodeUnknownEffect(
  Schema.Struct({
    threadId: Schema.String,
    tabId: Schema.String,
    selector: Schema.String,
    kind: Schema.Literals([
      "css",
      "text",
      "reorder-sibling",
      "move-element",
      "preview-move-drop",
      "lock",
      "hide",
      "duplicate",
      "delete",
      "remove-class",
      "image",
      "insert",
    ]),
    css: Schema.optional(Schema.Record(Schema.String, Schema.String)),
    text: Schema.optional(Schema.String),
    className: Schema.optional(Schema.String),
    direction: Schema.optional(Schema.Literals(["up", "down"])),
    toIndex: Schema.optional(Schema.Number),
    targetSelector: Schema.optional(Schema.String),
    locked: Schema.optional(Schema.Boolean),
    hidden: Schema.optional(Schema.Boolean),
    imageSrc: Schema.optional(Schema.String),
    insertKind: Schema.optional(Schema.String),
    dropX: Schema.optional(Schema.Number),
    dropY: Schema.optional(Schema.Number),
    place: Schema.optional(Schema.Literals(["before", "after", "inside"])),
    captureHtml: Schema.optional(Schema.Boolean),
  }),
);

const decodeArtboardCreateRequest = Schema.decodeUnknownEffect(
  Schema.Struct({
    scope: Schema.Literals(["project", "studio"]),
    workspaceRoot: Schema.optional(Schema.NullOr(Schema.String)),
    title: Schema.optional(Schema.String),
    preset: Schema.optional(
      Schema.Literals(["1:1", "4:5", "16:9", "og", "a4", "desktop", "tablet", "mobile", "custom"]),
    ),
    width: Schema.optional(Schema.Number),
    height: Schema.optional(Schema.Number),
    initialImageSrc: Schema.optional(Schema.String),
    initialHtml: Schema.optional(Schema.String),
  }),
);

const decodeArtboardResolveSourceRequest = Schema.decodeUnknownEffect(
  Schema.Struct({
    scope: Schema.optional(Schema.Literals(["project", "studio"])),
    workspaceRoot: Schema.optional(Schema.NullOr(Schema.String)),
    imagePath: Schema.optional(Schema.String),
    htmlSourcePath: Schema.optional(Schema.String),
    title: Schema.optional(Schema.String),
    width: Schema.optional(Schema.Number),
    height: Schema.optional(Schema.Number),
  }),
);

const decodeDecomposedLayerRequest = Schema.Struct({
  id: Schema.optional(Schema.String),
  kind: Schema.Literals([
    "card",
    "shape",
    "image",
    "text",
    "heading",
    "paragraph",
    "button",
    "badge",
  ]),
  x: Schema.Number,
  y: Schema.Number,
  width: Schema.Number,
  height: Schema.Number,
  normalized: Schema.optional(Schema.Boolean),
  text: Schema.optional(Schema.String),
  imageUrl: Schema.optional(Schema.String),
  fontSize: Schema.optional(Schema.Number),
  fontWeight: Schema.optional(Schema.Union([Schema.String, Schema.Number])),
  color: Schema.optional(Schema.String),
  backgroundColor: Schema.optional(Schema.String),
  borderRadius: Schema.optional(Schema.String),
  borderColor: Schema.optional(Schema.String),
  textAlign: Schema.optional(Schema.Literals(["left", "center", "right"])),
  zIndex: Schema.optional(Schema.Number),
});

const decodeArtboardDecomposeRequest = Schema.decodeUnknownEffect(
  Schema.Struct({
    scope: Schema.Literals(["project", "studio"]),
    workspaceRoot: Schema.optional(Schema.NullOr(Schema.String)),
    fileName: Schema.optional(Schema.String),
    imageSrc: Schema.optional(Schema.String),
    imagePath: Schema.optional(Schema.String),
    title: Schema.optional(Schema.String),
    preset: Schema.optional(Schema.String),
    width: Schema.optional(Schema.Number),
    height: Schema.optional(Schema.Number),
    backgroundColor: Schema.optional(Schema.String),
    cleanPlate: Schema.optional(Schema.Boolean),
    layers: Schema.Array(decodeDecomposedLayerRequest),
  }),
);

const decodeArtboardDeleteRequest = Schema.decodeUnknownEffect(
  Schema.Struct({
    scope: Schema.Literals(["project", "studio"]),
    fileName: Schema.String,
    workspaceRoot: Schema.optional(Schema.NullOr(Schema.String)),
  }),
);

const decodeArtboardSaveRequest = Schema.decodeUnknownEffect(
  Schema.Struct({
    scope: Schema.Literals(["project", "studio"]),
    fileName: Schema.String,
    html: Schema.String,
    workspaceRoot: Schema.optional(Schema.NullOr(Schema.String)),
  }),
);

const decodeArtboardResizeRequest = Schema.decodeUnknownEffect(
  Schema.Struct({
    scope: Schema.Literals(["project", "studio"]),
    fileName: Schema.String,
    preset: Schema.Literals([
      "1:1",
      "4:5",
      "16:9",
      "og",
      "a4",
      "desktop",
      "tablet",
      "mobile",
      "custom",
    ]),
    width: Schema.optional(Schema.Number),
    height: Schema.optional(Schema.Number),
    workspaceRoot: Schema.optional(Schema.NullOr(Schema.String)),
  }),
);

const decodeArtboardExportRequest = Schema.decodeUnknownEffect(
  Schema.Struct({
    scope: Schema.Literals(["project", "studio"]),
    fileName: Schema.String,
    format: Schema.Literals(["png", "svg", "pdf"]),
    workspaceRoot: Schema.optional(Schema.NullOr(Schema.String)),
  }),
);

const decodeSandboxDesignStatePostRequest = Schema.decodeUnknownEffect(
  Schema.Struct({
    threadId: Schema.String,
    patch: SandboxDesignStatePatch,
  }),
);

const decodeSandboxDesignPreviewServerRequest = Schema.decodeUnknownEffect(
  Schema.Struct({
    action: Schema.Literals(["status", "ensure", "stop", "restart"]),
    workspaceRoot: Schema.String,
    command: Schema.optional(Schema.String),
  }),
);

const readDesignRouteJson = Effect.fn("SandboxDesignPreviewHttp.readJson")(function* () {
  yield* authenticateRawRouteWithScope(AuthOrchestrationReadScope);
  const request = yield* HttpServerRequest.HttpServerRequest;
  return yield* request.json;
});

function withDesignRoute<R>(
  run: (
    json: unknown,
    browser: ServerBrowser.ServerBrowser["Service"],
  ) => Effect.Effect<HttpServerResponse.HttpServerResponse, Schema.SchemaError, R>,
  browser: ServerBrowser.ServerBrowser["Service"],
  fallbackBody: Record<string, unknown>,
) {
  return readDesignRouteJson().pipe(
    Effect.flatMap((json) => run(json, browser)),
    Effect.catchTags({
      EnvironmentAuthInvalidError: HttpServerRespondable.toResponse,
      EnvironmentInternalError: HttpServerRespondable.toResponse,
      EnvironmentScopeRequiredError: HttpServerRespondable.toResponse,
    }),
    Effect.orElseSucceed(() => HttpServerResponse.jsonUnsafe(fallbackBody, { status: 400 })),
  );
}

export const routeLayer = HttpRouter.use((router) =>
  Effect.gen(function* () {
    const browser = yield* ServerBrowser.ServerBrowser;
    const designService = yield* SandboxDesignService.SandboxDesignService;
    const htmlRender = yield* HtmlRender.HtmlRender;

    const layersHandler = withDesignRoute(
      (json, svc) =>
        Effect.gen(function* () {
          const payload = yield* decodeSandboxDesignLayersRequest(json);
          const result = yield* svc.inspectDesignLayers(payload);
          return HttpServerResponse.jsonUnsafe(
            result
              ? { ok: true, layers: result.layers, pages: result.pages }
              : { ok: false, layers: [], pages: [] },
            { status: 200 },
          );
        }),
      browser,
      { ok: false, layers: [], pages: [] },
    );

    const pickHandler = withDesignRoute(
      (json, svc) =>
        Effect.gen(function* () {
          const payload = yield* decodeSandboxDesignPickRequest(json);
          const element = yield* svc.pickDesignElement(payload);
          return HttpServerResponse.jsonUnsafe(
            element ? { ok: true, element } : { ok: false, element: null },
            { status: 200 },
          );
        }),
      browser,
      { ok: false, element: null },
    );

    const selectHandler = withDesignRoute(
      (json, svc) =>
        Effect.gen(function* () {
          const payload = yield* decodeSandboxDesignSelectRequest(json);
          const element = yield* svc.selectDesignElement(payload);
          return HttpServerResponse.jsonUnsafe(
            element ? { ok: true, element } : { ok: false, element: null },
            { status: 200 },
          );
        }),
      browser,
      { ok: false, element: null },
    );

    const mutateHandler = withDesignRoute(
      (json, svc) =>
        Effect.gen(function* () {
          const payload = yield* decodeSandboxDesignMutateRequest(json);
          const result = yield* svc.mutateDesignElement(payload);
          return HttpServerResponse.jsonUnsafe(result, { status: 200 });
        }),
      browser,
      { ok: false },
    );

    const getStateHandler = Effect.gen(function* () {
      yield* authenticateRawRouteWithScope(AuthOrchestrationReadScope);
      const request = yield* HttpServerRequest.HttpServerRequest;
      const url = new URL(request.url, "http://localhost");
      const threadId = url.searchParams.get("threadId")?.trim();
      if (!threadId) {
        return HttpServerResponse.jsonUnsafe(
          { ok: false, error: "threadId is required" },
          { status: 400 },
        );
      }
      const state = yield* designService.getState(threadId);
      return HttpServerResponse.jsonUnsafe({ ok: true, state }, { status: 200 });
    }).pipe(
      Effect.catchTags({
        EnvironmentAuthInvalidError: HttpServerRespondable.toResponse,
        EnvironmentInternalError: HttpServerRespondable.toResponse,
        EnvironmentScopeRequiredError: HttpServerRespondable.toResponse,
      }),
    );

    const postStateHandler = Effect.gen(function* () {
      yield* authenticateRawRouteWithScope(AuthOrchestrationOperateScope);
      const request = yield* HttpServerRequest.HttpServerRequest;
      const rawBody = yield* request.json;
      const payload = yield* decodeSandboxDesignStatePostRequest(rawBody);
      const state = yield* designService.updateState(payload.threadId, payload.patch);
      return HttpServerResponse.jsonUnsafe({ ok: true, state }, { status: 200 });
    }).pipe(
      Effect.catchTags({
        EnvironmentAuthInvalidError: HttpServerRespondable.toResponse,
        EnvironmentInternalError: HttpServerRespondable.toResponse,
        EnvironmentScopeRequiredError: HttpServerRespondable.toResponse,
      }),
      Effect.orElseSucceed(() => HttpServerResponse.jsonUnsafe({ ok: false }, { status: 400 })),
    );

    const eventsHandler = Effect.gen(function* () {
      yield* authenticateRawRouteWithScope(AuthOrchestrationReadScope);
      const request = yield* HttpServerRequest.HttpServerRequest;
      const url = new URL(request.url, "http://localhost");
      const threadId = url.searchParams.get("threadId")?.trim();
      if (!threadId) {
        return HttpServerResponse.jsonUnsafe(
          { ok: false, error: "threadId is required" },
          { status: 400 },
        );
      }
      const initial = yield* designService.getState(threadId);
      const encoder = new TextEncoder();
      const formatEvent = (state: unknown) =>
        encoder.encode(`event: state\ndata: ${JSON.stringify(state)}\n\n`);
      const body = Stream.concat(
        Stream.make(formatEvent(initial)),
        designService.subscribe(threadId).pipe(Stream.map(formatEvent)),
      );
      return HttpServerResponse.stream(body, {
        status: 200,
        contentType: "text/event-stream",
        headers: {
          "cache-control": "no-cache",
          connection: "keep-alive",
        },
      });
    }).pipe(
      Effect.catchTags({
        EnvironmentAuthInvalidError: HttpServerRespondable.toResponse,
        EnvironmentInternalError: HttpServerRespondable.toResponse,
        EnvironmentScopeRequiredError: HttpServerRespondable.toResponse,
      }),
    );

    const previewServerHandler = Effect.gen(function* () {
      const request = yield* HttpServerRequest.HttpServerRequest;
      const rawBody = yield* request.json;
      const payload = yield* decodeSandboxDesignPreviewServerRequest(rawBody);
      yield* authenticateRawRouteWithScope(
        payload.action === "status" ? AuthOrchestrationReadScope : AuthOrchestrationOperateScope,
      );
      const snapshot =
        payload.action === "status"
          ? yield* designService.getPreviewServerStatus(payload.workspaceRoot)
          : payload.action === "stop"
            ? yield* designService.stopPreviewServer(payload.workspaceRoot)
            : payload.action === "restart"
              ? yield* designService.restartPreviewServer({
                  workspaceRoot: payload.workspaceRoot,
                  command: payload.command,
                })
              : yield* designService.ensurePreviewServer({
                  workspaceRoot: payload.workspaceRoot,
                  command: payload.command,
                });
      return HttpServerResponse.jsonUnsafe({ ok: true, server: snapshot }, { status: 200 });
    }).pipe(
      Effect.catchTags({
        EnvironmentAuthInvalidError: HttpServerRespondable.toResponse,
        EnvironmentInternalError: HttpServerRespondable.toResponse,
        EnvironmentScopeRequiredError: HttpServerRespondable.toResponse,
        SandboxDesignWorkspaceLockError: (error) =>
          Effect.succeed(
            HttpServerResponse.jsonUnsafe({ ok: false, error: error.message }, { status: 403 }),
          ),
      }),
      Effect.orElseSucceed(() =>
        HttpServerResponse.jsonUnsafe({ ok: false, error: "Invalid request" }, { status: 400 }),
      ),
    );

    const authorizeArtboardRead = (url: URL) =>
      designService.verifyArtboardToken(url.searchParams.get("token"))
        ? Effect.void
        : authenticateRawRouteWithScope(AuthOrchestrationReadScope);

    const listArtboardsHandler = Effect.gen(function* () {
      yield* authenticateRawRouteWithScope(AuthOrchestrationReadScope);
      const request = yield* HttpServerRequest.HttpServerRequest;
      const url = new URL(request.url, "http://localhost");
      const workspaceRoot = url.searchParams.get("workspaceRoot")?.trim() || null;
      const artboards = yield* designService.listArtboards(workspaceRoot);
      return HttpServerResponse.jsonUnsafe({ ok: true, artboards }, { status: 200 });
    }).pipe(
      Effect.catchTags({
        EnvironmentAuthInvalidError: HttpServerRespondable.toResponse,
        EnvironmentInternalError: HttpServerRespondable.toResponse,
        EnvironmentScopeRequiredError: HttpServerRespondable.toResponse,
        SandboxDesignWorkspaceLockError: (error) =>
          Effect.succeed(
            HttpServerResponse.jsonUnsafe({ ok: false, error: error.message }, { status: 403 }),
          ),
      }),
    );

    const createArtboardHandler = Effect.gen(function* () {
      yield* authenticateRawRouteWithScope(AuthOrchestrationOperateScope);
      const request = yield* HttpServerRequest.HttpServerRequest;
      const rawBody = yield* request.json;
      const payload = yield* decodeArtboardCreateRequest(rawBody);
      const artboard = yield* designService.createArtboard(payload);
      return HttpServerResponse.jsonUnsafe({ ok: true, artboard }, { status: 200 });
    }).pipe(
      Effect.catchTags({
        EnvironmentAuthInvalidError: HttpServerRespondable.toResponse,
        EnvironmentInternalError: HttpServerRespondable.toResponse,
        EnvironmentScopeRequiredError: HttpServerRespondable.toResponse,
        SandboxDesignWorkspaceLockError: (error) =>
          Effect.succeed(
            HttpServerResponse.jsonUnsafe({ ok: false, error: error.message }, { status: 403 }),
          ),
        SandboxDesignArtboardError: (error) =>
          Effect.succeed(
            HttpServerResponse.jsonUnsafe({ ok: false, error: error.message }, { status: 400 }),
          ),
      }),
      Effect.orElseSucceed(() =>
        HttpServerResponse.jsonUnsafe({ ok: false, error: "Invalid request" }, { status: 400 }),
      ),
    );

    const deleteArtboardHandler = Effect.gen(function* () {
      yield* authenticateRawRouteWithScope(AuthOrchestrationOperateScope);
      const request = yield* HttpServerRequest.HttpServerRequest;
      const rawBody = yield* request.json;
      const payload = yield* decodeArtboardDeleteRequest(rawBody);
      yield* designService.deleteArtboard(payload);
      return HttpServerResponse.jsonUnsafe({ ok: true }, { status: 200 });
    }).pipe(
      Effect.catchTags({
        EnvironmentAuthInvalidError: HttpServerRespondable.toResponse,
        EnvironmentInternalError: HttpServerRespondable.toResponse,
        EnvironmentScopeRequiredError: HttpServerRespondable.toResponse,
        SandboxDesignWorkspaceLockError: (error) =>
          Effect.succeed(
            HttpServerResponse.jsonUnsafe({ ok: false, error: error.message }, { status: 403 }),
          ),
        SandboxDesignArtboardError: (error) =>
          Effect.succeed(
            HttpServerResponse.jsonUnsafe({ ok: false, error: error.message }, { status: 400 }),
          ),
      }),
      Effect.orElseSucceed(() =>
        HttpServerResponse.jsonUnsafe({ ok: false, error: "Invalid request" }, { status: 400 }),
      ),
    );

    const saveArtboardHandler = Effect.gen(function* () {
      yield* authenticateRawRouteWithScope(AuthOrchestrationOperateScope);
      const request = yield* HttpServerRequest.HttpServerRequest;
      const rawBody = yield* request.json;
      const payload = yield* decodeArtboardSaveRequest(rawBody);
      const artboard = yield* designService.saveArtboardHtml(payload);
      return HttpServerResponse.jsonUnsafe({ ok: true, artboard }, { status: 200 });
    }).pipe(
      Effect.catchTags({
        EnvironmentAuthInvalidError: HttpServerRespondable.toResponse,
        EnvironmentInternalError: HttpServerRespondable.toResponse,
        EnvironmentScopeRequiredError: HttpServerRespondable.toResponse,
        SandboxDesignWorkspaceLockError: (error) =>
          Effect.succeed(
            HttpServerResponse.jsonUnsafe({ ok: false, error: error.message }, { status: 403 }),
          ),
        SandboxDesignArtboardError: (error) =>
          Effect.succeed(
            HttpServerResponse.jsonUnsafe({ ok: false, error: error.message }, { status: 400 }),
          ),
      }),
      Effect.orElseSucceed(() =>
        HttpServerResponse.jsonUnsafe({ ok: false, error: "Invalid request" }, { status: 400 }),
      ),
    );

    const resizeArtboardHandler = Effect.gen(function* () {
      yield* authenticateRawRouteWithScope(AuthOrchestrationOperateScope);
      const request = yield* HttpServerRequest.HttpServerRequest;
      const rawBody = yield* request.json;
      const payload = yield* decodeArtboardResizeRequest(rawBody);
      const artboard = yield* designService.resizeArtboard(payload);
      return HttpServerResponse.jsonUnsafe({ ok: true, artboard }, { status: 200 });
    }).pipe(
      Effect.catchTags({
        EnvironmentAuthInvalidError: HttpServerRespondable.toResponse,
        EnvironmentInternalError: HttpServerRespondable.toResponse,
        EnvironmentScopeRequiredError: HttpServerRespondable.toResponse,
        SandboxDesignWorkspaceLockError: (error) =>
          Effect.succeed(
            HttpServerResponse.jsonUnsafe({ ok: false, error: error.message }, { status: 403 }),
          ),
        SandboxDesignArtboardError: (error) =>
          Effect.succeed(
            HttpServerResponse.jsonUnsafe({ ok: false, error: error.message }, { status: 400 }),
          ),
      }),
      Effect.orElseSucceed(() =>
        HttpServerResponse.jsonUnsafe({ ok: false, error: "Invalid request" }, { status: 400 }),
      ),
    );

    const artboardFileHandler = Effect.gen(function* () {
      const request = yield* HttpServerRequest.HttpServerRequest;
      const url = new URL(request.url, "http://localhost");
      yield* authorizeArtboardRead(url);
      const prefix = "/api/sandbox-design/artboard-file/";
      const rest = url.pathname.slice(prefix.length);
      const slashIndex = rest.indexOf("/");
      if (slashIndex <= 0) {
        return HttpServerResponse.text("Not Found", { status: 404 });
      }
      const rawScope = rest.slice(0, slashIndex);
      if (rawScope !== "project" && rawScope !== "studio") {
        return HttpServerResponse.text("Not Found", { status: 404 });
      }
      const fileName = decodeURIComponent(rest.slice(slashIndex + 1));
      const workspaceRoot = url.searchParams.get("workspaceRoot")?.trim() || null;
      if (fileName.startsWith("assets/")) {
        const asset = yield* designService.readArtboardBinaryAsset({
          scope: rawScope,
          assetName: fileName.slice("assets/".length),
          workspaceRoot,
        });
        return HttpServerResponse.uint8Array(asset.bytes, {
          status: 200,
          contentType: asset.mimeType,
          headers: {
            "cache-control": "no-store",
          },
        });
      }
      const doc = yield* designService.readArtboardDocument({
        scope: rawScope,
        fileName,
        workspaceRoot,
      });
      return HttpServerResponse.text(doc.servedContent, {
        status: 200,
        contentType: doc.summary.format === "svg" ? "image/svg+xml" : "text/html",
        headers: {
          "cache-control": "no-store",
        },
      });
    }).pipe(
      Effect.catchTags({
        EnvironmentAuthInvalidError: HttpServerRespondable.toResponse,
        EnvironmentInternalError: HttpServerRespondable.toResponse,
        EnvironmentScopeRequiredError: HttpServerRespondable.toResponse,
        SandboxDesignWorkspaceLockError: (error) =>
          Effect.succeed(HttpServerResponse.text(error.message, { status: 403 })),
        SandboxDesignArtboardError: () =>
          Effect.succeed(HttpServerResponse.text("Not Found", { status: 404 })),
      }),
      Effect.orElseSucceed(() => HttpServerResponse.text("Bad Request", { status: 400 })),
    );

    const artboardEventsHandler = Effect.gen(function* () {
      const request = yield* HttpServerRequest.HttpServerRequest;
      const url = new URL(request.url, "http://localhost");
      yield* authorizeArtboardRead(url);
      const rawScope = url.searchParams.get("scope");
      const fileName = url.searchParams.get("fileName")?.trim() ?? "";
      const workspaceRoot = url.searchParams.get("workspaceRoot")?.trim() || null;
      if ((rawScope !== "project" && rawScope !== "studio") || !fileName) {
        return HttpServerResponse.jsonUnsafe(
          { ok: false, error: "scope and fileName are required" },
          { status: 400 },
        );
      }
      const encoder = new TextEncoder();
      const body = Stream.concat(
        Stream.make(encoder.encode(": connected\n\n")),
        designService
          .watchArtboardEvents({ scope: rawScope, fileName, workspaceRoot })
          .pipe(Stream.map((ev) => encoder.encode(`event: ${ev.type}\ndata: {}\n\n`))),
      );
      return HttpServerResponse.stream(body, {
        status: 200,
        contentType: "text/event-stream",
        headers: {
          "cache-control": "no-cache",
          connection: "keep-alive",
        },
      });
    }).pipe(
      Effect.catchTags({
        EnvironmentAuthInvalidError: HttpServerRespondable.toResponse,
        EnvironmentInternalError: HttpServerRespondable.toResponse,
        EnvironmentScopeRequiredError: HttpServerRespondable.toResponse,
      }),
    );

    const exportArtboardHandler = Effect.gen(function* () {
      yield* authenticateRawRouteWithScope(AuthOrchestrationReadScope);
      const request = yield* HttpServerRequest.HttpServerRequest;
      const rawBody = yield* request.json;
      const payload = yield* decodeArtboardExportRequest(rawBody);
      const doc = yield* designService.readArtboardDocument({
        scope: payload.scope,
        fileName: payload.fileName,
        workspaceRoot: payload.workspaceRoot,
      });
      if (payload.format === "svg") {
        const svgText =
          doc.summary.format === "svg"
            ? doc.content
            : `<svg xmlns="http://www.w3.org/2000/svg" width="${doc.summary.width}" height="${doc.summary.height}" viewBox="0 0 ${doc.summary.width} ${doc.summary.height}"><foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml">${doc.content}</div></foreignObject></svg>`;
        return HttpServerResponse.jsonUnsafe(
          {
            ok: true,
            format: "svg",
            mimeType: "image/svg+xml",
            fileName: `${doc.summary.slug}.svg`,
            dataBase64: Buffer.from(svgText, "utf8").toString("base64"),
          },
          { status: 200 },
        );
      }
      const exported = yield* htmlRender.exportDocument({
        html: doc.content,
        format: payload.format,
        width: doc.summary.width,
        height: doc.summary.height,
        appearance: "light",
        localImages: true,
      });
      return HttpServerResponse.jsonUnsafe(
        {
          ok: true,
          format: exported.format,
          mimeType: exported.mimeType,
          fileName: `${doc.summary.slug}.${exported.format}`,
          dataBase64: exported.dataBase64,
        },
        { status: 200 },
      );
    }).pipe(
      Effect.catchTags({
        EnvironmentAuthInvalidError: HttpServerRespondable.toResponse,
        EnvironmentInternalError: HttpServerRespondable.toResponse,
        EnvironmentScopeRequiredError: HttpServerRespondable.toResponse,
        SandboxDesignWorkspaceLockError: (error) =>
          Effect.succeed(
            HttpServerResponse.jsonUnsafe({ ok: false, error: error.message }, { status: 403 }),
          ),
        SandboxDesignArtboardError: (error) =>
          Effect.succeed(
            HttpServerResponse.jsonUnsafe({ ok: false, error: error.message }, { status: 404 }),
          ),
      }),
      Effect.orElseSucceed(() =>
        HttpServerResponse.jsonUnsafe({ ok: false, error: "Export failed" }, { status: 500 }),
      ),
    );

    const listDesignAssetsHandler = Effect.gen(function* () {
      yield* authenticateRawRouteWithScope(AuthOrchestrationReadScope);
      const request = yield* HttpServerRequest.HttpServerRequest;
      const url = new URL(request.url, "http://localhost");
      const workspaceRoot = url.searchParams.get("workspaceRoot")?.trim() || null;
      const assets = yield* designService.listDesignAssets(workspaceRoot);
      return HttpServerResponse.jsonUnsafe({ ok: true, assets }, { status: 200 });
    }).pipe(
      Effect.catchTags({
        EnvironmentAuthInvalidError: HttpServerRespondable.toResponse,
        EnvironmentInternalError: HttpServerRespondable.toResponse,
        EnvironmentScopeRequiredError: HttpServerRespondable.toResponse,
        SandboxDesignWorkspaceLockError: (error) =>
          Effect.succeed(
            HttpServerResponse.jsonUnsafe({ ok: false, error: error.message }, { status: 403 }),
          ),
      }),
    );

    const resolveArtboardSourceHandler = Effect.gen(function* () {
      yield* authenticateRawRouteWithScope(AuthOrchestrationOperateScope);
      const request = yield* HttpServerRequest.HttpServerRequest;
      const rawBody = yield* request.json;
      const payload = yield* decodeArtboardResolveSourceRequest(rawBody);
      const resolved = yield* designService.resolveHtmlSourceForImage(payload);
      return HttpServerResponse.jsonUnsafe({ ok: true, ...resolved }, { status: 200 });
    }).pipe(
      Effect.catchTags({
        EnvironmentAuthInvalidError: HttpServerRespondable.toResponse,
        EnvironmentInternalError: HttpServerRespondable.toResponse,
        EnvironmentScopeRequiredError: HttpServerRespondable.toResponse,
        SandboxDesignWorkspaceLockError: (error) =>
          Effect.succeed(
            HttpServerResponse.jsonUnsafe({ ok: false, error: error.message }, { status: 403 }),
          ),
        SandboxDesignArtboardError: (error) =>
          Effect.succeed(
            HttpServerResponse.jsonUnsafe({ ok: false, error: error.message }, { status: 400 }),
          ),
      }),
      Effect.orElseSucceed(() =>
        HttpServerResponse.jsonUnsafe({ ok: false, error: "Invalid request" }, { status: 400 }),
      ),
    );

    const decomposeArtboardHandler = Effect.gen(function* () {
      yield* authenticateRawRouteWithScope(AuthOrchestrationOperateScope);
      const request = yield* HttpServerRequest.HttpServerRequest;
      const rawBody = yield* request.json;
      const payload = yield* decodeArtboardDecomposeRequest(rawBody);
      const result = yield* executeDecomposeArtboard(payload).pipe(
        Effect.provideService(SandboxDesignService.SandboxDesignService, designService),
        Effect.provideService(HtmlRender.HtmlRender, htmlRender),
      );
      return HttpServerResponse.jsonUnsafe({ ok: true, ...result }, { status: 200 });
    }).pipe(
      Effect.catchTags({
        EnvironmentAuthInvalidError: HttpServerRespondable.toResponse,
        EnvironmentInternalError: HttpServerRespondable.toResponse,
        EnvironmentScopeRequiredError: HttpServerRespondable.toResponse,
        SandboxDesignWorkspaceLockError: (error) =>
          Effect.succeed(
            HttpServerResponse.jsonUnsafe({ ok: false, error: error.message }, { status: 403 }),
          ),
        SandboxDesignArtboardError: (error) =>
          Effect.succeed(
            HttpServerResponse.jsonUnsafe({ ok: false, error: error.message }, { status: 400 }),
          ),
      }),
      Effect.orElseSucceed(() =>
        HttpServerResponse.jsonUnsafe({ ok: false, error: "Decompose failed" }, { status: 500 }),
      ),
    );

    yield* router.add("POST", "/api/sandbox-design/layers", layersHandler);
    yield* router.add("POST", "/api/sandbox-design/pick", pickHandler);
    yield* router.add("POST", "/api/sandbox-design/select", selectHandler);
    yield* router.add("POST", "/api/sandbox-design/preview-edit", mutateHandler);
    yield* router.add("GET", "/api/sandbox-design/state", getStateHandler);
    yield* router.add("POST", "/api/sandbox-design/state", postStateHandler);
    yield* router.add("GET", "/api/sandbox-design/events", eventsHandler);
    yield* router.add("POST", "/api/sandbox-design/preview-server", previewServerHandler);
    yield* router.add("GET", "/api/sandbox-design/assets", listDesignAssetsHandler);
    yield* router.add("GET", "/api/sandbox-design/artboards", listArtboardsHandler);
    yield* router.add("POST", "/api/sandbox-design/artboards", createArtboardHandler);
    yield* router.add(
      "POST",
      "/api/sandbox-design/artboards/resolve-source",
      resolveArtboardSourceHandler,
    );
    yield* router.add("POST", "/api/sandbox-design/artboards/decompose", decomposeArtboardHandler);
    yield* router.add("POST", "/api/sandbox-design/artboards/delete", deleteArtboardHandler);
    yield* router.add("POST", "/api/sandbox-design/artboards/save", saveArtboardHandler);
    yield* router.add("POST", "/api/sandbox-design/artboards/resize", resizeArtboardHandler);
    yield* router.add("POST", "/api/sandbox-design/artboards/export", exportArtboardHandler);
    yield* router.add("GET", "/api/sandbox-design/artboard-file/*", artboardFileHandler);
    yield* router.add("GET", "/api/sandbox-design/artboard-events", artboardEventsHandler);
  }),
);
