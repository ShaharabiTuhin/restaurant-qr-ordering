// Demo stub of @hatch/space-sdk/client for the public Vercel demo.
// No backend: every action is answered client-side from seeded in-memory
// demo data (same demo restaurants/menu as the server seed), so landing,
// customer menu, kitchen and manager screens all work for trying the
// product. Data resets on page reload. Production uses Laravel + MySQL.
import { QueryClient } from "@tanstack/react-query";
import React from "react";

export const spaceQueryClient = new QueryClient({
  defaultOptions: { queries: { retry: false, staleTime: 3000 } },
});
export function SafeAreaTopScrim() { return null; }
export function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
    r.onerror = reject;
    r.readAsDataURL(file);
  });
}

const now = () => new Date().toISOString();
const inDays = (d) => new Date(Date.now() + d * 86400000).toISOString();
const hours = Object.fromEntries(["sat","sun","mon","tue","wed","thu","fri"].map((d) => [d, { open: "10:00", close: "23:00", closed: false }]));

const MENU_SEED = [
  ["Smash Beef Burger","Burger","Double smashed patty, cheddar, house sauce, brioche bun",420,4.8,15,"medium"],
  ["Grilled Chicken Burger","Burger","Char-grilled chicken, garlic mayo, crisp lettuce",350,4.6,14,"none"],
  ["Margherita Pizza","Pizza","San Marzano tomato, mozzarella, fresh basil",550,4.7,20,"none"],
  ["BBQ Chicken Pizza","Pizza","Smoky BBQ chicken, red onion, mozzarella",720,4.8,22,"none"],
  ["Cappuccino","Coffee","Double shot espresso, steamed milk, cocoa dust",220,4.7,5,"none"],
  ["Cold Brew Tonic","Coffee","18-hour cold brew over tonic, orange peel",280,4.5,4,"none"],
  ["Basque Cheesecake","Dessert","Caramelised top, creamy centre, berry compote",320,4.9,6,"none"],
  ["Fudge Brownie","Dessert","Warm dark-chocolate brownie, vanilla scoop",260,4.6,8,"none"],
  ["Beef Tehari","Bangla","Old-Dhaka style mustard-oil tehari, green chilli",380,4.8,18,"hot"],
  ["Chicken Biryani","Bangla","Fragrant basmati, saffron, boiled egg, raita",340,4.7,18,"medium"],
  ["Morog Polao","Bangla","Classic wedding-style polao, roast chicken, borhani",450,4.9,20,"mild"],
  ["Fuchka Platter","Bangla","Crisp shells, spiced potato, tamarind water",180,4.6,10,"medium"],
  ["Kacchi Biryani","Bangla","Mutton kacchi, potato, borhani — Friday special",520,4.9,25,"medium"],
  ["Mineral Water","Drinks","পানি — 500ml bottle",20,4.8,1,"none"],
  ["Coca-Cola","Drinks","কোল্ড ড্রিংকস — 250ml, ঠান্ডা",40,4.7,1,"none"],
  ["Borhani","Drinks","বোরহানি — টক-ঝাল দইয়ের পানীয়",80,4.8,2,"mild"],
];
const MENU_IMAGES = {
  "Smash Beef Burger": "https://images.unsplash.com/photo-1568901346375-23c9450c58cd?auto=format&fit=crop&w=800&q=80",
  "Grilled Chicken Burger": "https://images.unsplash.com/photo-1606755962773-d324e0a13086?auto=format&fit=crop&w=800&q=80",
  "Margherita Pizza": "https://images.unsplash.com/photo-1513104890138-7c749659a591?auto=format&fit=crop&w=800&q=80",
  "BBQ Chicken Pizza": "https://images.unsplash.com/photo-1565299624946-b28f40a0ae38?auto=format&fit=crop&w=800&q=80",
  "Cappuccino": "https://images.unsplash.com/photo-1509042239860-f550ce710b93?auto=format&fit=crop&w=800&q=80",
  "Cold Brew Tonic": "https://images.unsplash.com/photo-1517701604599-bb29b565090c?auto=format&fit=crop&w=800&q=80",
  "Basque Cheesecake": "https://images.unsplash.com/photo-1533134242443-d4fd215305ad?auto=format&fit=crop&w=800&q=80",
  "Fudge Brownie": "https://images.unsplash.com/photo-1606313564200-e75d5e30476c?auto=format&fit=crop&w=800&q=80",
  "Beef Tehari": "https://images.unsplash.com/photo-1512058564366-18510be2db19?auto=format&fit=crop&w=800&q=80",
  "Chicken Biryani": "https://images.unsplash.com/photo-1563379091339-03b21ab4a4f8?auto=format&fit=crop&w=800&q=80",
  "Morog Polao": "https://images.unsplash.com/photo-1596797038530-2c107229654b?auto=format&fit=crop&w=800&q=80",
  "Fuchka Platter": "https://images.unsplash.com/photo-1601050690597-df0568f70950?auto=format&fit=crop&w=800&q=80",
  "Kacchi Biryani": "https://images.unsplash.com/photo-1589302168068-964664d93dc0?auto=format&fit=crop&w=800&q=80",
  "Mineral Water": "https://images.unsplash.com/photo-1548839140-29a749e1cf4d?auto=format&fit=crop&w=800&q=80",
  "Coca-Cola": "https://images.unsplash.com/photo-1554866585-cd94860890b7?auto=format&fit=crop&w=800&q=80",
  "Borhani": "https://images.unsplash.com/photo-1571091718767-18b5b1457add?auto=format&fit=crop&w=800&q=80",
};
const menu = MENU_SEED.map(([name, category, description, price, rating, prepMinutes, spiceLevel], i) => ({
  id: i + 1, name, category, description, price, rating, prepMinutes,
  available: true, spiceLevel, allergyTags: "", variants: [], addons: [], imageUrl: MENU_IMAGES[name] ?? "",
}));
const categories = [...new Set(menu.map((m) => m.category))].map((name, i) => ({
  id: i + 1, name, sort: i, itemCount: menu.filter((m) => m.category === name).length,
}));


