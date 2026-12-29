import type {
  AppActionInvokeInput,
  AppActionInvokeResponseInput,
  AppActionInvokeResult,
  AppActionsConnectInput,
  AppActionsStreamEvent,
  AppActionsSyncInput,
  AppActionSummary,
  ExtensionId,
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

const DEFAULT_APP_ACTION_TIMEOUT_MS = 15_000;
const MAX_APP_ACTION_TIMEOUT_MS = 60_000;
const DEFAULT_WAKE_TIMEOUT_MS = 4_000;
const MAX_APP_ACTION_RESULT_BYTES = 64 * 1024;

function validateResultPayload(
  value: unknown,
):
  | { readonly ok: true; readonly result: unknown }
  | { readonly ok: false; readonly error: string } {
  if (value === undefined) return { ok: true, result: undefined };
  let serialized: string | undefined;
  try {
    serialized = JSON.stringify(value);
  } catch {
    return {
      ok: false,
      error: "Action result is not JSON-serializable (circular reference or unsupported value).",
    };
  }
  if (serialized === undefined) return { ok: true, result: undefined };
  const byteLength = Buffer.byteLength(serialized, "utf8");
  if (byteLength > MAX_APP_ACTION_RESULT_BYTES) {
    return {
      ok: false,
      error: `Action result too large (${byteLength} bytes exceeds ${MAX_APP_ACTION_RESULT_BYTES} byte limit). Narrow the query or paginate results.`,
    };
  }
  return { ok: true, result: value };
}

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
    readonly wakeAndWait: (input: {
      readonly extensionId: ExtensionId;
      readonly qualifiedId: string;
      readonly timeoutMs?: number | undefined;
    }) => Effect.Effect<boolean>;
  }
>()("t3/extensions/AppActionBridge") {}

interface ConnectedClient {
  readonly clientId: string;
  readonly connectionId: string;
  readonly updatedOrder: number;
  readonly focused: boolean;
  readonly lastActiveAt: number;
  readonly actions: ReadonlyArray<AppActionSummary>;
  readonly queue: Queue.Queue<AppActionsStreamEvent, Cause.Done>;
}

