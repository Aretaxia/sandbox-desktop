import type {
  AppActionInvokeInput,
  AppActionInvokeResponseInput,
  AppActionInvokeResult,
  AppActionsConnectInput,
  AppActionsStreamEvent,
  AppActionsSyncInput,
  AppActionSummary,
} from "@t3tools/contracts";
import type * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";
import * as SynchronizedRef from "effect/SynchronizedRef";

const DEFAULT_APP_ACTION_TIMEOUT_MS = 10_000;

export class AppActionBridge extends Context.Service<
  AppActionBridge,
  {
    readonly connect: (
      input: AppActionsConnectInput,
    ) => Effect.Effect<Stream.Stream<AppActionsStreamEvent>>;
    readonly sync: (input: AppActionsSyncInput) => Effect.Effect<void>;
    readonly respond: (input: AppActionInvokeResponseInput) => Effect.Effect<void>;
    readonly listActions: () => Effect.Effect<ReadonlyArray<AppActionSummary>>;
    readonly invoke: (input: AppActionInvokeInput) => Effect.Effect<AppActionInvokeResult>;
  }
>()("t3/extensions/AppActionBridge") {}

interface ConnectedClient {
  readonly clientId: string;
  readonly connectionId: string;
  readonly updatedOrder: number;
  readonly actions: ReadonlyArray<AppActionSummary>;
  readonly queue: Queue.Queue<AppActionsStreamEvent, Cause.Done>;
}

interface PendingInvocation {
  readonly clientId: string;
  readonly connectionId: string;
  readonly queue: ConnectedClient["queue"];
  readonly startedAtMs: number;
  readonly deferred: Deferred.Deferred<AppActionInvokeResult>;
}

interface BridgeState {
  readonly clients: ReadonlyMap<string, ConnectedClient>;
  readonly pending: ReadonlyMap<string, PendingInvocation>;
  readonly sequence: number;
}

const removeClientFromState = (
  current: BridgeState,
  clientId: string,
  queue: ConnectedClient["queue"],
): {
  readonly state: BridgeState;
  readonly disconnected: ReadonlyArray<PendingInvocation>;
} => {
  const clients = new Map(current.clients);
  const pending = new Map(current.pending);
  const disconnected: PendingInvocation[] = [];
  if (clients.get(clientId)?.queue === queue) {
    clients.delete(clientId);
  }
  for (const [requestId, entry] of pending) {
    if (entry.queue !== queue) continue;
    pending.delete(requestId);
    disconnected.push(entry);
  }
  return {
    state: { ...current, clients, pending },
    disconnected,
  };
};