// Each demo restaurant has its own menu (own ids) so switching tenant in
// demo shows a different, alive-looking menu with food photos.
const extraItem = (id, name, category, description, price, rating, prepMinutes, spiceLevel, image) => ({
  id, name, category, description, price, rating, prepMinutes, available: true,
  spiceLevel, allergyTags: "", variants: [], addons: [], imageUrl: image,
});
const menusByTenant = {
  1: menu,
  2: [
    ...menu.filter((m) => ["Bangla", "Drinks"].includes(m.category))
      .map((m) => ({ ...m, id: m.id + 100 })),
    extraItem(201, "Beef Chaap & Luchi", "Bangla", "Slow-cooked beef chaap, fluffy luchi, onion salad", 320, 4.8, 20, "medium", "https://images.unsplash.com/photo-1546833999-b9f581a1996d?auto=format&fit=crop&w=800&q=80"),
    extraItem(202, "Haleem Bowl", "Bangla", "Beef haleem, ginger, green chilli, lemon", 220, 4.7, 12, "hot", "https://images.unsplash.com/photo-1547592166-23ac45744acd?auto=format&fit=crop&w=800&q=80"),
    extraItem(203, "Sweet Lassi", "Drinks", "Thick curd lassi, malai top", 120, 4.6, 3, "none", "https://images.unsplash.com/photo-1626200419199-391ae4be7a41?auto=format&fit=crop&w=800&q=80"),
  ],
  3: [
    ...menu.filter((m) => ["Burger", "Pizza", "Coffee", "Dessert", "Drinks"].includes(m.category))
      .map((m) => ({ ...m, id: m.id + 300 })),
    extraItem(401, "Skyline Pasta Alfredo", "Pizza", "Creamy alfredo, grilled chicken, parmesan", 620, 4.8, 18, "none", "https://images.unsplash.com/photo-1621996346565-e3dbc646d9a9?auto=format&fit=crop&w=800&q=80"),
    extraItem(402, "Sunset Mocktail", "Drinks", "Orange, grenadine, soda, mint", 240, 4.7, 4, "none", "https://images.unsplash.com/photo-1556679343-c7306c1976bc?auto=format&fit=crop&w=800&q=80"),
    extraItem(403, "Grilled Platter for Two", "Burger", "Chicken, beef strips, wedges, house dips", 990, 4.9, 25, "medium", "https://images.unsplash.com/photo-1555939594-58d7cb561ad1?auto=format&fit=crop&w=800&q=80"),
  ],
};
const menuOf = (id) => menusByTenant[Number(id)] ?? menusByTenant[1];
const categoriesOf = (items) => [...new Set(items.map((m) => m.category))].map((name, i) => ({
  id: i + 1, name, sort: i, itemCount: items.filter((m) => m.category === name).length,
}));

