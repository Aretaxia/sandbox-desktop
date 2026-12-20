import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import type * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";

import * as DevServerManager from "./DevServerManager.ts";

const StartBodySchema = Schema.fromJsonString(
  Schema.Struct({
    projectId: Schema.String,
    workspaceRoot: Schema.String,
    preferredScript: Schema.optional(Schema.String),
  }),
);

const ProjectIdBodySchema = Schema.fromJsonString(
  Schema.Struct({
    projectId: Schema.String,
  }),
);

const InspectBodySchema = Schema.fromJsonString(
  Schema.Struct({
    workspaceRoot: Schema.String,
    preferredScript: Schema.optional(Schema.String),
  }),
);

const decodeStartBody = Schema.decodeUnknownOption(StartBodySchema);
const decodeProjectIdBody = Schema.decodeUnknownOption(ProjectIdBodySchema);
const decodeInspectBody = Schema.decodeUnknownOption(InspectBodySchema);

const jsonError = (status: number, error: string) =>
  HttpServerResponse.jsonUnsafe({ error }, { status });

export const handleDevServerHttpRoute = Effect.fn("devServerRoutes.handle")(function* (
  request: HttpServerRequest.HttpServerRequest,
  pathname: string,
) {
  const manager = yield* DevServerManager.DevServerManager;

  if (pathname === "/api/preview/dev-servers" && request.method === "GET") {
    const servers = yield* manager.list();
    return HttpServerResponse.jsonUnsafe({ servers });
  }

  if (pathname === "/api/preview/dev-servers/inspect" && request.method === "POST") {
    const text = yield* request.text.pipe(Effect.orElseSucceed(() => ""));
    const parsed = decodeInspectBody(text);
    if (Option.isNone(parsed)) {
      return jsonError(400, "Invalid inspect request body.");
    }
    const inspection = yield* manager.inspectProject(
      parsed.value.workspaceRoot,
      parsed.value.preferredScript,
    );
    return HttpServerResponse.jsonUnsafe({ inspection });
  }

  if (pathname === "/api/preview/dev-servers/start" && request.method === "POST") {
    const text = yield* request.text.pipe(Effect.orElseSucceed(() => ""));
    const parsed = decodeStartBody(text);
    if (Option.isNone(parsed)) {
      return jsonError(400, "Invalid start request body.");
    }
    const server = yield* manager.start(parsed.value);
    return HttpServerResponse.jsonUnsafe({ server });
  }

  if (pathname === "/api/preview/dev-servers/stop" && request.method === "POST") {
    const text = yield* request.text.pipe(Effect.orElseSucceed(() => ""));
    const parsed = decodeProjectIdBody(text);
    if (Option.isNone(parsed)) {
      return jsonError(400, "Invalid stop request body.");
    }
    const server = yield* manager.stop(parsed.value.projectId);
    return HttpServerResponse.jsonUnsafe({ server });
  }

  if (pathname === "/api/preview/dev-servers/sleep" && request.method === "POST") {
    const text = yield* request.text.pipe(Effect.orElseSucceed(() => ""));
    const parsed = decodeProjectIdBody(text);
    if (Option.isNone(parsed)) {
      return jsonError(400, "Invalid sleep request body.");
    }
    const server = yield* manager.sleep(parsed.value.projectId);
    return HttpServerResponse.jsonUnsafe({ server });
  }

  if (pathname === "/api/preview/dev-servers/touch" && request.method === "POST") {
    const text = yield* request.text.pipe(Effect.orElseSucceed(() => ""));
    const parsed = decodeProjectIdBody(text);
    if (Option.isNone(parsed)) {
      return jsonError(400, "Invalid touch request body.");
    }
    yield* manager.touch(parsed.value.projectId);
    return HttpServerResponse.jsonUnsafe({ ok: true });
  }

  if (pathname === "/api/preview/dev-servers/stop-all" && request.method === "POST") {
    yield* manager.stopAll();
    return HttpServerResponse.jsonUnsafe({ ok: true });
  }

  return null;
});
