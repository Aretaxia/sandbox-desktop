import { AuthOrchestrationReadScope } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import {
  HttpRouter,
  HttpServerRequest,
  HttpServerRespondable,
  HttpServerResponse,
} from "effect/http";

import { authenticateRawRouteWithScope } from "../http.ts";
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
  }),
);

const decodeSandboxDesignMutateRequest = Schema.decodeUnknownEffect(
  Schema.Struct({
    threadId: Schema.String,
    tabId: Schema.String,
    selector: Schema.String,
    kind: Schema.Literals(["css", "text", "reorder-sibling"]),
    css: Schema.optional(Schema.Record(Schema.String, Schema.String)),
    text: Schema.optional(Schema.String),
    direction: Schema.optional(Schema.Literals(["up", "down"])),
    toIndex: Schema.optional(Schema.Number),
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

    yield* router.add("POST", "/api/sandbox-design/layers", layersHandler);
    yield* router.add("POST", "/api/sandbox-design/pick", pickHandler);
    yield* router.add("POST", "/api/sandbox-design/select", selectHandler);
    yield* router.add("POST", "/api/sandbox-design/preview-edit", mutateHandler);
  }),
);