const TENANTS = [
  { id: 1, slug: "cafe-agrabad", name: "Café Agrabad", tagline: "Coffee, burgers & Bangla classics", area: "Agrabad", city: "Chattogram", baseColor: "#0B3D26", plan: "growth", tableCount: 10 },
  { id: 2, slug: "dhaba-house", name: "Dhaba House", tagline: "Tehari & biryani, old-Dhaka style", area: "GEC Circle", city: "Chattogram", baseColor: "#6d1f2c", plan: "starter", tableCount: 8 },
  { id: 3, slug: "rooftop-71", name: "Rooftop 71", tagline: "Skyline dining & coffee", area: "Banani", city: "Dhaka", baseColor: "#1e3a5f", plan: "pro", tableCount: 15 },
];
const planPrice = { starter: 499, growth: 999, pro: 1999 };
const billing = () => ({
  state: "trial", prepaid: true, cycleEndsAt: inDays(24), payBeforeAt: inDays(24),
  nextCycleStartsAt: inDays(24), graceEndsAt: inDays(27), daysLeft: 24, paidInAdvance: false,
});
const tenantOf = (id) => {
  const t = TENANTS.find((x) => x.id === Number(id)) ?? TENANTS[0];
  return {
    id: t.id, slug: t.slug, name: t.name, plan: t.plan, status: "trial",
    tableCount: t.tableCount, maxTables: t.plan === "pro" ? 999 : t.plan === "growth" ? 25 : 10,
    planPrice: planPrice[t.plan], trialEndsAt: inDays(24), subscriptionEndsAt: inDays(24),
    billing: billing(),
    features: { games: t.plan !== "starter", portpos: t.plan !== "starter", crossTable: t.plan === "pro", reports: t.plan === "pro" },
  };
};
const brandOf = (id) => {
  const t = TENANTS.find((x) => x.id === Number(id)) ?? TENANTS[0];
  return {
    restaurantName: t.name, location: `${t.area}, ${t.city}`, baseColor: t.baseColor,
    tagline: t.tagline, logoUrl: "", phone: "", facebookUrl: "", openingHours: "10 AM – 11 PM",
    slug: t.slug, address: t.area, area: t.area, city: t.city, hours, specialClosedDates: [],
    allowPreorder: true, gamesEnabled: true, readingEnabled: true, reviewsEnabled: true,
    wifiSsid: "", charityEnabled: true, charityFundName: "সবার জন্য খাবার",
    charityMessage: "আপনার ছোট্ট সাহায্যে একজন মানুষের এক বেলা খাবার।",
    receiptWidth: 80, receiptFont: "normal", floorMode: "simple",
    floors: [{ floor: 0, label: "Ground Floor", tables: t.tableCount }],
    openNow: true, closesAt: inDays(0), nextOpeningAt: "",
  };
};
const tablesOf = (id) => {
  const t = TENANTS.find((x) => x.id === Number(id)) ?? TENANTS[0];
  return Array.from({ length: t.tableCount }, (_, i) => ({
    tableNo: i + 1, tableId: `T${String(i + 1).padStart(2, "0")}`, floorLabel: "Ground Floor", seats: 4,
  }));
};
const charity = { enabled: true, fundName: "সবার জন্য খাবার", message: "", collected: 1250, spent: 900, balance: 350, mealsServed: 18, spending: [] };
const offers = [{ id: 1, title: "10% off above ৳500", code: "EIBHAI10", kind: "percent", value: 10, minOrder: 500, validFrom: "", validTo: "", autoApply: false, active: true, usageCount: 3 }];

