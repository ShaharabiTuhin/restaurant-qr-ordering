import { defineAction, z, type ActionsModule, type Ctx } from "@hatch/space-sdk";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import * as schema from "./schema";

// Multi-tenant SaaS backend, organised Laravel-style: one module per domain
// (tenants/subscriptions, menu, orders, billing, payments, staff, games),
// each action acting as a controller endpoint over the relational SQL schema
// in schema.ts — ports 1:1 to a Laravel (PHP) API + MySQL. Every operational row
// carries restaurant_id and every query is scoped by it, so tenants are fully
// isolated server-side.

const DEFAULT_CATEGORIES = ["Burger", "Pizza", "Coffee", "Dessert", "Bangla", "Drinks"] as const;
const categoryNameField = z.string().trim().min(1).max(40);
const PLANS = {
  starter: { price: 499, maxTables: 10, games: false, portpos: false, crossTable: false, reports: false },
  growth: { price: 999, maxTables: 25, games: true, portpos: true, crossTable: false, reports: false },
  pro: { price: 1999, maxTables: 999, games: true, portpos: true, crossTable: true, reports: true },
} as const;
type Plan = keyof typeof PLANS;
const TRIAL_DAYS = 30;
const DAY = 24 * 60 * 60 * 1000;
// Seeded demo workspaces stay open for trying the product; every restaurant
// created through onboarding gets a per-table QR secret token enforced
// server-side on customer reads of table data and all customer writes.
const DEMO_SLUGS = new Set(["cafe-agrabad", "dhaba-house", "rooftop-71"]);
const WEAK_PINS = new Set(["1234", "0000", "1111", "2222", "9999", "123456", "password"]);
// In-memory rate limiter (per server instance; production Laravel build
// should use Laravel's rate limiter (throttle middleware) + cache store). Keyed by action + scope.
const rateBuckets = new Map<string, number[]>();
function rateLimit(key: string, max: number, windowMs: number) {
  const now = Date.now();
  const hits = (rateBuckets.get(key) ?? []).filter((t) => now - t < windowMs);
  if (hits.length >= max) {
    throw new Error("Too many requests in a short time. Please wait a minute and try again.");
  }
  hits.push(now);
  rateBuckets.set(key, hits);
}
// Strip markup/control characters from free text before storing. React also
// escapes on render; this keeps stored text clean for receipts/exports.
function cleanText(v: string, max = 200): string {
  return v.replace(/[<>\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}
function randomSecret(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  return c?.randomUUID ? c.randomUUID().replaceAll("-", "") : `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
}

type SeedItem = {
  name: string; category: string; description: string; price: number; rating: number; prepMinutes: number;
  spiceLevel?: "none" | "mild" | "medium" | "hot"; allergyTags?: string;
  variants?: Array<{ name: string; priceDelta: number }>;
  addons?: Array<{ name: string; price: number }>;
};
const SEED_MENU: SeedItem[] = [
  { name: "Smash Beef Burger", category: "Burger", description: "Double smashed patty, cheddar, house sauce, brioche bun", price: 420, rating: 4.8, prepMinutes: 15, spiceLevel: "medium", allergyTags: "gluten, dairy", variants: [{ name: "Regular", priceDelta: 0 }, { name: "Large (double patty)", priceDelta: 120 }], addons: [{ name: "Extra cheese", price: 40 }, { name: "Extra sauce", price: 20 }, { name: "French fries", price: 90 }] },
  { name: "Grilled Chicken Burger", category: "Burger", description: "Char-grilled chicken, garlic mayo, crisp lettuce", price: 350, rating: 4.6, prepMinutes: 14 },
  { name: "Margherita Pizza", category: "Pizza", description: "San Marzano tomato, mozzarella, fresh basil", price: 550, rating: 4.7, prepMinutes: 20, allergyTags: "gluten, dairy", variants: [{ name: "8 inch", priceDelta: 0 }, { name: "12 inch", priceDelta: 250 }], addons: [{ name: "Extra cheese", price: 80 }, { name: "Extra sauce", price: 30 }] },
  { name: "BBQ Chicken Pizza", category: "Pizza", description: "Smoky BBQ chicken, red onion, mozzarella", price: 720, rating: 4.8, prepMinutes: 22 },
  { name: "Cappuccino", category: "Coffee", description: "Double shot espresso, steamed milk, cocoa dust", price: 220, rating: 4.7, prepMinutes: 5 },
  { name: "Cold Brew Tonic", category: "Coffee", description: "18-hour cold brew over tonic, orange peel", price: 280, rating: 4.5, prepMinutes: 4 },
  { name: "Basque Cheesecake", category: "Dessert", description: "Caramelised top, creamy centre, berry compote", price: 320, rating: 4.9, prepMinutes: 6 },
  { name: "Fudge Brownie", category: "Dessert", description: "Warm dark-chocolate brownie, vanilla scoop", price: 260, rating: 4.6, prepMinutes: 8 },
  { name: "Beef Tehari", category: "Bangla", description: "Old-Dhaka style mustard-oil tehari, green chilli", price: 380, rating: 4.8, prepMinutes: 18, spiceLevel: "hot", allergyTags: "mustard", variants: [{ name: "Half plate", priceDelta: -120 }, { name: "Full plate", priceDelta: 0 }], addons: [{ name: "Extra beef", price: 150 }, { name: "Borhani", price: 60 }] },
  { name: "Chicken Biryani", category: "Bangla", description: "Fragrant basmati, saffron, boiled egg, raita", price: 340, rating: 4.7, prepMinutes: 18 },
  { name: "Morog Polao", category: "Bangla", description: "Classic wedding-style polao, roast chicken, borhani", price: 450, rating: 4.9, prepMinutes: 20 },
  { name: "Fuchka Platter", category: "Bangla", description: "Crisp shells, spiced potato, tamarind water", price: 180, rating: 4.6, prepMinutes: 10 },
  { name: "Club Sandwich", category: "Burger", description: "Triple-decker chicken, egg, cheese, fries", price: 320, rating: 4.5, prepMinutes: 12 },
  { name: "Iced Latte", category: "Coffee", description: "Double espresso, cold milk, lightly sweetened", price: 260, rating: 4.6, prepMinutes: 4 },
  { name: "Kacchi Biryani", category: "Bangla", description: "Mutton kacchi, potato, borhani — Friday special", price: 520, rating: 4.9, prepMinutes: 25 },
  { name: "Mineral Water", category: "Drinks", description: "পানি — 500ml bottle", price: 20, rating: 4.8, prepMinutes: 1 },
  { name: "Coca-Cola", category: "Drinks", description: "কোল্ড ড্রিংকস — 250ml, ঠান্ডা", price: 40, rating: 4.7, prepMinutes: 1, variants: [{ name: "250ml", priceDelta: 0 }, { name: "600ml", priceDelta: 30 }, { name: "1 litre", priceDelta: 60 }] },
  { name: "Sprite", category: "Drinks", description: "কোল্ড ড্রিংকস — 250ml, ঠান্ডা", price: 40, rating: 4.6, prepMinutes: 1, variants: [{ name: "250ml", priceDelta: 0 }, { name: "600ml", priceDelta: 30 }] },
  { name: "Borhani", category: "Drinks", description: "বোরহানি — টক-ঝাল দইয়ের পানীয়", price: 80, rating: 4.8, prepMinutes: 2, spiceLevel: "mild", allergyTags: "dairy" },
];

function seedMenuRows(restaurantId: number, items: SeedItem[]) {
  return items.map((m, i) => ({
    restaurantId, name: m.name, category: m.category, description: m.description,
    price: m.price, rating: m.rating, prepMinutes: m.prepMinutes, available: 1, sort: i,
    spiceLevel: m.spiceLevel ?? "none" as const, allergyTags: m.allergyTags ?? "",
    variantsJson: JSON.stringify(m.variants ?? []), addonsJson: JSON.stringify(m.addons ?? []),
  }));
}
// Onboarding menu templates (banai.bd-style category presets): a new
// restaurant picks cafe / fast-food / Bangla and starts with editable
// categories + sample items instead of a blank menu.
const MENU_TEMPLATES: Record<string, SeedItem[]> = {
  cafe: SEED_MENU.filter((m) => ["Coffee", "Dessert", "Drinks"].includes(m.category)),
  fastfood: SEED_MENU.filter((m) => ["Burger", "Pizza", "Drinks"].includes(m.category)),
  bangla: SEED_MENU.filter((m) => ["Bangla", "Drinks"].includes(m.category)),
};

type RestaurantRow = typeof schema.restaurants.$inferSelect;

function slugify(name: string) {
  const base = name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "").slice(0, 40);
  return base || "restaurant";
}
// Human-readable order ID: table-date-time-daily serial, e.g.
// T07-231226-0150-003. Parcel P-..., delivery D-...; one shared daily
// sequence per restaurant starting at 000, resetting at midnight Asia/Dhaka.
function dhakaStamp(at: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dhaka", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hour12: false,
  }).formatToParts(at);
  const get = (t: string) => parts.find((x) => x.type === t)?.value ?? "00";
  const hour = get("hour") === "24" ? "00" : get("hour");
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    dateCompact: `${get("day")}${get("month")}${get("year").slice(2)}`,
    time: `${hour}:${get("minute")}`,
    timeCompact: `${hour}${get("minute")}`,
  };
}
type FloorDef = { floor: number; label: string; tables: number };
function ordinalFloor(floor: number) {
  if (floor === 0) return "Ground Floor";
  const suffix = floor === 1 ? "st" : floor === 2 ? "nd" : floor === 3 ? "rd" : "th";
  return `${floor}${suffix} Floor`;
}
function parseFloors(r: RestaurantRow): FloorDef[] {
  try {
    const v = JSON.parse(r.floorsJson) as unknown;
    if (!Array.isArray(v)) return [];
    return v.filter((x): x is FloorDef =>
      !!x && typeof x === "object"
      && typeof (x as FloorDef).floor === "number"
      && typeof (x as FloorDef).tables === "number")
      .map((x) => ({ floor: x.floor, tables: x.tables, label: x.label || ordinalFloor(x.floor) }))
      .sort((a, b) => a.floor - b.floor);
  } catch { return []; }
}
// Display ID: simple T13, multi T107 / T316 / ground T007.
function tableIdOf(r: RestaurantRow, tableNo: number) {
  if (r.floorMode !== "multi") return `T${tableNo}`;
  return `T${Math.floor(tableNo / 100)}${String(tableNo % 100).padStart(2, "0")}`;
}
function floorLabelOf(r: RestaurantRow, tableNo: number) {
  if (r.floorMode !== "multi") return "";
  const floor = Math.floor(tableNo / 100);
  return parseFloors(r).find((f) => f.floor === floor)?.label || ordinalFloor(floor);
}
function resolveTableAlias(r: RestaurantRow, tableNo: number) {
  if (tableNo <= 0) return tableNo;
  try {
    const map = JSON.parse(r.tableAliasJson) as Record<string, number>;
    const mapped = map[String(tableNo)];
    return typeof mapped === "number" && mapped > 0 ? mapped : tableNo;
  } catch { return tableNo; }
}
function orderCodeBase(tableNo: number, at: Date, parcel = false, serial = 0, floorMode: "simple" | "multi" = "simple") {
  const stamp = dhakaStamp(at);
  const serialPart = String(serial).padStart(3, "0");
  const tablePart = floorMode === "multi"
    ? `T${Math.floor(tableNo / 100)}${String(tableNo % 100).padStart(2, "0")}`
    : `T${String(tableNo).padStart(2, "0")}`;
  return parcel
    ? `P-${stamp.dateCompact}-${stamp.timeCompact}-${serialPart}`
    : `${tablePart}-${stamp.dateCompact}-${stamp.timeCompact}-${serialPart}`;
}
async function nextOrderMeta(ctx: Ctx, restaurantId: number, tableNo: number, at = new Date(), parcel = false) {
  const db = ctx.db<typeof schema>();
  const existing = await db.select().from(schema.orders)
    .where(eq(schema.orders.restaurantId, restaurantId));
  const stamp = dhakaStamp(at);
  // Daily serial from 000, shared across dine-in/parcel/delivery, resetting
  // at midnight Asia/Dhaka. Max-based (not count-based) so deleted or
  // backfilled rows can never re-issue a serial already used today.
  let serial = 0;
  for (const o of existing) {
    const oDate = o.orderDate || dhakaStamp(o.createdAt).date;
    if (oDate !== stamp.date) continue;
    const suffix = Number(o.orderCode.slice(-3));
    serial = Math.max(serial, (o.dailySerial || 0) + 1, Number.isNaN(suffix) ? 0 : suffix + 1);
  }
  const taken = new Set(existing.map((o) => o.orderCode));
  const [rest] = await db.select().from(schema.restaurants)
    .where(eq(schema.restaurants.id, restaurantId)).limit(1);
  const floorMode = rest?.floorMode ?? "simple";
  let code = orderCodeBase(tableNo, at, parcel, serial, floorMode);
  while (taken.has(code)) {
    serial++;
    code = orderCodeBase(tableNo, at, parcel, serial, floorMode);
  }
  return { code, serial, date: stamp.date, time: stamp.time };
}
async function uniqueSlug(ctx: Ctx, name: string, exceptId = 0) {
  const db = ctx.db<typeof schema>();
  const all = await db.select().from(schema.restaurants);
  const taken = new Set(all.filter((r) => r.id !== exceptId).map((r) => r.slug));
  let slug = slugify(name);
  let n = 2;
  while (taken.has(slug)) slug = `${slugify(name)}-${n++}`;
  return slug;
}

// Effective status: a trial/active tenant past its end date reads as expired.
function effectiveStatus(r: RestaurantRow): "trial" | "active" | "expired" | "suspended" {
  if (r.status === "suspended" || r.status === "expired") return r.status;
  const end = r.status === "trial" ? r.trialEndsAt : r.subscriptionEndsAt;
  return end.getTime() < Date.now() ? "expired" : r.status;
}
function assertTenantOpen(r: RestaurantRow) {
  const s = effectiveStatus(r);
  if (s === "expired") throw new Error("This restaurant's prepaid subscription cycle has ended and the next month has not been paid in advance yet. Ordering reopens as soon as the advance payment is recorded.");
  if (s === "suspended") throw new Error("This restaurant is suspended. Please contact the platform owner.");
}
// Prepaid billing (owner rule): after the 30-day free trial, each month is
// paid BEFORE that month starts — payment buys the NEXT cycle, never postpaid.
// Pay-before date = current cycle end (= next cycle start). Paying early
// extends from the cycle end, so advance payments stack. If the next cycle
// starts unpaid, ordering pauses: 3-day grace to pay, then suspended state
// (data kept safe either way).
const GRACE_DAYS = 3;
function billingOf(r: RestaurantRow) {
  const now = Date.now();
  const trialEnd = r.trialEndsAt.getTime();
  const subEnd = r.subscriptionEndsAt.getTime();
  const paidInAdvance = subEnd > trialEnd + DAY; // a paid cycle exists beyond trial
  let state: "trial" | "trial_paid" | "paid" | "grace" | "suspended";
  let cycleEndsAt: number;
  if (r.status === "suspended") {
    state = "suspended"; cycleEndsAt = Math.max(trialEnd, subEnd);
  } else if (now < trialEnd) {
    state = paidInAdvance ? "trial_paid" : "trial";
    cycleEndsAt = paidInAdvance ? subEnd : trialEnd;
  } else if (now < subEnd && paidInAdvance) {
    state = "paid"; cycleEndsAt = subEnd;
  } else {
    cycleEndsAt = Math.max(trialEnd, paidInAdvance ? subEnd : trialEnd);
    state = now <= cycleEndsAt + GRACE_DAYS * DAY ? "grace" : "suspended";
  }
  return {
    state,
    prepaid: true as const,
    cycleEndsAt: new Date(cycleEndsAt).toISOString(),
    // Next month must be paid before this date (before the next cycle starts).
    payBeforeAt: new Date(cycleEndsAt).toISOString(),
    nextCycleStartsAt: new Date(cycleEndsAt).toISOString(),
    graceEndsAt: new Date(cycleEndsAt + GRACE_DAYS * DAY).toISOString(),
    daysLeft: Math.ceil((cycleEndsAt - now) / DAY),
    paidInAdvance: state === "paid" || state === "trial_paid",
  };
}
const billingSchema = z.object({
  state: z.enum(["trial", "trial_paid", "paid", "grace", "suspended"]),
  prepaid: z.literal(true),
  cycleEndsAt: z.string(), payBeforeAt: z.string(),
  nextCycleStartsAt: z.string(), graceEndsAt: z.string(),
  daysLeft: z.number(), paidInAdvance: z.boolean(),
});
function planOf(r: RestaurantRow) {
  const own = PLANS[r.plan as Plan] ?? PLANS.starter;
  // 30-day free trial runs with full Standard features.
  if (Date.now() < r.trialEndsAt.getTime() && r.status !== "suspended") {
    return { ...own, maxTables: Math.max(own.maxTables, PLANS.growth.maxTables), games: true, portpos: true };
  }
  return own;
}
export type DayHours = { open: string; close: string; closed: boolean };
const DAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;
function parseHours(r: RestaurantRow): Record<string, DayHours> {
  const fallback: Record<string, DayHours> = {};
  for (const d of DAY_KEYS) fallback[d] = { open: "10:00", close: "23:00", closed: false };
  try {
    const parsed = JSON.parse(r.hoursJson) as Record<string, DayHours>;
    for (const d of DAY_KEYS) {
      const v = parsed[d];
      if (v && typeof v.open === "string" && typeof v.close === "string") {
        fallback[d] = { open: v.open, close: v.close, closed: !!v.closed };
      }
    }
  } catch { /* use fallback */ }
  return fallback;
}
function specialClosedDates(r: RestaurantRow): string[] {
  try {
    const parsed = JSON.parse(r.specialClosedJson) as unknown;
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch { return []; }
}
function dateKey(d: Date) {
  const p2 = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
}
// Open-now computation from the weekly schedule + special closed days.
// Close time at/before open time means after midnight (e.g. 18:00–02:00).
function openStatus(r: RestaurantRow, now = new Date()) {
  // All opening-hours math in Asia/Dhaka wall-clock time.
  const hours = parseHours(r);
  const closedDates = new Set(specialClosedDates(r));
  const toMins = (hhmm: string) => {
    const [h = 0, m = 0] = hhmm.split(":").map(Number);
    return h * 60 + m;
  };
  const dhakaNow = new Date(now.toLocaleString("en-US", { timeZone: "Asia/Dhaka" }));
  const isoDhaka = (day: Date, mins: number) => {
    const d = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, mins);
    const p2 = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}T${p2(d.getHours())}:${p2(d.getMinutes())}:00+06:00`;
  };
  for (let offset = -1; offset < 8; offset++) {
    const day = new Date(dhakaNow.getFullYear(), dhakaNow.getMonth(), dhakaNow.getDate() + offset);
    const key = DAY_KEYS[day.getDay()] ?? "mon";
    const sched = hours[key];
    if (!sched || sched.closed || closedDates.has(dateKey(day))) continue;
    const openMins = toMins(sched.open);
    let closeMins = toMins(sched.close);
    if (closeMins <= openMins) closeMins += 24 * 60;
    const openAt = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, openMins);
    const closeAt = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, closeMins);
    if (dhakaNow >= openAt && dhakaNow < closeAt) {
      return { open: true, closesAt: isoDhaka(day, closeMins), nextOpeningAt: "" };
    }
    if (offset >= 0 && openAt > dhakaNow) {
      return { open: false, closesAt: "", nextOpeningAt: isoDhaka(day, openMins) };
    }
  }
  return { open: false, closesAt: "", nextOpeningAt: "" };
}

function assertTable(r: RestaurantRow, tableNo: number) {
  if (r.floorMode === "multi") {
    const floors = parseFloors(r);
    const floor = Math.floor(tableNo / 100);
    const seq = tableNo % 100;
    const def = floors.find((f) => f.floor === floor);
    if (!def || seq < 1 || seq > def.tables) {
      throw new Error(`Table ${tableIdOf(r, tableNo)} is not available — check the floor and table number on the QR card.`);
    }
    return;
  }
  const max = Math.min(r.tableCount, planOf(r).maxTables);
  if (tableNo < 1 || tableNo > max) {
    throw new Error(`Table T${tableNo} is not available — this restaurant has ${max} tables on the ${r.plan} plan.`);
  }
}


// Self-healing column adds: some databases applied an earlier partial
// migration, so add any missing columns idempotently before querying.
let healed = false;
async function healSchema(ctx: Ctx) {
  if (healed) return;
  healed = true;
  const db = ctx.db<typeof schema>();
  const statements = [
    "ALTER TABLE restaurants ADD COLUMN booking_blocked_json TEXT NOT NULL DEFAULT '[]'",
    "ALTER TABLE restaurants ADD COLUMN games_enabled INTEGER NOT NULL DEFAULT 1",
    "ALTER TABLE restaurants ADD COLUMN reading_enabled INTEGER NOT NULL DEFAULT 1",
    "ALTER TABLE restaurants ADD COLUMN reviews_enabled INTEGER NOT NULL DEFAULT 1",
    "ALTER TABLE restaurants ADD COLUMN setup_fee INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE restaurants ADD COLUMN setup_fee_paid INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE restaurants ADD COLUMN referral_code TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE restaurants ADD COLUMN referred_by_code TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE restaurants ADD COLUMN referral_credit_months INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE orders ADD COLUMN extra_minutes INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE menu_items ADD COLUMN spice_level TEXT NOT NULL DEFAULT 'none'",
    "ALTER TABLE menu_items ADD COLUMN allergy_tags TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE bookings ADD COLUMN surprise INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE bills ADD COLUMN coupon_code TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE payment_attempts ADD COLUMN coupon_code TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE restaurants ADD COLUMN wifi_ssid TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE restaurants ADD COLUMN qr_secret TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE restaurants DROP COLUMN wifi_password",
    "CREATE TABLE IF NOT EXISTS broadcasts (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, body TEXT NOT NULL, created_at INTEGER NOT NULL)",
    "ALTER TABLE restaurants ADD COLUMN owner_group TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE menu_items ADD COLUMN image_blob_key TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE restaurants ADD COLUMN floor_mode TEXT NOT NULL DEFAULT 'simple'",
    "ALTER TABLE restaurants ADD COLUMN floors_json TEXT NOT NULL DEFAULT '[]'",
    "ALTER TABLE restaurants ADD COLUMN table_alias_json TEXT NOT NULL DEFAULT '{}'",
    "ALTER TABLE restaurant_tables ADD COLUMN floor_no INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE restaurant_tables ADD COLUMN floor_label TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE waiter_calls ADD COLUMN reason TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE waiter_calls ADD COLUMN note TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE waiter_calls ADD COLUMN call_count INTEGER NOT NULL DEFAULT 1",
    "ALTER TABLE waiter_calls ADD COLUMN last_call_at INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE waiter_calls ADD COLUMN acknowledged_at INTEGER",
    "ALTER TABLE waiter_calls ADD COLUMN resolved_at INTEGER",
    "ALTER TABLE menu_items ADD COLUMN variants_json TEXT NOT NULL DEFAULT '[]'",
    "ALTER TABLE menu_items ADD COLUMN addons_json TEXT NOT NULL DEFAULT '[]'",
    "ALTER TABLE orders ADD COLUMN platform TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE orders ADD COLUMN external_ref TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE orders ADD COLUMN commission_pct REAL NOT NULL DEFAULT 0",
    "ALTER TABLE order_items ADD COLUMN modifier_label TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE stock_items ADD COLUMN unit_price INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE restaurant_tables ADD COLUMN seats INTEGER NOT NULL DEFAULT 4",
    "ALTER TABLE restaurant_tables ADD COLUMN zone TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE restaurants ADD COLUMN charity_enabled INTEGER NOT NULL DEFAULT 1",
    "ALTER TABLE restaurants ADD COLUMN charity_fund_name TEXT NOT NULL DEFAULT 'মানবিক ফান্ড'",
    "ALTER TABLE restaurants ADD COLUMN charity_message TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE bills ADD COLUMN tip_amount INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE bills ADD COLUMN charity_amount INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE payment_attempts ADD COLUMN tip_amount INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE payment_attempts ADD COLUMN charity_amount INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE payment_attempts ADD COLUMN share_amount INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE payment_attempts ADD COLUMN payer_name TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE orders ADD COLUMN cash_pending INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE orders ADD COLUMN pending_tip INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE orders ADD COLUMN pending_charity INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE orders ADD COLUMN pending_coupon TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE restaurant_tables ADD COLUMN needs_cleaning_since INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE orders ADD COLUMN order_date TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE orders ADD COLUMN order_time TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE orders ADD COLUMN daily_serial INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE orders ADD COLUMN pending_tendered INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE restaurants ADD COLUMN receipt_width INTEGER NOT NULL DEFAULT 80",
    "ALTER TABLE restaurants ADD COLUMN receipt_font TEXT NOT NULL DEFAULT 'normal'",
    "CREATE TABLE IF NOT EXISTS pin_resets (id INTEGER PRIMARY KEY AUTOINCREMENT, restaurant_id INTEGER NOT NULL DEFAULT 0, role TEXT NOT NULL DEFAULT 'manager', phone TEXT NOT NULL DEFAULT '', code_hash TEXT NOT NULL, expires_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, used INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL)",
  ];
  for (const statement of statements) {
    try { await db.run(sql.raw(statement)); } catch { /* column already exists */ }
  }
}