export const make = Effect.gen(function* AppActionBridgeMake() {
  const random = yield* SecureRandom.SecureRandom;
  const state = yield* SynchronizedRef.make<BridgeState>({
    clients: new Map(),
    pending: new Map(),
    sequence: 0,
  });

  const closeConnection = Effect.fn("AppActionBridge.closeConnection")(function* (
    queue: ConnectedClient["queue"],
    disconnected: ReadonlyArray<PendingInvocation>,
  ) {
    yield* Queue.shutdown(queue);
    const now = yield* Clock.currentTimeMillis;
    yield* Effect.forEach(
      disconnected,
      (entry) =>
        Deferred.succeed(entry.deferred, {
          ok: false,
          error: "client_disconnected",
          durationMs: Math.max(0, now - entry.startedAtMs),
        }),
      { discard: true },
    );
  });

  const disconnect = Effect.fn("AppActionBridge.disconnect")(function* (
    clientId: string,
    queue: ConnectedClient["queue"],
  ) {
    yield* SynchronizedRef.modifyEffect(state, (current) => {
      if (current.clients.get(clientId)?.queue !== queue) {
        return Effect.succeed([undefined, current] as const);
      }
      const removed = removeClientFromState(current, clientId, queue);
      return closeConnection(queue, removed.disconnected).pipe(
        Effect.as([undefined, removed.state] as const),
      );
    });
  });

  const acquireConnection = Effect.fn("AppActionBridge.acquireConnection")(function* (
    input: AppActionsConnectInput,
  ) {
    const queue = yield* Queue.unbounded<AppActionsStreamEvent, Cause.Done>();
    const connectionId = yield* random.uuidV4();
    yield* Queue.offer(queue, { type: "connected", connectionId });

    const registration = yield* SynchronizedRef.modify(state, (current) => {
      const previous = current.clients.get(input.clientId);
      const removed = previous
        ? removeClientFromState(current, input.clientId, previous.queue)
        : { state: current, disconnected: [] };
      const clients = new Map(removed.state.clients);
      const nextSequence = removed.state.sequence + 1;
      const client: ConnectedClient = {
        clientId: input.clientId,
        connectionId,
        updatedOrder: nextSequence,
        actions: [...input.actions],
        queue,
      };
      clients.set(input.clientId, client);
      return [
        { previous, disconnected: removed.disconnected, client },
        { ...removed.state, clients, sequence: nextSequence },
      ] as const;
    });

    if (registration.previous) {
      yield* closeConnection(registration.previous.queue, registration.disconnected);
    }
    return registration.client;
  });

  const connect: AppActionBridge["Service"]["connect"] = Effect.fn("AppActionBridge.connect")(
    (input) =>
      Effect.succeed(
        Stream.unwrap(
          Effect.acquireRelease(acquireConnection(input), (client) =>
            disconnect(client.clientId, client.queue),
          ).pipe(Effect.map((client) => Stream.fromQueue(client.queue))),
        ),
      ),
  );

  const sync: AppActionBridge["Service"]["sync"] = Effect.fn("AppActionBridge.sync")(
    function* (input) {
      yield* SynchronizedRef.update(state, (current) => {
        const existing = current.clients.get(input.clientId);
        if (!existing || existing.connectionId !== input.connectionId) {
          return current;
        }
        const nextSequence = current.sequence + 1;
        const clients = new Map(current.clients);
        clients.set(input.clientId, {
          ...existing,
          updatedOrder: nextSequence,
          actions: [...input.actions],
        });
        return { ...current, clients, sequence: nextSequence };
      });
    },
  );

  const respond: AppActionBridge["Service"]["respond"] = Effect.fn("AppActionBridge.respond")(
    function* (input) {
      const pending = yield* SynchronizedRef.modify(state, (current) => {
        const entry = current.pending.get(input.requestId);
        if (
          !entry ||
          entry.clientId !== input.clientId ||
          entry.connectionId !== input.connectionId
        ) {
          return [undefined, current] as const;
        }
        const nextPending = new Map(current.pending);
        nextPending.delete(input.requestId);
        return [entry, { ...current, pending: nextPending }] as const;
      });
      if (!pending) return;
      yield* Deferred.succeed(pending.deferred, {
        ok: input.ok,
        ...(input.result !== undefined ? { result: input.result } : {}),
        ...(input.error !== undefined ? { error: input.error } : {}),
        durationMs: input.durationMs,
      });
    },
  );

  const listActions: AppActionBridge["Service"]["listActions"] = Effect.fn(
    "AppActionBridge.listActions",
  )(function* () {
    const current = yield* SynchronizedRef.get(state);
    const orderedClients = Array.from(current.clients.values()).toSorted(
      (left, right) => right.updatedOrder - left.updatedOrder,
    );
    const byQualifiedId = new Map<string, AppActionSummary>();
    for (const client of orderedClients) {
      for (const action of client.actions) {
        if (!byQualifiedId.has(action.qualifiedId)) {
          byQualifiedId.set(action.qualifiedId, action);
        }
      }
    }
    return Array.from(byQualifiedId.values());
  });

  const invoke: AppActionBridge["Service"]["invoke"] = Effect.fn("AppActionBridge.invoke")(
    function* (input) {
      const startedAtMs = yield* Clock.currentTimeMillis;
      const timeoutMs = input.timeoutMs ?? DEFAULT_APP_ACTION_TIMEOUT_MS;
      const deferred = yield* Deferred.make<AppActionInvokeResult>();

      type InvokeRoute =
        | { readonly _tag: "no_client" }
        | { readonly _tag: "not_registered" }
        | { readonly _tag: "routed"; readonly client: ConnectedClient; readonly requestId: string };

      const route = yield* SynchronizedRef.modify(
        state,
        (current): readonly [InvokeRoute, BridgeState] => {
          if (current.clients.size === 0) {
            return [{ _tag: "no_client" }, current];
          }
          const target = Array.from(current.clients.values())
            .filter((client) =>
              client.actions.some((action) => action.qualifiedId === input.qualifiedId),
            )
            .toSorted((left, right) => right.updatedOrder - left.updatedOrder)[0];
          if (!target) {
            return [{ _tag: "not_registered" }, current];
          }
          const nextSequence = current.sequence + 1;
          const requestId = `app-action-${nextSequence}`;
          const pending = new Map(current.pending);
          pending.set(requestId, {
            clientId: target.clientId,
            connectionId: target.connectionId,
            queue: target.queue,
            startedAtMs,
            deferred,
          });
          return [
            { _tag: "routed", client: target, requestId },
            { ...current, pending, sequence: nextSequence },
          ];
        },
      );

      if (route._tag === "no_client") {
        const now = yield* Clock.currentTimeMillis;
        return {
          ok: false,
          error: "no_client_connected",
          durationMs: Math.max(0, now - startedAtMs),
        };
      }
      if (route._tag === "not_registered") {
        const now = yield* Clock.currentTimeMillis;
        return {
          ok: false,
          error: `app_action_not_registered:${input.qualifiedId}`,
          durationMs: Math.max(0, now - startedAtMs),
        };
      }

      const { client, requestId } = route;
      const removePending = SynchronizedRef.update(state, (current) => {
        if (!current.pending.has(requestId)) return current;
        const pending = new Map(current.pending);
        pending.delete(requestId);
        return { ...current, pending };
      });

      return yield* Effect.gen(function* () {
        const offered = yield* SynchronizedRef.modifyEffect(state, (current) => {
          if (
            current.clients.get(client.clientId)?.queue !== client.queue ||
            !current.pending.has(requestId)
          ) {
            return Effect.succeed([false, current] as const);
          }
          return Queue.offer(client.queue, {
            type: "invoke",
            connectionId: client.connectionId,
            requestId,
            qualifiedId: input.qualifiedId,
            ...(input.input !== undefined ? { input: input.input } : {}),
          }).pipe(Effect.map((ok) => [ok, current] as const));
        });

        if (!offered) {
          const completed = yield* Deferred.poll(deferred);
          if (Option.isSome(completed)) {
            return yield* completed.value;
          }
          const now = yield* Clock.currentTimeMillis;
          return {
            ok: false,
            error: "client_disconnected",
            durationMs: Math.max(0, now - startedAtMs),
          };
        }

        const awaited = yield* Deferred.await(deferred).pipe(Effect.timeoutOption(timeoutMs));
        if (Option.isSome(awaited)) {
          return awaited.value;
        }
        const now = yield* Clock.currentTimeMillis;
        return {
          ok: false,
          error: `timeout_after_${timeoutMs}ms`,
          durationMs: Math.max(0, now - startedAtMs),
        };
      }).pipe(Effect.ensuring(removePending));
    },
  );

  return AppActionBridge.of({
    connect,
    sync,
    respond,
    listActions,
    invoke,
  });
}).pipe(Effect.withSpan("AppActionBridge.make"));

export const layer = Layer.effect(AppActionBridge, make);
