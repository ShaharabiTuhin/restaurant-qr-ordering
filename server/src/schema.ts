import { integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

// Platform-level settings (super admin). Tenant config lives on `restaurants`.
export const settings = sqliteTable("settings", {
  id: integer("id").primaryKey(),
  restaurantName: text("restaurant_name").notNull().default(""),
  location: text("location").notNull().default(""),
  baseColor: text("base_color").notNull().default("#0B3D26"),
  managerPin: text("manager_pin").notNull().default("1234"),
  orderBaseUrl: text("order_base_url").notNull().default(""),
  vatRate: real("vat_rate").notNull().default(5),
  serviceRate: real("service_rate").notNull().default(0),
  pinFailCount: integer("pin_fail_count").notNull().default(0),
  pinLockedUntil: integer("pin_locked_until").notNull().default(0),
  platformPin: text("platform_pin").notNull().default("9999"),
  portposMode: text("portpos_mode").notNull().default("sandbox"),
  portposMerchantKey: text("portpos_merchant_key").notNull().default(""),
  portposAppKey: text("portpos_app_key").notNull().default(""),
  portposCardFeeRate: real("portpos_card_fee_rate").notNull().default(2.5),
  portposMfsFeeRate: real("portpos_mfs_fee_rate").notNull().default(2.2),
  portposFixedFee: integer("portpos_fixed_fee").notNull().default(1),
});

// One row per tenant restaurant. Every operational table carries
// restaurant_id and every action scopes its queries by it — tenants are
// fully isolated. PortPos keys live server-side only, never returned to a
// frontend (manager sees masked values, customers see only mode/status).
export const restaurants = sqliteTable("restaurants", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  slug: text("slug").notNull().default(""),
  name: text("name").notNull(),
  tagline: text("tagline").notNull().default(""),
  ownerName: text("owner_name").notNull().default(""),
  phone: text("phone").notNull().default(""),
  address: text("address").notNull().default(""),
  area: text("area").notNull().default(""),
  city: text("city").notNull().default(""),
  facebookUrl: text("facebook_url").notNull().default(""),
  openingHours: text("opening_hours").notNull().default(""),
  hoursJson: text("hours_json").notNull().default(""),
  specialClosedJson: text("special_closed_json").notNull().default("[]"),
  allowPreorder: integer("allow_preorder").notNull().default(0),
  gamesEnabled: integer("games_enabled").notNull().default(1),
  charityEnabled: integer("charity_enabled").notNull().default(1),
  receiptWidth: integer("receipt_width").notNull().default(80),
  receiptFont: text("receipt_font").notNull().default("normal"),
  charityFundName: text("charity_fund_name").notNull().default("মানবিক ফান্ড"),
  charityMessage: text("charity_message").notNull().default("আপনার ছোট্ট অনুদানে আমরা অসহায় মানুষদের খাবার খাওয়াই।"),
  readingEnabled: integer("reading_enabled").notNull().default(1),
  reviewsEnabled: integer("reviews_enabled").notNull().default(1),
  setupFee: integer("setup_fee").notNull().default(0),
  setupFeePaid: integer("setup_fee_paid").notNull().default(0),
  referralCode: text("referral_code").notNull().default(""),
  referredByCode: text("referred_by_code").notNull().default(""),
  referralCreditMonths: integer("referral_credit_months").notNull().default(0),
  wifiSsid: text("wifi_ssid").notNull().default(""),
  // Per-table QR tokens derive from this secret; never sent to a frontend
  // except as derived per-table tokens on the manager QR sheet.
  qrSecret: text("qr_secret").notNull().default(""),
  ownerGroup: text("owner_group").notNull().default(""),
  bookingBlockedJson: text("booking_blocked_json").notNull().default("[]"),
  logoBlobKey: text("logo_blob_key").notNull().default(""),
  baseColor: text("base_color").notNull().default("#0B3D26"),
  tableCount: integer("table_count").notNull().default(10),
  // Table numbering: simple = T1, T2 … T13. multi = first digit is the
  // floor: T107 = 1st floor table 7, T316 = 3rd floor table 16,
  // T007 = ground floor table 7. tableNo stores floor*100+seq in multi.
  floorMode: text("floor_mode", { enum: ["simple", "multi"] }).notNull().default("simple"),
  floorsJson: text("floors_json").notNull().default("[]"),
  // Old QR table numbers -> new tableNo after a mode switch, so printed
  // QR cards keep working and order history is preserved.
  tableAliasJson: text("table_alias_json").notNull().default("{}"),
  orderBaseUrl: text("order_base_url").notNull().default(""),
  vatRate: real("vat_rate").notNull().default(5),
  serviceRate: real("service_rate").notNull().default(0),
  parcelFee: integer("parcel_fee").notNull().default(20),
  managerPin: text("manager_pin").notNull().default("1234"),
  pinFailCount: integer("pin_fail_count").notNull().default(0),
  pinLockedUntil: integer("pin_locked_until").notNull().default(0),
  plan: text("plan", { enum: ["starter", "growth", "pro"] }).notNull().default("starter"),
  status: text("status", { enum: ["trial", "active", "expired", "suspended"] })
    .notNull()
    .default("trial"),
  trialEndsAt: integer("trial_ends_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  subscriptionEndsAt: integer("subscription_ends_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  // PortPos (formerly PortWallet, by Portonics) gateway config per tenant.
  portposMode: text("portpos_mode", { enum: ["sandbox", "live"] }).notNull().default("sandbox"),
  portposMerchantKey: text("portpos_merchant_key").notNull().default(""),
  portposAppKey: text("portpos_app_key").notNull().default(""),
  portposCardFeeRate: real("portpos_card_fee_rate").notNull().default(2.5),
  portposMfsFeeRate: real("portpos_mfs_fee_rate").notNull().default(2.2),
  portposFixedFee: integer("portpos_fixed_fee").notNull().default(1),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const subscriptionPayments = sqliteTable("subscription_payments", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  restaurantId: integer("restaurant_id").notNull(),
  amount: integer("amount").notNull(),
  method: text("method").notNull().default("bKash"),
  months: integer("months").notNull().default(1),
  note: text("note").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const menuItems = sqliteTable("menu_items", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  restaurantId: integer("restaurant_id").notNull().default(1),
  name: text("name").notNull(),
  category: text("category").notNull(),
  description: text("description").notNull().default(""),
  price: integer("price").notNull(),
  rating: real("rating").notNull().default(4.5),
  prepMinutes: integer("prep_minutes").notNull().default(15),
  available: integer("available").notNull().default(1),
  spiceLevel: text("spice_level", { enum: ["none", "mild", "medium", "hot"] }).notNull().default("none"),
  allergyTags: text("allergy_tags").notNull().default(""),
  variantsJson: text("variants_json").notNull().default("[]"),
  addonsJson: text("addons_json").notNull().default("[]"),
  // Optional food photo (manager upload). Empty = no image shown anywhere.
  imageBlobKey: text("image_blob_key").notNull().default(""),
  sort: integer("sort").notNull().default(0),
});

// Manager-defined menu categories (add / rename / delete / reorder).
// Menu items keep the category name as text; renaming a category rewrites
// its items, deleting moves its items to another category.
export const menuCategories = sqliteTable("menu_categories", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  restaurantId: integer("restaurant_id").notNull().default(1),
  name: text("name").notNull(),
  sort: integer("sort").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const orders = sqliteTable("orders", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  restaurantId: integer("restaurant_id").notNull().default(1),
  // Human-readable order ID: T07-20261223-0116 (table-date-time, -2 on collision).
  orderCode: text("order_code").notNull().default(""),
  orderDate: text("order_date").notNull().default(""),
  orderTime: text("order_time").notNull().default(""),
  dailySerial: integer("daily_serial").notNull().default(0),
  tableNo: integer("table_no").notNull(),
  status: text("status", { enum: ["placed", "cooking", "ready", "served", "cancelled"] })
    .notNull()
    .default("placed"),
  note: text("note").notNull().default(""),
  total: integer("total").notNull(),
  paymentMethod: text("payment_method").notNull().default(""),
  billId: integer("bill_id"),
  billRequested: integer("bill_requested").notNull().default(0),
  cashPending: integer("cash_pending").notNull().default(0),
  pendingTip: integer("pending_tip").notNull().default(0),
  pendingCharity: integer("pending_charity").notNull().default(0),
  pendingCoupon: text("pending_coupon").notNull().default(""),
  pendingTendered: integer("pending_tendered").notNull().default(0),
  orderType: text("order_type", { enum: ["dine_in", "parcel", "delivery"] }).notNull().default("dine_in"),
  platform: text("platform").notNull().default(""),
  externalRef: text("external_ref").notNull().default(""),
  commissionPct: real("commission_pct").notNull().default(0),
  customerName: text("customer_name").notNull().default(""),
  customerPhone: text("customer_phone").notNull().default(""),
  pickupAt: integer("pickup_at", { mode: "timestamp_ms" }),
  parcelFee: integer("parcel_fee").notNull().default(0),
  prepMinutes: integer("prep_minutes").notNull().default(15),
  extraMinutes: integer("extra_minutes").notNull().default(0),
  paid: integer("paid").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const orderItems = sqliteTable("order_items", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  orderId: integer("order_id").notNull(),
  name: text("name").notNull(),
  price: integer("price").notNull(),
  qty: integer("qty").notNull(),
  modifierLabel: text("modifier_label").notNull().default(""),
});

// Call waiter / Need help alarm. One active row per table; urgent re-calls
// (after a 60s cooldown) bump callCount and re-alarm the same row. Rows are
// kept after Done as the call history log.
export const waiterCalls = sqliteTable("waiter_calls", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  restaurantId: integer("restaurant_id").notNull().default(1),
  tableNo: integer("table_no").notNull(),
  status: text("status", { enum: ["waiting", "acknowledged", "done"] }).notNull().default("waiting"),
  reason: text("reason", { enum: ["", "water", "bill", "problem", "other"] }).notNull().default(""),
  note: text("note").notNull().default(""),
  callCount: integer("call_count").notNull().default(1),
  lastCallAt: integer("last_call_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  acknowledgedAt: integer("acknowledged_at", { mode: "timestamp_ms" }),
  resolvedAt: integer("resolved_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const bills = sqliteTable("bills", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  restaurantId: integer("restaurant_id").notNull().default(1),
  invoiceNo: text("invoice_no").notNull().default(""),
  tableNo: integer("table_no").notNull(),
  itemsJson: text("items_json").notNull().default("[]"),
  subtotal: integer("subtotal").notNull(),
  vatRate: real("vat_rate").notNull(),
  vatAmount: integer("vat_amount").notNull(),
  serviceRate: real("service_rate").notNull(),
  serviceAmount: integer("service_amount").notNull(),
  discountPct: real("discount_pct").notNull().default(0),
  discountAmount: integer("discount_amount").notNull().default(0),
  total: integer("total").notNull(),
  method: text("method").notNull(),
  tendered: integer("tendered").notNull().default(0),
  changeAmount: integer("change_amount").notNull().default(0),
  provider: text("provider").notNull().default("manual"),
  providerTxnId: text("provider_txn_id").notNull().default(""),
  feeAmount: integer("fee_amount").notNull().default(0),
  netAmount: integer("net_amount").notNull().default(0),
  orderCodesJson: text("order_codes_json").notNull().default("[]"),
  couponCode: text("coupon_code").notNull().default(""),
  tipAmount: integer("tip_amount").notNull().default(0),
  charityAmount: integer("charity_amount").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// One row per online payment attempt (PortPos module). A bill is marked paid
// only after the server verifies the callback against this row: tenant, table
// session token, amount and invoice number must all match.
export const paymentAttempts = sqliteTable("payment_attempts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  restaurantId: integer("restaurant_id").notNull().default(1),
  tableNo: integer("table_no").notNull(),
  invoiceNo: text("invoice_no").notNull(),
  amount: integer("amount").notNull(),
  provider: text("provider").notNull().default("portpos"),
  status: text("status", { enum: ["pending", "success", "failed", "cancelled"] })
    .notNull()
    .default("pending"),
  providerTxnId: text("provider_txn_id").notNull().default(""),
  method: text("method").notNull().default(""),
  feeAmount: integer("fee_amount").notNull().default(0),
  netAmount: integer("net_amount").notNull().default(0),
  billId: integer("bill_id"),
  mode: text("mode", { enum: ["sandbox", "live"] }).notNull().default("sandbox"),
  sessionTokenHash: text("session_token_hash").notNull().default(""),
  customerPhone: text("customer_phone").notNull().default(""),
  failureReason: text("failure_reason").notNull().default(""),
  couponCode: text("coupon_code").notNull().default(""),
  tipAmount: integer("tip_amount").notNull().default(0),
  charityAmount: integer("charity_amount").notNull().default(0),
  shareAmount: integer("share_amount").notNull().default(0),
  payerName: text("payer_name").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// One row per split-bill share payment (each person pays their own share).
export const sharePayments = sqliteTable("share_payments", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  restaurantId: integer("restaurant_id").notNull().default(1),
  tableNo: integer("table_no").notNull().default(0),
  payerName: text("payer_name").notNull().default(""),
  amount: integer("amount").notNull(),
  tipAmount: integer("tip_amount").notNull().default(0),
  charityAmount: integer("charity_amount").notNull().default(0),
  method: text("method").notNull().default("Cash"),
  provider: text("provider").notNull().default("manual"),
  providerTxnId: text("provider_txn_id").notNull().default(""),
  billId: integer("bill_id"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// Charity fund spending: restaurant feeds poor people from customer donations.
export const charitySpending = sqliteTable("charity_spending", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  restaurantId: integer("restaurant_id").notNull().default(1),
  spendDate: text("spend_date").notNull(),
  amount: integer("amount").notNull(),
  meals: integer("meals").notNull().default(0),
  note: text("note").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const gameScores = sqliteTable("game_scores", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  restaurantId: integer("restaurant_id").notNull().default(1),
  tableNo: integer("table_no").notNull(),
  playerName: text("player_name").notNull(),
  game: text("game", { enum: ["memory", "tap", "quiz", "ludo", "chess", "ttt"] }).notNull(),
  score: integer("score").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const gameRewards = sqliteTable("game_rewards", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  restaurantId: integer("restaurant_id").notNull().default(1),
  tableNo: integer("table_no").notNull(),
  note: text("note").notNull().default("Free dessert"),
  honoured: integer("honoured").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const restaurantTables = sqliteTable("restaurant_tables", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  restaurantId: integer("restaurant_id").notNull().default(1),
  tableNo: integer("table_no").notNull().default(1),
  label: text("label").notNull(),
  seats: integer("seats").notNull().default(4),
  zone: text("zone").notNull().default(""),
  floorNo: integer("floor_no").notNull().default(0),
  floorLabel: text("floor_label").notNull().default(""),
  needsCleaningSince: integer("needs_cleaning_since").notNull().default(0),
});

export const bookings = sqliteTable("bookings", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  restaurantId: integer("restaurant_id").notNull().default(1),
  bookingCode: text("booking_code").notNull().default(""),
  customerName: text("customer_name").notNull(),
  customerPhone: text("customer_phone").notNull(),
  bookingDate: text("booking_date").notNull(),
  bookingTime: text("booking_time").notNull(),
  guests: integer("guests").notNull().default(2),
  occasion: text("occasion").notNull().default(""),
  surprise: integer("surprise").notNull().default(0),
  preferredTable: integer("preferred_table"),
  status: text("status", { enum: ["pending", "confirmed", "declined", "completed", "no_show"] })
    .notNull()
    .default("pending"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const expenses = sqliteTable("expenses", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  restaurantId: integer("restaurant_id").notNull().default(1),
  expenseDate: text("expense_date").notNull(),
  category: text("category").notNull(),
  amount: integer("amount").notNull(),
  note: text("note").notNull().default(""),
  supplier: text("supplier").notNull().default(""),
  item: text("item").notNull().default(""),
  qty: real("qty").notNull().default(0),
  unit: text("unit").notNull().default(""),
  unitPrice: integer("unit_price").notNull().default(0),
  paid: integer("paid").notNull().default(1),
  dueDate: text("due_date").notNull().default(""),
  recurring: integer("recurring").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const offers = sqliteTable("offers", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  restaurantId: integer("restaurant_id").notNull().default(1),
  title: text("title").notNull(),
  code: text("code").notNull().default(""),
  kind: text("kind", { enum: ["percent", "flat", "free_item"] }).notNull().default("percent"),
  value: integer("value").notNull().default(0),
  minOrder: integer("min_order").notNull().default(0),
  validFrom: text("valid_from").notNull().default(""),
  validTo: text("valid_to").notNull().default(""),
  autoApply: integer("auto_apply").notNull().default(0),
  active: integer("active").notNull().default(1),
  usageCount: integer("usage_count").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const reviews = sqliteTable("reviews", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  restaurantId: integer("restaurant_id").notNull().default(1),
  tableNo: integer("table_no").notNull().default(0),
  rating: integer("rating").notNull(),
  comment: text("comment").notNull().default(""),
  orderCode: text("order_code").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const stockItems = sqliteTable("stock_items", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  restaurantId: integer("restaurant_id").notNull().default(1),
  name: text("name").notNull(),
  qty: real("qty").notNull().default(0),
  unit: text("unit").notNull().default("kg"),
  threshold: real("threshold").notNull().default(0),
  unitPrice: integer("unit_price").notNull().default(0),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const recipes = sqliteTable("recipes", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  restaurantId: integer("restaurant_id").notNull().default(1),
  menuItemId: integer("menu_item_id").notNull(),
  stockItemId: integer("stock_item_id").notNull(),
  qty: real("qty").notNull().default(0),
});

export const wastageLog = sqliteTable("wastage_log", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  restaurantId: integer("restaurant_id").notNull().default(1),
  stockItemId: integer("stock_item_id").notNull().default(0),
  itemName: text("item_name").notNull().default(""),
  qty: real("qty").notNull().default(0),
  unit: text("unit").notNull().default("kg"),
  reason: text("reason").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const staff = sqliteTable("staff", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  restaurantId: integer("restaurant_id").notNull().default(1),
  name: text("name").notNull(),
  role: text("role").notNull().default("Waiter"),
  phone: text("phone").notNull().default(""),
  monthlySalary: integer("monthly_salary").notNull().default(0),
  active: integer("active").notNull().default(1),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const attendance = sqliteTable("attendance", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  restaurantId: integer("restaurant_id").notNull().default(1),
  staffId: integer("staff_id").notNull(),
  attDate: text("att_date").notNull(),
  status: text("status", { enum: ["present", "absent", "half", "leave"] }).notNull().default("present"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const salaryRecords = sqliteTable("salary_records", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  restaurantId: integer("restaurant_id").notNull().default(1),
  staffId: integer("staff_id").notNull(),
  month: text("month").notNull(),
  amount: integer("amount").notNull().default(0),
  kind: text("kind", { enum: ["salary", "advance", "bonus"] }).notNull().default("salary"),
  note: text("note").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const dayClosures = sqliteTable("day_closures", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  restaurantId: integer("restaurant_id").notNull().default(1),
  closeDate: text("close_date").notNull(),
  salesTotal: integer("sales_total").notNull().default(0),
  cashExpected: integer("cash_expected").notNull().default(0),
  cashCounted: integer("cash_counted").notNull().default(0),
  note: text("note").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const pinResets = sqliteTable("pin_resets", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  restaurantId: integer("restaurant_id").notNull().default(0),
  role: text("role", { enum: ["manager", "platform"] }).notNull().default("manager"),
  phone: text("phone").notNull().default(""),
  codeHash: text("code_hash").notNull(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  attempts: integer("attempts").notNull().default(0),
  used: integer("used").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// Manager requests a new thermal paper size; platform owner integrates later.
export const printerRequests = sqliteTable("printer_requests", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  restaurantId: integer("restaurant_id").notNull().default(1),
  sizeMm: integer("size_mm").notNull(),
  printerModel: text("printer_model").notNull().default(""),
  note: text("note").notNull().default(""),
  status: text("status").notNull().default("pending"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// Platform-owner announcements shown on every manager dashboard.
export const broadcasts = sqliteTable("broadcasts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  body: text("body").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// Anonymous customer suggestions. No name/phone/login collected; contact is
// optional and only stored if the customer chooses to leave it. Category
// "restaurant" goes to that restaurant's manager inbox (private);
// "platform" goes to the Ei Bhai owner/super-admin inbox. No table number
// is stored, so a suggestion cannot be tied to a party.
export const suggestions = sqliteTable("suggestions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  restaurantId: integer("restaurant_id").notNull().default(0),
  category: text("category", { enum: ["restaurant", "platform"] }).notNull().default("restaurant"),
  rating: integer("rating").notNull().default(0),
  message: text("message").notNull(),
  contact: text("contact").notNull().default(""),
  status: text("status", { enum: ["new", "seen", "resolved"] }).notNull().default("new"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  resolvedAt: integer("resolved_at", { mode: "timestamp_ms" }),
});

// Offline-first sync receipts: every queued write carries a client UUID.
// The server records it here on first apply; a retry with the same UUID
// returns the stored result instead of applying twice (no duplicate
// orders/bills). Conflict rule: last write wins in sync-arrival order,
// with clientTs (device time of the action) and server applied time both
// kept for audit.
export const syncReceipts = sqliteTable("sync_receipts", {
  clientUuid: text("client_uuid").primaryKey(),
  action: text("action").notNull(),
  restaurantId: integer("restaurant_id").notNull().default(0),
  clientTs: integer("client_ts").notNull().default(0),
  resultJson: text("result_json").notNull().default("{}"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// Optional hardware bundle sold by Ei Bhai (tablet, thermal printer, QR
// stands). Prices are owner-editable in super admin; price 0 = "ask for
// price" until the owner sets it. Software works on the restaurant's own
// devices too — hardware is an add-on, never required.
export const hardwareItems = sqliteTable("hardware_items", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  itemKey: text("item_key").notNull().default(""),
  nameBn: text("name_bn").notNull().default(""),
  nameEn: text("name_en").notNull().default(""),
  descBn: text("desc_bn").notNull().default(""),
  descEn: text("desc_en").notNull().default(""),
  price: integer("price").notNull().default(0),
  active: integer("active").notNull().default(1),
  sort: integer("sort").notNull().default(0),
});

export const hardwareOrders = sqliteTable("hardware_orders", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  restaurantId: integer("restaurant_id").notNull().default(0),
  customerName: text("customer_name").notNull().default(""),
  restaurantName: text("restaurant_name").notNull().default(""),
  phone: text("phone").notNull().default(""),
  itemsJson: text("items_json").notNull().default("[]"),
  total: integer("total").notNull().default(0),
  deliveryAddress: text("delivery_address").notNull().default(""),
  note: text("note").notNull().default(""),
  status: text("status", { enum: ["pending", "confirmed", "delivered", "cancelled"] })
    .notNull().default("pending"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});