async function ensureSeed(ctx: Ctx) {
  await healSchema(ctx);
  const db = ctx.db<typeof schema>();
  const existing = await db.select().from(schema.restaurants).limit(1);
  if (existing.length > 0) {
    // Backfill order ID parts (date/time/daily serial) for rows created
    // before they existed, and repair duplicate daily serials (same
    // restaurant + Dhaka date) by re-issuing sequential serials in
    // creation order. Runs only when a row actually needs it.
    const allOrders = await db.select().from(schema.orders)
      .orderBy(asc(schema.orders.createdAt), asc(schema.orders.id));
    const seenSerial = new Map<string, Set<number>>();
    for (const o of allOrders) {
      const stamp = dhakaStamp(o.createdAt);
      const date = o.orderDate || stamp.date;
      const time = o.orderTime || stamp.time;
      let serial = o.dailySerial || Number(o.orderCode.slice(-3)) || 0;
      const key = `${o.restaurantId}:${date}`;
      const seen = seenSerial.get(key) ?? new Set<number>();
      if (seen.has(serial)) {
        serial = Math.max(...seen) + 1;
      }
      seen.add(serial);
      seenSerial.set(key, seen);
      const parcel = o.orderType !== "dine_in";
      const [rest] = await db.select().from(schema.restaurants)
        .where(eq(schema.restaurants.id, o.restaurantId)).limit(1);
      let code = o.orderCode;
      if (!code || serial !== (o.dailySerial || Number(o.orderCode.slice(-3)) || 0)) {
        code = orderCodeBase(o.tableNo, o.createdAt, parcel, serial, rest?.floorMode ?? "simple");
        if (o.orderType === "delivery") code = `D-${code.slice(2)}`;
      }
      if (code !== o.orderCode || date !== o.orderDate || time !== o.orderTime || serial !== o.dailySerial) {
        await db.update(schema.orders)
          .set({ orderCode: code, orderDate: date, orderTime: time, dailySerial: serial })
          .where(eq(schema.orders.id, o.id));
      }
    }
    // Referral codes + demo offer/stock for tenants created before they existed.
    const allTenants = await db.select().from(schema.restaurants);
    for (const t of allTenants) {
      if (!t.referralCode) {
        await db.update(schema.restaurants).set({
          referralCode: `REF-${t.slug.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10)}`,
        }).where(eq(schema.restaurants.id, t.id));
      }
    }
    const firstTenant = allTenants[0];
    if (firstTenant && !firstTenant.wifiSsid) {
      await db.update(schema.restaurants).set({
        wifiSsid: `${firstTenant.name} WiFi`,
        ownerGroup: firstTenant.ownerGroup || firstTenant.phone.replace(/[^0-9]/g, ""),
      }).where(eq(schema.restaurants.id, firstTenant.id));
    }
    // Per-table QR secret for every tenant (demo tenants stay open by slug;
    // the secret still signs their QR tokens for the decode test).
    for (const t of allTenants) {
      if (!t.qrSecret) {
        await db.update(schema.restaurants).set({ qrSecret: randomSecret() })
          .where(eq(schema.restaurants.id, t.id));
      }
    }
    // Demo tenants created before Drinks/categories/variants existed:
    // backfill only what is missing, never overwrite manager edits.
    for (const t of allTenants.filter((x) => DEMO_SLUGS.has(x.slug))) {
      const items = await db.select().from(schema.menuItems)
        .where(eq(schema.menuItems.restaurantId, t.id));
      if (!items.some((m) => m.category === "Drinks")) {
        const drinks = SEED_MENU.filter((m) => m.category === "Drinks");
        await db.insert(schema.menuItems).values(
          seedMenuRows(t.id, drinks).map((row, i) => ({ ...row, sort: items.length + i })),
        );
      }
      for (const seed of SEED_MENU) {
        const row = items.find((m) => m.name === seed.name);
        if (!row) continue;
        const patch: Partial<typeof schema.menuItems.$inferSelect> = {};
        if (seed.variants && (row.variantsJson === "[]" || !row.variantsJson)) patch.variantsJson = JSON.stringify(seed.variants);
        if (seed.addons && (row.addonsJson === "[]" || !row.addonsJson)) patch.addonsJson = JSON.stringify(seed.addons);
        if (seed.spiceLevel && row.spiceLevel === "none") patch.spiceLevel = seed.spiceLevel;
        if (seed.allergyTags && !row.allergyTags) patch.allergyTags = seed.allergyTags;
        if (Object.keys(patch).length > 0) {
          await db.update(schema.menuItems).set(patch).where(eq(schema.menuItems.id, row.id));
        }
      }
      await ensureCategories(ctx, t.id);
    }
    // Rooftop 71 is the multi-floor demo: Ground 6 + 1st floor 10 (T107 =
    // 1st floor table 7) + Rooftop 14. Convert once from the old simple
    // layout; printed-QR aliases keep old table numbers resolving.
    const rooftop = allTenants.find((t) => t.slug === "rooftop-71");
    if (rooftop && rooftop.floorMode === "multi") {
      try {
        const alias = JSON.parse(rooftop.tableAliasJson) as Record<string, number>;
        let changed = false;
        for (let i = 1; i <= 6; i++) {
          if (alias[String(i)] === 100 + i) { delete alias[String(i)]; changed = true; }
        }
        if (changed) {
          await db.update(schema.restaurants)
            .set({ tableAliasJson: JSON.stringify(alias) })
            .where(eq(schema.restaurants.id, rooftop.id));
        }
      } catch { /* keep existing alias map */ }
    }
    if (rooftop && rooftop.floorMode !== "multi") {
      const floors = [
        { floor: 0, label: "Ground Floor", tables: 6 },
        { floor: 1, label: "1st Floor", tables: 10 },
        { floor: 2, label: "Rooftop", tables: 14 },
      ];
      const alias: Record<string, number> = {};
      // Ground tables keep numbers 1-6; old simple 7-10 move to 1st floor.
      for (let i = 7; i <= 10; i++) alias[String(i)] = 100 + i;
      await db.update(schema.restaurants).set({
        floorMode: "multi", floorsJson: JSON.stringify(floors),
        tableCount: 30, tableAliasJson: JSON.stringify(alias),
      }).where(eq(schema.restaurants.id, rooftop.id));
      await db.delete(schema.restaurantTables)
        .where(eq(schema.restaurantTables.restaurantId, rooftop.id));
      await db.insert(schema.restaurantTables).values(
        floors.flatMap((f) => Array.from({ length: f.tables }, (_, i) => ({
          restaurantId: rooftop.id, tableNo: f.floor * 100 + i + 1,
          label: `Table T${f.floor}${String(i + 1).padStart(2, "0")}`,
          seats: 4, zone: f.floor === 2 ? "Rooftop" : "Indoor",
          floorNo: f.floor, floorLabel: f.label,
        }))),
      );
    }
    if (firstTenant) {
      const offerCount = await db.select().from(schema.offers)
        .where(eq(schema.offers.restaurantId, firstTenant.id)).limit(1);
      if (offerCount.length === 0) {
        await db.insert(schema.offers).values([
          { restaurantId: firstTenant.id, title: "10% off above ৳500 — code WELCOME10", code: "WELCOME10", kind: "percent", value: 10, minOrder: 500, autoApply: 0, active: 1 },
          { restaurantId: firstTenant.id, title: "Free dessert value ৳150 above ৳1,000 (auto)", code: "DESSERT", kind: "free_item", value: 150, minOrder: 1000, autoApply: 1, active: 1 },
        ]);
      }
      const stockCount = await db.select().from(schema.stockItems)
        .where(eq(schema.stockItems.restaurantId, firstTenant.id)).limit(1);
      if (stockCount.length === 0) {
        await db.insert(schema.stockItems).values([
          { restaurantId: firstTenant.id, name: "Chicken", qty: 18, unit: "kg", threshold: 10 },
          { restaurantId: firstTenant.id, name: "Beef", qty: 6, unit: "kg", threshold: 8 },
          { restaurantId: firstTenant.id, name: "Rice (polao)", qty: 40, unit: "kg", threshold: 15 },
          { restaurantId: firstTenant.id, name: "Cooking oil", qty: 12, unit: "litre", threshold: 10 },
          { restaurantId: firstTenant.id, name: "Coffee beans", qty: 3, unit: "kg", threshold: 5 },
        ]);
      }
    }
    return;
  }
  // Carry the original single-restaurant settings into tenant #1 if present.
  const [legacy] = await db.select().from(schema.settings).limit(1);
  if (!legacy) {
    await db.insert(schema.settings).values({ id: 1, platformPin: hashSecret("9999") });
  }
  const now = Date.now();
  const [cafe] = await db.insert(schema.restaurants).values({
    id: 1,
    slug: "cafe-agrabad",
    name: legacy?.restaurantName || "Café Agrabad",
    tagline: "Coffee, burgers & Bangla classics",
    ownerName: "Demo Owner",
    phone: "01700-000001", ownerGroup: "01700000001",
    wifiSsid: "Café Agrabad WiFi", qrSecret: randomSecret(),
    address: "Agrabad Access Road",
    area: "Agrabad",
    city: "Chattogram",
    facebookUrl: "",
    openingHours: "Every day 10 AM – 11 PM",
    baseColor: legacy?.baseColor || "#0B3D26",
    tableCount: 10,
    orderBaseUrl: legacy?.orderBaseUrl || "",
    vatRate: legacy?.vatRate ?? 5,
    serviceRate: legacy?.serviceRate ?? 0,
    managerPin: legacy?.managerPin?.startsWith("h1:") ? legacy.managerPin : hashSecret(legacy?.managerPin || "1234"),
    plan: "growth",
    status: "active",
    trialEndsAt: new Date(now - 10 * DAY),
    subscriptionEndsAt: new Date(now + 21 * DAY),
    referralCode: "REF-CAFEAGRABA", setupFee: 5000, setupFeePaid: 1,
  }).returning();
  const menuCount = await db.select().from(schema.menuItems)
    .where(eq(schema.menuItems.restaurantId, 1)).limit(1);
  if (menuCount.length === 0) {
    await db.insert(schema.menuItems).values(seedMenuRows(1, SEED_MENU));
    await ensureCategories(ctx, 1);
    await seedDemoData(ctx, 1);
  }
  void cafe;

  // Two more sample tenants so the platform view shows real variety.
  const samples: Array<{
    name: string; tagline: string; area: string; city: string; color: string;
    plan: Plan; status: "trial" | "active" | "expired"; tables: number;
    trialDays: number; subDays: number; menu: typeof SEED_MENU;
  }> = [
    {
      name: "Dhaba House", tagline: "Tehari & biryani, old-Dhaka style",
      area: "GEC Circle", city: "Chattogram", color: "#6d1f2c",
      plan: "starter", status: "trial", tables: 8, trialDays: 21, subDays: 21,
      menu: SEED_MENU.filter((m) => ["Bangla", "Coffee", "Drinks"].includes(m.category)),
    },
    {
      name: "Rooftop 71", tagline: "Skyline dining & coffee",
      area: "Banani", city: "Dhaka", color: "#1e3a5f",
      plan: "pro", status: "expired", tables: 30, trialDays: -40, subDays: -3,
      menu: [...SEED_MENU.slice(0, 10), ...SEED_MENU.filter((m) => m.category === "Drinks")],
    },
  ];
  for (const [sampleIndex, s] of samples.entries()) {
    const samplePhone = `01700-00000${sampleIndex + 2}`;
    const [row] = await db.insert(schema.restaurants).values({
      slug: await uniqueSlug(ctx, s.name),
      name: s.name, tagline: s.tagline, ownerName: "Demo Owner",
      phone: samplePhone, ownerGroup: samplePhone.replace(/[^0-9]/g, ""),
      wifiSsid: `${s.name} WiFi`, qrSecret: randomSecret(),
      address: s.area, area: s.area, city: s.city,
      openingHours: "Every day 11 AM – 11 PM",
      baseColor: s.color, tableCount: s.tables,
      managerPin: hashSecret("1234"),
      plan: s.plan, status: s.status,
      trialEndsAt: new Date(now + s.trialDays * DAY),
      subscriptionEndsAt: new Date(now + s.subDays * DAY),
      referralCode: `REF-${s.name.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10)}`,
      setupFee: 5000, setupFeePaid: s.status === "expired" ? 1 : 0,
    }).returning();
    if (!row) continue;
    await db.insert(schema.menuItems).values(seedMenuRows(row.id, s.menu));
    await ensureCategories(ctx, row.id);
    if (s.name === "Rooftop 71") {
      const floors = [
        { floor: 0, label: "Ground Floor", tables: 6 },
        { floor: 1, label: "1st Floor", tables: 10 },
        { floor: 2, label: "Rooftop", tables: 14 },
      ];
      await db.update(schema.restaurants).set({
        floorMode: "multi", floorsJson: JSON.stringify(floors),
      }).where(eq(schema.restaurants.id, row.id));
      await db.insert(schema.restaurantTables).values(
        floors.flatMap((f) => Array.from({ length: f.tables }, (_, i) => ({
          restaurantId: row.id, tableNo: f.floor * 100 + i + 1,
          label: `Table T${f.floor}${String(i + 1).padStart(2, "0")}`,
          seats: 4, zone: f.floor === 2 ? "Rooftop" : "Indoor",
          floorNo: f.floor, floorLabel: f.label,
        }))),
      );
    } else {
      await seedTables(ctx, row.id, s.tables);
    }
    // A couple of live orders so each workspace looks alive.
    const menu = await db.select().from(schema.menuItems)
      .where(eq(schema.menuItems.restaurantId, row.id));
    const first = menu[0];
    if (first) {
      const demoTable = s.name === "Rooftop 71" ? 107 : 2;
      const meta = await nextOrderMeta(ctx, row.id, demoTable, new Date(now - 8 * 60000));
      const [order] = await db.insert(schema.orders).values({
        restaurantId: row.id, tableNo: demoTable, status: "cooking", note: "",
        orderCode: meta.code, orderDate: meta.date, orderTime: meta.time, dailySerial: meta.serial,
        total: first.price * 2, prepMinutes: first.prepMinutes,
        createdAt: new Date(now - 8 * 60000), updatedAt: new Date(now - 6 * 60000),
      }).returning();
      if (order) {
        await db.insert(schema.orderItems).values({
          orderId: order.id, name: first.name, price: first.price, qty: 2,
        });
      }
    }
  }
  await db.insert(schema.subscriptionPayments).values([
    { restaurantId: 1, amount: PLANS.growth.price, method: "bKash", months: 1, note: "Standard monthly (demo)", createdAt: new Date(now - 9 * DAY) },
  ]);
}

async function seedTables(ctx: Ctx, restaurantId: number, count: number) {
  const db = ctx.db<typeof schema>();
  const existing = await db.select().from(schema.restaurantTables)
    .where(eq(schema.restaurantTables.restaurantId, restaurantId)).limit(1);
  if (existing.length > 0) return;
  const seatPattern = [2, 4, 4, 6, 4, 2, 8, 4, 6, 4];
  await db.insert(schema.restaurantTables).values(
    Array.from({ length: count }, (_, i) => ({
      restaurantId, tableNo: i + 1, label: `Table T${i + 1}`,
      seats: seatPattern[i % seatPattern.length] ?? 4,
      zone: i % 5 === 4 ? "Family zone" : "Indoor",
    })),
  );
}

// Demo data for a tenant (first run / manager reset). Repository/service
// boundary: every action goes through ctx.db + this schema, so swapping the
// hosted SQLite store for the owner's own MySQL (Laravel + Eloquent) is
// a config/adapter change — table names and module boundaries stay the same.
async function seedDemoData(ctx: Ctx, restaurantId: number) {
  const db = ctx.db<typeof schema>();
  await seedTables(ctx, restaurantId, 10);
  const menu = await db.select().from(schema.menuItems)
    .where(eq(schema.menuItems.restaurantId, restaurantId));
  const byName = (name: string) => menu.find((m) => m.name === name)!;
  const minsAgo = (m: number) => new Date(Date.now() - m * 60000);

  async function demoOrder(
    tableNo: number,
    status: "placed" | "cooking" | "ready" | "served",
    lines: Array<[string, number]>,
    note: string,
    ageMins: number,
    paidMethod = "",
  ) {
    const items = lines.map(([name, qty]) => {
      const m = byName(name);
      return { name: m.name, price: m.price, qty, prepMinutes: m.prepMinutes };
    });
    const total = items.reduce((sum, i) => sum + i.price * i.qty, 0);
    const created = minsAgo(ageMins);
    const meta = await nextOrderMeta(ctx, restaurantId, tableNo, created);
    const [order] = await db.insert(schema.orders).values({
      restaurantId, tableNo, status, note, total,
      orderCode: meta.code, orderDate: meta.date, orderTime: meta.time, dailySerial: meta.serial,
      prepMinutes: Math.max(...items.map((i) => i.prepMinutes)),
      paid: paidMethod ? 1 : 0,
      paymentMethod: paidMethod,
      createdAt: created,
      updatedAt: minsAgo(Math.max(0, ageMins - 2)),
    }).returning();
    await db.insert(schema.orderItems).values(
      items.map((i) => ({ orderId: order!.id, name: i.name, price: i.price, qty: i.qty })),
    );
    return { order: order!, items, total };
  }

  await demoOrder(5, "placed", [["Chicken Biryani", 2], ["Cold Brew Tonic", 1]], "Less spicy please", 3);
  await demoOrder(2, "cooking", [["Smash Beef Burger", 1], ["Cappuccino", 2]], "", 9);
  await demoOrder(7, "ready", [["BBQ Chicken Pizza", 1]], "Extra cheese", 18);
  await demoOrder(3, "served", [["Beef Tehari", 2], ["Fuchka Platter", 1]], "", 35);

  // One live parcel (takeaway) order from the reception QR.
  {
    const m = byName("Chicken Biryani");
    const created = minsAgo(4);
    const parcelMeta = await nextOrderMeta(ctx, restaurantId, 0, created, true);
    const [parcelOrder] = await db.insert(schema.orders).values({
      restaurantId, tableNo: 0, status: "cooking", note: "Extra raita",
      orderCode: parcelMeta.code, orderDate: parcelMeta.date, orderTime: parcelMeta.time, dailySerial: parcelMeta.serial,
      orderType: "parcel", customerName: "Sakib", customerPhone: "01700-000099",
      pickupAt: new Date(Date.now() + 20 * 60000), parcelFee: 20,
      total: m.price * 2 + 20, prepMinutes: m.prepMinutes,
      createdAt: created, updatedAt: minsAgo(2),
    }).returning();
    if (parcelOrder) {
      await db.insert(schema.orderItems).values({
        orderId: parcelOrder.id, name: m.name, price: m.price, qty: 2,
      });
    }
  }

  // Two settled demo bills with invoices; the bKash one went through PortPos
  // (sandbox): fee 2.2% + ৳1, recorded as a successful payment attempt.
  for (const [tableNo, lines, method, age] of [
    [1, [["Morog Polao", 2], ["Iced Latte", 2]] as Array<[string, number]>, "bKash", 95],
    [4, [["Margherita Pizza", 1], ["Basque Cheesecake", 2]] as Array<[string, number]>, "Cash", 150],
  ] as const) {
    const { order, items, total } = await demoOrder(tableNo, "served", [...lines], "", age, method);
    const t = billTotals(total, 5, 0, 0);
    const tendered = method === "Cash" ? Math.ceil(t.total / 100) * 100 : t.total;
    const online = method !== "Cash";
    const feeAmount = online ? Math.round((t.total * 2.2) / 100) + 1 : 0;
    const providerTxnId = online ? `SBX-PP-DEMO${tableNo}` : "";
    const [bill] = await db.insert(schema.bills).values({
      restaurantId, tableNo,
      itemsJson: JSON.stringify(items.map((i) => ({ name: i.name, price: i.price, qty: i.qty }))),
      subtotal: total, vatRate: 5, vatAmount: t.vatAmount,
      serviceRate: 0, serviceAmount: 0, discountPct: 0, discountAmount: 0,
      total: t.total, method, tendered, changeAmount: tendered - t.total,
      provider: online ? "portpos" : "manual", providerTxnId,
      feeAmount, netAmount: t.total - feeAmount,
      orderCodesJson: JSON.stringify([order.orderCode].filter(Boolean)),
      createdAt: minsAgo(age - 40),
    }).returning();
    const d = minsAgo(age - 40);
    const invoiceNo = `INV-${dhakaStamp(d).dateCompact}-${String(bill!.id).padStart(4, "0")}`;
    await db.update(schema.bills).set({ invoiceNo }).where(eq(schema.bills.id, bill!.id));
    await db.update(schema.orders).set({ billId: bill!.id }).where(eq(schema.orders.id, order.id));
    if (online) {
      await db.insert(schema.paymentAttempts).values({
        restaurantId, tableNo, invoiceNo, amount: t.total, provider: "portpos",
        status: "success", providerTxnId, method: "bkash",
        feeAmount, netAmount: t.total - feeAmount, billId: bill!.id, mode: "sandbox",
        createdAt: minsAgo(age - 41), updatedAt: minsAgo(age - 40),
      });
    }
  }
  // One failed sandbox attempt, so failures are visibly recorded too.
  await db.insert(schema.paymentAttempts).values({
    restaurantId, tableNo: 5, invoiceNo: "INV-DEMO-PP0000", amount: 1008,
    provider: "portpos", status: "failed", providerTxnId: "SBX-PP-DEMOFAIL",
    method: "nagad", mode: "sandbox",
    failureReason: "Customer cancelled at checkout (demo)",
    createdAt: minsAgo(12), updatedAt: minsAgo(12),
  });

  await db.insert(schema.waiterCalls).values([
    { restaurantId, tableNo: 6, status: "waiting", createdAt: minsAgo(2) },
  ]);

  const tomorrow = new Date(Date.now() + DAY);
  const p2 = (n: number) => String(n).padStart(2, "0");
  const tomorrowKey = `${tomorrow.getFullYear()}-${p2(tomorrow.getMonth() + 1)}-${p2(tomorrow.getDate())}`;
  await db.insert(schema.bookings).values([
    {
      restaurantId, bookingCode: `BK-${tomorrowKey.replaceAll("-", "")}-1900`,
      customerName: "Farhana", customerPhone: "01700-000077",
      bookingDate: tomorrowKey, bookingTime: "19:00", guests: 6,
      occasion: "Family dinner", preferredTable: 7, status: "pending",
      createdAt: minsAgo(30), updatedAt: minsAgo(30),
    },
    {
      restaurantId, bookingCode: `BK-${tomorrowKey.replaceAll("-", "")}-1300`,
      customerName: "Imran", customerPhone: "01700-000078",
      bookingDate: tomorrowKey, bookingTime: "13:00", guests: 2,
      occasion: "", preferredTable: null, status: "confirmed",
      createdAt: minsAgo(180), updatedAt: minsAgo(150),
    },
  ]);

  const thisMonth = dateKey(new Date()).slice(0, 7);
  await db.insert(schema.expenses).values([
    {
      restaurantId, expenseDate: `${thisMonth}-01`, category: "Shop rent",
      amount: 45000, note: "Monthly shop rent", paid: 1,
      dueDate: `${thisMonth}-05`, recurring: 1, createdAt: minsAgo(60 * 24),
    },
    {
      restaurantId, expenseDate: dateKey(new Date()), category: "Raw materials",
      amount: 12500, note: "Weekly bazaar", supplier: "Karwan Bazar supplier",
      item: "Chicken", qty: 50, unit: "kg", unitPrice: 250, paid: 1,
      createdAt: minsAgo(300),
    },
    {
      restaurantId, expenseDate: dateKey(new Date()), category: "Electricity",
      amount: 6800, note: "DPDC bill", paid: 0,
      dueDate: dateKey(new Date(Date.now() + 3 * DAY)), recurring: 1,
      createdAt: minsAgo(240),
    },
  ]);

  await db.insert(schema.gameScores).values([
    { restaurantId, tableNo: 2, playerName: "Rahim", game: "quiz", score: 545, createdAt: minsAgo(50) },
    { restaurantId, tableNo: 7, playerName: "Nusrat", game: "quiz", score: 512, createdAt: minsAgo(42) },
    { restaurantId, tableNo: 5, playerName: "Tanvir", game: "quiz", score: 438, createdAt: minsAgo(25) },
    { restaurantId, tableNo: 3, playerName: "Arif", game: "quiz", score: 390, createdAt: minsAgo(70) },
    { restaurantId, tableNo: 2, playerName: "Rahim", game: "tap", score: 61, createdAt: minsAgo(48) },
    { restaurantId, tableNo: 2, playerName: "Sakib", game: "tap", score: 54, createdAt: minsAgo(47) },
    { restaurantId, tableNo: 5, playerName: "Tanvir", game: "memory", score: 760, createdAt: minsAgo(20) },
  ]);
}

async function getRestaurant(ctx: Ctx, restaurantId: number) {
  await ensureSeed(ctx);
  const db = ctx.db<typeof schema>();
  const [row] = await db.select().from(schema.restaurants)
    .where(eq(schema.restaurants.id, restaurantId)).limit(1);
  if (!row) throw new Error("Restaurant not found.");
  return row;
}

