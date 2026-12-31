// Real-backend data layer: maps the app's existing action names to
// Supabase queries, returning the same shapes the demo stub returns, so
// every existing screen works unchanged. Core flows are real:
// landing tenants, public menu, guest/customer order placement (RPC,
// server-side prices), kitchen status, manager orders/menu/waiter calls,
// admin restaurant list. Non-core demo-only features (games, hardware,
// expenses, PortPos…) are listed in DEMO_FALLBACK_ACTIONS and keep using
// the in-memory demo data until migrated; anything else throws a clear
// error instead of silently faking success.
import { supabase, currentProfile } from "./supabase";

type Args = Record<string, unknown>;
const db = () => {
  if (!supabase) throw new Error("Backend is not configured (demo mode).");
  return supabase;
};
const num = (v: unknown, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const str = (v: unknown) => (typeof v === "string" ? v : "");
const inDays = (d: number) => new Date(Date.now() + d * 86400000).toISOString();
const hours = Object.fromEntries(
  ["sat", "sun", "mon", "tue", "wed", "thu", "fri"].map((d) => [
    d, { open: "10:00", close: "23:00", closed: false },
  ]),
);
const planPrice: Record<string, number> = { starter: 499, growth: 999, pro: 1999 };

interface RestaurantRow {
  id: number; slug: string; name: string; tagline: string; area: string;
  city: string; address: string; phone: string; base_color: string;
  logo_url: string; plan: string; status: string; is_open: boolean;
  table_count: number; parcel_fee: number;
}

async function fetchRestaurant(id: number): Promise<RestaurantRow> {
  const { data, error } = await db().from("restaurants").select("*").eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Restaurant not found.");
  return data as RestaurantRow;
}
async function fetchMenu(restaurantId: number) {
  const { data, error } = await db().from("menu_items").select("*")
    .eq("restaurant_id", restaurantId).order("sort").order("id");
  if (error) throw new Error(error.message);
  return (data ?? []).map((m: Record<string, unknown>) => ({
    id: num(m.id), name: str(m.name), category: str(m.category) || "Main",
    description: str(m.description), price: num(m.price), rating: num(m.rating, 4.5),
    prepMinutes: num(m.prep_minutes, 15), available: m.available !== false,
    spiceLevel: str(m.spice_level) || "none", allergyTags: "",
    variants: [], addons: [], imageUrl: str(m.image_url),
  }));
}
async function fetchTables(r: RestaurantRow) {
  const { data } = await db().from("restaurant_tables").select("*")
    .eq("restaurant_id", r.id).order("table_no");
  const rows = data && data.length > 0
    ? data
    : Array.from({ length: r.table_count }, (_, i) => ({
        table_no: i + 1, seats: 4, floor_label: "Ground Floor", status: "free",
      }));
  return rows.map((t: Record<string, unknown>) => ({
    tableNo: num(t.table_no),
    tableId: `T${String(num(t.table_no)).padStart(2, "0")}`,
    floorLabel: str(t.floor_label) || "Ground Floor",
    seats: num(t.seats, 4), zone: "", floorNo: 0,
    status: str(t.status) || "free", cleaningSince: 0, guestsToday: 0,
  }));
}
async function fetchOrders(restaurantId: number, statuses?: string[]) {
  let q = db().from("orders")
    .select("*,order_items(name,price,qty,modifier_label)")
    .eq("restaurant_id", restaurantId)
    .order("created_at", { ascending: false }).limit(200);
  if (statuses) q = q.in("status", statuses);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return (data ?? []).map((o: Record<string, unknown>) => ({
    id: num(o.id), orderCode: str(o.order_code), tableNo: num(o.table_no),
    status: str(o.status), note: str(o.note), total: num(o.total),
    paymentMethod: "", paid: o.paid === true, billRequested: false, cashPending: false,
    prepMinutes: num(o.prep_minutes, 15), extraMinutes: num(o.extra_minutes),
    orderType: str(o.order_type) || "dine_in", platform: "", externalRef: "",
    commissionPct: 0, customerName: str(o.customer_name),
    customerPhone: str(o.customer_phone), pickupAt: null, parcelFee: 0,
    createdAt: str(o.created_at),
    items: ((o.order_items as Record<string, unknown>[]) ?? []).map((i) => ({
      name: str(i.name), price: num(i.price), qty: num(i.qty, 1),
      modifierLabel: str(i.modifier_label),
    })),
  }));
}
async function fetchWaiterCalls(restaurantId: number) {
  const { data, error } = await db().from("waiter_calls").select("*")
    .eq("restaurant_id", restaurantId).neq("status", "done")
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []).map((c: Record<string, unknown>) => ({
    id: num(c.id), tableNo: num(c.table_no), createdAt: str(c.created_at),
    status: str(c.status), reason: str(c.reason), note: str(c.note),
    callCount: 1, lastCallAt: str(c.created_at),
    acknowledgedAt: null, resolvedAt: null,
  }));
}