let orderSeq = 100;
const mkOrder = (tableNo, status, items, minsAgo) => ({
  id: ++orderSeq, orderCode: `T${String(tableNo).padStart(2, "0")}-DEMO-${orderSeq}`,
  tableNo, status, note: "", total: items.reduce((s, i) => s + i.price * i.qty, 0),
  paymentMethod: "", paid: false, billRequested: false, cashPending: false,
  prepMinutes: 15, extraMinutes: 0, orderType: "dine_in", platform: "", externalRef: "",
  commissionPct: 0, customerName: "", customerPhone: "", pickupAt: null, parcelFee: 0,
  createdAt: new Date(Date.now() - minsAgo * 60000).toISOString(), items,
});
const item = (id, qty) => { const m = menu[id - 1]; return { name: m.name, price: m.price, qty, modifierLabel: "" }; };
let orders = [
  mkOrder(3, "placed", [item(1, 2), item(15, 2)], 2),
  mkOrder(5, "cooking", [item(9, 1), item(16, 1)], 9),
  mkOrder(7, "ready", [item(5, 2), item(7, 1)], 16),
  mkOrder(2, "served", [item(10, 2)], 40),
  mkOrder(4, "cooking", [item(4, 1), item(6, 2)], 12),
  mkOrder(8, "placed", [item(13, 1), item(12, 1), item(16, 2)], 4),
  mkOrder(1, "served", [item(5, 1), item(8, 1)], 65),
  mkOrder(6, "served", [item(11, 2), item(14, 2)], 95),
];
orders[5].note = "ঝাল কম দেবেন, ধন্যবাদ";
let waiterCalls = [{
  id: 1, tableNo: 5, createdAt: new Date(Date.now() - 3 * 60000).toISOString(),
  status: "waiting", reason: "water", note: "", callCount: 1,
  lastCallAt: new Date(Date.now() - 3 * 60000).toISOString(),
  acknowledgedAt: null, resolvedAt: null,
}];
const demoFeedback = [
  { id: 1, kind: "review", rating: 5, message: "Burger আর cappuccino দুটোই দারুণ — QR order খুব সহজ ছিল।", status: "new", createdAt: inDays(-1) },
  { id: 2, kind: "review", rating: 4, message: "Tehari-র স্বাদ ভালো, শুধু একটু দেরি হয়েছে।", status: "seen", createdAt: inDays(-2) },
  { id: 3, kind: "suggestion", rating: null, message: "Weekend-এ kacchi combo রাখলে ভালো হয়।", status: "new", createdAt: inDays(-3) },
];

