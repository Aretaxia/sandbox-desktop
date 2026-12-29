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
          if (event.type !== "invoke") return;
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
    expect(yield* bridge.listActions()).toEqual([{ ...sampleAction, status: "live" }]);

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

it.effect("routes invocations to the focused or most-recently active client", () =>
  Effect.gen(function* () {
    const bridge = yield* makeBridge;
    const focusedAction: AppActionSummary = {
      ...sampleAction,
      readOnly: true,
      confirm: false,
      timeoutMs: 2_500,
    };

    const aConnected = yield* Deferred.make<string>();
    const bConnected = yield* Deferred.make<string>();
    const eventsA = yield* bridge.connect({
      clientId: "client-a",
      actions: [focusedAction],
      focused: true,
      lastActiveAt: 2_000,
    });
    const eventsB = yield* bridge.connect({
      clientId: "client-b",
      actions: [focusedAction],
      focused: false,
      lastActiveAt: 1_000,
    });

    const fiberA = yield* eventsA.pipe(
      Stream.runForEach((event: AppActionsStreamEvent) =>
        event.type === "connected"
          ? Deferred.succeed(aConnected, event.connectionId).pipe(Effect.asVoid)
          : event.type === "invoke"
            ? bridge.respond({
                clientId: "client-a",
                connectionId: event.connectionId,
                requestId: event.requestId,
                ok: true,
                result: { handledBy: "client-a", timeoutMs: event.timeoutMs },
                durationMs: 5,
              })
            : Effect.void,
      ),
      Effect.forkScoped,
    );
    const fiberB = yield* eventsB.pipe(
      Stream.runForEach((event: AppActionsStreamEvent) =>
        event.type === "connected"
          ? Deferred.succeed(bConnected, event.connectionId).pipe(Effect.asVoid)
          : event.type === "invoke"
            ? bridge.respond({
                clientId: "client-b",
                connectionId: event.connectionId,
                requestId: event.requestId,
                ok: true,
                result: { handledBy: "client-b", timeoutMs: event.timeoutMs },
                durationMs: 5,
              })
            : Effect.void,
      ),
      Effect.forkScoped,
    );

    const connA = yield* Deferred.await(aConnected);
    const connB = yield* Deferred.await(bConnected);

    // Background client-b syncs later, but client-a is focused so client-a still wins.
    yield* bridge.sync({
      clientId: "client-b",
      connectionId: connB,
      actions: [focusedAction],
      focused: false,
      lastActiveAt: 1_000,
    });

    const first = yield* bridge.invoke({ qualifiedId: focusedAction.qualifiedId });
    expect(first).toEqual({
      ok: true,
      result: { handledBy: "client-a", timeoutMs: 2_500 },
      durationMs: 5,
    });

    // Both blur, but client-b was focused more recently (lastActiveAt: 3_000 > 2_000).
    yield* bridge.sync({
      clientId: "client-a",
      connectionId: connA,
      actions: [focusedAction],
      focused: false,
      lastActiveAt: 2_000,
    });
    yield* bridge.sync({
      clientId: "client-b",
      connectionId: connB,
      actions: [focusedAction],
      focused: false,
      lastActiveAt: 3_000,
    });

    const second = yield* bridge.invoke({ qualifiedId: focusedAction.qualifiedId });
    expect(second).toEqual({
      ok: true,
      result: { handledBy: "client-b", timeoutMs: 2_500 },
      durationMs: 5,
    });

    yield* Fiber.interrupt(fiberA);
    yield* Fiber.interrupt(fiberB);
  }),
);

it.effect("rejects oversized action results above the 64 KB cap", () =>
  Effect.gen(function* () {
    const bridge = yield* makeBridge;
    const connectedDeferred = yield* Deferred.make<string>();
    const events = yield* bridge.connect({
      clientId: "client-huge",
      actions: [sampleAction],
    });

    const consumerFiber = yield* events.pipe(
      Stream.runForEach((event: AppActionsStreamEvent) =>
        event.type === "connected"
          ? Deferred.succeed(connectedDeferred, event.connectionId).pipe(Effect.asVoid)
          : event.type === "invoke"
            ? bridge.respond({
                clientId: "client-huge",
                connectionId: event.connectionId,
                requestId: event.requestId,
                ok: true,
                result: { blob: "x".repeat(70_000) },
                durationMs: 4,
              })
            : Effect.void,
      ),
      Effect.forkScoped,
    );

    yield* Deferred.await(connectedDeferred);
    const outcome = yield* bridge.invoke({ qualifiedId: sampleAction.qualifiedId });
    expect(outcome.ok).toBe(false);
    expect(outcome.error).toContain("exceeds 65536 byte limit");

    yield* Fiber.interrupt(consumerFiber);
  }),
);

it.effect("wakes an inactive extension on the client and resolves once the action syncs", () =>
  Effect.gen(function* () {
    const bridge = yield* makeBridge;
    const connectedDeferred = yield* Deferred.make<string>();
    const events = yield* bridge.connect({
      clientId: "client-wake",
      actions: [],
      focused: true,
    });

    const consumerFiber = yield* events.pipe(
      Stream.runForEach((event: AppActionsStreamEvent) => {
        if (event.type === "connected") {
          return Deferred.succeed(connectedDeferred, event.connectionId).pipe(Effect.asVoid);
        }
        if (event.type === "wake") {
          return bridge.sync({
            clientId: "client-wake",
            connectionId: event.connectionId,
            actions: [sampleAction],
          });
        }
        return bridge.respond({
          clientId: "client-wake",
          connectionId: event.connectionId,
          requestId: event.requestId,
          ok: true,
          result: { woken: true },
          durationMs: 3,
        });
      }),
      Effect.forkScoped,
    );

    yield* Deferred.await(connectedDeferred);
    const woke = yield* bridge.wakeAndWait({
      extensionId: sampleAction.extensionId,
      qualifiedId: sampleAction.qualifiedId,
      timeoutMs: 1_000,
    });
    expect(woke).toBe(true);

    const outcome = yield* bridge.invoke({ qualifiedId: sampleAction.qualifiedId });
    expect(outcome).toEqual({
      ok: true,
      result: { woken: true },
      durationMs: 3,
    });

    yield* Fiber.interrupt(consumerFiber);
  }),
);