const billing = () => ({
  state: "trial", prepaid: true, cycleEndsAt: inDays(24), payBeforeAt: inDays(24),
  nextCycleStartsAt: inDays(24), graceEndsAt: inDays(27), daysLeft: 24,
  paidInAdvance: false,
});
const tenantOf = (r: RestaurantRow) => ({
  id: r.id, slug: r.slug, name: r.name, plan: r.plan, status: r.status,
  tableCount: r.table_count,
  maxTables: r.plan === "pro" ? 999 : r.plan === "growth" ? 25 : 10,
  planPrice: planPrice[r.plan] ?? 499,
  trialEndsAt: inDays(24), subscriptionEndsAt: inDays(24), billing: billing(),
  features: {
    games: r.plan !== "starter", portpos: r.plan !== "starter",
    crossTable: r.plan === "pro", reports: r.plan === "pro",
  },
});
const brandOf = (r: RestaurantRow) => ({
  restaurantName: r.name, location: `${r.area}, ${r.city}`, baseColor: r.base_color,
  tagline: r.tagline, logoUrl: r.logo_url, phone: r.phone, facebookUrl: "",
  openingHours: "10 AM – 11 PM", slug: r.slug, address: r.address || r.area,
  area: r.area, city: r.city, hours, specialClosedDates: [],
  allowPreorder: true, gamesEnabled: true, readingEnabled: true, reviewsEnabled: true,
  wifiSsid: "", charityEnabled: true, charityFundName: "সবার জন্য খাবার",
  charityMessage: "আপনার ছোট্ট সাহায্যে একজন মানুষের এক বেলা খাবার।",
  receiptWidth: 80, receiptFont: "normal", floorMode: "simple",
  floors: [{ floor: 0, label: "Ground Floor", tables: r.table_count }],
  openNow: r.is_open, closesAt: inDays(0), nextOpeningAt: "",
});
const charity = {
  enabled: true, fundName: "সবার জন্য খাবার", message: "", collected: 0,
  spent: 0, balance: 0, mealsServed: 0, spending: [],
};
const categoriesOf = (menu: Awaited<ReturnType<typeof fetchMenu>>) =>
  [...new Set(menu.map((m) => m.category))].map((name, i) => ({
    id: i + 1, name, sort: i, itemCount: menu.filter((m) => m.category === name).length,
  }));

async function requireManager(restaurantId: number) {
  const p = await currentProfile();
  if (!p || (p.role !== "admin" && !(p.role === "manager" && p.restaurant_id === restaurantId))) {
    throw new Error("Manager login required — উপরে Login থেকে manager email দিয়ে sign in করুন।");
  }
  return p;
}

export const BACKEND_ACTIONS = new Set([
  "getPublicTenants", "getPublicProfile", "getCustomerState", "getKitchenState",
  "getManagerState", "getPlatformState", "verifyPin", "placeOrder",
  "updateOrderStatus", "addExtraTime", "callWaiter", "acknowledgeWaiterCall",
  "resolveWaiterCall", "saveMenuItem", "deleteMenuItem", "uploadMenuItemImage",
  "removeMenuItemImage", "updateSettings",
  "submitSuggestion", "submitReview", "registerRestaurant",
]);

// Not yet migrated to Supabase — keep answering from demo data so those
// screens still render; they do not save anything real.
export const DEMO_FALLBACK_ACTIONS = new Set([
  "getExpenses", "getGames", "getHardwareCatalog", "getHardwareAdmin",
  "getPlatformRestaurantDetail", "createBooking",
]);