const managerState = (id) => ({
  brand: brandOf(id), tenant: tenantOf(id),
  profile: {
    name: brandOf(id).restaurantName, tagline: brandOf(id).tagline, ownerName: "Demo Owner",
    phone: "", address: brandOf(id).address, area: brandOf(id).area, city: brandOf(id).city,
    facebookUrl: "", openingHours: "10 AM – 11 PM", slug: brandOf(id).slug,
    baseColor: brandOf(id).baseColor, logoUrl: "", tableCount: tenantOf(id).tableCount,
    parcelFee: 60, hours, specialClosedDates: [], allowPreorder: true, gamesEnabled: true,
    readingEnabled: true, reviewsEnabled: true, referralCode: "DEMO", wifiSsid: "",
    bookingBlocked: [], charityEnabled: true, charityFundName: charity.fundName,
    charityMessage: "", receiptWidth: 80, receiptFont: "normal",
  },
  billing: { vatRate: 5, serviceRate: 0, parcelFee: 60 },
  bills: [], paymentAttempts: [],
  portpos: { status: "sandbox", mode: "sandbox", merchantKeyMasked: "", appKeyMasked: "", hasMerchantKey: false, hasAppKey: false, cardFeeRate: 2.5, mfsFeeRate: 2.2, fixedFee: 1 },
  orderBaseUrl: "", pinIsDefault: true, demoMode: true,
  tableTokens: tablesOf(id).map((t) => ({ tableNo: t.tableNo, token: "demo" })),
  parcelToken: "demo", broadcasts: [], menu: menuOf(id), categories: categoriesOf(menuOf(id)), orders,
  waiterCalls, waiterCallHistory: waiterCalls,
  gameLeaderboard: [], gameRewards: [],
  todaySales: 8450, todayCashSales: 5200, todayOnlineSales: 3250, todayFees: 72,
  todayNet: 8378, todayOrders: 23, todayPaidOrders: 19,
  bookings: [{ id: 1, bookingCode: "BK-DEMO-7", name: "Demo Guest", phone: "", guests: 6, date: inDays(1).slice(0, 10), time: "19:30", status: "pending", note: "Window seat" }], pendingBookings: 1, offers,
  reviews: { average: 4.7, count: 128, lowCount: 3, recent: demoFeedback.filter((f) => f.kind === "review") },
  suggestions: demoFeedback,
  stock: [
    { id: 1, name: "Chicken", qty: 18, unit: "kg", threshold: 10, low: false, unitPrice: 280 },
    { id: 2, name: "Beef", qty: 6, unit: "kg", threshold: 8, low: true, unitPrice: 750 },
    { id: 3, name: "Coffee beans", qty: 3, unit: "kg", threshold: 5, low: true, unitPrice: 1800 },
  ],
  recipes: [], plateCosts: [], wastage: [],
  staffList: [
    { id: 1, name: "Rahim Uddin", role: "Chef", phone: "", monthlySalary: 25000, active: true, todayStatus: "present", monthPaid: 0 },
    { id: 2, name: "Karim Mia", role: "Waiter", phone: "", monthlySalary: 15000, active: true, todayStatus: "present", monthPaid: 0 },
  ],
  salaryRecords: [], branches: [], commissionTotal: 0,
  tables: tablesOf(id).map((t) => ({
    tableNo: t.tableNo, seats: 4, zone: "", tableId: t.tableId, floorNo: 0,
    floorLabel: "Ground Floor",
    status: orders.some((o) => o.tableNo === t.tableNo && o.status !== "served") ? "occupied" : "free",
    cleaningSince: 0, guestsToday: 6,
  })),
  contacts: [], tipsToday: 320, tipsMonth: 4100, charity, cashPending: [], pendingShares: [],
  zToday: { salesTotal: 8450, cashExpected: 5200, onlineTotal: 3250, discountTotal: 150, vatTotal: 402, bills: 19, closed: false, cashCounted: 0 },
  topItems: [{ name: "Smash Beef Burger", qty: 14, revenue: 5880 }, { name: "Chicken Biryani", qty: 11, revenue: 3740 }],
  salesByHour: [{ hour: 13, total: 2400 }, { hour: 19, total: 3900 }, { hour: 20, total: 2150 }],
  salesByDay: [{ day: "Today", total: 8450 }],
});

