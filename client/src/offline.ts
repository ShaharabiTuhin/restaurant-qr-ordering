/* Offline-first outbox + read cache (all roles: customer, chef,
   manager/billing/print, platform owner).
 *
 * Every queueable write gets a client UUID up front and is sent through
 * the server's idempotent syncOfflineAction, online or offline. If the
 * network is down (or the response is lost), the exact same item is kept
 * in IndexedDB on this device and replayed with the same UUID when the
 * connection returns — the server dedupes by UUID, so retries never
 * create duplicate orders or bills. Conflicts resolve last-write-wins
 * in sync-arrival order (server records client + server timestamps).
 *
 * Honest limit: work saved offline on one device reaches other devices
 * (e.g. the chef screen) only after it syncs.
 *
 * Never queued: PIN verify/reset, PortPos online payment and gateway
 * keys, registration, demo reset — those need live network/secrets.
 * Queued args may contain the manager/owner PIN (needed to authorise
 * the replay); they stay in this device's IndexedDB only.
 */

export interface QueuedAction {
  clientUuid: string;
  action: string;
  args: Record<string, unknown>;
  clientTs: number;
  attempts: number;
  lastError: string;
}

export interface OfflineStatus {
  online: boolean;
  pending: number;
  failed: number;
  syncing: boolean;
  lastSyncedAt: number;
  queued: QueuedAction[];
  failedItems: QueuedAction[];
}

type Sender = (item: QueuedAction) => Promise<{ duplicate: boolean; resultJson: string; serverTs: number }>;

// Cached for offline open. Platform-owner reads are deliberately NOT
// cached (most sensitive, and owner PIN verify needs network anyway);
// manager/customer/kitchen caches expire after 24h (see cachedRead).
export const READ_ACTIONS = new Set([
  "getPublicTenants", "getPublicProfile", "getCustomerState",
  "getKitchenState", "getManagerState", "getExpenses", "getGames",
  "getHardwareCatalog",
]);

export const QUEUEABLE_ACTIONS = new Set([
  "placeOrder", "addExtraTime", "callWaiter", "requestBill",
  "settleBill", "confirmCashReceived", "cancelCashPending",
  "confirmShareCash", "markTableCleaned", "settleShareCash",
  "createBooking", "updateBookingStatus", "updateOrderStatus",
  "addCharitySpending", "acknowledgeWaiterCall", "resolveWaiterCall",
  "saveMenuItem", "bulkAddMenuItems", "saveMenuCategory",
  "deleteMenuCategory", "reorderMenuCategories", "updateBrandColor",
  "deleteMenuItem", "uploadLogo", "uploadMenuItemImage",
  "removeMenuItemImage", "updateSettings", "addExpense",
  "updateExpense", "submitGameScore", "honourGameReward",
  "sendBroadcast", "updateTenantSubscription",
  "recordSubscriptionPayment", "saveOffer", "deleteOffer",
  "submitReview", "submitSuggestion", "updateSuggestionStatus",
  "saveStockItem", "adjustStock", "deleteStockItem", "setSetupFee",
  "saveRecipe", "addWastage", "createDeliveryOrder", "saveStaff",
  "deleteStaff", "markAttendance", "addSalaryRecord", "closeDay",
  "requestPrinterSize", "saveTableLayout", "submitHardwareOrder",
  "updateHardwareItem", "updateHardwareOrderStatus",
]);

