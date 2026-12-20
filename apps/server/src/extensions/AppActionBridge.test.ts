import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import { expect, it } from "@effect/vitest";
import { ExtensionId, type AppActionsStreamEvent, type AppActionSummary } from "@t3tools/contracts";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";

import * as AppActionBridge from "./AppActionBridge.ts";

const makeBridge = AppActionBridge.make.pipe(Effect.provide(NodeCrypto.layer));

const sampleAction: AppActionSummary = {
  qualifiedId: "notes-app:create-note",
  id: "create-note",
  extensionId: ExtensionId.make("notes-app"),
  title: "Create Note",
  description: "Creates a new note with title and body.",
  inputSchema: {
    type: "object",
    properties: { title: { type: "string" } },
    required: ["title"],
  },
};

it.effect("returns no_client_connected when no client is connected", () =>
  Effect.gen(function* () {
    const bridge = yield* makeBridge;
    expect(yield* bridge.listActions()).toEqual([]);

    const outcome = yield* bridge.invoke({ qualifiedId: "notes-app:create-note" });
    expect(outcome.ok).toBe(false);
    expect(outcome.error).toBe("no_client_connected");
  }),
);

it.effect("lists synced actions and round-trips invoke/respond", () =>
  Effect.gen(function* () {
    const bridge = yield* makeBridge;
    const connectedDeferred = yield* Deferred.make<string>();
    const events = yield* bridge.connect({
      clientId: "client-1",
      actions: [],
    });

    const consumerFiber = yield* events.pipe(
      Stream.runForEach((event: AppActionsStreamEvent) =>
        Effect.gen(function* () {
          if (event.type === "connected") {
            yield* Deferred.succeed(connectedDeferred, event.connectionId);
            return;
          }
          yield* bridge.respond({
            clientId: "client-1",
            connectionId: event.connectionId,
            requestId: event.requestId,
            ok: true,
            result: { created: event.input },
            durationMs: 12,
          });
        }),
      ),
      Effect.forkScoped,
    );

    const connectionId = yield* Deferred.await(connectedDeferred);
    expect(yield* bridge.listActions()).toEqual([]);

    const missing = yield* bridge.invoke({ qualifiedId: sampleAction.qualifiedId });
    expect(missing.ok).toBe(false);
    expect(missing.error).toBe(`app_action_not_registered:${sampleAction.qualifiedId}`);

    yield* bridge.sync({
      clientId: "client-1",
      connectionId,
      actions: [sampleAction],
    });
    expect(yield* bridge.listActions()).toEqual([sampleAction]);

    const invoked = yield* bridge.invoke({
      qualifiedId: sampleAction.qualifiedId,
      input: { title: "Hello" },
    });
    expect(invoked).toEqual({
      ok: true,
      result: { created: { title: "Hello" } },
      durationMs: 12,
    });

    yield* Fiber.interrupt(consumerFiber);
  }),
);

it.effect("returns a structured timeout error when client does not respond", () =>
  Effect.gen(function* () {
    const bridge = yield* makeBridge;
    const connectedDeferred = yield* Deferred.make<string>();
    const receivedInvoke = yield* Deferred.make<void>();
    const events = yield* bridge.connect({
      clientId: "client-slow",
      actions: [sampleAction],
    });

    const consumerFiber = yield* events.pipe(
      Stream.runForEach((event: AppActionsStreamEvent) =>
        event.type === "connected"
          ? Deferred.succeed(connectedDeferred, event.connectionId).pipe(Effect.asVoid)
          : Deferred.succeed(receivedInvoke, undefined).pipe(Effect.asVoid),
      ),
      Effect.forkScoped,
    );

    yield* Deferred.await(connectedDeferred);
    const invokeFiber = yield* Effect.forkScoped(
      bridge.invoke({
        qualifiedId: sampleAction.qualifiedId,
        timeoutMs: 30,
      }),
    );
    yield* Deferred.await(receivedInvoke);
    yield* TestClock.adjust("30 millis");
    const outcome = yield* Fiber.join(invokeFiber);
    expect(outcome.ok).toBe(false);
    expect(outcome.error).toBe("timeout_after_30ms");

    yield* Fiber.interrupt(consumerFiber);
  }),
);

it.effect("resolves pending invocations with client_disconnected when client drops", () =>
  Effect.gen(function* () {
    const bridge = yield* makeBridge;
    const connectedDeferred = yield* Deferred.make<string>();
    const receivedInvoke = yield* Deferred.make<void>();
    const events = yield* bridge.connect({
      clientId: "client-drop",
      actions: [sampleAction],
    });

    const consumerFiber = yield* events.pipe(
      Stream.runForEach((event: AppActionsStreamEvent) =>
        event.type === "connected"
          ? Deferred.succeed(connectedDeferred, event.connectionId).pipe(Effect.asVoid)
          : Deferred.succeed(receivedInvoke, undefined).pipe(Effect.asVoid),
      ),
      Effect.forkScoped,
    );

    yield* Deferred.await(connectedDeferred);
    const invokeFiber = yield* Effect.forkScoped(
      bridge.invoke({ qualifiedId: sampleAction.qualifiedId, timeoutMs: 5_000 }),
    );
    yield* Deferred.await(receivedInvoke);
    yield* Fiber.interrupt(consumerFiber);

    const outcome = yield* Fiber.join(invokeFiber);
    expect(outcome.ok).toBe(false);
    expect(outcome.error).toBe("client_disconnected");
  }),
);