function dispatch(action, args = {}) {
  const id = args.restaurantId ?? 1;
  switch (action) {
    case "getPublicTenants":
      return { tenants: TENANTS.map((t) => ({ ...t, logoUrl: "", status: "trial" })) };
    case "getPublicProfile":
      return { brand: brandOf(id), tenant: tenantOf(id), menu: menuOf(id), charity, tables: tablesOf(id) };
    case "getCustomerState":
      return {
        tokenValid: true, demoMode: true, brand: brandOf(id), tenant: tenantOf(id),
        billing: { vatRate: 5, serviceRate: 0, parcelFee: 60 }, menu: menuOf(id), categories: categoriesOf(menuOf(id)),
        orders: orders.filter((o) => o.tableNo === Number(args.tableNo || 0)),
        waiterWaiting: waiterCalls.some((c) => c.tableNo === Number(args.tableNo) && c.status !== "done"),
        waiterCall: waiterCalls.find((c) => c.tableNo === Number(args.tableNo) && c.status !== "done") ?? null,
        resolvedTableNo: Number(args.tableNo || 0), tables: tablesOf(id), offers,
        lastBill: null, shares: [],
        payment: { provider: "portpos", status: "sandbox", onlineEnabled: true, cardFeeRate: 2.5, mfsFeeRate: 2.2, fixedFee: 1 },
      };
    case "getKitchenState":
      return {
        brand: brandOf(id), tenant: tenantOf(id),
        orders: orders.filter((o) => ["placed", "cooking", "ready"].includes(o.status)).map((o) => ({
          id: o.id, orderCode: o.orderCode, tableNo: o.tableNo, status: o.status, note: o.note,
          createdAt: o.createdAt, prepMinutes: o.prepMinutes, extraMinutes: o.extraMinutes,
          orderType: o.orderType, platform: "", externalRef: "", customerName: "",
          customerPhone: "", pickupAt: null,
          items: o.items.map((i) => ({ name: i.name, qty: i.qty, modifierLabel: i.modifierLabel })),
        })),
      };
    case "getManagerState": return managerState(id);
    case "verifyPin":
      if (String(args.pin) !== "1234") throw new Error("Wrong PIN. Demo PIN is 1234.");
      return { ok: true };
    case "placeOrder": {
      const items = (args.items ?? []).map((i) => {
        const items0 = menuOf(id); const m = items0.find((x) => x.id === Number(i.menuItemId ?? i.id)) ?? items0[0];
        return { name: m.name, price: m.price, qty: Number(i.qty ?? 1), modifierLabel: i.modifierLabel ?? "" };
      });
      const o = mkOrder(Number(args.tableNo || 1), "placed", items.length ? items : [item(1, 1)], 0);
      o.note = args.note ?? ""; orders = [o, ...orders];
      return { ok: true, orderId: o.id, orderCode: o.orderCode, total: o.total };
    }
    case "updateOrderStatus": {
      const o = orders.find((x) => x.id === Number(args.orderId));
      if (o) o.status = args.status;
      return { ok: true };
    }
    case "addExtraTime": {
      const o = orders.find((x) => x.id === Number(args.orderId));
      if (o) o.extraMinutes += Number(args.minutes ?? 5);
      return { ok: true };
    }
    case "callWaiter": {
      const c = { id: waiterCalls.length + 1, tableNo: Number(args.tableNo || 1), createdAt: now(), status: "waiting", reason: args.reason ?? "", note: args.note ?? "", callCount: 1, lastCallAt: now(), acknowledgedAt: null, resolvedAt: null };
      waiterCalls = [c, ...waiterCalls];
      return { ok: true };
    }
    case "acknowledgeWaiterCall": case "resolveWaiterCall": {
      const c = waiterCalls.find((x) => x.id === Number(args.callId ?? args.id));
      if (c) c.status = action === "resolveWaiterCall" ? "done" : "acknowledged";
      return { ok: true };
    }
    case "getExpenses":
      return { expenses: [], summaryByCategory: [], totalExpenses: 0, paidExpenses: 0, unpaidExpenses: 0, salesThisMonth: 8450, netProfit: 8450, dueSoon: [] };
    case "getGames":
      return { tableScores: [], leaderboard: [], challenge: [], memoryBest: 0 };
    case "getPlatformState":
      if (String(args.pin) !== "9999") throw new Error("Wrong PIN. Demo owner PIN is 9999.");
      return {
        kpis: { totalRestaurants: 3, active: 0, trial: 3, expired: 0, suspended: 0, mrr: 3497, todayOrders: 23, totalSalesProcessed: 8450, subscriptionRevenueThisMonth: 0, setupFeesCollected: 0, setupFeesPending: 0 },
        tenants: TENANTS.map((t) => ({
          id: t.id, slug: t.slug, name: t.name, ownerName: "Demo Owner", phone: "", area: t.area,
          city: t.city, baseColor: t.baseColor, plan: t.plan, planPrice: planPrice[t.plan],
          status: "trial", tableCount: t.tableCount, maxTables: 25, trialEndsAt: inDays(24),
          subscriptionEndsAt: inDays(24), billing: billing(), ordersToday: 8, salesToday: 2800,
          salesThisMonth: 2800, lastActiveAt: now(), setupFee: 0, setupFeePaid: false,
          referralCode: "DEMO", referredByCode: "", referralCreditMonths: 0,
        })),
        expiringSoon: [], inactive: [], paymentDue: [], signupsByMonth: [],
        broadcasts: [], suggestions: [], printerRequests: [], subscriptionPayments: [],
      };
    case "getPlatformRestaurantDetail":
      return { tenant: null, orders: [], bills: [] };
    case "getHardwareCatalog":
      return { items: [
        { id: 1, itemKey: "tablet-pos", nameBn: "Tablet POS", nameEn: "Tablet POS", descBn: "Counter billing tablet", descEn: "Counter billing tablet", price: 14500 },
        { id: 2, itemKey: "thermal-printer", nameBn: "Thermal printer 80mm", nameEn: "Thermal printer 80mm", descBn: "Kitchen/billing printer", descEn: "Kitchen/billing printer", price: 6500 },
        { id: 3, itemKey: "qr-stands", nameBn: "QR stand cards (10)", nameEn: "QR stand cards (10)", descBn: "Table QR stands", descEn: "Table QR stands", price: 1200 },
      ] };
    case "getHardwareAdmin":
      return { items: [], orders: [] };
    case "registerRestaurant":
      return { ok: true, restaurantId: 1, slug: "cafe-agrabad" };
    case "createBooking":
      return { ok: true, bookingCode: "BK-DEMO-1" };
    case "syncOfflineAction": {
      let inner = {};
      try { inner = JSON.parse(args.argsJson ?? "{}"); } catch { inner = {}; }
      return { ok: true, resultJson: JSON.stringify(dispatch(args.action, inner)) };
    }
    case "saveMenuItem": {
      const items = menuOf(id);
      const existing = items.find((x) => x.id === Number(args.id ?? args.menuItemId));
      if (existing) {
        Object.assign(existing, {
          name: args.name ?? existing.name, category: args.category ?? existing.category,
          description: args.description ?? existing.description,
          price: Number(args.price ?? existing.price),
          rating: Number(args.rating ?? existing.rating),
          prepMinutes: Number(args.prepMinutes ?? existing.prepMinutes),
          available: args.available !== false,
          spiceLevel: args.spiceLevel ?? existing.spiceLevel,
          allergyTags: args.allergyTags ?? existing.allergyTags,
          variants: args.variants ?? existing.variants,
          addons: args.addons ?? existing.addons,
        });
        return { ok: true, id: existing.id };
      }
      const created = {
        id: Math.max(0, ...items.map((x) => x.id)) + 1,
        name: args.name ?? "New dish", category: args.category ?? "Main",
        description: args.description ?? "", price: Number(args.price ?? 0),
        rating: Number(args.rating ?? 4.5), prepMinutes: Number(args.prepMinutes ?? 15),
        available: args.available !== false, spiceLevel: args.spiceLevel ?? "none",
        allergyTags: args.allergyTags ?? "", variants: args.variants ?? [],
        addons: args.addons ?? [], imageUrl: "",
      };
      items.push(created);
      return { ok: true, id: created.id };
    }
    case "deleteMenuItem": {
      const items = menuOf(id);
      const idx = items.findIndex((x) => x.id === Number(args.id ?? args.menuItemId));
      if (idx >= 0) items.splice(idx, 1);
      return { ok: true };
    }
    case "uploadMenuItemImage": {
      // Demo: keep the compressed photo as an in-memory data URL.
      const m = menuOf(id).find((x) => x.id === Number(args.menuItemId ?? args.id));
      if (m && args.dataBase64) m.imageUrl = `data:${args.mimeType ?? "image/jpeg"};base64,${args.dataBase64}`;
      return { ok: true, imageUrl: m?.imageUrl ?? "" };
    }
    case "removeMenuItemImage": {
      const m = menuOf(id).find((x) => x.id === Number(args.menuItemId ?? args.id));
      if (m) m.imageUrl = "";
      return { ok: true };
    }
    default:
      return { ok: true };
  }
}

export function createActionClient() {
  return new Proxy({}, {
    get: (_t, prop) => async (args = {}) => dispatch(String(prop), args ?? {}),
  });
}