export async function backendDispatch(action: string, args: Args): Promise<unknown> {
  const restaurantId = num(args.restaurantId, 1);
  switch (action) {
    case "getPublicTenants": {
      const { data, error } = await db().from("restaurants").select("*").order("id");
      if (error) throw new Error(error.message);
      return {
        tenants: (data ?? []).map((r: RestaurantRow) => ({
          id: r.id, slug: r.slug, name: r.name, tagline: r.tagline, area: r.area,
          city: r.city, baseColor: r.base_color, plan: r.plan,
          tableCount: r.table_count, logoUrl: r.logo_url, status: r.status,
        })),
      };
    }
    case "getPublicProfile": {
      const r = await fetchRestaurant(restaurantId);
      const [menu, tables] = await Promise.all([fetchMenu(r.id), fetchTables(r)]);
      return { brand: brandOf(r), tenant: tenantOf(r), menu, charity, tables };
    }
    case "getCustomerState": {
      const r = await fetchRestaurant(restaurantId);
      const tableNo = num(args.tableNo);
      const [menu, tables] = await Promise.all([fetchMenu(r.id), fetchTables(r)]);
      // Own saved orders only (RLS). Guests get none here — their just-
      // placed order is confirmed by the placeOrder response itself.
      let orders: Awaited<ReturnType<typeof fetchOrders>> = [];
      const profile = await currentProfile();
      if (profile) {
        orders = (await fetchOrders(r.id)).filter(
          (o) => tableNo === 0 || o.tableNo === tableNo,
        );
      }
      return {
        tokenValid: true, demoMode: false, brand: brandOf(r), tenant: tenantOf(r),
        billing: { vatRate: 5, serviceRate: 0, parcelFee: r.parcel_fee },
        menu, categories: categoriesOf(menu), orders,
        waiterWaiting: false, waiterCall: null, resolvedTableNo: tableNo,
        tables, offers: [], lastBill: null, shares: [],
        payment: {
          provider: "portpos", status: "sandbox", onlineEnabled: false,
          cardFeeRate: 2.5, mfsFeeRate: 2.2, fixedFee: 1,
        },
      };
    }
    case "getKitchenState": {
      // Chef screen is no-login by design; RLS only exposes orders to
      // manager/admin, so kitchen needs a manager/admin session in real
      // mode (log in once on the kitchen tablet).
      await requireManager(restaurantId);
      const r = await fetchRestaurant(restaurantId);
      const orders = await fetchOrders(r.id, ["placed", "cooking", "ready"]);
      return { brand: brandOf(r), tenant: tenantOf(r), orders };
    }
    case "getManagerState": {
      await requireManager(restaurantId);
      const r = await fetchRestaurant(restaurantId);
      const [menu, tables, orders, waiterCalls] = await Promise.all([
        fetchMenu(r.id), fetchTables(r), fetchOrders(r.id), fetchWaiterCalls(r.id),
      ]);
      const today = new Date().toDateString();
      const todayOrders = orders.filter((o) => new Date(o.createdAt).toDateString() === today);
      const todaySales = todayOrders.reduce((s, o) => s + o.total, 0);
      const top = new Map<string, { name: string; qty: number; revenue: number }>();
      for (const o of orders) for (const i of o.items) {
        const cur = top.get(i.name) ?? { name: i.name, qty: 0, revenue: 0 };
        cur.qty += i.qty; cur.revenue += i.price * i.qty; top.set(i.name, cur);
      }
      return {
        brand: brandOf(r), tenant: tenantOf(r),
        profile: {
          name: r.name, tagline: r.tagline, ownerName: "", phone: r.phone,
          address: r.address || r.area, area: r.area, city: r.city, facebookUrl: "",
          openingHours: "10 AM – 11 PM", slug: r.slug, baseColor: r.base_color,
          logoUrl: r.logo_url, tableCount: r.table_count, parcelFee: r.parcel_fee,
          hours, specialClosedDates: [], allowPreorder: true, gamesEnabled: true,
          readingEnabled: true, reviewsEnabled: true, referralCode: "", wifiSsid: "",
          bookingBlocked: [], charityEnabled: true, charityFundName: charity.fundName,
          charityMessage: "", receiptWidth: 80, receiptFont: "normal",
        },
        billing: { vatRate: 5, serviceRate: 0, parcelFee: r.parcel_fee },
        bills: [], paymentAttempts: [],
        portpos: {
          status: "sandbox", mode: "sandbox", merchantKeyMasked: "", appKeyMasked: "",
          hasMerchantKey: false, hasAppKey: false, cardFeeRate: 2.5, mfsFeeRate: 2.2, fixedFee: 1,
        },
        orderBaseUrl: "", pinIsDefault: false, demoMode: false,
        tableTokens: tables.map((t) => ({ tableNo: t.tableNo, token: "" })),
        parcelToken: "", broadcasts: [], menu, categories: categoriesOf(menu),
        orders, waiterCalls, waiterCallHistory: waiterCalls,
        gameLeaderboard: [], gameRewards: [],
        todaySales, todayCashSales: todaySales, todayOnlineSales: 0, todayFees: 0,
        todayNet: todaySales, todayOrders: todayOrders.length,
        todayPaidOrders: todayOrders.filter((o) => o.paid).length,
        bookings: [], pendingBookings: 0, offers: [],
        reviews: { average: 0, count: 0, lowCount: 0, recent: [] },
        suggestions: [], stock: [], recipes: [], plateCosts: [], wastage: [],
        staffList: [], salaryRecords: [], branches: [], commissionTotal: 0,
        tables: tables.map((t) => ({
          ...t,
          status: orders.some((o) => o.tableNo === t.tableNo && o.status !== "served" && o.status !== "cancelled")
            ? "occupied" : t.status,
        })),
        contacts: [], tipsToday: 0, tipsMonth: 0, charity, cashPending: [], pendingShares: [],
        zToday: {
          salesTotal: todaySales, cashExpected: todaySales, onlineTotal: 0,
          discountTotal: 0, vatTotal: 0, bills: todayOrders.length, closed: false, cashCounted: 0,
        },
        topItems: [...top.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 10),
        salesByHour: [], salesByDay: [{ day: "Today", total: todaySales }],
      };
    }
    case "getPlatformState": {
      const p = await currentProfile();
      if (!p || p.role !== "admin") {
        throw new Error("Admin login required — উপরে Login থেকে admin email দিয়ে sign in করুন।");
      }
      const { data, error } = await db().from("restaurants").select("*").order("id");
      if (error) throw new Error(error.message);
      const tenants = await Promise.all((data ?? []).map(async (r: RestaurantRow) => {
        const orders = await fetchOrders(r.id);
        const today = new Date().toDateString();
        const todayOrders = orders.filter((o) => new Date(o.createdAt).toDateString() === today);
        return {
          id: r.id, slug: r.slug, name: r.name, ownerName: "", phone: r.phone,
          area: r.area, city: r.city, baseColor: r.base_color, plan: r.plan,
          planPrice: planPrice[r.plan] ?? 499, status: r.status,
          tableCount: r.table_count, maxTables: 25,
          trialEndsAt: inDays(24), subscriptionEndsAt: inDays(24), billing: billing(),
          ordersToday: todayOrders.length,
          salesToday: todayOrders.reduce((s, o) => s + o.total, 0),
          salesThisMonth: orders.reduce((s, o) => s + o.total, 0),
          lastActiveAt: orders[0]?.createdAt ?? "", setupFee: 0, setupFeePaid: false,
          referralCode: "", referredByCode: "", referralCreditMonths: 0,
        };
      }));
      return {
        kpis: {
          totalRestaurants: tenants.length,
          active: tenants.filter((t) => t.status === "active").length,
          trial: tenants.filter((t) => t.status === "trial").length,
          expired: 0,
          suspended: tenants.filter((t) => t.status === "suspended").length,
          mrr: tenants.reduce((s, t) => s + t.planPrice, 0),
          todayOrders: tenants.reduce((s, t) => s + t.ordersToday, 0),
          totalSalesProcessed: tenants.reduce((s, t) => s + t.salesThisMonth, 0),
          subscriptionRevenueThisMonth: 0, setupFeesCollected: 0, setupFeesPending: 0,
        },
        tenants, expiringSoon: [], inactive: [], paymentDue: [],
        signupsByMonth: [], broadcasts: [], suggestions: [],
        printerRequests: [], subscriptionPayments: [],
      };
    }
    case "verifyPin": {
      // Real mode: PIN no longer unlocks anything — email login does.
      // The auth panel sets the unlock state after a manager/admin login;
      // this only succeeds if that session already exists.
      const p = await currentProfile();
      const ok = p && (p.role === "admin"
        || (p.role === "manager" && p.restaurant_id === restaurantId));
      if (!ok) {
        throw new Error("Real backend mode: PIN নয়, উপরে Login থেকে manager/admin email দিয়ে sign in করুন।");
      }
      return { ok: true };
    }
    case "placeOrder": {
      const items = ((args.items as Args[]) ?? []).map((i) => ({
        menuItemId: num(i.menuItemId ?? i.id), qty: num(i.qty, 1),
        modifierLabel: str(i.modifierLabel) || str(i.variant),
      }));
      const { data, error } = await db().rpc("place_order", {
        p_restaurant_id: restaurantId,
        p_table_no: num(args.tableNo),
        p_order_type: str(args.orderType) || "dine_in",
        p_note: str(args.note),
        p_customer_name: str(args.customerName),
        p_customer_phone: str(args.customerPhone),
        p_items: items,
      });
      if (error) throw new Error(error.message);
      return data;
    }
    case "updateOrderStatus": {
      await requireManager(restaurantId);
      const { error } = await db().from("orders")
        .update({ status: str(args.status), updated_at: new Date().toISOString() })
        .eq("id", num(args.orderId)).eq("restaurant_id", restaurantId);
      if (error) throw new Error(error.message);
      return { ok: true };
    }
    case "addExtraTime": {
      await requireManager(restaurantId);
      const { data: cur } = await db().from("orders").select("extra_minutes")
        .eq("id", num(args.orderId)).maybeSingle();
      const { error } = await db().from("orders")
        .update({ extra_minutes: num(cur?.extra_minutes) + num(args.minutes, 5) })
        .eq("id", num(args.orderId)).eq("restaurant_id", restaurantId);
      if (error) throw new Error(error.message);
      return { ok: true };
    }
    case "callWaiter": {
      const { data, error } = await db().rpc("call_waiter", {
        p_restaurant_id: restaurantId, p_table_no: num(args.tableNo, 1),
        p_reason: str(args.reason), p_note: str(args.note),
      });
      if (error) throw new Error(error.message);
      return data;
    }
    case "acknowledgeWaiterCall":
    case "resolveWaiterCall": {
      await requireManager(restaurantId);
      const { error } = await db().from("waiter_calls")
        .update({ status: action === "resolveWaiterCall" ? "done" : "acknowledged" })
        .eq("id", num(args.callId ?? args.id)).eq("restaurant_id", restaurantId);
      if (error) throw new Error(error.message);
      return { ok: true };
    }
    case "saveMenuItem": {
      await requireManager(restaurantId);
      const id = num(args.id ?? args.menuItemId);
      const row: Record<string, unknown> = {
        restaurant_id: restaurantId, name: str(args.name),
        category: str(args.category) || "Main", description: str(args.description),
        price: num(args.price), prep_minutes: num(args.prepMinutes, 15),
        spice_level: str(args.spiceLevel) || "none",
        available: args.available !== false,
      };
      // Only touch image_url when explicitly sent, so availability toggles
      // and text edits never wipe an uploaded food photo.
      if (typeof args.imageUrl === "string" && args.imageUrl) row.image_url = args.imageUrl;
      if (id > 0) {
        const { error } = await db().from("menu_items").update(row)
          .eq("id", id).eq("restaurant_id", restaurantId);
        if (error) throw new Error(error.message);
        return { ok: true, id };
      }
      const { data, error } = await db().from("menu_items").insert(row)
        .select("id").single();
      if (error) throw new Error(error.message);
      return { ok: true, id: num(data.id) };
    }
    case "uploadMenuItemImage": {
      await requireManager(restaurantId);
      const menuItemId = num(args.menuItemId ?? args.id);
      const mimeType = str(args.mimeType) || "image/jpeg";
      if (!["image/png", "image/jpeg", "image/webp", "image/gif"].includes(mimeType)) {
        throw new Error("শুধু ছবি (PNG/JPG/WebP/GIF) upload করা যাবে।");
      }
      const base64 = str(args.dataBase64);
      if (!base64 || base64.length > 7 * 1024 * 1024) {
        throw new Error("ছবি ৫ MB-এর বেশি হতে পারবে না।");
      }
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      const ext = mimeType.split("/")[1]?.replace("jpeg", "jpg") ?? "jpg";
      // Folder prefix = restaurant id; storage RLS only lets that
      // restaurant's manager (or admin) write inside it.
      const path = `${restaurantId}/${menuItemId}-${Date.now()}.${ext}`;
      const { error: upError } = await db().storage.from("menu-images")
        .upload(path, new Blob([bytes], { type: mimeType }), { contentType: mimeType, upsert: true });
      if (upError) throw new Error(upError.message);
      const { data: pub } = db().storage.from("menu-images").getPublicUrl(path);
      const { error } = await db().from("menu_items")
        .update({ image_url: pub.publicUrl })
        .eq("id", menuItemId).eq("restaurant_id", restaurantId);
      if (error) throw new Error(error.message);
      return { ok: true, imageUrl: pub.publicUrl };
    }
    case "removeMenuItemImage": {
      await requireManager(restaurantId);
      const menuItemId = num(args.menuItemId ?? args.id);
      const { data: existing } = await db().from("menu_items")
        .select("image_url").eq("id", menuItemId)
        .eq("restaurant_id", restaurantId).maybeSingle();
      const url = str(existing?.image_url);
      const marker = "/menu-images/";
      if (url.includes(marker)) {
        await db().storage.from("menu-images")
          .remove([decodeURIComponent(url.split(marker)[1] ?? "")]);
      }
      const { error } = await db().from("menu_items").update({ image_url: "" })
        .eq("id", menuItemId).eq("restaurant_id", restaurantId);
      if (error) throw new Error(error.message);
      return { ok: true };
    }
    case "deleteMenuItem": {
      await requireManager(restaurantId);
      const { error } = await db().from("menu_items").delete()
        .eq("id", num(args.id ?? args.menuItemId)).eq("restaurant_id", restaurantId);
      if (error) throw new Error(error.message);
      return { ok: true };
    }
    case "updateSettings": {
      await requireManager(restaurantId);
      const patch: Record<string, unknown> = {};
      if (str(args.name)) patch.name = str(args.name);
      if (str(args.tagline)) patch.tagline = str(args.tagline);
      if (str(args.phone)) patch.phone = str(args.phone);
      if (str(args.address)) patch.address = str(args.address);
      if (str(args.area)) patch.area = str(args.area);
      if (str(args.city)) patch.city = str(args.city);
      if (str(args.baseColor)) patch.base_color = str(args.baseColor);
      if (num(args.tableCount) > 0) patch.table_count = num(args.tableCount);
      if (Object.keys(patch).length === 0) return { ok: true };
      const { error } = await db().from("restaurants").update(patch).eq("id", restaurantId);
      if (error) throw new Error(error.message);
      return { ok: true };
    }
    case "submitSuggestion":
    case "submitReview": {
      const profile = await currentProfile();
      const { error } = await db().from("feedback").insert({
        restaurant_id: restaurantId || null,
        customer_id: profile?.id ?? null,
        kind: action === "submitReview" ? "review" : "suggestion",
        rating: num(args.rating) || null,
        message: (str(args.message) || str(args.text) || str(args.suggestion)).slice(0, 2000),
      });
      if (error) throw new Error(error.message);
      return { ok: true };
    }
    case "registerRestaurant": {
      const p = await currentProfile();
      if (!p || p.role !== "admin") {
        throw new Error("নতুন restaurant যোগ করতে admin login লাগবে (real backend mode)।");
      }
      const name = str(args.name) || str(args.restaurantName) || "New Restaurant";
      const slug = (str(args.slug) || name.toLowerCase().replace(/[^a-z0-9]+/g, "-"))
        .replace(/^-|-$/g, "") || `restaurant-${Date.now()}`;
      const { data, error } = await db().from("restaurants").insert({
        slug, name, area: str(args.area), city: str(args.city),
        phone: str(args.phone), table_count: num(args.tableCount, 10),
      }).select("id,slug").single();
      if (error) throw new Error(error.message);
      return { ok: true, restaurantId: data.id, slug: data.slug };
    }
    default:
      throw new Error(`"${action}" is not migrated to the Supabase backend yet.`);
  }
}