// PINs and reset codes are stored only as hashes (salted, iterated).
// Production Laravel build should use Hash::make (bcrypt/argon2); this hosted demo uses a
// salted iterated hash so plaintext PINs never sit in the database.
function hashSecret(secret: string): string {
  let h1 = 0xdeadbeef ^ 0x9e3779b9;
  let h2 = 0x41c6ce57 ^ 0x85ebca6b;
  const input = `rqo-salt-v1:${secret}`;
  for (let round = 0; round < 64; round++) {
    for (let i = 0; i < input.length; i++) {
      const ch = input.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  }
  return `h1:${(h2 >>> 0).toString(16).padStart(8, "0")}${(h1 >>> 0).toString(16).padStart(8, "0")}`;
}
function secretMatches(stored: string, secret: string): boolean {
  if (!stored) return false;
  return stored.startsWith("h1:") ? stored === hashSecret(secret) : stored === secret;
}

// Per-table QR secret token: printed QR encodes ?r=<slug>&table=<n>&k=<token>.
// Token is derived from the tenant secret (never sent to any frontend except
// the manager's own QR sheet), so guessing another table's token is infeasible.
function tableToken(r: RestaurantRow, tableNo: number): string {
  return hashSecret(`${r.qrSecret}:${r.id}:${tableNo}`).slice(3, 19);
}
function tokenValid(r: RestaurantRow, tableNo: number, token: string): boolean {
  if (DEMO_SLUGS.has(r.slug)) return true; // open demo workspaces
  if (!r.qrSecret) return true; // legacy tenant pre-token; secret backfilled on seed
  return token.length > 0 && token === tableToken(r, tableNo);
}
function assertTableToken(r: RestaurantRow, tableNo: number, token: string) {
  if (!tokenValid(r, tableNo, token)) {
    throw new Error("Please scan the QR code on your table to order — this link is missing its table code.");
  }
}

// Only the manager (per restaurant) and the platform owner log in.
// Customer and chef/kitchen screens are no-login by design.
async function requirePin(ctx: Ctx, restaurantId: number, role: "manager", pin: string) {
  const r = await getRestaurant(ctx, restaurantId);
  const db = ctx.db<typeof schema>();
  if (r.pinLockedUntil > Date.now()) {
    throw new Error("Too many wrong PIN attempts. Staff sign-in is locked for a few minutes.");
  }
  void role;
  const ok = secretMatches(r.managerPin, pin);
  if (!ok) {
    const fails = r.pinFailCount + 1;
    await db.update(schema.restaurants).set({
      pinFailCount: fails >= 5 ? 0 : fails,
      pinLockedUntil: fails >= 5 ? Date.now() + 5 * 60 * 1000 : 0,
    }).where(eq(schema.restaurants.id, restaurantId));
    throw new Error(fails >= 5
      ? "Too many wrong PIN attempts. Staff sign-in is locked for 5 minutes."
      : "Wrong PIN. Please try again.");
  }
  const upgrades: Partial<RestaurantRow> = {};
  if (r.pinFailCount > 0) { upgrades.pinFailCount = 0; upgrades.pinLockedUntil = 0; }
  if (!r.managerPin.startsWith("h1:") && secretMatches(r.managerPin, pin)) {
    upgrades.managerPin = hashSecret(pin);
  }
  if (Object.keys(upgrades).length > 0) {
    await db.update(schema.restaurants).set(upgrades)
      .where(eq(schema.restaurants.id, restaurantId));
  }
  return r;
}

async function requirePlatformPin(ctx: Ctx, pin: string) {
  await ensureSeed(ctx);
  const db = ctx.db<typeof schema>();
  const [s] = await db.select().from(schema.settings).limit(1);
  if (s && s.pinLockedUntil > Date.now()) {
    throw new Error("Too many wrong PIN attempts. Owner sign-in is locked for a few minutes.");
  }
  const expected = s?.platformPin || "9999";
  if (!secretMatches(expected, pin)) {
    if (s) {
      const fails = s.pinFailCount + 1;
      await db.update(schema.settings).set({
        pinFailCount: fails >= 5 ? 0 : fails,
        pinLockedUntil: fails >= 5 ? Date.now() + 5 * 60 * 1000 : 0,
      }).where(eq(schema.settings.id, s.id));
      if (fails >= 5) throw new Error("Too many wrong PIN attempts. Owner sign-in is locked for 5 minutes.");
    }
    throw new Error("Wrong platform PIN.");
  }
  if (s && s.pinFailCount > 0) {
    await db.update(schema.settings).set({ pinFailCount: 0, pinLockedUntil: 0 })
      .where(eq(schema.settings.id, s.id));
  }
  if (s && !expected.startsWith("h1:")) {
    await db.update(schema.settings).set({ platformPin: hashSecret(pin) })
      .where(eq(schema.settings.id, s.id));
  }
}

const menuItemSchema = z.object({
  id: z.number(), name: z.string(), category: z.string(), description: z.string(),
  price: z.number(), rating: z.number(), prepMinutes: z.number(), available: z.boolean(),
  spiceLevel: z.enum(["none", "mild", "medium", "hot"]), allergyTags: z.string(),
  variants: z.array(z.object({ name: z.string(), priceDelta: z.number() })),
  addons: z.array(z.object({ name: z.string(), price: z.number() })),
  // "" when the manager has not uploaded a photo — client shows no image then.
  imageUrl: z.string(),
});
const orderSchema = z.object({
  id: z.number(), orderCode: z.string(), tableNo: z.number(),
  status: z.enum(["placed", "cooking", "ready", "served", "cancelled"]),
  note: z.string(), total: z.number(), paymentMethod: z.string(), paid: z.boolean(), billRequested: z.boolean(), cashPending: z.boolean(), prepMinutes: z.number(), extraMinutes: z.number(),
  orderType: z.enum(["dine_in", "parcel", "delivery"]), platform: z.string(),
  externalRef: z.string(), commissionPct: z.number(), customerName: z.string(),
  customerPhone: z.string(), pickupAt: z.string().nullable(), parcelFee: z.number(),
  createdAt: z.string(),
  items: z.array(z.object({ name: z.string(), price: z.number(), qty: z.number(), modifierLabel: z.string() })),
});
const dayHoursSchema = z.object({
  open: z.string(), close: z.string(), closed: z.boolean(),
});
const brandSchema = z.object({
  restaurantName: z.string(), location: z.string(), baseColor: z.string(),
  tagline: z.string(), logoUrl: z.string(), phone: z.string(),
  facebookUrl: z.string(), openingHours: z.string(), slug: z.string(),
  address: z.string(), area: z.string(), city: z.string(),
  hours: z.record(z.string(), dayHoursSchema),
  specialClosedDates: z.array(z.string()),
  allowPreorder: z.boolean(),
  gamesEnabled: z.boolean(), readingEnabled: z.boolean(), reviewsEnabled: z.boolean(),
  wifiSsid: z.string(),
  charityEnabled: z.boolean(), charityFundName: z.string(), charityMessage: z.string(), receiptWidth: z.number(), receiptFont: z.string(),
  floorMode: z.enum(["simple", "multi"]),
  floors: z.array(z.object({ floor: z.number(), label: z.string(), tables: z.number() })),
  openNow: z.boolean(), closesAt: z.string(), nextOpeningAt: z.string(),
});
const tenantSchema = z.object({
  id: z.number(), slug: z.string(), name: z.string(),
  plan: z.enum(["starter", "growth", "pro"]),
  status: z.enum(["trial", "active", "expired", "suspended"]),
  tableCount: z.number(), maxTables: z.number(), planPrice: z.number(),
  trialEndsAt: z.string(), subscriptionEndsAt: z.string(),
  billing: billingSchema,
  features: z.object({
    games: z.boolean(), portpos: z.boolean(), crossTable: z.boolean(), reports: z.boolean(),
  }),
});
const suggestionSchema = z.object({
  id: z.number(), restaurantId: z.number(), restaurantName: z.string(),
  category: z.enum(["restaurant", "platform"]),
  rating: z.number(), message: z.string(), contact: z.string(),
  status: z.enum(["new", "seen", "resolved"]),
  createdAt: z.string(), resolvedAt: z.string().nullable(),
});
type SuggestionRow = typeof schema.suggestions.$inferSelect;
function suggestionOut(x: SuggestionRow, restaurantName = "") {
  return {
    id: x.id, restaurantId: x.restaurantId, restaurantName,
    category: x.category, rating: x.rating, message: x.message,
    contact: x.contact, status: x.status,
    createdAt: x.createdAt.toISOString(),
    resolvedAt: x.resolvedAt ? x.resolvedAt.toISOString() : null,
  };
}
const waiterCallSchema = z.object({
  id: z.number(), tableNo: z.number(), createdAt: z.string(),
  status: z.enum(["waiting", "acknowledged", "done"]),
  reason: z.enum(["", "water", "bill", "problem", "other"]),
  note: z.string(), callCount: z.number(), lastCallAt: z.string(),
  acknowledgedAt: z.string().nullable(), resolvedAt: z.string().nullable(),
});
type WaiterCallRow = typeof schema.waiterCalls.$inferSelect;
function waiterCallOut(c: WaiterCallRow) {
  return {
    id: c.id, tableNo: c.tableNo, createdAt: c.createdAt.toISOString(),
    status: c.status, reason: c.reason, note: c.note, callCount: c.callCount,
    lastCallAt: (c.lastCallAt.getTime() > 0 ? c.lastCallAt : c.createdAt).toISOString(),
    acknowledgedAt: c.acknowledgedAt ? c.acknowledgedAt.toISOString() : null,
    resolvedAt: c.resolvedAt ? c.resolvedAt.toISOString() : null,
  };
}
const broadcastSchema = z.object({
  id: z.number(), title: z.string(), body: z.string(), createdAt: z.string(),
});
async function recentBroadcasts(ctx: Ctx) {
  const db = ctx.db<typeof schema>();
  const rows = await db.select().from(schema.broadcasts)
    .orderBy(desc(schema.broadcasts.id)).limit(5).catch(() => []);
  return rows.map((b) => ({
    id: b.id, title: b.title, body: b.body, createdAt: b.createdAt.toISOString(),
  }));
}
const billSchema = z.object({
  id: z.number(), invoiceNo: z.string(), tableNo: z.number(),
  items: z.array(z.object({ name: z.string(), price: z.number(), qty: z.number(), modifierLabel: z.string() })),
  subtotal: z.number(), vatRate: z.number(), vatAmount: z.number(),
  serviceRate: z.number(), serviceAmount: z.number(),
  discountPct: z.number(), discountAmount: z.number(), couponCode: z.string(),
  total: z.number(), method: z.string(), tendered: z.number(),
  changeAmount: z.number(), createdAt: z.string(),
  provider: z.string(), providerTxnId: z.string(),
  feeAmount: z.number(), netAmount: z.number(),
  orderCodes: z.array(z.string()), tipAmount: z.number(), charityAmount: z.number(),
});
const billingRatesSchema = z.object({
  vatRate: z.number(), serviceRate: z.number(), parcelFee: z.number(),
});
const portposStatusSchema = z.enum(["not_connected", "sandbox", "live"]);
const paymentAttemptSchema = z.object({
  id: z.number(), tableNo: z.number(), invoiceNo: z.string(), amount: z.number(),
  provider: z.string(),
  status: z.enum(["pending", "success", "failed", "cancelled"]),
  providerTxnId: z.string(), method: z.string(),
  feeAmount: z.number(), netAmount: z.number(),
  mode: z.enum(["sandbox", "live"]), failureReason: z.string(), createdAt: z.string(),
});

function billTotals(subtotal: number, vatRate: number, serviceRate: number, discountPct: number) {
  const vatAmount = Math.round((subtotal * vatRate) / 100);
  const serviceAmount = Math.round((subtotal * serviceRate) / 100);
  const discountAmount = Math.round((subtotal * discountPct) / 100);
  return { vatAmount, serviceAmount, discountAmount, total: subtotal + vatAmount + serviceAmount - discountAmount };
}
function billOut(b: typeof schema.bills.$inferSelect) {
  let rawItems: Array<{ name: string; price: number; qty: number; modifierLabel?: string }> = [];
  try { rawItems = JSON.parse(b.itemsJson) as typeof rawItems; } catch { rawItems = []; }
  const items = rawItems.map((i) => ({ name: i.name, price: i.price, qty: i.qty, modifierLabel: i.modifierLabel ?? "" }));
  let orderCodes: string[] = [];
  try { orderCodes = JSON.parse(b.orderCodesJson) as string[]; } catch { orderCodes = []; }
  return {
    id: b.id, invoiceNo: b.invoiceNo, tableNo: b.tableNo, items,
    subtotal: b.subtotal, vatRate: b.vatRate, vatAmount: b.vatAmount,
    serviceRate: b.serviceRate, serviceAmount: b.serviceAmount,
    discountPct: b.discountPct, discountAmount: b.discountAmount, couponCode: b.couponCode,
    total: b.total, method: b.method, tendered: b.tendered,
    changeAmount: b.changeAmount, createdAt: b.createdAt.toISOString(),
    provider: b.provider, providerTxnId: b.providerTxnId, feeAmount: b.feeAmount,
    netAmount: b.netAmount > 0 ? b.netAmount : b.total - b.feeAmount,
    orderCodes, tipAmount: b.tipAmount, charityAmount: b.charityAmount,
  };
}
async function brandOut(ctx: Ctx, r: RestaurantRow) {
  let logoUrl = "";
  if (r.logoBlobKey) {
    try { logoUrl = await ctx.blobs.getUrl(r.logoBlobKey); } catch { logoUrl = ""; }
  }
  const location = [r.area, r.city].filter(Boolean).join(", ") || r.address;
  const status = openStatus(r);
  return {
    restaurantName: r.name, location, baseColor: r.baseColor, tagline: r.tagline,
    logoUrl, phone: r.phone, facebookUrl: r.facebookUrl,
    openingHours: r.openingHours, slug: r.slug,
    address: r.address, area: r.area, city: r.city,
    hours: parseHours(r),
    specialClosedDates: specialClosedDates(r),
    allowPreorder: r.allowPreorder === 1,
    gamesEnabled: r.gamesEnabled === 1, readingEnabled: r.readingEnabled === 1, reviewsEnabled: r.reviewsEnabled === 1,
    charityEnabled: r.charityEnabled === 1, charityFundName: r.charityFundName, charityMessage: r.charityMessage, receiptWidth: [58, 76, 80, 110, 210].includes(r.receiptWidth) ? r.receiptWidth : 80, receiptFont: r.receiptFont,
    wifiSsid: r.wifiSsid,
    floorMode: r.floorMode, floors: parseFloors(r),
    openNow: status.open, closesAt: status.closesAt,
    nextOpeningAt: status.nextOpeningAt,
  };
}
function tenantOut(r: RestaurantRow) {
  const plan = planOf(r);
  return {
    id: r.id, slug: r.slug, name: r.name, plan: r.plan, status: effectiveStatus(r),
    tableCount: Math.min(r.tableCount, plan.maxTables), maxTables: plan.maxTables,
    planPrice: plan.price,
    trialEndsAt: r.trialEndsAt.toISOString(),
    subscriptionEndsAt: r.subscriptionEndsAt.toISOString(),
    billing: billingOf(r),
    features: {
      games: true, portpos: plan.portpos,
      crossTable: plan.crossTable, reports: plan.reports,
    },
  };
}

type ModifierOption = { name: string; priceDelta?: number; price?: number };
function parseModifiers(json: string): ModifierOption[] {
  try {
    const v = JSON.parse(json) as unknown;
    if (!Array.isArray(v)) return [];
    return v.filter((x): x is ModifierOption =>
      !!x && typeof x === "object" && typeof (x as ModifierOption).name === "string");
  } catch { return []; }
}
async function menuOut(ctx: Ctx, m: typeof schema.menuItems.$inferSelect) {
  let imageUrl = "";
  if (m.imageBlobKey) {
    try { imageUrl = await ctx.blobs.getUrl(m.imageBlobKey); } catch { imageUrl = ""; }
  }
  return {
    id: m.id, name: m.name, category: m.category, description: m.description,
    price: m.price, rating: m.rating, prepMinutes: m.prepMinutes,
    available: m.available === 1, spiceLevel: m.spiceLevel, allergyTags: m.allergyTags,
    variants: parseModifiers(m.variantsJson).map((v) => ({ name: v.name, priceDelta: v.priceDelta ?? 0 })),
    addons: parseModifiers(m.addonsJson).map((v) => ({ name: v.name, price: v.price ?? 0 })),
    imageUrl,
  };
}
async function menuListOut(ctx: Ctx, rows: Array<typeof schema.menuItems.$inferSelect>) {
  return Promise.all(rows.map((m) => menuOut(ctx, m)));
}
const menuCategorySchema = z.object({
  id: z.number(), name: z.string(), sort: z.number(), itemCount: z.number(),
});
// Manager-defined categories. Existing tenants (created before this table)
// get their current item categories backfilled once, in menu order; a brand
// new tenant with no items starts from the default set the manager can edit.
async function ensureCategories(ctx: Ctx, restaurantId: number) {
  const db = ctx.db<typeof schema>();
  let rows = await db.select().from(schema.menuCategories)
    .where(eq(schema.menuCategories.restaurantId, restaurantId))
    .orderBy(asc(schema.menuCategories.sort), asc(schema.menuCategories.id));
  if (rows.length === 0) {
    const items = await db.select().from(schema.menuItems)
      .where(eq(schema.menuItems.restaurantId, restaurantId))
      .orderBy(asc(schema.menuItems.sort), asc(schema.menuItems.id));
    const names: string[] = [];
    for (const m of items) if (m.category && !names.includes(m.category)) names.push(m.category);
    const seed = names.length > 0 ? names : [...DEFAULT_CATEGORIES];
    await db.insert(schema.menuCategories).values(
      seed.map((name, i) => ({ restaurantId, name, sort: i })),
    );
    rows = await db.select().from(schema.menuCategories)
      .where(eq(schema.menuCategories.restaurantId, restaurantId))
      .orderBy(asc(schema.menuCategories.sort), asc(schema.menuCategories.id));
  }
  return rows;
}
async function categoriesOut(ctx: Ctx, restaurantId: number) {
  const rows = await ensureCategories(ctx, restaurantId);
  const db = ctx.db<typeof schema>();
  const items = await db.select().from(schema.menuItems)
    .where(eq(schema.menuItems.restaurantId, restaurantId));
  return rows.map((c) => ({
    id: c.id, name: c.name, sort: c.sort,
    itemCount: items.filter((m) => m.category === c.name).length,
  }));
}
// Saving an item/bulk row with a new category name creates that category.
async function ensureCategoryName(ctx: Ctx, restaurantId: number, name: string) {
  const rows = await ensureCategories(ctx, restaurantId);
  if (rows.some((c) => c.name.toLowerCase() === name.toLowerCase())) {
    return rows.find((c) => c.name.toLowerCase() === name.toLowerCase())!.name;
  }
  const db = ctx.db<typeof schema>();
  await db.insert(schema.menuCategories).values({
    restaurantId, name, sort: rows.length,
  });
  return name;
}
// Auto stock deduction from recipes when an order is served/picked up.
async function deductStockForOrder(ctx: Ctx, order: OrderRow) {
  const db = ctx.db<typeof schema>();
  const items = await db.select().from(schema.orderItems)
    .where(eq(schema.orderItems.orderId, order.id));
  const menu = await db.select().from(schema.menuItems)
    .where(eq(schema.menuItems.restaurantId, order.restaurantId));
  const recipeRows = await db.select().from(schema.recipes)
    .where(eq(schema.recipes.restaurantId, order.restaurantId));
  if (recipeRows.length === 0) return;
  for (const item of items) {
    const m = menu.find((x) => x.name === item.name);
    if (!m) continue;
    for (const rec of recipeRows.filter((x) => x.menuItemId === m.id)) {
      const [stock] = await db.select().from(schema.stockItems)
        .where(eq(schema.stockItems.id, rec.stockItemId)).limit(1);
      if (!stock) continue;
      await db.update(schema.stockItems)
        .set({ qty: Math.max(0, stock.qty - rec.qty * item.qty), updatedAt: new Date() })
        .where(eq(schema.stockItems.id, stock.id));
    }
  }
}

type OrderRow = typeof schema.orders.$inferSelect;
async function withItems(ctx: Ctx, rows: OrderRow[]) {
  if (rows.length === 0) return [];
  const db = ctx.db<typeof schema>();
  const items = await db.select().from(schema.orderItems)
    .where(inArray(schema.orderItems.orderId, rows.map((r) => r.id)))
    .orderBy(asc(schema.orderItems.id));
  return rows.map((r) => ({
    id: r.id, orderCode: r.orderCode || `#${r.id}`, tableNo: r.tableNo, status: r.status, note: r.note, total: r.total,
    paymentMethod: r.paymentMethod, paid: r.paid === 1, billRequested: r.billRequested === 1, cashPending: r.cashPending === 1, prepMinutes: r.prepMinutes, extraMinutes: r.extraMinutes,
    orderType: r.orderType, platform: r.platform, externalRef: r.externalRef,
    commissionPct: r.commissionPct, customerName: r.customerName,
    customerPhone: r.customerPhone,
    pickupAt: r.pickupAt ? r.pickupAt.toISOString() : null,
    parcelFee: r.parcelFee,
    createdAt: r.createdAt.toISOString(),
    items: items.filter((i) => i.orderId === r.id)
      .map((i) => ({ name: i.name, price: i.price, qty: i.qty, modifierLabel: i.modifierLabel })),
  }));
}

const okResponse = z.object({ ok: z.literal(true) });
const gameScoreSchema = z.object({
  id: z.number(), tableNo: z.number(), playerName: z.string(),
  game: z.enum(["memory", "tap", "quiz", "ludo", "chess", "ttt"]), score: z.number(), createdAt: z.string(),
});
const tableRankSchema = z.object({
  tableNo: z.number(), bestScore: z.number(), plays: z.number(), topPlayer: z.string(),
});

async function tableLeaderboard(ctx: Ctx, restaurantId: number, game: "quiz" | "ttt" = "quiz") {
  const db = ctx.db<typeof schema>();
  const rows = await db.select().from(schema.gameScores)
    .where(and(eq(schema.gameScores.restaurantId, restaurantId), eq(schema.gameScores.game, game)))
    .orderBy(desc(schema.gameScores.score)).limit(200);
  const byTable = new Map<number, { tableNo: number; bestScore: number; plays: number; topPlayer: string }>();
  for (const r of rows) {
    const cur = byTable.get(r.tableNo);
    if (!cur) byTable.set(r.tableNo, { tableNo: r.tableNo, bestScore: r.score, plays: 1, topPlayer: r.playerName });
    else cur.plays += 1;
  }
  return [...byTable.values()].sort((a, b) => b.bestScore - a.bestScore);
}

/* ---------------- PortPos payment module ----------------
   PortPos (formerly PortWallet, by Portonics Limited) is a Bangladesh Bank
   licensed PSO and PCI DSS Level 1 gateway: card 2.5% + ৳1, bKash/Nagad/net
   banking 2.2% + ৳1, no setup or monthly fee. In production (Laravel API + MySQL) this module creates a PortPos invoice from the backend with the
   merchant keys held in env vars, redirects the customer to PortPos's hosted
   checkout, and only marks a bill paid after verifying PortPos's callback /
   IPN server-side. Here the same flow runs as a labelled sandbox simulation:
   intent → hosted-checkout simulation → server-side verification. Keys are
   stored server-side only and never returned to any frontend. */
type PortPosMethod = "card" | "bkash" | "nagad" | "netbanking";
const PORTPOS_METHOD_LABEL: Record<PortPosMethod, string> = {
  card: "Card", bkash: "bKash", nagad: "Nagad", netbanking: "Net banking",
};
function portposStatus(r: RestaurantRow): "not_connected" | "sandbox" | "live" {
  if (r.portposMode === "sandbox") return "sandbox";
  return r.portposMerchantKey && r.portposAppKey ? "live" : "not_connected";
}
function maskKey(key: string) {
  return key ? `••••${key.slice(-4)}` : "";
}
function portposFee(r: RestaurantRow, method: PortPosMethod, amount: number) {
  const rate = method === "card" ? r.portposCardFeeRate : r.portposMfsFeeRate;
  return Math.round((amount * rate) / 100) + r.portposFixedFee;
}
function randomToken() {
  const bytes = new Uint8Array(24);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function hashToken(token: string) {
  try {
    const buf = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
  } catch {
    let h = 0x811c9dc5;
    for (let i = 0; i < token.length; i++) { h ^= token.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return `fnv-${(h >>> 0).toString(16)}-${token.length}`;
  }
}

async function unpaidOrders(ctx: Ctx, restaurantId: number, tableNo: number, customerPhone = "") {
  const db = ctx.db<typeof schema>();
  const rows = await db.select().from(schema.orders)
    .where(and(eq(schema.orders.restaurantId, restaurantId), eq(schema.orders.tableNo, tableNo)));
  return rows.filter((r) =>
    r.paid === 0 && r.status !== "cancelled"
    && (tableNo !== 0 || !customerPhone || r.customerPhone === customerPhone));
}

const offerSchema = z.object({
  id: z.number(), title: z.string(), code: z.string(),
  kind: z.enum(["percent", "flat", "free_item"]), value: z.number(),
  minOrder: z.number(), validFrom: z.string(), validTo: z.string(),
  autoApply: z.boolean(), active: z.boolean(), usageCount: z.number(),
});
function offerOut(o: typeof schema.offers.$inferSelect) {
  return {
    id: o.id, title: o.title, code: o.code, kind: o.kind, value: o.value,
    minOrder: o.minOrder, validFrom: o.validFrom, validTo: o.validTo,
    autoApply: o.autoApply === 1, active: o.active === 1, usageCount: o.usageCount,
  };
}
function offerDiscount(o: typeof schema.offers.$inferSelect, subtotal: number): number {
  if (o.kind === "percent") return Math.round((subtotal * Math.min(100, o.value)) / 100);
  return Math.min(subtotal, o.value);
}
async function resolveCoupon(ctx: Ctx, r: RestaurantRow, code: string, subtotal: number) {
  if (!planOf(r).games && code.trim()) {
    throw new Error("Offers/coupons are on the Standard and Premium plans.");
  }
  if (!planOf(r).games) return null;
  const db = ctx.db<typeof schema>();
  const rows = await db.select().from(schema.offers)
    .where(and(eq(schema.offers.restaurantId, r.id), eq(schema.offers.active, 1)));
  const today = new Date().toISOString().slice(0, 10);
  const valid = rows.filter((o) =>
    (!o.validFrom || o.validFrom <= today) && (!o.validTo || o.validTo >= today)
    && subtotal >= o.minOrder);
  if (code.trim()) {
    const found = valid.find((o) => o.code.toUpperCase() === code.trim().toUpperCase());
    if (!found) throw new Error("This coupon code is not valid for this bill (check code, minimum order and validity dates).");
    return { offer: found, discount: offerDiscount(found, subtotal) };
  }
  const auto = valid.filter((o) => o.autoApply === 1)
    .sort((a, b) => offerDiscount(b, subtotal) - offerDiscount(a, subtotal))[0];
  return auto ? { offer: auto, discount: offerDiscount(auto, subtotal) } : null;
}

// Shared settlement: builds the invoice from the table's unpaid orders,
// applies VAT/service/discount, records provider + fee + net, closes session.
async function settleTableBill(ctx: Ctx, opts: {
  restaurant: RestaurantRow; tableNo: number; method: string; tendered: number;
  discountPct: number; provider: string; providerTxnId: string;
  couponCode?: string; couponDiscount?: number;
  feeAmount: number; invoiceNo?: string; customerPhone?: string;
  tipAmount?: number; charityAmount?: number;
}) {
  const r = opts.restaurant;
  const db = ctx.db<typeof schema>();
  const unpaid = await unpaidOrders(ctx, r.id, opts.tableNo, opts.customerPhone ?? "");
  if (unpaid.length === 0) throw new Error("Nothing to pay for this table.");
  const full = await withItems(ctx, unpaid);
  const merged = new Map<string, { name: string; price: number; qty: number; modifierLabel: string }>();
  for (const o of full) for (const i of o.items) {
    const key = `${i.name}|${i.price}|${i.modifierLabel}`;
    const prev = merged.get(key);
    if (prev) prev.qty += i.qty; else merged.set(key, { ...i });
  }
  const parcelFees = unpaid.reduce((sum, o) => sum + o.parcelFee, 0);
  if (parcelFees > 0) {
    merged.set(`Parcel / packaging fee|${parcelFees}`, {
      name: "Parcel / packaging fee", price: parcelFees, qty: 1, modifierLabel: "",
    });
  }
  const items = [...merged.values()];
  const subtotal = unpaid.reduce((sum, o) => sum + o.total, 0);
  const base = billTotals(subtotal, r.vatRate, r.serviceRate, opts.discountPct);
  const couponDiscount = Math.min(base.total, opts.couponDiscount ?? 0);
  const tipAmount = Math.max(0, Math.round(opts.tipAmount ?? 0));
  const charityAmount = r.charityEnabled === 1 ? Math.max(0, Math.round(opts.charityAmount ?? 0)) : 0;
  const foodTotal = base.total - couponDiscount;
  const t = { ...base, discountAmount: base.discountAmount + couponDiscount, total: foodTotal + tipAmount + charityAmount };
  const tendered = opts.method === "Cash" ? (opts.tendered >= 999999 ? t.total : opts.tendered) : t.total;
  if (opts.method === "Cash" && tendered < t.total) {
    throw new Error(`Cash tendered is less than the bill total (৳${t.total}).`);
  }
  const [bill] = await db.insert(schema.bills).values({
    restaurantId: r.id, tableNo: opts.tableNo, itemsJson: JSON.stringify(items), subtotal,
    vatRate: r.vatRate, vatAmount: t.vatAmount,
    serviceRate: r.serviceRate, serviceAmount: t.serviceAmount,
    discountPct: opts.discountPct, discountAmount: t.discountAmount, couponCode: opts.couponCode ?? "",
    total: t.total, method: opts.method, tendered,
    changeAmount: Math.max(0, tendered - t.total),
    provider: opts.provider, providerTxnId: opts.providerTxnId,
    feeAmount: opts.feeAmount, netAmount: t.total - opts.feeAmount,
    tipAmount, charityAmount,
    orderCodesJson: JSON.stringify(unpaid.map((o) => o.orderCode).filter(Boolean)),
    invoiceNo: opts.invoiceNo ?? "",
  }).returning();
  if (!bill) throw new Error("Could not save the bill.");
  const now = new Date();
  const invoiceNo = opts.invoiceNo
    ?? `INV-${dhakaStamp(now).dateCompact}-${String(bill.id).padStart(4, "0")}`;
  if (!opts.invoiceNo) {
    await db.update(schema.bills).set({ invoiceNo }).where(eq(schema.bills.id, bill.id));
  }
  if (opts.couponCode) {
    const offerRows = await db.select().from(schema.offers)
      .where(and(eq(schema.offers.restaurantId, r.id), eq(schema.offers.code, opts.couponCode)));
    const offerRow = offerRows[0];
    if (offerRow) {
      await db.update(schema.offers)
        .set({ usageCount: offerRow.usageCount + 1 })
        .where(eq(schema.offers.id, offerRow.id));
    }
  }
  await db.update(schema.orders)
    .set({ paid: 1, paymentMethod: opts.method, billId: bill.id, billRequested: 0, cashPending: 0, updatedAt: now })
    .where(inArray(schema.orders.id, unpaid.map((o) => o.id)));
  if (opts.tableNo > 0) {
    try {
      await db.update(schema.restaurantTables)
        .set({ needsCleaningSince: Date.now() })
        .where(and(
          eq(schema.restaurantTables.restaurantId, r.id),
          eq(schema.restaurantTables.tableNo, opts.tableNo),
        ));
    } catch { /* cleaning flag is best-effort */ }
  }
  return billOut({ ...bill, invoiceNo });
}

const bookingSchema = z.object({
  id: z.number(), bookingCode: z.string(), customerName: z.string(),
  customerPhone: z.string(), bookingDate: z.string(), bookingTime: z.string(),
  guests: z.number(), occasion: z.string(), surprise: z.boolean(),
  preferredTable: z.number().nullable(),
  status: z.enum(["pending", "confirmed", "declined", "completed", "no_show"]),
  createdAt: z.string(),
});
function bookingOut(b: typeof schema.bookings.$inferSelect) {
  return {
    id: b.id, bookingCode: b.bookingCode, customerName: b.customerName,
    customerPhone: b.customerPhone, bookingDate: b.bookingDate,
    bookingTime: b.bookingTime, guests: b.guests, occasion: b.occasion,
    preferredTable: b.preferredTable, status: b.status, surprise: b.surprise === 1,
    createdAt: b.createdAt.toISOString(),
  };
}
function bookingBlocked(r: RestaurantRow): string[] {
  try {
    const parsed = JSON.parse(r.bookingBlockedJson) as unknown;
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch { return []; }
}

const restaurantIdField = z.number().int().positive().default(1);
const tableNoField = z.number().int().min(1).max(999);



const sharePaymentSchema = z.object({
  id: z.number(), payerName: z.string(), amount: z.number(),
  tipAmount: z.number(), charityAmount: z.number(), method: z.string(),
  providerTxnId: z.string(), createdAt: z.string(),
});
async function openShares(ctx: Ctx, restaurantId: number, tableNo: number) {
  const db = ctx.db<typeof schema>();
  try {
    return await db.select().from(schema.sharePayments).where(and(
      eq(schema.sharePayments.restaurantId, restaurantId),
      eq(schema.sharePayments.tableNo, tableNo),
    )).orderBy(asc(schema.sharePayments.id));
  } catch { return []; }
}
// Records one split share; when shares cover the food total, settles the
// full table invoice (tip/charity summed across payers). Returns bill or null.
async function recordShare(ctx: Ctx, r: RestaurantRow, opts: {
  tableNo: number; payerName: string; amount: number; tipAmount: number;
  charityAmount: number; method: string; provider: string; providerTxnId: string;
  customerPhone?: string;
}) {
  const db = ctx.db<typeof schema>();
  const unpaid = await unpaidOrders(ctx, r.id, opts.tableNo, opts.customerPhone ?? "");
  if (unpaid.length === 0) throw new Error("Nothing to pay for this table.");
  const subtotal = unpaid.reduce((sum, o) => sum + o.total, 0);
  const foodTotal = billTotals(subtotal, r.vatRate, r.serviceRate, 0).total;
  const prior = (await openShares(ctx, r.id, opts.tableNo)).filter((x) => !x.billId && x.provider !== "cash_pending");
  const paidBefore = prior.reduce((sum, x) => sum + x.amount, 0);
  const remainingBefore = Math.max(0, foodTotal - paidBefore);
  const amount = Math.min(Math.max(1, Math.round(opts.amount)), remainingBefore || Math.round(opts.amount));
  const [share] = await db.insert(schema.sharePayments).values({
    restaurantId: r.id, tableNo: opts.tableNo, payerName: opts.payerName,
    amount, tipAmount: Math.max(0, opts.tipAmount),
    charityAmount: r.charityEnabled === 1 ? Math.max(0, opts.charityAmount) : 0,
    method: opts.method, provider: opts.provider, providerTxnId: opts.providerTxnId,
  }).returning();
  if (!share) throw new Error("Could not record the share payment.");
  if (opts.provider === "cash_pending") {
    const paidConfirmed = prior.reduce((sum, x) => sum + x.amount, 0);
    return { share, bill: null, remaining: Math.max(0, foodTotal - paidConfirmed), foodTotal, paidTotal: paidConfirmed };
  }
  const all = [...prior, share];
  const paidTotal = all.reduce((sum, x) => sum + x.amount, 0);
  const remaining = Math.max(0, foodTotal - paidTotal);
  if (remaining > 0) return { share, bill: null, remaining, foodTotal, paidTotal };
  const bill = await settleTableBill(ctx, {
    restaurant: r, tableNo: opts.tableNo, method: opts.method,
    tendered: foodTotal + all.reduce((sum, x) => sum + x.tipAmount + x.charityAmount, 0),
    discountPct: 0, provider: opts.provider, providerTxnId: opts.providerTxnId,
    feeAmount: 0, customerPhone: opts.customerPhone ?? "",
    tipAmount: all.reduce((sum, x) => sum + x.tipAmount, 0),
    charityAmount: all.reduce((sum, x) => sum + x.charityAmount, 0),
  });
  await db.update(schema.sharePayments).set({ billId: bill.id })
    .where(inArray(schema.sharePayments.id, all.map((x) => x.id)));
  return { share, bill, remaining: 0, foodTotal, paidTotal };
}

const charitySpendingSchema = z.object({
  id: z.number(), spendDate: z.string(), amount: z.number(),
  meals: z.number(), note: z.string(),
});
const charityBoardSchema = z.object({
  enabled: z.boolean(), fundName: z.string(), message: z.string(),
  collected: z.number(), spent: z.number(), balance: z.number(),
  mealsServed: z.number(), spending: z.array(charitySpendingSchema),
});
async function charityBoard(ctx: Ctx, r: RestaurantRow) {
  const db = ctx.db<typeof schema>();
  const bills = await db.select().from(schema.bills)
    .where(eq(schema.bills.restaurantId, r.id));
  const collected = bills.reduce((sum, b) => sum + b.charityAmount, 0);
  let rows: Array<typeof schema.charitySpending.$inferSelect> = [];
  try {
    rows = await db.select().from(schema.charitySpending)
      .where(eq(schema.charitySpending.restaurantId, r.id))
      .orderBy(desc(schema.charitySpending.id));
  } catch { rows = []; }
  const spent = rows.reduce((sum, x) => sum + x.amount, 0);
  return {
    enabled: r.charityEnabled === 1, fundName: r.charityFundName, message: r.charityMessage,
    collected, spent, balance: collected - spent,
    mealsServed: rows.reduce((sum, x) => sum + x.meals, 0),
    spending: rows.slice(0, 12).map((x) => ({
      id: x.id, spendDate: x.spendDate, amount: x.amount, meals: x.meals, note: x.note,
    })),
  };
}

export const Actions = {
  /* ---------- Platform / onboarding ---------- */
  getPublicTenants: defineAction({
    description: "Public list of restaurants on the platform (name, area, plan, status) for the landing page and workspace picker.",
    request: z.object({}),
    response: z.object({
      tenants: z.array(z.object({
        id: z.number(), slug: z.string(), name: z.string(), tagline: z.string(),
        area: z.string(), city: z.string(), baseColor: z.string(), logoUrl: z.string(),
        plan: z.enum(["starter", "growth", "pro"]),
        status: z.enum(["trial", "active", "expired", "suspended"]),
        tableCount: z.number(),
      })),
    }),
    async handler(ctx) {
      await ensureSeed(ctx);
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.restaurants).orderBy(asc(schema.restaurants.id));
      const tenants = [];
      for (const r of rows) {
        const brand = await brandOut(ctx, r);
        tenants.push({
          id: r.id, slug: r.slug, name: r.name, tagline: r.tagline,
          area: r.area, city: r.city, baseColor: r.baseColor, logoUrl: brand.logoUrl,
          plan: r.plan, status: effectiveStatus(r),
          tableCount: Math.min(r.tableCount, planOf(r).maxTables),
        });
      }
      return { tenants };
    },
  }),

  getPublicProfile: defineAction({
    description: "Public restaurant profile page data for one tenant (/r/<slug>): logo, brand colour, address, phone, Facebook, weekly opening hours with live Open now/Closed status, special closed days, and menu preview with prices.",
    request: z.object({ restaurantId: restaurantIdField }),
    response: z.object({
      brand: brandSchema,
      tenant: tenantSchema,
      menu: z.array(menuItemSchema),
      charity: charityBoardSchema,
      tables: z.array(z.object({
        tableNo: z.number(), tableId: z.string(), floorLabel: z.string(), seats: z.number(),
      })),
    }),
    async handler(ctx, args) {
      const r = await getRestaurant(ctx, args.restaurantId);
      const db = ctx.db<typeof schema>();
      const menu = await db.select().from(schema.menuItems)
        .where(eq(schema.menuItems.restaurantId, r.id))
        .orderBy(asc(schema.menuItems.sort), asc(schema.menuItems.id));
      const tableRows = await db.select().from(schema.restaurantTables)
        .where(eq(schema.restaurantTables.restaurantId, r.id))
        .orderBy(asc(schema.restaurantTables.tableNo));
      return {
        brand: await brandOut(ctx, r),
        tenant: tenantOut(r),
        menu: await menuListOut(ctx, menu),
        charity: await charityBoard(ctx, r),
        tables: tableRows.length > 0
          ? tableRows.map((t) => ({
              tableNo: t.tableNo, tableId: tableIdOf(r, t.tableNo),
              floorLabel: t.floorLabel || floorLabelOf(r, t.tableNo), seats: t.seats,
            }))
          : Array.from({ length: r.tableCount }, (_, i) => ({
              tableNo: i + 1, tableId: tableIdOf(r, i + 1), floorLabel: "", seats: 4,
            })),
      };
    },
  }),

  registerRestaurant: defineAction({
    description: "Owner onboarding: creates a new restaurant tenant with profile, brand colour, tables, manager PIN, optional menu template (cafe/fast-food/Bangla), chosen plan and a 30-day free trial (full Standard features).",
    request: z.object({
      name: z.string().trim().min(2).max(60),
      ownerName: z.string().trim().min(1).max(60),
      phone: z.string().trim().min(6).max(20),
      area: z.string().trim().max(60).default(""),
      city: z.string().trim().max(60).default(""),
      address: z.string().trim().max(160).default(""),
      tagline: z.string().trim().max(120).default(""),
      openingHours: z.string().trim().max(80).default(""),
      facebookUrl: z.string().trim().max(200).default(""),
      baseColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#0B3D26"),
      plan: z.enum(["starter", "growth", "pro"]).default("starter"),
      tableCount: z.number().int().min(1).max(999).default(10),
      managerPin: z.string().trim().min(4).max(12),
      template: z.enum(["none", "cafe", "fastfood", "bangla"]).default("none"),
      referralCode: z.string().trim().max(40).default(""),
      tables: z.array(z.object({
        seats: z.number().int().min(1).max(30).default(4),
        zone: z.string().trim().max(40).default(""),
      })).max(999).default([]),
      floorMode: z.enum(["simple", "multi"]).default("simple"),
      floors: z.array(z.object({
        floor: z.number().int().min(0).max(9),
        label: z.string().trim().max(40).default(""),
        tables: z.number().int().min(1).max(99),
      })).max(10).default([]),
    }),
    response: z.object({
      restaurantId: z.number(), slug: z.string(),
      plan: z.enum(["starter", "growth", "pro"]), trialEndsAt: z.string(),
      tableTokens: z.array(z.object({ tableNo: z.number(), token: z.string() })),
      parcelToken: z.string(),
    }),
    async handler(ctx, args) {
      await ensureSeed(ctx);
      rateLimit(`register:${args.phone}`, 3, 60 * 60 * 1000);
      if (WEAK_PINS.has(args.managerPin)) {
        throw new Error("Please choose a stronger manager PIN — not 1234 or another common PIN.");
      }
      const db = ctx.db<typeof schema>();
      const maxTables = PLANS[args.plan].maxTables;
      const floors = args.floorMode === "multi"
        ? [...args.floors].sort((a, b) => a.floor - b.floor)
            .map((f) => ({ ...f, label: f.label || ordinalFloor(f.floor) }))
        : [];
      const totalTables = args.floorMode === "multi" && floors.length > 0
        ? floors.reduce((sum, f) => sum + f.tables, 0)
        : args.tableCount;
      if (totalTables > maxTables) {
        throw new Error(`The ${args.plan} plan allows up to ${maxTables} tables. Choose a bigger plan or fewer tables.`);
      }
      const slug = await uniqueSlug(ctx, args.name);
      const trialEnd = new Date(Date.now() + TRIAL_DAYS * DAY);
      const [row] = await db.insert(schema.restaurants).values({
        slug, name: args.name, ownerName: args.ownerName, phone: args.phone,
          ownerGroup: args.phone.replace(/[^0-9]/g, ""),
        area: args.area, city: args.city, address: args.address,
        tagline: args.tagline, openingHours: args.openingHours,
        facebookUrl: args.facebookUrl, baseColor: args.baseColor,
        plan: args.plan, tableCount: totalTables,
        floorMode: args.floorMode, floorsJson: JSON.stringify(floors),
        managerPin: hashSecret(args.managerPin), qrSecret: randomSecret(),
        status: "trial", trialEndsAt: trialEnd, subscriptionEndsAt: trialEnd,
        referralCode: `REF-${slug.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10)}`,
        referredByCode: args.referralCode.trim().toUpperCase(),
      }).returning();
      if (!row) throw new Error("Could not create the restaurant.");
      if (args.referralCode.trim()) {
        const referrers = await db.select().from(schema.restaurants)
          .where(eq(schema.restaurants.referralCode, args.referralCode.trim().toUpperCase()));
        const referrer = referrers[0];
        if (referrer && referrer.id !== row.id) {
          await db.update(schema.restaurants)
            .set({ referralCreditMonths: referrer.referralCreditMonths + 1 })
            .where(eq(schema.restaurants.id, referrer.id));
        }
      }
      if (args.floorMode === "multi" && floors.length > 0) {
        await db.insert(schema.restaurantTables).values(
          floors.flatMap((f) => Array.from({ length: f.tables }, (_, i) => ({
            restaurantId: row.id, tableNo: f.floor * 100 + i + 1,
            label: `Table T${f.floor}${String(i + 1).padStart(2, "0")}`,
            seats: 4, zone: "", floorNo: f.floor, floorLabel: f.label,
          }))),
        );
      } else if (args.tables.length > 0) {
        const layout = args.tables.slice(0, args.tableCount);
        while (layout.length < args.tableCount) layout.push({ seats: 4, zone: "" });
        await db.insert(schema.restaurantTables).values(
          layout.map((t, i) => ({
            restaurantId: row.id, tableNo: i + 1,
            label: `Table T${i + 1}`,
            seats: t.seats, zone: t.zone,
          })),
        );
      } else {
        await seedTables(ctx, row.id, args.tableCount);
      }
      if (args.template !== "none") {
        const items = MENU_TEMPLATES[args.template] ?? [];
        if (items.length > 0) {
          await db.insert(schema.menuItems).values(seedMenuRows(row.id, items));
        }
      }
      await ensureCategories(ctx, row.id);
      ctx.invalidateQueries();
      const tokenTables = args.floorMode === "multi" && floors.length > 0
        ? floors.flatMap((f) => Array.from({ length: f.tables }, (_, i) => f.floor * 100 + i + 1))
        : Array.from({ length: totalTables }, (_, i) => i + 1);
      return {
        restaurantId: row.id, slug, plan: args.plan,
        trialEndsAt: trialEnd.toISOString(),
        tableTokens: tokenTables.map((tableNo) => ({ tableNo, token: tableToken(row, tableNo) })),
        parcelToken: tableToken(row, 0),
      };
    },
  }),

  /* ---------- Customer ---------- */
  getCustomerState: defineAction({
    description: "Customer view data for one tenant: brand/profile, plan features, available menu, and the selected table's own orders.",
    request: z.object({
      restaurantId: restaurantIdField,
      tableNo: z.number().int().min(0).max(999),
      customerPhone: z.string().trim().max(20).default(""),
      tableToken: z.string().trim().max(40).default(""),
    }),
    response: z.object({
      tokenValid: z.boolean(),
      demoMode: z.boolean(),
      brand: brandSchema,
      tenant: tenantSchema,
      billing: billingRatesSchema,
      menu: z.array(menuItemSchema),
      categories: z.array(menuCategorySchema),
      orders: z.array(orderSchema),
      waiterWaiting: z.boolean(),
      waiterCall: waiterCallSchema.nullable(),
      resolvedTableNo: z.number(),
      tables: z.array(z.object({
        tableNo: z.number(), tableId: z.string(), floorLabel: z.string(), seats: z.number(),
      })),
      offers: z.array(offerSchema),
      lastBill: billSchema.nullable(),
      shares: z.array(sharePaymentSchema),
      payment: z.object({
        provider: z.literal("portpos"),
        status: portposStatusSchema,
        onlineEnabled: z.boolean(),
        cardFeeRate: z.number(), mfsFeeRate: z.number(), fixedFee: z.number(),
      }),
    }),
    async handler(ctx, args) {
      const r = await getRestaurant(ctx, args.restaurantId);
      args.tableNo = resolveTableAlias(r, args.tableNo);
      const db = ctx.db<typeof schema>();
      const tableRows = await db.select().from(schema.restaurantTables)
        .where(eq(schema.restaurantTables.restaurantId, r.id))
        .orderBy(asc(schema.restaurantTables.tableNo));
      const menu = await db.select().from(schema.menuItems)
        .where(eq(schema.menuItems.restaurantId, r.id))
        .orderBy(asc(schema.menuItems.sort), asc(schema.menuItems.id));
      const allRows = await db.select().from(schema.orders)
        .where(eq(schema.orders.restaurantId, r.id))
        .orderBy(desc(schema.orders.id)).limit(60);
      // Table order/bill data is private to the scanned table: without a
      // valid QR token (non-demo tenants) only the public menu is returned.
      const tokenOk = tokenValid(r, args.tableNo, args.tableToken);
      const rows = !tokenOk ? [] : allRows.filter((o) =>
        args.tableNo > 0
          ? o.tableNo === args.tableNo && o.orderType === "dine_in"
          : o.orderType === "parcel" && !!args.customerPhone && o.customerPhone === args.customerPhone,
      ).slice(0, 20);
      const calls = await db.select().from(schema.waiterCalls)
        .where(and(eq(schema.waiterCalls.restaurantId, r.id), eq(schema.waiterCalls.tableNo, args.tableNo)))
        .orderBy(desc(schema.waiterCalls.id)).limit(1);
      const [lastBill] = tokenOk && args.tableNo > 0
        ? await db.select().from(schema.bills)
          .where(and(eq(schema.bills.restaurantId, r.id), eq(schema.bills.tableNo, args.tableNo)))
          .orderBy(desc(schema.bills.id)).limit(1)
        : [undefined];
      return {
        tokenValid: tokenOk,
        demoMode: DEMO_SLUGS.has(r.slug),
        brand: await brandOut(ctx, r),
        tenant: tenantOut(r),
        billing: { vatRate: r.vatRate, serviceRate: r.serviceRate, parcelFee: r.parcelFee },
        menu: await menuListOut(ctx, menu),
        categories: await categoriesOut(ctx, r.id),
        orders: await withItems(ctx, rows),
        waiterWaiting: tokenOk && (calls[0]?.status === "waiting" || calls[0]?.status === "acknowledged"),
        waiterCall: tokenOk && calls[0] && calls[0].status !== "done" ? waiterCallOut(calls[0]) : null,
        resolvedTableNo: args.tableNo,
        tables: (tableRows.length > 0
          ? tableRows.map((t) => ({
              tableNo: t.tableNo, tableId: tableIdOf(r, t.tableNo),
              floorLabel: t.floorLabel || floorLabelOf(r, t.tableNo), seats: t.seats,
            }))
          : Array.from({ length: r.tableCount }, (_, i) => ({
              tableNo: i + 1, tableId: tableIdOf(r, i + 1), floorLabel: "", seats: 4,
            }))),
        offers: (await db.select().from(schema.offers)
          .where(and(eq(schema.offers.restaurantId, r.id), eq(schema.offers.active, 1)))
          .orderBy(asc(schema.offers.id))).map(offerOut),
        lastBill: lastBill ? billOut(lastBill) : null,
        shares: (!tokenOk ? [] : await openShares(ctx, r.id, args.tableNo))
          .filter((x) => !x.billId)
          .map((x) => ({
            id: x.id, payerName: x.payerName, amount: x.amount,
            tipAmount: x.tipAmount, charityAmount: x.charityAmount, method: x.method,
            providerTxnId: x.providerTxnId, createdAt: x.createdAt.toISOString(),
          })),
        payment: {
          provider: "portpos" as const,
          status: portposStatus(r),
          onlineEnabled: planOf(r).portpos && r.portposMode === "sandbox",
          cardFeeRate: r.portposCardFeeRate,
          mfsFeeRate: r.portposMfsFeeRate,
          fixedFee: r.portposFixedFee,
        },
      };
    },
  }),

  placeOrder: defineAction({
    description: "Places a customer order for a table at one restaurant; prices are taken from that tenant's stored menu.",
    request: z.object({
      restaurantId: restaurantIdField,
      tableNo: z.number().int().min(0).max(999),
      orderType: z.enum(["dine_in", "parcel"]).default("dine_in"),
      customerName: z.string().trim().max(60).default(""),
      customerPhone: z.string().trim().max(20).default(""),
      pickupAt: z.string().trim().max(40).default(""),
      note: z.string().trim().max(200).default(""),
      source: z.enum(["customer", "captain"]).default("customer"),
      managerPin: z.string().trim().max(12).default(""),
      tableToken: z.string().trim().max(40).default(""),
      items: z.array(z.object({
        menuItemId: z.number().int().positive(),
        qty: z.number().int().min(1).max(20),
        variant: z.string().trim().max(40).default(""),
        addons: z.array(z.string().trim().max(40)).max(10).default([]),
        // Customer's extra requirement for this item: ঝাল কম/বেশি, extra sauce…
        requirement: z.string().trim().max(120).default(""),
      })).min(1).max(30),
    }),
    response: z.object({ orderId: z.number(), orderCode: z.string(), total: z.number() }),
    async handler(ctx, args) {
      const r = await getRestaurant(ctx, args.restaurantId);
      args.tableNo = resolveTableAlias(r, args.tableNo);
      assertTenantOpen(r);
      const parcel = args.orderType === "parcel";
      if (args.source === "customer") {
        assertTableToken(r, parcel ? 0 : args.tableNo, args.tableToken);
        rateLimit(`order:${r.id}:${parcel ? args.customerPhone : args.tableNo}`, 10, 10 * 60 * 1000);
      }
      args.note = cleanText(args.note, 200);
      args.customerName = cleanText(args.customerName, 60);
      if (args.source === "captain") {
        if (!planOf(r).games) throw new Error("Counter POS / captain ordering is on the Standard and Premium plans.");
        if (!secretMatches(r.managerPin, args.managerPin)) throw new Error("Manager PIN is incorrect for captain ordering.");
      }
      if (parcel) {
        if (!planOf(r).games) throw new Error("Parcel ordering is on the Standard and Premium plans.");
        if (!args.customerName) throw new Error("Please give your name for the parcel pickup.");
        if (args.customerPhone.length < 6) throw new Error("Please give a phone number so we can call you at pickup.");
        const status = openStatus(r);
        if (!status.open && r.allowPreorder !== 1) {
          const next = status.nextOpeningAt
            ? ` We open again ${new Date(status.nextOpeningAt).toLocaleString([], { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}.`
            : "";
          throw new Error(`Sorry, ${r.name} is closed right now, so parcel ordering is paused.${next}`);
        }
      } else {
        assertTable(r, args.tableNo);
      }
      const db = ctx.db<typeof schema>();
      const menu = await db.select().from(schema.menuItems)
        .where(and(
          eq(schema.menuItems.restaurantId, r.id),
          inArray(schema.menuItems.id, args.items.map((i) => i.menuItemId)),
        ));
      const lines = args.items.map((i) => {
        const m = menu.find((x) => x.id === i.menuItemId);
        if (!m) throw new Error("One item is no longer on the menu.");
        if (m.available !== 1) throw new Error(`${m.name} is unavailable right now.`);
        let price = m.price;
        const labels: string[] = [];
        if (i.variant) {
          const v = parseModifiers(m.variantsJson).find((x) => x.name === i.variant);
          if (!v) throw new Error(`Variant ${i.variant} is not available for ${m.name}.`);
          price += v.priceDelta ?? 0;
          labels.push(i.variant);
        }
        for (const addonName of i.addons) {
          const a = parseModifiers(m.addonsJson).find((x) => x.name === addonName);
          if (!a) throw new Error(`Add-on ${addonName} is not available for ${m.name}.`);
          price += a.price ?? 0;
          labels.push(`+ ${addonName}`);
        }
        if (i.requirement) labels.push(`✎ ${i.requirement}`);
        return { name: m.name, price, qty: i.qty, prepMinutes: m.prepMinutes, modifierLabel: labels.join(", ") };
      });
      const parcelFee = parcel ? r.parcelFee : 0;
      const total = lines.reduce((sum, l) => sum + l.price * l.qty, 0) + parcelFee;
      const prepMinutes = Math.max(...lines.map((l) => l.prepMinutes));
      const pickupAt = parcel && args.pickupAt ? new Date(args.pickupAt) : null;
      const placedAt = new Date();
      const meta = await nextOrderMeta(ctx, r.id, args.tableNo, placedAt, parcel);
      const orderCode = meta.code;
      const [order] = await db.insert(schema.orders)
        .values({
          restaurantId: r.id, tableNo: parcel ? 0 : args.tableNo, note: args.note, total,
          status: "placed", prepMinutes,
          orderType: args.orderType,
          customerName: parcel ? args.customerName : "",
          customerPhone: parcel ? args.customerPhone : "",
          pickupAt: pickupAt && !Number.isNaN(pickupAt.getTime()) ? pickupAt : null,
          parcelFee,
          orderCode,
          orderDate: meta.date, orderTime: meta.time,
          dailySerial: meta.serial,
        })
        .returning();
      if (!order) throw new Error("Could not place the order.");
      await db.insert(schema.orderItems)
        .values(lines.map((l) => ({ orderId: order.id, name: l.name, price: l.price, qty: l.qty, modifierLabel: l.modifierLabel })));
      ctx.invalidateQueries();
      return { orderId: order.id, orderCode: order.orderCode, total };
    },
  }),

  addExtraTime: defineAction({
    description: "Chef adds extra preparation time to an order; customer ETA and manager view update live.",
    request: z.object({
      restaurantId: z.number().int().positive(),
      orderId: z.number().int().positive(),
      minutes: z.union([z.literal(5), z.literal(10)]),
    }),
    response: z.object({ ok: z.literal(true), extraMinutes: z.number() }),
    async handler(ctx, args): Promise<{ ok: true; extraMinutes: number }> {
      const db = ctx.db<typeof schema>();
      assertTenantOpen(await getRestaurant(ctx, args.restaurantId));
      const [order] = await db.select().from(schema.orders)
        .where(and(eq(schema.orders.id, args.orderId), eq(schema.orders.restaurantId, args.restaurantId))).limit(1);
      if (!order) throw new Error("Order not found.");
      if (order.status === "served" || order.status === "cancelled") {
        throw new Error("This order is already finished.");
      }
      const extraMinutes = order.extraMinutes + args.minutes;
      await db.update(schema.orders)
        .set({ extraMinutes, updatedAt: new Date() })
        .where(eq(schema.orders.id, order.id));
      ctx.invalidateQueries();
      return { ok: true, extraMinutes };
    },
  }),

  callWaiter: defineAction({
    description: "Customer calls a waiter / asks for help from their table, with an optional reason (water, bill, problem, other). Manager screen alarms instantly. Repeat calls within 60 seconds are cooled down; after 1 minute an urgent re-call re-alarms.",
    request: z.object({
      restaurantId: restaurantIdField,
      tableNo: tableNoField,
      reason: z.enum(["", "water", "bill", "problem", "other"]).default(""),
      note: z.string().trim().max(80).default(""),
      tableToken: z.string().trim().max(40).default(""),
    }),
    response: z.object({
      ok: z.literal(true),
      status: z.enum(["waiting", "acknowledged"]),
      callCount: z.number(),
      cooldownSeconds: z.number(),
    }),
    async handler(ctx, args): Promise<{ ok: true; status: "waiting" | "acknowledged"; callCount: number; cooldownSeconds: number }> {
      const r = await getRestaurant(ctx, args.restaurantId);
      args.tableNo = resolveTableAlias(r, args.tableNo);
      assertTenantOpen(r);
      assertTable(r, args.tableNo);
      assertTableToken(r, args.tableNo, args.tableToken);
      args.note = cleanText(args.note, 80);
      const db = ctx.db<typeof schema>();
      const now = new Date();
      const [latest] = await db.select().from(schema.waiterCalls)
        .where(and(eq(schema.waiterCalls.restaurantId, r.id), eq(schema.waiterCalls.tableNo, args.tableNo)))
        .orderBy(desc(schema.waiterCalls.id)).limit(1);
      const lastCallMs = latest
        ? (latest.lastCallAt.getTime() > 0 ? latest.lastCallAt : latest.createdAt).getTime()
        : 0;
      const sinceLast = latest ? now.getTime() - lastCallMs : Number.POSITIVE_INFINITY;
      if (latest && latest.status !== "done") {
        if (sinceLast < 60_000) {
          return {
            ok: true, status: latest.status, callCount: latest.callCount,
            cooldownSeconds: Math.ceil((60_000 - sinceLast) / 1000),
          };
        }
        // Urgent re-call: same row, back to waiting so the alarm fires again.
        await db.update(schema.waiterCalls).set({
          status: "waiting",
          reason: args.reason || latest.reason,
          note: args.note || latest.note,
          callCount: latest.callCount + 1,
          lastCallAt: now,
          acknowledgedAt: null,
        }).where(eq(schema.waiterCalls.id, latest.id));
        ctx.invalidateQueries();
        return { ok: true, status: "waiting", callCount: latest.callCount + 1, cooldownSeconds: 60 };
      }
      if (latest && sinceLast < 60_000) {
        // Just attended — brief cooldown so accidental double-taps don't spam.
        return {
          ok: true, status: "acknowledged", callCount: latest.callCount,
          cooldownSeconds: Math.ceil((60_000 - sinceLast) / 1000),
        };
      }
      await db.insert(schema.waiterCalls).values({
        restaurantId: r.id, tableNo: args.tableNo, status: "waiting",
        reason: args.reason, note: args.note, callCount: 1, lastCallAt: now,
      });
      ctx.invalidateQueries();
      return { ok: true, status: "waiting", callCount: 1, cooldownSeconds: 60 };
    },
  }),

  requestBill: defineAction({
    description: "Customer requests the bill for their table; the manager sees the request.",
    request: z.object({
      restaurantId: restaurantIdField,
      tableNo: z.number().int().min(0).max(999),
      customerPhone: z.string().trim().max(20).default(""),
      tableToken: z.string().trim().max(40).default(""),
      managerPin: z.string().trim().max(12).default(""),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const r = await getRestaurant(ctx, args.restaurantId);
      args.tableNo = resolveTableAlias(r, args.tableNo);
      assertTenantOpen(r);
      if (!args.managerPin || !secretMatches(r.managerPin, args.managerPin)) {
        assertTableToken(r, args.tableNo, args.tableToken);
      }
      const db = ctx.db<typeof schema>();
      const unpaid = await unpaidOrders(ctx, r.id, args.tableNo, args.customerPhone);
      if (unpaid.length === 0) throw new Error("No running bill for this table yet.");
      await db.update(schema.orders).set({ billRequested: 1 })
        .where(inArray(schema.orders.id, unpaid.map((o) => o.id)));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  settleBill: defineAction({
    description: "Settles a table's running bill in cash (customer) or any manual method (manager PIN): VAT, service, discount, invoice/receipt, closes the session. Online methods without manager PIN must go through verified PortPos payment.",
    request: z.object({
      restaurantId: restaurantIdField,
      tableNo: z.number().int().min(0).max(999),
      customerPhone: z.string().trim().max(20).default(""),
      method: z.enum(["bKash", "Nagad", "Card", "Cash"]),
      tendered: z.number().int().min(0).max(1000000).default(0),
      discountPct: z.number().min(0).max(100).default(0),
      managerPin: z.string().trim().max(12).default(""),
      couponCode: z.string().trim().max(40).default(""),
      tipAmount: z.number().int().min(0).max(100000).default(0),
      charityAmount: z.number().int().min(0).max(100000).default(0),
      tableToken: z.string().trim().max(40).default(""),
    }),
    response: z.object({ bill: billSchema.nullable(), pending: z.boolean(), message: z.string() }),
    async handler(ctx, args) {
      const r = await getRestaurant(ctx, args.restaurantId);
      args.tableNo = resolveTableAlias(r, args.tableNo);
      assertTenantOpen(r);
      if (args.tableNo > 0) assertTable(r, args.tableNo);
      if (!args.managerPin) assertTableToken(r, args.tableNo, args.tableToken);
      // Any supplied manager PIN must verify — a wrong PIN must never
      // settle cash directly. Customer cash (no PIN) stays pending until
      // the manager confirms receipt; only verified online payment or a
      // verified manager PIN marks orders paid.
      if (args.managerPin) {
        await requirePin(ctx, r.id, "manager", args.managerPin);
      } else if (args.discountPct > 0 || args.method !== "Cash") {
        throw new Error("Online payment goes through Pay online (PortPos) so it can be verified. Cash can be settled here; other methods need the manager PIN.");
      }
      const unpaidForCoupon = await unpaidOrders(ctx, r.id, args.tableNo, args.customerPhone);
      const coupon = await resolveCoupon(ctx, r, args.couponCode,
        unpaidForCoupon.reduce((sum, o) => sum + o.total, 0));
      if (args.method === "Cash" && !args.managerPin) {
        if (unpaidForCoupon.length === 0) throw new Error("Nothing to pay for this table.");
        const db = ctx.db<typeof schema>();
        await db.update(schema.orders).set({
          cashPending: 1, billRequested: 1,
          pendingTip: args.tipAmount, pendingCharity: args.charityAmount,
          pendingCoupon: coupon?.offer.code ?? "", pendingTendered: args.tendered,
        }).where(inArray(schema.orders.id, unpaidForCoupon.map((o) => o.id)));
        ctx.invalidateQueries();
        return {
          bill: null, pending: true,
          message: "Cash pending — please pay the waiter/manager. The table closes once they confirm receiving the cash.",
        };
      }
      const bill = await settleTableBill(ctx, {
        restaurant: r, tableNo: args.tableNo, method: args.method,
        tendered: args.tendered, discountPct: args.discountPct,
        provider: "manual", providerTxnId: "", feeAmount: 0,
        customerPhone: args.customerPhone,
        couponCode: coupon?.offer.code ?? "", couponDiscount: coupon?.discount ?? 0,
        tipAmount: args.tipAmount, charityAmount: args.charityAmount,
      });
      ctx.invalidateQueries();
      return { bill, pending: false, message: `Bill settled — ${bill.invoiceNo}.` };
    },
  }),

  confirmCashReceived: defineAction({
    description: "Manager confirms cash received for a cash-pending table (one tap Done): settles the invoice and the table moves to Needs cleaning.",
    request: z.object({
      restaurantId: restaurantIdField,
      pin: z.string().trim().min(1).max(12),
      tableNo: z.number().int().min(0).max(999),
      customerPhone: z.string().trim().max(20).default(""),
    }),
    response: z.object({ bill: billSchema }),
    async handler(ctx, args) {
      const r = await requirePin(ctx, args.restaurantId, "manager", args.pin);
      args.tableNo = resolveTableAlias(r, args.tableNo);
      const unpaid = await unpaidOrders(ctx, r.id, args.tableNo, args.customerPhone);
      const pending = unpaid.filter((o) => o.cashPending === 1);
      if (pending.length === 0) throw new Error("No cash-pending payment for this table.");
      const first = pending[0];
      const coupon = first && first.pendingCoupon
        ? await resolveCoupon(ctx, r, first.pendingCoupon, unpaid.reduce((sum, o) => sum + o.total, 0)).catch(() => null)
        : null;
      const bill = await settleTableBill(ctx, {
        restaurant: r, tableNo: args.tableNo, method: "Cash",
        tendered: first?.pendingTendered && first.pendingTendered >=
          billTotals(unpaid.reduce((sum, o) => sum + o.total, 0), r.vatRate, r.serviceRate, 0).total
          ? first.pendingTendered : 1000000,
        discountPct: 0, provider: "manual", providerTxnId: "",
        feeAmount: 0, customerPhone: args.customerPhone,
        couponCode: coupon?.offer.code ?? "", couponDiscount: coupon?.discount ?? 0,
        tipAmount: first?.pendingTip ?? 0, charityAmount: first?.pendingCharity ?? 0,
      });
      ctx.invalidateQueries();
      return { bill };
    },
  }),

  cancelCashPending: defineAction({
    description: "Manager cancels a cash-pending state (customer changed mind / wrong tap); table returns to occupied and cannot be freed until paid or cancelled.",
    request: z.object({
      restaurantId: restaurantIdField,
      pin: z.string().trim().min(1).max(12),
      tableNo: z.number().int().min(0).max(999),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const r = await requirePin(ctx, args.restaurantId, "manager", args.pin);
      args.tableNo = resolveTableAlias(r, args.tableNo);
      const db = ctx.db<typeof schema>();
      await db.update(schema.orders).set({ cashPending: 0, pendingTip: 0, pendingCharity: 0, pendingCoupon: "" })
        .where(and(
          eq(schema.orders.restaurantId, r.id),
          eq(schema.orders.tableNo, args.tableNo),
          eq(schema.orders.cashPending, 1),
        ));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  confirmShareCash: defineAction({
    description: "Manager confirms a cash split-share was received; if confirmed shares now cover the bill, the full invoice settles and the table needs cleaning.",
    request: z.object({
      restaurantId: restaurantIdField,
      pin: z.string().trim().min(1).max(12),
      shareId: z.number().int().positive(),
    }),
    response: z.object({ bill: billSchema.nullable(), remaining: z.number(), message: z.string() }),
    async handler(ctx, args) {
      const r = await requirePin(ctx, args.restaurantId, "manager", args.pin);
      const db = ctx.db<typeof schema>();
      const [share] = await db.select().from(schema.sharePayments)
        .where(and(eq(schema.sharePayments.id, args.shareId), eq(schema.sharePayments.restaurantId, r.id))).limit(1);
      if (!share || share.provider !== "cash_pending") throw new Error("Pending cash share not found.");
      await db.update(schema.sharePayments).set({ provider: "manual" })
        .where(eq(schema.sharePayments.id, share.id));
      const unpaid = await unpaidOrders(ctx, r.id, share.tableNo, "");
      if (unpaid.length === 0) {
        ctx.invalidateQueries();
        return { bill: null, remaining: 0, message: "Share confirmed." };
      }
      const subtotal = unpaid.reduce((sum, o) => sum + o.total, 0);
      const foodTotal = billTotals(subtotal, r.vatRate, r.serviceRate, 0).total;
      const confirmed = (await openShares(ctx, r.id, share.tableNo))
        .filter((x) => !x.billId && x.provider !== "cash_pending");
      const paidTotal = confirmed.reduce((sum, x) => sum + x.amount, 0);
      const remaining = Math.max(0, foodTotal - paidTotal);
      if (remaining > 0) {
        ctx.invalidateQueries();
        return { bill: null, remaining, message: `Share confirmed. Remaining balance ৳${remaining}.` };
      }
      const bill = await settleTableBill(ctx, {
        restaurant: r, tableNo: share.tableNo, method: share.method,
        tendered: foodTotal + confirmed.reduce((sum, x) => sum + x.tipAmount + x.charityAmount, 0),
        discountPct: 0, provider: "manual", providerTxnId: "", feeAmount: 0,
        tipAmount: confirmed.reduce((sum, x) => sum + x.tipAmount, 0),
        charityAmount: confirmed.reduce((sum, x) => sum + x.charityAmount, 0),
      });
      await db.update(schema.sharePayments).set({ billId: bill.id })
        .where(inArray(schema.sharePayments.id, confirmed.map((x) => x.id)));
      ctx.invalidateQueries();
      return { bill, remaining: 0, message: `Full bill settled — ${bill.invoiceNo}. Table needs cleaning.` };
    },
  }),

  markTableCleaned: defineAction({
    description: "Waiter/manager taps Cleaned — Ready: table becomes Free for the next customers.",
    request: z.object({
      restaurantId: restaurantIdField,
      tableNo: z.number().int().min(1).max(999),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const r = await getRestaurant(ctx, args.restaurantId);
      args.tableNo = resolveTableAlias(r, args.tableNo);
      const db = ctx.db<typeof schema>();
      await db.update(schema.restaurantTables).set({ needsCleaningSince: 0 })
        .where(and(
          eq(schema.restaurantTables.restaurantId, r.id),
          eq(schema.restaurantTables.tableNo, args.tableNo),
        ));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  /* ---------- PortPos online payment ---------- */

  settleShareCash: defineAction({
    description: "Split bill: one person pays their share in cash (optional tip/charity per payer). Cash share stays pending until the manager confirms receiving it; then remaining balance updates and the table frees when fully settled.",
    request: z.object({
      restaurantId: restaurantIdField,
      tableNo: z.number().int().min(0).max(999),
      customerPhone: z.string().trim().max(20).default(""),
      payerName: z.string().trim().max(40).default(""),
      amount: z.number().int().min(1).max(1000000),
      tipAmount: z.number().int().min(0).max(100000).default(0),
      charityAmount: z.number().int().min(0).max(100000).default(0),
      tableToken: z.string().trim().max(40).default(""),
      managerPin: z.string().trim().max(12).default(""),
    }),
    response: z.object({
      share: sharePaymentSchema, bill: billSchema.nullable(),
      remaining: z.number(), message: z.string(),
    }),
    async handler(ctx, args) {
      const r = await getRestaurant(ctx, args.restaurantId);
      args.tableNo = resolveTableAlias(r, args.tableNo);
      assertTenantOpen(r);
      if (args.tableNo > 0) assertTable(r, args.tableNo);
      if (!args.managerPin || !secretMatches(r.managerPin, args.managerPin)) {
        assertTableToken(r, args.tableNo, args.tableToken);
      }
      args.payerName = cleanText(args.payerName, 40);
      const result = await recordShare(ctx, r, {
        tableNo: args.tableNo, payerName: args.payerName, amount: args.amount,
        tipAmount: args.tipAmount, charityAmount: args.charityAmount,
        method: "Cash", provider: "cash_pending", providerTxnId: "",
        customerPhone: args.customerPhone,
      });
      ctx.invalidateQueries();
      return {
        share: {
          id: result.share.id, payerName: result.share.payerName, amount: result.share.amount,
          tipAmount: result.share.tipAmount, charityAmount: result.share.charityAmount,
          method: result.share.method, providerTxnId: result.share.providerTxnId,
          createdAt: result.share.createdAt.toISOString(),
        },
        bill: result.bill,
        remaining: result.remaining,
        message: result.bill
          ? `Full bill settled — ${result.bill.invoiceNo}.`
          : `Cash share pending — manager confirmation needed. Remaining balance ৳${result.remaining}.`,
      };
    },
  }),

  createPortPosIntent: defineAction({
    description: "Creates a PortPos payment intent for a table's running bill (server-computed amount + invoice), returning a one-time table-session token for callback verification.",
    request: z.object({
      restaurantId: restaurantIdField,
      tableNo: z.number().int().min(0).max(999),
      customerPhone: z.string().trim().max(20).default(""),
      couponCode: z.string().trim().max(40).default(""),
      tipAmount: z.number().int().min(0).max(100000).default(0),
      charityAmount: z.number().int().min(0).max(100000).default(0),
      shareAmount: z.number().int().min(0).max(1000000).default(0),
      payerName: z.string().trim().max(40).default(""),
      tableToken: z.string().trim().max(40).default(""),
      managerPin: z.string().trim().max(12).default(""),
    }),
    response: z.object({
      attemptId: z.number(), invoiceNo: z.string(), tableNo: z.number(),
      amount: z.number(), mode: z.enum(["sandbox", "live"]),
      sessionToken: z.string(),
      feeCard: z.number(), feeMfs: z.number(), expiresInMinutes: z.number(),
    }),
    async handler(ctx, args) {
      const r = await getRestaurant(ctx, args.restaurantId);
      args.tableNo = resolveTableAlias(r, args.tableNo);
      assertTenantOpen(r);
      if (args.tableNo > 0) assertTable(r, args.tableNo);
      if (!args.managerPin || !secretMatches(r.managerPin, args.managerPin)) {
        assertTableToken(r, args.tableNo, args.tableToken);
      }
      rateLimit(`pay:${r.id}:${args.tableNo}`, 10, 10 * 60 * 1000);
      if (!planOf(r).portpos) {
        throw new Error("Online payment (PortPos) is on the Standard and Premium plans. This restaurant is on Basic — please pay in cash or ask the manager.");
      }
      if (r.portposMode === "live") {
        if (!r.portposMerchantKey || !r.portposAppKey) {
          throw new Error("PortPos is set to Live but merchant keys are missing. The manager can add them in PortPos settings, or switch back to Sandbox.");
        }
        throw new Error("PortPos Live checkout runs from the production backend with the merchant keys. Switch to Sandbox in manager settings to test the full flow here.");
      }
      const unpaid = await unpaidOrders(ctx, r.id, args.tableNo, args.customerPhone);
      if (unpaid.length === 0) throw new Error("No running bill for this table yet.");
      const subtotal = unpaid.reduce((sum, o) => sum + o.total, 0);
      const coupon = await resolveCoupon(ctx, r, args.couponCode, subtotal);
      const charityAmt = r.charityEnabled === 1 ? args.charityAmount : 0;
      const amount = args.shareAmount > 0
        ? args.shareAmount + args.tipAmount + charityAmt
        : Math.max(1, billTotals(subtotal, r.vatRate, r.serviceRate, 0).total - (coupon?.discount ?? 0)) + args.tipAmount + charityAmt;
      const db = ctx.db<typeof schema>();
      // Supersede any earlier pending attempt for this table.
      await db.update(schema.paymentAttempts)
        .set({ status: "cancelled", failureReason: "Superseded by a new payment attempt", updatedAt: new Date() })
        .where(and(
          eq(schema.paymentAttempts.restaurantId, r.id),
          eq(schema.paymentAttempts.tableNo, args.tableNo),
          eq(schema.paymentAttempts.status, "pending"),
        ));
      const token = randomToken();
      const [attempt] = await db.insert(schema.paymentAttempts).values({
        restaurantId: r.id, tableNo: args.tableNo, invoiceNo: "", amount,
        provider: "portpos", status: "pending", mode: "sandbox",
        sessionTokenHash: await hashToken(token),
        customerPhone: args.customerPhone, couponCode: coupon?.offer.code ?? "",
        tipAmount: args.tipAmount, charityAmount: charityAmt,
        shareAmount: args.shareAmount, payerName: args.payerName,
      }).returning();
      if (!attempt) throw new Error("Could not start the payment.");
      const now = new Date();
      const invoiceNo = `INV-${dhakaStamp(now).dateCompact}-PP${String(attempt.id).padStart(4, "0")}`;
      await db.update(schema.paymentAttempts).set({ invoiceNo })
        .where(eq(schema.paymentAttempts.id, attempt.id));
      ctx.invalidateQueries();
      return {
        attemptId: attempt.id, invoiceNo, tableNo: args.tableNo, amount,
        mode: "sandbox" as const, sessionToken: token,
        feeCard: portposFee(r, "card", amount),
        feeMfs: portposFee(r, "bkash", amount),
        expiresInMinutes: 30,
      };
    },
  }),

  verifyPortPosPayment: defineAction({
    description: "PortPos callback verification (sandbox simulation): checks tenant, table-session token, amount and invoice server-side; only then marks the bill paid. Failed/cancelled attempts are recorded and the bill stays unpaid.",
    request: z.object({
      restaurantId: restaurantIdField,
      attemptId: z.number().int().positive(),
      tableNo: z.number().int().min(0).max(999),
      sessionToken: z.string().trim().min(8).max(200),
      invoiceNo: z.string().trim().min(1).max(60),
      amount: z.number().int().min(1).max(10000000),
      outcome: z.enum(["success", "failed", "cancelled"]),
      method: z.enum(["card", "bkash", "nagad", "netbanking"]),
    }),
    response: z.object({
      status: z.enum(["success", "failed", "cancelled"]),
      bill: billSchema.nullable(),
      message: z.string(),
    }),
    async handler(ctx, args) {
      const r = await getRestaurant(ctx, args.restaurantId);
      args.tableNo = resolveTableAlias(r, args.tableNo);
      const db = ctx.db<typeof schema>();
      const [attempt] = await db.select().from(schema.paymentAttempts)
        .where(eq(schema.paymentAttempts.id, args.attemptId)).limit(1);
      if (!attempt || attempt.restaurantId !== r.id) throw new Error("Payment attempt not found.");
      if (attempt.tableNo !== args.tableNo) throw new Error("Payment does not belong to this table.");
      if ((await hashToken(args.sessionToken)) !== attempt.sessionTokenHash) {
        throw new Error("Table session verification failed. Please start the payment again from your table.");
      }
      if (attempt.invoiceNo !== args.invoiceNo) throw new Error("Invoice mismatch — payment not accepted.");
      if (attempt.amount !== args.amount) throw new Error("Amount mismatch — payment not accepted.");
      if (attempt.status === "success" && attempt.billId) {
        const [bill] = await db.select().from(schema.bills)
          .where(eq(schema.bills.id, attempt.billId)).limit(1);
        return {
          status: "success" as const,
          bill: bill ? billOut(bill) : null,
          message: "Payment already verified for this bill.",
        };
      }
      if (attempt.status !== "pending") {
        throw new Error("This payment attempt is closed. Please try paying again.");
      }
      if (Date.now() - attempt.createdAt.getTime() > 30 * 60 * 1000) {
        await db.update(schema.paymentAttempts)
          .set({ status: "failed", failureReason: "Payment session expired", updatedAt: new Date() })
          .where(eq(schema.paymentAttempts.id, attempt.id));
        ctx.invalidateQueries();
        throw new Error("Payment session expired. Please start again.");
      }
      const providerTxnId = `SBX-PP-${attempt.id}-${randomToken().slice(0, 6).toUpperCase()}`;
      if (args.outcome !== "success") {
        await db.update(schema.paymentAttempts).set({
          status: args.outcome, method: args.method, providerTxnId,
          failureReason: args.outcome === "cancelled"
            ? "Customer cancelled at PortPos checkout"
            : "Payment failed at PortPos checkout",
          updatedAt: new Date(),
        }).where(eq(schema.paymentAttempts.id, attempt.id));
        ctx.invalidateQueries();
        return {
          status: args.outcome, bill: null,
          message: args.outcome === "cancelled"
            ? "Payment cancelled — your bill is still open. You can try again."
            : "Payment failed — your bill is still open. You can try again.",
        };
      }
      if (attempt.shareAmount > 0) {
        const feeAmount = portposFee(r, args.method, attempt.amount);
        const result = await recordShare(ctx, r, {
          tableNo: args.tableNo, payerName: attempt.payerName, amount: attempt.shareAmount,
          tipAmount: attempt.tipAmount, charityAmount: attempt.charityAmount,
          method: PORTPOS_METHOD_LABEL[args.method], provider: "portpos",
          providerTxnId, customerPhone: attempt.customerPhone,
        });
        await db.update(schema.paymentAttempts).set({
          status: "success", method: args.method, providerTxnId,
          feeAmount, netAmount: attempt.amount - feeAmount,
          billId: result.bill?.id ?? null, updatedAt: new Date(),
        }).where(eq(schema.paymentAttempts.id, attempt.id));
        ctx.invalidateQueries();
        return {
          status: "success" as const, bill: result.bill,
          message: result.bill
            ? `Share verified — full bill settled, ${result.bill.invoiceNo}.`
            : `Share verified via PortPos. Remaining balance ৳${result.remaining}.`,
        };
      }
      // Recompute the running bill: it must still match the intent amount.
      const unpaid = await unpaidOrders(ctx, r.id, args.tableNo, attempt.customerPhone);
      const subtotal = unpaid.reduce((sum, o) => sum + o.total, 0);
      const coupon = attempt.couponCode
        ? await resolveCoupon(ctx, r, attempt.couponCode, subtotal).catch(() => null)
        : await resolveCoupon(ctx, r, "", subtotal);
      const currentTotal = Math.max(1, billTotals(subtotal, r.vatRate, r.serviceRate, 0).total - (coupon?.discount ?? 0)) + attempt.tipAmount + attempt.charityAmount;
      if (unpaid.length === 0 || currentTotal !== attempt.amount) {
        await db.update(schema.paymentAttempts).set({
          status: "failed", method: args.method, providerTxnId,
          failureReason: "Bill changed after payment started (amount mismatch)",
          updatedAt: new Date(),
        }).where(eq(schema.paymentAttempts.id, attempt.id));
        ctx.invalidateQueries();
        throw new Error("Your bill changed while paying, so this payment was not accepted. Please pay the updated bill.");
      }
      const feeAmount = portposFee(r, args.method, attempt.amount);
      const bill = await settleTableBill(ctx, {
        restaurant: r, tableNo: args.tableNo,
        method: PORTPOS_METHOD_LABEL[args.method], tendered: attempt.amount,
        discountPct: 0, provider: "portpos", providerTxnId, feeAmount,
        invoiceNo: attempt.invoiceNo, customerPhone: attempt.customerPhone,
        couponCode: coupon?.offer.code ?? "", couponDiscount: coupon?.discount ?? 0,
        tipAmount: attempt.tipAmount, charityAmount: attempt.charityAmount,
      });
      await db.update(schema.paymentAttempts).set({
        status: "success", method: args.method, providerTxnId,
        feeAmount, netAmount: attempt.amount - feeAmount,
        billId: bill.id, updatedAt: new Date(),
      }).where(eq(schema.paymentAttempts.id, attempt.id));
      ctx.invalidateQueries();
      return {
        status: "success" as const, bill,
        message: `Payment verified — ${bill.invoiceNo} paid via PortPos (${PORTPOS_METHOD_LABEL[args.method]}).`,
      };
    },
  }),

  /* ---------- Table pre-booking (guest request → manager confirms by phone) ---------- */
  createBooking: defineAction({
    description: "Guest table pre-booking request from the public restaurant page (no login): name, phone, date, time, guests, occasion, preferred table. The manager calls the customer to confirm.",
    request: z.object({
      restaurantId: restaurantIdField,
      customerName: z.string().trim().min(1).max(60),
      customerPhone: z.string().trim().min(6).max(20),
      bookingDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      bookingTime: z.string().regex(/^\d{2}:\d{2}$/),
      guests: z.number().int().min(1).max(100).default(2),
      occasion: z.string().trim().max(160).default(""),
      preferredTable: z.number().int().min(1).max(999).nullable().default(null),
      surprise: z.boolean().default(false),
    }),
    response: z.object({ bookingCode: z.string(), message: z.string() }),
    async handler(ctx, args) {
      const r = await getRestaurant(ctx, args.restaurantId);
      assertTenantOpen(r);
      rateLimit(`booking:${r.id}:${args.customerPhone}`, 5, 60 * 60 * 1000);
      args.customerName = cleanText(args.customerName, 60);
      args.occasion = cleanText(args.occasion, 160);
      if (!planOf(r).games) throw new Error("Table booking is on the Standard and Premium plans.");
      const when = new Date(`${args.bookingDate}T${args.bookingTime}:00`);
      if (Number.isNaN(when.getTime()) || when.getTime() < Date.now() - 60 * 60 * 1000) {
        throw new Error("Please choose a future date and time for the booking.");
      }
      const blocked = bookingBlocked(r);
      if (blocked.includes(args.bookingDate) || blocked.includes(`${args.bookingDate} ${args.bookingTime}`)) {
        throw new Error("Bookings are closed for that date/time. Please choose another slot or call the restaurant.");
      }
      if (specialClosedDates(r).includes(args.bookingDate)) {
        throw new Error("The restaurant is closed on that day. Please choose another date.");
      }
      if (args.preferredTable) {
        args.preferredTable = resolveTableAlias(r, args.preferredTable);
        assertTable(r, args.preferredTable);
        const db0 = ctx.db<typeof schema>();
        const [trow] = await db0.select().from(schema.restaurantTables)
          .where(and(
            eq(schema.restaurantTables.restaurantId, r.id),
            eq(schema.restaurantTables.tableNo, args.preferredTable),
          )).limit(1);
        if (trow && args.guests > trow.seats) {
          throw new Error(
            `Table ${args.preferredTable}-এ ${trow.seats} জনের seat আছে, ${args.guests} জনের জন্য বড় টেবিল বেছে নিন।`,
          );
        }
      }
      const db = ctx.db<typeof schema>();
      const [by = "", bm = "", bd = ""] = args.bookingDate.split("-");
      const base = `BK-${bd}${bm}${by.slice(2)}-${args.bookingTime.replace(":", "")}`;
      const existing = await db.select().from(schema.bookings)
        .where(eq(schema.bookings.restaurantId, r.id));
      const taken = new Set(existing.map((b) => b.bookingCode));
      let bookingCode = base;
      let n = 2;
      while (taken.has(bookingCode)) bookingCode = `${base}-${n++}`;
      await db.insert(schema.bookings).values({
        restaurantId: r.id, bookingCode,
        customerName: args.customerName, customerPhone: args.customerPhone,
        bookingDate: args.bookingDate, bookingTime: args.bookingTime,
        guests: args.guests, occasion: args.occasion, surprise: args.surprise ? 1 : 0,
        preferredTable: args.preferredTable, status: "pending",
      });
      ctx.invalidateQueries();
      return {
        bookingCode,
        message: `Booking request ${bookingCode} received. ${r.name} will call ${args.customerPhone} to confirm your table.`,
      };
    },
  }),

  updateBookingStatus: defineAction({
    description: "Manager updates a booking request: confirm, decline, reschedule (new date/time), completed, or no-show.",
    request: z.object({
      restaurantId: restaurantIdField,
      pin: z.string().trim().min(1).max(12),
      bookingId: z.number().int().positive(),
      status: z.enum(["pending", "confirmed", "declined", "completed", "no_show"]),
      bookingDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      bookingTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const r = await requirePin(ctx, args.restaurantId, "manager", args.pin);
      const db = ctx.db<typeof schema>();
      const [booking] = await db.select().from(schema.bookings)
        .where(and(eq(schema.bookings.id, args.bookingId), eq(schema.bookings.restaurantId, r.id)))
        .limit(1);
      if (!booking) throw new Error("Booking not found.");
      await db.update(schema.bookings).set({
        status: args.status,
        bookingDate: args.bookingDate ?? booking.bookingDate,
        bookingTime: args.bookingTime ?? booking.bookingTime,
        updatedAt: new Date(),
      }).where(eq(schema.bookings.id, booking.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  /* ---------- Staff ---------- */
  verifyPin: defineAction({
    description: "Checks the manager PIN for one restaurant (customer and chef screens need no login).",
    request: z.object({
      restaurantId: restaurantIdField,
      role: z.enum(["manager"]).default("manager"),
      pin: z.string().trim().min(1).max(12),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      await requirePin(ctx, args.restaurantId, args.role, args.pin);
      return { ok: true };
    },
  }),

  getKitchenState: defineAction({
    description: "Kitchen display for one tenant (no login — runs on a kitchen tablet): active order queue with items and notes, no prices or sales.",
    request: z.object({ restaurantId: restaurantIdField }),
    response: z.object({
      brand: brandSchema,
      tenant: tenantSchema,
      orders: z.array(z.object({
        id: z.number(), orderCode: z.string(), tableNo: z.number(),
        status: z.enum(["placed", "cooking", "ready", "served", "cancelled"]),
        note: z.string(), createdAt: z.string(), prepMinutes: z.number(), extraMinutes: z.number(),
        orderType: z.enum(["dine_in", "parcel", "delivery"]), platform: z.string(),
        externalRef: z.string(), customerName: z.string(),
        customerPhone: z.string(), pickupAt: z.string().nullable(),
        items: z.array(z.object({ name: z.string(), qty: z.number(), modifierLabel: z.string() })),
      })),
    }),
    async handler(ctx, args) {
      const r = await getRestaurant(ctx, args.restaurantId);
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.orders)
        .where(and(
          eq(schema.orders.restaurantId, r.id),
          inArray(schema.orders.status, ["placed", "cooking", "ready"]),
        ))
        .orderBy(asc(schema.orders.id)).limit(60);
      const full = await withItems(ctx, rows);
      return {
        brand: await brandOut(ctx, r),
        tenant: tenantOut(r),
        orders: full.map((o) => ({
          id: o.id, orderCode: o.orderCode, tableNo: o.tableNo, status: o.status, note: o.note,
          createdAt: o.createdAt, prepMinutes: o.prepMinutes, extraMinutes: o.extraMinutes, orderType: o.orderType,
          platform: o.platform, externalRef: o.externalRef,
          customerName: o.customerName, customerPhone: o.customerPhone,
          pickupAt: o.pickupAt,
          items: o.items.map((i) => ({ name: i.name, qty: i.qty, modifierLabel: i.modifierLabel })),
        })),
      };
    },
  }),

  updateOrderStatus: defineAction({
    description: "Advances an order placed → cooking → ready → served from the kitchen display (no login, tenant-scoped).",
    request: z.object({
      restaurantId: restaurantIdField,
      orderId: z.number().int().positive(),
      status: z.enum(["cooking", "ready", "served", "cancelled"]),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const r = await getRestaurant(ctx, args.restaurantId);
      assertTenantOpen(r);
      const db = ctx.db<typeof schema>();
      const [order] = await db.select().from(schema.orders)
        .where(and(eq(schema.orders.id, args.orderId), eq(schema.orders.restaurantId, r.id)))
        .limit(1);
      if (!order) throw new Error("Order not found.");
      const allowed: Record<string, string[]> = {
        placed: ["cooking", "cancelled"],
        cooking: ["ready", "cancelled"],
        ready: ["served"],
        served: [],
        cancelled: [],
      };
      if (!allowed[order.status]?.includes(args.status)) {
        throw new Error(`Order is ${order.status}; it cannot move to ${args.status}.`);
      }
      await db.update(schema.orders)
        .set({ status: args.status, updatedAt: new Date() })
        .where(eq(schema.orders.id, args.orderId));
      if (args.status === "served") await deductStockForOrder(ctx, order);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  getManagerState: defineAction({
    description: "Manager dashboard for one tenant: profile, plan/subscription, sales split cash vs online, orders, menu, waiter calls, payment records and attempts, PortPos config (masked keys), games.",
    request: z.object({ restaurantId: restaurantIdField, pin: z.string().trim().min(1).max(12) }),
    response: z.object({
      brand: brandSchema,
      tenant: tenantSchema,
      profile: z.object({
        name: z.string(), tagline: z.string(), ownerName: z.string(), phone: z.string(),
        address: z.string(), area: z.string(), city: z.string(),
        facebookUrl: z.string(), openingHours: z.string(), slug: z.string(),
        baseColor: z.string(), logoUrl: z.string(), tableCount: z.number(),
        parcelFee: z.number(),
        hours: z.record(z.string(), dayHoursSchema),
        specialClosedDates: z.array(z.string()),
        allowPreorder: z.boolean(), gamesEnabled: z.boolean(), readingEnabled: z.boolean(), reviewsEnabled: z.boolean(), referralCode: z.string(),
        wifiSsid: z.string(),
        bookingBlocked: z.array(z.string()),
        charityEnabled: z.boolean(), charityFundName: z.string(), charityMessage: z.string(), receiptWidth: z.number(), receiptFont: z.string(),
      }),
      billing: billingRatesSchema,
      bills: z.array(billSchema),
      paymentAttempts: z.array(paymentAttemptSchema),
      portpos: z.object({
        status: portposStatusSchema,
        mode: z.enum(["sandbox", "live"]),
        merchantKeyMasked: z.string(), appKeyMasked: z.string(),
        hasMerchantKey: z.boolean(), hasAppKey: z.boolean(),
        cardFeeRate: z.number(), mfsFeeRate: z.number(), fixedFee: z.number(),
      }),
      orderBaseUrl: z.string(),
      pinIsDefault: z.boolean(),
      demoMode: z.boolean(),
      tableTokens: z.array(z.object({ tableNo: z.number(), token: z.string() })),
      parcelToken: z.string(),
      broadcasts: z.array(broadcastSchema),
      menu: z.array(menuItemSchema),
      categories: z.array(menuCategorySchema),
      orders: z.array(orderSchema),
      waiterCalls: z.array(waiterCallSchema),
      waiterCallHistory: z.array(waiterCallSchema),
      gameLeaderboard: z.array(tableRankSchema),
      gameRewards: z.array(z.object({
        id: z.number(), tableNo: z.number(), note: z.string(),
        honoured: z.boolean(), createdAt: z.string(),
      })),
      todaySales: z.number(),
      todayCashSales: z.number(),
      todayOnlineSales: z.number(),
      todayFees: z.number(),
      todayNet: z.number(),
      todayOrders: z.number(),
      todayPaidOrders: z.number(),
      bookings: z.array(bookingSchema),
      pendingBookings: z.number(),
      offers: z.array(offerSchema),
      reviews: z.object({
        average: z.number(), count: z.number(), lowCount: z.number(),
        recent: z.array(z.object({
          id: z.number(), tableNo: z.number(), rating: z.number(),
          comment: z.string(), orderCode: z.string(), createdAt: z.string(),
        })),
      }),
      suggestions: z.array(suggestionSchema),
      stock: z.array(z.object({
        id: z.number(), name: z.string(), qty: z.number(), unit: z.string(),
        threshold: z.number(), low: z.boolean(), unitPrice: z.number(),
      })),
      recipes: z.array(z.object({
        menuItemId: z.number(), stockItemId: z.number(), qty: z.number(),
      })),
      plateCosts: z.array(z.object({
        menuItemId: z.number(), name: z.string(), price: z.number(),
        plateCost: z.number(), foodCostPct: z.number(),
      })),
      wastage: z.array(z.object({
        id: z.number(), itemName: z.string(), qty: z.number(), unit: z.string(),
        reason: z.string(), createdAt: z.string(),
      })),
      staffList: z.array(z.object({
        id: z.number(), name: z.string(), role: z.string(), phone: z.string(),
        monthlySalary: z.number(), active: z.boolean(),
        todayStatus: z.string(), monthPaid: z.number(),
      })),
      salaryRecords: z.array(z.object({
        id: z.number(), staffId: z.number(), month: z.string(), amount: z.number(),
        kind: z.string(), note: z.string(), createdAt: z.string(),
      })),
      branches: z.array(z.object({
        id: z.number(), name: z.string(), slug: z.string(),
        plan: z.enum(["starter", "growth", "pro"]),
        status: z.enum(["trial", "active", "expired", "suspended"]),
        todaySales: z.number(), todayOrders: z.number(),
      })),
      commissionTotal: z.number(),
      tables: z.array(z.object({
        tableNo: z.number(), seats: z.number(), zone: z.string(),
        tableId: z.string(), floorNo: z.number(), floorLabel: z.string(),
        status: z.enum(["free", "occupied", "reserved", "bill_pending", "cleaning"]),
        cleaningSince: z.number(),
        guestsToday: z.number(),
      })),
      contacts: z.array(z.object({ name: z.string(), phone: z.string(), source: z.string() })),
      tipsToday: z.number(), tipsMonth: z.number(), charity: charityBoardSchema,
      cashPending: z.array(z.object({
        tableNo: z.number(), amount: z.number(), tipAmount: z.number(),
        charityAmount: z.number(), orderCodes: z.array(z.string()),
      })),
      pendingShares: z.array(sharePaymentSchema.extend({ tableNo: z.number() })),
      zToday: z.object({
        salesTotal: z.number(), cashExpected: z.number(), onlineTotal: z.number(),
        discountTotal: z.number(), vatTotal: z.number(), bills: z.number(),
        closed: z.boolean(), cashCounted: z.number(),
      }),
      topItems: z.array(z.object({ name: z.string(), qty: z.number(), revenue: z.number() })),
      salesByHour: z.array(z.object({ hour: z.number(), total: z.number() })),
      salesByDay: z.array(z.object({ day: z.string(), total: z.number() })),
    }),
    async handler(ctx, args) {
      const r = await requirePin(ctx, args.restaurantId, "manager", args.pin);
      const db = ctx.db<typeof schema>();
      const menu = await db.select().from(schema.menuItems)
        .where(eq(schema.menuItems.restaurantId, r.id))
        .orderBy(asc(schema.menuItems.sort), asc(schema.menuItems.id));
      const rows = await db.select().from(schema.orders)
        .where(eq(schema.orders.restaurantId, r.id))
        .orderBy(desc(schema.orders.id)).limit(100);
      const calls = await db.select().from(schema.waiterCalls)
        .where(and(eq(schema.waiterCalls.restaurantId, r.id), inArray(schema.waiterCalls.status, ["waiting", "acknowledged"])))
        .orderBy(asc(schema.waiterCalls.id));
      const callHistory = await db.select().from(schema.waiterCalls)
        .where(eq(schema.waiterCalls.restaurantId, r.id))
        .orderBy(desc(schema.waiterCalls.id)).limit(30);
      const startOfDay = new Date();
      startOfDay.setHours(0, 0, 0, 0);
      const today = rows.filter((o) => o.createdAt >= startOfDay && o.status !== "cancelled");
      const billRows = await db.select().from(schema.bills)
        .where(eq(schema.bills.restaurantId, r.id))
        .orderBy(desc(schema.bills.id)).limit(100);
      const todayBills = billRows.filter((b) => b.createdAt >= startOfDay);
      const attemptRows = await db.select().from(schema.paymentAttempts)
        .where(eq(schema.paymentAttempts.restaurantId, r.id))
        .orderBy(desc(schema.paymentAttempts.id)).limit(30);
      const brand = await brandOut(ctx, r);
      const offerRows = await db.select().from(schema.offers)
        .where(eq(schema.offers.restaurantId, r.id)).orderBy(asc(schema.offers.id));
      const reviewRows = await db.select().from(schema.reviews)
        .where(eq(schema.reviews.restaurantId, r.id))
        .orderBy(desc(schema.reviews.id)).limit(100);
      const stockRows = await db.select().from(schema.stockItems)
        .where(eq(schema.stockItems.restaurantId, r.id)).orderBy(asc(schema.stockItems.name));
      const itemRows = await db.select().from(schema.orderItems);
      const tenantOrderIds = new Set(rows.map((o) => o.id));
      const itemAgg = new Map<string, { name: string; qty: number; revenue: number }>();
      for (const i of itemRows) {
        if (!tenantOrderIds.has(i.orderId)) continue;
        const prev = itemAgg.get(i.name) ?? { name: i.name, qty: 0, revenue: 0 };
        prev.qty += i.qty; prev.revenue += i.qty * i.price;
        itemAgg.set(i.name, prev);
      }
      const recipeRows = await db.select().from(schema.recipes)
        .where(eq(schema.recipes.restaurantId, r.id));
      const stockById = new Map(stockRows.map((x) => [x.id, x]));
      const plateCosts = menu.map((m) => {
        const cost = recipeRows.filter((x) => x.menuItemId === m.id)
          .reduce((sum, x) => sum + x.qty * (stockById.get(x.stockItemId)?.unitPrice ?? 0), 0);
        return {
          menuItemId: m.id, name: m.name, price: m.price,
          plateCost: Math.round(cost),
          foodCostPct: m.price > 0 ? Math.round((cost / m.price) * 1000) / 10 : 0,
        };
      }).filter((x) => x.plateCost > 0);
      const wastageRows = await db.select().from(schema.wastageLog)
        .where(eq(schema.wastageLog.restaurantId, r.id))
        .orderBy(desc(schema.wastageLog.id)).limit(30);
      const staffRows = await db.select().from(schema.staff)
        .where(eq(schema.staff.restaurantId, r.id)).orderBy(asc(schema.staff.name));
      const todayKey = dateKey(new Date());
      const monthKey = todayKey.slice(0, 7);
      const attRows = await db.select().from(schema.attendance)
        .where(and(eq(schema.attendance.restaurantId, r.id), eq(schema.attendance.attDate, todayKey)));
      const salaryRows = await db.select().from(schema.salaryRecords)
        .where(eq(schema.salaryRecords.restaurantId, r.id))
        .orderBy(desc(schema.salaryRecords.id)).limit(60);
      const group = r.ownerGroup || r.phone.replace(/[^0-9]/g, "");
      const allTenants = await db.select().from(schema.restaurants);
      const branchTenants = group
        ? allTenants.filter((t) => (t.ownerGroup || t.phone.replace(/[^0-9]/g, "")) === group)
        : [r];
      const branches = [];
      for (const b of branchTenants) {
        const bBills = await db.select().from(schema.bills)
          .where(eq(schema.bills.restaurantId, b.id));
        const bOrders = await db.select().from(schema.orders)
          .where(eq(schema.orders.restaurantId, b.id));
        branches.push({
          id: b.id, name: b.name, slug: b.slug, plan: b.plan, status: effectiveStatus(b),
          todaySales: bBills.filter((x) => x.createdAt >= startOfDay).reduce((sum, x) => sum + x.total, 0),
          todayOrders: bOrders.filter((x) => x.createdAt >= startOfDay && x.status !== "cancelled").length,
        });
      }
      const bookingRowsAll = await db.select().from(schema.bookings)
        .where(eq(schema.bookings.restaurantId, r.id))
        .orderBy(desc(schema.bookings.id)).limit(60);
      const tableRows = await db.select().from(schema.restaurantTables)
        .where(eq(schema.restaurantTables.restaurantId, r.id))
        .orderBy(asc(schema.restaurantTables.tableNo));
      const todayBookings = bookingRowsAll.filter(
        (b) => b.bookingDate === todayKey && b.status === "confirmed",
      );
      const tableNos = tableRows.length > 0
        ? tableRows.map((x) => x.tableNo)
        : Array.from({ length: r.tableCount }, (_, i) => i + 1);
      const tablesOut = tableNos.map((tableNo) => {
        const row = tableRows.find((x) => x.tableNo === tableNo);
        const tableOrders = rows.filter((o) => o.tableNo === tableNo && o.orderType === "dine_in"
          && !o.paid && o.status !== "cancelled");
        const billPending = tableOrders.some((o) => o.cashPending === 1);
        const occupied = tableOrders.some((o) => o.status !== "served");
        const cleaning = !occupied && !billPending && (row?.needsCleaningSince ?? 0) > 0;
        const reserved = todayBookings.some((b) => b.preferredTable === tableNo);
        return {
          tableNo,
          tableId: tableIdOf(r, tableNo),
          floorNo: row?.floorNo ?? Math.floor(tableNo / 100),
          floorLabel: row?.floorLabel || floorLabelOf(r, tableNo),
          seats: row?.seats ?? 4,
          zone: row?.zone ?? "",
          cleaningSince: row?.needsCleaningSince ?? 0,
          status: (billPending ? "bill_pending" : occupied ? "occupied" : cleaning ? "cleaning" : reserved ? "reserved" : "free") as "free" | "occupied" | "reserved" | "bill_pending" | "cleaning",
          guestsToday: todayBookings.filter((b) => b.preferredTable === tableNo)
            .reduce((sum, b) => sum + b.guests, 0),
        };
      });
      const commissionTotal = rows.filter((o) => o.orderType === "delivery")
        .reduce((sum, o) => sum + Math.round((o.total * o.commissionPct) / 100), 0);
      const contactMap = new Map<string, { name: string; phone: string; source: string }>();
      for (const b of bookingRowsAll) {
        if (b.customerPhone) contactMap.set(b.customerPhone, { name: b.customerName, phone: b.customerPhone, source: "Booking" });
      }
      for (const o of rows) {
        if (o.customerPhone && (o.orderType === "parcel" || o.orderType === "delivery")) {
          contactMap.set(o.customerPhone, { name: o.customerName, phone: o.customerPhone, source: o.orderType === "parcel" ? "Parcel" : "Delivery" });
        }
      }
      const closureRows = await db.select().from(schema.dayClosures)
        .where(and(eq(schema.dayClosures.restaurantId, r.id), eq(schema.dayClosures.closeDate, todayKey)))
        .orderBy(desc(schema.dayClosures.id)).limit(1);
      const hourAgg = new Map<number, number>();
      const dayAgg = new Map<string, number>();
      for (const b of billRows) {
        hourAgg.set(b.createdAt.getHours(), (hourAgg.get(b.createdAt.getHours()) ?? 0) + b.total);
        const day = b.createdAt.toISOString().slice(0, 10);
        dayAgg.set(day, (dayAgg.get(day) ?? 0) + b.total);
      }
      return {
        brand,
        tenant: tenantOut(r),
        profile: {
          name: r.name, tagline: r.tagline, ownerName: r.ownerName, phone: r.phone,
          address: r.address, area: r.area, city: r.city,
          facebookUrl: r.facebookUrl, openingHours: r.openingHours, slug: r.slug,
          baseColor: r.baseColor, logoUrl: brand.logoUrl, tableCount: r.tableCount, parcelFee: r.parcelFee,
          hours: parseHours(r), specialClosedDates: specialClosedDates(r),
          allowPreorder: r.allowPreorder === 1, gamesEnabled: r.gamesEnabled === 1, readingEnabled: r.readingEnabled === 1, reviewsEnabled: r.reviewsEnabled === 1, referralCode: r.referralCode,
          wifiSsid: r.wifiSsid,
          bookingBlocked: bookingBlocked(r),
          charityEnabled: r.charityEnabled === 1, charityFundName: r.charityFundName, charityMessage: r.charityMessage, receiptWidth: [58, 76, 80, 110, 210].includes(r.receiptWidth) ? r.receiptWidth : 80, receiptFont: r.receiptFont,
        },
        billing: { vatRate: r.vatRate, serviceRate: r.serviceRate, parcelFee: r.parcelFee },
        bills: billRows.map(billOut),
        paymentAttempts: attemptRows.map((a) => ({
          id: a.id, tableNo: a.tableNo, invoiceNo: a.invoiceNo, amount: a.amount,
          provider: a.provider, status: a.status, providerTxnId: a.providerTxnId,
          method: a.method, feeAmount: a.feeAmount, netAmount: a.netAmount,
          mode: a.mode, failureReason: a.failureReason,
          createdAt: a.createdAt.toISOString(),
        })),
        portpos: {
          status: portposStatus(r),
          mode: r.portposMode,
          merchantKeyMasked: maskKey(r.portposMerchantKey),
          appKeyMasked: maskKey(r.portposAppKey),
          hasMerchantKey: !!r.portposMerchantKey,
          hasAppKey: !!r.portposAppKey,
          cardFeeRate: r.portposCardFeeRate,
          mfsFeeRate: r.portposMfsFeeRate,
          fixedFee: r.portposFixedFee,
        },
        orderBaseUrl: r.orderBaseUrl,
        pinIsDefault: secretMatches(r.managerPin, "1234"),
        demoMode: DEMO_SLUGS.has(r.slug),
        tableTokens: tablesOut.map((t) => ({ tableNo: t.tableNo, token: tableToken(r, t.tableNo) })),
        parcelToken: tableToken(r, 0),
        broadcasts: await recentBroadcasts(ctx),
        menu: await menuListOut(ctx, menu),
        categories: await categoriesOut(ctx, r.id),
        orders: await withItems(ctx, rows),
        waiterCalls: calls.map(waiterCallOut),
        waiterCallHistory: callHistory.map(waiterCallOut),
        gameLeaderboard: planOf(r).crossTable ? await tableLeaderboard(ctx, r.id) : [],
        gameRewards: (await db.select().from(schema.gameRewards)
          .where(eq(schema.gameRewards.restaurantId, r.id))
          .orderBy(desc(schema.gameRewards.id)).limit(20))
          .map((g) => ({
            id: g.id, tableNo: g.tableNo, note: g.note,
            honoured: g.honoured === 1, createdAt: g.createdAt.toISOString(),
          })),
        todaySales: todayBills.reduce((sum, b) => sum + b.total, 0),
        todayCashSales: todayBills.filter((b) => b.method === "Cash")
          .reduce((sum, b) => sum + b.total, 0),
        todayOnlineSales: todayBills.filter((b) => b.provider === "portpos")
          .reduce((sum, b) => sum + b.total, 0),
        todayFees: todayBills.reduce((sum, b) => sum + b.feeAmount, 0),
        todayNet: todayBills.reduce((sum, b) => sum + (b.netAmount > 0 ? b.netAmount : b.total - b.feeAmount), 0),
        todayOrders: today.length,
        todayPaidOrders: todayBills.length,
        bookings: (await db.select().from(schema.bookings)
          .where(eq(schema.bookings.restaurantId, r.id))
          .orderBy(desc(schema.bookings.id)).limit(60)).map(bookingOut),
        pendingBookings: (await db.select().from(schema.bookings)
          .where(and(
            eq(schema.bookings.restaurantId, r.id),
            eq(schema.bookings.status, "pending"),
          ))).length,
        offers: offerRows.map(offerOut),
        suggestions: (await db.select().from(schema.suggestions)
          .where(and(
            eq(schema.suggestions.restaurantId, r.id),
            eq(schema.suggestions.category, "restaurant"),
          ))
          .orderBy(desc(schema.suggestions.id)).limit(50))
          .map((x) => suggestionOut(x, r.name)),
        reviews: {
          average: reviewRows.length
            ? Math.round((reviewRows.reduce((sum, x) => sum + x.rating, 0) / reviewRows.length) * 10) / 10
            : 0,
          count: reviewRows.length,
          lowCount: reviewRows.filter((x) => x.rating <= 2).length,
          recent: reviewRows.slice(0, 20).map((x) => ({
            id: x.id, tableNo: x.tableNo, rating: x.rating, comment: x.comment,
            orderCode: x.orderCode, createdAt: x.createdAt.toISOString(),
          })),
        },
        stock: stockRows.map((x) => ({
          id: x.id, name: x.name, qty: x.qty, unit: x.unit,
          threshold: x.threshold, low: x.qty <= x.threshold, unitPrice: x.unitPrice,
        })),
        recipes: recipeRows.map((x) => ({ menuItemId: x.menuItemId, stockItemId: x.stockItemId, qty: x.qty })),
        plateCosts,
        wastage: wastageRows.map((x) => ({
          id: x.id, itemName: x.itemName, qty: x.qty, unit: x.unit,
          reason: x.reason, createdAt: x.createdAt.toISOString(),
        })),
        staffList: staffRows.map((x) => ({
          id: x.id, name: x.name, role: x.role, phone: x.phone,
          monthlySalary: x.monthlySalary, active: x.active === 1,
          todayStatus: attRows.find((a) => a.staffId === x.id)?.status ?? "",
          monthPaid: salaryRows.filter((y) => y.staffId === x.id && y.month === monthKey)
            .reduce((sum, y) => sum + y.amount, 0),
        })),
        salaryRecords: salaryRows.map((x) => ({
          id: x.id, staffId: x.staffId, month: x.month, amount: x.amount,
          kind: x.kind, note: x.note, createdAt: x.createdAt.toISOString(),
        })),
        branches,
        commissionTotal,
        tables: tablesOut,
        contacts: [...contactMap.values()].slice(0, 40),
        tipsToday: todayBills.reduce((sum, b) => sum + b.tipAmount, 0),
        tipsMonth: billRows
          .filter((b) => b.createdAt.toISOString().slice(0, 7) === monthKey)
          .reduce((sum, b) => sum + b.tipAmount, 0),
        charity: await charityBoard(ctx, r),
        cashPending: [...new Set(rows.filter((o) => o.cashPending === 1 && !o.paid).map((o) => o.tableNo))]
          .map((tableNo) => {
            const pending = rows.filter((o) => o.tableNo === tableNo && o.cashPending === 1 && !o.paid);
            const unpaidTable = rows.filter((o) => o.tableNo === tableNo && !o.paid && o.status !== "cancelled");
            const subtotal = unpaidTable.reduce((sum, o) => sum + o.total, 0);
            const first = pending[0];
            return {
              tableNo,
              amount: billTotals(subtotal, r.vatRate, r.serviceRate, 0).total
                + (first?.pendingTip ?? 0) + (first?.pendingCharity ?? 0),
              tipAmount: first?.pendingTip ?? 0,
              charityAmount: first?.pendingCharity ?? 0,
              orderCodes: pending.map((o) => o.orderCode).filter(Boolean),
            };
          }),
        pendingShares: (await db.select().from(schema.sharePayments)
          .where(and(
            eq(schema.sharePayments.restaurantId, r.id),
            eq(schema.sharePayments.provider, "cash_pending"),
          )).orderBy(asc(schema.sharePayments.id)).catch(() => []))
          .map((x) => ({
            id: x.id, tableNo: x.tableNo, payerName: x.payerName, amount: x.amount,
            tipAmount: x.tipAmount, charityAmount: x.charityAmount, method: x.method,
            providerTxnId: x.providerTxnId, createdAt: x.createdAt.toISOString(),
          })),
        zToday: {
          salesTotal: todayBills.reduce((sum, b) => sum + b.total, 0),
          cashExpected: todayBills.filter((b) => b.method === "Cash").reduce((sum, b) => sum + b.total, 0),
          onlineTotal: todayBills.filter((b) => b.provider === "portpos").reduce((sum, b) => sum + b.total, 0),
          discountTotal: todayBills.reduce((sum, b) => sum + b.discountAmount, 0),
          vatTotal: todayBills.reduce((sum, b) => sum + b.vatAmount, 0),
          bills: todayBills.length,
          closed: closureRows.length > 0,
          cashCounted: closureRows[0]?.cashCounted ?? 0,
        },
        topItems: [...itemAgg.values()].sort((a, b) => b.qty - a.qty).slice(0, 8),
        salesByHour: [...hourAgg.entries()].map(([hour, total]) => ({ hour, total }))
          .sort((a, b) => a.hour - b.hour),
        salesByDay: [...dayAgg.entries()].map(([day, total]) => ({ day, total }))
          .sort((a, b) => a.day.localeCompare(b.day)).slice(-7),
      };
    },
  }),


  addCharitySpending: defineAction({
    description: "Manager records charity fund spending (feeding poor people): date, amount, how many people fed, note. Shown on the public charity board for transparency.",
    request: z.object({
      restaurantId: restaurantIdField,
      pin: z.string().trim().min(1).max(12),
      spendDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      amount: z.number().int().min(1).max(10000000),
      meals: z.number().int().min(0).max(100000).default(0),
      note: z.string().trim().max(200).default(""),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const r = await requirePin(ctx, args.restaurantId, "manager", args.pin);
      const db = ctx.db<typeof schema>();
      await db.insert(schema.charitySpending).values({
        restaurantId: r.id, spendDate: args.spendDate, amount: args.amount,
        meals: args.meals, note: args.note,
      });
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  acknowledgeWaiterCall: defineAction({
    description: "Manager/waiter acknowledges a waiter call (alarm stops, call stays open until Done; manager PIN required).",
    request: z.object({
      restaurantId: restaurantIdField,
      pin: z.string().trim().min(1).max(12),
      callId: z.number().int().positive(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const r = await requirePin(ctx, args.restaurantId, "manager", args.pin);
      const db = ctx.db<typeof schema>();
      await db.update(schema.waiterCalls)
        .set({ status: "acknowledged", acknowledgedAt: new Date() })
        .where(and(eq(schema.waiterCalls.id, args.callId), eq(schema.waiterCalls.restaurantId, r.id)));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  resolveWaiterCall: defineAction({
    description: "Marks a waiter call as attended/done (manager PIN required, tenant-scoped); the row stays as call history.",
    request: z.object({
      restaurantId: restaurantIdField,
      pin: z.string().trim().min(1).max(12),
      callId: z.number().int().positive(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const r = await requirePin(ctx, args.restaurantId, "manager", args.pin);
      const db = ctx.db<typeof schema>();
      await db.update(schema.waiterCalls).set({ status: "done", resolvedAt: new Date() })
        .where(and(eq(schema.waiterCalls.id, args.callId), eq(schema.waiterCalls.restaurantId, r.id)));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  saveMenuItem: defineAction({
    description: "Adds or edits a menu item for one tenant (manager PIN required).",
    request: z.object({
      restaurantId: restaurantIdField,
      pin: z.string().trim().min(1).max(12),
      id: z.number().int().positive().nullable().default(null),
      name: z.string().trim().min(1).max(80),
      category: categoryNameField,
      description: z.string().trim().max(160).default(""),
      price: z.number().int().min(1).max(100000),
      rating: z.number().min(0).max(5).default(4.5),
      prepMinutes: z.number().int().min(1).max(120).default(15),
      available: z.boolean().default(true),
      spiceLevel: z.enum(["none", "mild", "medium", "hot"]).default("none"),
      allergyTags: z.string().trim().max(120).default(""),
      variants: z.array(z.object({
        name: z.string().trim().min(1).max(40),
        priceDelta: z.number().int().min(-100000).max(100000).default(0),
      })).max(8).default([]),
      addons: z.array(z.object({
        name: z.string().trim().min(1).max(40),
        price: z.number().int().min(0).max(100000).default(0),
      })).max(12).default([]),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const r = await requirePin(ctx, args.restaurantId, "manager", args.pin);
      const db = ctx.db<typeof schema>();
      const category = await ensureCategoryName(ctx, r.id, args.category);
      const values = {
        name: args.name, category, description: args.description,
        price: args.price, rating: args.rating, prepMinutes: args.prepMinutes,
        available: args.available ? 1 : 0,
        spiceLevel: args.spiceLevel, allergyTags: args.allergyTags,
        variantsJson: JSON.stringify(args.variants),
        addonsJson: JSON.stringify(args.addons),
      };
      if (args.id) {
        await db.update(schema.menuItems).set(values)
          .where(and(eq(schema.menuItems.id, args.id), eq(schema.menuItems.restaurantId, r.id)));
        ctx.invalidateQueries();
        return { id: args.id };
      }
      const all = await db.select().from(schema.menuItems)
        .where(eq(schema.menuItems.restaurantId, r.id));
      const [row] = await db.insert(schema.menuItems)
        .values({ ...values, restaurantId: r.id, sort: all.length }).returning();
      if (!row) throw new Error("Could not save the item.");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  bulkAddMenuItems: defineAction({
    description: "Bulk-adds menu items for one tenant from onboarding rows or a pasted list (manager PIN required).",
    request: z.object({
      restaurantId: restaurantIdField,
      pin: z.string().trim().min(1).max(12),
      items: z.array(z.object({
        name: z.string().trim().min(1).max(80),
        category: categoryNameField.default("Bangla"),
        description: z.string().trim().max(160).default(""),
        price: z.number().int().min(1).max(100000),
        prepMinutes: z.number().int().min(1).max(120).default(15),
      })).min(1).max(50),
    }),
    response: z.object({ added: z.number() }),
    async handler(ctx, args) {
      const r = await requirePin(ctx, args.restaurantId, "manager", args.pin);
      const db = ctx.db<typeof schema>();
      const items = [];
      for (const item of args.items) {
        items.push({ ...item, category: await ensureCategoryName(ctx, r.id, item.category) });
      }
      const all = await db.select().from(schema.menuItems)
        .where(eq(schema.menuItems.restaurantId, r.id));
      await db.insert(schema.menuItems).values(
        items.map((item, i) => ({
          restaurantId: r.id, name: item.name, category: item.category,
          description: item.description, price: item.price, rating: 4.5,
          prepMinutes: item.prepMinutes, available: 1, sort: all.length + i,
        })),
      );
      ctx.invalidateQueries();
      return { added: args.items.length };
    },
  }),


  saveMenuCategory: defineAction({
    description: "Manager adds a new menu category or renames one (renaming also moves its items to the new name).",
    request: z.object({
      restaurantId: restaurantIdField,
      pin: z.string().trim().min(1).max(12),
      id: z.number().int().positive().nullable().default(null),
      name: categoryNameField,
    }),
    response: z.object({ id: z.number(), name: z.string() }),
    async handler(ctx, args) {
      const r = await requirePin(ctx, args.restaurantId, "manager", args.pin);
      const db = ctx.db<typeof schema>();
      const rows = await ensureCategories(ctx, r.id);
      const clash = rows.find((c) => c.id !== args.id
        && c.name.toLowerCase() === args.name.toLowerCase());
      if (clash) throw new Error(`"${clash.name}" category already exists.`);
      if (args.id) {
        const current = rows.find((c) => c.id === args.id);
        if (!current) throw new Error("Category not found.");
        await db.update(schema.menuCategories).set({ name: args.name })
          .where(and(eq(schema.menuCategories.id, args.id), eq(schema.menuCategories.restaurantId, r.id)));
        if (current.name !== args.name) {
          await db.update(schema.menuItems).set({ category: args.name })
            .where(and(eq(schema.menuItems.restaurantId, r.id), eq(schema.menuItems.category, current.name)));
        }
        ctx.invalidateQueries();
        return { id: args.id, name: args.name };
      }
      const [row] = await db.insert(schema.menuCategories)
        .values({ restaurantId: r.id, name: args.name, sort: rows.length }).returning();
      if (!row) throw new Error("Could not add the category.");
      ctx.invalidateQueries();
      return { id: row.id, name: row.name };
    },
  }),

  deleteMenuCategory: defineAction({
    description: "Manager deletes a menu category; its items move to the chosen (or first remaining) category so nothing disappears from the menu.",
    request: z.object({
      restaurantId: restaurantIdField,
      pin: z.string().trim().min(1).max(12),
      id: z.number().int().positive(),
      moveToId: z.number().int().positive().nullable().default(null),
    }),
    response: z.object({ ok: z.literal(true), movedTo: z.string(), movedItems: z.number() }),
    async handler(ctx, args): Promise<{ ok: true; movedTo: string; movedItems: number }> {
      const r = await requirePin(ctx, args.restaurantId, "manager", args.pin);
      const db = ctx.db<typeof schema>();
      const rows = await ensureCategories(ctx, r.id);
      const target = rows.find((c) => c.id === args.id);
      if (!target) throw new Error("Category not found.");
      const rest = rows.filter((c) => c.id !== args.id);
      if (rest.length === 0) throw new Error("Keep at least one category — rename this one instead.");
      const dest = rest.find((c) => c.id === args.moveToId) ?? rest[0]!;
      const items = await db.select().from(schema.menuItems)
        .where(and(eq(schema.menuItems.restaurantId, r.id), eq(schema.menuItems.category, target.name)));
      if (items.length > 0) {
        await db.update(schema.menuItems).set({ category: dest.name })
          .where(and(eq(schema.menuItems.restaurantId, r.id), eq(schema.menuItems.category, target.name)));
      }
      await db.delete(schema.menuCategories)
        .where(and(eq(schema.menuCategories.id, args.id), eq(schema.menuCategories.restaurantId, r.id)));
      ctx.invalidateQueries();
      return { ok: true, movedTo: dest.name, movedItems: items.length };
    },
  }),

  reorderMenuCategories: defineAction({
    description: "Manager reorders menu categories; the customer menu chips follow this order.",
    request: z.object({
      restaurantId: restaurantIdField,
      pin: z.string().trim().min(1).max(12),
      orderedIds: z.array(z.number().int().positive()).min(1).max(60),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const r = await requirePin(ctx, args.restaurantId, "manager", args.pin);
      const db = ctx.db<typeof schema>();
      const rows = await ensureCategories(ctx, r.id);
      const known = new Set(rows.map((c) => c.id));
      const ordered = args.orderedIds.filter((id) => known.has(id));
      for (const c of rows) if (!ordered.includes(c.id)) ordered.push(c.id);
      for (let i = 0; i < ordered.length; i++) {
        await db.update(schema.menuCategories).set({ sort: i })
          .where(and(eq(schema.menuCategories.id, ordered[i]!), eq(schema.menuCategories.restaurantId, r.id)));
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  updateBrandColor: defineAction({
    description: "Manager saves the brand colour theme on its own (one base colour, all shades derived); applies to customer, chef, manager, bills and QR cards.",
    request: z.object({
      restaurantId: restaurantIdField,
      pin: z.string().trim().min(1).max(12),
      baseColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    }),
    response: z.object({ ok: z.literal(true), baseColor: z.string() }),
    async handler(ctx, args): Promise<{ ok: true; baseColor: string }> {
      const r = await requirePin(ctx, args.restaurantId, "manager", args.pin);
      const db = ctx.db<typeof schema>();
      await db.update(schema.restaurants).set({ baseColor: args.baseColor })
        .where(eq(schema.restaurants.id, r.id));
      ctx.invalidateQueries();
      return { ok: true, baseColor: args.baseColor };
    },
  }),

  deleteMenuItem: defineAction({
    description: "Removes a menu item from one tenant (manager PIN required).",
    request: z.object({
      restaurantId: restaurantIdField,
      pin: z.string().trim().min(1).max(12),
      id: z.number().int().positive(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const r = await requirePin(ctx, args.restaurantId, "manager", args.pin);
      const db = ctx.db<typeof schema>();
      await db.delete(schema.menuItems)
        .where(and(eq(schema.menuItems.id, args.id), eq(schema.menuItems.restaurantId, r.id)));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  uploadLogo: defineAction({
    description: "Uploads the restaurant logo image (manager PIN required); stored server-side and shown in customer menu, receipts and QR cards.",
    request: z.object({
      restaurantId: restaurantIdField,
      pin: z.string().trim().min(1).max(12),
      dataBase64: z.string().min(10).max(4000000),
      mimeType: z.string().trim().max(60),
    }),
    response: z.object({ logoUrl: z.string() }),
    async handler(ctx, args) {
      const r = await requirePin(ctx, args.restaurantId, "manager", args.pin);
      if (!["image/png", "image/jpeg", "image/webp", "image/gif"].includes(args.mimeType)) {
        throw new Error("Logo must be a PNG, JPG, WEBP or GIF image.");
      }
      const binary = atob(args.dataBase64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      if (bytes.length > 2_500_000) throw new Error("Logo image is too large (max about 2.5 MB).");
      const ext = args.mimeType.split("/")[1] ?? "png";
      const key = `logo-${r.id}-${Date.now()}.${ext}`;
      await ctx.blobs.put(key, bytes, { contentType: args.mimeType });
      const db = ctx.db<typeof schema>();
      await db.update(schema.restaurants).set({ logoBlobKey: key })
        .where(eq(schema.restaurants.id, r.id));
      ctx.invalidateQueries();
      return { logoUrl: await ctx.blobs.getUrl(key) };
    },
  }),

  uploadMenuItemImage: defineAction({
    description: "Uploads or replaces a menu item's optional food photo (manager PIN required); shown on the customer menu only when set.",
    request: z.object({
      restaurantId: restaurantIdField,
      pin: z.string().trim().min(1).max(12),
      menuItemId: z.number().int().positive(),
      dataBase64: z.string().min(10).max(4000000),
      mimeType: z.string().trim().max(60),
    }),
    response: z.object({ imageUrl: z.string() }),
    async handler(ctx, args) {
      const r = await requirePin(ctx, args.restaurantId, "manager", args.pin);
      if (!["image/png", "image/jpeg", "image/webp", "image/gif"].includes(args.mimeType)) {
        throw new Error("Food photo must be a PNG, JPG, WEBP or GIF image.");
      }
      const db = ctx.db<typeof schema>();
      const [item] = await db.select().from(schema.menuItems)
        .where(and(eq(schema.menuItems.id, args.menuItemId), eq(schema.menuItems.restaurantId, r.id))).limit(1);
      if (!item) throw new Error("Menu item not found.");
      const binary = atob(args.dataBase64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      if (bytes.length > 2_500_000) throw new Error("Food photo is too large (max about 2.5 MB).");
      const ext = args.mimeType.split("/")[1] ?? "jpg";
      const key = `menu-${r.id}-${item.id}-${Date.now()}.${ext}`;
      await ctx.blobs.put(key, bytes, { contentType: args.mimeType });
      await db.update(schema.menuItems).set({ imageBlobKey: key })
        .where(eq(schema.menuItems.id, item.id));
      ctx.invalidateQueries();
      return { imageUrl: await ctx.blobs.getUrl(key) };
    },
  }),

  removeMenuItemImage: defineAction({
    description: "Removes a menu item's food photo (manager PIN required); the item then shows without any image.",
    request: z.object({
      restaurantId: restaurantIdField,
      pin: z.string().trim().min(1).max(12),
      menuItemId: z.number().int().positive(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const r = await requirePin(ctx, args.restaurantId, "manager", args.pin);
      const db = ctx.db<typeof schema>();
      await db.update(schema.menuItems).set({ imageBlobKey: "" })
        .where(and(eq(schema.menuItems.id, args.menuItemId), eq(schema.menuItems.restaurantId, r.id)));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  updateSettings: defineAction({
    description: "Updates one tenant's profile: name, tagline, contact, address, hours, Facebook, brand colour, tables (plan-limited), QR base URL, VAT/service and staff PINs (manager PIN required).",
    request: z.object({
      restaurantId: restaurantIdField,
      pin: z.string().trim().min(1).max(12),
      restaurantName: z.string().trim().min(1).max(60),
      tagline: z.string().trim().max(120).default(""),
      ownerName: z.string().trim().max(60).default(""),
      phone: z.string().trim().max(20).default(""),
      address: z.string().trim().max(160).default(""),
      area: z.string().trim().max(60).default(""),
      city: z.string().trim().max(60).default(""),
      facebookUrl: z.string().trim().max(200).default(""),
      openingHours: z.string().trim().max(80).default(""),
      baseColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
      tableCount: z.number().int().min(1).max(999).default(10),
      orderBaseUrl: z.string().trim().max(300).default(""),
      managerPin: z.string().trim().max(12).default(""),
      vatRate: z.number().min(0).max(50).default(5),
      serviceRate: z.number().min(0).max(50).default(0),
      parcelFee: z.number().int().min(0).max(1000).default(20),
      hoursJson: z.string().max(2000).default(""),
      specialClosedJson: z.string().max(2000).default("[]"),
      allowPreorder: z.boolean().default(false),
      gamesEnabled: z.boolean().default(true),
      readingEnabled: z.boolean().default(true),
      reviewsEnabled: z.boolean().default(true),
      charityEnabled: z.boolean().default(true),
      charityFundName: z.string().trim().max(60).default("মানবিক ফান্ড"),
      charityMessage: z.string().trim().max(200).default(""),
      receiptWidth: z.union([z.literal(58), z.literal(76), z.literal(80), z.literal(110), z.literal(210)]).default(80),
      receiptFont: z.enum(["small", "normal", "large"]).default("normal"),
      wifiSsid: z.string().trim().max(60).default(""),
      bookingBlockedJson: z.string().max(2000).default("[]"),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const current = await requirePin(ctx, args.restaurantId, "manager", args.pin);
      if (args.managerPin && args.managerPin.length < 4) throw new Error("Manager PIN must be at least 4 characters.");
      if (args.managerPin && WEAK_PINS.has(args.managerPin)) throw new Error("Please choose a stronger manager PIN — not 1234 or another common PIN.");
      if (args.orderBaseUrl && !/^https:\/\/[^\s]+$/.test(args.orderBaseUrl)) {
        throw new Error("Public ordering link must be a full https:// address (your production domain).");
      }
      const maxTables = planOf(current).maxTables;
      if (current.floorMode !== "multi" && args.tableCount > maxTables) {
        throw new Error(`The ${current.plan} plan allows up to ${maxTables} tables. Upgrade the plan for more tables.`);
      }
      const db = ctx.db<typeof schema>();
      await db.update(schema.restaurants).set({
        name: args.restaurantName,
        slug: current.slug || await uniqueSlug(ctx, args.restaurantName, current.id),
        tagline: args.tagline, ownerName: args.ownerName, phone: args.phone,
        address: args.address, area: args.area, city: args.city,
        facebookUrl: args.facebookUrl, openingHours: args.openingHours,
        baseColor: args.baseColor,
        tableCount: current.floorMode === "multi" ? current.tableCount : args.tableCount,
        orderBaseUrl: args.orderBaseUrl,
        managerPin: args.managerPin ? hashSecret(args.managerPin) : current.managerPin,
        vatRate: args.vatRate, serviceRate: args.serviceRate, parcelFee: args.parcelFee,
        hoursJson: args.hoursJson, specialClosedJson: args.specialClosedJson,
        allowPreorder: args.allowPreorder ? 1 : 0,
        gamesEnabled: args.gamesEnabled ? 1 : 0,
        readingEnabled: args.readingEnabled ? 1 : 0,
        reviewsEnabled: args.reviewsEnabled ? 1 : 0,
        charityEnabled: args.charityEnabled ? 1 : 0,
        charityFundName: args.charityFundName || "মানবিক ফান্ড",
        charityMessage: args.charityMessage,
        receiptWidth: args.receiptWidth,
        receiptFont: args.receiptFont,
        wifiSsid: args.wifiSsid,
        bookingBlockedJson: args.bookingBlockedJson,
      }).where(eq(schema.restaurants.id, current.id));
      // Keep table rows in step with the profile, preserving seats/zone.
      // Multi-floor layouts are managed in Tables & QR, never wiped here.
      if (current.floorMode !== "multi") {
        const existingTables = await db.select().from(schema.restaurantTables)
          .where(eq(schema.restaurantTables.restaurantId, current.id));
        await db.delete(schema.restaurantTables)
          .where(eq(schema.restaurantTables.restaurantId, current.id));
        await db.insert(schema.restaurantTables).values(
          Array.from({ length: args.tableCount }, (_, i) => {
            const prev = existingTables.find((x) => x.tableNo === i + 1);
            return {
              restaurantId: current.id, tableNo: i + 1,
              label: `Table T${i + 1}`,
              seats: prev?.seats ?? 4, zone: prev?.zone ?? "",
              floorNo: 0, floorLabel: "",
              needsCleaningSince: prev?.needsCleaningSince ?? 0,
            };
          }),
        );
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  updatePortPosSettings: defineAction({
    description: "Updates one tenant's PortPos config (manager PIN required): sandbox/live mode, merchant/app keys stored server-side only (blank keeps existing), and fee rates.",
    request: z.object({
      restaurantId: restaurantIdField,
      pin: z.string().trim().min(1).max(12),
      mode: z.enum(["sandbox", "live"]),
      merchantKey: z.string().trim().max(200).default(""),
      appKey: z.string().trim().max(200).default(""),
      clearKeys: z.boolean().default(false),
      cardFeeRate: z.number().min(0).max(20).default(2.5),
      mfsFeeRate: z.number().min(0).max(20).default(2.2),
      fixedFee: z.number().int().min(0).max(100).default(1),
    }),
    response: z.object({ ok: z.literal(true), status: portposStatusSchema }),
    async handler(ctx, args): Promise<{ ok: true; status: "not_connected" | "sandbox" | "live" }> {
      const current = await requirePin(ctx, args.restaurantId, "manager", args.pin);
      const merchantKey = args.clearKeys ? "" : (args.merchantKey || current.portposMerchantKey);
      const appKey = args.clearKeys ? "" : (args.appKey || current.portposAppKey);
      if (args.mode === "live" && (!merchantKey || !appKey)) {
        throw new Error("Live mode needs both the PortPos merchant key and app key. Add them, or stay in Sandbox.");
      }
      const db = ctx.db<typeof schema>();
      await db.update(schema.restaurants).set({
        portposMode: args.mode,
        portposMerchantKey: merchantKey,
        portposAppKey: appKey,
        portposCardFeeRate: args.cardFeeRate,
        portposMfsFeeRate: args.mfsFeeRate,
        portposFixedFee: args.fixedFee,
      }).where(eq(schema.restaurants.id, current.id));
      ctx.invalidateQueries();
      return {
        ok: true,
        status: args.mode === "sandbox" ? "sandbox" : "live",
      };
    },
  }),

  /* ---------- Expenses (manager only, per tenant) ---------- */
  getExpenses: defineAction({
    description: "Manager expense tracking for a month: expense list, summary by category, sales vs expenses profit view, unpaid/due reminders.",
    request: z.object({
      restaurantId: restaurantIdField,
      pin: z.string().trim().min(1).max(12),
      month: z.string().regex(/^\d{4}-\d{2}$/),
    }),
    response: z.object({
      expenses: z.array(z.object({
        id: z.number(), expenseDate: z.string(), category: z.string(),
        amount: z.number(), note: z.string(), supplier: z.string(),
        item: z.string(), qty: z.number(), unit: z.string(), unitPrice: z.number(),
        paid: z.boolean(), dueDate: z.string(), recurring: z.boolean(),
      })),
      summaryByCategory: z.array(z.object({ category: z.string(), total: z.number() })),
      totalExpenses: z.number(), paidExpenses: z.number(), unpaidExpenses: z.number(),
      salesThisMonth: z.number(), netProfit: z.number(),
      dueSoon: z.array(z.object({
        id: z.number(), category: z.string(), amount: z.number(), dueDate: z.string(), note: z.string(),
      })),
    }),
    async handler(ctx, args) {
      const r = await requirePin(ctx, args.restaurantId, "manager", args.pin);
      if (!planOf(r).games) throw new Error("Expense tracking is on the Standard and Premium plans.");
      const db = ctx.db<typeof schema>();
      const all = await db.select().from(schema.expenses)
        .where(eq(schema.expenses.restaurantId, r.id))
        .orderBy(desc(schema.expenses.id));
      const monthRows = all.filter((e) => e.expenseDate.startsWith(args.month));
      const byCat = new Map<string, number>();
      for (const e of monthRows) byCat.set(e.category, (byCat.get(e.category) ?? 0) + e.amount);
      const bills = await db.select().from(schema.bills)
        .where(eq(schema.bills.restaurantId, r.id));
      const salesThisMonth = bills
        .filter((b) => dateKey(b.createdAt).startsWith(args.month))
        .reduce((sum, b) => sum + b.total, 0);
      const totalExpenses = monthRows.reduce((sum, e) => sum + e.amount, 0);
      const today = dateKey(new Date());
      const in7 = dateKey(new Date(Date.now() + 7 * DAY));
      return {
        expenses: monthRows.map((e) => ({
          id: e.id, expenseDate: e.expenseDate, category: e.category,
          amount: e.amount, note: e.note, supplier: e.supplier,
          item: e.item, qty: e.qty, unit: e.unit, unitPrice: e.unitPrice,
          paid: e.paid === 1, dueDate: e.dueDate, recurring: e.recurring === 1,
        })),
        summaryByCategory: [...byCat.entries()]
          .map(([category, total]) => ({ category, total }))
          .sort((a, b) => b.total - a.total),
        totalExpenses,
        paidExpenses: monthRows.filter((e) => e.paid === 1).reduce((s2, e) => s2 + e.amount, 0),
        unpaidExpenses: monthRows.filter((e) => e.paid !== 1).reduce((s2, e) => s2 + e.amount, 0),
        salesThisMonth,
        netProfit: salesThisMonth - totalExpenses,
        dueSoon: all
          .filter((e) => e.paid !== 1 && e.dueDate && e.dueDate <= in7)
          .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
          .map((e) => ({
            id: e.id, category: e.category, amount: e.amount,
            dueDate: e.dueDate, note: e.note || (e.dueDate < today ? "Overdue" : "Due soon"),
          })),
      };
    },
  }),

  addExpense: defineAction({
    description: "Manager adds an expense: date, category, amount, note, supplier/item/qty/unit price for raw materials, paid/unpaid, due date and recurring flag.",
    request: z.object({
      restaurantId: restaurantIdField,
      pin: z.string().trim().min(1).max(12),
      expenseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      category: z.enum([
        "Raw materials", "Shop rent", "Electricity", "Gas", "Water",
        "Staff salary", "Internet", "Marketing", "Maintenance", "Other",
      ]),
      amount: z.number().int().min(1).max(10000000),
      note: z.string().trim().max(200).default(""),
      supplier: z.string().trim().max(80).default(""),
      item: z.string().trim().max(80).default(""),
      qty: z.number().min(0).max(100000).default(0),
      unit: z.string().trim().max(20).default(""),
      unitPrice: z.number().int().min(0).max(1000000).default(0),
      paid: z.boolean().default(true),
      dueDate: z.string().trim().max(10).default(""),
      recurring: z.boolean().default(false),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const r = await requirePin(ctx, args.restaurantId, "manager", args.pin);
      if (!planOf(r).games) throw new Error("Expense tracking is on the Standard and Premium plans.");
      const db = ctx.db<typeof schema>();
      const [row] = await db.insert(schema.expenses).values({
        restaurantId: r.id, expenseDate: args.expenseDate, category: args.category,
        amount: args.amount, note: args.note, supplier: args.supplier,
        item: args.item, qty: args.qty, unit: args.unit, unitPrice: args.unitPrice,
        paid: args.paid ? 1 : 0, dueDate: args.dueDate,
        recurring: args.recurring ? 1 : 0,
      }).returning();
      if (!row) throw new Error("Could not save the expense.");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  updateExpense: defineAction({
    description: "Manager marks an expense paid/unpaid or deletes it.",
    request: z.object({
      restaurantId: restaurantIdField,
      pin: z.string().trim().min(1).max(12),
      expenseId: z.number().int().positive(),
      action: z.enum(["markPaid", "markUnpaid", "delete"]),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const r = await requirePin(ctx, args.restaurantId, "manager", args.pin);
      if (!planOf(r).games) throw new Error("Expense tracking is on the Standard and Premium plans.");
      const db = ctx.db<typeof schema>();
      const where = and(
        eq(schema.expenses.id, args.expenseId),
        eq(schema.expenses.restaurantId, r.id),
      );
      if (args.action === "delete") {
        await db.delete(schema.expenses).where(where);
      } else {
        await db.update(schema.expenses)
          .set({ paid: args.action === "markPaid" ? 1 : 0 })
          .where(where);
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  /* ---------- Waiting games (all plans; cross-table on Pro) ---------- */
  getGames: defineAction({
    description: "Waiting-games data for one tenant: this table's player scoreboard, cross-table quiz leaderboard (Pro), and memory best scores.",
    request: z.object({ restaurantId: restaurantIdField, tableNo: tableNoField }),
    response: z.object({
      tableScores: z.array(gameScoreSchema),
      leaderboard: z.array(tableRankSchema),
      challenge: z.array(tableRankSchema),
      memoryBest: z.number(),
    }),
    async handler(ctx, args) {
      const r = await getRestaurant(ctx, args.restaurantId);
      args.tableNo = resolveTableAlias(r, args.tableNo);
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.gameScores)
        .where(and(eq(schema.gameScores.restaurantId, r.id), eq(schema.gameScores.tableNo, args.tableNo)))
        .orderBy(desc(schema.gameScores.score)).limit(30);
      const memory = rows.filter((g) => g.game === "memory");
      return {
        tableScores: rows.map((g) => ({
          id: g.id, tableNo: g.tableNo, playerName: g.playerName,
          game: g.game, score: g.score, createdAt: g.createdAt.toISOString(),
        })),
        leaderboard: planOf(r).crossTable ? await tableLeaderboard(ctx, r.id) : [],
        challenge: planOf(r).crossTable ? await tableLeaderboard(ctx, r.id, "ttt") : [],
        memoryBest: memory.length ? Math.max(...memory.map((g) => g.score)) : 0,
      };
    },
  }),

  submitGameScore: defineAction({
    description: "Saves a waiting-game score for a player at a table (all plans; cross-table ranking is Premium).",
    request: z.object({
      restaurantId: restaurantIdField,
      tableNo: tableNoField,
      playerName: z.string().trim().min(1).max(30),
      game: z.enum(["memory", "tap", "quiz", "ludo", "chess", "ttt"]),
      score: z.number().int().min(0).max(100000),
      tableToken: z.string().trim().max(40).default(""),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const r = await getRestaurant(ctx, args.restaurantId);
      args.tableNo = resolveTableAlias(r, args.tableNo);
      assertTenantOpen(r);
      assertTable(r, args.tableNo);
      assertTableToken(r, args.tableNo, args.tableToken);
      rateLimit(`game:${r.id}:${args.tableNo}`, 30, 10 * 60 * 1000);
      const db = ctx.db<typeof schema>();
      const [row] = await db.insert(schema.gameScores).values({
        restaurantId: r.id, tableNo: args.tableNo, playerName: cleanText(args.playerName, 30),
        game: args.game, score: args.score,
      }).returning();
      if (!row) throw new Error("Could not save the score.");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  honourGameReward: defineAction({
    description: "Manager records/honours the winning table's free-dessert reward.",
    request: z.object({
      restaurantId: restaurantIdField,
      pin: z.string().trim().min(1).max(12),
      tableNo: tableNoField,
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const r = await requirePin(ctx, args.restaurantId, "manager", args.pin);
      args.tableNo = resolveTableAlias(r, args.tableNo);
      const db = ctx.db<typeof schema>();
      await db.insert(schema.gameRewards)
        .values({ restaurantId: r.id, tableNo: args.tableNo, note: "Free dessert — quiz leaderboard winner", honoured: 1 });
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  resetDemoData: defineAction({
    description: "Manager: wipes this tenant's orders, bills, calls, payment attempts and game scores, then reseeds the demo menu and demo data.",
    request: z.object({ restaurantId: restaurantIdField, pin: z.string().trim().min(1).max(12) }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const r = await requirePin(ctx, args.restaurantId, "manager", args.pin);
      const db = ctx.db<typeof schema>();
      const tenantOrders = await db.select().from(schema.orders)
        .where(eq(schema.orders.restaurantId, r.id));
      if (tenantOrders.length > 0) {
        await db.delete(schema.orderItems)
          .where(inArray(schema.orderItems.orderId, tenantOrders.map((o) => o.id)));
      }
      await db.delete(schema.orders).where(eq(schema.orders.restaurantId, r.id));
      await db.delete(schema.bills).where(eq(schema.bills.restaurantId, r.id));
      await db.delete(schema.paymentAttempts).where(eq(schema.paymentAttempts.restaurantId, r.id));
      await db.delete(schema.waiterCalls).where(eq(schema.waiterCalls.restaurantId, r.id));
      await db.delete(schema.gameScores).where(eq(schema.gameScores.restaurantId, r.id));
      await db.delete(schema.gameRewards).where(eq(schema.gameRewards.restaurantId, r.id));
      await db.delete(schema.bookings).where(eq(schema.bookings.restaurantId, r.id));
      await db.delete(schema.expenses).where(eq(schema.expenses.restaurantId, r.id));
      await db.delete(schema.restaurantTables).where(eq(schema.restaurantTables.restaurantId, r.id));
      await db.delete(schema.menuItems).where(eq(schema.menuItems.restaurantId, r.id));
      await db.insert(schema.menuItems).values(
        SEED_MENU.map((m, i) => ({ ...m, restaurantId: r.id, available: 1, sort: i })),
      );
      await seedDemoData(ctx, r.id);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  /* ---------- Platform super admin (owner only) ---------- */
  getPlatformState: defineAction({
    description: "Super admin overview: KPIs (restaurants, active/trial/expired, MRR, today's orders, total sales processed), every tenant with plan/status/dates/activity, expiring-soon list, and subscription payment history.",
    request: z.object({ pin: z.string().trim().min(1).max(12) }),
    response: z.object({
      kpis: z.object({
        totalRestaurants: z.number(), active: z.number(), trial: z.number(),
        expired: z.number(), suspended: z.number(), mrr: z.number(),
        todayOrders: z.number(), totalSalesProcessed: z.number(),
        subscriptionRevenueThisMonth: z.number(), setupFeesCollected: z.number(), setupFeesPending: z.number(),
      }),
      tenants: z.array(z.object({
        id: z.number(), slug: z.string(), name: z.string(), ownerName: z.string(),
        phone: z.string(), area: z.string(), city: z.string(), baseColor: z.string(),
        plan: z.enum(["starter", "growth", "pro"]), planPrice: z.number(),
        status: z.enum(["trial", "active", "expired", "suspended"]),
        tableCount: z.number(), maxTables: z.number(),
        trialEndsAt: z.string(), subscriptionEndsAt: z.string(),
        billing: billingSchema,
        ordersToday: z.number(), salesToday: z.number(), salesThisMonth: z.number(),
        lastActiveAt: z.string(), setupFee: z.number(), setupFeePaid: z.boolean(),
        referralCode: z.string(), referredByCode: z.string(), referralCreditMonths: z.number(),
      })),
      expiringSoon: z.array(z.object({
        id: z.number(), name: z.string(), status: z.string(), endsAt: z.string(), daysLeft: z.number(),
        payBeforeAt: z.string(), amount: z.number(),
      })),
      inactive: z.array(z.object({
        id: z.number(), name: z.string(), lastActiveAt: z.string(), daysInactive: z.number(),
      })),
      paymentDue: z.array(z.object({
        id: z.number(), name: z.string(), reason: z.string(), amount: z.number(),
        payBeforeAt: z.string(),
      })),
      signupsByMonth: z.array(z.object({ month: z.string(), count: z.number() })),
      broadcasts: z.array(broadcastSchema),
      suggestions: z.array(suggestionSchema),
      printerRequests: z.array(z.object({
        id: z.number(), restaurantName: z.string(), sizeMm: z.number(),
        printerModel: z.string(), note: z.string(), status: z.string(), createdAt: z.string(),
      })),
      subscriptionPayments: z.array(z.object({
        id: z.number(), restaurantId: z.number(), restaurantName: z.string(),
        amount: z.number(), method: z.string(), months: z.number(),
        note: z.string(), createdAt: z.string(),
      })),
    }),
    async handler(ctx, args) {
      await requirePlatformPin(ctx, args.pin);
      const db = ctx.db<typeof schema>();
      const tenants = await db.select().from(schema.restaurants)
        .orderBy(asc(schema.restaurants.id));
      const allOrders = await db.select().from(schema.orders);
      const allBills = await db.select().from(schema.bills);
      const payments = await db.select().from(schema.subscriptionPayments)
        .orderBy(desc(schema.subscriptionPayments.id)).limit(50);
      const startOfDay = new Date(); startOfDay.setHours(0, 0, 0, 0);
      const startOfMonth = new Date(); startOfMonth.setDate(1); startOfMonth.setHours(0, 0, 0, 0);
      const now = Date.now();
      const tenantRows = tenants.map((r) => {
        const orders = allOrders.filter((o) => o.restaurantId === r.id);
        const bills = allBills.filter((b) => b.restaurantId === r.id);
        const lastActive = orders.reduce(
          (max, o) => Math.max(max, o.createdAt.getTime()), r.createdAt.getTime(),
        );
        return {
          id: r.id, slug: r.slug, name: r.name, ownerName: r.ownerName,
          phone: r.phone, area: r.area, city: r.city, baseColor: r.baseColor,
          plan: r.plan, planPrice: planOf(r).price, status: effectiveStatus(r),
          tableCount: r.tableCount, maxTables: planOf(r).maxTables,
          trialEndsAt: r.trialEndsAt.toISOString(),
          subscriptionEndsAt: r.subscriptionEndsAt.toISOString(),
          billing: billingOf(r),
          ordersToday: orders.filter((o) => o.createdAt >= startOfDay && o.status !== "cancelled").length,
          salesToday: bills.filter((b) => b.createdAt >= startOfDay).reduce((s, b) => s + b.total, 0),
          salesThisMonth: bills.filter((b) => b.createdAt >= startOfMonth).reduce((s, b) => s + b.total, 0),
          lastActiveAt: new Date(lastActive).toISOString(),
          setupFee: r.setupFee, setupFeePaid: r.setupFeePaid === 1,
          referralCode: r.referralCode, referredByCode: r.referredByCode,
          referralCreditMonths: r.referralCreditMonths,
        };
      });
      const expiringSoon = tenants
        .map((r) => {
          const billing = billingOf(r);
          return {
            id: r.id, name: r.name, status: billing.state,
            endsAt: billing.cycleEndsAt,
            daysLeft: billing.daysLeft,
            payBeforeAt: billing.payBeforeAt,
            amount: planOf(r).price,
          };
        })
        .filter((t) => (t.status === "trial" || t.status === "paid") && t.daysLeft <= 7)
        .sort((a, b) => a.daysLeft - b.daysLeft);
      const inactive = tenantRows
        .map((t) => ({
          id: t.id, name: t.name, lastActiveAt: t.lastActiveAt,
          daysInactive: Math.floor((now - new Date(t.lastActiveAt).getTime()) / DAY),
          status: t.status,
        }))
        .filter((t) => t.daysInactive >= 3 && t.status !== "suspended")
        .map(({ id, name, lastActiveAt, daysInactive }) => ({ id, name, lastActiveAt, daysInactive }))
        .sort((a, b) => b.daysInactive - a.daysInactive);
      const paymentDue = [
        ...tenants.filter((r) => r.setupFee > 0 && r.setupFeePaid !== 1)
          .map((r) => ({ id: r.id, name: r.name, reason: "Setup fee unpaid", amount: r.setupFee, payBeforeAt: "" })),
        // Prepaid: next month must be paid before the next cycle starts.
        ...expiringSoon.map((t) => ({
          id: t.id, name: t.name,
          reason: t.status === "trial"
            ? `Free trial ends in ${t.daysLeft} day(s) — first month must be paid in advance before the trial ends`
            : `Paid cycle ends in ${t.daysLeft} day(s) — next month must be paid in advance before it starts`,
          amount: t.amount, payBeforeAt: t.payBeforeAt,
        })),
        ...tenants.map((r) => ({ r, billing: billingOf(r) }))
          .filter(({ billing }) => billing.state === "grace" || billing.state === "suspended")
          .map(({ r, billing }) => ({
            id: r.id, name: r.name,
            reason: billing.state === "grace"
              ? `Next month not paid in advance — ordering paused, ${GRACE_DAYS}-day grace to pay`
              : "Suspended — advance payment overdue, ordering paused",
            amount: planOf(r).price, payBeforeAt: billing.payBeforeAt,
          })),
      ];
      const signupAgg = new Map<string, number>();
      for (const r of tenants) {
        const month = r.createdAt.toISOString().slice(0, 7);
        signupAgg.set(month, (signupAgg.get(month) ?? 0) + 1);
      }
      const signupsByMonth = [...signupAgg.entries()]
        .map(([month, count]) => ({ month, count }))
        .sort((a, b) => a.month.localeCompare(b.month)).slice(-12);
      const nameById = new Map(tenants.map((r) => [r.id, r.name]));
      return {
        kpis: {
          totalRestaurants: tenants.length,
          active: tenantRows.filter((t) => t.status === "active").length,
          trial: tenantRows.filter((t) => t.status === "trial").length,
          expired: tenantRows.filter((t) => t.status === "expired").length,
          suspended: tenantRows.filter((t) => t.status === "suspended").length,
          mrr: tenantRows.filter((t) => t.status === "active")
            .reduce((s, t) => s + t.planPrice, 0),
          todayOrders: allOrders.filter((o) => o.createdAt >= startOfDay && o.status !== "cancelled").length,
          totalSalesProcessed: allBills.reduce((s, b) => s + b.total, 0),
          subscriptionRevenueThisMonth: payments
            .filter((p) => p.createdAt >= startOfMonth)
            .reduce((s, p) => s + p.amount, 0),
          setupFeesCollected: tenants.filter((r) => r.setupFeePaid === 1)
            .reduce((s, r) => s + r.setupFee, 0),
          setupFeesPending: tenants.filter((r) => r.setupFeePaid !== 1)
            .reduce((s, r) => s + r.setupFee, 0),
        },
        tenants: tenantRows,
        expiringSoon,
        inactive,
        paymentDue,
        signupsByMonth,
        broadcasts: await recentBroadcasts(ctx),
        suggestions: (await db.select().from(schema.suggestions)
          .where(eq(schema.suggestions.category, "platform"))
          .orderBy(desc(schema.suggestions.id)).limit(100))
          .map((x) => suggestionOut(x, nameById.get(x.restaurantId) ?? "")),
        printerRequests: (await db.select().from(schema.printerRequests)
          .orderBy(desc(schema.printerRequests.id)).limit(50).catch(() => []))
          .map((x) => ({
            id: x.id,
            restaurantName: tenants.find((t) => t.id === x.restaurantId)?.name ?? `#${x.restaurantId}`,
            sizeMm: x.sizeMm, printerModel: x.printerModel, note: x.note,
            status: x.status, createdAt: x.createdAt.toISOString(),
          })),
        subscriptionPayments: payments.map((p) => ({
          id: p.id, restaurantId: p.restaurantId,
          restaurantName: nameById.get(p.restaurantId) ?? `#${p.restaurantId}`,
          amount: p.amount, method: p.method, months: p.months, note: p.note,
          createdAt: p.createdAt.toISOString(),
        })),
      };
    },
  }),

  sendBroadcast: defineAction({
    description: "Platform owner sends an announcement to every restaurant manager dashboard (maintenance, new feature, offer).",
    request: z.object({
      pin: z.string().trim().min(1).max(12),
      title: z.string().trim().min(1).max(80),
      body: z.string().trim().min(1).max(300),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      await requirePlatformPin(ctx, args.pin);
      const db = ctx.db<typeof schema>();
      await db.insert(schema.broadcasts).values({
        title: cleanText(args.title, 80), body: cleanText(args.body, 300),
      });
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  getPlatformRestaurantDetail: defineAction({
    description: "Super admin read-only support view of one tenant: profile, menu, recent orders and bills. Tenant data is never changed from here.",
    request: z.object({
      pin: z.string().trim().min(1).max(12),
      restaurantId: z.number().int().positive(),
    }),
    response: z.object({
      brand: brandSchema,
      tenant: tenantSchema,
      profile: z.object({
        ownerName: z.string(), phone: z.string(), address: z.string(),
        area: z.string(), city: z.string(), facebookUrl: z.string(),
        openingHours: z.string(), createdAt: z.string(),
      }),
      menu: z.array(menuItemSchema),
      orders: z.array(orderSchema),
      bills: z.array(billSchema),
    }),
    async handler(ctx, args) {
      await requirePlatformPin(ctx, args.pin);
      const r = await getRestaurant(ctx, args.restaurantId);
      const db = ctx.db<typeof schema>();
      const menu = await db.select().from(schema.menuItems)
        .where(eq(schema.menuItems.restaurantId, r.id))
        .orderBy(asc(schema.menuItems.sort), asc(schema.menuItems.id));
      const rows = await db.select().from(schema.orders)
        .where(eq(schema.orders.restaurantId, r.id))
        .orderBy(desc(schema.orders.id)).limit(20);
      const billRows = await db.select().from(schema.bills)
        .where(eq(schema.bills.restaurantId, r.id))
        .orderBy(desc(schema.bills.id)).limit(20);
      return {
        brand: await brandOut(ctx, r),
        tenant: tenantOut(r),
        profile: {
          ownerName: r.ownerName, phone: r.phone, address: r.address,
          area: r.area, city: r.city, facebookUrl: r.facebookUrl,
          openingHours: r.openingHours, createdAt: r.createdAt.toISOString(),
        },
        menu: await menuListOut(ctx, menu),
        orders: await withItems(ctx, rows),
        bills: billRows.map(billOut),
      };
    },
  }),

  updateTenantSubscription: defineAction({
    description: "Super admin: activate/extend a tenant by N months, suspend, reactivate, or change its plan.",
    request: z.object({
      pin: z.string().trim().min(1).max(12),
      restaurantId: z.number().int().positive(),
      action: z.enum(["activate", "extend", "suspend", "reactivate", "changePlan"]),
      months: z.number().int().min(1).max(24).default(1),
      plan: z.enum(["starter", "growth", "pro"]).optional(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      await requirePlatformPin(ctx, args.pin);
      const r = await getRestaurant(ctx, args.restaurantId);
      const db = ctx.db<typeof schema>();
      if (args.action === "suspend") {
        await db.update(schema.restaurants).set({ status: "suspended" })
          .where(eq(schema.restaurants.id, r.id));
      } else if (args.action === "changePlan") {
        if (!args.plan) throw new Error("Choose a plan.");
        await db.update(schema.restaurants).set({
          plan: args.plan,
          tableCount: Math.min(r.tableCount, PLANS[args.plan].maxTables),
        }).where(eq(schema.restaurants.id, r.id));
      } else {
        const base = Math.max(Date.now(), r.subscriptionEndsAt.getTime());
        const credit = r.referralCreditMonths;
        const end = new Date(base + (args.months + credit) * 30 * DAY);
        await db.update(schema.restaurants)
          .set({ status: "active", subscriptionEndsAt: end, referralCreditMonths: 0 })
          .where(eq(schema.restaurants.id, r.id));
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  recordSubscriptionPayment: defineAction({
    description: "Super admin: records a tenant's PREPAID subscription payment (bKash/Nagad/cash manual record). Payment buys the next cycle: paying during trial/paid cycle stacks from the cycle end (advance), paying in grace starts a new cycle today. No postpaid.",
    request: z.object({
      pin: z.string().trim().min(1).max(12),
      restaurantId: z.number().int().positive(),
      amount: z.number().int().min(1).max(1000000),
      method: z.enum(["bKash", "Nagad", "Cash", "Bank"]).default("bKash"),
      months: z.number().int().min(1).max(24).default(1),
      note: z.string().trim().max(160).default(""),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      await requirePlatformPin(ctx, args.pin);
      const r = await getRestaurant(ctx, args.restaurantId);
      const db = ctx.db<typeof schema>();
      await db.insert(schema.subscriptionPayments).values({
        restaurantId: r.id, amount: args.amount, method: args.method,
        months: args.months, note: args.note,
      });
      const base = Math.max(Date.now(), r.subscriptionEndsAt.getTime());
      await db.update(schema.restaurants).set({
        status: "active",
        subscriptionEndsAt: new Date(base + (args.months + r.referralCreditMonths) * 30 * DAY),
        referralCreditMonths: 0,
      }).where(eq(schema.restaurants.id, r.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),
  saveOffer: defineAction({
    description: "Manager creates or edits an offer/coupon for one tenant (percent, flat, or free item value; code or auto-apply; validity and minimum order).",
    request: z.object({
      restaurantId: restaurantIdField,
      pin: z.string().trim().min(1).max(12),
      id: z.number().int().positive().nullable().default(null),
      title: z.string().trim().min(1).max(80),
      code: z.string().trim().max(40).default(""),
      kind: z.enum(["percent", "flat", "free_item"]).default("percent"),
      value: z.number().int().min(0).max(100000).default(0),
      minOrder: z.number().int().min(0).max(1000000).default(0),
      validFrom: z.string().trim().max(10).default(""),
      validTo: z.string().trim().max(10).default(""),
      autoApply: z.boolean().default(false),
      active: z.boolean().default(true),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const r = await requirePin(ctx, args.restaurantId, "manager", args.pin);
      const db = ctx.db<typeof schema>();
      const values = {
        title: args.title, code: args.code.toUpperCase(), kind: args.kind,
        value: args.value, minOrder: args.minOrder, validFrom: args.validFrom,
        validTo: args.validTo, autoApply: args.autoApply ? 1 : 0,
        active: args.active ? 1 : 0,
      };
      if (args.id) {
        await db.update(schema.offers).set(values)
          .where(and(eq(schema.offers.id, args.id), eq(schema.offers.restaurantId, r.id)));
        ctx.invalidateQueries();
        return { id: args.id };
      }
      const [row] = await db.insert(schema.offers)
        .values({ ...values, restaurantId: r.id }).returning();
      if (!row) throw new Error("Could not save the offer.");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  deleteOffer: defineAction({
    description: "Manager deletes an offer/coupon for one tenant.",
    request: z.object({
      restaurantId: restaurantIdField,
      pin: z.string().trim().min(1).max(12),
      id: z.number().int().positive(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const r = await requirePin(ctx, args.restaurantId, "manager", args.pin);
      const db = ctx.db<typeof schema>();
      await db.delete(schema.offers)
        .where(and(eq(schema.offers.id, args.id), eq(schema.offers.restaurantId, r.id)));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  submitReview: defineAction({
    description: "Guest leaves a private star rating and optional comment after eating; visible only to the manager.",
    request: z.object({
      restaurantId: restaurantIdField,
      tableNo: z.number().int().min(0).max(999).default(0),
      rating: z.number().int().min(1).max(5),
      comment: z.string().trim().max(300).default(""),
      orderCode: z.string().trim().max(40).default(""),
      tableToken: z.string().trim().max(40).default(""),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const r = await getRestaurant(ctx, args.restaurantId);
      args.tableNo = resolveTableAlias(r, args.tableNo);
      if (r.reviewsEnabled !== 1) throw new Error("Reviews are turned off for this restaurant.");
      if (args.tableNo > 0) assertTableToken(r, args.tableNo, args.tableToken);
      rateLimit(`review:${r.id}:${args.tableNo}`, 5, 60 * 60 * 1000);
      const db = ctx.db<typeof schema>();
      await db.insert(schema.reviews).values({
        restaurantId: r.id, tableNo: args.tableNo, rating: args.rating,
        comment: cleanText(args.comment, 300), orderCode: args.orderCode,
      });
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  submitSuggestion: defineAction({
    description: "Anonymous customer suggestion, no login/name/phone required: category restaurant goes privately to that restaurant's manager inbox, category platform goes to the Ei Bhai owner inbox. Optional rating and optional contact only if the customer chooses.",
    request: z.object({
      restaurantId: restaurantIdField,
      category: z.enum(["restaurant", "platform"]).default("restaurant"),
      rating: z.number().int().min(0).max(5).default(0),
      message: z.string().trim().min(3).max(1000),
      contact: z.string().trim().max(80).default(""),
      tableNo: z.number().int().min(0).max(999).default(0),
      tableToken: z.string().trim().max(40).default(""),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const r = await getRestaurant(ctx, args.restaurantId);
      const tableNo = resolveTableAlias(r, args.tableNo);
      if (tableNo > 0) assertTableToken(r, tableNo, args.tableToken);
      // Spam control keyed by restaurant only — nothing identifying stored.
      rateLimit(`suggestion:${r.id}`, 20, 60 * 60 * 1000);
      const message = cleanText(args.message, 1000);
      if (message.length < 3) throw new Error("Please write a little more so we can act on it.");
      const db = ctx.db<typeof schema>();
      await db.insert(schema.suggestions).values({
        restaurantId: r.id, category: args.category, rating: args.rating,
        message, contact: cleanText(args.contact, 80),
      });
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  updateSuggestionStatus: defineAction({
    description: "Manager marks a restaurant suggestion seen/resolved (manager PIN, own restaurant only), or platform owner marks a site suggestion seen/resolved (platform PIN).",
    request: z.object({
      restaurantId: restaurantIdField,
      pin: z.string().trim().min(1).max(12),
      id: z.number().int().positive(),
      status: z.enum(["new", "seen", "resolved"]),
      scope: z.enum(["manager", "platform"]).default("manager"),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const [row] = await db.select().from(schema.suggestions)
        .where(eq(schema.suggestions.id, args.id)).limit(1);
      if (!row) throw new Error("Suggestion not found.");
      if (args.scope === "platform") {
        await requirePlatformPin(ctx, args.pin);
        if (row.category !== "platform") throw new Error("That suggestion belongs to a restaurant inbox.");
      } else {
        const r = await requirePin(ctx, args.restaurantId, "manager", args.pin);
        if (row.category !== "restaurant" || row.restaurantId !== r.id) {
          throw new Error("That suggestion is not in your inbox.");
        }
      }
      await db.update(schema.suggestions).set({
        status: args.status,
        resolvedAt: args.status === "resolved" ? new Date() : null,
      }).where(eq(schema.suggestions.id, row.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  saveStockItem: defineAction({
    description: "Manager adds or edits a raw-material stock item with quantity, unit and low-stock threshold.",
    request: z.object({
      restaurantId: restaurantIdField,
      pin: z.string().trim().min(1).max(12),
      id: z.number().int().positive().nullable().default(null),
      name: z.string().trim().min(1).max(80),
      qty: z.number().min(0).max(1000000).default(0),
      unit: z.string().trim().min(1).max(20).default("kg"),
      threshold: z.number().min(0).max(1000000).default(0),
      unitPrice: z.number().int().min(0).max(1000000).default(0),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const r = await requirePin(ctx, args.restaurantId, "manager", args.pin);
      const db = ctx.db<typeof schema>();
      const values = { name: args.name, qty: args.qty, unit: args.unit, threshold: args.threshold, unitPrice: args.unitPrice, updatedAt: new Date() };
      if (args.id) {
        await db.update(schema.stockItems).set(values)
          .where(and(eq(schema.stockItems.id, args.id), eq(schema.stockItems.restaurantId, r.id)));
        ctx.invalidateQueries();
        return { id: args.id };
      }
      const [row] = await db.insert(schema.stockItems)
        .values({ ...values, restaurantId: r.id }).returning();
      if (!row) throw new Error("Could not save the stock item.");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  adjustStock: defineAction({
    description: "Manager adds stock or records usage (positive adds, negative deducts) for one raw-material item.",
    request: z.object({
      restaurantId: restaurantIdField,
      pin: z.string().trim().min(1).max(12),
      id: z.number().int().positive(),
      delta: z.number().min(-1000000).max(1000000),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const r = await requirePin(ctx, args.restaurantId, "manager", args.pin);
      const db = ctx.db<typeof schema>();
      const [row] = await db.select().from(schema.stockItems)
        .where(and(eq(schema.stockItems.id, args.id), eq(schema.stockItems.restaurantId, r.id))).limit(1);
      if (!row) throw new Error("Stock item not found.");
      await db.update(schema.stockItems)
        .set({ qty: Math.max(0, row.qty + args.delta), updatedAt: new Date() })
        .where(eq(schema.stockItems.id, row.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteStockItem: defineAction({
    description: "Manager deletes a raw-material stock item.",
    request: z.object({
      restaurantId: restaurantIdField,
      pin: z.string().trim().min(1).max(12),
      id: z.number().int().positive(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const r = await requirePin(ctx, args.restaurantId, "manager", args.pin);
      const db = ctx.db<typeof schema>();
      await db.delete(schema.stockItems)
        .where(and(eq(schema.stockItems.id, args.id), eq(schema.stockItems.restaurantId, r.id)));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  setSetupFee: defineAction({
    description: "Super admin records a tenant's one-time setup fee amount and paid/unpaid status.",
    request: z.object({
      pin: z.string().trim().min(1).max(12),
      restaurantId: z.number().int().positive(),
      amount: z.number().int().min(0).max(1000000),
      paid: z.boolean(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      await requirePlatformPin(ctx, args.pin);
      const r = await getRestaurant(ctx, args.restaurantId);
      const db = ctx.db<typeof schema>();
      await db.update(schema.restaurants)
        .set({ setupFee: args.amount, setupFeePaid: args.paid ? 1 : 0 })
        .where(eq(schema.restaurants.id, r.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),
  saveRecipe: defineAction({
    description: "Manager sets a menu item recipe (ingredients + qty per plate); plate cost and auto stock deduction use it.",
    request: z.object({
      restaurantId: restaurantIdField,
      pin: z.string().trim().min(1).max(12),
      menuItemId: z.number().int().positive(),
      lines: z.array(z.object({
        stockItemId: z.number().int().positive(),
        qty: z.number().min(0).max(100000),
      })).max(20).default([]),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const r = await requirePin(ctx, args.restaurantId, "manager", args.pin);
      if (!planOf(r).games) throw new Error("Recipe costing is on the Standard and Premium plans.");
      const db = ctx.db<typeof schema>();
      await db.delete(schema.recipes).where(and(
        eq(schema.recipes.restaurantId, r.id),
        eq(schema.recipes.menuItemId, args.menuItemId),
      ));
      const lines = args.lines.filter((l) => l.qty > 0);
      if (lines.length > 0) {
        await db.insert(schema.recipes).values(lines.map((l) => ({
          restaurantId: r.id, menuItemId: args.menuItemId,
          stockItemId: l.stockItemId, qty: l.qty,
        })));
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  addWastage: defineAction({
    description: "Manager logs wastage and deducts it from stock.",
    request: z.object({
      restaurantId: restaurantIdField,
      pin: z.string().trim().min(1).max(12),
      stockItemId: z.number().int().positive(),
      qty: z.number().min(0.001).max(100000),
      reason: z.string().trim().max(160).default(""),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const r = await requirePin(ctx, args.restaurantId, "manager", args.pin);
      const db = ctx.db<typeof schema>();
      const [stock] = await db.select().from(schema.stockItems)
        .where(and(eq(schema.stockItems.id, args.stockItemId), eq(schema.stockItems.restaurantId, r.id))).limit(1);
      if (!stock) throw new Error("Stock item not found.");
      await db.update(schema.stockItems)
        .set({ qty: Math.max(0, stock.qty - args.qty), updatedAt: new Date() })
        .where(eq(schema.stockItems.id, stock.id));
      await db.insert(schema.wastageLog).values({
        restaurantId: r.id, stockItemId: stock.id, itemName: stock.name,
        qty: args.qty, unit: stock.unit, reason: args.reason,
      });
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  createDeliveryOrder: defineAction({
    description: "Manager adds a Foodpanda/Pathao-style delivery order manually (API-ready); it appears in kitchen marked DELIVERY with commission tracked.",
    request: z.object({
      restaurantId: restaurantIdField,
      pin: z.string().trim().min(1).max(12),
      platform: z.string().trim().min(1).max(40),
      externalRef: z.string().trim().max(60).default(""),
      customerName: z.string().trim().max(60).default(""),
      customerPhone: z.string().trim().max(20).default(""),
      commissionPct: z.number().min(0).max(90).default(20),
      note: z.string().trim().max(200).default(""),
      items: z.array(z.object({
        menuItemId: z.number().int().positive(),
        qty: z.number().int().min(1).max(20),
        variant: z.string().trim().max(40).default(""),
        addons: z.array(z.string().trim().max(40)).max(10).default([]),
        // Customer's extra requirement for this item: ঝাল কম/বেশি, extra sauce…
        requirement: z.string().trim().max(120).default(""),
      })).min(1).max(30),
    }),
    response: z.object({ orderId: z.number(), orderCode: z.string(), total: z.number() }),
    async handler(ctx, args) {
      const r = await requirePin(ctx, args.restaurantId, "manager", args.pin);
      if (!planOf(r).games) throw new Error("Delivery integration is on the Standard and Premium plans.");
      const db = ctx.db<typeof schema>();
      const menu = await db.select().from(schema.menuItems)
        .where(and(eq(schema.menuItems.restaurantId, r.id),
          inArray(schema.menuItems.id, args.items.map((i) => i.menuItemId))));
      const lines = args.items.map((i) => {
        const m = menu.find((x) => x.id === i.menuItemId);
        if (!m) throw new Error("One item is no longer on the menu.");
        let price = m.price;
        const labels: string[] = [];
        if (i.variant) {
          const v = parseModifiers(m.variantsJson).find((x) => x.name === i.variant);
          if (v) { price += v.priceDelta ?? 0; labels.push(i.variant); }
        }
        for (const addonName of i.addons) {
          const a = parseModifiers(m.addonsJson).find((x) => x.name === addonName);
          if (a) { price += a.price ?? 0; labels.push(`+ ${addonName}`); }
        }
        if (i.requirement) labels.push(`✎ ${i.requirement}`);
        return { name: m.name, price, qty: i.qty, prepMinutes: m.prepMinutes, modifierLabel: labels.join(", ") };
      });
      const total = lines.reduce((sum, l) => sum + l.price * l.qty, 0);
      const placedAt = new Date();
      const meta = await nextOrderMeta(ctx, r.id, 0, placedAt, true);
      const code = `D-${meta.code.slice(2)}`;
      const [order] = await db.insert(schema.orders).values({
        restaurantId: r.id, tableNo: 0, note: args.note, total, status: "placed",
        prepMinutes: Math.max(...lines.map((l) => l.prepMinutes)),
        orderType: "delivery", platform: args.platform, externalRef: args.externalRef,
        commissionPct: args.commissionPct,
        customerName: args.customerName, customerPhone: args.customerPhone,
        orderCode: code,
        orderDate: meta.date, orderTime: meta.time,
        dailySerial: meta.serial,
      }).returning();
      if (!order) throw new Error("Could not create the delivery order.");
      await db.insert(schema.orderItems).values(lines.map((l) => ({
        orderId: order.id, name: l.name, price: l.price, qty: l.qty, modifierLabel: l.modifierLabel,
      })));
      ctx.invalidateQueries();
      return { orderId: order.id, orderCode: order.orderCode, total };
    },
  }),

  saveStaff: defineAction({
    description: "Manager adds or edits a staff member (name, role, phone, monthly salary).",
    request: z.object({
      restaurantId: restaurantIdField,
      pin: z.string().trim().min(1).max(12),
      id: z.number().int().positive().nullable().default(null),
      name: z.string().trim().min(1).max(80),
      role: z.string().trim().min(1).max(40).default("Waiter"),
      phone: z.string().trim().max(20).default(""),
      monthlySalary: z.number().int().min(0).max(10000000).default(0),
      active: z.boolean().default(true),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const r = await requirePin(ctx, args.restaurantId, "manager", args.pin);
      if (!planOf(r).games) throw new Error("Staff attendance and payroll are on the Standard and Premium plans.");
      const db = ctx.db<typeof schema>();
      const values = {
        name: args.name, role: args.role, phone: args.phone,
        monthlySalary: args.monthlySalary, active: args.active ? 1 : 0,
      };
      if (args.id) {
        await db.update(schema.staff).set(values)
          .where(and(eq(schema.staff.id, args.id), eq(schema.staff.restaurantId, r.id)));
        ctx.invalidateQueries();
        return { id: args.id };
      }
      const [row] = await db.insert(schema.staff)
        .values({ ...values, restaurantId: r.id }).returning();
      if (!row) throw new Error("Could not save the staff member.");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  deleteStaff: defineAction({
    description: "Manager removes a staff member.",
    request: z.object({
      restaurantId: restaurantIdField,
      pin: z.string().trim().min(1).max(12),
      id: z.number().int().positive(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const r = await requirePin(ctx, args.restaurantId, "manager", args.pin);
      const db = ctx.db<typeof schema>();
      await db.delete(schema.staff)
        .where(and(eq(schema.staff.id, args.id), eq(schema.staff.restaurantId, r.id)));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  markAttendance: defineAction({
    description: "Manager marks daily attendance for a staff member (present/absent/half/leave).",
    request: z.object({
      restaurantId: restaurantIdField,
      pin: z.string().trim().min(1).max(12),
      staffId: z.number().int().positive(),
      attDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      status: z.enum(["present", "absent", "half", "leave"]),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const r = await requirePin(ctx, args.restaurantId, "manager", args.pin);
      const db = ctx.db<typeof schema>();
      await db.delete(schema.attendance).where(and(
        eq(schema.attendance.restaurantId, r.id),
        eq(schema.attendance.staffId, args.staffId),
        eq(schema.attendance.attDate, args.attDate),
      ));
      await db.insert(schema.attendance).values({
        restaurantId: r.id, staffId: args.staffId,
        attDate: args.attDate, status: args.status,
      });
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  addSalaryRecord: defineAction({
    description: "Manager records salary/advance/bonus payment; salary payments also feed monthly expenses.",
    request: z.object({
      restaurantId: restaurantIdField,
      pin: z.string().trim().min(1).max(12),
      staffId: z.number().int().positive(),
      month: z.string().regex(/^\d{4}-\d{2}$/),
      amount: z.number().int().min(1).max(10000000),
      kind: z.enum(["salary", "advance", "bonus"]).default("salary"),
      note: z.string().trim().max(160).default(""),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const r = await requirePin(ctx, args.restaurantId, "manager", args.pin);
      const db = ctx.db<typeof schema>();
      const [member] = await db.select().from(schema.staff)
        .where(and(eq(schema.staff.id, args.staffId), eq(schema.staff.restaurantId, r.id))).limit(1);
      if (!member) throw new Error("Staff member not found.");
      await db.insert(schema.salaryRecords).values({
        restaurantId: r.id, staffId: args.staffId, month: args.month,
        amount: args.amount, kind: args.kind, note: args.note,
      });
      await db.insert(schema.expenses).values({
        restaurantId: r.id, expenseDate: dateKey(new Date()),
        category: "Staff salary", amount: args.amount,
        note: `${member.name} — ${args.kind} ${args.month}${args.note ? ` (${args.note})` : ""}`,
        paid: 1,
      });
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  closeDay: defineAction({
    description: "Day-end Z-report closing: records counted cash vs expected cash for today.",
    request: z.object({
      restaurantId: restaurantIdField,
      pin: z.string().trim().min(1).max(12),
      cashCounted: z.number().int().min(0).max(100000000),
      note: z.string().trim().max(200).default(""),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const r = await requirePin(ctx, args.restaurantId, "manager", args.pin);
      const db = ctx.db<typeof schema>();
      const startOfDay = new Date(); startOfDay.setHours(0, 0, 0, 0);
      const billRows = (await db.select().from(schema.bills)
        .where(eq(schema.bills.restaurantId, r.id)))
        .filter((b) => b.createdAt >= startOfDay);
      await db.insert(schema.dayClosures).values({
        restaurantId: r.id, closeDate: dateKey(new Date()),
        salesTotal: billRows.reduce((sum, b) => sum + b.total, 0),
        cashExpected: billRows.filter((b) => b.method === "Cash").reduce((sum, b) => sum + b.total, 0),
        cashCounted: args.cashCounted, note: args.note,
      });
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  requestPinReset: defineAction({
    description: "Forgot PIN: manager (or platform owner) enters the registered phone; a 6-digit reset code is generated (demo shows it in a simulated SMS panel; production sends via SMS/email provider). Code expires in 10 minutes.",
    request: z.object({
      restaurantId: z.number().int().min(0).max(1000000).default(0),
      role: z.enum(["manager", "platform"]).default("manager"),
      phone: z.string().trim().min(6).max(20),
    }),
    response: z.object({
      ok: z.literal(true),
      demoCode: z.string(),
      expiresInMinutes: z.number(),
      message: z.string(),
    }),
    async handler(ctx, args): Promise<{ ok: true; demoCode: string; expiresInMinutes: number; message: string }> {
      await ensureSeed(ctx);
      const db = ctx.db<typeof schema>();
      const digits = args.phone.replace(/[^0-9]/g, "");
      let demoTenant = false;
      if (args.role === "manager") {
        const r = await getRestaurant(ctx, args.restaurantId);
        demoTenant = DEMO_SLUGS.has(r.slug);
        const registered = r.phone.replace(/[^0-9]/g, "");
        if (!registered || !digits.endsWith(registered.slice(-10))) {
          throw new Error("এই ফোন নম্বর restaurant-এর registered নম্বরের সঙ্গে মিলছে না।");
        }
      }
      // Rate limit: at most 3 codes per phone+role in 30 minutes.
      const recent = (await db.select().from(schema.pinResets)
        .where(and(eq(schema.pinResets.role, args.role), eq(schema.pinResets.phone, digits))))
        .filter((x) => x.createdAt.getTime() > Date.now() - 30 * 60 * 1000);
      if (recent.length >= 3) {
        throw new Error("অনেকবার code চাওয়া হয়েছে। ৩০ মিনিট পর আবার চেষ্টা করুন।");
      }
      const code = String(Math.floor(100000 + Math.random() * 900000));
      await db.insert(schema.pinResets).values({
        restaurantId: args.role === "platform" ? 0 : args.restaurantId,
        role: args.role, phone: digits, codeHash: hashSecret(code),
        expiresAt: new Date(Date.now() + 10 * 60 * 1000),
      });
      ctx.invalidateQueries();
      // The code is shown in-browser ONLY for the seeded demo restaurants.
      // For real tenants and the platform owner it is never returned in an
      // action response — production must deliver it via SMS/email to the
      // registered contact (provider integration is a launch blocker).
      return {
        ok: true,
        demoCode: demoTenant ? code : "",
        expiresInMinutes: 10,
        message: demoTenant
          ? "Demo: code-টি simulated SMS panel-এ দেখানো হয়েছে। Production-এ SMS/email provider দিয়ে পাঠানো হবে।"
          : "Reset code registered ফোনে পাঠানো হয়েছে (SMS/email provider চালু হলে)। Code কারও সঙ্গে share করবেন না।",
      };
    },
  }),

  resetPin: defineAction({
    description: "Verifies the 6-digit reset code (10-minute expiry, max 3 attempts) and sets a new manager/platform PIN, stored hashed; old PIN stops working immediately.",
    request: z.object({
      restaurantId: z.number().int().min(0).max(1000000).default(0),
      role: z.enum(["manager", "platform"]).default("manager"),
      phone: z.string().trim().min(6).max(20),
      code: z.string().trim().regex(/^\d{6}$/),
      newPin: z.string().trim().min(4).max(12),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      await ensureSeed(ctx);
      if (WEAK_PINS.has(args.newPin)) {
        throw new Error("এই PIN খুব সহজ (1234/0000 ধরনের)। অন্য ৪-৬ সংখ্যার PIN দিন।");
      }
      const db = ctx.db<typeof schema>();
      const digits = args.phone.replace(/[^0-9]/g, "");
      const rows = (await db.select().from(schema.pinResets)
        .where(and(
          eq(schema.pinResets.role, args.role),
          eq(schema.pinResets.phone, digits),
          eq(schema.pinResets.restaurantId, args.role === "platform" ? 0 : args.restaurantId),
          eq(schema.pinResets.used, 0),
        )).orderBy(desc(schema.pinResets.id)).limit(1));
      const reset = rows[0];
      if (!reset) throw new Error("কোনো reset code পাওয়া যায়নি। আবার code চান।");
      if (reset.expiresAt.getTime() < Date.now()) {
        throw new Error("Code-এর মেয়াদ শেষ (১০ মিনিট)। নতুন code চান।");
      }
      if (reset.attempts >= 3) {
        throw new Error("৩ বার ভুল code দেওয়া হয়েছে। নতুন code চান।");
      }
      if (!secretMatches(reset.codeHash, args.code)) {
        await db.update(schema.pinResets)
          .set({ attempts: reset.attempts + 1 })
          .where(eq(schema.pinResets.id, reset.id));
        throw new Error(`ভুল code। আর ${3 - reset.attempts - 1} বার চেষ্টা করা যাবে।`);
      }
      await db.update(schema.pinResets).set({ used: 1 })
        .where(eq(schema.pinResets.id, reset.id));
      if (args.role === "platform") {
        const [s] = await db.select().from(schema.settings).limit(1);
        if (s) {
          await db.update(schema.settings).set({ platformPin: hashSecret(args.newPin) })
            .where(eq(schema.settings.id, s.id));
        } else {
          await db.insert(schema.settings).values({ id: 1, platformPin: hashSecret(args.newPin) });
        }
      } else {
        const r = await getRestaurant(ctx, args.restaurantId);
        await db.update(schema.restaurants).set({
          managerPin: hashSecret(args.newPin), pinFailCount: 0, pinLockedUntil: 0,
        }).where(eq(schema.restaurants.id, r.id));
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),


  requestPrinterSize: defineAction({
    description: "Manager requests a new thermal paper size (mm + printer model + note); goes to the platform owner inbox for later integration.",
    request: z.object({
      restaurantId: restaurantIdField,
      pin: z.string().trim().min(1).max(12),
      sizeMm: z.number().int().min(30).max(300),
      printerModel: z.string().trim().max(80).default(""),
      note: z.string().trim().max(200).default(""),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const r = await requirePin(ctx, args.restaurantId, "manager", args.pin);
      const db = ctx.db<typeof schema>();
      await db.insert(schema.printerRequests).values({
        restaurantId: r.id, sizeMm: args.sizeMm,
        printerModel: args.printerModel, note: args.note,
      });
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  saveTableLayout: defineAction({
    description: "Manager sets table numbering mode and layout: simple (T1, T2 … T13) or multi-floor (first digit = floor, T107/T316, ground T007) with floors, tables per floor, seats and zone. Switching modes keeps order history and aliases old QR table numbers to the new tables so printed QR cards keep working.",
    request: z.object({
      restaurantId: restaurantIdField,
      pin: z.string().trim().min(1).max(12),
      floorMode: z.enum(["simple", "multi"]).default("simple"),
      floors: z.array(z.object({
        floor: z.number().int().min(0).max(9),
        label: z.string().trim().max(40).default(""),
        tables: z.number().int().min(1).max(99),
      })).max(10).default([]),
      tables: z.array(z.object({
        tableNo: z.number().int().min(1).max(999),
        seats: z.number().int().min(1).max(30),
        zone: z.string().trim().max(40).default(""),
        floorNo: z.number().int().min(0).max(9).default(0),
        floorLabel: z.string().trim().max(40).default(""),
      })).min(1).max(999),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const r = await requirePin(ctx, args.restaurantId, "manager", args.pin);
      if (args.tables.length > planOf(r).maxTables) {
        throw new Error(`এই plan-এ সর্বোচ্চ ${planOf(r).maxTables}টি টেবিল।`);
      }
      const floors = args.floorMode === "multi"
        ? [...args.floors].sort((a, b) => a.floor - b.floor)
            .map((f) => ({ ...f, label: f.label || ordinalFloor(f.floor) }))
        : [];
      if (args.floorMode === "multi" && floors.length === 0) {
        throw new Error("Multi-floor mode-এ অন্তত একটা floor যোগ করুন।");
      }
      const db = ctx.db<typeof schema>();
      const existingTables = await db.select().from(schema.restaurantTables)
        .where(eq(schema.restaurantTables.restaurantId, r.id));
      // Alias old QR numbers to new tables on a mode switch (same sequence
      // number on the first floor / back to simple), preserving printed QRs.
      let alias: Record<string, number> = {};
      try { alias = JSON.parse(r.tableAliasJson) as Record<string, number>; } catch { alias = {}; }
      const newNos = new Set(args.tables.map((t) => t.tableNo));
      if (r.floorMode !== args.floorMode) {
        for (const old of existingTables) {
          if (newNos.has(old.tableNo)) continue;
          const seq = r.floorMode === "multi" ? old.tableNo % 100 : old.tableNo;
          const target = args.floorMode === "multi"
            ? (floors[0]?.floor ?? 1) * 100 + seq
            : seq;
          if (newNos.has(target)) alias[String(old.tableNo)] = target;
        }
        // Drop aliases that now point at themselves or nowhere.
        for (const [k, v] of Object.entries(alias)) {
          if (Number(k) === v || !newNos.has(v)) delete alias[k];
        }
      }
      const next: RestaurantRow = { ...r, floorMode: args.floorMode, floorsJson: JSON.stringify(floors) };
      await db.delete(schema.restaurantTables)
        .where(eq(schema.restaurantTables.restaurantId, r.id));
      await db.insert(schema.restaurantTables).values(
        [...args.tables].sort((a, b) => a.tableNo - b.tableNo).map((t) => ({
          restaurantId: r.id, tableNo: t.tableNo,
          needsCleaningSince: existingTables.find((x) => x.tableNo === t.tableNo)?.needsCleaningSince ?? 0,
          label: `Table ${tableIdOf(next, t.tableNo)}`,
          seats: t.seats, zone: t.zone,
          floorNo: args.floorMode === "multi" ? Math.floor(t.tableNo / 100) : 0,
          floorLabel: args.floorMode === "multi"
            ? (t.floorLabel || floorLabelOf(next, t.tableNo))
            : "",
        })),
      );
      await db.update(schema.restaurants)
        .set({
          tableCount: args.tables.length,
          floorMode: args.floorMode,
          floorsJson: JSON.stringify(floors),
          tableAliasJson: JSON.stringify(alias),
        })
        .where(eq(schema.restaurants.id, r.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),



  /* ---------- Optional hardware bundle (Ei Bhai add-on) ---------- */
  getHardwareCatalog: defineAction({
    description: "Public hardware add-on catalog: tablet POS, kitchen tablet, 58/80mm thermal printers, QR stand cards with owner-set one-time prices (0 = ask for price). Hardware is optional; software runs on the restaurant's own devices.",
    request: z.object({}),
    response: z.object({
      items: z.array(z.object({
        id: z.number(), itemKey: z.string(), nameBn: z.string(), nameEn: z.string(),
        descBn: z.string(), descEn: z.string(), price: z.number(),
      })),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      let rows = await db.select().from(schema.hardwareItems).orderBy(asc(schema.hardwareItems.sort));
      if (rows.length === 0) {
        const defaults = [
          { itemKey: "tablet-pos", nameBn: "Tablet POS (manager/counter)", nameEn: "Tablet POS (manager/counter)", descBn: "Counter-এ billing ও manager dashboard-এর জন্য ready tablet", descEn: "Ready tablet for counter billing and the manager dashboard", sort: 1 },
          { itemKey: "kitchen-tablet", nameBn: "Kitchen tablet (শেফ display)", nameEn: "Kitchen tablet (chef display)", descBn: "কিচেনে live order display-এর জন্য tablet", descEn: "Tablet for the live kitchen order display", sort: 2 },
          { itemKey: "printer-58", nameBn: "Thermal printer 58mm", nameEn: "Thermal printer 58mm", descBn: "ছোট receipt ও kitchen ticket print", descEn: "Small receipts and kitchen tickets", sort: 3 },
          { itemKey: "printer-80", nameBn: "Thermal printer 80mm", nameEn: "Thermal printer 80mm", descBn: "বড় receipt, auto-cutter সহ", descEn: "Large receipts with auto-cutter", sort: 4 },
          { itemKey: "qr-stands", nameBn: "QR stand card (প্রতি টেবিল)", nameEn: "QR stand card (per table)", descBn: "টেবিলে বসানোর ready QR stand card", descEn: "Ready table QR stand cards", sort: 5 },
          { itemKey: "bundle-full", nameBn: "Full bundle (tablet + printer + QR stands)", nameEn: "Full bundle (tablet + printer + QR stands)", descBn: "Subscription-এর সাথে একসাথে পুরো setup", descEn: "Complete setup together with your subscription", sort: 6 },
        ];
        await db.insert(schema.hardwareItems).values(defaults.map((d) => ({ ...d, price: 0, active: 1 })));
        rows = await db.select().from(schema.hardwareItems).orderBy(asc(schema.hardwareItems.sort));
      }
      return {
        items: rows.filter((r) => r.active === 1).map((r) => ({
          id: r.id, itemKey: r.itemKey, nameBn: r.nameBn, nameEn: r.nameEn,
          descBn: r.descBn, descEn: r.descEn, price: r.price,
        })),
      };
    },
  }),

  submitHardwareOrder: defineAction({
    description: "Restaurant orders/requests optional hardware (tablet, thermal printer, QR stands) from Ei Bhai; goes to the platform owner inbox as pending. Works offline via the sync queue.",
    request: z.object({
      restaurantId: z.number().int().min(0).default(0),
      customerName: z.string().trim().min(1).max(80),
      restaurantName: z.string().trim().min(1).max(100),
      phone: z.string().trim().min(6).max(20),
      items: z.array(z.object({
        itemKey: z.string().trim().min(1).max(40),
        qty: z.number().int().min(1).max(200),
      })).min(1).max(20),
      deliveryAddress: z.string().trim().min(3).max(300),
      note: z.string().trim().max(300).default(""),
    }),
    response: z.object({ id: z.number(), total: z.number(), message: z.string() }),
    async handler(ctx, args) {
      rateLimit(`hardware:${args.phone}`, 10, 60 * 60 * 1000);
      const db = ctx.db<typeof schema>();
      const catalog = await db.select().from(schema.hardwareItems);
      const lines = args.items.map((i) => {
        const item = catalog.find((c) => c.itemKey === i.itemKey && c.active === 1);
        if (!item) throw new Error("One hardware item is no longer available.");
        return { itemKey: item.itemKey, nameBn: item.nameBn, nameEn: item.nameEn, qty: i.qty, price: item.price };
      });
      const total = lines.reduce((sum, l) => sum + l.price * l.qty, 0);
      const [row] = await db.insert(schema.hardwareOrders).values({
        restaurantId: args.restaurantId,
        customerName: cleanText(args.customerName, 80),
        restaurantName: cleanText(args.restaurantName, 100),
        phone: cleanText(args.phone, 20),
        itemsJson: JSON.stringify(lines),
        total,
        deliveryAddress: cleanText(args.deliveryAddress, 300),
        note: cleanText(args.note, 300),
        status: "pending",
      }).returning();
      ctx.invalidateQueries();
      return {
        id: row?.id ?? 0, total,
        message: total > 0
          ? `Hardware order received — total ৳${total}. Ei Bhai will call ${args.phone} to confirm.`
          : `Hardware request received — Ei Bhai will call ${args.phone} with prices and confirm.`,
      };
    },
  }),

  getHardwareAdmin: defineAction({
    description: "Platform owner hardware inbox: editable catalog prices plus hardware orders with status.",
    request: z.object({ pin: z.string().trim().min(1).max(12) }),
    response: z.object({
      items: z.array(z.object({
        id: z.number(), itemKey: z.string(), nameBn: z.string(), nameEn: z.string(),
        price: z.number(), active: z.boolean(),
      })),
      orders: z.array(z.object({
        id: z.number(), restaurantId: z.number(), customerName: z.string(),
        restaurantName: z.string(), phone: z.string(), itemsJson: z.string(),
        total: z.number(), deliveryAddress: z.string(), note: z.string(),
        status: z.enum(["pending", "confirmed", "delivered", "cancelled"]),
        createdAt: z.string(),
      })),
    }),
    async handler(ctx, args) {
      await requirePlatformPin(ctx, args.pin);
      const db = ctx.db<typeof schema>();
      const items = await db.select().from(schema.hardwareItems).orderBy(asc(schema.hardwareItems.sort));
      const orders = await db.select().from(schema.hardwareOrders).orderBy(desc(schema.hardwareOrders.id)).limit(200);
      return {
        items: items.map((r) => ({
          id: r.id, itemKey: r.itemKey, nameBn: r.nameBn, nameEn: r.nameEn,
          price: r.price, active: r.active === 1,
        })),
        orders: orders.map((o) => ({
          id: o.id, restaurantId: o.restaurantId, customerName: o.customerName,
          restaurantName: o.restaurantName, phone: o.phone, itemsJson: o.itemsJson,
          total: o.total, deliveryAddress: o.deliveryAddress, note: o.note,
          status: o.status, createdAt: o.createdAt.toISOString(),
        })),
      };
    },
  }),

  updateHardwareItem: defineAction({
    description: "Platform owner edits a hardware item's one-time price and availability.",
    request: z.object({
      pin: z.string().trim().min(1).max(12),
      id: z.number().int().positive(),
      price: z.number().int().min(0).max(10000000),
      active: z.boolean().default(true),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      await requirePlatformPin(ctx, args.pin);
      const db = ctx.db<typeof schema>();
      await db.update(schema.hardwareItems)
        .set({ price: args.price, active: args.active ? 1 : 0 })
        .where(eq(schema.hardwareItems.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  updateHardwareOrderStatus: defineAction({
    description: "Platform owner moves a hardware order through pending, confirmed, delivered or cancelled.",
    request: z.object({
      pin: z.string().trim().min(1).max(12),
      id: z.number().int().positive(),
      status: z.enum(["pending", "confirmed", "delivered", "cancelled"]),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      await requirePlatformPin(ctx, args.pin);
      const db = ctx.db<typeof schema>();
      await db.update(schema.hardwareOrders)
        .set({ status: args.status, updatedAt: new Date() })
        .where(eq(schema.hardwareOrders.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  /* ---------- Offline-first sync (all roles) ---------- */
  syncOfflineAction: defineAction({
    description: "Applies one offline-queued write action idempotently: the client UUID is recorded on first apply, retries return the stored result without duplicating orders/bills. Conflicts resolve last-write-wins in sync-arrival order; client and server timestamps are both recorded.",
    request: z.object({
      clientUuid: z.string().trim().min(8).max(64),
      action: z.string().trim().min(1).max(60),
      argsJson: z.string().max(4000000),
      clientTs: z.number().int().min(0),
    }),
    response: z.object({
      ok: z.literal(true),
      duplicate: z.boolean(),
      resultJson: z.string(),
      serverTs: z.number(),
    }),
    async handler(ctx, args): Promise<{ ok: true; duplicate: boolean; resultJson: string; serverTs: number }> {
      // Queueable writes for customer, chef, manager/billing and owner.
      // Never queued: PIN verify/reset, PortPos online payment + keys
      // (need live network / secrets), registration, demo reset, reads.
      const QUEUEABLE = new Set([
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
      if (!QUEUEABLE.has(args.action)) {
        throw new Error(`Action ${args.action} cannot be synced offline.`);
      }
      const db = ctx.db<typeof schema>();
      const [existing] = await db.select().from(schema.syncReceipts)
        .where(eq(schema.syncReceipts.clientUuid, args.clientUuid)).limit(1);
      if (existing) {
        return { ok: true, duplicate: true, resultJson: existing.resultJson, serverTs: existing.createdAt.getTime() };
      }
      let parsedArgs: unknown;
      try { parsedArgs = JSON.parse(args.argsJson) as unknown; }
      catch { throw new Error("Queued action data is unreadable."); }
      const target = (Actions as unknown as Record<string, {
        request: { parse: (v: unknown) => unknown };
        handler: (c: Ctx, a: never) => Promise<unknown>;
      }>)[args.action];
      if (!target) throw new Error(`Unknown action ${args.action}.`);
      const validated = target.request.parse(parsedArgs);
      const result = await target.handler(ctx, validated as never);
      const resultJson = JSON.stringify(result ?? { ok: true });
      const restaurantId = typeof (validated as { restaurantId?: unknown }).restaurantId === "number"
        ? (validated as { restaurantId: number }).restaurantId : 0;
      const serverTs = Date.now();
      await db.insert(schema.syncReceipts).values({
        clientUuid: args.clientUuid, action: args.action,
        restaurantId, clientTs: args.clientTs, resultJson,
        createdAt: new Date(serverTs),
      }).onConflictDoNothing();
      ctx.invalidateQueries();
      return { ok: true, duplicate: false, resultJson, serverTs };
    },
  }),

} satisfies ActionsModule;