function compareClientsByPriority(left: ConnectedClient, right: ConnectedClient): number {
  if (left.focused !== right.focused) return left.focused ? -1 : 1;
  if (left.lastActiveAt !== right.lastActiveAt) return right.lastActiveAt - left.lastActiveAt;
  return right.updatedOrder - left.updatedOrder;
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
  readonly waiters: ReadonlyMap<string, ReadonlyArray<Deferred.Deferred<void>>>;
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
    waiters: new Map(),
    sequence: 0,
  });

  const notifyWaiters = (
    waiters: ReadonlyMap<string, ReadonlyArray<Deferred.Deferred<void>>>,
    actions: ReadonlyArray<AppActionSummary>,
  ): readonly [
    ReadonlyArray<Deferred.Deferred<void>>,
    ReadonlyMap<string, ReadonlyArray<Deferred.Deferred<void>>>,
  ] => {
    if (waiters.size === 0 || actions.length === 0) {
      return [[], waiters];
    }
    const matched: Deferred.Deferred<void>[] = [];
    let nextWaiters: Map<string, ReadonlyArray<Deferred.Deferred<void>>> | null = null;
    for (const action of actions) {
      const list = waiters.get(action.qualifiedId);
      if (!list || list.length === 0) continue;
      if (!nextWaiters) nextWaiters = new Map(waiters);
      nextWaiters.delete(action.qualifiedId);
      matched.push(...list);
    }
    return [matched, nextWaiters ?? waiters];
  };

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
    const now = yield* Clock.currentTimeMillis;
    yield* Queue.offer(queue, { type: "connected", connectionId });

    const registration = yield* SynchronizedRef.modify(state, (current) => {
      const previous = current.clients.get(input.clientId);
      const removed = previous
        ? removeClientFromState(current, input.clientId, previous.queue)
        : { state: current, disconnected: [] };
      const clients = new Map(removed.state.clients);
      const nextSequence = removed.state.sequence + 1;
      const focused = input.focused ?? false;
      const client: ConnectedClient = {
        clientId: input.clientId,
        connectionId,
        updatedOrder: nextSequence,
        focused,
        lastActiveAt: input.lastActiveAt ?? (focused ? now : 0),
        actions: [...input.actions],
        queue,
      };
      clients.set(input.clientId, client);
      const [resolvedWaiters, nextWaiters] = notifyWaiters(removed.state.waiters, client.actions);
      return [
        { previous, disconnected: removed.disconnected, client, resolvedWaiters },
        { ...removed.state, clients, waiters: nextWaiters, sequence: nextSequence },
      ] as const;
    });

    if (registration.resolvedWaiters.length > 0) {
      yield* Effect.forEach(
        registration.resolvedWaiters,
        (waiter) => Deferred.succeed(waiter, undefined),
        { discard: true },
      );
    }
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
      const now = yield* Clock.currentTimeMillis;
      const resolvedWaiters = yield* SynchronizedRef.modify(state, (current) => {
        const existing = current.clients.get(input.clientId);
        if (!existing || existing.connectionId !== input.connectionId) {
          return [[] as ReadonlyArray<Deferred.Deferred<void>>, current] as const;
        }
        const nextSequence = current.sequence + 1;
        const focused = input.focused ?? existing.focused;
        const lastActiveAt =
          input.lastActiveAt ?? (input.focused === true ? now : existing.lastActiveAt);
        const clients = new Map(current.clients);
        const nextActions = [...input.actions];
        clients.set(input.clientId, {
          ...existing,
          updatedOrder: nextSequence,
          focused,
          lastActiveAt,
          actions: nextActions,
        });
        const [matched, nextWaiters] = notifyWaiters(current.waiters, nextActions);
        return [
          matched,
          { ...current, clients, waiters: nextWaiters, sequence: nextSequence },
        ] as const;
      });
      if (resolvedWaiters.length > 0) {
        yield* Effect.forEach(resolvedWaiters, (waiter) => Deferred.succeed(waiter, undefined), {
          discard: true,
        });
      }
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
      if (input.ok && input.result !== undefined) {
        const checked = validateResultPayload(input.result);
        if (!checked.ok) {
          yield* Deferred.succeed(pending.deferred, {
            ok: false,
            error: checked.error,
            durationMs: input.durationMs,
          });
          return;
        }
      }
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
    const orderedClients = Array.from(current.clients.values()).toSorted(compareClientsByPriority);
    const byQualifiedId = new Map<string, AppActionSummary>();
    for (const client of orderedClients) {
      for (const action of client.actions) {
        if (!byQualifiedId.has(action.qualifiedId)) {
          byQualifiedId.set(action.qualifiedId, {
            ...action,
            status: action.status ?? "live",
          });
        }
      }
    }
    return Array.from(byQualifiedId.values());
  });

  const invoke: AppActionBridge["Service"]["invoke"] = Effect.fn("AppActionBridge.invoke")(
    function* (input) {
      const startedAtMs = yield* Clock.currentTimeMillis;
      const deferred = yield* Deferred.make<AppActionInvokeResult>();

      type InvokeRoute =
        | { readonly _tag: "no_client" }
        | { readonly _tag: "not_registered" }
        | {
            readonly _tag: "routed";
            readonly client: ConnectedClient;
            readonly action: AppActionSummary;
            readonly requestId: string;
          };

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
            .toSorted(compareClientsByPriority)[0];
          const action = target?.actions.find((entry) => entry.qualifiedId === input.qualifiedId);
          if (!target || !action) {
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
            { _tag: "routed", client: target, action, requestId },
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

      const { client, action, requestId } = route;
      const rawTimeout = input.timeoutMs ?? action.timeoutMs ?? DEFAULT_APP_ACTION_TIMEOUT_MS;
      const timeoutMs = Math.min(Math.max(1, Math.floor(rawTimeout)), MAX_APP_ACTION_TIMEOUT_MS);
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
            timeoutMs,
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

  const wakeAndWait: AppActionBridge["Service"]["wakeAndWait"] = Effect.fn(
    "AppActionBridge.wakeAndWait",
  )(function* (input) {
    const waiter = yield* Deferred.make<void>();
    type WakeRoute =
      | { readonly _tag: "no_client" }
      | { readonly _tag: "already_live" }
      | { readonly _tag: "wake"; readonly client: ConnectedClient };
    const targetClient = yield* SynchronizedRef.modify(
      state,
      (current): readonly [WakeRoute, BridgeState] => {
        const clients = Array.from(current.clients.values()).toSorted(compareClientsByPriority);
        if (clients.length === 0) {
          return [{ _tag: "no_client" }, current];
        }
        if (
          clients.some((client) =>
            client.actions.some((action) => action.qualifiedId === input.qualifiedId),
          )
        ) {
          return [{ _tag: "already_live" }, current];
        }
        const nextWaiters = new Map(current.waiters);
        const existing = nextWaiters.get(input.qualifiedId) ?? [];
        nextWaiters.set(input.qualifiedId, [...existing, waiter]);
        return [
          { _tag: "wake", client: clients[0]! },
          { ...current, waiters: nextWaiters },
        ];
      },
    );

    if (targetClient._tag === "no_client") return false;
    if (targetClient._tag === "already_live") return true;

    const cleanupWaiter = SynchronizedRef.update(state, (current) => {
      const list = current.waiters.get(input.qualifiedId);
      if (!list) return current;
      const remaining = list.filter((entry) => entry !== waiter);
      const nextWaiters = new Map(current.waiters);
      if (remaining.length === 0) {
        nextWaiters.delete(input.qualifiedId);
      } else {
        nextWaiters.set(input.qualifiedId, remaining);
      }
      return { ...current, waiters: nextWaiters };
    });

    const timeoutMs = Math.min(
      Math.max(100, Math.floor(input.timeoutMs ?? DEFAULT_WAKE_TIMEOUT_MS)),
      MAX_APP_ACTION_TIMEOUT_MS,
    );

    return yield* Effect.gen(function* () {
      const offered = yield* Queue.offer(targetClient.client.queue, {
        type: "wake",
        connectionId: targetClient.client.connectionId,
        extensionId: input.extensionId,
        qualifiedId: input.qualifiedId,
      }).pipe(Effect.orElseSucceed(() => false));
      if (!offered) return false;
      const awaited = yield* Deferred.await(waiter).pipe(Effect.timeoutOption(timeoutMs));
      return Option.isSome(awaited);
    }).pipe(Effect.ensuring(cleanupWaiter));
  });

  return AppActionBridge.of({
    connect,
    sync,
    respond,
    listActions,
    invoke,
    wakeAndWait,
  });
}).pipe(Effect.withSpan("AppActionBridge.make"));

export const layer = Layer.effect(AppActionBridge, make);