export function newClientUuid(): string {
  const c = globalThis.crypto as Crypto | undefined;
  if (c?.randomUUID) return c.randomUUID();
  return `u-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}

export function isNetworkError(e: unknown): boolean {
  if (typeof navigator !== "undefined" && !navigator.onLine) return true;
  if (e instanceof TypeError) return true; // fetch failed / network down
  const status = (e as { status?: unknown } | null)?.status;
  if (typeof status === "number" && (status === 0 || status === 502 || status === 503 || status === 504)) return true;
  const msg = e instanceof Error ? e.message : String(e ?? "");
  return /failed to fetch|network|load failed|connection/i.test(msg);
}

/* ---------------- persistent outbox (IndexedDB, localStorage fallback) --- */

const DB_NAME = "eivhai-offline";
let memory: { outbox: QueuedAction[]; failed: QueuedAction[] } | null = null;
let loadPromise: Promise<void> | null = null;

function idb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore("kv");
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
}
async function kvGet(key: string): Promise<unknown> {
  const db = await idb();
  if (db) {
    return new Promise((resolve) => {
      try {
        const req = db.transaction("kv", "readonly").objectStore("kv").get(key);
        req.onsuccess = () => resolve(req.result ?? null);
        req.onerror = () => resolve(null);
      } catch { resolve(null); }
    });
  }
  try {
    const raw = localStorage.getItem(`eivhai-offline-${key}`);
    return raw ? (JSON.parse(raw) as unknown) : null;
  } catch { return null; }
}
async function kvSet(key: string, value: unknown): Promise<void> {
  const db = await idb();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction("kv", "readwrite");
        tx.objectStore("kv").put(value, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch { resolve(); }
    });
    return;
  }
  try { localStorage.setItem(`eivhai-offline-${key}`, JSON.stringify(value)); } catch { /* quota */ }
}

async function ensureLoaded(): Promise<void> {
  if (memory) return;
  if (!loadPromise) {
    loadPromise = (async () => {
      const [outbox, failed] = await Promise.all([kvGet("outbox"), kvGet("failed")]);
      memory = {
        outbox: Array.isArray(outbox) ? (outbox as QueuedAction[]) : [],
        failed: Array.isArray(failed) ? (failed as QueuedAction[]) : [],
      };
      notify();
    })();
  }
  await loadPromise;
}
async function persist(): Promise<void> {
  if (!memory) return;
  await Promise.all([kvSet("outbox", memory.outbox), kvSet("failed", memory.failed)]);
}

/* ---------------- status pub/sub ---------------- */

let sender: Sender | null = null;
let syncing = false;
let lastSyncedAt = 0;
const listeners = new Set<() => void>();

export function getOfflineStatus(): OfflineStatus {
  return {
    online: typeof navigator === "undefined" ? true : navigator.onLine,
    pending: memory?.outbox.length ?? 0,
    failed: memory?.failed.length ?? 0,
    syncing,
    lastSyncedAt,
    queued: memory ? [...memory.outbox] : [],
    failedItems: memory ? [...memory.failed] : [],
  };
}
function notify() { for (const fn of listeners) fn(); }
export function subscribeOffline(fn: () => void): () => void {
  listeners.add(fn);
  void ensureLoaded().then(notify);
  return () => { listeners.delete(fn); };
}

/* ---------------- queue + flush ---------------- */

export async function enqueue(item: QueuedAction): Promise<void> {
  await ensureLoaded();
  if (!memory) return;
  if (!memory.outbox.some((x) => x.clientUuid === item.clientUuid)) {
    memory.outbox.push(item);
    memory.outbox.sort((a, b) => a.clientTs - b.clientTs);
  }
  await persist();
  notify();
}

export async function flushOutbox(): Promise<void> {
  if (syncing || !sender) return;
  if (typeof navigator !== "undefined" && !navigator.onLine) { notify(); return; }
  await ensureLoaded();
  if (!memory || memory.outbox.length === 0) return;
  syncing = true; notify();
  try {
    while (memory.outbox.length > 0) {
      const item = memory.outbox[0];
      if (!item) break;
      try {
        await sender(item);
        memory.outbox.shift();
        lastSyncedAt = Date.now();
        await persist(); notify();
      } catch (e) {
        item.attempts += 1;
        item.lastError = e instanceof Error ? e.message : String(e);
        if (isNetworkError(e)) {
          await persist(); notify();
          break; // still offline — keep order, retry later
        }
        // Server rejected it (e.g. item sold out meanwhile): park it in
        // the failed list so the user can see/retry/discard, keep syncing.
        memory.outbox.shift();
        memory.failed.push(item);
        await persist(); notify();
      }
    }
  } finally {
    syncing = false; notify();
  }
}

export async function retryFailed(): Promise<void> {
  await ensureLoaded();
  if (!memory) return;
  memory.outbox.push(...memory.failed.map((x) => ({ ...x, lastError: "" })));
  memory.failed = [];
  memory.outbox.sort((a, b) => a.clientTs - b.clientTs);
  await persist(); notify();
  void flushOutbox();
}
export async function discardFailed(): Promise<void> {
  await ensureLoaded();
  if (!memory) return;
  memory.failed = [];
  await persist(); notify();
}

let initialised = false;
export function initOffline(send: Sender): void {
  sender = send;
  if (initialised) return;
  initialised = true;
  void ensureLoaded().then(() => flushOutbox());
  window.addEventListener("online", () => { notify(); void flushOutbox(); });
  window.addEventListener("offline", () => notify());
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void flushOutbox();
  });
  window.setInterval(() => { void flushOutbox(); }, 20_000);
}

/* ---------------- read cache (menu / state for offline open) ---------------- */

function hashKey(action: string, args: unknown): string {
  const raw = `${action}:${JSON.stringify(args ?? {})}`;
  let h1 = 5381; let h2 = 52711;
  for (let i = 0; i < raw.length; i++) {
    const c = raw.charCodeAt(i);
    h1 = ((h1 << 5) + h1 + c) >>> 0;
    h2 = ((h2 << 5) + h2 + c) >>> 0;
  }
  return `eivhai-cache-v1:${action}:${h1.toString(36)}${h2.toString(36)}:${raw.length}`;
}
export function cacheRead(action: string, args: unknown, data: unknown): void {
  try {
    localStorage.setItem(hashKey(action, args), JSON.stringify({ at: Date.now(), data }));
  } catch {
    // Quota: drop older cached reads and try once more.
    try {
      const keys: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k?.startsWith("eivhai-cache-v1:")) keys.push(k);
      }
      for (const k of keys.slice(0, Math.ceil(keys.length / 2))) localStorage.removeItem(k);
      localStorage.setItem(hashKey(action, args), JSON.stringify({ at: Date.now(), data }));
    } catch { /* give up caching this read */ }
  }
}
export function cachedRead<T>(action: string, args: unknown): T | null {
  try {
    const raw = localStorage.getItem(hashKey(action, args));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { at: number; data: T };
    if (Date.now() - parsed.at > 24 * 60 * 60 * 1000) {
      localStorage.removeItem(hashKey(action, args));
      return null;
    }
    return parsed.data ?? null;
  } catch { return null; }
}

/* ---------------- synthetic success for queued writes ----------------
   The UI continues as if saved (it is — on this device). Fields mirror
   each action's response shape; the banner shows the pending count and
   order codes are clearly marked OFFLINE- until the real one syncs. */
export function syntheticResult(action: string, args: Record<string, unknown>, clientUuid: string): Record<string, unknown> {
  const short = clientUuid.replaceAll("-", "").slice(0, 6).toUpperCase();
  const msg = "নেট নেই — এই ডিভাইসে সেভ হয়েছে, নেট এলেই database-এ update হবে। Saved on this device — will sync when internet returns.";
  const num = (v: unknown) => (typeof v === "number" ? v : 0);
  return {
    ok: true,
    __offlineQueued: true,
    id: num(args.id) || -1,
    orderId: -1,
    orderCode: `OFFLINE-${short}`,
    bookingCode: `OFFLINE-${short}`,
    total: 0,
    extraMinutes: 0,
    bill: null,
    pending: true,
    remaining: 0,
    message: msg,
    added: Array.isArray(args.items) ? args.items.length : 0,
    name: typeof args.name === "string" ? args.name : "",
    movedTo: "",
    movedItems: 0,
    baseColor: typeof args.baseColor === "string" ? args.baseColor : "#0B3D26",
    logoUrl: "",
    imageUrl: "",
    status: action === "callWaiter" ? "waiting" : (typeof args.mode === "string" ? args.mode : "sandbox"),
    callCount: 1,
    cooldownSeconds: 60,
    share: {
      id: -1,
      payerName: typeof args.payerName === "string" ? args.payerName : "",
      amount: num(args.amount),
      tipAmount: num(args.tipAmount),
      charityAmount: num(args.charityAmount),
      method: "Cash",
      providerTxnId: "",
      createdAt: new Date().toISOString(),
    },
  };
}
