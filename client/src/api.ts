// Typed RPC client. Types come straight from `server/src/actions.ts` — no
// codegen. `createActionClient` returns a proxy that POSTs `{action, args}`
// to `./actions` and returns the typed response.
//
// Offline-first wrapper (all roles): queueable writes go through the
// server's idempotent syncOfflineAction with a client UUID; when the
// network is down they are saved in the device outbox (IndexedDB) and
// auto-synced with the same UUID when internet returns — no duplicates.
// Reads are cached on-device so menu/kitchen/manager/owner screens open
// offline with the last synced data. See ./offline.ts.

import type { Actions } from "../../server/src/actions";
import { createActionClient } from "@hatch/space-sdk/client";
import {
  QUEUEABLE_ACTIONS, READ_ACTIONS, cacheRead, cachedRead, enqueue,
  flushOutbox, initOffline, isNetworkError, newClientUuid, syntheticResult,
  type QueuedAction,
} from "./offline";

const raw = createActionClient<typeof Actions>();

type AnyFn = (args: Record<string, unknown>) => Promise<unknown>;
const rawAny = raw as unknown as Record<string, AnyFn>;

async function sendQueued(item: QueuedAction) {
  return raw.syncOfflineAction({
    clientUuid: item.clientUuid,
    action: item.action,
    argsJson: JSON.stringify(item.args),
    clientTs: item.clientTs,
  });
}
initOffline(sendQueued);

async function callAction(action: string, args: Record<string, unknown>): Promise<unknown> {
  if (READ_ACTIONS.has(action)) {
    try {
      const data = await rawAny[action]?.(args);
      cacheRead(action, args, data);
      return data;
    } catch (e) {
      const cached = cachedRead(action, args);
      if (cached !== null && isNetworkError(e)) return cached;
      throw e;
    }
  }
  if (QUEUEABLE_ACTIONS.has(action)) {
    const item: QueuedAction = {
      clientUuid: newClientUuid(),
      action,
      args,
      clientTs: Date.now(),
      attempts: 0,
      lastError: "",
    };
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      await enqueue(item);
      return syntheticResult(action, args, item.clientUuid);
    }
    try {
      const res = await sendQueued(item);
      return JSON.parse(res.resultJson) as unknown;
    } catch (e) {
      if (isNetworkError(e)) {
        // Response may or may not have reached the server — replaying
        // with the same UUID is safe either way (server dedupes).
        await enqueue(item);
        void flushOutbox();
        return syntheticResult(action, args, item.clientUuid);
      }
      throw e;
    }
  }
  return rawAny[action]?.(args);
}

export const api = new Proxy(raw, {
  get(target, prop) {
    if (typeof prop !== "string") return Reflect.get(target, prop);
    return (args: Record<string, unknown> = {}) => callAction(prop, args ?? {});
  },
}) as typeof raw;

export type { ApiRequest, ApiResponse } from "@hatch/space-sdk/client";
