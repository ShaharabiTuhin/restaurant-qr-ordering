import { createContext, useContext, useDeferredValue, useEffect, useMemo, useState, type ChangeEvent, type ReactNode, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim, fileToBase64 } from "@hatch/space-sdk/client";
import * as qrCodeModule from "react-qr-code";
import type { ComponentType } from "react";

// react-qr-code ships a named runtime export with default-export types.
const QRCode = (
  qrCodeModule as unknown as {
    QRCode?: ComponentType<{ value: string; size?: number; fgColor?: string }>;
    default?: ComponentType<{ value: string; size?: number; fgColor?: string }>;
  }
).QRCode ?? (qrCodeModule as unknown as { default: ComponentType<{ value: string; size?: number; fgColor?: string }> }).default;
import {
  ArrowLeft, Bell, BellRing, BookOpen, CalendarCheck, Check, ChefHat, Clock, CreditCard,
  Gamepad2, Gift, HeartHandshake, Home, LayoutDashboard, Minus, MoreVertical, Pencil,
  Lightbulb, Plus, Printer, QrCode, Receipt, RotateCcw, Search, ShieldCheck, Star, Table2, Trash2,
  User, UtensilsCrossed, Volume2, X,
} from "lucide-react";
import { actionFields } from "@hatch/space-sdk/fields";
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";
import { AuthPanel } from "./AuthPanel";
import { supabaseConfigured, isDemoMode, setDemoVisit } from "./supabase";
import {
  discardFailed, flushOutbox, getOfflineStatus, retryFailed,
  subscribeOffline, type OfflineStatus,
} from "./offline";
import eivhaiLogo from "./assets/eivhai-logo.png";
import eivhaiIcon from "./assets/eivhai-icon.png";

const FIELDS = actionFields<typeof Actions>();

/* Global Bangla/English language. Every role screen shares one toggle,
   persisted per device. t(bangla, english) picks the active language;
   Bangla is the default (Bangla-first labels). */
type Lang = "bn" | "en";
const LangContext = createContext<{ lang: Lang; setLang: (l: Lang) => void }>({
  lang: "bn", setLang: () => {},
});
function useLang() {
  const { lang, setLang } = useContext(LangContext);
  const t = (bn: string, en: string) => (lang === "bn" ? bn : en);
  return { lang, setLang, t };
}
function initialLang(): Lang {
  try {
    const saved = localStorage.getItem("eivhai-lang") ?? localStorage.getItem("customer-lang");
    return saved === "en" ? "en" : "bn";
  } catch { return "bn"; }
}
function LangToggle({ dark = false }: { dark?: boolean }) {
  const { lang, setLang, t } = useLang();
  return (
    <span className={`inline-flex shrink-0 overflow-hidden rounded-full border ${dark ? "border-white/30" : "border-[var(--brand-line)] bg-white"}`}
      role="group" aria-label={t("ভাষা বেছে নিন", "Choose language")}>
      {(["bn", "en"] as const).map((code) => (
        <button key={code} type="button" aria-pressed={lang === code}
          aria-label={code === "bn" ? "বাংলা ভাষা" : "English language"}
          onClick={() => setLang(code)}
          className={`min-h-11 px-2 text-sm font-bold sm:px-3 ${
            lang === code
              ? "bg-[var(--brand)] text-[var(--on-accent)]"
              : dark ? "text-[#cfe0d4]" : "text-[var(--brand-ink)]"
          }`}>
          {code === "bn" ? "বাংলা" : "EN"}
        </button>
      ))}
    </span>
  );
}


/* Offline-first status bar — shown on every role screen (customer, chef,
   manager/billing, owner). Work done without internet is saved on this
   device and auto-syncs when the connection returns. */
const OFFLINE_ACTION_LABELS: Record<string, [string, string]> = {
  placeOrder: ["অর্ডার", "Order"], createDeliveryOrder: ["ডেলিভারি অর্ডার", "Delivery order"],
  callWaiter: ["ওয়েটার ডাকা", "Waiter call"], requestBill: ["বিল চাওয়া", "Bill request"],
  settleBill: ["বিল settle", "Bill settle"], settleShareCash: ["Split share payment", "Split share payment"],
  confirmCashReceived: ["Cash confirm", "Cash confirm"], confirmShareCash: ["Share cash confirm", "Share cash confirm"],
  updateOrderStatus: ["শেফ status", "Chef status"], addExtraTime: ["শেফ extra time", "Chef extra time"],
  addExpense: ["খরচ", "Expense"], updateExpense: ["খরচ edit", "Expense edit"],
  saveMenuItem: ["মেনু item", "Menu item"], deleteMenuItem: ["মেনু item delete", "Menu item delete"],
  createBooking: ["Booking", "Booking"], updateBookingStatus: ["Booking status", "Booking status"],
  submitReview: ["Review", "Review"], submitSuggestion: ["Suggestion", "Suggestion"],
  updateTenantSubscription: ["Subscription", "Subscription"],
  recordSubscriptionPayment: ["Subscription payment", "Subscription payment"],
  sendBroadcast: ["Announcement", "Announcement"], setSetupFee: ["Setup fee", "Setup fee"],
};
function OfflineStatusBar({ dark = false }: { dark?: boolean }) {
  const { t } = useLang();
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<OfflineStatus>(() => getOfflineStatus());
  const [open, setOpen] = useState(false);
  useEffect(() => subscribeOffline(() => setStatus(getOfflineStatus())), []);
  const lastSynced = status.lastSyncedAt;
  useEffect(() => {
    if (lastSynced > 0) void queryClient.invalidateQueries();
  }, [lastSynced, queryClient]);
  const { online, pending, failed, syncing } = status;
  const label = (a: string) => {
    const pair = OFFLINE_ACTION_LABELS[a];
    return pair ? t(pair[0], pair[1]) : a;
  };
  const timeOf = (ts: number) => new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  let tone = dark ? "bg-white/10 text-[#d9e8dd]" : "bg-[var(--brand-soft)] text-[var(--brand-ink)]";
  let text = t("সব sync হয়েছে ✓", "All synced ✓");
  if (!online) {
    tone = "bg-[#7a4a00] text-white";
    text = pending > 0
      ? t(`নেট নেই — ${pending}টি কাজ এই ডিভাইসে সেভ আছে, নেট এলেই database-এ update হবে`,
          `No internet — ${pending} item(s) saved on this device, will update the database when internet returns`)
      : t("নেট নেই — কাজ চালিয়ে যান, সব এই ডিভাইসে সেভ থাকবে, নেট এলেই sync হবে",
          "No internet — keep working, everything saves on this device and syncs when internet returns");
  } else if (failed > 0) {
    tone = "bg-[#8b1e1e] text-white";
    text = t(`${failed}টি কাজ sync হয়নি — দেখে আবার চেষ্টা করুন`, `${failed} item(s) could not sync — review and retry`);
  } else if (pending > 0 || syncing) {
    text = t(`${pending}টি কাজ sync হচ্ছে…`, `Syncing ${pending} item(s)…`);
  } else if (lastSynced > 0) {
    text = t(`সব sync হয়েছে ✓ (${timeOf(lastSynced)})`, `All synced ✓ (${timeOf(lastSynced)})`);
  }
  return (
    <div className={`no-print ${tone}`} role="status" aria-live="polite">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-center gap-x-2 gap-y-1 px-3 py-1 text-center text-sm font-semibold sm:justify-start sm:px-4 sm:text-left">
        <span aria-hidden>{online ? (pending > 0 || syncing ? "⟳" : "✓") : "⚠"}</span>
        <span className="min-w-0">{text}</span>
        {(pending > 0 || failed > 0) && (
          <button type="button" onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            className="min-h-11 rounded-full bg-white/20 px-3 text-sm font-bold underline-offset-2 hover:underline">
            {t("বিস্তারিত", "Details")}
          </button>
        )}
        {online && pending > 0 && (
          <button type="button" onClick={() => void flushOutbox()}
            className="min-h-11 rounded-full bg-white/20 px-3 text-sm font-bold underline-offset-2 hover:underline">
            {t("এখনই sync করুন", "Sync now")}
          </button>
        )}
      </div>
      {open && (pending > 0 || failed > 0) && (
        <div className="mx-auto max-w-6xl px-4 pb-3 text-sm">
          {status.queued.map((q) => (
            <p key={q.clientUuid} className="py-0.5">
              ⏳ {label(q.action)} · {timeOf(q.clientTs)} · {t("sync বাকি", "waiting to sync")}
            </p>
          ))}
          {status.failedItems.map((q) => (
            <p key={q.clientUuid} className="py-0.5">
              ✕ {label(q.action)} · {timeOf(q.clientTs)}{q.lastError ? ` — ${q.lastError}` : ""}
            </p>
          ))}
          <p className="mt-1 opacity-90">
            {t("মনে রাখুন: অন্য ডিভাইস (যেমন শেফের screen) offline কাজটা sync হওয়ার পরই দেখবে। Print এই ডিভাইসের সেভ করা bill/ticket থেকে নেট ছাড়াই হবে।",
               "Note: another device (e.g. the chef screen) sees offline work only after it syncs. Printing works offline from bills/tickets saved on this device.")}
          </p>
          {failed > 0 && (
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" onClick={() => void retryFailed()}
                className="min-h-11 rounded-full bg-white px-4 font-bold text-[#8b1e1e]">
                {t("আবার চেষ্টা করুন", "Retry failed")}
              </button>
              <button type="button" onClick={() => void discardFailed()}
                className="min-h-11 rounded-full bg-white/20 px-4 font-bold">
                {t("বাদ দিন", "Discard failed")}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* Per-table QR secret token from the scanned QR link (?k=...). Sent with
   every customer read/write; the server verifies it for real restaurants
   (demo workspaces stay open). Empty when browsing without a QR scan. */
const TableTokenContext = createContext("");
function useTableToken() { return useContext(TableTokenContext); }

/* 3-dot "More" menu: rarely-used actions live here so main screens stay
   clean. Bottom sheet on phones, closes on backdrop tap / Escape / Close. */
function MoreSheet({
  open, onClose, title, children,
}: {
  open: boolean; onClose: () => void; title: string; children: ReactNode;
}) {
  const { t } = useLang();
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="no-print fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center"
      role="dialog" aria-modal="true" aria-label={title} onClick={onClose}>
      <div className="max-h-[88vh] w-full max-w-md overflow-y-auto rounded-t-2xl bg-white p-4 pb-safe text-[var(--text)] shadow-xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-serif-display text-xl font-bold text-[var(--brand-ink)]">{title}</h2>
          <button type="button" onClick={onClose} aria-label={t("বন্ধ করুন", "Close")}
            className="flex min-h-11 min-w-11 items-center justify-center rounded-full bg-[var(--brand-soft)] text-[var(--brand-ink)]">
            <X size={19} aria-hidden />
          </button>
        </div>
        <div className="mt-3">{children}</div>
      </div>
    </div>
  );
}
function MoreItem({
  icon, label, hint, badge, onClick,
}: {
  icon: ReactNode; label: string; hint?: string; badge?: string; onClick: () => void;
}) {
  return (
    <button type="button" onClick={onClick}
      className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left hover:bg-[var(--brand-soft)] active:bg-[var(--brand-soft)]">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--brand-soft)] text-[var(--brand-ink)]">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-base font-semibold text-[var(--brand-ink)]">{label}</span>
        {hint && <span className="block text-sm text-[var(--dim)]">{hint}</span>}
      </span>
      {badge && <span className="shrink-0 rounded-full bg-[var(--brand)] px-2.5 py-0.5 text-xs font-bold text-[var(--on-accent)]">{badge}</span>}
    </button>
  );
}

/* Skeleton placeholder while a screen loads (slow mobile internet). */
function SkeletonScreen({ label }: { label: string }) {
  return (
    <main className="mx-auto max-w-3xl px-4 py-10" aria-busy="true" aria-label={label}>
      <p className="text-center text-base font-medium text-[var(--dim)]">{label}</p>
      <div className="mt-6 space-y-3" aria-hidden>
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="flex items-center gap-4 rounded-xl border border-[var(--brand-line)] bg-white p-4">
            <div className="h-14 w-14 shrink-0 animate-pulse rounded-xl bg-[var(--brand-soft)]" />
            <div className="flex-1 space-y-2">
              <div className="h-4 w-2/3 animate-pulse rounded bg-[var(--brand-soft)]" />
              <div className="h-3 w-1/3 animate-pulse rounded bg-[var(--brand-soft)]" />
            </div>
            <div className="h-10 w-20 shrink-0 animate-pulse rounded-lg bg-[var(--brand-soft)]" />
          </div>
        ))}
      </div>
    </main>
  );
}

/* Clear empty state: what is empty + what to do next. */
function EmptyState({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-[var(--brand-line)] bg-white px-4 py-8 text-center">
      <p className="text-base font-semibold text-[var(--brand-ink)]">{title}</p>
      {hint && <p className="mx-auto mt-1 max-w-sm text-sm text-[var(--dim)]">{hint}</p>}
      {action && <div className="mt-3 flex justify-center">{action}</div>}
    </div>
  );
}

/* Plain-language load error with a next step (retry). */
function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  const { t } = useLang();
  return (
    <main className="mx-auto max-w-md px-4 py-16 text-center">
      <p className="text-lg font-semibold text-[var(--brand-ink)]">{message}</p>
      <p className="mt-1 text-sm text-[var(--dim)]">
        {t("ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন।", "Check your internet connection, then try again.")}
      </p>
      <button type="button" onClick={onRetry}
        className="mt-4 inline-flex min-h-12 items-center gap-2 rounded-xl bg-[var(--brand)] px-6 font-bold text-[var(--on-accent)]">
        <RotateCcw size={17} aria-hidden /> {t("আবার চেষ্টা করুন", "Try again")}
      </button>
    </main>
  );
}

/* Destructive actions ask once, inline — everything else is one tap. */
function DangerButton({
  label, confirmLabel, onConfirm, className,
}: {
  label: ReactNode; confirmLabel: string; onConfirm: () => void; className?: string;
}) {
  const { t } = useLang();
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <button type="button" aria-label={confirmLabel} onClick={() => setAsking(true)} className={className}>
        {label}
      </button>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5" role="group" aria-label={confirmLabel}>
      <span className="text-sm font-semibold text-[var(--brand-ink)]">{t("নিশ্চিত?", "Sure?")}</span>
      <button type="button" onClick={() => { setAsking(false); onConfirm(); }}
        className="min-h-11 rounded-lg bg-[#b91c1c] px-3 text-sm font-bold text-white">
        {t("হ্যাঁ, মুছুন", "Yes, delete")}
      </button>
      <button type="button" onClick={() => setAsking(false)}
        className="min-h-11 rounded-lg border border-[var(--brand-line)] bg-white px-3 text-sm font-semibold text-[var(--brand-ink)]">
        {t("না", "No")}
      </button>
    </span>
  );
}

type Role = "home" | "profile" | "customer" | "chef" | "manager" | "owner";
type Plan = "starter" | "growth" | "pro";
type CustomerState = ApiResponse<typeof api, "getCustomerState">;
type ManagerState = ApiResponse<typeof api, "getManagerState">;
type MenuItem = CustomerState["menu"][number];
type Order = CustomerState["orders"][number];
type Bill = NonNullable<CustomerState["lastBill"]>;
type Tenant = CustomerState["tenant"];
type PublicTenant = ApiResponse<typeof api, "getPublicTenants">["tenants"][number];

const PLANS: Record<Plan, { label: string; price: number; maxTables: number; blurbBn: string; blurbEn: string; featuresBn: string[]; featuresEn: string[] }> = {
  starter: {
    label: "Basic", price: 499, maxTables: 10,
    blurbBn: "ছোট ক্যাফে ও রেস্টুরেন্টের জন্য", blurbEn: "For small cafes and restaurants",
    featuresBn: ["সর্বোচ্চ ১০টি টেবিল", "QR মেনু + অর্ডার", "কিচেন ডিসপ্লে (শেফ)", "বিলিং (VAT, split, cash)", "ওয়েটিং গেমস (Ludo, দাবা, Tic-Tac-Toe) + বই"],
    featuresEn: ["Up to 10 tables", "QR menu + ordering", "Kitchen display (chef)", "Billing (VAT, split, cash)", "Waiting games (Ludo, Chess, Tic-Tac-Toe) + reading"],
  },
  growth: {
    label: "Standard", price: 999, maxTables: 25,
    blurbBn: "ব্যস্ত রেস্টুরেন্টের জন্য সবচেয়ে জনপ্রিয়", blurbEn: "Most popular for busy restaurants",
    featuresBn: ["সর্বোচ্চ ২৫টি টেবিল", "Basic-এর সবকিছু", "Parcel + টেবিল বুকিং", "অফার/কুপন, খরচ ও স্টক ট্র্যাকিং", "Counter POS, ডেলিভারি (Foodpanda/Pathao), স্টাফ হাজিরা/বেতন", "ওয়েটিং গেমস (Ludo, দাবা, Tic-Tac-Toe) + রিডিং কর্নার", "PortPos অনলাইন পেমেন্ট (bKash/Nagad/Card)"],
    featuresEn: ["Up to 25 tables", "Everything in Basic", "Parcel + table booking", "Offers/coupons, expenses & stock tracking", "Counter POS, delivery (Foodpanda/Pathao), staff attendance/payroll", "Waiting games (Ludo, Chess, Tic-Tac-Toe) + reading corner", "PortPos online payment (bKash/Nagad/Card)"],
  },
  pro: {
    label: "Premium", price: 1999, maxTables: 999,
    blurbBn: "বড় রেস্টুরেন্ট ও চেইনের জন্য", blurbEn: "For large restaurants and chains",
    featuresBn: ["আনলিমিটেড টেবিল", "Standard-এর সবকিছু", "টেবিল বনাম টেবিল গেম ও লিডারবোর্ড", "অ্যাডভান্সড রিপোর্ট (food cost %, peak hour)", "Multi-branch ready — এক মালিকের একাধিক শাখা", "Priority support"],
    featuresEn: ["Unlimited tables", "Everything in Standard", "Table-vs-table games & leaderboard", "Advanced reports (food cost %, peak hour)", "Multi-branch ready — several branches, one owner", "Priority support"],
  },
};
const THEME_PRESETS: Array<{ name: string; color: string }> = [
  { name: "Deep Green", color: "#0B3D26" },
  { name: "Maroon", color: "#6d1f2c" },
  { name: "Navy", color: "#1e3a5f" },
  { name: "Charcoal Black", color: "#232323" },
  { name: "Terracotta", color: "#a44a2a" },
  { name: "Royal Purple", color: "#4b2a6d" },
  { name: "Teal", color: "#0f5e5c" },
  { name: "Mustard", color: "#8a6508" },
];
const planLabel = (plan: Plan) => PLANS[plan].label;
const waLink = (phone: string, text: string) => {
  const digits = phone.replace(/[^0-9]/g, "");
  const intl = digits.startsWith("880") ? digits : digits.startsWith("0") ? `88${digits}` : digits;
  return `https://wa.me/${intl}?text=${encodeURIComponent(text)}`;
};
const statusLabel = (status: Tenant["status"]) =>
  ({ trial: "Trial", active: "Active", expired: "Expired", suspended: "Suspended" })[status];
/* Prepaid billing: trial -> pay in advance before next cycle starts ->
   paid month -> grace (3 days, ordering paused) -> suspended. No postpaid. */
type Billing = Tenant["billing"];
const billingLabel = (b: Billing, t: (bn: string, en: string) => string) =>
  ({
    trial: t("Free trial চলছে — পরের মাসের টাকা trial শেষের আগেই advance দিতে হবে", "Free trial running — the first month must be paid in advance before the trial ends"),
    trial_paid: t("পরের মাস advance পরিশোধ হয়েছে", "Next month already paid in advance"),
    paid: t("এই মাস advance পরিশোধ হয়েছে", "This month is paid in advance"),
    grace: t("Advance payment বাকি — ordering বন্ধ, grace period চলছে", "Advance payment overdue — ordering paused, grace period running"),
    suspended: t("Suspended — advance payment বাকি, ordering বন্ধ", "Suspended — advance payment overdue, ordering paused"),
  })[b.state];
const dateLabel = (iso: string) =>
  fmtD(iso);
const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("") || "R";

function LogoMark({ name, logoUrl, size = 44 }: { name: string; logoUrl?: string; size?: number }) {
  if (logoUrl) {
    return (
      <img
        src={logoUrl}
        alt={`${name} logo`}
        className="shrink-0 rounded-full object-cover"
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <span
      aria-hidden
      className="font-serif-display flex shrink-0 items-center justify-center rounded-full font-bold text-[var(--on-accent)]"
      style={{ width: size, height: size, background: "var(--brand)", fontSize: size * 0.36 }}
    >
      {initials(name)}
    </span>
  );
}

/* Colour helpers: one base colour -> all shades; logo colour extraction. */
function hexToRgb(hex: string) {
  const n = parseInt(hex.replace("#", ""), 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}
function rgbToHex(r: number, g: number, b: number) {
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
  return `#${c(r)}${c(g)}${c(b)}`;
}
function mixHex(hex: string, other: string, t: number) {
  const a = hexToRgb(hex); const b = hexToRgb(other);
  return rgbToHex(a.r + (b.r - a.r) * t, a.g + (b.g - a.g) * t, a.b + (b.b - a.b) * t);
}
/* Apply one base colour everywhere: set every derived shade explicitly so
   the theme changes instantly on customer, chef, manager, bills and QR —
   no reliance on color-mix() recomputing in the webview. */
function applyBrandColor(hex: string) {
  if (!/^#[0-9a-fA-F]{6}$/.test(hex)) return;
  const root = document.documentElement.style;
  root.setProperty("--brand", hex);
  root.setProperty("--brand-ink", mixHex(hex, "#000000", 0.32));
  root.setProperty("--brand-mid", mixHex(hex, "#ffffff", 0.22));
  root.setProperty("--brand-soft", mixHex(hex, "#ffffff", 0.9));
  root.setProperty("--brand-line", mixHex(hex, "#ffffff", 0.82));
  root.setProperty("--sage", mixHex(hex, "#ffffff", 0.45));
  root.setProperty("--accent", hex);
  root.setProperty("--border", mixHex(hex, "#ffffff", 0.82));
}
function complementaryNeutral(hex: string) {
  const { r, g, b } = hexToRgb(hex);
  const max = Math.max(r, g, b) / 255; const min = Math.min(r, g, b) / 255;
  let h = 0;
  const d = max - min;
  if (d > 0) {
    if (max === r / 255) h = ((g - b) / 255 / d) % 6;
    else if (max === g / 255) h = (b - r) / 255 / d + 2;
    else h = (r - g) / 255 / d + 4;
    h *= 60; if (h < 0) h += 360;
  }
  const l = (max + min) / 2;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  const nh = (h + 180) % 360;
  const ns = Math.min(0.35, s * 0.55);
  const nl = Math.max(0.22, Math.min(0.38, l));
  const c = (1 - Math.abs(2 * nl - 1)) * ns;
  const x = c * (1 - Math.abs(((nh / 60) % 2) - 1));
  const m = nl - c / 2;
  const seg = Math.floor(nh / 60) % 6;
  const rgb = [[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]][seg] ?? [0, 0, 0];
  return rgbToHex(((rgb[0] ?? 0) + m) * 255, ((rgb[1] ?? 0) + m) * 255, ((rgb[2] ?? 0) + m) * 255);
}
function logoThemeSuggestions(dominant: string): Array<{ name: string; color: string }> {
  return [
    { name: "Logo colour", color: dominant },
    { name: "Deeper shade", color: mixHex(dominant, "#000000", 0.28) },
    { name: "Softer shade", color: mixHex(dominant, "#ffffff", 0.22) },
    { name: "Complementary neutral", color: complementaryNeutral(dominant) },
  ];
}
async function extractLogoDominantColor(file: File): Promise<string | null> {
  try {
    const url = URL.createObjectURL(file);
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("image load failed"));
      img.src = url;
    });
    const size = 64;
    const canvas = document.createElement("canvas");
    canvas.width = size; canvas.height = size;
    const ctx2d = canvas.getContext("2d");
    if (!ctx2d) { URL.revokeObjectURL(url); return null; }
    ctx2d.drawImage(img, 0, 0, size, size);
    URL.revokeObjectURL(url);
    const data = ctx2d.getImageData(0, 0, size, size).data;
    const buckets = new Map<string, { count: number; r: number; g: number; b: number }>();
    for (let i = 0; i < data.length; i += 16) {
      const r = data[i] ?? 0; const g = data[i + 1] ?? 0; const b = data[i + 2] ?? 0;
      const a = data[i + 3] ?? 0;
      if (a < 128) continue;
      const max = Math.max(r, g, b); const min = Math.min(r, g, b);
      if (max > 238 && min > 225) continue; // near-white
      if (max < 28) continue; // near-black
      if (max - min < 24) continue; // grey / unsaturated
      const key = `${Math.round(r / 32)}-${Math.round(g / 32)}-${Math.round(b / 32)}`;
      const cur = buckets.get(key) ?? { count: 0, r: 0, g: 0, b: 0 };
      cur.count += 1; cur.r += r; cur.g += g; cur.b += b;
      buckets.set(key, cur);
    }
    const best = [...buckets.values()].sort((x, y) => y.count - x.count)[0];
    if (!best) return null;
    let hex = rgbToHex(best.r / best.count, best.g / best.count, best.b / best.count);
    // Keep it dark enough for white text on buttons.
    const { r, g, b } = hexToRgb(hex);
    const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    if (luminance > 0.55) hex = mixHex(hex, "#000000", 0.35);
    return hex;
  } catch {
    return null;
  }
}
function ShadeStrip({ color }: { color: string }) {
  return (
    <span className="flex overflow-hidden rounded-md border border-[var(--brand-line)]" aria-hidden>
      {[mixHex(color, "#000000", 0.32), color, mixHex(color, "#ffffff", 0.22), mixHex(color, "#ffffff", 0.55), mixHex(color, "#ffffff", 0.88)].map((c, i) => (
        <span key={i} className="h-6 w-7" style={{ background: c }} />
      ))}
    </span>
  );
}
function ThemePicker({
  color, onChange, suggestions,
}: {
  color: string;
  onChange: (c: string) => void;
  suggestions?: Array<{ name: string; color: string }>;
}) {
  return (
    <div>
      {suggestions && suggestions.length > 0 && (
        <div className="mb-3">
          <p className="text-sm font-medium">Suggested from your logo</p>
          <div className="mt-2 grid grid-cols-2 gap-2">
            {suggestions.map((sug) => (
              <button
                key={sug.name}
                type="button"
                aria-pressed={color.toLowerCase() === sug.color.toLowerCase()}
                onClick={() => onChange(sug.color)}
                className={`rounded-lg border p-2 text-left ${color.toLowerCase() === sug.color.toLowerCase() ? "border-[var(--brand)] ring-1 ring-[var(--brand)]" : "border-[var(--brand-line)]"}`}
              >
                <ShadeStrip color={sug.color} />
                <span className="mt-1 block text-xs font-medium">{sug.name} · {sug.color}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      <p className="text-sm font-medium">Colour theme presets</p>
      <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {THEME_PRESETS.map((preset) => (
          <button
            key={preset.name}
            type="button"
            aria-pressed={color.toLowerCase() === preset.color}
            aria-label={`${preset.name} theme`}
            onClick={() => onChange(preset.color)}
            className={`rounded-lg border p-2 text-left ${color.toLowerCase() === preset.color ? "border-[var(--brand)] ring-1 ring-[var(--brand)]" : "border-[var(--brand-line)]"}`}
          >
            <ShadeStrip color={preset.color} />
            <span className="mt-1 block text-xs font-medium">{preset.name}</span>
          </button>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <label htmlFor="custom-colour" className="text-sm font-medium">Custom colour</label>
        <input
          id="custom-colour"
          aria-label="Custom brand colour"
          type="color"
          value={color}
          onChange={(e) => onChange(e.target.value)}
          className="h-11 w-16 cursor-pointer rounded-lg border border-[var(--brand-line)] bg-white p-1"
        />
        <span className="text-sm text-[var(--dim)]">{color}</span>
        <ShadeStrip color={color} />
      </div>
      <div
        className="mt-3 rounded-lg p-3"
        style={{ background: mixHex(color, "#ffffff", 0.9) }}
        aria-label="Theme live preview"
      >
        <p className="font-serif-display font-bold" style={{ color: mixHex(color, "#000000", 0.3) }}>
          Live preview — your restaurant
        </p>
        <div className="mt-2 flex gap-2">
          <span className="rounded-lg px-3 py-1.5 text-sm font-semibold text-white" style={{ background: color }}>Add</span>
          <span className="rounded-lg border px-3 py-1.5 text-sm font-semibold" style={{ borderColor: color, color: mixHex(color, "#000000", 0.2) }}>Call waiter</span>
          <span className="rounded-full px-3 py-1.5 text-sm font-medium" style={{ background: mixHex(color, "#ffffff", 0.75), color: mixHex(color, "#000000", 0.25) }}>Table 01</span>
        </div>
      </div>
    </div>
  );
}
function RenewScreen({ brand, tenant }: { brand: CustomerState["brand"]; tenant: Tenant }) {
  return (
    <main className="mx-auto max-w-xl px-4 py-16 text-center">
      <div className="flex justify-center">
        <LogoMark name={brand.restaurantName} logoUrl={brand.logoUrl} size={64} />
      </div>
      <h1 className="font-serif-display mt-4 text-3xl font-bold text-[var(--brand-ink)]">{brand.restaurantName}</h1>
      <p className="mt-3 rounded-xl border border-[var(--brand-line)] bg-white p-5 text-sm leading-relaxed text-[var(--dim)]">
        {tenant.status === "suspended"
          ? "This restaurant's workspace is suspended. Please contact the platform owner to reactivate it."
          : tenant.billing.state === "grace"
            ? `পরের মাসের advance subscription payment বাকি থাকায় ordering বন্ধ আছে (grace period ${dateLabel(tenant.billing.graceEndsAt)} পর্যন্ত)। Advance payment হলেই ordering, kitchen আর billing আবার চালু হবে — menu, order, bill সব নিরাপদে আছে। / The next month's advance subscription payment is overdue, so ordering is paused (grace until ${dateLabel(tenant.billing.graceEndsAt)}). It reopens as soon as the advance payment is recorded — all menu, orders and bills are kept safe.`
            : `The ${planLabel(tenant.plan)} prepaid cycle ended on ${dateLabel(tenant.billing.cycleEndsAt)} and the next month has not been paid in advance. Pay in advance to reopen ordering, kitchen and billing — all menu, orders and bills are kept safe.`}
      </p>
      <p className="mt-3 text-sm text-[var(--dim)]">
        Prepaid billing: pay the next month in advance ({money(tenant.planPrice)}/month for {planLabel(tenant.plan)}) via bKash/Nagad to the platform owner — activation is instant once recorded. Each month is paid before that month starts; there is no postpaid.
      </p>
    </main>
  );
}

const DEFAULT_CATEGORIES = ["Burger", "Pizza", "Coffee", "Dessert", "Bangla", "Drinks"];
const categoryLabel = (c: string) => (c === "Drinks" ? "Drinks · পানি/কোল্ড ড্রিংকস" : c);
type MenuCategory = string;

// Shrink a manager-picked food photo before upload so customer menus stay
// fast on slow mobile internet. Falls back to the original file bytes.
async function foodPhotoBase64(file: File): Promise<{ dataBase64: string; mimeType: string }> {
  if (!["image/png", "image/jpeg", "image/webp", "image/gif"].includes(file.type)) {
    throw new Error("শুধু ছবি (PNG/JPG/WebP/GIF) upload করা যাবে।");
  }
  if (file.size > 5 * 1024 * 1024) throw new Error("ছবি ৫ MB-এর বেশি হতে পারবে না।");
  try {
    const url = URL.createObjectURL(file);
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("image load failed"));
      el.src = url;
    });
    const scale = Math.min(1, 1200 / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx2d = canvas.getContext("2d");
    if (!ctx2d) throw new Error("no canvas");
    ctx2d.drawImage(img, 0, 0, canvas.width, canvas.height);
    URL.revokeObjectURL(url);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
    return { dataBase64: dataUrl.split(",")[1] ?? "", mimeType: "image/jpeg" };
  } catch {
    return fileToBase64(file);
  }
}
const METHODS = ["bKash", "Nagad", "Card", "Cash"] as const;
type Method = (typeof METHODS)[number];

const money = (n: number) => `৳${n.toLocaleString("en-IN")}`;
// Display format everywhere: DD/MM/YY + 24-hour HH:MM (Asia/Dhaka).
function dhakaParts(iso: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dhaka", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hour12: false,
  }).formatToParts(new Date(iso));
  const get = (t: string) => parts.find((x) => x.type === t)?.value ?? "00";
  return { d: get("day"), m: get("month"), y: get("year").slice(2), hh: get("hour") === "24" ? "00" : get("hour"), mm: get("minute") };
}
const fmtD = (iso: string) => { const p = dhakaParts(iso); return `${p.d}/${p.m}/${p.y}`; };
const fmtT = (iso: string) => { const p = dhakaParts(iso); return `${p.hh}:${p.mm}`; };
const fmtDT = (iso: string) => `${fmtD(iso)} ${fmtT(iso)}`;

function downloadQrSvg(elementId: string, filename: string) {
  const host = document.getElementById(elementId);
  const svg = host?.querySelector("svg");
  if (!svg) return;
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  const blob = new Blob([new XMLSerializer().serializeToString(clone)], { type: "image/svg+xml" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/* ---- QR card downloads: single PNG/PDF + all-tables A4 PDF ----
   Cards are drawn on canvas (brand colour, logo/initials, QR, BIG table
   number directly under the QR, floor, seats, free Wi-Fi name — no Wi-Fi
   password anywhere). PDFs are assembled by hand with the rendered card
   sheets embedded as JPEG pages, so no extra library is needed. */
type QrCardInfo = {
  elementId: string;
  restaurantName: string;
  logoUrl: string;
  baseColor: string;
  bigLabel: string;      // e.g. "Table T107" — printed big under the QR
  subLabel: string;      // e.g. "1st Floor" / "Reception · Parcel"
  detail: string;        // seats / zone
  wifiSsid: string;
  linkLabel: string;
};
function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}
async function qrImageFromDom(elementId: string): Promise<HTMLImageElement | null> {
  const svg = document.getElementById(elementId)?.querySelector("svg");
  if (!svg) return null;
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  clone.setAttribute("width", "720");
  clone.setAttribute("height", "720");
  const url = URL.createObjectURL(
    new Blob([new XMLSerializer().serializeToString(clone)], { type: "image/svg+xml" }),
  );
  const img = await loadImage(url);
  URL.revokeObjectURL(url);
  return img;
}
function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
/* Draw one card into the given box (design space 600x840, scaled to fit). */
async function drawQrCard(
  ctx: CanvasRenderingContext2D, info: QrCardInfo,
  x: number, y: number, w: number, h: number,
) {
  const scale = Math.min(w / 600, h / 840);
  const cw = 600 * scale, ch = 840 * scale;
  const ox = x + (w - cw) / 2, oy = y + (h - ch) / 2;
  ctx.save();
  ctx.translate(ox, oy);
  ctx.scale(scale, scale);
  const brand = /^#[0-9a-fA-F]{6}$/.test(info.baseColor) ? info.baseColor : "#0B3D26";
  const ink = mixHex(brand, "#000000", 0.32);
  // card body + brand header band
  ctx.fillStyle = "#ffffff";
  roundRectPath(ctx, 0, 0, 600, 840, 36); ctx.fill();
  ctx.save();
  roundRectPath(ctx, 0, 0, 600, 840, 36); ctx.clip();
  ctx.fillStyle = brand;
  ctx.fillRect(0, 0, 600, 196);
  ctx.restore();
  ctx.strokeStyle = mixHex(brand, "#ffffff", 0.55);
  ctx.lineWidth = 3;
  roundRectPath(ctx, 1.5, 1.5, 597, 837, 36); ctx.stroke();
  // logo (or initials) in the header
  const logo = info.logoUrl ? await loadImage(info.logoUrl) : null;
  ctx.save();
  ctx.beginPath(); ctx.arc(300, 78, 46, 0, Math.PI * 2); ctx.clip();
  if (logo) {
    ctx.drawImage(logo, 254, 32, 92, 92);
  } else {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(254, 32, 92, 92);
    ctx.fillStyle = brand;
    ctx.font = "700 40px Georgia, 'Noto Sans Bengali', serif";
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(initials(info.restaurantName), 300, 80);
  }
  ctx.restore();
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.font = "700 40px Georgia, 'Noto Sans Bengali', serif";
  ctx.fillText(info.restaurantName, 300, 158, 540);
  // QR
  const qr = await qrImageFromDom(info.elementId);
  if (qr) ctx.drawImage(qr, 130, 222, 340, 340);
  // BIG table number directly under the QR — readable from a distance
  ctx.fillStyle = ink;
  ctx.font = "800 76px 'Public Sans', 'Noto Sans Bengali', sans-serif";
  ctx.fillText(info.bigLabel, 300, 622, 560);
  if (info.subLabel) {
    ctx.font = "700 38px 'Public Sans', 'Noto Sans Bengali', sans-serif";
    ctx.fillStyle = brand;
    ctx.fillText(info.subLabel, 300, 678, 560);
  }
  ctx.fillStyle = "#4f6055";
  ctx.font = "500 27px 'Public Sans', 'Noto Sans Bengali', sans-serif";
  ctx.fillText("Scan to order · QR স্ক্যান করে অর্ডার করুন", 300, 706, 560);
  const lines = [
    info.detail,
    info.wifiSsid ? `Free Wi-Fi: ${info.wifiSsid}` : "Free Wi-Fi available · ফ্রি Wi-Fi আছে",
    info.linkLabel,
  ].filter(Boolean);
  ctx.font = "600 25px 'Public Sans', 'Noto Sans Bengali', sans-serif";
  lines.forEach((line, i) => ctx.fillText(line, 300, 740 + i * 28, 560));
  ctx.font = "600 21px 'Public Sans', 'Noto Sans Bengali', sans-serif";
  ctx.fillStyle = "#6b7d70";
  ctx.fillText("Powered by এই ভাই · eivhai.com", 300, 820, 560);
  ctx.restore();
}
function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}
async function downloadQrCardPng(info: QrCardInfo, filename: string) {
  const canvas = document.createElement("canvas");
  canvas.width = 900; canvas.height = 1260;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await drawQrCard(ctx, info, 0, 0, canvas.width, canvas.height);
  canvas.toBlob((blob) => { if (blob) downloadBlob(blob, filename); }, "image/png");
}
/* Minimal PDF writer: each page is one full-page JPEG. */
function buildPdf(pages: Array<{ jpeg: Uint8Array; imgW: number; imgH: number; pageW: number; pageH: number }>): Blob {
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  let offset = 0;
  const push = (data: string | Uint8Array) => {
    const bytes = typeof data === "string" ? enc.encode(data) : data;
    chunks.push(bytes);
    offset += bytes.length;
  };
  const offsets: number[] = [];
  const obj = (n: number, body: () => void) => {
    offsets[n] = offset;
    push(n + " 0 obj" + "\n");
    body();
    push("\nendobj" + "\n");
  };
  push("%PDF-1.4" + "\n" + "%" + String.fromCharCode(0xe2, 0xe3, 0xcf, 0xd3) + "\n");
  const pageObj = (i: number) => 3 + i * 3;
  obj(1, () => push("<< /Type /Catalog /Pages 2 0 R >>"));
  obj(2, () => push("<< /Type /Pages /Kids [" + pages.map((_, i) => pageObj(i) + " 0 R").join(" ") + "] /Count " + pages.length + " >>"));
  pages.forEach((page, i) => {
    const content = "q " + page.pageW + " 0 0 " + page.pageH + " 0 0 cm /Im" + i + " Do Q";
    obj(pageObj(i), () => push(
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + page.pageW + " " + page.pageH + "] " +
      "/Resources << /XObject << /Im" + i + " " + (pageObj(i) + 2) + " 0 R >> >> /Contents " + (pageObj(i) + 1) + " 0 R >>",
    ));
    obj(pageObj(i) + 1, () => {
      push("<< /Length " + content.length + " >>" + "\n" + "stream" + "\n" + content + "\n" + "endstream");
    });
    obj(pageObj(i) + 2, () => {
      push("<< /Type /XObject /Subtype /Image /Width " + page.imgW + " /Height " + page.imgH +
        " /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length " + page.jpeg.length + " >>" + "\n" + "stream" + "\n");
      push(page.jpeg);
      push("\n" + "endstream");
    });
  });
  const xrefAt = offset;
  const total = 3 + pages.length * 3;
  push("xref" + "\n" + "0 " + total + "\n" + "0000000000 65535 f " + "\n");
  for (let n = 1; n < total; n++) {
    push(String(offsets[n] ?? 0).padStart(10, "0") + " 00000 n " + "\n");
  }
  push("trailer" + "\n" + "<< /Size " + total + " /Root 1 0 R >>" + "\n" + "startxref" + "\n" + xrefAt + "\n" + "%%EOF");
  return new Blob(chunks as BlobPart[], { type: "application/pdf" });
}
async function canvasJpeg(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92));
  if (!blob) throw new Error("Could not render the PDF page.");
  return new Uint8Array(await blob.arrayBuffer());
}
async function downloadQrCardPdf(info: QrCardInfo, filename: string) {
  const canvas = document.createElement("canvas");
  canvas.width = 900; canvas.height = 1260;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await drawQrCard(ctx, info, 0, 0, canvas.width, canvas.height);
  const jpeg = await canvasJpeg(canvas);
  // 100 x 140 mm card page.
  downloadBlob(buildPdf([{ jpeg, imgW: canvas.width, imgH: canvas.height, pageW: 283, pageH: 397 }]), filename);
}
/* All cards on A4 sheets: 6 per page (2x3, larger) or 8 per page (2x4),
   with dashed cut guides. */
async function drawA4Page(
  ctx: CanvasRenderingContext2D, slice: QrCardInfo[], perPage: 6 | 8,
  pageW = 1240, pageH = 1754,
) {
  const cols = 2;
  const rows = perPage / cols;
  const margin = 44, gap = 28;
  const cellW = (pageW - margin * 2 - gap * (cols - 1)) / cols;
  const cellH = (pageH - margin * 2 - gap * (rows - 1)) / rows;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, pageW, pageH);
  for (let i = 0; i < slice.length; i++) {
    const col = i % cols, row = Math.floor(i / cols);
    const x = margin + col * (cellW + gap);
    const y = margin + row * (cellH + gap);
    await drawQrCard(ctx, slice[i]!, x, y, cellW, cellH);
    ctx.save();
    ctx.strokeStyle = "#9aa79e";
    ctx.lineWidth = 2;
    ctx.setLineDash([10, 8]);
    ctx.strokeRect(x - gap / 2 + 4, y - gap / 2 + 4, cellW + gap - 8, cellH + gap - 8);
    ctx.restore();
  }
}
async function downloadQrA4Pdf(cards: QrCardInfo[], perPage: 6 | 8, filename: string) {
  const pageW = 1240, pageH = 1754; // A4 at 150dpi
  const pages: Array<{ jpeg: Uint8Array; imgW: number; imgH: number; pageW: number; pageH: number }> = [];
  for (let start = 0; start < cards.length; start += perPage) {
    const canvas = document.createElement("canvas");
    canvas.width = pageW; canvas.height = pageH;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    await drawA4Page(ctx, cards.slice(start, start + perPage), perPage, pageW, pageH);
    pages.push({
      jpeg: await canvasJpeg(canvas), imgW: pageW, imgH: pageH,
      pageW: 595, pageH: 842, // A4 in points
    });
  }
  downloadBlob(buildPdf(pages), filename);
}

/* Print preview: manager checks layout, table numbers and 6-vs-8 per page
   before downloading. Renders the exact same canvas the PDF is built from. */
type QrPreviewState = {
  title: string;
  cards: QrCardInfo[];
  perPage: 1 | 6 | 8;
  downloadLabel: string;
  onDownload: () => Promise<void>;
};
function QrPreviewModal({ preview, onClose }: { preview: QrPreviewState; onClose: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pageCount = Math.max(1, Math.ceil(preview.cards.length / preview.perPage));
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      if (preview.perPage === 1) {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await drawQrCard(ctx, preview.cards[0]!, 0, 0, canvas.width, canvas.height);
      } else {
        await drawA4Page(
          ctx,
          preview.cards.slice(page * preview.perPage, (page + 1) * preview.perPage),
          preview.perPage, canvas.width, canvas.height,
        );
      }
      if (!cancelled) setError("");
    })().catch(() => { if (!cancelled) setError("Preview তৈরি করা যায়নি — বন্ধ করে আবার চেষ্টা করুন।"); });
    return () => { cancelled = true; };
  }, [preview, page]);
  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/55 p-0 sm:items-center sm:p-4"
      role="dialog" aria-modal="true" aria-label={preview.title}>
      <div className="flex max-h-[94dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl bg-[var(--surface)] shadow-2xl sm:rounded-3xl">
        <div className="flex items-center justify-between gap-3 border-b border-[var(--brand-line)] px-5 py-4">
          <div>
            <h3 className="font-serif-display text-xl font-bold text-[var(--brand-ink)]">{preview.title}</h3>
            <p className="text-sm text-[var(--dim)]">
              {preview.perPage === 1
                ? "কার্ডটা এমনই print হবে — QR-এর নিচে বড় টেবিল নম্বর দেখে নিন।"
                : `পেজে ${preview.perPage}টা কার্ড · মোট ${preview.cards.length}টা কার্ড · ${pageCount} পেজ — দাগ বরাবর কাটবেন।`}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Preview বন্ধ করুন"
            className="min-h-11 min-w-11 shrink-0 rounded-full border border-[var(--brand-line)] text-xl font-bold text-[var(--brand-ink)]">
            ×
          </button>
        </div>
        <div className="overflow-y-auto bg-[#e8ece8] px-4 py-4">
          {error && <p className="mb-3 rounded-xl bg-red-50 px-4 py-3 font-medium text-red-800">{error}</p>}
          <canvas ref={canvasRef}
            width={preview.perPage === 1 ? 600 : 1240}
            height={preview.perPage === 1 ? 840 : 1754}
            className={`mx-auto block h-auto w-full bg-white shadow-lg ${preview.perPage === 1 ? "max-w-sm" : "max-w-xl"}`}
            aria-label="QR কার্ডের preview" />
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-[var(--brand-line)] px-5 py-4 pb-safe">
          {pageCount > 1 && (
            <div className="flex items-center gap-2">
              <button type="button" disabled={page === 0} onClick={() => setPage((v) => Math.max(0, v - 1))}
                className="min-h-11 rounded-xl border border-[var(--brand)] px-4 font-bold text-[var(--brand-ink)] disabled:opacity-40">
                ← আগের পেজ
              </button>
              <span className="font-bold text-[var(--brand-ink)]">পেজ {page + 1} / {pageCount}</span>
              <button type="button" disabled={page >= pageCount - 1}
                onClick={() => setPage((v) => Math.min(pageCount - 1, v + 1))}
                className="min-h-11 rounded-xl border border-[var(--brand)] px-4 font-bold text-[var(--brand-ink)] disabled:opacity-40">
                পরের পেজ →
              </button>
            </div>
          )}
          <button type="button" disabled={busy}
            onClick={async () => {
              setBusy(true);
              try { await preview.onDownload(); onClose(); }
              catch { setError("Download করা যায়নি — আবার চেষ্টা করুন।"); }
              finally { setBusy(false); }
            }}
            className="ml-auto min-h-12 rounded-xl bg-[var(--brand)] px-5 font-bold text-[var(--on-accent)] disabled:opacity-50">
            {busy ? "তৈরি হচ্ছে…" : preview.downloadLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

/* QR codes always encode a real, working URL: the manager's public ordering
   link when set (production domain), otherwise this page's own address — so
   scanning opens the right restaurant + table menu right away. */
function qrOrderUrl(orderBaseUrl: string, slug: string, tableNo?: number, parcel = false, token = ""): string {
  const base = orderBaseUrl.trim()
    || `${window.location.origin}${window.location.pathname}`;
  const sep = base.includes("?") ? "&" : "?";
  const params = [`r=${encodeURIComponent(slug)}`];
  if (parcel) params.push("parcel=1");
  else if (tableNo) params.push(`table=${tableNo}`);
  if (token) params.push(`k=${encodeURIComponent(token)}`);
  return `${base}${sep}${params.join("&")}`;
}
const pad = (n: number) => String(n).padStart(2, "0");
// Table numbering: simple T1…T13; multi-floor first digit = floor
// (T107 = 1st floor table 7, T316 = 3rd floor table 16, ground T007).
type FloorMode = "simple" | "multi";
const tableId = (tableNo: number, mode?: FloorMode) =>
  mode === "multi" || tableNo > 99
    ? `T${Math.floor(tableNo / 100)}${pad(tableNo % 100)}`
    : `T${tableNo}`;
const tableName = (tableNo: number, mode?: FloorMode) => `Table ${tableId(tableNo, mode)}`;
const ordinalFloor = (floor: number) =>
  floor === 0 ? "Ground Floor" : `${floor}${floor === 1 ? "st" : floor === 2 ? "nd" : floor === 3 ? "rd" : "th"} Floor`;
const floorName = (tableNo: number, floors?: Array<{ floor: number; label: string }>) => {
  const floor = Math.floor(tableNo / 100);
  return floors?.find((f) => f.floor === floor)?.label || ordinalFloor(floor);
};

function elapsedLabel(iso: string, now: number) {
  const secs = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 1000));
  const m = Math.floor(secs / 60);
  return `${pad(m)}:${pad(secs % 60)}`;
}

type WaiterCall = ManagerState["waiterCalls"][number];
const WAITER_REASONS = [
  { value: "water", bn: "পানি লাগবে", en: "Need water" },
  { value: "bill", bn: "বিল লাগবে", en: "Need the bill" },
  { value: "problem", bn: "সমস্যা আছে", en: "There is a problem" },
  { value: "other", bn: "অন্য কিছু", en: "Something else" },
] as const;
const waiterReasonLabel = (reason: string, lang: Lang = "bn") => {
  const found = WAITER_REASONS.find((r) => r.value === reason);
  return found ? found[lang] : lang === "bn" ? "সাহায্য লাগবে" : "Need help";
};

function useNowTick(active: boolean, intervalMs = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const t = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(t);
  }, [active, intervalMs]);
  return now;
}

// Manager alarm sound (WebAudio beeps, no audio file needed). Browsers only
// allow sound after a user gesture, so we unlock on the first tap/click.
let alarmCtx: AudioContext | null = null;
function unlockAlarmAudio() {
  try {
    alarmCtx ??= new AudioContext();
    if (alarmCtx.state === "suspended") void alarmCtx.resume();
  } catch { /* sound is best-effort; banner still flashes */ }
}
function playWaiterAlarm() {
  try {
    unlockAlarmAudio();
    if (!alarmCtx || alarmCtx.state !== "running") return;
    const start = alarmCtx.currentTime;
    [880, 1174, 880, 1174].forEach((freq, i) => {
      const osc = alarmCtx!.createOscillator();
      const gain = alarmCtx!.createGain();
      osc.frequency.value = freq;
      osc.type = "sine";
      gain.gain.setValueAtTime(0.0001, start + i * 0.22);
      gain.gain.exponentialRampToValueAtTime(0.25, start + i * 0.22 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + i * 0.22 + 0.2);
      osc.connect(gain).connect(alarmCtx!.destination);
      osc.start(start + i * 0.22);
      osc.stop(start + i * 0.22 + 0.22);
    });
    if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
  } catch { /* ignore */ }
}

function billMath(subtotal: number, vatRate: number, serviceRate: number, discountPct: number) {
  const vat = Math.round((subtotal * vatRate) / 100);
  const service = Math.round((subtotal * serviceRate) / 100);
  const discount = Math.round((subtotal * discountPct) / 100);
  return { vat, service, discount, total: subtotal + vat + service - discount };
}

/* Developer credit — one shared layout for every footer so it never
   wraps awkwardly: a single centred line on desktop, clean stacked
   centred lines on mobile, and the name itself never breaks mid-name
   (see .developer-line in theme.css). */
function DeveloperLine({ dark = false }: { dark?: boolean }) {
  const linkCls = `inline-flex min-h-11 items-center whitespace-nowrap px-1 underline underline-offset-2 ${dark ? "text-[#cfe0d4]" : "text-[var(--brand-ink)]"}`;
  return (
    <span className="developer-line">
      <span className="dev-credit">
        <span>Developed by</span>{" "}
        <strong className={`dev-name ${dark ? "text-white" : "text-[var(--brand-ink)]"}`}>
          Gazi Shaharabi Anwar Tuhin
        </strong>
      </span>
      <span className="dev-sep" aria-hidden>·</span>
      <span className="dev-title">AI Engineer</span>
      <span className="dev-sep" aria-hidden>·</span>
      <nav aria-label="Developer links" className="dev-links">
        <a className={linkCls} href="https://www.stuhin.tech/" target="_blank" rel="noreferrer">Portfolio</a>
        <span aria-hidden>·</span>
        <a className={linkCls} href="https://github.com/ShaharabiTuhin" target="_blank" rel="noreferrer">GitHub</a>
        <span aria-hidden>·</span>
        <a className={linkCls} href="https://www.linkedin.com/in/shaharabi/" target="_blank" rel="noreferrer">LinkedIn</a>
      </nav>
    </span>
  );
}

/* Shared footer for role screens (landing has its own full footer,
   customer menu has its compact powered-by footer). Compact so it never
   blocks chef/POS workflow — it sits after the screen content. */
function SiteFooter({ dark = false }: { dark?: boolean }) {
  const { t } = useLang();
  return (
    <footer className={`mt-12 border-t ${dark ? "border-white/15 text-[#a9c2b2]" : "border-[var(--brand-line)] text-[var(--dim)]"}`}>
      <div className="mx-auto flex max-w-6xl flex-col items-center gap-1 px-4 py-6 text-center text-sm leading-relaxed">
        <span className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1">
          <img src={eivhaiIcon} alt="" width={24} height={24} className="h-6 w-6 rounded bg-white object-contain" />
          <strong className={`whitespace-nowrap ${dark ? "text-white" : "text-[var(--brand-ink)]"}`}>এই ভাই</strong>
          <span className="whitespace-nowrap">· eivhai.com</span>
          <span className="whitespace-nowrap">· {t("রেস্টুরেন্ট QR Ordering", "Restaurant QR Ordering")}</span>
        </span>
        <DeveloperLine dark={dark} />
        <span className="text-xs">© {new Date().getFullYear()} এই ভাই · Chattogram, Bangladesh</span>
      </div>
    </footer>
  );
}

export function App() {
  const [lang, setLangState] = useState<Lang>(initialLang);
  const setLang = (l: Lang) => {
    setLangState(l);
    try {
      localStorage.setItem("eivhai-lang", l);
      localStorage.setItem("customer-lang", l);
    } catch { /* private mode */ }
  };
  const t = (bn: string, en: string) => (lang === "bn" ? bn : en);
  const params = new URLSearchParams(window.location.search);
  const [role, setRole] = useState<Role>(() => {
    const asked = params.get("role");
    if (asked === "customer" || asked === "chef" || asked === "manager" || asked === "owner" || asked === "profile") return asked;
    return params.get("restaurant") || params.get("r") || params.get("table") ? "customer" : "home";
  });
  const [pins, setPins] = useState<Record<"manager" | "platform", string>>(
    { manager: "", platform: "" });
  const tableToken = params.get("k") ?? "";
  const [brandColor, setBrandColor] = useState("#0B3D26");
  const [brandName, setBrandName] = useState("এই ভাই");
  const [brandLogo, setBrandLogo] = useState("");
  const [restaurantId, setRestaurantId] = useState(() => {
    const id = Number(params.get("restaurant"));
    return id >= 1 ? id : 1;
  });
  const [tableNo, setTableNo] = useState(() => {
    const t = Number(params.get("table"));
    return t >= 1 && t <= 999 ? t : 1;
  });
  const [receipt, setReceipt] = useState<{ bill: Bill; reprint: boolean } | null>(null);
  const showReceipt = (bill: Bill, reprint = false) => setReceipt({ bill, reprint });
  const [brandInfo, setBrandInfo] = useState<CustomerState["brand"] | null>(null);

  const tenantsQuery = useQuery({
    queryKey: ["public-tenants"],
    queryFn: () => api.getPublicTenants({}),
    refetchInterval: 15000,
  });
  const tenants = tenantsQuery.data?.tenants ?? [];
  const currentTenant = tenants.find((t) => t.id === restaurantId);

  // Resolve ?r=<slug> links to a tenant once the list loads.
  useEffect(() => {
    const slug = params.get("r");
    if (slug && tenants.length > 0) {
      const match = tenants.find((t) => t.slug === slug);
      if (match && match.id !== restaurantId) setRestaurantId(match.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenants.length]);

  const [roleMenuOpen, setRoleMenuOpen] = useState(false);
  const queryClient = useQueryClient();
  // Demo visit is explicit visitor state, independent of backend config:
  // entering demo must work WITHOUT login even on the live site.
  const [demoVisit, setDemoVisitState] = useState<boolean>(() => isDemoMode());
  useEffect(() => {
    applyBrandColor(role === "home" || role === "owner" ? "#0B3D26" : brandColor);
  }, [brandColor, role]);

  const onBrand = (b: CustomerState["brand"]) => {
    setBrandName(b.restaurantName);
    setBrandColor(b.baseColor);
    setBrandLogo(b.logoUrl);
    setBrandInfo(b);
  };
  const selectTenant = (id: number, nextRole: Role = "customer") => {
    setRestaurantId(id);
    setTableNo(1);
    setPins((prev) => ({ ...prev, manager: "" }));
    const t = tenants.find((x) => x.id === id);
    if (t) { setBrandName(t.name); setBrandColor(t.baseColor); setBrandLogo(t.logoUrl); }
    setRole(nextRole);
  };

  /* Navigation rules (31 Dec 2026):
     - Every non-home screen gets a clear Back/Home button in the header.
     - DEMO mode (no Supabase env): a visible demo switcher lets visitors
       jump between ALL pages/roles from anywhere.
     - REAL mode: a customer (customer/profile screens) can only go back
       home or open their own orders (Login panel) — no switcher to
       chef/manager/admin. Staff screens keep a switcher, and manager/
       admin content still requires the proper email login (PIN gate /
       RLS) — switching to the gate is not access. */
  const demoMode = demoVisit;
  const enterDemo = (next: Role = "customer", id?: number) => {
    setDemoVisit(true);
    setDemoVisitState(true);
    setPins({ manager: "", platform: "" }); // demo PIN gate kept: Fill demo info (1234/9999) then dashboard
    if (id) { setRestaurantId(id); setTableNo(1); }
    setRoleMenuOpen(false);
    setRole(next);
    try {
      const url = new URL(window.location.href);
      url.searchParams.set("demo", "1");
      if (next === "home") url.searchParams.delete("role");
      else url.searchParams.set("role", next);
      window.history.replaceState(null, "", url.toString());
    } catch { /* ignore */ }
    void queryClient.invalidateQueries();
    window.scrollTo({ top: 0 });
  };
  const exitDemo = () => {
    setDemoVisit(false);
    setDemoVisitState(false);
    setPins({ manager: "", platform: "" });
    setRoleMenuOpen(false);
    setRole("home");
    try { window.history.replaceState(null, "", window.location.pathname); } catch { /* ignore */ }
    void queryClient.invalidateQueries();
    window.scrollTo({ top: 0 });
  };
  const staffScreen = role === "chef" || role === "manager" || role === "owner";
  const showRoleSwitcher = demoMode || staffScreen;
  const goHome = () => {
    setRoleMenuOpen(false);
    setRole("home");
    // Drop QR/role params so a reload stays on the landing/restaurant list.
    try {
      window.history.replaceState(null, "",
        demoMode && supabaseConfigured ? `${window.location.pathname}?demo=1` : window.location.pathname);
    } catch { /* ignore */ }
    window.scrollTo({ top: 0 });
  };
  const switchRole = (next: Role) => {
    setRoleMenuOpen(false);
    setRole(next);
    try {
      const url = new URL(window.location.href);
      if (next === "home") url.searchParams.delete("role");
      else url.searchParams.set("role", next);
      if (demoMode) url.searchParams.set("demo", "1");
      window.history.replaceState(null, "", url.toString());
    } catch { /* ignore */ }
    window.scrollTo({ top: 0 });
  };

  const dark = role === "chef";
  const headerName = role === "home" || role === "owner" ? "এই ভাই" : brandName;
  useEffect(() => {
    let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (!link) { link = document.createElement("link"); link.rel = "icon"; document.head.appendChild(link); }
    link.type = "image/png";
    link.href = eivhaiIcon;
    document.title = "এই ভাই (eivhai.com) — রেস্টুরেন্ট QR Ordering";
  }, []);

  const unknownSlug = !!params.get("r") && tenants.length > 0
    && !tenants.some((x) => x.slug === params.get("r"));
  return (
    <LangContext.Provider value={{ lang, setLang }}>
    <TableTokenContext.Provider value={tableToken}>
    <div className={`min-h-screen ${dark ? "dark-surface bg-[var(--brand-ink)] text-[#eef3ef]" : "bg-[var(--bg)] text-[var(--text)]"}`}>
      <SafeAreaTopScrim backgroundColor={dark ? "#12241b" : "#f4f6f4"} />
      <header className={`sticky top-0 z-40 shadow-[0_1px_0_var(--brand-line)] pt-safe ${dark ? "bg-[var(--brand-ink)]" : "bg-[var(--bg)]/95 backdrop-blur"}`}>
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-2 gap-y-2 px-3 py-2.5 sm:gap-x-3 sm:px-4 sm:py-3">
          {/* On phones the role nav becomes its own full-width row of
              equal 44px targets — no awkward wrapping pill. */}
          <span className="flex min-w-0 items-center gap-2.5">
            {role !== "home" && (
              <button
                type="button"
                onClick={goHome}
                aria-label={t("হোমে ফিরুন — রেস্টুরেন্টের তালিকা", "Back to home — restaurant list")}
                className={`flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-sm font-bold ${dark ? "border-white/30 text-white" : "border-[var(--brand-line)] bg-white text-[var(--brand-ink)]"}`}
              >
                <ArrowLeft size={17} aria-hidden /> {t("হোম", "Home")}
              </button>
            )}
            <button
              type="button"
              onClick={goHome}
              aria-label={t("এই ভাই হোম", "Ei Bhai home")}
              className="flex min-w-0 items-center gap-2.5 text-left"
            >
              {role === "home" || role === "owner" ? (
                <img src={eivhaiIcon} alt="এই ভাই logo" width={38} height={38}
                  className="h-[38px] w-[38px] shrink-0 rounded-lg bg-white object-contain ring-1 ring-[var(--brand-line)]" />
              ) : (
                <LogoMark name={brandName} logoUrl={brandLogo} size={34} />
              )}
              <span className="min-w-0 leading-tight">
                <span className={`font-serif-display block truncate text-base font-bold sm:text-lg ${role === "home" || role === "owner" ? "" : "max-[479px]:hidden"}`}>{headerName}</span>
                {(role === "home" || role === "owner") && (
                  <span className="block text-xs font-semibold tracking-wide text-[var(--dim)]">eivhai.com</span>
                )}
              </span>
            </button>
          </span>
          {role === "home" && (
            <nav aria-label="Role" className={`order-3 grid w-full ${demoMode ? "grid-cols-5" : "grid-cols-2"} gap-1 rounded-2xl border border-[var(--brand-line)] bg-white p-1 shadow-[var(--shadow-card)] sm:order-none sm:flex sm:w-auto sm:flex-wrap sm:rounded-full`}>
              {([
                ["home", Home, t("হোম", "Home")],
                ["customer", User, t("কাস্টমার", "Customer")],
                // Staff pages are demo-switchable only; in real mode they
                // are reached through Login (manager/admin), never here.
                ...(demoMode ? [
                  ["chef", ChefHat, t("শেফ", "Chef")],
                  ["manager", LayoutDashboard, t("ম্যানেজার", "Manager")],
                  ["owner", ShieldCheck, t("মালিক", "Owner")],
                ] as const : []),
              ] as const).map(([r, Icon, label]) => (
                <button
                  key={r}
                  type="button"
                  aria-pressed={role === r}
                  onClick={() => switchRole(r)}
                  className={`flex min-h-11 flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1.5 text-sm font-semibold leading-tight sm:flex-row sm:gap-1.5 sm:rounded-full sm:px-3.5 sm:py-2 sm:text-sm ${
                    role === r
                      ? "bg-[var(--brand)] text-[var(--on-accent)]"
                      : "text-[var(--dim)]"
                  }`}
                >
                  <Icon size={16} aria-hidden /> {label}
                </button>
              ))}
            </nav>
          )}
          <span className="flex items-center gap-2">
            {!demoMode && (
              <button type="button" onClick={() => enterDemo(role === "home" ? "customer" : role)}
                className={`flex min-h-11 items-center rounded-full border border-dashed px-3.5 text-sm font-bold ${dark ? "border-white/40 text-white" : "border-[var(--brand)] bg-[var(--brand-soft)] text-[var(--brand-ink)]"}`}>
                {t("Demo দেখুন", "Visit demo")}
              </button>
            )}
            <AuthPanel
              dark={dark}
              onOpenManager={(id) => {
                setRestaurantId(id);
                setPins((p) => ({ ...p, manager: "supabase" }));
                setRole("manager");
              }}
              onOpenAdmin={() => {
                setPins((p) => ({ ...p, platform: "supabase" }));
                setRole("owner");
              }}
            />
            <LangToggle dark={dark} />
            {role !== "home" && showRoleSwitcher && (
              <button
                type="button"
                aria-label={demoMode
                  ? t("Demo — সব স্ক্রিনে যান", "Demo — switch to any screen")
                  : t("আরো অপশন — অন্য স্ক্রিনে যান", "More options — switch screen")}
                aria-expanded={roleMenuOpen}
                onClick={() => setRoleMenuOpen(true)}
                className={`flex min-h-11 min-w-11 items-center justify-center rounded-full border ${dark ? "border-white/30 text-white" : "border-[var(--brand-line)] bg-white text-[var(--brand-ink)]"}`}
              >
                <MoreVertical size={20} aria-hidden />
              </button>
            )}
          </span>
        </div>
        {demoMode && role !== "home" && (
          <nav aria-label={t("Demo — সব স্ক্রিন", "Demo — all screens")}
            className={`no-print border-t ${dark ? "border-white/15" : "border-[var(--brand-line)]"}`}>
            <div className="demo-nav mx-auto flex max-w-6xl items-center gap-1.5 overflow-x-auto px-3 py-2 sm:px-4">
              <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold uppercase tracking-wide ${dark ? "bg-white/15 text-white" : "bg-[var(--brand-soft)] text-[var(--brand-ink)]"}`}>
                Demo
              </span>
              {([
                ["home", Home, t("হোম", "Home")],
                ["customer", User, t("কাস্টমার", "Customer")],
                ["profile", CalendarCheck, t("তথ্য/Booking", "Info/Booking")],
                ["chef", ChefHat, t("শেফ", "Chef")],
                ["manager", LayoutDashboard, t("ম্যানেজার", "Manager")],
                ["owner", ShieldCheck, t("মালিক", "Owner")],
              ] as const).map(([r, Icon, label]) => (
                <button
                  key={r}
                  type="button"
                  aria-pressed={role === r}
                  onClick={() => switchRole(r)}
                  className={`flex min-h-11 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold ${
                    role === r
                      ? "bg-[var(--brand)] text-[var(--on-accent)]"
                      : dark ? "text-[#cfe0d4]" : "text-[var(--dim)]"
                  }`}
                >
                  <Icon size={16} aria-hidden /> {label}
                </button>
              ))}
              {supabaseConfigured && (
                <button type="button" onClick={exitDemo}
                  className={`ml-auto flex min-h-11 shrink-0 items-center rounded-full border px-3.5 text-sm font-bold ${dark ? "border-white/30 text-white" : "border-[var(--brand-line)] bg-white text-[var(--brand-ink)]"}`}>
                  {t("Demo থেকে বের হন", "Exit demo")}
                </button>
              )}
            </div>
          </nav>
        )}
        {(role === "chef" || role === "manager") && (
          <div className={`border-t ${dark ? "border-white/15" : "border-[var(--brand-line)]"}`}>
            <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-2 px-4 py-2">
              <label htmlFor="tenant-picker" className={`text-xs font-semibold uppercase tracking-widest ${dark ? "text-[#a9c2b2]" : "text-[var(--dim)]"}`}>
                {t("রেস্টুরেন্ট", "Restaurant")}
              </label>
              <select
                id="tenant-picker"
                aria-label={t("রেস্টুরেন্ট বেছে নিন", "Select restaurant")}
                value={restaurantId}
                onChange={(e) => selectTenant(Number(e.target.value), role)}
                className={`min-w-40 max-w-full flex-1 rounded-lg border px-3 py-1.5 text-sm font-medium sm:flex-none ${dark ? "border-white/25 bg-[var(--brand)] text-white" : "border-[var(--brand-line)] bg-white text-[var(--brand-ink)]"}`}
              >
                {tenants.length === 0 && <option value={restaurantId}>Café Agrabad</option>}
                {tenants.map((tenant) => (
                  <option key={tenant.id} value={tenant.id}>
                    {tenant.name}{tenant.city ? ` · ${tenant.city}` : ""}
                  </option>
                ))}
              </select>
              {currentTenant && (
                <span className={`min-w-0 max-w-full break-all rounded-full px-2.5 py-1 text-xs font-semibold ${dark ? "bg-white/15 text-white" : "bg-[var(--brand-soft)] text-[var(--brand-ink)]"}`}>
                  {planLabel(currentTenant.plan)} · {statusLabel(currentTenant.status)} · eivhai.com/{currentTenant.slug}
                </span>
              )}
            </div>
          </div>
        )}
      </header>
      <OfflineStatusBar dark={dark} />

      {/* Switcher sheet: demo = every page; real staff screens only
          (real customers never see it — see showRoleSwitcher). */}
      <MoreSheet open={roleMenuOpen && showRoleSwitcher} onClose={() => setRoleMenuOpen(false)}
        title={demoMode ? t("Demo — সব স্ক্রিনে যান", "Demo — switch to any screen") : t("অন্য স্ক্রিনে যান", "Switch screen")}>
        <div className="space-y-1">
          {([
            ["home", Home, t("হোম", "Home"), t("Landing page / রেস্টুরেন্টের তালিকা", "Landing page / restaurant list")],
            ["customer", User, t("কাস্টমার", "Customer"), t("QR মেনু ও অর্ডার", "QR menu & ordering")],
            ...(demoMode ? [
              ["profile", CalendarCheck, t("তথ্য/Booking", "Info/Booking"), t("খোলার সময় ও pre-booking", "Opening hours & pre-booking")],
            ] as const : []),
            ["chef", ChefHat, t("শেফ", "Chef"),
              demoMode ? t("কিচেন ডিসপ্লে", "Kitchen display") : t("কিচেন ডিসপ্লে (manager login লাগবে)", "Kitchen display (manager login required)")],
            ["manager", LayoutDashboard, t("ম্যানেজার", "Manager"),
              demoMode ? t("ড্যাশবোর্ড — demo PIN 1234 (Fill demo info)", "Dashboard — demo PIN 1234 (Fill demo info)") : t("ড্যাশবোর্ড (manager login লাগবে)", "Dashboard (manager login required)")],
            // Real mode: Owner/Admin is only offered from the admin screen
            // itself; everyone else reaches it through Login, not switching.
            ...(demoMode || role === "owner" ? [
              ["owner", ShieldCheck, t("মালিক", "Owner"),
                demoMode ? t("সব রেস্টুরেন্ট — demo PIN 9999 (Fill demo info)", "All restaurants — demo PIN 9999 (Fill demo info)") : t("সব রেস্টুরেন্ট (admin login)", "All restaurants (admin login)")],
            ] as const : []),
          ] as const).map(([r, Icon, label, hint]) => (
            <MoreItem key={r} icon={<Icon size={21} aria-hidden />} label={label} hint={hint}
              badge={role === r ? t("এখন এখানে", "Current") : undefined}
              onClick={() => switchRole(r)} />
          ))}
        </div>
      </MoreSheet>

      {role === "home" && (
        <Landing
          tenants={tenants}
          onOpenTenant={(id, next) => selectTenant(id, next)}
          onEnterDemo={(next) => enterDemo(next, tenants[0]?.id ?? 1)}
          onSignupComplete={(id, managerPin) => {
            setRestaurantId(id);
            setTableNo(1);
            setPins((prev) => ({ ...prev, manager: managerPin }));
            setRole("manager");
          }}
        />
      )}
      {role === "profile" && (
        <ProfileView
          restaurantId={restaurantId}
          onBrand={onBrand}
          onOrder={(parcelMode) => {
            setRole("customer");
            if (parcelMode) {
              const url = new URL(window.location.href);
              url.searchParams.set("parcel", "1");
              window.history.replaceState(null, "", url.toString());
            }
          }}
        />
      )}
      {role === "customer" && !unknownSlug && (
        <CustomerView
          restaurantId={restaurantId}
          initialParcel={params.get("parcel") === "1"}
          tableNo={tableNo}
          setTableNo={setTableNo}
          onBrand={onBrand}
          onReceipt={showReceipt}
          onProfile={() => setRole("profile")}
          onGoHome={goHome}
        />
      )}
      {role === "chef" && (
        <ChefView restaurantId={restaurantId} onBrand={onBrand} />
      )}
      {role === "manager" && (
        (pins.manager)
          ? (
            <ManagerView
              restaurantId={restaurantId}
              pin={pins.manager}
              onBrand={onBrand}
              onReceipt={showReceipt}
              openTable={(t) => { setTableNo(t); setRole("customer"); }}
              onSwitchBranch={(id) => { setRestaurantId(id); }}
              onOpenKitchen={() => setRole("chef")}
            />
          )
          : (
            <PinGate
              role="manager"
              restaurantId={restaurantId}
              restaurantName={brandName}
              onUnlock={(pin) => setPins((p) => ({ ...p, manager: pin }))}
            />
          )
      )}
      {role === "owner" && (
        (pins.platform)
          ? (
            <PlatformView
              pin={pins.platform}
              onLock={() => setPins((p) => ({ ...p, platform: "" }))}
              onViewAs={(id) => selectTenant(id, "customer")}
            />
          )
          : (
            <PinGate
              role="platform"
              restaurantId={restaurantId}
              restaurantName="এই ভাই"
              onUnlock={(pin) => setPins((p) => ({ ...p, platform: pin }))}
            />
          )
      )}

      {unknownSlug && role === "customer" && (
        <main className="mx-auto max-w-xl px-4 py-16 text-center">
          <p className="font-serif-display text-5xl font-bold text-[var(--brand-ink)]">404</p>
          <h1 className="font-serif-display mt-3 text-2xl font-bold text-[var(--brand-ink)]">
            {t("এই restaurant পাওয়া যায়নি", "Restaurant not found")}
          </h1>
          <p className="mt-2 text-[var(--dim)]">
            {t("QR code-টা আবার scan করুন, অথবা restaurant-এর সঠিক লিংক ব্যবহার করুন।",
               "Please scan the table QR code again, or use the restaurant's correct link.")}
          </p>
          <button type="button" onClick={goHome}
            className="mt-6 rounded-xl bg-[var(--brand)] px-6 py-3 font-semibold text-[var(--on-accent)]">
            {t("হোমে ফিরুন", "Back to home")}
          </button>
        </main>
      )}
      {role !== "home" && role !== "customer" && <SiteFooter dark={dark} />}
      {receipt && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/60 p-4" role="dialog" aria-label="Receipt">
          <div className="mx-auto max-w-sm">
            <ReceiptCard bill={receipt.bill} brandName={brandName} logoUrl={brandLogo} brand={brandInfo ?? undefined} reprint={receipt.reprint} />
            <button
              type="button"
              onClick={() => window.print()}
              className="no-print mt-4 flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--brand)] py-3 font-semibold text-[var(--on-accent)]"
            >
              <Printer size={16} aria-hidden /> {t("রসিদ প্রিন্ট করুন", "Print receipt")} ({(brandInfo?.receiptWidth ?? 80) === 210 ? "A4" : `${brandInfo?.receiptWidth ?? 80}mm`} thermal)
            </button>
            <div className="no-print mt-2 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => saveReceiptImage(receipt.bill, brandName, brandInfo ?? undefined)}
                className="rounded-lg bg-white py-3 font-semibold text-[var(--brand-ink)]"
              >
                {t("ছবি হিসেবে সেভ করুন", "Save as image")}
              </button>
              <button
                type="button"
                onClick={() => void shareReceipt(receipt.bill, brandName)}
                className="rounded-lg bg-white py-3 font-semibold text-[var(--brand-ink)]"
              >
                {t("শেয়ার করুন", "Share")}
              </button>
            </div>
            <button
              type="button"
              onClick={() => setReceipt(null)}
              className="no-print mt-2 flex w-full items-center justify-center gap-2 rounded-lg bg-white py-3 font-medium text-[var(--brand-ink)]"
            >
              <X size={16} aria-hidden /> {t("রসিদ বন্ধ করুন", "Close receipt")}
            </button>
            <p className="no-print mt-2 text-center text-xs text-white/80">
              Thermal-printer friendly ({brandInfo?.receiptWidth ?? 80}mm). If the print dialog does not open inside the app,
              use your browser or device print option while this receipt is open — only the receipt prints.
            </p>
          </div>
        </div>
      )}
    </div>
    </TableTokenContext.Provider>
    </LangContext.Provider>
  );
}

const DAY_LABELS: Array<[string, string]> = [
  ["mon", "Monday"], ["tue", "Tuesday"], ["wed", "Wednesday"], ["thu", "Thursday"],
  ["fri", "Friday"], ["sat", "Saturday"], ["sun", "Sunday"],
];
function timeLabel(hhmm: string) {
  // 24-hour HH:MM everywhere.
  const [h = 0, m = 0] = hhmm.split(":").map(Number);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}
function OpenBadge({ brand }: { brand: CustomerState["brand"] }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${
        brand.openNow
          ? "bg-[var(--brand)] text-[var(--on-accent)]"
          : "border border-[var(--brand-line)] bg-white text-[var(--brand-ink)]"
      }`}
    >
      <span aria-hidden className={`h-2 w-2 rounded-full ${brand.openNow ? "bg-white" : "bg-[var(--dim)]"}`} />
      {brand.openNow
        ? `Open now${brand.closesAt ? ` · closes ${fmtT(brand.closesAt)}` : ""}`
        : `Closed${brand.nextOpeningAt ? ` · opens ${fmtDT(brand.nextOpeningAt)}` : ""}`}
    </span>
  );
}
function HoursTable({ brand }: { brand: CustomerState["brand"] }) {
  const todayKey = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"][new Date().getDay()];
  return (
    <div>
      <ul className="divide-y divide-[var(--brand-soft)] text-sm">
        {DAY_LABELS.map(([key, label]) => {
          const h = brand.hours[key];
          return (
            <li
              key={key}
              className={`flex justify-between py-1.5 ${key === todayKey ? "font-bold text-[var(--brand-ink)]" : ""}`}
            >
              <span>{label}{key === todayKey ? " (today)" : ""}</span>
              <span>{!h || h.closed ? "Closed" : `${timeLabel(h.open)} – ${timeLabel(h.close)}`}</span>
            </li>
          );
        })}
      </ul>
      {brand.specialClosedDates.length > 0 && (
        <p className="mt-2 text-sm text-[var(--dim)]">
          Special closed days: {brand.specialClosedDates.join(", ")}
        </p>
      )}
    </div>
  );
}

/* ---------------- PIN gate ---------------- */

function PinGate({
  role, restaurantId, restaurantName, onUnlock,
}: {
  role: "manager" | "platform";
  restaurantId: number;
  restaurantName: string;
  onUnlock: (pin: string) => void;
}) {
  const { t } = useLang();
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [forgot, setForgot] = useState(false);
  const [resetPhone, setResetPhone] = useState("");
  const [resetCode, setResetCode] = useState("");
  const [demoCode, setDemoCode] = useState("");
  const [newPin, setNewPin] = useState("");
  const [resetNotice, setResetNotice] = useState("");
  const resetRole = role === "platform" ? "platform" : "manager";
  const requestReset = useMutation({
    mutationFn: () => api.requestPinReset({
      restaurantId: role === "platform" ? 0 : restaurantId,
      role: resetRole,
      phone: resetPhone.trim(),
    }),
    onSuccess: (r) => {
      setDemoCode(r.demoCode);
      setResetNotice(r.message);
      setError("");
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Code পাঠানো যায়নি।"),
  });
  const doReset = useMutation({
    mutationFn: () => api.resetPin({
      restaurantId: role === "platform" ? 0 : restaurantId,
      role: resetRole,
      phone: resetPhone.trim(),
      code: resetCode.trim(),
      newPin: newPin.trim(),
    }),
    onSuccess: () => {
      setForgot(false);
      setDemoCode(""); setResetCode(""); setNewPin("");
      setResetNotice("নতুন PIN সেট হয়েছে — এখন নতুন PIN দিয়ে sign in করুন। পুরনো PIN আর কাজ করবে না।");
      setError("");
    },
    onError: (e) => setError(e instanceof Error ? e.message : "PIN reset করা যায়নি।"),
  });
  const verify = useMutation({
    mutationFn: async () => {
      if (role === "platform") {
        await api.getPlatformState({ pin: pin.trim() });
        return { ok: true as const };
      }
      return api.verifyPin({ restaurantId, role: "manager", pin: pin.trim() });
    },
    onSuccess: () => onUnlock(pin.trim()),
    onError: (e) => setError(e instanceof Error ? e.message : t("ভুল PIN — আবার চেষ্টা করুন, অথবা নিচে Forgot PIN ব্যবহার করুন।", "Wrong PIN — try again, or use Forgot PIN below.")),
  });
  const title = role === "platform"
    ? t("মালিকের sign-in", "Platform owner sign-in")
    : t("ম্যানেজার sign-in", "Manager sign-in");
  const Icon = role === "platform" ? ShieldCheck : LayoutDashboard;
  return (
    <main className="mx-auto max-w-sm px-4 py-16 text-center">
      <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[var(--brand-soft)] text-[var(--brand)]">
        <Icon size={26} aria-hidden />
      </div>
      <h1 className="font-serif-display mt-4 text-2xl font-bold">{title}</h1>
      <p className="mt-1 text-sm text-[var(--dim)]">
        {role === "platform"
          ? "Super admin panel — all restaurants, subscriptions and revenue."
          : `Enter the staff PIN for ${restaurantName}.`}
      </p>
      <form
        className="mt-6 space-y-3"
        onSubmit={(e) => { e.preventDefault(); if (pin.trim()) verify.mutate(); }}
      >
        <label className="block text-left text-sm font-medium" htmlFor="pin">PIN</label>
        <input
          id="pin"
          aria-label="Staff PIN" {...FIELDS.verifyPin.pin}
          inputMode="numeric"
          type="password"
          value={pin}
          onChange={(e) => setPin(e.target.value)}
          className="w-full rounded-lg border border-[var(--brand-line)] bg-white px-4 py-3 text-center text-xl tracking-[0.4em]"
          placeholder="••••"
        />
        {error && <p role="alert" className="error-shake text-sm font-medium text-[var(--brand-ink)]">{error}</p>}
        {isDemoMode() && (<button
          type="button"
          onClick={() => { setPin(role === "platform" ? "9999" : "1234"); setError(""); }}
          className="w-full rounded-lg border border-dashed border-[var(--brand)] bg-[var(--brand-soft)] py-2.5 text-sm font-bold text-[var(--brand-ink)]"
        >
          {t("Fill demo info — demo PIN বসান", "Fill demo info — insert demo PIN")}
          {" "}({role === "platform" ? "9999" : "1234"})
        </button>)}
        <button
          type="submit"
          disabled={verify.isPending || !pin.trim()}
          className="w-full rounded-lg bg-[var(--brand)] py-3 font-semibold text-[var(--on-accent)] disabled:opacity-50"
        >
          {verify.isPending ? "Checking…" : "Open view"}
        </button>
        {supabaseConfigured && !isDemoMode() && (
          <p className="text-xs text-[var(--dim)]">
            {t("Real backend চালু আছে — demo PIN কাজ করবে না, উপরে Login থেকে manager/admin email দিয়ে sign in করুন।",
               "Real backend is live — demo PIN will not work; sign in with manager/admin email from Login above.")}
          </p>
        )}
      </form>
      {resetNotice && !forgot && (
        <p role="status" className="mt-4 rounded-lg bg-[var(--brand-soft)] px-4 py-3 text-sm font-medium text-[var(--brand-ink)]">
          {resetNotice}
        </p>
      )}
      {!forgot && isDemoMode() && (
        <button type="button" onClick={() => { setForgot(true); setError(""); }}
          className="mt-4 min-h-11 font-semibold text-[var(--brand)] underline">
          Forgot password / PIN ভুলে গেছেন?
        </button>
      )}
      {forgot && (
        <div className="mt-6 rounded-2xl border border-[var(--brand-line)] bg-white p-4 text-left">
          <h2 className="font-serif-display text-lg font-bold text-[var(--brand-ink)]">PIN reset করুন</h2>
          <p className="mt-1 text-sm text-[var(--dim)]">
            {role === "platform"
              ? "আপনার ফোন নম্বর দিন — ৬ সংখ্যার reset code আসবে (১০ মিনিট মেয়াদ, সর্বোচ্চ ৩ বার চেষ্টা)।"
              : "Restaurant-এর registered ফোন নম্বর দিন — ৬ সংখ্যার reset code আসবে (১০ মিনিট মেয়াদ, সর্বোচ্চ ৩ বার চেষ্টা)।"}
          </p>
          <label className="mt-3 block text-sm font-medium" htmlFor="reset-phone">Registered ফোন নম্বর</label>
          <input id="reset-phone" aria-label="Registered phone number" {...FIELDS.requestPinReset.phone}
            inputMode="tel" value={resetPhone} onChange={(e) => setResetPhone(e.target.value)}
            placeholder="01XXXXXXXXX"
            className="mt-1 w-full rounded-lg border border-[var(--brand-line)] px-4 py-3" />
          <button type="button" disabled={requestReset.isPending || resetPhone.trim().length < 6}
            onClick={() => requestReset.mutate()}
            className="mt-3 min-h-11 w-full rounded-lg bg-[var(--brand)] py-2.5 font-semibold text-[var(--on-accent)] disabled:opacity-50">
            {requestReset.isPending ? "Code পাঠানো হচ্ছে…" : "Reset code পাঠান"}
          </button>
          {demoCode && (
            <div className="mt-3 rounded-xl border border-dashed border-[var(--brand)] bg-[var(--brand-soft)] p-3.5 text-sm" role="status">
              <p className="font-bold text-[var(--brand-ink)]">Simulated SMS (demo)</p>
              <p className="mt-1">
                আপনার reset code: <strong className="text-xl tracking-[0.3em]">{demoCode}</strong>
              </p>
              <p className="mt-1 text-xs text-[var(--dim)]">
                Demo-তে code এখানে দেখানো হচ্ছে। Production-এ SMS/email provider দিয়ে আসল ফোনে যাবে।
              </p>
            </div>
          )}
          {resetNotice && forgot && <p className="mt-2 text-sm text-[var(--dim)]">{resetNotice}</p>}
          <label className="mt-4 block text-sm font-medium" htmlFor="reset-code">৬ সংখ্যার code</label>
          <input id="reset-code" aria-label="Six digit reset code" {...FIELDS.resetPin.code}
            inputMode="numeric" value={resetCode} onChange={(e) => setResetCode(e.target.value)}
            placeholder="••••••"
            className="mt-1 w-full rounded-lg border border-[var(--brand-line)] px-4 py-3 text-center text-xl tracking-[0.4em]" />
          <label className="mt-3 block text-sm font-medium" htmlFor="reset-new-pin">নতুন PIN (কমপক্ষে ৪ সংখ্যা)</label>
          <input id="reset-new-pin" aria-label="New PIN" {...FIELDS.resetPin.newPin}
            inputMode="numeric" type="password" value={newPin} onChange={(e) => setNewPin(e.target.value)}
            placeholder="••••"
            className="mt-1 w-full rounded-lg border border-[var(--brand-line)] px-4 py-3 text-center text-xl tracking-[0.4em]" />
          {error && <p role="alert" className="mt-2 text-sm font-medium text-[var(--brand-ink)]">{error}</p>}
          <button type="button"
            disabled={doReset.isPending || resetCode.trim().length !== 6 || newPin.trim().length < 4}
            onClick={() => doReset.mutate()}
            className="mt-3 min-h-11 w-full rounded-lg bg-[var(--brand)] py-2.5 font-semibold text-[var(--on-accent)] disabled:opacity-50">
            {doReset.isPending ? "Reset হচ্ছে…" : "নতুন PIN সেট করুন"}
          </button>
          <button type="button" onClick={() => { setForgot(false); setError(""); }}
            className="mt-2 min-h-11 w-full font-medium text-[var(--brand)] underline">
            Sign in-এ ফিরে যান
          </button>
        </div>
      )}
      <p className="mt-6 text-xs text-[var(--dim)]">
        {role === "platform"
          ? "Platform owner only. Change the demo PIN before real launch."
          : "Each restaurant sets its own manager PIN in Manager → Profile & settings. Change demo PINs before real launch."}
      </p>
    </main>
  );
}

/* ---------------- Customer ---------------- */

function CustomerView({
  restaurantId, initialParcel = false, tableNo, setTableNo, onBrand, onReceipt, onProfile, onGoHome,
}: {
  restaurantId: number;
  initialParcel?: boolean;
  tableNo: number;
  setTableNo: (n: number) => void;
  onBrand: (b: CustomerState["brand"]) => void;
  onReceipt: (b: Bill, reprint?: boolean) => void;
  onProfile: () => void;
  onGoHome: () => void;
}) {
  const queryClient = useQueryClient();
  const { t } = useLang();
  const tableToken = useTableToken();
  const [category, setCategory] = useState("All");
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);
  const [moreOpen, setMoreOpen] = useState(false);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [waitOpen, setWaitOpen] = useState<"games" | "reading" | null>(null);
  const [avoidAllergy, setAvoidAllergy] = useState("");
  type CartLine = { menuItemId: number; qty: number; variant: string; addons: string[]; requirement: string };
  const [cart, setCart] = useState<CartLine[]>([]);
  const [modifierItem, setModifierItem] = useState<MenuItem | null>(null);
  const L = {
    add: t("যোগ করুন", "Add"),
    place: t("অর্ডার করুন", "Place order"),
    parcelPlace: t("Parcel অর্ডার করুন", "Place parcel order"),
    viewCart: t("কার্ট দেখুন", "View cart"),
    hide: t("লুকান", "Hide"),
    items: t("আইটেম", "items"),
  };
  const [note, setNote] = useState("");
  const [cartOpen, setCartOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [undoCart, setUndoCart] = useState<CartLine[] | null>(null);
  const [mode, setMode] = useState<"dine_in" | "parcel">(initialParcel ? "parcel" : "dine_in");
  const [parcelName, setParcelName] = useState("");
  const [parcelPhone, setParcelPhone] = useState(
    () => localStorage.getItem(`parcel-phone-${restaurantId}`) ?? "",
  );
  const [pickupMode, setPickupMode] = useState<"asap" | "scheduled">("asap");
  const [pickupTime, setPickupTime] = useState("");
  const parcel = mode === "parcel";

  const state = useQuery({
    queryKey: ["customer", restaurantId, parcel ? 0 : tableNo, parcel ? parcelPhone : ""],
    queryFn: () => api.getCustomerState({
      restaurantId,
      tableNo: parcel ? 0 : tableNo,
      customerPhone: parcel ? parcelPhone.trim() : "",
      tableToken,
    }),
    refetchInterval: 5000,
  });
  const data = state.data;
  useEffect(() => { if (data) onBrand(data.brand); }, [data?.brand.restaurantName, data?.brand.baseColor]); // eslint-disable-line
  useEffect(() => {
    if (data && data.resolvedTableNo > 0 && data.resolvedTableNo !== tableNo && !parcel) {
      setTableNo(data.resolvedTableNo);
    }
  }, [data?.resolvedTableNo]); // eslint-disable-line
  useEffect(() => {
    const bill = data?.lastBill;
    if (!bill || parcel) return;
    const ageMs = Date.now() - new Date(bill.createdAt).getTime();
    if (ageMs > 30 * 60 * 1000) return;
    const key = `receipt-seen-${restaurantId}-${tableNo}`;
    if (localStorage.getItem(key) === String(bill.id)) return;
    localStorage.setItem(key, String(bill.id));
    onReceipt(bill);
  }, [data?.lastBill?.id]); // eslint-disable-line

  const invalidate = () => queryClient.invalidateQueries();
  const place = useMutation({
    mutationFn: () => api.placeOrder({
      restaurantId,
      tableNo: parcel ? 0 : tableNo,
      orderType: mode,
      customerName: parcel ? parcelName.trim() : "",
      customerPhone: parcel ? parcelPhone.trim() : "",
      pickupAt: parcel && pickupMode === "scheduled" && pickupTime
        ? new Date(pickupTime).toISOString()
        : "",
      note: note.trim(),
      tableToken,
      items: cart.map((l) => ({ menuItemId: l.menuItemId, qty: l.qty, variant: l.variant, addons: l.addons, requirement: l.requirement })),
    }),
    onSuccess: (r) => {
      setCart([]); setNote(""); setCartOpen(false); setUndoCart(null);
      if (!parcel) {
        // Waiting screen comes to the customer: games open, page scrolls there.
        setWaitOpen("games");
        window.setTimeout(() => {
          document.getElementById("waiting-section")?.scrollIntoView({ behavior: "smooth", block: "start" });
        }, 450);
      }
      if (parcel) localStorage.setItem(`parcel-phone-${restaurantId}`, parcelPhone.trim());
      const offlineSaved = r.orderCode.startsWith("OFFLINE-");
      setNotice(offlineSaved
        ? t("নেট নেই — অর্ডার এই ফোনে সেভ হয়েছে। নেট এলেই কিচেনে পৌঁছে যাবে; ততক্ষণ ওয়েটারকে জানিয়ে রাখুন।",
            "No internet — your order is saved on this phone and will reach the kitchen as soon as internet returns. Please also tell the waiter meanwhile.")
        : parcel
        ? t(`Parcel অর্ডার ${r.orderCode} হয়েছে — তৈরি হলে ${parcelPhone.trim()} নম্বরে কল করব।`,
            `Parcel order ${r.orderCode} placed — we will call ${parcelPhone.trim()} when it is ready for pickup.`)
        : t(`অর্ডার ${r.orderCode} হয়েছে — কিচেনে পৌঁছে গেছে। নিচে সময় দেখুন, অপেক্ষার ফাঁকে গেম খেলুন বা বই পড়ুন।`,
            `Order ${r.orderCode} placed — the kitchen has it now. See the countdown below, and play or read while you wait.`));
    },
    onError: (e) => setNotice(
      `${e instanceof Error ? e.message : t("অর্ডার করা যায়নি।", "Could not place the order.")} ${t("আবার চেষ্টা করুন, না হলে ওয়েটার ডাকুন।", "Please try again, or call the waiter for help.")}`,
    ),
    onSettled: invalidate,
  });

  const linePrice = (item: MenuItem, variant: string, addons: string[]) =>
    item.price
    + (item.variants.find((v) => v.name === variant)?.priceDelta ?? 0)
    + addons.reduce((sum, a) => sum + (item.addons.find((x) => x.name === a)?.price ?? 0), 0);
  const cartItems = useMemo(() => {
    if (!data) return [];
    return cart
      .map((line) => ({ item: data.menu.find((m) => m.id === line.menuItemId), line }))
      .filter((x): x is { item: MenuItem; line: CartLine } => !!x.item && x.line.qty > 0)
      .map(({ item, line }) => ({
        item, qty: line.qty, variant: line.variant, addons: line.addons, requirement: line.requirement,
        unitPrice: linePrice(item, line.variant, line.addons),
        key: `${line.menuItemId}|${line.variant}|${line.addons.join("+")}|${line.requirement}`,
      }));
  }, [cart, data]); // eslint-disable-line
  const cartCount = cartItems.reduce((s, x) => s + x.qty, 0);
  const cartTotal = cartItems.reduce((s, x) => s + x.qty * x.unitPrice, 0);
  const qtyOf = (id: number) => cart.filter((l) => l.menuItemId === id).reduce((s, l) => s + l.qty, 0);
  const addLine = (item: MenuItem, variant: string, addons: string[], requirement = "") =>
    setCart((c) => {
      const key = (l: CartLine) => `${l.menuItemId}|${l.variant}|${l.addons.join("+")}|${l.requirement}`;
      const target = `${item.id}|${variant}|${addons.join("+")}|${requirement}`;
      if (c.some((l) => key(l) === target)) {
        return c.map((l) => (key(l) === target ? { ...l, qty: l.qty + 1 } : l));
      }
      return [...c, { menuItemId: item.id, qty: 1, variant, addons, requirement }];
    });
  const changePlainQty = (item: MenuItem, delta: number) =>
    setCart((c) => {
      const plain = c.find((l) => l.menuItemId === item.id && !l.variant && l.addons.length === 0 && !l.requirement);
      if (!plain) return delta > 0 ? [...c, { menuItemId: item.id, qty: 1, variant: "", addons: [], requirement: "" }] : c;
      return c
        .map((l) => (l === plain ? { ...l, qty: Math.max(0, l.qty + delta) } : l))
        .filter((l) => l.qty > 0);
    });

  if (state.isPending) return <SkeletonScreen label={t("মেনু লোড হচ্ছে…", "Loading menu…")} />;
  if (state.error || !data) {
    return <LoadError message={t("মেনু লোড করা যায়নি।", "Menu could not be loaded.")} onRetry={() => state.refetch()} />;
  }

  const menuCategories = (data.categories ?? [])
    .filter((c) => data.menu.some((m) => m.category === c.name))
    .map((c) => c.name);
  const chipCategories = menuCategories.length > 0
    ? menuCategories
    : [...new Set(data.menu.map((m) => m.category))];
  const activeCategory = category === "All" || chipCategories.includes(category) ? category : "All";
  const menu = data.menu.filter((m) => (activeCategory === "All" || m.category === activeCategory)
    && (!avoidAllergy || !m.allergyTags.toLowerCase().includes(avoidAllergy))
    && (!deferredSearch.trim() || `${m.name} ${m.description} ${m.category}`.toLowerCase().includes(deferredSearch.trim().toLowerCase())));

  const myOrders = data.orders.filter((o) => o.status !== "cancelled");
  const unpaid = myOrders.filter((o) => !o.paid);
  const activeOrder = myOrders.find((o) => o.status === "placed" || o.status === "cooking" || o.status === "ready");
  const waitingVisible = !parcel && (data.brand.gamesEnabled || data.brand.readingEnabled)
    && (!!activeOrder || waitOpen !== null);

  if (data.tenant.status === "expired" || data.tenant.status === "suspended") {
    return <RenewScreen brand={data.brand} tenant={data.tenant} />;
  }

  return (
    <main className="mx-auto max-w-3xl px-4 pb-44 lg:max-w-6xl">
      <section className="border-b border-[var(--brand-line)] py-8 text-center">
        <div className="flex justify-center">
          <LogoMark name={data.brand.restaurantName} logoUrl={data.brand.logoUrl} size={64} />
        </div>
        <h1 className="font-serif-display mt-3 text-3xl font-bold leading-tight text-[var(--brand-ink)] sm:text-4xl">{data.brand.restaurantName}</h1>
        {data.brand.tagline && <p className="mt-1 text-sm italic text-[var(--dim)]">{data.brand.tagline}</p>}
        <p className="mt-1 text-sm tracking-wide text-[var(--dim)]">
          {data.brand.location}
          {data.brand.openingHours ? ` · ${data.brand.openingHours}` : ""}
        </p>
        <p className="mt-2 flex flex-wrap items-center justify-center gap-2">
          <OpenBadge brand={data.brand} />
          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            aria-label={t("আরো অপশন — অফার, গেম, বই, তথ্য", "More options — offers, games, books, info")}
            className="inline-flex min-h-11 items-center gap-1 rounded-full border border-[var(--brand-line)] bg-white px-3.5 text-sm font-bold text-[var(--brand-ink)]"
          >
            <MoreVertical size={17} aria-hidden /> {t("আরো", "More")}
          </button>
        </p>
        {data.brand.wifiSsid && (
          <p className="mx-auto mt-3 max-w-md rounded-lg bg-[var(--brand-soft)] px-4 py-2.5 text-sm font-medium text-[var(--brand-ink)]">
            {t("ফ্রি Wi-Fi", "Free Wi-Fi")}: <strong>{data.brand.wifiSsid}</strong>
            
          </p>
        )}
        {parcel && !data.brand.openNow && (
          <p className="mx-auto mt-3 max-w-md rounded-lg bg-[var(--brand-soft)] px-4 py-3 text-sm font-medium text-[var(--brand-ink)]">
            {data.brand.allowPreorder
              ? t("এখন বন্ধ আছে — খোলার সময়ের জন্য parcel pre-order করতে পারবেন।", "We are closed right now — you can pre-order a parcel for opening time.")
              : t(`এখন বন্ধ আছে, তাই parcel অর্ডার বন্ধ।${data.brand.nextOpeningAt ? ` আবার খুলব ${fmtDT(data.brand.nextOpeningAt)}।` : ""}`,
                  `We are closed right now, so parcel ordering is paused.${data.brand.nextOpeningAt ? ` We open again ${fmtDT(data.brand.nextOpeningAt)}.` : ""}`)}
          </p>
        )}
        {(data.brand.phone || data.brand.facebookUrl) && (
          <p className="mt-1 flex flex-wrap justify-center gap-x-3 text-sm">
            {data.brand.phone && <span className="text-[var(--dim)]">{data.brand.phone}</span>}
            {data.brand.facebookUrl && (
              <a href={data.brand.facebookUrl} target="_blank" rel="noreferrer" className="font-medium text-[var(--brand)] underline">
                Facebook page
              </a>
            )}
          </p>
        )}
        <div className="mx-auto mt-5 grid max-w-md grid-cols-2 gap-1 rounded-xl bg-[var(--brand-soft)] p-1" role="group" aria-label="Order type">
          {([
            ["dine_in", t("টেবিলে খাবো", "Dine-in (table)")],
            ["parcel", t("Parcel (নিয়ে যাবো)", "Parcel (takeaway)")],
          ] as const).map(([m, label]) => (
            <button
              key={m}
              type="button"
              aria-pressed={mode === m}
              onClick={() => setMode(m)}
              className={`rounded-lg py-2.5 text-sm font-semibold ${mode === m ? "bg-[var(--brand)] text-[var(--on-accent)]" : "text-[var(--brand-ink)]"}`}
            >
              {label}
            </button>
          ))}
        </div>
        {parcel ? (
          <div className="mx-auto mt-4 grid max-w-md gap-3 text-left">
            <p className="text-sm text-[var(--dim)]">
              {t(`Parcel অর্ডার করুন — নাম আর ফোন নম্বর দিন, pickup-এর সময় আমরা কল করব। কোনো login লাগবে না। Packaging fee ${money(data.billing.parcelFee)}।`,
                 `Order a parcel — give your name and phone, we will call at pickup time. No login needed. Packaging fee ${money(data.billing.parcelFee)}.`)}
            </p>
            <div>
              <label htmlFor="parcel-name" className="text-sm font-medium">{t("আপনার নাম *", "Your name *")}</label>
              <input
                id="parcel-name"
                aria-label="Your name for parcel pickup"
                {...FIELDS.placeOrder.customerName}
                value={parcelName}
                onChange={(e) => setParcelName(e.target.value)}
                placeholder="e.g. Sakib"
                className="mt-1 w-full rounded-lg border border-[var(--brand-line)] bg-white px-3 py-2.5"
              />
            </div>
            <div>
              <label htmlFor="parcel-phone" className="text-sm font-medium">{t("ফোন নম্বর * (pickup-এর কল)", "Phone number * (pickup call)")}</label>
              <input
                id="parcel-phone"
                aria-label="Phone number for parcel pickup"
                {...FIELDS.placeOrder.customerPhone}
                inputMode="tel"
                value={parcelPhone}
                onChange={(e) => setParcelPhone(e.target.value)}
                placeholder="01XXXXXXXXX"
                className="mt-1 w-full rounded-lg border border-[var(--brand-line)] bg-white px-3 py-2.5"
              />
            </div>
            <div>
              <span className="text-sm font-medium">{t("Pickup-এর সময়", "Pickup time")}</span>
              <div className="mt-1 grid grid-cols-2 gap-2" role="group" aria-label="Pickup time choice">
                {(["asap", "scheduled"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={pickupMode === m}
                    onClick={() => setPickupMode(m)}
                    className={`rounded-lg py-2.5 text-sm font-semibold ${pickupMode === m ? "bg-[var(--brand)] text-[var(--on-accent)]" : "border border-[var(--brand-line)] bg-white text-[var(--brand-ink)]"}`}
                  >
                    {m === "asap" ? t("যত তাড়াতাড়ি", "ASAP") : t("সময় ঠিক করে", "Scheduled")}
                  </button>
                ))}
              </div>
              {pickupMode === "scheduled" && (
                <input
                  aria-label="Scheduled pickup time"
                  type="datetime-local"
                  value={pickupTime}
                  onChange={(e) => setPickupTime(e.target.value)}
                  className="mt-2 w-full rounded-lg border border-[var(--brand-line)] bg-white px-3 py-2.5"
                />
              )}
            </div>
          </div>
        ) : (
        <div className="mt-5">
          <span className="text-xs font-semibold uppercase tracking-widest text-[var(--dim)]">
            {t("আপনার টেবিল", "Your table")}{data.brand.floorMode === "multi" ? ` · ${tableName(tableNo, "multi")} · ${floorName(tableNo, data.brand.floors)}` : ""}
          </span>
          {[...new Set(data.tables.map((t) => t.floorLabel))].map((label) => (
            <div key={label || "all"} className="mt-2">
              {label && <p className="text-sm font-bold text-[var(--brand-ink)]">{label}</p>}
              <div className="mt-1.5 flex flex-wrap justify-center gap-1.5" role="group" aria-label={label ? `Table selector, ${label}` : "Table selector"}>
                {data.tables.filter((t) => t.floorLabel === label).map((t) => (
                  <button
                    key={t.tableNo}
                    type="button"
                    aria-pressed={tableNo === t.tableNo}
                    aria-label={`${tableName(t.tableNo, data.brand.floorMode)}${label ? `, ${label}` : ""}`}
                    onClick={() => setTableNo(t.tableNo)}
                    className={`min-h-11 min-w-11 rounded-lg border px-2 text-sm font-semibold ${
                      tableNo === t.tableNo
                        ? "border-[var(--brand)] bg-[var(--brand)] text-[var(--on-accent)]"
                        : "border-[var(--brand-line)] bg-white text-[var(--brand-ink)]"
                    }`}
                  >
                    {t.tableId}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
        )}
      </section>

      {data && !data.demoMode && !data.tokenValid && (
        <p role="alert" className="mt-4 rounded-lg border-2 border-[var(--brand)] bg-white px-4 py-3 font-semibold text-[var(--brand-ink)]">
          {t("মেনু দেখতে পারবেন, কিন্তু অর্ডার করতে টেবিলের QR code scan করুন — প্রতিটা টেবিলের QR-এ গোপন code থাকে, তাই অন্য টেবিলের অর্ডার/বিল দেখা যায় না।",
             "You can browse the menu, but please scan the QR code on your table to order — each table QR carries a secret code, so no one can see another table's orders or bill.")}
        </p>
      )}
      {notice && (
        <p role="status" className="toast-in mt-4 rounded-lg bg-[var(--brand-soft)] px-4 py-3 text-sm font-medium text-[var(--brand-ink)]">
          {notice}
        </p>
      )}

      <div className="relative mt-5">
        <Search size={19} aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--dim)]" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          aria-label={t("খাবার খুঁজুন", "Search the menu")}
          placeholder={t("খাবার খুঁজুন… যেমন: burger, বিরিয়ানি, কফি", "Search food… e.g. burger, biryani, coffee")}
          className="min-h-12 w-full rounded-xl border border-[var(--brand-line)] bg-white py-3 pl-11 pr-11 text-base"
        />
        {search && (
          <button type="button" aria-label={t("খোঁজা মুছুন", "Clear search")} onClick={() => setSearch("")}
            className="absolute right-1.5 top-1/2 flex min-h-11 min-w-11 -translate-y-1/2 items-center justify-center rounded-full text-[var(--brand-ink)]">
            <X size={18} aria-hidden />
          </button>
        )}
      </div>
      <nav aria-label={t("মেনুর ধরন", "Menu categories")} className="mt-3 flex flex-wrap gap-2">
        {["All", ...chipCategories].map((c) => (
          <button
            key={c}
            type="button"
            aria-pressed={activeCategory === c}
            onClick={() => setCategory(c)}
            className={`min-h-11 rounded-full px-4 py-2.5 text-base font-semibold ${
              activeCategory === c
                ? "bg-[var(--brand)] text-[var(--on-accent)]"
                : "border border-[var(--brand-line)] bg-white text-[var(--brand-ink)]"
            }`}
          >
            {c === "All" ? t("সব", "All") : categoryLabel(c)}
          </button>
        ))}
      </nav>

      {avoidAllergy && (
        <p className="mt-3 text-sm">
          <span className="rounded-full bg-[var(--brand-soft)] px-3 py-1.5 font-semibold capitalize text-[var(--brand-ink)]">
            {t("অ্যালার্জি এড়াচ্ছেন", "Avoiding")}: {avoidAllergy}
          </span>{" "}
          <button type="button" onClick={() => setAvoidAllergy("")} className="font-semibold text-[var(--brand)] underline">
            {t("সব দেখান", "Show all")}
          </button>
        </p>
      )}

      <section aria-label="Menu" className="mt-2 grid items-stretch gap-x-8 md:grid-cols-2 xl:grid-cols-3">
        {menu.length === 0 && (
          <div className="py-6 md:col-span-2 xl:col-span-3">
            <EmptyState
              title={search ? t(`“${search}” পাওয়া যায়নি`, `Nothing found for “${search}”`) : t("এই ধরনে এখনো খাবার নেই", "No dishes in this category yet")}
              hint={t("অন্য নামে খুঁজুন, অথবা সব খাবার দেখুন।", "Try another name, or see the full menu.")}
              action={(
                <button type="button" onClick={() => { setSearch(""); setCategory("All"); setAvoidAllergy(""); }}
                  className="min-h-11 rounded-lg bg-[var(--brand)] px-5 font-bold text-[var(--on-accent)]">
                  {t("সব খাবার দেখুন", "See full menu")}
                </button>
              )}
            />
          </div>
        )}
        {menu.map((m) => {
          const qty = qtyOf(m.id);
          const hasModifiers = m.variants.length > 0 || m.addons.length > 0;
          return (
            <article key={m.id} className={`flex items-start gap-3.5 border-b border-[var(--brand-line)] py-4 sm:gap-4 ${m.available ? "" : "opacity-45"}`}>
              {m.imageUrl && (
                <img src={m.imageUrl} alt={m.name} loading="lazy" onError={(e) => { e.currentTarget.style.display = "none"; }}
                  className="h-[72px] w-[72px] shrink-0 rounded-xl object-cover sm:h-24 sm:w-24" />
              )}
              <div className="flex min-w-0 flex-1 flex-col">
                <h2 className="font-serif-display text-lg font-bold leading-snug text-[var(--brand-ink)]">{m.name}</h2>
                <p className="mt-0.5 text-sm text-[var(--dim)]">{m.description}</p>
                <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-[var(--dim)]">
                  <span className="inline-flex items-center gap-1"><Star size={12} aria-hidden /> {m.rating.toFixed(1)}</span>
                  <span className="inline-flex items-center gap-1"><Clock size={12} aria-hidden /> {m.prepMinutes} min</span>
                  <span>{categoryLabel(m.category)}</span>
                  {m.spiceLevel !== "none" && (
                    <span className="rounded-full bg-[var(--brand-soft)] px-2 py-0.5 font-semibold capitalize text-[var(--brand-ink)]">
                      {m.spiceLevel === "hot" ? t("ঝাল বেশি", "Hot") : m.spiceLevel === "medium" ? t("ঝাল মাঝারি", "Medium spice") : t("ঝাল কম", "Mild")}
                    </span>
                  )}
                  {m.allergyTags && <span>Contains: {m.allergyTags}</span>}
                  {hasModifiers && <span className="font-semibold text-[var(--brand)]">{t("Size / add-on আছে", "Size / add-ons")}</span>}
                  {!m.available && <span className="font-semibold">{t("এখন নেই", "Unavailable")}</span>}
                </p>
                <div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 pt-2.5">
                <p className="text-lg font-bold text-[var(--brand-ink)]">{money(m.price)}</p>
                {qty === 0 || hasModifiers ? (
                  <button
                    type="button"
                    disabled={!m.available}
                    aria-label={`Add ${m.name}`}
                    onClick={() => (hasModifiers ? setModifierItem(m) : addLine(m, "", []))}
                    className="ml-auto min-h-11 rounded-lg bg-[var(--brand)] px-5 py-2.5 text-base font-bold text-[var(--on-accent)] disabled:opacity-40"
                  >
                    {L.add}{qty > 0 ? ` (${qty})` : ""}
                  </button>
                ) : (
                  <div className="ml-auto flex items-center gap-1.5">
                    <button type="button" aria-label={`Remove one ${m.name}`} onClick={() => changePlainQty(m, -1)} className="flex h-11 w-11 items-center justify-center rounded-lg border border-[var(--brand-line)] bg-white"><Minus size={15} aria-hidden /></button>
                    <span aria-label={`${m.name} quantity`} className="w-7 text-center font-semibold">{qty}</span>
                    <button type="button" aria-label={`Add one more ${m.name}`} onClick={() => changePlainQty(m, 1)} className="flex h-11 w-11 items-center justify-center rounded-lg bg-[var(--brand)] text-[var(--on-accent)]"><Plus size={15} aria-hidden /></button>
                  </div>
                )}
                {m.available && (
                  <button type="button" aria-label={`Customize ${m.name} — size, add-on, extra requirement`}
                    onClick={() => setModifierItem(m)}
                    className="min-h-11 px-1 text-sm font-semibold text-[var(--brand)] underline underline-offset-2">
                    {t("কাস্টমাইজ ✎", "Customize ✎")}
                  </button>
                )}
                </div>
              </div>
            </article>
          );
        })}
      </section>

      <section id="customer-orders" aria-label={t("আপনার অর্ডার", "Your orders")} className="mt-10 scroll-mt-24">
        <h2 className="font-serif-display text-2xl font-bold text-[var(--brand-ink)]">{parcel ? t("আপনার parcel অর্ডার", "Your parcel orders") : `${t("আপনার অর্ডার", "Your orders")} · ${tableName(tableNo, data.brand.floorMode)}${data.brand.floorMode === "multi" ? ` · ${floorName(tableNo, data.brand.floors)}` : ""}`}</h2>
        {myOrders.length === 0 && (
          <p className="mt-2 text-sm text-[var(--dim)]">{t("এখনো অর্ডার হয়নি — উপরে থেকে খাবার যোগ করুন, তারপর অর্ডার বাটনে চাপ দিন।", "Nothing ordered yet — add a dish above, then tap the order button.")}</p>
        )}
        <div className="mt-3 space-y-3">
          {myOrders.map((o) => <OrderStatusCard key={o.id} order={o} />)}
        </div>
        {waitingVisible && (
          <section id="waiting-section" aria-label={t("অপেক্ষার সময়", "While you wait")}
            className="mt-5 scroll-mt-24 rounded-2xl border-2 border-[var(--brand)] bg-[var(--brand-soft)] p-4">
            <h3 className="font-serif-display text-xl font-bold text-[var(--brand-ink)]">
              {activeOrder
                ? t("অর্ডার তৈরি হচ্ছে — অপেক্ষার ফাঁকে খেলুন / পড়ুন", "Your food is on its way — play or read while you wait")
                : t("অপেক্ষার ফাঁকে খেলুন / পড়ুন", "Play or read while you wait")}
            </h3>
            {activeOrder && (
              <p className="mt-1 text-sm font-medium text-[var(--brand-ink)]">
                {activeOrder.orderCode} · {activeOrder.status === "ready"
                  ? t("খাবার তৈরি — টেবিলে আসছে!", "Ready — coming to your table!")
                  : activeOrder.status === "cooking"
                    ? t("রান্না চলছে", "Cooking now")
                    : t("কিচেন অর্ডার পেয়েছে", "Kitchen received your order")}
              </p>
            )}
            <div className="mt-3 grid grid-cols-2 gap-2.5">
              {data.brand.gamesEnabled && (
                <button type="button" aria-pressed={waitOpen === "games"}
                  onClick={() => setWaitOpen(waitOpen === "games" ? null : "games")}
                  className={`flex min-h-[72px] flex-col items-center justify-center gap-1 rounded-xl px-3 py-3 text-base font-bold ${
                    waitOpen === "games" ? "bg-[var(--brand)] text-[var(--on-accent)]" : "bg-white text-[var(--brand-ink)]"}`}>
                  <Gamepad2 size={26} aria-hidden />
                  {t("গেম খেলুন", "Play while you wait")}
                  <span className="text-xs font-medium opacity-80">Ludo · {t("দাবা", "Chess")} · Tic-Tac-Toe</span>
                </button>
              )}
              {data.brand.readingEnabled && (
                <button type="button" aria-pressed={waitOpen === "reading"}
                  onClick={() => setWaitOpen(waitOpen === "reading" ? null : "reading")}
                  className={`flex min-h-[72px] flex-col items-center justify-center gap-1 rounded-xl px-3 py-3 text-base font-bold ${
                    waitOpen === "reading" ? "bg-[var(--brand)] text-[var(--on-accent)]" : "bg-white text-[var(--brand-ink)]"}`}>
                  <BookOpen size={26} aria-hidden />
                  {t("বই পড়ুন", "Read while you wait")}
                  <span className="text-xs font-medium opacity-80">{t("ছোট গল্প ও বই", "Short stories & books")}</span>
                </button>
              )}
            </div>
            {waitOpen === "reading" && data.brand.readingEnabled && <ReadingCorner />}
            {waitOpen === "games" && (
              <GamesSection
                restaurantId={restaurantId}
                tableNo={tableNo}
                crossTable={data.tenant.features.crossTable}
                onDismiss={() => setWaitOpen(null)}
              />
            )}
          </section>
        )}
        {!parcel && (
          <WaiterHelp restaurantId={restaurantId} tableNo={tableNo}
            floorMode={data.brand.floorMode} floors={data.brand.floors}
            call={data.waiterCall} cartCount={cartCount} onNotice={setNotice} />
        )}
      </section>

      <section aria-label="Bill" className="mt-10">
        <h2 className="font-serif-display flex items-center gap-2 text-2xl font-bold text-[var(--brand-ink)]">
          <Receipt size={22} aria-hidden /> {parcel ? t("Parcel বিল", "Parcel bill") : `${t("বিল", "Bill")} · ${tableName(tableNo, data.brand.floorMode)}${data.brand.floorMode === "multi" ? ` · ${floorName(tableNo, data.brand.floors)}` : ""}`}
        </h2>
        {unpaid.length > 0 ? (
          <BillPanel
            restaurantId={restaurantId}
            brandName={data.brand.restaurantName}
            logoUrl={data.brand.logoUrl}
            orders={unpaid}
            vatRate={data.billing.vatRate}
            serviceRate={data.billing.serviceRate}
            tableNo={parcel ? 0 : tableNo}
            customerPhone={parcel ? parcelPhone.trim() : ""}
            allowDiscount={false}
            payment={data.payment}
            portposInPlan={data.tenant.features.portpos}
            plan={data.tenant.plan}
            onReceipt={onReceipt}
            onNotice={setNotice}
            showRequestBill
            offers={data.offers}
            charity={{ enabled: data.brand.charityEnabled, fundName: data.brand.charityFundName, message: data.brand.charityMessage }}
            shares={data.shares}
            billRequested={unpaid.some((o) => o.billRequested)}
          />
        ) : (
          <div className="mt-3 rounded-xl border border-[var(--brand-line)] bg-white p-4 text-sm text-[var(--dim)]">
            {t("চলতি বিল নেই।", "No running bill.")} {data.lastBill && (
              <>{t("শেষ পেমেন্ট", "Last payment")}: {data.lastBill.invoiceNo} · {money(data.lastBill.total)} · {data.lastBill.method}.{" "}
                <button type="button" onClick={() => onReceipt(data.lastBill!)} className="font-semibold text-[var(--brand)] underline">
                  {t("রসিদ দেখুন", "View receipt")}
                </button>
              </>
            )}
          </div>
        )}
      </section>

      {data.brand.reviewsEnabled && (data.lastBill || myOrders.some((o) => o.status === "served")) && (
        <ReviewWidget restaurantId={restaurantId} tableNo={parcel ? 0 : tableNo} />
      )}
      {(activeOrder || data.lastBill) && (
        <button type="button" onClick={() => setSuggestOpen(true)}
          className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-[var(--brand)] bg-white px-4 py-3 font-semibold text-[var(--brand-ink)]">
          <Lightbulb size={19} aria-hidden />
          {t("কিছু বদলালে ভালো হতো? নাম ছাড়াই পরামর্শ দিন", "Something could be better? Suggest anonymously")}
        </button>
      )}
      <SuggestionSheet restaurantId={restaurantId} tableNo={parcel ? 0 : tableNo}
        restaurantName={data.brand.restaurantName}
        open={suggestOpen} onClose={() => setSuggestOpen(false)} />

      <MoreSheet open={moreOpen} onClose={() => setMoreOpen(false)} title={t("আরো অপশন", "More options")}>
        <div className="space-y-1">
          {data.offers.filter((o) => o.active).length > 0 && (
            <div className="rounded-xl border border-dashed border-[var(--brand)] bg-[var(--brand-soft)] p-3.5">
              <h3 className="flex items-center gap-2 text-sm font-bold text-[var(--brand-ink)]">
                <Gift size={16} aria-hidden /> {t("আজকের অফার", "Today's offers")}
              </h3>
              <ul className="mt-1 space-y-0.5 text-sm text-[var(--dim)]">
                {data.offers.filter((o) => o.active).map((o) => (
                  <li key={o.id}>{o.title}{o.code && !o.autoApply ? t(` · বিলের সময় code ${o.code} ব্যবহার করুন`, ` · use code ${o.code} at bill`) : ""}</li>
                ))}
              </ul>
            </div>
          )}
          {data.brand.gamesEnabled && (
            <MoreItem icon={<Gamepad2 size={21} aria-hidden />}
              label={t("গেম খেলুন", "Play games")}
              hint="Ludo · দাবা/Chess · Tic-Tac-Toe · Memory · Quiz"
              onClick={() => { setMoreOpen(false); setWaitOpen("games"); window.setTimeout(() => document.getElementById("waiting-section")?.scrollIntoView({ behavior: "smooth", block: "start" }), 80); }} />
          )}
          {data.brand.readingEnabled && (
            <MoreItem icon={<BookOpen size={21} aria-hidden />}
              label={t("বই পড়ুন", "Reading corner")}
              hint={t("ছোট গল্প ও বই", "Short stories & books")}
              onClick={() => { setMoreOpen(false); setWaitOpen("reading"); window.setTimeout(() => document.getElementById("waiting-section")?.scrollIntoView({ behavior: "smooth", block: "start" }), 80); }} />
          )}
          <MoreItem icon={<Lightbulb size={21} aria-hidden />}
            label={t("পরামর্শ দিন (নাম ছাড়াই)", "Give a suggestion (anonymous)")}
            hint={t("রেস্টুরেন্ট বা এই ভাই site — login লাগবে না", "For the restaurant or the Ei Bhai site — no login")}
            onClick={() => { setMoreOpen(false); setSuggestOpen(true); }} />
          <MoreItem icon={<UtensilsCrossed size={21} aria-hidden />}
            label={t("রেস্টুরেন্টের তথ্য ও খোলার সময়", "Restaurant info & hours")}
            onClick={() => { setMoreOpen(false); onProfile(); }} />
          {data.brand.charityEnabled && (
            <div className="flex items-start gap-3 rounded-xl px-3 py-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--brand-soft)] text-[var(--brand-ink)]">
                <HeartHandshake size={21} aria-hidden />
              </span>
              <span>
                <span className="block text-base font-semibold text-[var(--brand-ink)]">{data.brand.charityFundName}</span>
                <span className="block text-sm text-[var(--dim)]">{data.brand.charityMessage}</span>
                <span className="block text-sm text-[var(--dim)]">{t("বিল দেওয়ার সময় চাইলে অনুদান যোগ করতে পারবেন।", "You can add a donation when you pay the bill, if you wish.")}</span>
              </span>
            </div>
          )}
          <div className="border-t border-[var(--brand-line)] pt-3">
            <p className="px-3 text-sm font-semibold text-[var(--brand-ink)]">{t("অ্যালার্জি এড়ান", "Avoid allergy")}</p>
            <div className="mt-2 flex flex-wrap gap-1.5 px-3 pb-2">
              {["", "nuts", "dairy", "gluten", "seafood", "egg"].map((a) => (
                <button key={a || "none"} type="button" aria-pressed={avoidAllergy === a}
                  onClick={() => setAvoidAllergy(a)}
                  className={`min-h-11 rounded-full px-3.5 font-medium capitalize ${avoidAllergy === a ? "bg-[var(--brand)] text-[var(--on-accent)]" : "border border-[var(--brand-line)] bg-white text-[var(--brand-ink)]"}`}>
                  {a || t("সব দেখান", "Show all")}
                </button>
              ))}
            </div>
          </div>
          <div className="border-t border-[var(--brand-line)] pt-2">
            <MoreItem icon={<Home size={21} aria-hidden />}
              label={t("এই ভাই হোম", "এই ভাই home")}
              onClick={() => { setMoreOpen(false); onGoHome(); }} />
          </div>
        </div>
      </MoreSheet>

      {modifierItem && (
        <ModifierSheet
          item={modifierItem}
          onClose={() => setModifierItem(null)}
          onAdd={(variant, addons, requirement) => { addLine(modifierItem, variant, addons, requirement); setModifierItem(null); }}
        />
      )}
      {undoCart && (
        <div className="fixed inset-x-0 bottom-0 z-40 pb-safe" role="status">
          <div className="mx-auto max-w-3xl px-4 pb-3">
            <div className="flex items-center justify-between gap-3 rounded-xl bg-[var(--brand-ink)] px-4 py-3 text-[#eef3ef] shadow-lg">
              <span className="text-sm font-medium">{t("কার্ট থেকে বাদ গেছে", "Removed from cart")}</span>
              <span className="flex gap-2">
                <button type="button" onClick={() => { setCart(undoCart); setUndoCart(null); }}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-white px-4 font-bold text-[var(--brand-ink)]">
                  <RotateCcw size={16} aria-hidden /> {t("ফিরিয়ে আনুন", "Undo")}
                </button>
                <button type="button" aria-label={t("বন্ধ করুন", "Dismiss")} onClick={() => setUndoCart(null)}
                  className="flex min-h-11 min-w-11 items-center justify-center rounded-lg bg-white/15 text-white">
                  <X size={17} aria-hidden />
                </button>
              </span>
            </div>
          </div>
        </div>
      )}
      {cartCount > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-40 pb-safe">
          <div className="mx-auto max-w-3xl px-4 pb-3">
            {cartOpen && (
              <div className="mb-2 max-h-[68dvh] overflow-y-auto rounded-2xl border border-[var(--brand-line)] bg-white p-4 shadow-xl">
                <h2 className="font-serif-display text-lg font-bold text-[var(--brand-ink)]">{parcel ? t("আপনার parcel কার্ট", "Your parcel cart") : `${t("আপনার কার্ট", "Your cart")} · ${tableName(tableNo, data.brand.floorMode)}`}</h2>
                <ul className="mt-2 space-y-3 text-base">
                  {cartItems.map(({ item, qty, variant, addons, requirement, unitPrice, key }) => (
                    <li key={key} className="flex items-center justify-between gap-2">
                      <span className="min-w-0 flex-1">{item.name}{variant ? ` (${variant})` : ""}{addons.length ? ` + ${addons.join(", ")}` : ""}{requirement ? <span className="block text-xs font-semibold text-[var(--brand-ink)]">✎ {requirement}</span> : null}
                        <span className="block font-medium">{money(qty * unitPrice)}</span>
                      </span>
                      <span className="flex shrink-0 items-center gap-1">
                        <button type="button" aria-label={t(`${item.name} একটা কমান`, `Remove one ${item.name}`)}
                          onClick={() => {
                            setUndoCart(cart);
                            setCart((c) => c.map((l) => (`${l.menuItemId}|${l.variant}|${l.addons.join("+")}|${l.requirement}` === key ? { ...l, qty: l.qty - 1 } : l)).filter((l) => l.qty > 0));
                          }}
                          className="flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-[var(--brand-line)] bg-white"><Minus size={16} aria-hidden /></button>
                        <span className="w-7 text-center text-base font-bold" aria-label={t("পরিমাণ", "Quantity")}>{qty}</span>
                        <button type="button" aria-label={t(`${item.name} আরেকটা যোগ করুন`, `Add one more ${item.name}`)}
                          onClick={() => setCart((c) => c.map((l) => (`${l.menuItemId}|${l.variant}|${l.addons.join("+")}|${l.requirement}` === key ? { ...l, qty: l.qty + 1 } : l)))}
                          className="flex min-h-11 min-w-11 items-center justify-center rounded-lg bg-[var(--brand)] text-[var(--on-accent)]"><Plus size={16} aria-hidden /></button>
                      </span>
                    </li>
                  ))}
                  {parcel && data.billing.parcelFee > 0 && (
                    <li className="flex justify-between">
                      <span>{t("Parcel / packaging fee", "Parcel / packaging fee")}</span>
                      <span className="font-medium">{money(data.billing.parcelFee)}</span>
                    </li>
                  )}
                </ul>
                <label htmlFor="note" className="mt-3 block text-sm font-medium">{t("কিচেনের জন্য নোট (ইচ্ছা হলে)", "Note for the kitchen (optional)")}</label>
                <input
                  id="note"
                  aria-label="Note for the kitchen" {...FIELDS.placeOrder.note}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={t("যেমন: ঝাল কম, পেঁয়াজ ছাড়া", "e.g. less spicy, no onion")}
                  className="mt-1 w-full rounded-lg border border-[var(--brand-line)] px-3 py-2.5"
                />
              </div>
            )}
            <div className="flex items-stretch gap-2 rounded-2xl bg-[var(--brand-ink)] p-2 shadow-xl">
              <button
                type="button"
                onClick={() => setCartOpen((o) => !o)}
                aria-expanded={cartOpen}
                aria-label={`${cartCount} ${L.items}, ${money(cartTotal + (parcel ? data.billing.parcelFee : 0))} — ${cartOpen ? L.hide : L.viewCart}`}
                className="min-w-0 flex-1 rounded-xl px-3 py-2 text-left text-[#eef3ef]"
              >
                <span className="block truncate text-lg font-bold leading-tight">
                  {cartCount} {L.items} · {money(cartTotal + (parcel ? data.billing.parcelFee : 0))}
                </span>
                <span className="block text-sm font-medium opacity-85">{cartOpen ? L.hide : L.viewCart} {cartOpen ? "▾" : "▴"}</span>
              </button>
              <button
                type="button"
                disabled={place.isPending}
                onClick={() => {
                  if (parcel && !parcelName.trim()) {
                    setNotice(t("Parcel অর্ডারের জন্য আপনার নাম দিন (উপরে Parcel অংশে)।", "Please give your name for the parcel order (in the Parcel section above)."));
                    window.scrollTo({ top: 0, behavior: "smooth" });
                    return;
                  }
                  if (parcel && parcelPhone.trim().length < 6) {
                    setNotice(t("Parcel pickup-এর জন্য ফোন নম্বর দিন (উপরে Parcel অংশে)।", "Please give a phone number for parcel pickup (in the Parcel section above)."));
                    window.scrollTo({ top: 0, behavior: "smooth" });
                    return;
                  }
                  place.mutate();
                }}
                className="min-h-14 shrink-0 rounded-xl bg-[var(--brand)] px-4 py-3 text-base font-bold text-[var(--on-accent)] ring-1 ring-white/40 disabled:opacity-50 sm:px-6 sm:text-lg"
              >
                {place.isPending ? t("অর্ডার হচ্ছে…", "Placing…") : parcel ? L.parcelPlace : L.place}
              </button>
            </div>
          </div>
        </div>
      )}
      <footer className="mt-12 border-t border-[var(--brand-line)] pb-24 pt-5 text-center text-sm text-[var(--dim)]">
        <span className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 leading-relaxed">
          <img src={eivhaiIcon} alt="" width={22} height={22} className="h-[22px] w-[22px] rounded bg-white object-contain" />
          <span className="whitespace-nowrap">Powered by <strong className="text-[var(--brand-ink)]">এই ভাই</strong></span>
          <span className="whitespace-nowrap">· eivhai.com</span>
        </span>
        <span className="mt-1 block text-xs leading-relaxed">
          <DeveloperLine />
        </span>
      </footer>
    </main>
  );
}

/* Call waiter / Need help: always-reachable floating button on customer
   mobile + reason sheet. Manager screen alarms; 60s cooldown, then an
   urgent re-call is allowed. */
function WaiterHelp({
  restaurantId, tableNo, floorMode, floors, call, cartCount, onNotice,
}: {
  restaurantId: number;
  tableNo: number;
  floorMode: FloorMode;
  floors: Array<{ floor: number; label: string; tables: number }>;
  call: CustomerState["waiterCall"];
  cartCount: number;
  onNotice: (s: string) => void;
}) {
  const queryClient = useQueryClient();
  const { lang, t } = useLang();
  const tableToken = useTableToken();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<"" | "water" | "bill" | "problem" | "other">("");
  const [note, setNote] = useState("");
  const now = useNowTick(!!call);
  const lastCallMs = call ? new Date(call.lastCallAt).getTime() : 0;
  const cooldownLeft = call ? Math.max(0, Math.ceil((lastCallMs + 60_000 - now) / 1000)) : 0;
  const canRecall = !!call && cooldownLeft === 0;
  const send = useMutation({
    mutationFn: () => api.callWaiter({ restaurantId, tableNo, reason, note: note.trim(), tableToken }),
    onSuccess: (r) => {
      setOpen(false); setNote("");
      onNotice(r.cooldownSeconds > 0 && r.callCount === (call?.callCount ?? 0)
        ? t(`ওয়েটারকে ইতিমধ্যে ডাকা হয়েছে — আবার ডাকতে ${r.cooldownSeconds} সেকেন্ড অপেক্ষা করুন।`,
            `The waiter is already called — wait ${r.cooldownSeconds} seconds to call again.`)
        : call
          ? t("আবার ডাকা হয়েছে — ম্যানেজারের স্ক্রিনে জরুরি অ্যালার্ম গেছে।",
              "Called again — an urgent alarm went to the manager screen.")
          : t("ওয়েটার ডাকা হয়েছে — ম্যানেজারের স্ক্রিনে অ্যালার্ম বাজছে, তিনি আসছেন।",
              "Waiter called — the alarm is ringing on the manager screen, they are coming."));
    },
    onError: (e) => onNotice(e instanceof Error ? e.message : t("ওয়েটার ডাকা যায়নি — আবার চেষ্টা করুন।", "Could not call the waiter — please try again.")),
    onSettled: () => queryClient.invalidateQueries(),
  });
  const statusText = !call
    ? t("ওয়েটার ডাকুন", "Call waiter")
    : call.status === "acknowledged"
      ? t("ওয়েটার আসছেন ✓", "Waiter is coming ✓")
      : `${t("ডাকা হয়েছে", "Called")} · ${elapsedLabel(call.createdAt, now)}`;
  return (
    <>
      <button type="button" aria-label="Call waiter — need help"
        onClick={() => setOpen(true)}
        className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-lg border-2 border-[var(--brand)] bg-white py-3 font-bold text-[var(--brand-ink)]">
        {call ? <BellRing size={18} aria-hidden /> : <Bell size={18} aria-hidden />}
        {call ? `${statusText} — ${waiterReasonLabel(call.reason, lang)}` : t("ওয়েটার ডাকুন · সাহায্য লাগবে", "Call waiter · Need help")}
      </button>
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 pb-safe">
        <div className={`mx-auto flex max-w-3xl justify-end px-4 lg:max-w-6xl ${cartCount > 0 ? "pb-28" : "pb-5"}`}>
          <button type="button" aria-label="Call waiter — need help (floating button)"
            onClick={() => setOpen(true)}
            className={`pointer-events-auto flex min-h-12 items-center gap-2 rounded-full px-4 py-3 text-sm font-bold shadow-lg sm:min-h-14 sm:px-5 sm:text-base ${
              call && call.status === "waiting"
                ? "bg-[var(--brand-ink)] text-[#eef3ef] motion-safe:animate-pulse"
                : "bg-[var(--brand)] text-[var(--on-accent)]"
            }`}>
            {call ? <BellRing size={20} aria-hidden /> : <Bell size={20} aria-hidden />}
            {statusText}
          </button>
        </div>
      </div>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 sm:items-center" role="dialog" aria-modal="true" aria-label="Call waiter">
          <div className="max-h-[88dvh] w-full max-w-md overflow-y-auto rounded-t-2xl bg-white p-5 pb-safe sm:rounded-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-serif-display text-xl font-bold text-[var(--brand-ink)]">{t("ওয়েটার ডাকুন", "Call waiter")}</h2>
                <p className="text-sm text-[var(--dim)]">{tableName(tableNo, floorMode)}{floorMode === "multi" ? ` · ${floorName(tableNo, floors)}` : ""} · {t("ম্যানেজারের স্ক্রিনে সঙ্গে সঙ্গে অ্যালার্ম যাবে।", "An alarm goes to the manager screen right away.")}</p>
              </div>
              <button type="button" aria-label="Close call waiter" onClick={() => setOpen(false)}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-[var(--brand-line)]">
                <X size={18} aria-hidden />
              </button>
            </div>
            {call && (
              <p role="status" className="mt-3 rounded-lg bg-[var(--brand-soft)] px-3.5 py-2.5 text-sm font-semibold text-[var(--brand-ink)]">
                {call.status === "acknowledged"
                  ? `✓ ${t("ওয়েটার আসছেন", "Waiter is coming")} — ${waiterReasonLabel(call.reason, lang)}${call.note ? ` · ${call.note}` : ""}`
                  : `${t("ডাকা হয়েছে", "Called")} ${elapsedLabel(call.createdAt, now)} ${t("আগে", "ago")} — ${waiterReasonLabel(call.reason, lang)}${call.callCount > 1 ? ` · ${call.callCount} ${t("বার ডাকা হয়েছে", "calls")}` : ""}`}
              </p>
            )}
            <fieldset className="mt-4">
              <legend className="text-sm font-bold text-[var(--brand-ink)]">{t("কী লাগবে? (ঐচ্ছিক)", "What do you need? (optional)")}</legend>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {WAITER_REASONS.map((r) => (
                  <button key={r.value} type="button" aria-pressed={reason === r.value}
                    aria-label={`${t("কারণ", "Reason")}: ${r[lang]}`}
                    onClick={() => setReason(reason === r.value ? "" : r.value)}
                    className={`min-h-12 rounded-xl px-3 py-3 font-semibold ${reason === r.value ? "bg-[var(--brand)] text-[var(--on-accent)]" : "border border-[var(--brand-line)] bg-white text-[var(--brand-ink)]"}`}>
                    {r[lang]}
                  </button>
                ))}
              </div>
            </fieldset>
            <label htmlFor="waiter-note" className="mt-3 block text-sm font-medium">{t("আর কিছু লিখতে চাইলে (ঐচ্ছিক)", "Anything else to add (optional)")}</label>
            <input id="waiter-note" aria-label="Note for the waiter" {...FIELDS.callWaiter.note}
              value={note} onChange={(e) => setNote(e.target.value)}
              placeholder={t("যেমন: ঠান্ডা পানি, বাচ্চার জন্য চেয়ার", "e.g. cold water, a chair for the baby")}
              className="mt-1 w-full rounded-lg border border-[var(--brand-line)] px-3 py-2.5" />
            <button type="button" disabled={send.isPending || (!!call && !canRecall)}
              onClick={() => send.mutate()}
              className="mt-4 flex min-h-14 w-full items-center justify-center gap-2 rounded-xl bg-[var(--brand)] py-3.5 text-lg font-bold text-[var(--on-accent)] disabled:opacity-50">
              <BellRing size={20} aria-hidden />
              {send.isPending
                ? t("ডাকা হচ্ছে…", "Calling…")
                : !call
                  ? t("এখনই ওয়েটার ডাকুন", "Call the waiter now")
                  : canRecall
                    ? t("আবার ডাকুন (জরুরি)", "Call again (urgent)")
                    : t(`আবার ডাকতে ${cooldownLeft} সেকেন্ড অপেক্ষা করুন`, `Wait ${cooldownLeft} seconds to call again`)}
            </button>
            <p className="mt-2 text-center text-xs text-[var(--dim)]">
              {t("ভুল করে বারবার চাপ পড়লে সমস্যা নেই — ১ মিনিটের মধ্যে একবারই অ্যালার্ম যাবে, তারপর জরুরি হলে আবার ডাকা যাবে।",
                 "No problem if you tap twice by mistake — only one alarm goes in a minute, then you can call again if urgent.")}
            </p>
          </div>
        </div>
      )}
    </>
  );
}

function ModifierSheet({
  item, onClose, onAdd,
}: {
  item: MenuItem;
  onClose: () => void;
  onAdd: (variant: string, addons: string[], requirement: string) => void;
}) {
  const { t } = useLang();
  const [variant, setVariant] = useState(item.variants[0]?.name ?? "");
  const [addons, setAddons] = useState<string[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [extraText, setExtraText] = useState("");
  const total = item.price
    + (item.variants.find((v) => v.name === variant)?.priceDelta ?? 0)
    + addons.reduce((sum, a) => sum + (item.addons.find((x) => x.name === a)?.price ?? 0), 0);
  const requirementChips = item.category === "Drinks" || item.category === "Coffee"
    ? [t("বরফ কম", "Less ice"), t("বরফ ছাড়া", "No ice"), t("বেশি ঠান্ডা", "Extra cold"),
       t("চিনি কম", "Less sugar"), t("চিনি ছাড়া", "No sugar"), t("চিনি বেশি", "More sugar")]
    : [t("ঝাল কম", "Less spicy"), t("ঝাল বেশি", "More spicy"), t("ঝাল ছাড়া", "No spice"),
       "Extra sauce", t("Sauce কম", "Less sauce"), t("লবণ কম", "Less salt"),
       t("পেঁয়াজ ছাড়া", "No onion"), t("তেল কম", "Less oil")];
  const requirement = [...picked, extraText.trim()].filter(Boolean).join(", ").slice(0, 120);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 sm:items-center" role="dialog" aria-modal="true" aria-label={`Choose options for ${item.name}`}>
      <div className="max-h-[88dvh] w-full max-w-md overflow-y-auto rounded-t-2xl bg-white p-5 pb-safe sm:rounded-2xl">
        {item.imageUrl && (
          <img src={item.imageUrl} alt={item.name} onError={(e) => { e.currentTarget.style.display = "none"; }} className="mb-4 h-44 w-full rounded-xl object-cover" />
        )}
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-serif-display text-xl font-bold text-[var(--brand-ink)]">{item.name}</h2>
            <p className="text-sm text-[var(--dim)]">{item.description}</p>
            <p className="mt-0.5 text-sm font-semibold text-[var(--brand-ink)]">{money(item.price)}</p>
          </div>
          <button type="button" aria-label="Close options" onClick={onClose} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-[var(--brand-line)]">
            <X size={18} aria-hidden />
          </button>
        </div>
        {item.variants.length > 0 && (
          <fieldset className="mt-4">
            <legend className="text-sm font-bold text-[var(--brand-ink)]">{t("Size বেছে নিন", "Choose a size")}</legend>
            <div className="mt-2 space-y-2">
              {item.variants.map((v) => (
                <label key={v.name} className={`flex min-h-11 cursor-pointer items-center justify-between rounded-lg border px-3.5 py-2.5 ${variant === v.name ? "border-[var(--brand)] bg-[var(--brand-soft)]" : "border-[var(--brand-line)]"}`}>
                  <span className="flex items-center gap-2 font-medium">
                    <input type="radio" name="variant" checked={variant === v.name} onChange={() => setVariant(v.name)} className="h-5 w-5 accent-[var(--brand)]" />
                    {v.name}
                  </span>
                  <span className="text-sm font-semibold">{v.priceDelta === 0 ? money(item.price) : `${v.priceDelta > 0 ? "+" : "−"}${money(Math.abs(v.priceDelta))}`}</span>
                </label>
              ))}
            </div>
          </fieldset>
        )}
        {item.addons.length > 0 && (
          <fieldset className="mt-4">
            <legend className="text-sm font-bold text-[var(--brand-ink)]">{t("Add-on (ঐচ্ছিক)", "Add-ons (optional)")}</legend>
            <div className="mt-2 space-y-2">
              {item.addons.map((a) => {
                const checked = addons.includes(a.name);
                return (
                  <label key={a.name} className={`flex min-h-11 cursor-pointer items-center justify-between rounded-lg border px-3.5 py-2.5 ${checked ? "border-[var(--brand)] bg-[var(--brand-soft)]" : "border-[var(--brand-line)]"}`}>
                    <span className="flex items-center gap-2 font-medium">
                      <input type="checkbox" checked={checked} className="h-5 w-5 accent-[var(--brand)]"
                        onChange={() => setAddons((prev) => checked ? prev.filter((x) => x !== a.name) : [...prev, a.name])} />
                      {a.name}
                    </span>
                    <span className="text-sm font-semibold">+{money(a.price)}</span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        )}
        <fieldset className="mt-4">
          <legend className="text-sm font-bold text-[var(--brand-ink)]">{t("আপনার বিশেষ নির্দেশ (ঐচ্ছিক)", "Your special instruction (optional)")}</legend>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {requirementChips.map((chip) => {
              const active = picked.includes(chip);
              return (
                <button key={chip} type="button" aria-pressed={active}
                  aria-label={`Requirement: ${chip}`}
                  onClick={() => setPicked((prev) => active ? prev.filter((x) => x !== chip) : [...prev, chip])}
                  className={`min-h-11 rounded-full px-3.5 py-2 text-sm font-semibold ${active ? "bg-[var(--brand)] text-[var(--on-accent)]" : "border border-[var(--brand-line)] bg-white text-[var(--brand-ink)]"}`}>
                  {chip}
                </button>
              );
            })}
          </div>
          <label htmlFor="item-requirement" className="mt-3 block text-sm font-medium">{t("আর কিছু লিখতে চাইলে", "Anything else to add")}</label>
          <input id="item-requirement" aria-label={`Extra requirement for ${item.name}`}
            {...FIELDS.placeOrder.items.requirement}
            value={extraText} onChange={(e) => setExtraText(e.target.value)}
            placeholder={t("যেমন: ডিমটা বেশি ভাজা, sauce আলাদা দেবেন", "e.g. egg well done, sauce on the side")}
            className="mt-1 w-full rounded-lg border border-[var(--brand-line)] px-3 py-2.5" />
          {requirement && (
            <p className="mt-2 rounded-lg bg-[var(--brand-soft)] px-3 py-2 text-sm font-semibold text-[var(--brand-ink)]">
              ✎ {requirement}
            </p>
          )}
        </fieldset>
        <button type="button" onClick={() => onAdd(variant, addons, requirement)}
          className="mt-5 w-full rounded-xl bg-[var(--brand)] py-3.5 font-semibold text-[var(--on-accent)]">
          {t("কার্টে যোগ করুন", "Add to cart")} · {money(total)}
        </button>
      </div>
    </div>
  );
}

function OrderStatusCard({ order }: { order: Order }) {
  const { t } = useLang();
  const steps = ["placed", "cooking", "ready", "served"] as const;
  const idx = steps.indexOf(order.status as (typeof steps)[number]);
  const parcel = order.orderType === "parcel";
  const labels: Record<string, string> = parcel
    ? { placed: t("অর্ডার হয়েছে", "Placed"), cooking: t("তৈরি হচ্ছে", "Preparing"), ready: t("Pickup-এর জন্য তৈরি", "Ready for pickup"), served: t("নেওয়া হয়েছে", "Picked up") }
    : { placed: t("অর্ডার হয়েছে", "Placed"), cooking: t("রান্না চলছে", "Cooking"), ready: t("তৈরি", "Ready"), served: t("পরিবেশন হয়েছে", "Served") };
  return (
    <article className="rounded-xl border border-[var(--brand-line)] bg-white p-4">
      <div className="flex items-baseline justify-between">
        <h3 className="font-semibold text-[var(--brand-ink)]">
          {t("অর্ডার", "Order")} {order.orderCode}
          {parcel && (
            <span className="ml-2 rounded-full bg-[var(--brand)] px-2 py-0.5 text-xs font-bold uppercase tracking-wide text-[var(--on-accent)]">
              Parcel
            </span>
          )}
        </h3>
        <span className="text-sm text-[var(--dim)]">
          {fmtT(order.createdAt)}
          {order.paid ? ` · ${t("পরিশোধিত", "Paid")} (${order.paymentMethod})` : ""}
        </span>
      </div>
      <ul className="mt-1.5 text-sm text-[var(--dim)]">
        {order.items.map((i, k) => (
          <li key={k} className="flex justify-between"><span>{i.qty} × {i.name}{i.modifierLabel ? ` (${i.modifierLabel})` : ""}</span><span>{money(i.qty * i.price)}</span></li>
        ))}
      </ul>
      {parcel && (
        <p className="mt-1 text-sm text-[var(--dim)]">
          Pickup: {order.customerName}
          {order.pickupAt
            ? ` · ${fmtDT(order.pickupAt)}`
            : " · ASAP"}
          {order.parcelFee > 0 ? ` · packaging fee ${money(order.parcelFee)}` : ""}
        </p>
      )}
      {order.note && <p className="mt-1 text-sm italic text-[var(--dim)]">“{order.note}”</p>}
      {(order.status === "placed" || order.status === "cooking" || order.status === "ready") && (
        <PrepCountdown order={order} />
      )}
      <ol className="mt-3 flex" aria-label={`Order status: ${labels[order.status] ?? order.status}`}>
        {steps.map((s, i) => (
          <li key={s} className="flex-1">
            <div className={`h-1.5 rounded-full ${i <= idx ? "bg-[var(--brand)]" : "bg-[var(--brand-soft)]"}`} />
            <p className={`mt-1 text-center text-xs font-medium ${i <= idx ? "text-[var(--brand-ink)]" : "text-[var(--dim)]"}`}>
              {labels[s]}
            </p>
          </li>
        ))}
      </ol>
    </article>
  );
}


function PrepCountdown({ order }: { order: Order }) {
  const { t } = useLang();
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  if (order.status === "ready") {
    return (
      <p className="mt-3 rounded-lg bg-[var(--brand-soft)] px-3 py-2.5 text-center text-sm font-semibold text-[var(--brand-ink)]">
        {t("খাবার তৈরি — টেবিলে আসছে!", "Ready — your food is on its way to the table.")}
      </p>
    );
  }
  const totalMs = Math.max(1, order.prepMinutes + order.extraMinutes) * 60000;
  const elapsedMs = now - new Date(order.createdAt).getTime();
  const remainingMs = totalMs - elapsedMs;
  const over = remainingMs <= 0;
  const progress = Math.min(1, Math.max(0, elapsedMs / totalMs));
  const circumference = 2 * Math.PI * 26;
  const remainLabel = over
    ? t("আরেকটু সময়…", "A little longer…")
    : `${pad(Math.floor(remainingMs / 60000))}:${pad(Math.floor((remainingMs % 60000) / 1000))}`;
  return (
    <div className="mt-3 flex items-center gap-4 rounded-lg bg-[var(--brand-soft)] px-4 py-3">
      <div className="relative h-16 w-16 shrink-0" role="img" aria-label={over ? "Taking a little longer than estimated" : `About ${remainLabel} until ready`}>
        <svg viewBox="0 0 64 64" className="h-16 w-16 -rotate-90">
          <circle cx="32" cy="32" r="26" fill="none" stroke="var(--brand-line)" strokeWidth="6" />
          <circle
            cx="32" cy="32" r="26" fill="none"
            stroke="var(--brand)" strokeWidth="6" strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={circumference * (1 - progress)}
          />
        </svg>
        <span className="absolute inset-0 flex items-center justify-center text-xs font-bold text-[var(--brand-ink)]">
          {over ? "…" : remainLabel}
        </span>
      </div>
      <div className="text-sm">
        <p className="font-semibold text-[var(--brand-ink)]">
          {over
            ? t("আরেকটু সময় — কিচেন শেষ করছে।", "A little longer — the kitchen is finishing up.")
            : t(`প্রায় ${Math.max(1, Math.ceil(remainingMs / 60000))} মিনিটে তৈরি`, `Ready in about ${Math.max(1, Math.ceil(remainingMs / 60000))} min`)}
        </p>
        <p className="mt-0.5 text-[var(--dim)]">
          {t(`আনুমানিক সময় ${order.prepMinutes + order.extraMinutes} মিনিট`, `Estimated preparation time ${order.prepMinutes + order.extraMinutes} min`)}
          {order.status === "cooking" ? t(" · রান্না চলছে", " · now cooking") : t(" · কিচেন শুরু করার অপেক্ষায়", " · waiting for the kitchen to start")}
          {order.extraMinutes > 0 && (
            <span className="mt-1 block font-medium text-[var(--brand-ink)]">
              {t(`কিচেনের আরেকটু সময় লাগবে — নতুন আনুমানিক ${order.prepMinutes + order.extraMinutes} মিনিট। অপেক্ষার জন্য ধন্যবাদ।`,
                 `Kitchen needs a little more time — new estimate ${order.prepMinutes + order.extraMinutes} min. Thank you for waiting.`)}
            </span>
          )}
        </p>
      </div>
    </div>
  );
}

const GAME_WORDS = ["Biryani", "Cappuccino", "Burger", "Pizza", "Cheesecake", "Tehari"];

function MemoryGame({ onComplete }: { onComplete: (score: number) => void }) {
  const [deck, setDeck] = useState<string[]>(() => shuffledDeck());
  const [flipped, setFlipped] = useState<number[]>([]);
  const [matched, setMatched] = useState<Set<string>>(new Set());
  const [moves, setMoves] = useState(0);

  function shuffledDeck() {
    const cards = [...GAME_WORDS, ...GAME_WORDS];
    for (let i = cards.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [cards[i], cards[j]] = [cards[j]!, cards[i]!];
    }
    return cards;
  }
  const restart = () => {
    setDeck(shuffledDeck());
    setFlipped([]);
    setMatched(new Set());
    setMoves(0);
    setReported(false);
  };
  const flip = (idx: number) => {
    if (flipped.length === 2 || flipped.includes(idx) || matched.has(deck[idx]!)) return;
    const next = [...flipped, idx];
    setFlipped(next);
    if (next.length === 2) {
      setMoves((m) => m + 1);
      const [a, b] = next as [number, number];
      if (deck[a] === deck[b]) {
        setMatched((prev) => new Set(prev).add(deck[a]!));
        setFlipped([]);
      } else {
        setTimeout(() => setFlipped([]), 750);
      }
    }
  };
  const done = matched.size === GAME_WORDS.length;
  const [reported, setReported] = useState(false);
  useEffect(() => {
    if (done && !reported) {
      setReported(true);
      onComplete(Math.max(100, 1000 - moves * 40));
    }
  }, [done, reported, moves, onComplete]);

  return (
    <div>
      <p className="text-sm text-[var(--dim)]">
        Match the pairs. Score: {matched.size}/{GAME_WORDS.length} pairs · {moves} moves
        {done ? " — nicely done, score saved." : ""}
      </p>
      <div className="mt-3 grid grid-cols-4 gap-2" role="group" aria-label="Memory matching game">
        {deck.map((word, i) => {
          const faceUp = flipped.includes(i) || matched.has(word);
          return (
            <button
              key={i}
              type="button"
              aria-label={faceUp ? word : `Hidden card ${i + 1}`}
              aria-pressed={faceUp}
              onClick={() => flip(i)}
              className={`flex h-14 items-center justify-center rounded-lg px-1 text-center text-sm font-semibold ${
                matched.has(word)
                  ? "bg-[var(--brand)] text-[var(--on-accent)]"
                  : faceUp
                    ? "bg-[var(--brand-soft)] text-[var(--brand-ink)]"
                    : "bg-[var(--brand-ink)] text-[#a9c2b2]"
              }`}
            >
              {faceUp ? word : "?"}
            </button>
          );
        })}
      </div>
      <button type="button" onClick={restart} className="mt-3 rounded-lg border border-[var(--brand)] px-4 py-2 text-sm font-semibold text-[var(--brand-ink)]">
        Shuffle &amp; play again
      </button>
    </div>
  );
}


const QUIZ: Array<{ q: string; options: string[]; answer: number }> = [
  { q: "Which city is famous for tehari?", options: ["Old Dhaka", "Khulna", "Sylhet", "Rajshahi"], answer: 0 },
  { q: "Espresso + steamed milk + foam is a…", options: ["Latte", "Cappuccino", "Mocha", "Affogato"], answer: 1 },
  { q: "What gives fuchka its tangy water?", options: ["Vinegar", "Lemon only", "Tamarind", "Yoghurt"], answer: 2 },
  { q: "A margherita pizza is topped with…", options: ["Pepperoni", "Basil & mozzarella", "BBQ chicken", "Pineapple"], answer: 1 },
  { q: "Morog polao is traditionally served with…", options: ["Borhani", "Cold brew", "Soup", "Salad only"], answer: 0 },
];

/* ---------------- Reading corner (ebook) ----------------
   Public-domain short works/excerpts + original summaries for modern titles.
   No copyrighted book text is reproduced. */

type BookChapter = { title: string; pages: string[] };
type Book = {
  id: string;
  title: string;
  author: string;
  lang: "Bangla" | "English";
  rating: string;
  teaser: string;
  kind: "Public domain" | "Summary";
  chapters: BookChapter[];
};

const BOOKS: Book[] = [
  {
    id: "gitanjali",
    title: "গীতাঞ্জলি (Gitanjali)",
    author: "Rabindranath Tagore",
    lang: "Bangla",
    rating: "★ 4.6",
    teaser: "নোবেলজয়ী কবিতার সংকলন — প্রকৃতি, প্রেম আর আধ্যাত্মিকতায় ভরা ছোট ছোট গান, খাবারের অপেক্ষায় পড়ার জন্য একদম মানানসই।",
    kind: "Public domain",
    chapters: [
      {
        title: "আমার সোনার বাংলা",
        pages: [
          "আমার সোনার বাংলা, আমি তোমায় ভালোবাসি।\nচিরদিন তোমার আকাশ, তোমার বাতাস, আমার প্রাণে বাজায় বাঁশি॥",
          "ও মা, ফাগুনে তোর আমের বনে ঘ্রাণে পাগল করে,\nমরি হায়, হায় রে—\nও মা, অঘ্রানে তোর ভরা ক্ষেতে আমি কী দেখেছি মধুর হাসি॥",
          "কী শোভা, কী ছায়া গো, কী স্নেহ, কী মায়া গো—\nকী আঁচল বিছায়েছ বটের মূলে, নদীর কূলে কূলে।\nমা, তোর মুখের বাণী আমার কানে লাগে সুধার মতো,\nমরি হায়, হায় রে—",
        ],
      },
      {
        title: "Where the mind is without fear",
        pages: [
          "Where the mind is without fear and the head is held high;\nWhere knowledge is free;\nWhere the world has not been broken up into fragments by narrow domestic walls;",
          "Where words come out from the depth of truth;\nWhere tireless striving stretches its arms towards perfection;\nWhere the clear stream of reason has not lost its way into the dreary desert sand of dead habit;",
          "Where the mind is led forward by thee into ever-widening thought and action—\nInto that heaven of freedom, my Father, let my country awake.",
        ],
      },
    ],
  },
  {
    id: "devdas",
    title: "দেবদাস (Devdas)",
    author: "Sarat Chandra Chattopadhyay",
    lang: "Bangla",
    rating: "★ 4.5",
    teaser: "পার্বতী আর দেবদাসের অসমাপ্ত প্রেমের কালজয়ী উপন্যাস। সমাজের বাধায় ভেঙে যাওয়া এক যুবকের করুণ পরিণতি — বাংলা সাহিত্যের সবচেয়ে আলোচিত প্রেমের গল্প।",
    kind: "Public domain",
    chapters: [
      {
        title: "গল্পের শুরু (সারসংক্ষেপ)",
        pages: [
          "গ্রামের জমিদার-পুত্র দেবদাস আর প্রতিবেশী পার্বতী ছোটবেলা থেকে একসঙ্গে বড় হয়েছে। তাদের বন্ধুত্ব ধীরে ধীরে প্রেমে রূপ নেয়, কিন্তু দুই পরিবারের মর্যাদার ব্যবধান সেই প্রেমকে বিয়েতে পৌঁছাতে দেয় না।",
          "পার্বতীর বিয়ে হয়ে যায় এক বয়স্ক জমিদারের সঙ্গে। ভাঙা মন নিয়ে দেবদাস শহরে গিয়ে মদে ডুবে যায়, আর তার জীবনে আসে চন্দ্রমুখী — যে তাকে নিঃস্বার্থভাবে ভালোবেসে ফেলে।",
          "শেষ পর্যন্ত অসুস্থ দেবদাস পার্বতীর বাড়ির দরজায় পৌঁছায়, কিন্তু দেখা হওয়ার আগেই তার মৃত্যু হয়। এই বিয়োগান্তক সমাপ্তিই দেবদাসকে অমর করে রেখেছে।",
        ],
      },
    ],
  },
  {
    id: "kapalkundala",
    title: "কপালকুণ্ডলা (Kapalkundala)",
    author: "Bankim Chandra Chattopadhyay",
    lang: "Bangla",
    rating: "★ 4.4",
    teaser: "সমুদ্রতীরে বড় হওয়া রহস্যময়ী কপালকুণ্ডলা আর নবকুমারের প্রেম ও দ্বন্দ্বের গল্প — বাংলা উপন্যাসের প্রথম যুগের শ্রেষ্ঠ সৃষ্টি।",
    kind: "Public domain",
    chapters: [
      {
        title: "গল্পের শুরু (সারসংক্ষেপ)",
        pages: [
          "নবকুমার সাগরদ্বীপে গিয়ে পথ হারিয়ে কাপালিকের হাতে পড়ে। কাপালিকের পালিতা কন্যা কপালকুণ্ডলা তাকে বাঁচায়, আর দুজনের বিয়ে হয়।",
          "কিন্তু বনের মেয়ে কপালকুণ্ডলা সংসারের বাঁধনে নিজেকে মানিয়ে নিতে পারে না। সন্দেহ আর ভুল বোঝাবুঝি তাদের সম্পর্ককে ধীরে ধীরে ভেঙে দেয়।",
          "বঙ্কিমচন্দ্রের এই উপন্যাসে প্রকৃতি আর সভ্যতার টানাপোড়েন আজও পাঠককে ভাবায়।",
        ],
      },
    ],
  },
  {
    id: "himu",
    title: "হিমু (Himu)",
    author: "Humayun Ahmed",
    lang: "Bangla",
    rating: "★ 4.6",
    teaser: "হলুদ পাঞ্জাবি, খালি পা, রাতের ঢাকায় ঘুরে বেড়ানো রহস্যময় যুবক হিমু। যুক্তির বাইরে গিয়ে মানুষকে অবাক করে দেওয়াই তার কাজ। (সংক্ষিপ্ত পরিচিতি)",
    kind: "Summary",
    chapters: [
      {
        title: "পরিচিতি (সারসংক্ষেপ)",
        pages: [
          "হিমু হুমায়ূন আহমেদের সবচেয়ে জনপ্রিয় চরিত্রদের একজন। সে মহাপুরুষ হতে চায় — তাই আবেগ, লোভ আর সংসারের টান থেকে নিজেকে দূরে রাখার চেষ্টা করে।",
          "রাতের ঢাকার রাস্তায় হাঁটতে হাঁটতে সে অচেনা মানুষের জীবনে ঢুকে পড়ে, ছোট ছোট ঘটনায় তাদের জীবন বদলে দেয়। পাঠক হাসে, আবার ভাবেও।",
          "পুরো বইটি পড়তে চাইলে কাছের বইয়ের দোকান বা লাইব্রেরি থেকে সংগ্রহ করুন — এখানে শুধু পরিচিতি দেওয়া হলো।",
        ],
      },
    ],
  },
  {
    id: "feluda",
    title: "ফেলুদা (Feluda)",
    author: "Satyajit Ray",
    lang: "Bangla",
    rating: "★ 4.7",
    teaser: "প্রদোষ মিত্র ওরফে ফেলুদা, সঙ্গে তোপসে আর জটায়ু। বুদ্ধি আর পর্যবেক্ষণে রহস্যের সমাধান — সব বয়সের পাঠকের প্রিয় গোয়েন্দা সিরিজ। (সংক্ষিপ্ত পরিচিতি)",
    kind: "Summary",
    chapters: [
      {
        title: "পরিচিতি (সারসংক্ষেপ)",
        pages: [
          "ফেলুদা কলকাতার বেসরকারি গোয়েন্দা। তার অস্ত্র বলতে তীক্ষ্ণ মগজাস্ত্র — ছোট্ট সূত্র থেকে বড় রহস্যের জট খুলে ফেলেন তিনি।",
          "সঙ্গে থাকে খুড়তুতো ভাই তোপসে, যে গল্পগুলো লেখে, আর রহস্য-উপন্যাসিক জটায়ু, যাঁর হাস্যরস প্রতিটি অভিযানকে আরও জমিয়ে তোলে।",
          "সোনার কেল্লা, জয় বাবা ফেলুনাথের মতো গল্প দিয়ে শুরু করতে পারেন — পুরো বই বইয়ের দোকানে পাওয়া যাবে।",
        ],
      },
    ],
  },
  {
    id: "pride",
    title: "Pride and Prejudice",
    author: "Jane Austen",
    lang: "English",
    rating: "★ 4.5",
    teaser: "এলিজাবেথ বেনেট আর মিস্টার ডার্সির ভুল বোঝাবুঝি থেকে প্রেম — ইংরেজি সাহিত্যের সবচেয়ে প্রিয় রোমান্টিক উপন্যাস।",
    kind: "Public domain",
    chapters: [
      {
        title: "Chapter 1",
        pages: [
          "It is a truth universally acknowledged, that a single man in possession of a good fortune, must be in want of a wife.",
          "However little known the feelings or views of such a man may be on his first entering a neighbourhood, this truth is so well fixed in the minds of the surrounding families, that he is considered the rightful property of some one or other of their daughters.",
          "\"My dear Mr. Bennet,\" said his lady to him one day, \"have you heard that Netherfield Park is let at last?\"\n\nMr. Bennet replied that he had not.",
        ],
      },
    ],
  },
  {
    id: "sherlock",
    title: "The Adventures of Sherlock Holmes",
    author: "Arthur Conan Doyle",
    lang: "English",
    rating: "★ 4.7",
    teaser: "শার্লক হোমস আর ডা. ওয়াটসনের ছোট ছোট রহস্য — একেকটা গল্প খাবার আসার আগেই শেষ করার মতো।",
    kind: "Public domain",
    chapters: [
      {
        title: "A Scandal in Bohemia (opening)",
        pages: [
          "To Sherlock Holmes she is always the woman. I have seldom heard him mention her under any other name.",
          "In his eyes she eclipses and predominates the whole of her sex. It was not that he felt any emotion akin to love for Irene Adler.",
          "All emotions, and that one particularly, were abhorrent to his cold, precise but admirably balanced mind.",
        ],
      },
    ],
  },
  {
    id: "alice",
    title: "Alice's Adventures in Wonderland",
    author: "Lewis Carroll",
    lang: "English",
    rating: "★ 4.4",
    teaser: "খরগোশের গর্তে পড়ে অ্যালিসের আজব জগতের অভিযান — বড়দের জন্যও সমান মজার, ভাষার খেলায় ভরা।",
    kind: "Public domain",
    chapters: [
      {
        title: "Down the Rabbit-Hole",
        pages: [
          "Alice was beginning to get very tired of sitting by her sister on the bank, and of having nothing to do.",
          "Once or twice she had peeped into the book her sister was reading, but it had no pictures or conversations in it, \"and what is the use of a book,\" thought Alice, \"without pictures or conversations?\"",
          "So she was considering in her own mind whether the pleasure of making a daisy-chain would be worth the trouble of getting up and picking the daisies, when suddenly a White Rabbit with pink eyes ran close by her.",
        ],
      },
    ],
  },
  {
    id: "atomic",
    title: "Atomic Habits",
    author: "James Clear",
    lang: "English",
    rating: "★ 4.6",
    teaser: "ছোট ছোট অভ্যাস বদলেই বড় পরিবর্তন — প্রতিদিন ১% উন্নতির ধারণা নিয়ে বিশ্বজুড়ে জনপ্রিয় বই। (সংক্ষিপ্ত পরিচিতি)",
    kind: "Summary",
    chapters: [
      {
        title: "মূল ধারণা (সারসংক্ষেপ)",
        pages: [
          "বইটির মূল কথা: বড় লক্ষ্য নয়, ছোট ছোট সিস্টেমই সাফল্য আনে। প্রতিদিন মাত্র ১% ভালো হলে বছরে তা বিশাল পরিবর্তনে রূপ নেয়।",
          "ভালো অভ্যাস গড়তে চারটি নিয়ম: স্পষ্ট করুন, আকর্ষণীয় করুন, সহজ করুন, তৃপ্তিদায়ক করুন। খারাপ অভ্যাস ভাঙতে এর উল্টোটা।",
          "পুরো বইটি পড়তে বইয়ের দোকান থেকে সংগ্রহ করুন — এখানে শুধু মূল ধারণার পরিচিতি দেওয়া হলো।",
        ],
      },
    ],
  },
  {
    id: "agnibeena",
    title: "অগ্নিবীণা (Agnibeena)",
    author: "Kazi Nazrul Islam",
    lang: "Bangla",
    rating: "★ 4.8",
    teaser: "জাতীয় কবি কাজী নজরুল ইসলামের প্রথম কাব্যগ্রন্থ — ‘বিদ্রোহী’সহ আগুনঝরা কবিতা, অন্যায়ের বিরুদ্ধে প্রতিবাদের সবচেয়ে শক্তিশালী কণ্ঠ।",
    kind: "Public domain",
    chapters: [
      {
        title: "বিদ্রোহী",
        pages: [
          "বল বীর —\nবল উন্নত মম শির!\nশির নেহারি আমারি, নত-শির ওই শিখর হিমাদ্রির!",
          "বল বীর —\nবল মহাবিশ্বের মহাকাশ ফাড়ি'\nচন্দ্র সূর্য গ্রহ তারা ছাড়ি'\nভূলোক দ্যুলোক গোলক ভেদিয়া,\nখোদার আসন 'আরশ' ছেদিয়া,\nউঠিয়াছি চির-বিস্ময় আমি বিশ্ব-বিধাতৃর!",
          "আমি চির-বিদ্রোহী বীর —\nআমি বিশ্ব ছাড়ায়ে উঠিয়াছি একা চির-উন্নত শির!",
        ],
      },
      {
        title: "ধূমকেতু",
        pages: [
          "আমি যুগে যুগে আসি, আসিয়াছি পুনঃ মহাবিপ্লব হেতু,\nএই স্রষ্টার শনি মহাকাল ধূমকেতু!",
          "নজরুলের কবিতায় বিদ্রোহ আর প্রেম পাশাপাশি হাঁটে — একদিকে শোষণের বিরুদ্ধে হুংকার, অন্যদিকে মানুষের মুক্তির স্বপ্ন।",
        ],
      },
    ],
  },
  {
    id: "chokher-bali",
    title: "চোখের বালি (Chokher Bali)",
    author: "Rabindranath Tagore",
    lang: "Bangla",
    rating: "★ 4.5",
    teaser: "বিনোদিনী, মহেন্দ্র আর আশালতার ত্রিভুজ সম্পর্কের মনস্তাত্ত্বিক উপন্যাস — বাংলা সাহিত্যে আধুনিক মনোবিশ্লেষণের সূচনা এই বই থেকেই।",
    kind: "Public domain",
    chapters: [
      {
        title: "গল্পের শুরু (সারসংক্ষেপ)",
        pages: [
          "মহেন্দ্র ধনী পরিবারের আদুরে ছেলে, বিয়ে করেছে সরল মেয়ে আশালতাকে। তাদের সংসারে আসে বিধবা বিনোদিনী — শিক্ষিতা, বুদ্ধিমতী, অথচ সমাজের চোখে অবহেলিত।",
          "বিনোদিনী আর আশা পরস্পরকে ‘চোখের বালি’ বলে ডাকে — মজা করে শুরু হলেও সেই নামই ধীরে ধীরে সত্যি হয়ে ওঠে। মহেন্দ্র বিনোদিনীর প্রতি আকৃষ্ট হয়, আর সংসারে নামে টানাপোড়েন।",
          "শেষে বিনোদিনী নিজের মর্যাদা বেছে নিয়ে সরে যায়। রবীন্দ্রনাথ এখানে দেখিয়েছেন, মানুষের মনের ভেতরের দ্বন্দ্বই সবচেয়ে বড় গল্প।",
        ],
      },
    ],
  },
  {
    id: "shrikanto",
    title: "শ্রীকান্ত (Srikanto)",
    author: "Sarat Chandra Chattopadhyay",
    lang: "Bangla",
    rating: "★ 4.6",
    teaser: "ভবঘুরে শ্রীকান্তের জীবনভ্রমণ — ইন্দ্রনাথ, রাজলক্ষ্মী আর অন্নদাদিদির মতো অবিস্মরণীয় চরিত্রে ভরা শরৎচন্দ্রের আত্মজৈবনিক উপন্যাস।",
    kind: "Public domain",
    chapters: [
      {
        title: "গল্পের শুরু (সারসংক্ষেপ)",
        pages: [
          "কিশোর শ্রীকান্তের বন্ধু ইন্দ্রনাথ — দুঃসাহসী, সাঁতারে পটু, রাতের নদীতে মাছ ধরতে যাওয়া যার নেশা। তার সঙ্গেই শ্রীকান্ত প্রথম চেনে জীবনের রোমাঞ্চ আর বিপদ।",
          "বড় হয়ে শ্রীকান্ত ঘুরে বেড়ায় নানা জায়গায়, দেখা হয় ছোটবেলার রাজলক্ষ্মীর সঙ্গে — যে এখন পিয়ারী বাঈজী। সমাজ যাকে তুচ্ছ করে, শ্রীকান্ত তার মধ্যে খুঁজে পায় গভীর ভালোবাসা।",
          "শরৎচন্দ্রের নিজের জীবনের ছায়া এই উপন্যাসে — তাই প্রতিটি পৃষ্ঠায় অভিজ্ঞতার সত্যতা টের পাওয়া যায়।",
        ],
      },
    ],
  },
  {
    id: "bishabriksha",
    title: "বিষবৃক্ষ (Bishabriksha)",
    author: "Bankim Chandra Chattopadhyay",
    lang: "Bangla",
    rating: "★ 4.3",
    teaser: "নগেন্দ্রনাথ, সূর্যমুখী আর বিধবা কুন্দনন্দিনী — বিধবা-বিবাহ ও সংসারের ভাঙন নিয়ে বঙ্কিমচন্দ্রের আলোড়ন তোলা উপন্যাস।",
    kind: "Public domain",
    chapters: [
      {
        title: "গল্পের শুরু (সারসংক্ষেপ)",
        pages: [
          "জমিদার নগেন্দ্রনাথের সুখী সংসার স্ত্রী সূর্যমুখীকে নিয়ে। এক ঝড়ের রাতে আশ্রয় পায় অনাথা কুন্দনন্দিনী — তার রূপ আর সরলতায় নগেন্দ্র ধীরে ধীরে মুগ্ধ হয়ে পড়ে।",
          "সূর্যমুখী নিজেই উদ্যোগী হয়ে কুন্দের সঙ্গে স্বামীর বিয়ে দেয়, কিন্তু সেই সিদ্ধান্তই সংসারে বিষবৃক্ষের বীজ বোনে।",
          "ঊনবিংশ শতাব্দীর সমাজে বিধবা-বিবাহ নিয়ে এই উপন্যাস তুমুল বিতর্ক তুলেছিল — আজও এর মানবিক টানাপোড়েন পাঠককে ভাবায়।",
        ],
      },
    ],
  },
  {
    id: "thakurmar-jhuli",
    title: "ঠাকুরমার ঝুলি (Thakurmar Jhuli)",
    author: "Dakshinaranjan Mitra Majumder",
    lang: "Bangla",
    rating: "★ 4.7",
    teaser: "রাক্ষস-খোক্কস, রাজপুত্র আর পঙ্খীরাজ ঘোড়া — বাংলার লোককথার সবচেয়ে প্রিয় সংকলন, ছোট-বড় সবার জন্য।",
    kind: "Public domain",
    chapters: [
      {
        title: "লালকমল আর নীলকমল (সারসংক্ষেপ)",
        pages: [
          "এক রাজার দুই রানী — বড় রানী মানুষ, ছোট রানী আসলে রাক্ষসী। বড় রানীর ছেলে লালকমল, আর ছোট রানীর ছেলে নীলকমল — দুই ভাইয়ের গভীর বন্ধুত্ব।",
          "রাক্ষসী রানীর ষড়যন্ত্রে রাজ্য বিপদে পড়লে দুই রাজপুত্র বেরিয়ে পড়ে রাক্ষসদের দেশে। বুদ্ধি আর সাহস দিয়ে তারা রাক্ষসদের হারিয়ে রাজ্য উদ্ধার করে।",
          "‘এক দেশে ছিল এক রাজা…’ — এই গল্পগুলো প্রজন্মের পর প্রজন্ম বাংলার শিশুদের ঘুমপাড়ানি গল্প হয়ে আছে।",
        ],
      },
    ],
  },
  {
    id: "tale-two-cities",
    title: "A Tale of Two Cities",
    author: "Charles Dickens",
    lang: "English",
    rating: "★ 4.5",
    teaser: "লন্ডন আর প্যারিস, ফরাসি বিপ্লবের আগুনে দুই শহরের গল্প — ‘It was the best of times, it was the worst of times’ দিয়ে শুরু বিশ্বসাহিত্যের অন্যতম বিখ্যাত উপন্যাস।",
    kind: "Public domain",
    chapters: [
      {
        title: "Book the First — The Period",
        pages: [
          "It was the best of times, it was the worst of times, it was the age of wisdom, it was the age of foolishness, it was the epoch of belief, it was the epoch of incredulity,",
          "it was the season of Light, it was the season of Darkness, it was the spring of hope, it was the winter of despair,",
          "we had everything before us, we had nothing before us, we were all going direct to Heaven, we were all going direct the other way.",
        ],
      },
    ],
  },
  {
    id: "frankenstein",
    title: "Frankenstein",
    author: "Mary Shelley",
    lang: "English",
    rating: "★ 4.4",
    teaser: "বিজ্ঞানী ভিক্টর ফ্রাঙ্কেনস্টাইন প্রাণ সৃষ্টি করেন, কিন্তু সৃষ্টির দায় নিতে অস্বীকার করেন — বিজ্ঞান, উচ্চাকাঙ্ক্ষা আর দায়িত্বের চিরন্তন গল্প।",
    kind: "Public domain",
    chapters: [
      {
        title: "Letter 1 (opening)",
        pages: [
          "To Mrs. Saville, England.\n\nSt. Petersburgh, Dec. 11th, 17—.\n\nYou will rejoice to hear that no disaster has accompanied the commencement of an enterprise which you have regarded with such evil forebodings.",
          "I arrived here yesterday, and my first task is to assure my dear sister of my welfare and of my increasing confidence in the success of my undertaking.",
          "I am already far north of London; and as I walk in the streets of Petersburgh, I feel a cold northern breeze play upon my cheeks, which braces my nerves and fills me with delight.",
        ],
      },
    ],
  },
  {
    id: "gatsby",
    title: "The Great Gatsby",
    author: "F. Scott Fitzgerald",
    lang: "English",
    rating: "★ 4.4",
    teaser: "রহস্যময় ধনী জে গ্যাটসবি আর তার হারানো প্রেম ডেইজি — জ্যাজ যুগের আমেরিকার ঝলমলে পার্টির আড়ালে স্বপ্নভঙ্গের গল্প।",
    kind: "Public domain",
    chapters: [
      {
        title: "Chapter 1 (opening)",
        pages: [
          "In my younger and more vulnerable years my father gave me some advice that I've been turning over in my mind ever since.",
          "\"Whenever you feel like criticizing any one,\" he told me, \"just remember that all the people in this world haven't had the advantages that you've had.\"",
          "He didn't say any more, but we've always been unusually communicative in a reserved way, and I understood that he meant a great deal more than that.",
        ],
      },
    ],
  },
  {
    id: "treasure-island",
    title: "Treasure Island",
    author: "Robert Louis Stevenson",
    lang: "English",
    rating: "★ 4.6",
    teaser: "গুপ্তধনের মানচিত্র, জলদস্যু লং জন সিলভার আর কিশোর জিম হকিন্সের সমুদ্র অভিযান — অ্যাডভেঞ্চার সাহিত্যের সেরা ক্লাসিক।",
    kind: "Public domain",
    chapters: [
      {
        title: "Part One — The Old Buccaneer",
        pages: [
          "Squire Trelawney, Dr. Livesey, and the rest of these gentlemen having asked me to write down the whole particulars about Treasure Island,",
          "from the beginning to the end, keeping nothing back but the bearings of the island, and that only because there is still treasure not yet lifted,",
          "I take up my pen in the year of grace 17— and go back to the time when my father kept the Admiral Benbow inn and the brown old seaman with the sabre cut first took up his lodging under our roof.",
        ],
      },
    ],
  },
];

type ReadingProgress = Record<string, { chapter: number; page: number; bookmark?: boolean }>;

function loadProgress(): ReadingProgress {
  try {
    return JSON.parse(localStorage.getItem("reading-progress") ?? "{}") as ReadingProgress;
  } catch {
    return {};
  }
}

function ReadingCorner() {
  const [lang, setLang] = useState<"all" | "Bangla" | "English">("all");
  const [openId, setOpenId] = useState<string | null>(null);
  const [chapterIdx, setChapterIdx] = useState(0);
  const [pageIdx, setPageIdx] = useState(0);
  const [fontSize, setFontSize] = useState(18);
  const [theme, setTheme] = useState<"light" | "dark" | "sepia">("light");
  const [progress, setProgress] = useState<ReadingProgress>(() => loadProgress());
  const touchX = useRef<number | null>(null);

  const book = BOOKS.find((b) => b.id === openId) ?? null;
  const chapter = book?.chapters[chapterIdx] ?? null;
  const totalPages = book ? book.chapters.reduce((n, c) => n + c.pages.length, 0) : 0;
  const pagesBefore = book ? book.chapters.slice(0, chapterIdx).reduce((n, c) => n + c.pages.length, 0) : 0;
  const pageNo = pagesBefore + pageIdx + 1;

  const save = (bookId: string, ch: number, pg: number, bookmark?: boolean) => {
    setProgress((prev) => {
      const next = { ...prev, [bookId]: { chapter: ch, page: pg, bookmark: bookmark ?? prev[bookId]?.bookmark } };
      try { localStorage.setItem("reading-progress", JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  };

  const openBook = (b: Book) => {
    const saved = progress[b.id];
    setOpenId(b.id);
    setChapterIdx(saved?.chapter ?? 0);
    setPageIdx(saved?.page ?? 0);
  };

  const goPage = (dir: 1 | -1) => {
    if (!book || !chapter) return;
    let ch = chapterIdx;
    let pg = pageIdx + dir;
    if (pg >= chapter.pages.length) {
      if (ch + 1 >= book.chapters.length) return;
      ch += 1; pg = 0;
    } else if (pg < 0) {
      if (ch === 0) return;
      ch -= 1; pg = (book.chapters[ch]?.pages.length ?? 1) - 1;
    }
    setChapterIdx(ch);
    setPageIdx(pg);
    save(book.id, ch, pg);
  };

  if (!book) {
    const list = BOOKS.filter((b) => lang === "all" || b.lang === lang);
    return (
      <section aria-label="Reading corner" className="mt-3 rounded-xl border border-[var(--brand-line)] bg-white p-4">
        <h3 className="font-serif-display text-lg font-bold text-[var(--brand-ink)]">Reading corner · বইয়ের তাক</h3>
        <p className="mt-0.5 text-sm text-[var(--dim)]">খাবার তৈরি হতে হতে জনপ্রিয় বই পড়ুন — যেখানে ছেড়েছিলেন সেখান থেকেই আবার শুরু হবে।</p>
        <div className="mt-3 flex gap-1.5" role="group" aria-label="Book language">
          {(["all", "Bangla", "English"] as const).map((l) => (
            <button key={l} type="button" aria-pressed={lang === l} onClick={() => setLang(l)}
              className={`rounded-full px-3.5 py-1.5 text-sm font-medium ${lang === l ? "bg-[var(--brand)] text-[var(--on-accent)]" : "bg-[var(--brand-soft)] text-[var(--brand-ink)]"}`}>
              {l === "all" ? "All" : l}
            </button>
          ))}
        </div>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {list.map((b) => {
            const saved = progress[b.id];
            const total = b.chapters.reduce((n, c) => n + c.pages.length, 0);
            const done = saved ? b.chapters.slice(0, saved.chapter).reduce((n, c) => n + c.pages.length, 0) + saved.page + 1 : 0;
            return (
              <button key={b.id} type="button" onClick={() => openBook(b)}
                className="rounded-xl border border-[var(--brand-line)] bg-[var(--bg)] p-3.5 text-left">
                <span className="flex items-start justify-between gap-2">
                  <strong className="text-[var(--brand-ink)]">{b.title}</strong>
                  <span className="shrink-0 text-sm font-semibold text-[var(--brand)]">{b.rating}</span>
                </span>
                <span className="mt-0.5 block text-sm text-[var(--dim)]">{b.author} · {b.lang} · {b.kind}</span>
                <span className="mt-1.5 block text-sm leading-relaxed">{b.teaser}</span>
                {saved && (
                  <span className="mt-2 block">
                    <span className="block h-1.5 rounded bg-[var(--brand-soft)]">
                      <span className="block h-1.5 rounded bg-[var(--brand)]" style={{ width: `${Math.min(100, (done / Math.max(1, total)) * 100)}%` }} />
                    </span>
                    <span className="mt-1 block text-xs font-medium text-[var(--brand-ink)]">
                      Continue reading · page {done}/{total}{saved.bookmark ? " · bookmarked" : ""}
                    </span>
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </section>
    );
  }

  const themeCls = theme === "dark"
    ? "bg-[var(--brand-ink)] text-white"
    : theme === "sepia"
      ? "bg-[#f3ead8] text-[#3d3428]"
      : "bg-white text-[var(--text)]";
  const bookmarked = progress[book.id]?.bookmark === true;

  return (
    <section aria-label={`Reading ${book.title}`} className="mt-3 overflow-hidden rounded-xl border border-[var(--brand-line)]">
      <div className="bg-[var(--brand-soft)] p-4">
        <button type="button" onClick={() => setOpenId(null)} className="text-sm font-semibold text-[var(--brand)] underline">
          ← Book shelf
        </button>
        <h3 className="font-serif-display mt-1 text-xl font-bold text-[var(--brand-ink)]">{book.title}</h3>
        <p className="text-sm text-[var(--dim)]">{book.author} · {book.rating} · {book.kind}</p>
        <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Chapters">
          {book.chapters.map((c, i) => (
            <button key={c.title} type="button" aria-pressed={chapterIdx === i}
              onClick={() => { setChapterIdx(i); setPageIdx(0); save(book.id, i, 0); }}
              className={`rounded-full px-3 py-1.5 text-sm font-medium ${chapterIdx === i ? "bg-[var(--brand)] text-[var(--on-accent)]" : "bg-white text-[var(--brand-ink)]"}`}>
              {c.title}
            </button>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button type="button" aria-label="Smaller font" onClick={() => setFontSize((f) => Math.max(14, f - 2))}
            className="min-h-11 rounded-lg bg-white px-3.5 font-bold text-[var(--brand-ink)]">A−</button>
          <button type="button" aria-label="Bigger font" onClick={() => setFontSize((f) => Math.min(26, f + 2))}
            className="min-h-11 rounded-lg bg-white px-3.5 text-lg font-bold text-[var(--brand-ink)]">A+</button>
          {(["light", "sepia", "dark"] as const).map((t) => (
            <button key={t} type="button" aria-pressed={theme === t} onClick={() => setTheme(t)}
              className={`min-h-11 rounded-lg px-3.5 text-sm font-medium capitalize ${theme === t ? "bg-[var(--brand)] text-[var(--on-accent)]" : "bg-white text-[var(--brand-ink)]"}`}>
              {t}
            </button>
          ))}
          <button type="button" aria-pressed={bookmarked}
            onClick={() => save(book.id, chapterIdx, pageIdx, !bookmarked)}
            className={`min-h-11 rounded-lg px-3.5 text-sm font-semibold ${bookmarked ? "bg-[var(--brand)] text-[var(--on-accent)]" : "bg-white text-[var(--brand-ink)]"}`}>
            {bookmarked ? "Bookmarked ✓" : "Bookmark"}
          </button>
        </div>
      </div>
      <div
        className={`${themeCls} px-5 py-6`}
        onTouchStart={(e) => { touchX.current = e.touches[0]?.clientX ?? null; }}
        onTouchEnd={(e) => {
          const start = touchX.current;
          const end = e.changedTouches[0]?.clientX;
          touchX.current = null;
          if (start === null || end === undefined || Math.abs(end - start) < 48) return;
          goPage(end < start ? 1 : -1);
        }}
      >
        <p className="text-sm font-semibold uppercase tracking-wide opacity-70">{chapter?.title}</p>
        <div
          className="font-serif-display mt-3 whitespace-pre-line"
          style={{ fontSize, lineHeight: 1.75 }}
        >
          {chapter?.pages[pageIdx]}
        </div>
        <div className="mt-6">
          <div className="h-1.5 rounded bg-[var(--brand-soft)]">
            <div className="h-1.5 rounded bg-[var(--brand)]" style={{ width: `${(pageNo / Math.max(1, totalPages)) * 100}%` }} />
          </div>
          <p className="mt-1.5 text-center text-sm opacity-70">Page {pageNo} of {totalPages} · swipe or tap Next</p>
        </div>
        <div className="mt-3 flex gap-2">
          <button type="button" onClick={() => goPage(-1)} disabled={pageNo <= 1}
            className="min-h-14 flex-1 rounded-xl border border-[var(--brand-line)] bg-white/80 text-base font-bold text-[var(--brand-ink)] disabled:opacity-40">
            ← Previous
          </button>
          <button type="button" onClick={() => goPage(1)} disabled={pageNo >= totalPages}
            className="min-h-14 flex-1 rounded-xl bg-[var(--brand)] text-base font-bold text-[var(--on-accent)] disabled:opacity-40">
            Next →
          </button>
        </div>
      </div>
    </section>
  );
}

function GamesSection({ restaurantId, tableNo, crossTable, onDismiss }: { restaurantId: number; tableNo: number; crossTable: boolean; onDismiss: () => void }) {
  const queryClient = useQueryClient();
  const { t } = useLang();
  const tableToken = useTableToken();
  const [game, setGame] = useState<"ludo" | "chess" | "ttt" | "memory" | "tap" | "quiz">("ludo");
  const [name, setName] = useState("");
  const [message, setMessage] = useState("");
  const player = name.trim() || `${tableName(tableNo)} guest`;

  const games = useQuery({
    queryKey: ["games", restaurantId, tableNo],
    queryFn: () => api.getGames({ restaurantId, tableNo }),
    refetchInterval: 5000,
  });
  const submit = useMutation({
    mutationFn: (args: { game: "memory" | "tap" | "quiz" | "ludo" | "chess" | "ttt"; score: number }) =>
      api.submitGameScore({ restaurantId, tableNo, playerName: player, tableToken, ...args }),
    onSuccess: (_r, args) => setMessage(
      args.game === "quiz"
        ? t(`Quiz স্কোর ${tableName(tableNo)}-এর জন্য সেভ হয়েছে — রেস্টুরেন্ট র‍্যাংকিং দেখুন।`,
            `Quiz score saved for ${tableName(tableNo)} — check the restaurant ranking.`)
        : t(`${player}-এর স্কোর ${tableName(tableNo)}-তে সেভ হয়েছে।`,
            `Score saved for ${player} at ${tableName(tableNo)}.`),
    ),
    onError: (e) => setMessage(e instanceof Error ? e.message : t("স্কোর সেভ করা যায়নি — আবার চেষ্টা করুন।", "Could not save the score — please try again.")),
    onSettled: () => queryClient.invalidateQueries(),
  });

  const tablePlayers = (games.data?.tableScores ?? []).filter((x) => x.game === "tap");
  const leaderboard = games.data?.leaderboard ?? [];
  const challenge = games.data?.challenge ?? [];
  const picker: Array<{ id: typeof game; bn: string; en: string; hintBn: string; hintEn: string }> = [
    { id: "ludo", bn: "Ludo", en: "Ludo", hintBn: "২–৪ জন / কম্পিউটার", hintEn: "2–4P / computer" },
    { id: "chess", bn: "দাবা", en: "Chess", hintBn: "কম্পিউটার / ২ জন", hintEn: "Computer / 2P" },
    { id: "ttt", bn: "Tic-Tac-Toe", en: "Tic-Tac-Toe", hintBn: "কম্পিউটার / ২ জন / চ্যালেঞ্জ", hintEn: "Computer / 2P / challenge" },
    { id: "memory", bn: "Memory", en: "Memory", hintBn: "জোড়া মেলান", hintEn: "Match pairs" },
    { id: "tap", bn: "Tap Race", en: "Tap Race", hintBn: "একই টেবিলে", hintEn: "Same table" },
    { id: "quiz", bn: "Quiz", en: "Quiz", hintBn: "টেবিল বনাম টেবিল", hintEn: "Table vs table" },
  ];

  return (
    <div className="mt-4 rounded-xl border border-[var(--brand-line)] bg-white p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-serif-display text-lg font-bold text-[var(--brand-ink)]">{t("অপেক্ষার ফাঁকে গেম", "Games while you wait")}</h3>
          <p className="text-sm text-[var(--dim)]">{t("ইচ্ছা হলে খেলুন — অর্ডার আর বিল এখানেই আছে।", "Optional games — your order and bill stay right here.")}</p>
        </div>
        <button type="button" aria-label={t("গেম বন্ধ করুন", "Dismiss games")} onClick={onDismiss} className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg border border-[var(--brand-line)]">
          <X size={17} aria-hidden />
        </button>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <label htmlFor="player-name" className="text-sm font-medium">{t("আপনার নাম", "Your name")}</label>
        <input
          id="player-name"
          aria-label={t("খেলোয়াড়ের নাম", "Player name")}
          {...FIELDS.submitGameScore.playerName}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t("যেমন: রহিম", "e.g. Rahim")}
          className="min-h-11 w-40 rounded-lg border border-[var(--brand-line)] px-3 py-2"
        />
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2" role="group" aria-label={t("গেম বেছে নিন", "Choose a game")}>
        {picker.map((g) => (
          <button key={g.id} type="button" aria-pressed={game === g.id} onClick={() => setGame(g.id)}
            className={`min-h-[64px] rounded-xl px-2 py-2.5 text-center ${
              game === g.id ? "bg-[var(--brand)] text-[var(--on-accent)]" : "bg-[var(--brand-soft)] text-[var(--brand-ink)]"}`}>
            <span className="block text-base font-bold leading-tight">{t(g.bn, g.en)}</span>
            <span className="mt-0.5 block text-xs font-medium opacity-80">{t(g.hintBn, g.hintEn)}</span>
          </button>
        ))}
      </div>

      {message && <p role="status" className="mt-3 rounded-lg bg-[var(--brand-soft)] px-3 py-2 text-sm font-medium text-[var(--brand-ink)]">{message}</p>}

      <div className="mt-4">
        {game === "ludo" && <LudoGame onWin={(score) => submit.mutate({ game: "ludo", score })} />}
        {game === "chess" && <ChessGame onWin={(score) => submit.mutate({ game: "chess", score })} />}
        {game === "ttt" && (
          <TicTacToe
            onWin={(score) => submit.mutate({ game: "ttt", score })}
            challenge={crossTable ? challenge : []}
            tableNo={tableNo}
          />
        )}
        {game === "memory" && (
          <>
            <p className="mb-2 text-sm text-[var(--dim)]">
              {t("Memory match", "Memory match")}{games.data && games.data.memoryBest > 0 ? ` · ${t("টেবিলের সেরা", "table best")} ${games.data.memoryBest}` : ""}
            </p>
            <MemoryGame onComplete={(score) => submit.mutate({ game: "memory", score })} />
          </>
        )}
        {game === "tap" && (
          <>
            <TapRace onFinish={(score) => submit.mutate({ game: "tap", score })} />
            <h4 className="mt-4 text-sm font-semibold text-[var(--brand-ink)]">{tableName(tableNo)} {t("স্কোরবোর্ড", "scoreboard")}</h4>
            {tablePlayers.length === 0
              ? <p className="mt-1 text-sm text-[var(--dim)]">{t("এখনো tap-race স্কোর নেই — টেবিলের সবাই নিজের নামে খেলতে পারবেন।", "No tap-race scores yet — everyone at the table can join with their name.")}</p>
              : (
                <ol className="mt-1 space-y-1 text-sm">
                  {tablePlayers.slice(0, 8).map((x, i) => (
                    <li key={x.id} className="flex justify-between border-b border-[var(--brand-soft)] py-1">
                      <span>{i + 1}. {x.playerName}</span><strong>{x.score} taps</strong>
                    </li>
                  ))}
                </ol>
              )}
          </>
        )}
        {game === "quiz" && !crossTable && (
          <p className="rounded-lg bg-[var(--brand-soft)] px-4 py-3 text-sm text-[var(--brand-ink)]">
            {t("টেবিল বনাম টেবিল quiz আর রেস্টুরেন্ট লিডারবোর্ড Premium plan-এ আছে। বাকি গেমগুলো উপরে খেলুন।",
               "Table-vs-table quiz and the restaurant leaderboard are on the Premium plan. The other games above are ready.")}
          </p>
        )}
        {game === "quiz" && crossTable && (
          <>
            <QuizGame onFinish={(score) => submit.mutate({ game: "quiz", score })} />
            <h4 className="mt-4 text-sm font-semibold text-[var(--brand-ink)]">{t("রেস্টুরেন্ট র‍্যাংকিং · quiz", "Restaurant ranking · quiz")}</h4>
            {leaderboard.length === 0
              ? <p className="mt-1 text-sm text-[var(--dim)]">{t("এখনো কোনো টেবিল খেলেনি। এগিয়ে থাকা টেবিল ফ্রি dessert পাবে।", "No table has played yet. The leading table wins a free dessert.")}</p>
              : (
                <ol className="mt-1 space-y-1 text-sm">
                  {leaderboard.map((r, i) => (
                    <li key={r.tableNo} className={`flex justify-between border-b border-[var(--brand-soft)] py-1 ${r.tableNo === tableNo ? "font-semibold text-[var(--brand-ink)]" : ""}`}>
                      <span>{["🥇", "🥈", "🥉"][i] ?? `${i + 1}.`} {tableName(r.tableNo)} · {r.topPlayer}{i === 0 ? ` · ${t("ফ্রি dessert", "free dessert")}` : ""}</span>
                      <strong>{r.bestScore}</strong>
                    </li>
                  ))}
                </ol>
              )}
          </>
        )}
      </div>
    </div>
  );
}

/* ---------- Popular waiting games: Ludo, Chess (দাবা), Tic-Tac-Toe ----------
   Lightweight pure-React boards for low-end phones. Wins feed the same
   score/leaderboard system as memory/quiz/tap. */

function TicTacToe({ onWin, challenge, tableNo }: {
  onWin: (score: number) => void;
  challenge: Array<{ tableNo: number; bestScore: number; topPlayer: string }>;
  tableNo: number;
}) {
  const { t } = useLang();
  const [mode, setMode] = useState<"computer" | "table" | "challenge">("computer");
  const [board, setBoard] = useState<Array<"X" | "O" | null>>(Array(9).fill(null));
  const [turn, setTurn] = useState<"X" | "O">("X");
  const [wins, setWins] = useState({ X: 0, O: 0, draw: 0 });
  const scoredRef = useRef(false);
  const LINES = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
  const winnerOf = (b: Array<"X" | "O" | null>) => {
    for (const [a, c, d] of LINES) {
      if (a !== undefined && c !== undefined && d !== undefined && b[a] && b[a] === b[c] && b[a] === b[d]) return b[a];
    }
    return b.every(Boolean) ? "draw" as const : null;
  };
  const winner = winnerOf(board);
  const reset = (nextMode = mode) => {
    setMode(nextMode); setBoard(Array(9).fill(null)); setTurn("X"); scoredRef.current = false;
  };
  const finish = (b: Array<"X" | "O" | null>) => {
    const w = winnerOf(b);
    if (!w) return false;
    setWins((prev) => w === "draw" ? { ...prev, draw: prev.draw + 1 } : { ...prev, [w]: prev[w] + 1 });
    if (w === "X" && mode !== "table" && !scoredRef.current) {
      scoredRef.current = true;
      onWin(mode === "challenge" ? 150 : 100);
    }
    return true;
  };
  const play = (i: number) => {
    if (board[i] || winner) return;
    if (mode !== "table" && turn !== "X") return;
    const next = [...board]; next[i] = turn;
    setBoard(next);
    if (finish(next)) return;
    const nextTurn = turn === "X" ? "O" : "X";
    setTurn(nextTurn);
    if (mode !== "table" && nextTurn === "O") {
      window.setTimeout(() => {
        const empty = next.map((v, idx) => (v ? -1 : idx)).filter((x) => x >= 0);
        if (empty.length === 0) return;
        const findLine = (mark: "X" | "O") => {
          for (const line of LINES) {
            const vals = line.map((idx) => next[idx]);
            if (vals.filter((v) => v === mark).length === 2 && vals.includes(null)) {
              return line[vals.indexOf(null)] ?? -1;
            }
          }
          return -1;
        };
        let choice = findLine("O");
        if (choice < 0 && (mode === "challenge" || Math.random() < 0.75)) choice = findLine("X");
        if (choice < 0) choice = empty[Math.floor(Math.random() * empty.length)] ?? empty[0] ?? 0;
        const after = [...next]; after[choice] = "O";
        setBoard(after);
        if (!finish(after)) setTurn("X");
      }, 450);
    }
  };
  return (
    <div>
      <div className="grid grid-cols-3 gap-1 rounded-xl bg-[var(--brand-soft)] p-1" role="group" aria-label={t("Tic-Tac-Toe ধরন", "Tic-Tac-Toe mode")}>
        {([
          ["computer", t("কম্পিউটার", "Vs computer")],
          ["table", t("একই টেবিলে ২ জন", "Same table · 2P")],
          ["challenge", t("অন্য টেবিলকে চ্যালেঞ্জ", "Cross-table challenge")],
        ] as const).map(([m, label]) => (
          <button key={m} type="button" aria-pressed={mode === m} onClick={() => reset(m)}
            className={`min-h-11 rounded-lg px-2 py-2 text-sm font-semibold ${mode === m ? "bg-[var(--brand)] text-[var(--on-accent)]" : "text-[var(--brand-ink)]"}`}>
            {label}
          </button>
        ))}
      </div>
      <p className="mt-3 text-center text-base font-semibold text-[var(--brand-ink)]" role="status">
        {winner === "draw" ? t("ড্র হয়েছে!", "It's a draw!")
          : winner ? (mode === "table"
              ? t(`${winner} জিতেছে!`, `${winner} wins!`)
              : winner === "X" ? t("আপনি জিতেছেন! স্কোর সেভ হয়েছে।", "You win! Score saved.")
              : t("কম্পিউটার জিতেছে — আবার চেষ্টা করুন।", "Computer wins — try again."))
          : mode === "table" ? t(`${turn}-এর চাল`, `${turn} to move`)
          : turn === "X" ? t("আপনার চাল (X)", "Your move (X)") : t("কম্পিউটার ভাবছে…", "Computer is thinking…")}
      </p>
      <div className="mx-auto mt-3 grid w-full max-w-[300px] grid-cols-3 gap-2" role="grid" aria-label="Tic-Tac-Toe board">
        {board.map((cell, i) => (
          <button key={i} type="button" disabled={!!cell || !!winner}
            aria-label={`${t("ঘর", "Cell")} ${i + 1}${cell ? `: ${cell}` : ""}`}
            onClick={() => play(i)}
            className="flex aspect-square items-center justify-center rounded-xl border-2 border-[var(--brand-line)] bg-white text-4xl font-extrabold text-[var(--brand-ink)] disabled:opacity-100">
            {cell ?? ""}
          </button>
        ))}
      </div>
      <p className="mt-3 text-center text-sm text-[var(--dim)]">
        X {wins.X} · O {wins.O} · {t("ড্র", "Draws")} {wins.draw}
      </p>
      <div className="mt-2 text-center">
        <button type="button" onClick={() => reset()}
          className="min-h-12 rounded-xl bg-[var(--brand)] px-6 font-bold text-[var(--on-accent)]">
          {t("আবার খেলুন", "Play again")}
        </button>
      </div>
      {mode === "challenge" && (
        <div className="mt-4">
          <h4 className="text-sm font-semibold text-[var(--brand-ink)]">
            {t("টেবিল বনাম টেবিল চ্যালেঞ্জ র‍্যাংকিং", "Cross-table challenge ranking")}
          </h4>
          {challenge.length === 0
            ? <p className="mt-1 text-sm text-[var(--dim)]">{t("এখনো কোনো টেবিল জেতেনি — জিতলেই আপনার টেবিল র‍্যাংকিংয়ে উঠবে।", "No table has won yet — win and your table joins the ranking.")}</p>
            : (
              <ol className="mt-1 space-y-1 text-sm">
                {challenge.map((r, i) => (
                  <li key={r.tableNo} className={`flex justify-between border-b border-[var(--brand-soft)] py-1 ${r.tableNo === tableNo ? "font-semibold text-[var(--brand-ink)]" : ""}`}>
                    <span>{["🥇", "🥈", "🥉"][i] ?? `${i + 1}.`} {tableName(r.tableNo)} · {r.topPlayer}</span>
                    <strong>{r.bestScore}</strong>
                  </li>
                ))}
              </ol>
            )}
        </div>
      )}
    </div>
  );
}

/* Chess (দাবা): full piece movement, check/checkmate/stalemate, promotion
   to queen. Castling/en-passant omitted for a light waiting game. */
type ChessPiece = string | null;
const CHESS_START = "rnbqkbnrpppppppp................................PPPPPPPPRNBQKBNR";
const CHESS_GLYPH: Record<string, string> = {
  K: "♔", Q: "♕", R: "♖", B: "♗", N: "♘", P: "♙",
  k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟",
};
const CHESS_VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
const chessColor = (piece: string) => (piece === piece.toUpperCase() ? "w" : "b");
function chessPseudo(board: ChessPiece[], from: number): number[] {
  const piece = board[from];
  if (!piece) return [];
  const color = chessColor(piece);
  const row = Math.floor(from / 8), col = from % 8;
  const moves: number[] = [];
  const inside = (r: number, c: number) => r >= 0 && r < 8 && c >= 0 && c < 8;
  const tryAdd = (r: number, c: number) => {
    if (!inside(r, c)) return false;
    const target = board[r * 8 + c];
    if (!target) { moves.push(r * 8 + c); return true; }
    if (chessColor(target) !== color) moves.push(r * 8 + c);
    return false;
  };
  const kind = piece.toLowerCase();
  if (kind === "p") {
    const dir = color === "w" ? -1 : 1;
    const startRow = color === "w" ? 6 : 1;
    if (inside(row + dir, col) && !board[(row + dir) * 8 + col]) {
      moves.push((row + dir) * 8 + col);
      if (row === startRow && !board[(row + dir * 2) * 8 + col]) moves.push((row + dir * 2) * 8 + col);
    }
    for (const dc of [-1, 1]) {
      if (!inside(row + dir, col + dc)) continue;
      const target = board[(row + dir) * 8 + col + dc];
      if (target && chessColor(target) !== color) moves.push((row + dir) * 8 + col + dc);
    }
  } else if (kind === "n") {
    for (const [dr, dc] of [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]]) tryAdd(row + (dr ?? 0), col + (dc ?? 0));
  } else if (kind === "k") {
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) if (dr || dc) tryAdd(row + dr, col + dc);
  } else {
    const dirs: Array<[number, number]> = kind === "r"
      ? [[-1,0],[1,0],[0,-1],[0,1]]
      : kind === "b" ? [[-1,-1],[-1,1],[1,-1],[1,1]]
      : [[-1,0],[1,0],[0,-1],[0,1],[-1,-1],[-1,1],[1,-1],[1,1]];
    for (const [dr, dc] of dirs) {
      let r = row + dr, c = col + dc;
      while (tryAdd(r, c)) { r += dr; c += dc; }
    }
  }
  return moves;
}
function chessAttacked(board: ChessPiece[], sq: number, by: "w" | "b") {
  for (let i = 0; i < 64; i++) {
    const piece = board[i];
    if (piece && chessColor(piece) === by && chessPseudo(board, i).includes(sq)) return true;
  }
  return false;
}
function chessLegal(board: ChessPiece[], color: "w" | "b"): Array<{ from: number; to: number }> {
  const out: Array<{ from: number; to: number }> = [];
  for (let from = 0; from < 64; from++) {
    const piece = board[from];
    if (!piece || chessColor(piece) !== color) continue;
    for (const to of chessPseudo(board, from)) {
      const next = [...board];
      next[to] = piece; next[from] = null;
      const kingSq = next.findIndex((x) => x === (color === "w" ? "K" : "k"));
      if (kingSq >= 0 && !chessAttacked(next, kingSq, color === "w" ? "b" : "w")) out.push({ from, to });
    }
  }
  return out;
}
function chessApply(board: ChessPiece[], from: number, to: number): ChessPiece[] {
  const next = [...board];
  let piece = next[from] ?? null;
  if (piece === "P" && to < 8) piece = "Q";
  if (piece === "p" && to >= 56) piece = "q";
  next[to] = piece; next[from] = null;
  return next;
}
function ChessGame({ onWin }: { onWin: (score: number) => void }) {
  const { t } = useLang();
  const [mode, setMode] = useState<"computer" | "table">("computer");
  const [board, setBoard] = useState<ChessPiece[]>(() => CHESS_START.split("").map((c) => (c === "." ? null : c)));
  const [turn, setTurn] = useState<"w" | "b">("w");
  const [selected, setSelected] = useState<number | null>(null);
  const [history, setHistory] = useState<ChessPiece[][]>([]);
  const scoredRef = useRef(false);
  const legal = useMemo(() => chessLegal(board, turn), [board, turn]);
  const kingSq = board.findIndex((x) => x === (turn === "w" ? "K" : "k"));
  const inCheck = kingSq >= 0 && chessAttacked(board, kingSq, turn === "w" ? "b" : "w");
  const over = legal.length === 0;
  const status = over
    ? inCheck
      ? (turn === "w"
          ? t("চেকমেট — কালো জিতেছে!", "Checkmate — Black wins!")
          : t("চেকমেট — সাদা জিতেছে!", "Checkmate — White wins!"))
      : t("ড্র (stalemate) — আর চাল নেই।", "Draw (stalemate) — no legal moves.")
    : `${turn === "w" ? t("সাদার চাল", "White to move") : t("কালোর চাল", "Black to move")}${inCheck ? t(" · চেক!", " · Check!") : ""}`;
  useEffect(() => {
    if (over && inCheck && turn === "b" && mode === "computer" && !scoredRef.current) {
      scoredRef.current = true;
      onWin(500);
    }
  }, [over, inCheck, turn, mode]); // eslint-disable-line
  const doMove = (from: number, to: number, current: ChessPiece[]) => {
    setHistory((h) => [...h, current]);
    const next = chessApply(current, from, to);
    setBoard(next);
    setSelected(null);
    setTurn((prev) => (prev === "w" ? "b" : "w"));
    return next;
  };
  const tap = (sq: number) => {
    if (over) return;
    if (mode === "computer" && turn !== "w") return;
    if (selected !== null && legal.some((m) => m.from === selected && m.to === sq)) {
      const next = doMove(selected, sq, board);
      if (mode === "computer") {
        window.setTimeout(() => {
          const replies = chessLegal(next, "b");
          if (replies.length === 0) return;
          const scored = replies.map((m) => {
            const captured = next[m.to];
            const after = chessApply(next, m.from, m.to);
            let value = captured ? (CHESS_VALUE[captured.toLowerCase()] ?? 0) * 10 : 0;
            value += Math.random() * 6;
            const whiteKing = after.findIndex((x) => x === "K");
            if (whiteKing >= 0 && chessAttacked(after, whiteKing, "b")) value += 4;
            return { m, value };
          }).sort((a, b) => b.value - a.value);
          const pick = Math.random() < 0.35
            ? replies[Math.floor(Math.random() * replies.length)]
            : scored[0]?.m;
          if (pick) doMove(pick.from, pick.to, next);
        }, 500);
      }
      return;
    }
    const piece = board[sq];
    setSelected(piece && chessColor(piece) === turn ? sq : null);
  };
  const reset = (nextMode = mode) => {
    setMode(nextMode);
    setBoard(CHESS_START.split("").map((c) => (c === "." ? null : c)));
    setTurn("w"); setSelected(null); setHistory([]); scoredRef.current = false;
  };
  const undo = () => {
    const steps = mode === "computer" ? 2 : 1;
    const target = history[history.length - steps] ?? history[0];
    if (!target) return;
    setBoard(target);
    setHistory((h) => h.slice(0, Math.max(0, h.length - steps)));
    setTurn(mode === "computer" ? "w" : turn === "w" ? "b" : "w");
    setSelected(null);
  };
  const legalTargets = selected === null ? [] : legal.filter((m) => m.from === selected).map((m) => m.to);
  return (
    <div>
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-[var(--brand-soft)] p-1" role="group" aria-label={t("দাবার ধরন", "Chess mode")}>
        {([
          ["computer", t("কম্পিউটারের সাথে (সহজ)", "Vs computer (easy)")],
          ["table", t("একই টেবিলে ২ জন", "Same table · 2 players")],
        ] as const).map(([m, label]) => (
          <button key={m} type="button" aria-pressed={mode === m} onClick={() => reset(m)}
            className={`min-h-11 rounded-lg px-2 py-2 text-sm font-semibold ${mode === m ? "bg-[var(--brand)] text-[var(--on-accent)]" : "text-[var(--brand-ink)]"}`}>
            {label}
          </button>
        ))}
      </div>
      <p className="mt-3 text-center text-base font-semibold text-[var(--brand-ink)]" role="status">{status}</p>
      <p className="text-center text-xs text-[var(--dim)]">
        {mode === "computer" ? t("আপনি সাদা। গুটিতে চাপ দিন, তারপর ঘরে চাপ দিন।", "You are White. Tap a piece, then tap a square.") : t("গুটিতে চাপ দিন, তারপর ঘরে চাপ দিন।", "Tap a piece, then tap a square.")}
      </p>
      <div className="mx-auto mt-3 grid w-full max-w-[380px] grid-cols-8 overflow-hidden rounded-xl border-2 border-[var(--brand)]" role="grid" aria-label={t("দাবার বোর্ড", "Chess board")}>
        {board.map((piece, sq) => {
          const row = Math.floor(sq / 8), col = sq % 8;
          const darkSq = (row + col) % 2 === 1;
          const isTarget = legalTargets.includes(sq);
          return (
            <button key={sq} type="button" onClick={() => tap(sq)}
              aria-label={`${"abcdefgh"[col]}${8 - row}${piece ? ` ${piece}` : ""}`}
              className={`relative flex aspect-square items-center justify-center text-2xl leading-none sm:text-2xl ${
                selected === sq ? "bg-[var(--sage)]" : darkSq ? "bg-[var(--brand-mid)]" : "bg-[var(--brand-soft)]"
              } ${piece && chessColor(piece) === "w" ? "text-white [text-shadow:0_0_3px_rgba(0,0,0,0.85)]" : "text-[#14201a]"}`}>
              {piece ? CHESS_GLYPH[piece] : ""}
              {isTarget && <span aria-hidden className="absolute h-3 w-3 rounded-full bg-[var(--brand-ink)]/60" />}
            </button>
          );
        })}
      </div>
      <div className="mt-3 flex justify-center gap-2">
        <button type="button" onClick={undo} disabled={history.length === 0}
          className="min-h-12 rounded-xl border border-[var(--brand-line)] bg-white px-5 font-bold text-[var(--brand-ink)] disabled:opacity-40">
          {t("চাল ফেরত", "Undo")}
        </button>
        <button type="button" onClick={() => reset()}
          className="min-h-12 rounded-xl bg-[var(--brand)] px-5 font-bold text-[var(--on-accent)]">
          {t("নতুন খেলা", "New game")}
        </button>
      </div>
    </div>
  );
}

/* Ludo: 2–4 players, same table or vs computer. Quick waiting version —
   2 tokens each; first to bring both home wins. Capture, safe stars,
   six to leave base and extra turn on six/capture/finish. */
const LUDO_PATH: Array<[number, number]> = [
  [6,0],[6,1],[6,2],[6,3],[6,4],[6,5],[5,6],[4,6],[3,6],[2,6],[1,6],[0,6],[0,7],[0,8],
  [1,8],[2,8],[3,8],[4,8],[5,8],[6,9],[6,10],[6,11],[6,12],[6,13],[6,14],[7,14],[8,14],
  [8,13],[8,12],[8,11],[8,10],[8,9],[9,8],[10,8],[11,8],[12,8],[13,8],[14,8],[14,7],[14,6],
  [13,6],[12,6],[11,6],[10,6],[9,6],[8,5],[8,4],[8,3],[8,2],[8,1],[8,0],[7,0],
];
const LUDO_STARTS = [1, 14, 27, 40];
const LUDO_SAFE = new Set([1, 8, 14, 22, 27, 34, 40, 46]);
const LUDO_HOME: Array<Array<[number, number]>> = [
  [[7,1],[7,2],[7,3],[7,4],[7,5]],
  [[1,7],[2,7],[3,7],[4,7],[5,7]],
  [[7,13],[7,12],[7,11],[7,10],[7,9]],
  [[13,7],[12,7],[11,7],[10,7],[9,7]],
];
const LUDO_BASE: Array<Array<[number, number]>> = [
  [[2,2],[2,3]], [[2,11],[2,12]], [[11,11],[11,12]], [[11,2],[11,3]],
];
const LUDO_COLORS = ["#b03a2e", "#1e8449", "#9a7d0a", "#2471a3"];
const LUDO_NAMES_BN = ["লাল", "সবুজ", "হলুদ", "নীল"];
const LUDO_NAMES_EN = ["Red", "Green", "Yellow", "Blue"];
const DICE_FACES = ["⚀", "⚁", "⚂", "⚃", "⚄", "⚅"];
function LudoGame({ onWin }: { onWin: (score: number) => void }) {
  const { lang, t } = useLang();
  const [playerCount, setPlayerCount] = useState(2);
  const [vsComputer, setVsComputer] = useState(true);
  const [started, setStarted] = useState(false);
  const [tokens, setTokens] = useState<number[][]>([[ -1, -1 ], [ -1, -1 ]]);
  const [turn, setTurn] = useState(0);
  const [dice, setDice] = useState<number | null>(null);
  const [winner, setWinner] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  const scoredRef = useRef(false);
  const names = lang === "bn" ? LUDO_NAMES_BN : LUDO_NAMES_EN;
  const isBot = (p: number) => vsComputer && p > 0;
  const movable = (state: number[][], p: number, roll: number) =>
    (state[p] ?? []).map((pos, i) => ({ pos, i })).filter(({ pos }) =>
      pos === -1 ? roll === 6 : pos + roll <= 56).map(({ i }) => i);
  const start = () => {
    setTokens(Array.from({ length: playerCount }, () => [-1, -1]));
    setTurn(0); setDice(null); setWinner(null); setMessage(""); scoredRef.current = false;
    setStarted(true);
  };
  const applyMove = (state: number[][], p: number, tokenIdx: number, roll: number) => {
    const next = state.map((row) => [...row]);
    const row = next[p];
    if (!row) return { next, extra: false, won: false };
    const from = row[tokenIdx] ?? -1;
    const to = from === -1 ? 0 : from + roll;
    row[tokenIdx] = to;
    let captured = false;
    if (to >= 0 && to <= 50) {
      const global = ((LUDO_STARTS[p] ?? 0) + to) % 52;
      if (!LUDO_SAFE.has(global)) {
        next.forEach((other, op) => {
          if (op === p) return;
          other.forEach((pos, oi) => {
            if (pos >= 0 && pos <= 50 && ((LUDO_STARTS[op] ?? 0) + pos) % 52 === global) {
              other[oi] = -1; captured = true;
            }
          });
        });
      }
    }
    const won = row.every((pos) => pos === 56);
    return { next, extra: roll === 6 || captured || to === 56, won, captured };
  };
  const afterMove = (p: number, result: ReturnType<typeof applyMove>) => {
    setTokens(result.next);
    setDice(null);
    if (result.won) {
      setWinner(p);
      setMessage(p === 0 && vsComputer
        ? t("আপনি জিতেছেন! স্কোর সেভ হয়েছে।", "You win! Score saved.")
        : t(`${names[p]} জিতেছে!`, `${names[p]} wins!`));
      if (p === 0 && vsComputer && !scoredRef.current) {
        scoredRef.current = true;
        onWin(200 + playerCount * 100);
      }
      return;
    }
    setMessage(result.captured ? t("গুটি কেটেছে! আবার চাল।", "Captured! Roll again.") : "");
    if (!result.extra) setTurn((p + 1) % playerCount);
  };
  const rollDice = () => {
    if (dice !== null || winner !== null) return;
    const roll = 1 + Math.floor(Math.random() * 6);
    const options = movable(tokens, turn, roll);
    if (options.length === 0) {
      setDice(roll);
      setMessage(t(`${names[turn]}: ${roll} — চাল দেওয়ার গুটি নেই।`, `${names[turn]} rolled ${roll} — no token can move.`));
      window.setTimeout(() => { setDice(null); if (roll !== 6) setTurn((turn + 1) % playerCount); }, 900);
      return;
    }
    setDice(roll);
    setMessage("");
    if (options.length === 1 && !isBot(turn)) {
      const only = options[0] ?? 0;
      window.setTimeout(() => afterMove(turn, applyMove(tokens, turn, only, roll)), 350);
    }
  };
  const tapToken = (tokenIdx: number) => {
    if (dice === null || winner !== null || isBot(turn)) return;
    if (!movable(tokens, turn, dice).includes(tokenIdx)) return;
    afterMove(turn, applyMove(tokens, turn, tokenIdx, dice));
  };
  useEffect(() => {
    if (!started || winner !== null || !isBot(turn)) return;
    const timer = window.setTimeout(() => {
      if (dice === null) { rollDice(); return; }
      const options = movable(tokens, turn, dice);
      if (options.length === 0) return;
      const best = options.sort((a, b) => {
        const score = (idx: number) => {
          const pos = tokens[turn]?.[idx] ?? -1;
          const r = applyMove(tokens, turn, idx, dice);
          return (r.captured ? 100 : 0) + (pos === -1 ? 50 : pos);
        };
        return score(b) - score(a);
      })[0] ?? 0;
      afterMove(turn, applyMove(tokens, turn, best, dice));
    }, 800);
    return () => window.clearTimeout(timer);
  }, [started, turn, dice, tokens, winner]); // eslint-disable-line
  const cellOf = (p: number, pos: number, tokenIdx: number): [number, number] => {
    if (pos === -1) return LUDO_BASE[p]?.[tokenIdx] ?? [0, 0];
    if (pos === 56) return [7, 7];
    if (pos > 50) return LUDO_HOME[p]?.[pos - 51] ?? [7, 7];
    return LUDO_PATH[((LUDO_STARTS[p] ?? 0) + pos) % 52] ?? [7, 7];
  };
  if (!started) {
    return (
      <div>
        <p className="text-sm text-[var(--dim)]">
          {t("দ্রুত Ludo — প্রতিজনের ২টি গুটি, দুটোই ঘরে পৌঁছালে জয়। ছয় পেলে গুটি বের হবে।",
             "Quick Ludo — 2 tokens each, bring both home to win. Roll a six to leave base.")}
        </p>
        <p className="mt-3 text-sm font-semibold text-[var(--brand-ink)]">{t("কয়জন খেলবেন?", "How many players?")}</p>
        <div className="mt-1.5 grid grid-cols-3 gap-1 rounded-xl bg-[var(--brand-soft)] p-1" role="group" aria-label={t("খেলোয়াড় সংখ্যা", "Player count")}>
          {[2, 3, 4].map((n) => (
            <button key={n} type="button" aria-pressed={playerCount === n} onClick={() => setPlayerCount(n)}
              className={`min-h-11 rounded-lg py-2 font-bold ${playerCount === n ? "bg-[var(--brand)] text-[var(--on-accent)]" : "text-[var(--brand-ink)]"}`}>
              {n} {t("জন", "players")}
            </button>
          ))}
        </div>
        <div className="mt-2 grid grid-cols-2 gap-1 rounded-xl bg-[var(--brand-soft)] p-1" role="group" aria-label={t("Ludo ধরন", "Ludo mode")}>
          {([
            [true, t("কম্পিউটারের সাথে", "Vs computer")],
            [false, t("একই টেবিলে সবাই", "Same table")],
          ] as const).map(([value, label]) => (
            <button key={String(value)} type="button" aria-pressed={vsComputer === value} onClick={() => setVsComputer(value)}
              className={`min-h-11 rounded-lg px-2 py-2 text-sm font-semibold ${vsComputer === value ? "bg-[var(--brand)] text-[var(--on-accent)]" : "text-[var(--brand-ink)]"}`}>
              {label}
            </button>
          ))}
        </div>
        <button type="button" onClick={start}
          className="mt-4 min-h-14 w-full rounded-xl bg-[var(--brand)] text-lg font-bold text-[var(--on-accent)]">
          {t("Ludo শুরু করুন", "Start Ludo")}
        </button>
      </div>
    );
  }
  const options = dice === null ? [] : movable(tokens, turn, dice);
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-base font-bold" style={{ color: LUDO_COLORS[turn] }} role="status">
          {winner !== null ? message : `${names[turn]}${isBot(turn) ? t(" (কম্পিউটার)", " (computer)") : ""} — ${t("চাল", "to move")}`}
        </p>
        <span className="text-4xl leading-none" aria-label={dice ? `${t("ছক্কা", "Dice")} ${dice}` : t("ছক্কা", "Dice")}>
          {dice ? DICE_FACES[dice - 1] : "⚄"}
        </span>
      </div>
      {message && winner === null && <p className="mt-1 text-sm font-medium text-[var(--brand-ink)]" role="status">{message}</p>}
      <div className="relative mx-auto mt-3 aspect-square w-full max-w-[380px] rounded-xl border-2 border-[var(--brand-line)] bg-white"
        role="grid" aria-label={t("Ludo বোর্ড", "Ludo board")}>
        {LUDO_PATH.map(([r, c], i) => (
          <span key={i} aria-hidden className="absolute rounded-[2px] border border-[var(--brand-line)]"
            style={{
              top: `${(r / 15) * 100}%`, left: `${(c / 15) * 100}%`, width: `${100 / 15}%`, height: `${100 / 15}%`,
              background: LUDO_STARTS.includes(i) ? LUDO_COLORS[LUDO_STARTS.indexOf(i)] : LUDO_SAFE.has(i) ? "var(--brand-soft)" : "#fff",
              opacity: LUDO_STARTS.includes(i) ? 0.35 : 1,
            }} />
        ))}
        {LUDO_HOME.map((cells, p) => cells.map(([r, c], i) => (
          <span key={`${p}-${i}`} aria-hidden className="absolute rounded-[2px] border border-white"
            style={{ top: `${(r / 15) * 100}%`, left: `${(c / 15) * 100}%`, width: `${100 / 15}%`, height: `${100 / 15}%`, background: LUDO_COLORS[p], opacity: 0.3 }} />
        )))}
        <span aria-hidden className="absolute flex items-center justify-center text-lg"
          style={{ top: `${(6 / 15) * 100}%`, left: `${(6 / 15) * 100}%`, width: `${300 / 15}%`, height: `${300 / 15}%` }}>🏠</span>
        {tokens.map((row, p) => row.map((pos, tokenIdx) => {
          const [r, c] = cellOf(p, pos, tokenIdx);
          const canMove = p === turn && options.includes(tokenIdx) && !isBot(turn) && winner === null;
          return (
            <button key={`${p}-${tokenIdx}`} type="button" disabled={!canMove}
              aria-label={`${names[p]} ${t("গুটি", "token")} ${tokenIdx + 1}${canMove ? t(" — চাল দিন", " — tap to move") : ""}`}
              onClick={() => tapToken(tokenIdx)}
              className={`absolute z-10 flex items-center justify-center rounded-full border-2 border-white text-xs font-extrabold text-white shadow ${canMove ? "motion-safe:animate-bounce ring-2 ring-[var(--brand-ink)]" : ""}`}
              style={{
                top: `calc(${(r / 15) * 100}% + 1px)`, left: `calc(${(c / 15) * 100}% + 1px)`,
                width: `calc(${100 / 15}% - 2px)`, height: `calc(${100 / 15}% - 2px)`,
                background: LUDO_COLORS[p], minHeight: 0,
              }}>
              {tokenIdx + 1}
            </button>
          );
        }))}
      </div>
      <div className="mt-3 flex gap-2">
        <button type="button" onClick={rollDice}
          disabled={dice !== null || winner !== null || isBot(turn)}
          className="min-h-14 flex-1 rounded-xl bg-[var(--brand)] text-lg font-bold text-[var(--on-accent)] disabled:opacity-40">
          {isBot(turn) && winner === null ? t("কম্পিউটার খেলছে…", "Computer is playing…")
            : dice !== null ? t("গুটিতে চাপ দিন", "Tap a token to move")
            : t("ছক্কা ফেলুন", "Roll the dice")}
        </button>
        <button type="button" onClick={() => setStarted(false)}
          className="min-h-14 rounded-xl border border-[var(--brand-line)] bg-white px-4 font-bold text-[var(--brand-ink)]">
          {t("নতুন খেলা", "New game")}
        </button>
      </div>
      <p className="mt-2 text-center text-xs text-[var(--dim)]">
        {tokens.map((row, p) => `${names[p]}: ${row.filter((x) => x === 56).length}/2 ${t("ঘরে", "home")}`).join(" · ")}
      </p>
    </div>
  );
}

function TapRace({ onFinish }: { onFinish: (score: number) => void }) {
  const [taps, setTaps] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  useEffect(() => {
    if (secondsLeft === null) return;
    if (secondsLeft <= 0) { onFinish(taps); return; }
    const t = setTimeout(() => setSecondsLeft((s) => (s === null ? null : s - 1)), 1000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [secondsLeft]);
  const running = secondsLeft !== null && secondsLeft > 0;
  return (
    <div className="text-center">
      <p className="text-sm text-[var(--dim)]">Tap race — as many taps as you can in 10 seconds. Everyone at the table plays on their own phone.</p>
      <p className="mt-2 text-3xl font-bold text-[var(--brand-ink)]" aria-label="Tap count">{taps}</p>
      <p className="text-sm text-[var(--dim)]">{running ? `${secondsLeft}s left` : secondsLeft === 0 ? "Time up — score saved." : "Ready when you are"}</p>
      {running ? (
        <button
          type="button"
          aria-label="Tap"
          onClick={() => setTaps((t) => t + 1)}
          className="mt-3 h-24 w-24 rounded-full bg-[var(--brand)] text-lg font-bold text-[var(--on-accent)] active:bg-[var(--brand-mid)]"
        >
          Tap
        </button>
      ) : (
        <button
          type="button"
          onClick={() => { setTaps(0); setSecondsLeft(10); }}
          className="mt-3 rounded-lg bg-[var(--brand)] px-5 py-3 font-semibold text-[var(--on-accent)]"
        >
          {secondsLeft === 0 ? "Play again" : "Start tap race"}
        </button>
      )}
    </div>
  );
}

function QuizGame({ onFinish }: { onFinish: (score: number) => void }) {
  const [idx, setIdx] = useState(0);
  const [correct, setCorrect] = useState(0);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [finished, setFinished] = useState<number | null>(null);

  const start = () => { setIdx(0); setCorrect(0); setFinished(null); setStartedAt(Date.now()); };
  const answer = (choice: number) => {
    const q = QUIZ[idx]!;
    const nextCorrect = correct + (choice === q.answer ? 1 : 0);
    if (idx + 1 >= QUIZ.length) {
      const seconds = Math.max(1, Math.round((Date.now() - (startedAt ?? Date.now())) / 1000));
      const score = nextCorrect * 100 + Math.max(0, 60 - seconds);
      setCorrect(nextCorrect);
      setFinished(score);
      onFinish(score);
    } else {
      setCorrect(nextCorrect);
      setIdx(idx + 1);
    }
  };

  if (startedAt === null) {
    return (
      <div className="text-center">
        <p className="text-sm text-[var(--dim)]">Five questions, faster answers score more. Your score plays for Table ranking — leading table gets a free dessert.</p>
        <button type="button" onClick={start} className="mt-3 rounded-lg bg-[var(--brand)] px-5 py-3 font-semibold text-[var(--on-accent)]">Start quiz</button>
      </div>
    );
  }
  if (finished !== null) {
    return (
      <div className="text-center">
        <p className="text-lg font-semibold text-[var(--brand-ink)]">{correct}/{QUIZ.length} correct · {finished} points</p>
        <button type="button" onClick={start} className="mt-3 rounded-lg border border-[var(--brand)] px-5 py-2.5 font-semibold text-[var(--brand-ink)]">Play again</button>
      </div>
    );
  }
  const q = QUIZ[idx]!;
  return (
    <div>
      <p className="text-xs font-semibold uppercase tracking-widest text-[var(--dim)]">Question {idx + 1} of {QUIZ.length}</p>
      <p className="font-serif-display mt-1 text-lg font-bold text-[var(--brand-ink)]">{q.q}</p>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        {q.options.map((opt, i) => (
          <button
            key={opt}
            type="button"
            onClick={() => answer(i)}
            className="rounded-lg border border-[var(--brand-line)] bg-white px-4 py-3 text-left font-medium text-[var(--brand-ink)]"
          >
            {opt}
          </button>
        ))}
      </div>
    </div>
  );
}

/* ---------------- Billing panel (customer + manager) ---------------- */

/* Anonymous suggestions: no login, no name/phone required. Restaurant
   feedback goes privately to the manager; site suggestions go to the
   Ei Bhai owner. Contact is optional, only if the customer chooses. */
function SuggestionSheet({
  restaurantId, tableNo, restaurantName, open, onClose,
}: {
  restaurantId: number; tableNo: number; restaurantName: string;
  open: boolean; onClose: () => void;
}) {
  const { t } = useLang();
  const tableToken = useTableToken();
  const [category, setCategory] = useState<"restaurant" | "platform">("restaurant");
  const [rating, setRating] = useState(0);
  const [message, setMessage] = useState("");
  const [contact, setContact] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const submit = useMutation({
    mutationFn: () => api.submitSuggestion({
      restaurantId, category, rating, message: message.trim(),
      contact: contact.trim(), tableNo, tableToken,
    }),
    onSuccess: () => { setDone(true); setMessage(""); setContact(""); setRating(0); },
    onError: (e) => setError(e instanceof Error ? e.message : t("পাঠানো যায়নি, আবার চেষ্টা করুন।", "Could not send, please try again.")),
  });
  return (
    <MoreSheet open={open} onClose={onClose} title={t("পরামর্শ দিন (নাম ছাড়াই)", "Give a suggestion (anonymous)")}>
      {done ? (
        <div className="py-2 text-center">
          <p role="status" className="rounded-xl bg-[var(--brand-soft)] px-4 py-4 font-medium text-[var(--brand-ink)]">
            {t("ধন্যবাদ! আপনার পরামর্শ পৌঁছে গেছে — নাম ছাড়াই।", "Thank you! Your suggestion has been sent — anonymously.")}
          </p>
          <button type="button" onClick={() => { setDone(false); onClose(); }}
            className="mt-4 min-h-12 w-full rounded-xl bg-[var(--brand)] px-5 font-semibold text-[var(--on-accent)]">
            {t("ঠিক আছে", "Done")}
          </button>
        </div>
      ) : (
        <form onSubmit={(e) => {
          e.preventDefault();
          if (message.trim().length < 3) {
            setError(t("আরেকটু লিখুন, তাহলে আমরা কাজে লাগাতে পারব।", "Please write a little more so we can act on it."));
            return;
          }
          setError("");
          submit.mutate();
        }}>
          <p className="text-sm text-[var(--dim)]">
            {t("Login, নাম বা ফোন নম্বর লাগবে না। আপনার পরিচয় কেউ দেখতে পাবে না।",
               "No login, name or phone number needed. Nobody will see who you are.")}
          </p>
          <fieldset className="mt-4">
            <legend className="text-sm font-semibold text-[var(--brand-ink)]">{t("পরামর্শটা কার জন্য?", "Who is this suggestion for?")}</legend>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <button type="button" aria-pressed={category === "restaurant"} onClick={() => setCategory("restaurant")}
                className={`min-h-12 rounded-xl border px-3 py-2.5 text-sm font-semibold ${category === "restaurant" ? "border-[var(--brand)] bg-[var(--brand)] text-[var(--on-accent)]" : "border-[var(--brand-line)] bg-white text-[var(--brand-ink)]"}`}>
                {t(`এই রেস্টুরেন্ট (${restaurantName})`, `This restaurant (${restaurantName})`)}
              </button>
              <button type="button" aria-pressed={category === "platform"} onClick={() => setCategory("platform")}
                className={`min-h-12 rounded-xl border px-3 py-2.5 text-sm font-semibold ${category === "platform" ? "border-[var(--brand)] bg-[var(--brand)] text-[var(--on-accent)]" : "border-[var(--brand-line)] bg-white text-[var(--brand-ink)]"}`}>
                {t("এই ভাই site/app", "The Ei Bhai site/app")}
              </button>
            </div>
            <p className="mt-1.5 text-xs text-[var(--dim)]">
              {category === "restaurant"
                ? t("শুধু এই রেস্টুরেন্টের manager দেখতে পাবেন (private)।", "Only this restaurant's manager will see it (private).")
                : t("শুধু এই ভাই-এর মালিক দেখতে পাবেন — রেস্টুরেন্ট দেখতে পাবে না।", "Only the Ei Bhai owner will see it — the restaurant cannot.")}
            </p>
          </fieldset>
          <div className="mt-4">
            <span className="text-sm font-semibold text-[var(--brand-ink)]">{t("রেটিং (ইচ্ছা হলে)", "Rating (optional)")}</span>
            <div className="mt-1 flex gap-1" role="radiogroup" aria-label={t("রেটিং", "Rating")}>
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} type="button" role="radio" aria-checked={rating === n}
                  aria-label={`${n} ${t("স্টার", "star")}`}
                  onClick={() => setRating(rating === n ? 0 : n)} className="min-h-12 min-w-12 text-3xl leading-none">
                  <span className={n <= rating ? "text-[var(--brand)]" : "text-[var(--brand-line)]"}>★</span>
                </button>
              ))}
            </div>
          </div>
          <label htmlFor="suggestion-message" className="mt-2 block text-sm font-semibold text-[var(--brand-ink)]">
            {t("আপনার পরামর্শ", "Your suggestion")}
          </label>
          <textarea id="suggestion-message" aria-label={t("আপনার পরামর্শ", "Your suggestion")}
            {...FIELDS.submitSuggestion.message}
            value={message} onChange={(e) => setMessage(e.target.value)} rows={4}
            placeholder={t("কী ভালো লাগল, কী বদলালে ভালো হবে — লিখুন…", "What you liked, what could be better — write here…")}
            className="mt-1.5 w-full rounded-lg border border-[var(--brand-line)] px-3 py-2.5" />
          <label htmlFor="suggestion-contact" className="mt-3 block text-sm font-semibold text-[var(--brand-ink)]">
            {t("যোগাযোগ (শুধু আপনি চাইলে)", "Contact (only if you wish)")}
          </label>
          <input id="suggestion-contact" aria-label={t("যোগাযোগ, ঐচ্ছিক", "Contact, optional")}
            {...FIELDS.submitSuggestion.contact}
            value={contact} onChange={(e) => setContact(e.target.value)}
            placeholder={t("ফোন/ইমেইল — না দিলেও চলবে", "Phone/email — fine to leave blank")}
            className="mt-1.5 w-full rounded-lg border border-[var(--brand-line)] px-3 py-2.5" />
          {error && <p role="alert" className="mt-2 text-sm font-medium text-[#b91c1c]">{error}</p>}
          <button type="submit" disabled={submit.isPending}
            className="mt-4 min-h-12 w-full rounded-xl bg-[var(--brand)] px-5 font-semibold text-[var(--on-accent)] disabled:opacity-50">
            {submit.isPending ? t("পাঠানো হচ্ছে…", "Sending…") : t("নাম ছাড়াই পাঠান", "Send anonymously")}
          </button>
        </form>
      )}
    </MoreSheet>
  );
}

type Suggestion = ManagerState["suggestions"][number];
function SuggestionInbox({
  suggestions, restaurantId, pin, scope, title, emptyText,
}: {
  suggestions: Suggestion[]; restaurantId: number; pin: string;
  scope: "manager" | "platform"; title: string; emptyText: string;
}) {
  const { t } = useLang();
  const queryClient = useQueryClient();
  const [error, setError] = useState("");
  const update = useMutation({
    mutationFn: (args: { id: number; status: "seen" | "resolved" }) =>
      api.updateSuggestionStatus({ restaurantId, pin, scope, ...args }),
    onSuccess: () => { setError(""); void queryClient.invalidateQueries(); },
    onError: (e) => setError(e instanceof Error ? e.message : "Could not update."),
  });
  const newCount = suggestions.filter((x) => x.status === "new").length;
  return (
    <section aria-label={title} className="mt-6 rounded-xl border border-[var(--brand-line)] bg-white p-4">
      <h3 className="font-serif-display text-lg font-bold text-[var(--brand-ink)]">
        {title}{newCount > 0 ? ` · ${newCount} ${t("নতুন", "new")}` : ""}
      </h3>
      <p className="mt-0.5 text-xs text-[var(--dim)]">
        {t("নাম ছাড়া পাঠানো — customer-এর পরিচয় সংগ্রহ করা হয় না।", "Sent anonymously — no customer identity is collected.")}
      </p>
      {error && <p role="alert" className="mt-2 text-sm font-medium text-[#b91c1c]">{error}</p>}
      {suggestions.length === 0 ? (
        <p className="mt-2 text-sm text-[var(--dim)]">{emptyText}</p>
      ) : (
        <ul className="mt-3 space-y-3">
          {suggestions.slice(0, 20).map((x) => (
            <li key={x.id} className={`rounded-xl border p-3.5 text-sm ${x.status === "new" ? "border-[var(--brand)] bg-[var(--brand-soft)]" : "border-[var(--brand-line)]"}`}>
              <p className="flex flex-wrap items-center gap-2">
                {x.rating > 0 && <strong className="text-[var(--brand)]">{"★".repeat(x.rating)}{"☆".repeat(5 - x.rating)}</strong>}
                <span className="rounded-full bg-white px-2 py-0.5 text-xs font-bold text-[var(--brand-ink)] ring-1 ring-[var(--brand-line)]">
                  {x.status === "new" ? t("নতুন", "New") : x.status === "seen" ? t("দেখা হয়েছে", "Seen") : t("সমাধান হয়েছে", "Resolved")}
                </span>
                {scope === "platform" && x.restaurantName && <span className="text-xs text-[var(--dim)]">{t("যে রেস্টুরেন্ট থেকে", "via")} {x.restaurantName}</span>}
                <span className="text-xs text-[var(--dim)]">{fmtDT(x.createdAt)}</span>
              </p>
              <p className="mt-1.5 leading-relaxed">{x.message}</p>
              {x.contact && (
                <p className="mt-1 text-xs text-[var(--dim)]">
                  {t("customer নিজে যোগাযোগ দিয়েছেন", "contact left by customer")}: <strong className="text-[var(--brand-ink)]">{x.contact}</strong>
                </p>
              )}
              {x.status !== "resolved" && (
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {x.status === "new" && (
                    <button type="button" disabled={update.isPending}
                      onClick={() => update.mutate({ id: x.id, status: "seen" })}
                      className="min-h-11 rounded-lg border border-[var(--brand)] bg-white px-4 py-2 font-semibold text-[var(--brand-ink)] disabled:opacity-50">
                      {t("দেখেছি", "Mark seen")}
                    </button>
                  )}
                  <button type="button" disabled={update.isPending}
                    onClick={() => update.mutate({ id: x.id, status: "resolved" })}
                    className="min-h-11 rounded-lg bg-[var(--brand)] px-4 py-2 font-semibold text-[var(--on-accent)] disabled:opacity-50">
                    {t("সমাধান হয়েছে", "Mark resolved")}
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function ReviewWidget({ restaurantId, tableNo }: { restaurantId: number; tableNo: number }) {
  const tableToken = useTableToken();
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [done, setDone] = useState(false);
  const submit = useMutation({
    mutationFn: () => api.submitReview({ restaurantId, tableNo, rating, comment: comment.trim(), tableToken }),
    onSuccess: () => setDone(true),
  });
  if (done) {
    return (
      <p role="status" className="mt-4 rounded-xl bg-[var(--brand-soft)] px-4 py-3 text-sm font-medium text-[var(--brand-ink)]">
        Thank you for your feedback!
      </p>
    );
  }
  return (
    <section aria-label="Rate your experience" className="mt-4 rounded-xl border border-[var(--brand-line)] bg-white p-4">
      <h3 className="font-serif-display text-lg font-bold text-[var(--brand-ink)]">How was your food?</h3>
      <div className="mt-2 flex gap-1" role="radiogroup" aria-label="Star rating">
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} star${n > 1 ? "s" : ""}`}
            onClick={() => setRating(n)} className="min-h-12 min-w-12 text-3xl leading-none">
            <span className={n <= rating ? "text-[var(--brand)]" : "text-[var(--brand-line)]"}>★</span>
          </button>
        ))}
      </div>
      <input
        aria-label="Review comment (optional)"
        {...FIELDS.submitReview.comment}
        value={comment}
        onChange={(e) => setComment(e.target.value)}
        placeholder="Anything to tell the manager? (optional, private)"
        className="mt-2 w-full rounded-lg border border-[var(--brand-line)] px-3 py-2.5"
      />
      <button type="button" disabled={rating === 0 || submit.isPending} onClick={() => submit.mutate()}
        className="mt-3 w-full rounded-lg bg-[var(--brand)] py-3 font-semibold text-[var(--on-accent)] disabled:opacity-50">
        {submit.isPending ? "Sending…" : "Send feedback"}
      </button>
      {submit.error && <p role="alert" className="mt-2 text-sm font-medium text-[var(--brand-ink)]">{submit.error instanceof Error ? submit.error.message : "Could not send."}</p>}
    </section>
  );
}

function BillPanel({
  restaurantId, brandName, logoUrl = "", orders, vatRate, serviceRate, tableNo,
  customerPhone = "",
  allowDiscount, managerPin = "", payment, portposInPlan = true, plan = "growth",
  onReceipt, onNotice, showRequestBill = false, billRequested = false, offers = [], charity, shares = [],
}: {
  restaurantId: number;
  brandName: string;
  logoUrl?: string;
  orders: Order[];
  vatRate: number;
  serviceRate: number;
  tableNo: number;
  customerPhone?: string;
  allowDiscount: boolean;
  managerPin?: string;
  payment?: CustomerState["payment"];
  portposInPlan?: boolean;
  plan?: Plan;
  onReceipt: (b: Bill, reprint?: boolean) => void;
  onNotice: (s: string) => void;
  showRequestBill?: boolean;
  billRequested?: boolean;
  offers?: CustomerState["offers"];
  charity?: { enabled: boolean; fundName: string; message: string };
  shares?: CustomerState["shares"];
}) {
  const queryClient = useQueryClient();
  const { t } = useLang();
  const tableToken = useTableToken();
  const isCustomer = !allowDiscount;
  const onlineEnabled = isCustomer && portposInPlan && (payment?.onlineEnabled ?? false);
  const [method, setMethod] = useState<Method>("Cash");
  const [payChoice, setPayChoice] = useState<"online" | "cash">(onlineEnabled ? "online" : "cash");
  const [tendered, setTendered] = useState("");
  const [discountPct, setDiscountPct] = useState("0");
  const [splitMode, setSplitMode] = useState<"people" | "items">("people");
  const [people, setPeople] = useState(2);
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [intent, setIntent] = useState<ApiResponse<typeof api, "createPortPosIntent"> | null>(null);
  const [checkoutMethod, setCheckoutMethod] = useState<"bkash" | "nagad" | "card" | "netbanking">("bkash");
  const [couponCode, setCouponCode] = useState("");
  const [tip, setTip] = useState(0);
  const [tipCustom, setTipCustom] = useState("");
  const [donation, setDonation] = useState(0);
  const [donationCustom, setDonationCustom] = useState("");
  const tipAmount = tipCustom ? Math.max(0, Number(tipCustom) || 0) : tip;
  const charityAmount = charity?.enabled ? (donationCustom ? Math.max(0, Number(donationCustom) || 0) : donation) : 0;

  const lines = useMemo(() => {
    const map = new Map<string, { name: string; price: number; qty: number; modifierLabel: string }>();
    for (const o of orders) for (const i of o.items) {
      const key = `${i.name}|${i.price}|${i.modifierLabel}`;
      const prev = map.get(key);
      if (prev) prev.qty += i.qty; else map.set(key, { ...i });
    }
    const parcelFees = orders.reduce((sum, o) => sum + o.parcelFee, 0);
    if (parcelFees > 0) {
      map.set(`Parcel / packaging fee|${parcelFees}`, {
        name: "Parcel / packaging fee", price: parcelFees, qty: 1, modifierLabel: "",
      });
    }
    return [...map.entries()].map(([key, v]) => ({ key, ...v }));
  }, [orders]);

  const subtotal = orders.reduce((s, o) => s + o.total, 0);
  const discount = allowDiscount ? Math.min(100, Math.max(0, Number(discountPct) || 0)) : 0;
  const baseMath = billMath(subtotal, vatRate, serviceRate, discount);
  const todayStr = new Date().toISOString().slice(0, 10);
  const validOffers = offers.filter((o) => o.active
    && (!o.validFrom || o.validFrom <= todayStr) && (!o.validTo || o.validTo >= todayStr)
    && subtotal >= o.minOrder);
  const offerValue = (o: CustomerState["offers"][number]) =>
    o.kind === "percent" ? Math.round((subtotal * Math.min(100, o.value)) / 100) : Math.min(subtotal, o.value);
  const appliedOffer = couponCode.trim()
    ? validOffers.find((o) => o.code.toUpperCase() === couponCode.trim().toUpperCase()) ?? null
    : validOffers.filter((o) => o.autoApply).sort((a, b) => offerValue(b) - offerValue(a))[0] ?? null;
  const couponDiscount = appliedOffer ? Math.min(baseMath.total, offerValue(appliedOffer)) : 0;
  const foodTotal = baseMath.total - couponDiscount;
  const math = { ...baseMath, discount: baseMath.discount + couponDiscount, total: foodTotal + tipAmount + charityAmount };
  const tenderedNum = Number(tendered) || 0;
  const effectiveMethod: Method = isCustomer ? "Cash" : method;
  const change = effectiveMethod === "Cash" ? tenderedNum - math.total : 0;
  const selectedSubtotal = lines
    .filter((l) => selected[l.key])
    .reduce((s, l) => s + l.qty * l.price, 0);
  const selectedShare = subtotal > 0 ? Math.round((selectedSubtotal / subtotal) * math.total) : 0;

  const settle = useMutation({
    mutationFn: () => api.settleBill({
      restaurantId, tableNo, customerPhone, method: effectiveMethod,
      tendered: effectiveMethod === "Cash" ? tenderedNum : 0,
      discountPct: discount,
      managerPin, tableToken,
      couponCode: couponCode.trim(), tipAmount, charityAmount,
    }),
    onSuccess: (r) => {
      if (r.pending || !r.bill) {
        onNotice("Cash pending — manager confirmation needed. Waiter/manager-কে cash দিন; তারা Done করলেই table close হবে।");
        return;
      }
      onNotice(`Bill settled — ${r.bill.invoiceNo}, ${money(r.bill.total)} via ${r.bill.method}.${tableNo > 0 ? ` ${tableName(tableNo)} session closed.` : " Parcel paid."}`);
      onReceipt(r.bill);
    },
    onError: (e) => onNotice(e instanceof Error ? e.message : "Payment failed."),
    onSettled: () => queryClient.invalidateQueries(),
  });
  const request = useMutation({
    mutationFn: () => api.requestBill({ restaurantId, tableNo, customerPhone, tableToken, managerPin }),
    onSuccess: () => onNotice("Bill requested — the manager has been notified."),
    onError: (e) => onNotice(e instanceof Error ? e.message : "Could not request the bill."),
    onSettled: () => queryClient.invalidateQueries(),
  });
  const startOnline = useMutation({
    mutationFn: () => api.createPortPosIntent({ restaurantId, tableNo, customerPhone, couponCode: couponCode.trim(), tipAmount, charityAmount, tableToken, managerPin }),
    onSuccess: (r) => setIntent(r),
    onError: (e) => onNotice(e instanceof Error ? e.message : "Could not start online payment."),
    onSettled: () => queryClient.invalidateQueries(),
  });
  const verifyOnline = useMutation({
    mutationFn: (outcome: "success" | "failed" | "cancelled") => {
      if (!intent) throw new Error("No payment in progress.");
      return api.verifyPortPosPayment({
        restaurantId,
        attemptId: intent.attemptId,
        tableNo,
        sessionToken: intent.sessionToken,
        invoiceNo: intent.invoiceNo,
        amount: intent.amount,
        outcome,
        method: checkoutMethod,
      });
    },
    onSuccess: (r) => {
      setIntent(null);
      onNotice(r.message);
      if (r.bill) onReceipt(r.bill);
    },
    onError: (e) => {
      setIntent(null);
      onNotice(e instanceof Error ? e.message : "Payment verification failed.");
    },
    onSettled: () => queryClient.invalidateQueries(),
  });

  const [payerName, setPayerName] = useState("");
  const [shareReceipt, setShareReceipt] = useState<string>("");
  const sharesPaid = (shares ?? []).reduce((sum, x) => sum + x.amount, 0);
  const remainingBalance = Math.max(0, foodTotal - sharesPaid);
  const myShare = splitMode === "people"
    ? Math.min(remainingBalance, Math.ceil(foodTotal / Math.max(1, people)))
    : Math.min(remainingBalance, selectedShare);
  const payShareCash = useMutation({
    mutationFn: () => api.settleShareCash({
      restaurantId, tableNo, customerPhone, payerName: payerName.trim(),
      amount: myShare, tipAmount, charityAmount, tableToken, managerPin,
    }),
    onSuccess: (r) => {
      onNotice(r.message);
      setShareReceipt(
        `${brandName} — share receipt\n${payerName.trim() || "Guest"} · ${tableName(tableNo)}\nShare ${money(r.share.amount)}${r.share.tipAmount ? ` + tip ${money(r.share.tipAmount)}` : ""}${r.share.charityAmount ? ` + donation ${money(r.share.charityAmount)}` : ""} · Cash\nRemaining balance ${money(r.remaining)}`,
      );
      if (r.bill) onReceipt(r.bill);
    },
    onError: (e) => onNotice(e instanceof Error ? e.message : "Share payment failed."),
    onSettled: () => queryClient.invalidateQueries(),
  });
  const payShareOnline = useMutation({
    mutationFn: () => api.createPortPosIntent({
      restaurantId, tableNo, customerPhone, couponCode: "",
      tipAmount, charityAmount, shareAmount: myShare, payerName: payerName.trim(),
      tableToken, managerPin,
    }),
    onSuccess: (r) => setIntent(r),
    onError: (e) => onNotice(e instanceof Error ? e.message : "Could not start online share payment."),
    onSettled: () => queryClient.invalidateQueries(),
  });

  return (
    <div className="mt-3 rounded-xl border border-[var(--brand-line)] bg-white p-4">
      {orders.some((o) => o.cashPending) && (
        <p role="status" className="mb-3 rounded-lg bg-[var(--brand)] px-4 py-3 font-semibold text-[var(--on-accent)]">
          Cash pending — manager confirmation needed. Cash পেলেই manager Done করবেন, তারপর table free হবে।
        </p>
      )}
      <ul className="space-y-1 text-sm">
        {lines.map((l) => (
          <li key={l.key} className="flex items-baseline justify-between gap-2">
            <span className="min-w-0">
              {splitMode === "items" && (
                <input
                  type="checkbox"
                  aria-label={`Include ${l.name} in my share`}
                  checked={!!selected[l.key]}
                  onChange={(e) => setSelected((s) => ({ ...s, [l.key]: e.target.checked }))}
                  className="mr-2 h-4 w-4 align-middle accent-[var(--brand)]"
                />
              )}
              {l.name}{l.modifierLabel ? ` (${l.modifierLabel})` : ""} <span className="text-[var(--dim)]">× {l.qty} @ {money(l.price)}</span>
            </span>
            <span className="font-medium">{money(l.qty * l.price)}</span>
          </li>
        ))}
      </ul>
      <dl className="mt-3 space-y-1 border-t border-dashed border-[var(--brand-line)] pt-3 text-sm">
        <div className="flex justify-between"><dt>{t("সাবটোটাল", "Subtotal")}</dt><dd>{money(subtotal)}</dd></div>
        <div className="flex justify-between text-[var(--dim)]"><dt>VAT ({vatRate}%)</dt><dd>{money(math.vat)}</dd></div>
        {serviceRate > 0 && (
          <div className="flex justify-between text-[var(--dim)]"><dt>Service charge ({serviceRate}%)</dt><dd>{money(math.service)}</dd></div>
        )}
        {discount > 0 && (
          <div className="flex justify-between text-[var(--dim)]"><dt>Discount ({discount}%)</dt><dd>−{money(baseMath.discount)}</dd></div>
        )}
        {appliedOffer && couponDiscount > 0 && (
          <div className="flex justify-between font-medium text-[var(--brand-ink)]">
            <dt>Offer{appliedOffer.code ? ` (${appliedOffer.code})` : ""}</dt><dd>−{money(couponDiscount)}</dd>
          </div>
        )}
        {tipAmount > 0 && (
          <div className="flex justify-between text-[var(--dim)]"><dt>Tip (staff-দের জন্য)</dt><dd>{money(tipAmount)}</dd></div>
        )}
        {charityAmount > 0 && (
          <div className="flex justify-between text-[var(--dim)]"><dt>{charity?.fundName ?? "মানবিক ফান্ড"} অনুদান</dt><dd>{money(charityAmount)}</dd></div>
        )}
        <div className="flex justify-between border-t border-[var(--brand-line)] pt-2 text-base font-bold text-[var(--brand-ink)]">
          <dt>Grand total</dt><dd>{money(math.total)}</dd>
        </div>
      </dl>

      {isCustomer && (
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className="rounded-lg border border-[var(--brand-line)] p-3">
            <p className="text-sm font-semibold text-[var(--brand-ink)]">Staff-কে tip দেবেন? (ঐচ্ছিক)</p>
            <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Tip amount">
              {[0, 20, 50, 100].map((v) => (
                <button key={v} type="button" aria-pressed={tip === v && !tipCustom}
                  onClick={() => { setTip(v); setTipCustom(""); }}
                  className={`min-h-11 rounded-lg px-3 text-sm font-semibold ${tip === v && !tipCustom ? "bg-[var(--brand)] text-[var(--on-accent)]" : "bg-[var(--brand-soft)] text-[var(--brand-ink)]"}`}>
                  {v === 0 ? "না" : `৳${v}`}
                </button>
              ))}
              <input aria-label="Custom tip amount" inputMode="numeric" value={tipCustom}
                onChange={(e) => setTipCustom(e.target.value)} placeholder="নিজের মতো ৳"
                className="min-h-11 w-28 rounded-lg border border-[var(--brand-line)] px-2 text-sm" />
            </div>
          </div>
          {charity?.enabled && (
            <div className="rounded-lg border border-dashed border-[var(--brand)] bg-[var(--brand-soft)] p-3">
              <p className="text-sm font-semibold text-[var(--brand-ink)]">{charity.fundName} — অনুদান (ঐচ্ছিক)</p>
              <p className="mt-0.5 text-xs text-[var(--dim)]">{charity.message}</p>
              <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Charity donation amount">
                {[0, 10, 20, 50].map((v) => (
                  <button key={v} type="button" aria-pressed={donation === v && !donationCustom}
                    onClick={() => { setDonation(v); setDonationCustom(""); }}
                    className={`min-h-11 rounded-lg px-3 text-sm font-semibold ${donation === v && !donationCustom ? "bg-[var(--brand)] text-[var(--on-accent)]" : "bg-white text-[var(--brand-ink)]"}`}>
                    {v === 0 ? "না" : `৳${v}`}
                  </button>
                ))}
                <input aria-label="Custom charity donation" inputMode="numeric" value={donationCustom}
                  onChange={(e) => setDonationCustom(e.target.value)} placeholder="নিজের মতো ৳"
                  className="min-h-11 w-28 rounded-lg border border-[var(--brand-line)] bg-white px-2 text-sm" />
              </div>
            </div>
          )}
        </div>
      )}

      {offers.length > 0 && (
        <div className="mt-4 rounded-lg border border-dashed border-[var(--brand)] bg-[var(--brand-soft)] p-3">
          <p className="text-sm font-semibold text-[var(--brand-ink)]">Offers</p>
          <ul className="mt-1 space-y-0.5 text-sm text-[var(--dim)]">
            {offers.filter((o) => o.active).map((o) => (
              <li key={o.id}>{o.title}{o.autoApply ? " · auto-applied when eligible" : o.code ? ` · code ${o.code}` : ""}</li>
            ))}
          </ul>
          <div className="mt-2 flex gap-2">
            <input
              aria-label="Coupon code"
              {...FIELDS.settleBill.couponCode}
              value={couponCode}
              onChange={(e) => setCouponCode(e.target.value)}
              placeholder="Coupon code"
              className="min-w-0 flex-1 rounded-lg border border-[var(--brand-line)] bg-white px-3 py-2 uppercase"
            />
            {couponCode.trim() && !appliedOffer && (
              <span className="self-center text-sm font-medium text-[var(--brand-ink)]">Not valid for this bill</span>
            )}
            {appliedOffer && couponCode.trim() && (
              <span className="self-center text-sm font-semibold text-[var(--brand-ink)]">Applied ✓</span>
            )}
          </div>
        </div>
      )}

      <div className="mt-4 rounded-lg bg-[var(--brand-soft)] p-3">
        <div className="flex items-center justify-between">
          <span className="text-sm font-semibold text-[var(--brand-ink)]">{t("বিল ভাগ করুন", "Split bill")}</span>
          <div className="flex rounded-full border border-[var(--brand-line)] bg-white p-0.5 text-xs font-medium">
            {(["people", "items"] as const).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={splitMode === m}
                onClick={() => setSplitMode(m)}
                className={`rounded-full px-3 py-1.5 ${splitMode === m ? "bg-[var(--brand)] text-[var(--on-accent)]" : "text-[var(--dim)]"}`}
              >
                {m === "people" ? "By people" : "By items"}
              </button>
            ))}
          </div>
        </div>
        {splitMode === "people" ? (
          <div className="mt-2 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <button type="button" aria-label="Fewer people" onClick={() => setPeople((p) => Math.max(1, p - 1))} className="flex h-11 w-11 items-center justify-center rounded-lg border border-[var(--brand-line)] bg-white"><Minus size={15} aria-hidden /></button>
              <span aria-label="Number of people" className="w-8 text-center font-semibold">{people}</span>
              <button type="button" aria-label="More people" onClick={() => setPeople((p) => Math.min(20, p + 1))} className="flex h-11 w-11 items-center justify-center rounded-lg bg-[var(--brand)] text-[var(--on-accent)]"><Plus size={15} aria-hidden /></button>
            </div>
            <p className="text-sm">Each pays <strong className="text-[var(--brand-ink)]">{money(Math.ceil(math.total / people))}</strong></p>
          </div>
        ) : (
          <p className="mt-2 text-sm text-[var(--dim)]">
            Tick your items above — your share (with VAT{serviceRate > 0 ? " & service" : ""}) is{" "}
            <strong className="text-[var(--brand-ink)]">{money(selectedShare)}</strong>
          </p>
        )}
        {isCustomer && (
          <div className="mt-3 border-t border-[var(--brand-line)] pt-3">
            <p className="text-sm">
              বাকি আছে <strong className="text-[var(--brand-ink)]">{money(remainingBalance)}</strong>
              {sharesPaid > 0 && <> · পরিশোধ হয়েছে {money(sharesPaid)}</>}
            </p>
            {(shares ?? []).length > 0 && (
              <ul className="mt-1 space-y-0.5 text-sm text-[var(--dim)]">
                {(shares ?? []).map((x) => (
                  <li key={x.id}>
                    ✓ {x.payerName || "Guest"} — {money(x.amount)} ({x.method})
                    {x.tipAmount > 0 ? ` + tip ${money(x.tipAmount)}` : ""}
                    {x.charityAmount > 0 ? ` + অনুদান ${money(x.charityAmount)}` : ""}
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-2 flex flex-wrap gap-2">
              <input aria-label="Your name for share payment" {...FIELDS.settleShareCash.payerName} value={payerName}
                onChange={(e) => setPayerName(e.target.value)} placeholder="আপনার নাম (ঐচ্ছিক)"
                className="min-h-11 min-w-0 flex-1 rounded-lg border border-[var(--brand-line)] bg-white px-3 text-sm" />
              <button type="button" disabled={myShare <= 0 || payShareCash.isPending}
                onClick={() => payShareCash.mutate()}
                className="min-h-11 rounded-lg bg-[var(--brand)] px-4 text-sm font-semibold text-[var(--on-accent)] disabled:opacity-50">
                আমার ভাগ {money(myShare)} — Cash
              </button>
              <button type="button" disabled={myShare <= 0 || !onlineEnabled || payShareOnline.isPending}
                onClick={() => payShareOnline.mutate()}
                className="min-h-11 rounded-lg border border-[var(--brand)] bg-white px-4 text-sm font-semibold text-[var(--brand-ink)] disabled:opacity-50">
                আমার ভাগ — PortPos online
              </button>
            </div>
            <p className="mt-1 text-xs text-[var(--dim)]">
              Tip/অনুদান উপরে বেছে নিলে আপনার ভাগের সঙ্গে যোগ হবে। সব ভাগ পরিশোধ হলে পুরো table invoice তৈরি হবে।
            </p>
            {shareReceipt && (
              <div className="print-sheet mt-3 rounded-lg border border-dashed border-[var(--brand-line)] bg-white p-3 text-sm">
                <pre className="whitespace-pre-wrap font-mono text-xs">{shareReceipt}</pre>
                <button type="button" onClick={() => window.print()}
                  className="no-print mt-2 text-sm font-semibold text-[var(--brand)] underline">
                  Share receipt print করুন
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {allowDiscount && (
        <div className="mt-3 flex items-center gap-2">
          <label htmlFor={`discount-${tableNo}`} className="text-sm font-medium">Discount %</label>
          <input
            id={`discount-${tableNo}`}
            aria-label="Discount percent" {...FIELDS.settleBill.discountPct}
            value={discountPct}
            onChange={(e) => setDiscountPct(e.target.value)}
            className="w-24 rounded-lg border border-[var(--brand-line)] px-3 py-2"
          />
        </div>
      )}

      {isCustomer ? (
        <fieldset className="mt-4">
          <legend className="text-sm font-semibold text-[var(--brand-ink)]">How would you like to pay?</legend>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <button
              type="button"
              aria-pressed={payChoice === "online"}
              disabled={!onlineEnabled}
              onClick={() => setPayChoice("online")}
              className={`rounded-lg px-3 py-3 text-left disabled:opacity-50 ${
                payChoice === "online" && onlineEnabled
                  ? "bg-[var(--brand)] text-[var(--on-accent)]"
                  : "border border-[var(--brand-line)] bg-white text-[var(--brand-ink)]"
              }`}
            >
              <span className="flex items-center gap-1.5 font-semibold">
                <CreditCard size={16} aria-hidden /> Pay online (PortPos)
              </span>
              <span className="mt-0.5 block text-xs opacity-80">bKash · Nagad · Card · Net banking</span>
            </button>
            <button
              type="button"
              aria-pressed={payChoice === "cash"}
              onClick={() => setPayChoice("cash")}
              className={`rounded-lg px-3 py-3 text-left ${
                payChoice === "cash"
                  ? "bg-[var(--brand)] text-[var(--on-accent)]"
                  : "border border-[var(--brand-line)] bg-white text-[var(--brand-ink)]"
              }`}
            >
              <span className="font-semibold">{t("Cash (নগদ)", "Cash")}</span>
              <span className="mt-0.5 block text-xs opacity-80">{t("Counter-এ / ওয়েটারকে দিন", "Pay at the counter / to the waiter")}</span>
            </button>
          </div>
          {!portposInPlan && (
            <p className="mt-2 text-xs text-[var(--dim)]">
              Online payment is on the Standard and Premium plans — this restaurant is on {planLabel(plan)}, so please pay in cash.
            </p>
          )}
          {portposInPlan && payment && !payment.onlineEnabled && (
            <p className="mt-2 text-xs text-[var(--dim)]">
              {payment.status === "live"
                ? "PortPos is configured for Live — online checkout opens from the production backend. Please pay in cash here, or ask the manager."
                : "PortPos is not connected yet for this restaurant. Please pay in cash, or ask the manager."}
            </p>
          )}
          {onlineEnabled && (
            <p className="mt-2 text-xs text-[var(--dim)]">
              Secure checkout by PortPos (Bangladesh Bank licensed, PCI DSS Level 1).
              Sandbox simulation — no real money moves in this demo.
            </p>
          )}
        </fieldset>
      ) : (
        <fieldset className="mt-4">
          <legend className="text-sm font-semibold text-[var(--brand-ink)]">Payment method (manager-recorded)</legend>
          <div className="mt-2 grid grid-cols-4 gap-2">
            {METHODS.map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={method === m}
                onClick={() => setMethod(m)}
                className={`rounded-lg py-2.5 text-sm font-semibold ${
                  method === m
                    ? "bg-[var(--brand)] text-[var(--on-accent)]"
                    : "border border-[var(--brand-line)] bg-white text-[var(--brand-ink)]"
                }`}
              >
                {m}
              </button>
            ))}
          </div>
          <p className="mt-2 text-xs text-[var(--dim)]">
            Customer online payments arrive verified through PortPos and appear in Payment records with txn id, fee and net.
          </p>
        </fieldset>
      )}

      {effectiveMethod === "Cash" && (!isCustomer || payChoice === "cash") && (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <label htmlFor={`tendered-${tableNo}`} className="text-sm font-medium">Cash tendered (৳)</label>
          <input
            id={`tendered-${tableNo}`}
            aria-label="Cash tendered in taka" {...FIELDS.settleBill.tendered}
            value={tendered}
            onChange={(e) => setTendered(e.target.value)}
            placeholder={String(math.total)}
            className="w-32 rounded-lg border border-[var(--brand-line)] px-3 py-2"
          />
          {tenderedNum > 0 && (
            <span className="text-sm">
              {change >= 0
                ? <>Change: <strong className="text-[var(--brand-ink)]">{money(change)}</strong></>
                : <span className="font-medium">Short by {money(-change)}</span>}
            </span>
          )}
        </div>
      )}

      <div className="mt-4 flex gap-2">
        {showRequestBill && (
          <button
            type="button"
            disabled={request.isPending || billRequested}
            onClick={() => request.mutate()}
            className="flex-1 rounded-lg border border-[var(--brand)] py-3 font-semibold text-[var(--brand-ink)] disabled:opacity-50"
          >
            {billRequested ? t("বিল চাওয়া হয়েছে ✓", "Bill requested ✓") : t("বিল চাই", "Request bill")}
          </button>
        )}
        {isCustomer && payChoice === "online" && onlineEnabled ? (
          <button
            type="button"
            disabled={startOnline.isPending}
            onClick={() => startOnline.mutate()}
            className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-[var(--brand)] py-3 font-semibold text-[var(--on-accent)] disabled:opacity-50"
          >
            <CreditCard size={16} aria-hidden />
            {startOnline.isPending ? "Opening secure checkout…" : `Pay online · ${money(math.total)}`}
          </button>
        ) : (
          <button
            type="button"
            disabled={settle.isPending || (effectiveMethod === "Cash" && tenderedNum < math.total)}
            onClick={() => settle.mutate()}
            className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-[var(--brand)] py-3 font-semibold text-[var(--on-accent)] disabled:opacity-50"
          >
            <CreditCard size={16} aria-hidden />
            {settle.isPending ? "Processing…" : `Pay ${money(math.total)} · ${effectiveMethod}`}
          </button>
        )}
      </div>

      {intent && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/60 p-4" role="dialog" aria-label="PortPos secure checkout (sandbox)">
          <div className="mx-auto max-w-sm rounded-2xl bg-white p-5 text-[#16211b] shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-widest text-[var(--dim)]">PortPos secure checkout</p>
                <p className="mt-1 inline-block rounded-full bg-[var(--brand-soft)] px-2.5 py-0.5 text-xs font-bold text-[var(--brand-ink)]">
                  SANDBOX — simulation, no real money
                </p>
              </div>
              <LogoMark name={brandName} logoUrl={logoUrl} size={40} />
            </div>
            <dl className="mt-4 space-y-1 border-y border-dashed border-[var(--brand-line)] py-3 text-sm">
              <div className="flex justify-between"><dt className="text-[var(--dim)]">Merchant</dt><dd className="font-medium">{brandName}</dd></div>
              <div className="flex justify-between"><dt className="text-[var(--dim)]">Invoice</dt><dd className="font-medium">{intent.invoiceNo}</dd></div>
              <div className="flex justify-between">
                <dt className="text-[var(--dim)]">{intent.tableNo === 0 ? "Order type" : "Table"}</dt>
                <dd className="font-medium">{intent.tableNo === 0 ? "Parcel (takeaway)" : pad(intent.tableNo)}</dd>
              </div>
              <div className="flex justify-between text-base font-bold text-[var(--brand-ink)]">
                <dt>Amount</dt><dd>{money(intent.amount)}</dd>
              </div>
            </dl>
            <fieldset className="mt-4">
              <legend className="text-sm font-semibold text-[var(--brand-ink)]">{t("কীভাবে পেমেন্ট করবেন", "Pay with")}</legend>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {([
                  ["bkash", "bKash"], ["nagad", "Nagad"],
                  ["card", "Card"], ["netbanking", "Net banking"],
                ] as const).map(([m, label]) => (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={checkoutMethod === m}
                    onClick={() => setCheckoutMethod(m)}
                    className={`rounded-lg py-2.5 text-sm font-semibold ${
                      checkoutMethod === m
                        ? "bg-[var(--brand)] text-[var(--on-accent)]"
                        : "border border-[var(--brand-line)] bg-white text-[var(--brand-ink)]"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <p className="mt-2 text-xs text-[var(--dim)]">
                Gateway fee is paid by the restaurant
                ({checkoutMethod === "card" ? `card fee ${money(intent.feeCard)}` : `MFS fee ${money(intent.feeMfs)}`});
                you pay exactly {money(intent.amount)}.
              </p>
            </fieldset>
            <button
              type="button"
              disabled={verifyOnline.isPending}
              onClick={() => verifyOnline.mutate("success")}
              className="mt-4 w-full rounded-lg bg-[var(--brand)] py-3 font-semibold text-[var(--on-accent)] disabled:opacity-50"
            >
              {verifyOnline.isPending ? "Verifying with bank…" : `Confirm payment · ${money(intent.amount)}`}
            </button>
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                disabled={verifyOnline.isPending}
                onClick={() => verifyOnline.mutate("failed")}
                className="flex-1 rounded-lg border border-[var(--brand-line)] py-2.5 text-sm font-medium disabled:opacity-50"
              >
                Simulate failure
              </button>
              <button
                type="button"
                disabled={verifyOnline.isPending}
                onClick={() => verifyOnline.mutate("cancelled")}
                className="flex-1 rounded-lg border border-[var(--brand-line)] py-2.5 text-sm font-medium disabled:opacity-50"
              >
                Cancel payment
              </button>
            </div>
            <p className="mt-3 text-center text-xs text-[var(--dim)]">
              In production this page is hosted by PortPos; the bill is marked paid
              only after our server verifies PortPos's callback (amount + invoice match).
            </p>
          </div>
        </div>
      )}
    </div>
  );
}


function receiptTextLines(bill: Bill, brandName: string, brand?: CustomerState["brand"]) {
  const lines: string[] = [brandName.toUpperCase()];
  if (brand) {
    const addr = [brand.address, brand.area, brand.city].filter(Boolean).join(", ") || brand.location;
    if (addr) lines.push(addr);
    if (brand.phone) lines.push(brand.phone);
  }
  lines.push(`INVOICE ${bill.invoiceNo}`);
  if (bill.orderCodes.length > 0) lines.push(`Order ${bill.orderCodes.join(", ")}`);
  lines.push(`${bill.tableNo === 0 ? "Parcel (takeaway)" : `${tableName(bill.tableNo)}`} · ${fmtDT(bill.createdAt)}`);
  lines.push("--------------------------------");
  for (const i of bill.items) {
    lines.push(`${i.name}${i.modifierLabel ? ` (${i.modifierLabel})` : ""}`);
    lines.push(`  ${i.qty} x ${money(i.price)} = ${money(i.qty * i.price)}`);
  }
  lines.push("--------------------------------");
  lines.push(`Subtotal ${money(bill.subtotal)}`);
  lines.push(`VAT (${bill.vatRate}%) ${money(bill.vatAmount)}`);
  if (bill.serviceAmount > 0) lines.push(`Service (${bill.serviceRate}%) ${money(bill.serviceAmount)}`);
  if (bill.discountAmount > 0) lines.push(`Discount -${money(bill.discountAmount)}`);
  if (bill.tipAmount > 0) lines.push(`Tip ${money(bill.tipAmount)}`);
  if (bill.charityAmount > 0) lines.push(`Charity donation ${money(bill.charityAmount)}`);
  lines.push(`TOTAL PAID ${money(bill.total)}`);
  lines.push(`Payment ${bill.method}`);
  if (bill.provider === "portpos") lines.push(`PortPos Txn ${bill.providerTxnId}`);
  if (bill.method === "Cash") lines.push(`Tendered ${money(bill.tendered)} · Change ${money(bill.changeAmount)}`);
  lines.push("ধন্যবাদ! আবার আসবেন।");
  lines.push("Powered by এই ভাই · eivhai.com");
  if (bill.charityAmount > 0) lines.push("আপনার অনুদানের জন্য ধন্যবাদ — অসহায় মানুষের খাবারে কাজে লাগবে।");
  return lines;
}
function saveReceiptImage(bill: Bill, brandName: string, brand?: CustomerState["brand"]) {
  const lines = receiptTextLines(bill, brandName, brand);
  const width = (brand?.receiptWidth ?? 80) === 58 ? 440 : 600;
  const lineH = 26;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = lines.length * lineH + 48;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#16211b";
  ctx.font = "20px ui-monospace, Menlo, Consolas, monospace";
  lines.forEach((line, i) => {
    ctx.fillText(line.slice(0, 42), 24, 40 + i * lineH);
  });
  canvas.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${bill.invoiceNo}-receipt.png`;
    a.click();
    URL.revokeObjectURL(url);
  }, "image/png");
}
async function shareReceipt(bill: Bill, brandName: string) {
  const text = receiptTextLines(bill, brandName).join("\n");
  const nav = navigator as Navigator & {
    share?: (data: { title: string; text: string }) => Promise<void>;
  };
  if (nav.share) {
    try { await nav.share({ title: `${brandName} receipt ${bill.invoiceNo}`, text }); return; }
    catch { /* fall through to WhatsApp */ }
  }
  window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noreferrer");
}

function ReceiptCard({
  bill, brandName, logoUrl = "", brand, reprint = false,
}: {
  bill: Bill;
  brandName: string;
  logoUrl?: string;
  brand?: CustomerState["brand"];
  reprint?: boolean;
}) {
  const parcel = bill.tableNo === 0;
  return (
    <article
      className="print-sheet rounded-xl bg-white p-5 text-sm leading-relaxed text-[#16211b] shadow-xl"
      style={{
        width: `${brand?.receiptWidth ?? 80}mm`,
        fontSize: brand?.receiptFont === "small" ? 11 : brand?.receiptFont === "large" ? 15 : 13,
      }}
      aria-label={`Receipt ${bill.invoiceNo}`}
    >
      {reprint && <p className="pb-1 text-center text-xs font-bold tracking-widest">*** REPRINT ***</p>}
      <header className="border-b border-dashed border-neutral-400 pb-3 text-center">
        <div className="flex justify-center">
          <LogoMark name={brandName} logoUrl={logoUrl} size={52} />
        </div>
        <h2 className="mt-2 text-xl font-bold uppercase">{brandName}</h2>
        {brand && (
          <p className="text-xs">
            {[brand.address, brand.area, brand.city].filter(Boolean).join(", ") || brand.location}
            {brand.phone ? <><br />{brand.phone}</> : null}
          </p>
        )}
        <p className="mt-1 text-xs tracking-widest">INVOICE {bill.invoiceNo}</p>
        {bill.orderCodes.length > 0 && (
          <p className="text-xs">Order {bill.orderCodes.join(", ")}</p>
        )}
        <p className="text-xs">
          {parcel ? "Parcel (takeaway)" : `${tableName(bill.tableNo)}`} ·{" "}
          {fmtDT(bill.createdAt)}
        </p>
      </header>
      <table className="mt-3 w-full">
        <thead>
          <tr className="text-left text-xs uppercase tracking-wide">
            <th className="py-1 font-medium">Item</th>
            <th className="py-1 text-right font-medium">Qty × Rate</th>
            <th className="py-1 text-right font-medium">Amount</th>
          </tr>
        </thead>
        <tbody>
          {bill.items.map((i, k) => (
            <tr key={k} className="border-t border-dotted border-neutral-300 align-top">
              <td className="py-1.5 pr-2">{i.name}{i.modifierLabel ? ` (${i.modifierLabel})` : ""}</td>
              <td className="py-1.5 text-right">{i.qty} × {money(i.price)}</td>
              <td className="py-1.5 text-right font-medium">{money(i.qty * i.price)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <dl className="mt-3 space-y-1 border-t border-dashed border-neutral-400 pt-3">
        <div className="flex justify-between"><dt>Subtotal</dt><dd>{money(bill.subtotal)}</dd></div>
        <div className="flex justify-between"><dt>VAT ({bill.vatRate}%)</dt><dd>{money(bill.vatAmount)}</dd></div>
        {bill.serviceAmount > 0 && (
          <div className="flex justify-between"><dt>Service ({bill.serviceRate}%)</dt><dd>{money(bill.serviceAmount)}</dd></div>
        )}
        {bill.discountAmount > 0 && (
          <div className="flex justify-between"><dt>Discount{bill.couponCode ? ` (${bill.couponCode})` : bill.discountPct > 0 ? ` (${bill.discountPct}%)` : ""}</dt><dd>−{money(bill.discountAmount)}</dd></div>
        )}
        {(bill.tipAmount > 0 || bill.charityAmount > 0) && (
          <div className="flex justify-between"><dt>Food total</dt><dd>{money(bill.total - bill.tipAmount - bill.charityAmount)}</dd></div>
        )}
        {bill.tipAmount > 0 && (
          <div className="flex justify-between"><dt>Tip</dt><dd>{money(bill.tipAmount)}</dd></div>
        )}
        {bill.charityAmount > 0 && (
          <div className="flex justify-between"><dt>Charity donation</dt><dd>{money(bill.charityAmount)}</dd></div>
        )}
        <div className="flex justify-between border-t border-neutral-400 pt-2 text-base font-bold">
          <dt>TOTAL PAID</dt><dd>{money(bill.total)}</dd>
        </div>
        <div className="flex justify-between"><dt>Payment</dt><dd>{bill.method}</dd></div>
        {bill.provider === "portpos" && (
          <>
            <div className="flex justify-between"><dt>Gateway</dt><dd>PortPos (verified)</dd></div>
            <div className="flex justify-between gap-3">
              <dt>Txn ID</dt><dd className="break-all text-right">{bill.providerTxnId}</dd>
            </div>
          </>
        )}
        {bill.method === "Cash" && (
          <>
            <div className="flex justify-between"><dt>Tendered</dt><dd>{money(bill.tendered)}</dd></div>
            <div className="flex justify-between"><dt>Change</dt><dd>{money(bill.changeAmount)}</dd></div>
          </>
        )}
      </dl>
      <footer className="mt-4 border-t border-dashed border-neutral-400 pt-3 text-center">
        {brand && (
          <>
            <div className="mx-auto w-fit bg-white p-1">
              <QRCode value={qrOrderUrl("", brand.slug)} size={84} fgColor={mixHex(brand.baseColor, "#000000", 0.25)} />
            </div>
            <p className="text-xs">eivhai.com/{brand.slug}</p>
          </>
        )}
        <p className="mt-2 font-medium">Thank you — please visit again.</p>
        <p className="mt-1 flex items-center justify-center gap-1.5 text-xs">
          <img src={eivhaiIcon} alt="" width={16} height={16} className="h-4 w-4 rounded-sm bg-white object-contain" />
          Powered by এই ভাই · eivhai.com
        </p>
        <p className="text-xs">ধন্যবাদ, আবার আসবেন।</p>
        {bill.charityAmount > 0 && (
          <p className="text-xs">আপনার অনুদানের জন্য ধন্যবাদ — অসহায় মানুষের খাবারে কাজে লাগবে।</p>
        )}
      </footer>
    </article>
  );
}

/* ---------------- Chef ---------------- */

function ChefView({
  restaurantId, onBrand,
}: {
  restaurantId: number;
  onBrand: (b: CustomerState["brand"]) => void;
}) {
  const queryClient = useQueryClient();
  const { t } = useLang();
  const [now, setNow] = useState(Date.now());
  const [notice, setNotice] = useState("");
  const [voice, setVoice] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [flashIds, setFlashIds] = useState<Set<number>>(new Set());
  const knownIds = useRef<Set<number> | null>(null);
  const [ticket, setTicket] = useState<null | {
    orderCode: string; tableNo: number; orderType: string; platform: string;
    customerName: string; customerPhone: string; pickupAt: string | null;
    note: string; createdAt: string;
    items: Array<{ name: string; qty: number; modifierLabel: string }>;
  }>(null);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const state = useQuery({
    queryKey: ["kitchen", restaurantId],
    queryFn: () => api.getKitchenState({ restaurantId }),
    refetchInterval: 3000,
  });
  const data = state.data;
  useEffect(() => { if (data) onBrand(data.brand); }, [data?.brand.restaurantName, data?.brand.baseColor]); // eslint-disable-line

  // New-order alert: sound + flash (+ optional voice) when an unseen order appears.
  useEffect(() => {
    if (!data) return;
    const ids = new Set(data.orders.map((o) => o.id));
    if (knownIds.current === null) {
      knownIds.current = ids;
      return;
    }
    const fresh = data.orders.filter((o) => !knownIds.current!.has(o.id) && o.status === "placed");
    knownIds.current = ids;
    if (fresh.length === 0) return;
    setFlashIds(new Set(fresh.map((o) => o.id)));
    const clear = setTimeout(() => setFlashIds(new Set()), 12000);
    try {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AC) {
        const ctx = new AC();
        [0, 0.35, 0.7].forEach((delay) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.frequency.value = 880;
          gain.gain.value = 0.18;
          osc.connect(gain).connect(ctx.destination);
          osc.start(ctx.currentTime + delay);
          osc.stop(ctx.currentTime + delay + 0.28);
        });
      }
    } catch { /* sound is best-effort */ }
    if (voice && "speechSynthesis" in window) {
      for (const o of fresh) {
        const where = o.orderType === "delivery" ? `Delivery ${o.platform}` : o.orderType === "parcel" ? "Parcel order" : `${tableName(o.tableNo, data.brand.floorMode)}${data.brand.floorMode === "multi" ? `, ${floorName(o.tableNo, data.brand.floors)}` : ""}`;
        const items = o.items.map((i) => `${i.qty} ${i.name}${i.modifierLabel ? ` ${i.modifierLabel}` : ""}`).join(", ");
        window.speechSynthesis.speak(new SpeechSynthesisUtterance(`New order. ${where}. ${items}`));
      }
    }
    return () => clearTimeout(clear);
  }, [data, voice]);

  const advance = useMutation({
    mutationFn: (args: { orderId: number; status: "cooking" | "ready" | "served" }) =>
      api.updateOrderStatus({ restaurantId, orderId: args.orderId, status: args.status }),
    // Optimistic: card moves to the next column instantly; rolled back on error.
    onMutate: async (args) => {
      await queryClient.cancelQueries();
      const prev = queryClient.getQueriesData({ queryKey: ["kitchen", restaurantId] });
      queryClient.setQueriesData({ queryKey: ["kitchen", restaurantId] }, (old: unknown) => {
        const o = old as { orders?: Array<{ id: number; status: string }> } | undefined;
        if (!o?.orders) return old;
        return { ...o, orders: o.orders.map((x) => x.id === args.orderId ? { ...x, status: args.status } : x) };
      });
      return { prev };
    },
    onError: (e, _args, ctx) => {
      ctx?.prev?.forEach(([key, data]) => queryClient.setQueryData(key, data));
      setNotice(e instanceof Error ? e.message : t("অর্ডার আপডেট করা যায়নি — আবার চাপ দিন।", "Could not update the order — tap again."));
    },
    onSettled: () => queryClient.invalidateQueries(),
  });
  const addTime = useMutation({
    mutationFn: (args: { orderId: number; minutes: 5 | 10 }) =>
      api.addExtraTime({ restaurantId, orderId: args.orderId, minutes: args.minutes }),
    onError: (e) => setNotice(e instanceof Error ? e.message : t("সময় বাড়ানো যায়নি — আবার চেষ্টা করুন।", "Could not add extra time — try again.")),
    onSettled: () => queryClient.invalidateQueries(),
  });

  if (state.isPending) return <div className="bg-[var(--brand-ink)]"><SkeletonScreen label={t("কিচেন লোড হচ্ছে…", "Loading kitchen…")} /></div>;
  if (state.error || !data) {
    return <LoadError message={t("কিচেন লোড করা যায়নি।", "Kitchen could not be loaded.")} onRetry={() => state.refetch()} />;
  }
  if (data.tenant.status === "expired" || data.tenant.status === "suspended") {
    return <RenewScreen brand={data.brand} tenant={data.tenant} />;
  }

  const columns: Array<{ status: "placed" | "cooking" | "ready"; title: string; action: string }> = [
    { status: "placed", title: t("নতুন অর্ডার", "New orders"), action: t("রান্না শুরু করুন", "START COOKING") },
    { status: "cooking", title: t("রান্না চলছে", "Cooking"), action: t("তৈরি ✓", "READY ✓") },
    { status: "ready", title: t("পরিবেশনের জন্য তৈরি", "Ready to serve"), action: t("পরিবেশন হয়েছে", "SERVED") },
  ];

  const overdueCount = data.orders.filter((o) => o.status !== "ready"
    && Math.floor((now - new Date(o.createdAt).getTime()) / 60000) >= o.prepMinutes + o.extraMinutes).length;
  const clock = new Date(now).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
  return (
    <main className="kds-board min-h-screen px-3 pb-12 text-white sm:px-5 lg:px-7"
      style={{ background: mixHex(data.brand.baseColor, "#000000", 0.62) }}>
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-3 border-b border-white/15 py-4 sm:gap-x-4">
        <LogoMark name={data.brand.restaurantName} logoUrl={data.brand.logoUrl} size={48} />
        <div className="min-w-0 flex-1">
          <h1 className="font-serif-display break-words text-xl font-bold leading-tight sm:text-3xl">
            {t("কিচেন", "Kitchen")} <span className="opacity-60">·</span> {data.brand.restaurantName}
          </h1>
          <p className="text-sm text-white/75">
            {t("নতুন অর্ডার শব্দসহ নিজে নিজে আসবে। কার্ডে এক চাপেই পরের ধাপ।",
               "New orders appear automatically with a sound. One tap moves a card to the next stage.")}
          </p>
        </div>
        <div className="demo-nav col-span-full order-last flex items-center gap-2 overflow-x-auto pb-1 lg:col-span-1 lg:order-none lg:flex-wrap lg:overflow-visible lg:pb-0" aria-label={t("অর্ডারের সারসংক্ষেপ", "Order summary")}>
          {columns.map((col) => (
            <span key={col.status} className="shrink-0 whitespace-nowrap rounded-full bg-white/12 px-3.5 py-2 text-sm font-bold ring-1 ring-white/20">
              {col.title} · {data.orders.filter((o) => o.status === col.status).length}
            </span>
          ))}
          {overdueCount > 0 && (
            <span className="rounded-full bg-[#b91c1c] px-3.5 py-2 text-sm font-bold ring-1 ring-white/30">
              {t("সময় পেরিয়েছে", "Overdue")} · {overdueCount}
            </span>
          )}
          <span className="rounded-full bg-white px-3.5 py-2 text-base font-extrabold tabular-nums text-[var(--brand-ink)]" aria-label={t("বর্তমান সময়", "Current time")}>
            {clock}
          </span>
        </div>
        <button
          type="button"
          aria-label={t("আরো অপশন — শব্দ, ভয়েস", "More options — sound, voice")}
          onClick={() => setMoreOpen(true)}
          className="flex min-h-14 min-w-14 items-center justify-center rounded-xl bg-white/15 text-white"
        >
          <MoreVertical size={24} aria-hidden />
        </button>
        <MoreSheet open={moreOpen} onClose={() => setMoreOpen(false)} title={t("কিচেন অপশন", "Kitchen options")}>
          <div className="space-y-1">
            <MoreItem icon={<Volume2 size={21} aria-hidden />}
              label={t(`ভয়েসে অর্ডার শুনুন: ${voice ? "চালু" : "বন্ধ"}`, `Voice announcements: ${voice ? "ON" : "OFF"}`)}
              hint={t("নতুন অর্ডার এলে টেবিল ও খাবারের নাম বলে দেবে।", "Speaks the table and dishes when a new order arrives.")}
              onClick={() => setVoice((v) => !v)} />
            <MoreItem icon={<BellRing size={21} aria-hidden />}
              label={t("নতুন অর্ডারের শব্দ: চালু", "New-order sound: ON")}
              hint={t("নতুন অর্ডার এলেই শব্দ বাজবে ও কার্ড ঝলকাবে।", "A sound plays and the card flashes on every new order.")}
              onClick={() => setMoreOpen(false)} />
            <MoreItem icon={<RotateCcw size={21} aria-hidden />}
              label={t("এখনই refresh করুন", "Refresh now")}
              hint={t("অর্ডার নিজে নিজেই আসে — দরকার হলে এখানে চাপ দিন।", "Orders arrive automatically — tap here only if needed.")}
              onClick={() => { setMoreOpen(false); void state.refetch(); }} />
          </div>
        </MoreSheet>
      </div>
      {notice && <p role="status" className="mt-4 rounded-xl bg-white px-4 py-3 font-semibold text-[var(--brand-ink)] shadow">{notice}</p>}
      {data.orders.length === 0 && (
        <div className="mx-auto max-w-md py-20 text-center">
          <span className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-white/10 ring-1 ring-white/20">
            <ChefHat size={38} aria-hidden />
          </span>
          <p className="mt-4 text-2xl font-bold">{t("এখন কোনো অর্ডার নেই", "No orders right now")}</p>
          <p className="mt-1 text-base text-white/75">{t("নতুন অর্ডার এখানে শব্দসহ নিজে নিজেই আসবে।", "New orders will appear here automatically, with a sound.")}</p>
        </div>
      )}
      <div className="mt-5 grid items-start gap-5 md:grid-cols-2 xl:grid-cols-3">
        {columns.map((col) => {
          const list = data.orders
            .filter((o) => o.status === col.status)
            .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
          return (
            <section key={col.status} aria-label={col.title} className="min-w-0">
              <h2 className="mb-3 flex items-center gap-2.5 border-b-2 border-white/25 pb-2.5 text-lg font-extrabold uppercase tracking-wider">
                <span aria-hidden className={`h-3 w-3 rounded-full ${col.status === "placed" ? "bg-white" : col.status === "cooking" ? "bg-[var(--sage)]" : "bg-[var(--brand-mid)] ring-2 ring-white/50"}`} />
                {col.title}
                <span className="ml-auto rounded-full bg-white px-3 py-0.5 text-base font-extrabold tabular-nums text-[var(--brand-ink)]">{list.length}</span>
              </h2>
              <div className="space-y-4">
                {list.map((o) => {
                  const elapsedMin = Math.floor((now - new Date(o.createdAt).getTime()) / 60000);
                  const eta = o.prepMinutes + o.extraMinutes;
                  const overdue = col.status !== "ready" && elapsedMin >= eta;
                  const nearDue = col.status !== "ready" && !overdue && elapsedMin >= eta - 3;
                  const actionLabel = col.status === "ready" && o.orderType === "parcel" ? t("নেওয়া হয়েছে", "PICKED UP") : col.status === "ready" && o.orderType === "delivery" ? t("হস্তান্তর হয়েছে", "HANDED OVER") : col.action;
                  return (
                    <article
                      key={o.id}
                      onClick={() => advance.mutate({ orderId: o.id, status: col.status === "placed" ? "cooking" : col.status === "cooking" ? "ready" : "served" })}
                      className={`kds-card cursor-pointer overflow-hidden rounded-2xl bg-white text-[var(--brand-ink)] shadow-[0_10px_30px_rgba(0,0,0,0.35)] ${
                        flashIds.has(o.id) ? "kds-flash" : ""
                      } ${overdue ? "ring-4 ring-[#b91c1c]" : ""}`}
                    >
                      <div aria-hidden className={`h-2 ${overdue ? "bg-[#b91c1c]" : col.status === "ready" ? "bg-[var(--brand-mid)]" : "bg-[var(--brand)]"}`} />
                      <div className="p-4 sm:p-5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="flex flex-wrap items-center gap-2">
                            <span className="text-2xl font-extrabold leading-none tracking-tight">
                              {o.orderType === "delivery" ? "DELIVERY" : o.orderType === "parcel" ? "PARCEL" : `${t("টেবিল", "TABLE")} ${tableId(o.tableNo, data.brand.floorMode)}`}
                            </span>
                            {flashIds.has(o.id) && (
                              <span className="rounded-full bg-[#b91c1c] px-2.5 py-1 text-xs font-extrabold uppercase tracking-wider text-white">
                                {t("নতুন", "New")}
                              </span>
                            )}
                          </p>
                          <p className="mt-1.5 flex flex-wrap gap-1.5">
                            {o.orderType === "dine_in" && data.brand.floorMode === "multi" && (
                              <span className="rounded-full bg-[var(--brand)] px-2.5 py-1 text-xs font-bold text-white">{floorName(o.tableNo, data.brand.floors)}</span>
                            )}
                            {o.orderType === "parcel" && (
                              <span className="rounded-full bg-[var(--brand)] px-2.5 py-1 text-xs font-bold uppercase tracking-wide text-white">{t("Parcel · নিয়ে যাবেন", "Parcel · takeaway")}</span>
                            )}
                            {o.orderType === "delivery" && (
                              <span className="rounded-full bg-[var(--brand)] px-2.5 py-1 text-xs font-bold uppercase tracking-wide text-white">{o.platform || "Delivery"}</span>
                            )}
                          </p>
                        </div>
                        <p className={`shrink-0 rounded-xl px-3.5 py-2 text-center ${
                          overdue ? "bg-[#b91c1c] text-white" : nearDue ? "bg-[#fef3c7] text-[#92400e] ring-1 ring-[#f59e0b]" : "bg-[var(--brand-soft)] text-[var(--brand-ink)]"
                        }`}>
                          <span className="block text-xl font-extrabold leading-none tabular-nums">{elapsedLabel(o.createdAt, now)}</span>
                          <span className="mt-1 block text-xs font-bold uppercase tracking-wider opacity-80">
                            {overdue ? t("সময় পেরিয়েছে", "Overdue") : nearDue ? t("সময় প্রায় শেষ", "Almost due") : t("অপেক্ষা", "Waiting")}
                          </span>
                        </p>
                      </div>
                      <div className="mt-3 h-2 overflow-hidden rounded-full bg-[var(--brand-soft)]" aria-hidden>
                        <div className={`h-full rounded-full transition-[width] duration-1000 ${overdue ? "bg-[#b91c1c]" : nearDue ? "bg-[#d97706]" : "bg-[var(--brand)]"}`}
                          style={{ width: `${Math.min(100, eta > 0 ? (elapsedMin / eta) * 100 : 100)}%` }} />
                      </div>
                      <p className="mt-2 text-sm font-semibold text-[var(--dim)]">
                        {t("অর্ডার", "Order")} {o.orderCode} · {fmtT(o.createdAt)} · ETA {eta} {t("মিনিট", "min")}
                        {o.extraMinutes > 0 ? ` (+${o.extraMinutes} ${t("যোগ করা", "added")})` : ""}
                      </p>
                      {o.orderType === "parcel" && (
                        <p className="mt-2 rounded-lg bg-[var(--brand-soft)] px-3 py-2 text-base font-bold">
                          {o.customerName} · {o.customerPhone}
                          {o.pickupAt ? ` · pickup ${fmtT(o.pickupAt)}` : " · pickup ASAP"}
                        </p>
                      )}
                      {o.orderType === "delivery" && (o.customerName || o.externalRef) && (
                        <p className="mt-2 rounded-lg bg-[var(--brand-soft)] px-3 py-2 text-base font-bold">
                          {[o.customerName, o.externalRef].filter(Boolean).join(" · ")}
                        </p>
                      )}
                      <ul className="mt-3.5 space-y-2.5">
                        {o.items.map((i, idx) => (
                          <li key={idx} className="flex items-start gap-3">
                            <span className="mt-0.5 min-w-12 shrink-0 rounded-lg bg-[var(--brand)] px-2 py-1 text-center text-lg font-extrabold leading-tight text-white">{i.qty}×</span>
                            <span className="min-w-0">
                              <span className="block text-xl font-bold leading-snug">{i.name}</span>
                              {i.modifierLabel && (
                                <span className="mt-1 block rounded-md bg-[#fef3c7] px-2.5 py-1 text-base font-bold text-[#92400e] ring-1 ring-[#f59e0b]/50">
                                  {i.modifierLabel}
                                </span>
                              )}
                            </span>
                          </li>
                        ))}
                      </ul>
                      {o.note && (
                        <p className="mt-3.5 rounded-lg bg-[#fef3c7] px-3.5 py-2.5 text-lg font-bold text-[#92400e] ring-1 ring-[#f59e0b]/60">
                          <span className="mr-2 rounded bg-[#92400e] px-1.5 py-0.5 text-xs font-extrabold uppercase tracking-wider text-white">{t("নোট", "Note")}</span>
                          {o.note}
                        </p>
                      )}
                      {col.status !== "ready" && (
                        <div className="mt-4 grid grid-cols-2 gap-2.5" onClick={(e) => e.stopPropagation()}>
                          {([5, 10] as const).map((m) => (
                            <button
                              key={m}
                              type="button"
                              disabled={addTime.isPending}
                              aria-label={t(`${o.orderCode}-এ আরো ${m} মিনিট যোগ করুন`, `Add ${m} more minutes to ${o.orderCode}`)}
                              onClick={() => addTime.mutate({ orderId: o.id, minutes: m })}
                              className="min-h-14 rounded-xl border-2 border-[var(--brand)] bg-white text-lg font-extrabold text-[var(--brand-ink)] transition active:bg-[var(--brand-soft)] disabled:opacity-50"
                            >
                              +{m} {t("মিনিট", "min")}
                            </button>
                          ))}
                        </div>
                      )}
                      <div className="mt-2.5 flex gap-2.5">
                        <button
                          type="button"
                          disabled={advance.isPending}
                          aria-label={`${actionLabel} — ${o.orderCode}`}
                          onClick={(e) => { e.stopPropagation(); advance.mutate({ orderId: o.id, status: col.status === "placed" ? "cooking" : col.status === "cooking" ? "ready" : "served" }); }}
                          className="min-h-[72px] flex-1 rounded-xl bg-[var(--brand)] px-3 text-xl font-extrabold tracking-wide text-white shadow transition active:scale-[0.99] active:opacity-85 disabled:opacity-50"
                        >
                          {actionLabel}
                        </button>
                        <button
                          type="button"
                          aria-label={`Print kitchen ticket ${o.orderCode}`}
                          onClick={(e) => { e.stopPropagation(); setTicket(o); }}
                          className="flex min-h-[72px] w-[72px] shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl bg-[var(--brand-soft)] text-sm font-bold text-[var(--brand-ink)] transition active:opacity-80"
                        >
                          <Printer size={22} aria-hidden />
                          {t("প্রিন্ট", "Print")}
                        </button>
                      </div>
                      </div>
                    </article>
                  );
                })}
                {list.length === 0 && (
                  <p className="rounded-2xl border-2 border-dashed border-white/25 px-4 py-8 text-center text-base font-medium text-white/70">
                    {t("এখানে কিছু নেই", "Nothing here")}
                  </p>
                )}
              </div>
            </section>
          );
        })}
      </div>
      {ticket && (
        <div className="no-print fixed inset-0 z-40 flex items-end justify-center bg-black/50 p-3 sm:items-center" role="dialog" aria-modal="true" aria-label="Kitchen ticket">
          <div className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-4 text-[var(--text)]">
            <div className="print-sheet border border-[var(--brand-line)] p-4 text-sm">
              <p className="text-center text-base font-bold">KITCHEN TICKET</p>
              <p className="text-center">{data.brand.restaurantName}</p>
              <p className="mt-2 text-center text-xl font-bold">
                {ticket.orderType === "delivery" ? `DELIVERY · ${ticket.platform}` : ticket.orderType === "parcel" ? "PARCEL" : `TABLE ${pad(ticket.tableNo)}`}
              </p>
              <p>Order: {ticket.orderCode}</p>
              <p>Time: {fmtDT(ticket.createdAt)}</p>
              {ticket.orderType === "parcel" && (
                <>
                  <p>Customer: {ticket.customerName} · {ticket.customerPhone}</p>
                  <p>Pickup: {ticket.pickupAt ? fmtDT(ticket.pickupAt) : "ASAP"}</p>
                </>
              )}
              <div className="my-2 border-t border-dashed border-neutral-400" />
              {ticket.items.map((i, idx) => (
                <p key={idx} className="text-base font-bold">{i.qty}× {i.name}{i.modifierLabel ? ` (${i.modifierLabel})` : ""}</p>
              ))}
              {ticket.note && <p className="mt-2 font-bold">Note: {ticket.note}</p>}
            </div>
            <div className="no-print mt-4 flex gap-2">
              <button type="button" onClick={() => window.print()} className="min-h-14 flex-1 rounded-lg bg-[var(--brand)] px-4 text-lg font-bold text-[var(--on-accent)]">
                Print ticket
              </button>
              <button type="button" onClick={() => setTicket(null)} className="min-h-14 rounded-lg border border-[var(--brand-line)] px-4 font-medium">
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

type ManagerSection = "overview" | "pos" | "orders" | "kitchen" | "bookings" | "menu" | "tables" | "billing" | "expenses" | "staff" | "games" | "reports" | "settings";
/* Manager nav: daily work stays in front (Overview, Orders, Tables,
   Billing, Bookings); everything rarely used lives under More (3-dot). */
const MANAGER_NAV: { id: ManagerSection; bn: string; en: string; main: boolean }[] = [
  { id: "overview", bn: "সারসংক্ষেপ", en: "Overview", main: true },
  { id: "orders", bn: "অর্ডার", en: "Orders", main: true },
  { id: "tables", bn: "টেবিল ও QR", en: "Tables & QR", main: true },
  { id: "billing", bn: "বিল ও পেমেন্ট", en: "Billing & Payments", main: true },
  { id: "bookings", bn: "বুকিং", en: "Bookings", main: true },
  { id: "pos", bn: "Counter POS", en: "Counter POS", main: false },
  { id: "kitchen", bn: "কিচেন", en: "Kitchen", main: false },
  { id: "menu", bn: "মেনু ও আইটেম", en: "Menu & Items", main: false },
  { id: "expenses", bn: "খরচ", en: "Expenses", main: false },
  { id: "staff", bn: "স্টাফ ও বেতন", en: "Staff & Payroll", main: false },
  { id: "games", bn: "গেম ও পুরস্কার", en: "Games & Rewards", main: false },
  { id: "reports", bn: "রিপোর্ট", en: "Reports", main: false },
  { id: "settings", bn: "প্রোফাইল ও সেটিংস", en: "Profile & Settings", main: false },
];

/* Manager alarm: flashing banner + sound for every unacknowledged waiter
   call, on every manager section. Acknowledge stops the alarm; Done clears
   the call into history. */
function WaiterAlarmBanner({
  restaurantId, pin, calls, floorMode, floors, onNotice,
}: {
  restaurantId: number; pin: string; calls: WaiterCall[];
  floorMode: FloorMode; floors: Array<{ floor: number; label: string; tables: number }>;
  onNotice: (s: string) => void;
}) {
  const queryClient = useQueryClient();
  const [muted, setMuted] = useState(false);
  const waiting = calls.filter((c) => c.status === "waiting");
  const now = useNowTick(calls.length > 0);
  const seenRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const unlock = () => unlockAlarmAudio();
    window.addEventListener("pointerdown", unlock);
    return () => window.removeEventListener("pointerdown", unlock);
  }, []);
  useEffect(() => {
    const fresh = waiting.filter((c) => !seenRef.current.has(`${c.id}:${c.callCount}`));
    waiting.forEach((c) => seenRef.current.add(`${c.id}:${c.callCount}`));
    if (fresh.length > 0 && !muted) playWaiterAlarm();
  }, [waiting, muted]); // eslint-disable-line
  useEffect(() => {
    if (waiting.length === 0 || muted) return;
    const t = window.setInterval(playWaiterAlarm, 20_000);
    return () => window.clearInterval(t);
  }, [waiting.length, muted]);
  const ack = useMutation({
    mutationFn: (callId: number) => api.acknowledgeWaiterCall({ restaurantId, pin, callId }),
    onError: (e) => onNotice(e instanceof Error ? e.message : "Acknowledge করা যায়নি।"),
    onSettled: () => queryClient.invalidateQueries(),
  });
  const done = useMutation({
    mutationFn: (callId: number) => api.resolveWaiterCall({ restaurantId, pin, callId }),
    onError: (e) => onNotice(e instanceof Error ? e.message : "Done করা যায়নি।"),
    onSettled: () => queryClient.invalidateQueries(),
  });
  if (calls.length === 0) return null;
  return (
    <section aria-label="Waiter call alarm" role="alert"
      className="relative z-10 mt-4 space-y-2">
      {calls.map((c) => {
        const isWaiting = c.status === "waiting";
        return (
          <div key={c.id}
            className={`rounded-2xl border-2 p-4 shadow-lg ${
              isWaiting
                ? "border-[#b91c1c] bg-[#b91c1c] text-white motion-safe:animate-pulse"
                : "border-[var(--brand)] bg-[var(--brand-soft)] text-[var(--brand-ink)]"
            }`}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="flex items-center gap-2 text-xl font-bold">
                  <BellRing size={24} aria-hidden />
                  {tableName(c.tableNo, floorMode)}{floorMode === "multi" ? ` · ${floorName(c.tableNo, floors)}` : ""} — {waiterReasonLabel(c.reason)}
                  {c.callCount > 1 && <span className="rounded-full bg-white/25 px-2 py-0.5 text-xs font-bold">আবার ডেকেছেন ×{c.callCount}</span>}
                </p>
                <p className="mt-0.5 text-sm font-medium opacity-90">
                  {isWaiting ? "ওয়েটার ডাকছেন" : "✓ আসছি বলা হয়েছে"} · ডাকের সময় {fmtDT(c.createdAt)} · অপেক্ষা {elapsedLabel(c.createdAt, now)}
                  {c.note ? ` · “${c.note}”` : ""}
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap gap-2">
                {isWaiting && (
                  <button type="button" disabled={ack.isPending}
                    aria-label={`Acknowledge waiter call from table ${c.tableNo}`}
                    onClick={() => ack.mutate(c.id)}
                    className="min-h-12 rounded-xl bg-white px-5 py-3 font-bold text-[#b91c1c] disabled:opacity-50">
                    আসছি ✓
                  </button>
                )}
                <button type="button" disabled={done.isPending}
                  aria-label={`Mark waiter call from table ${c.tableNo} done`}
                  onClick={() => done.mutate(c.id)}
                  className={`min-h-12 rounded-xl px-5 py-3 font-bold disabled:opacity-50 ${isWaiting ? "bg-[#7f1d1d] text-white" : "bg-[var(--brand)] text-[var(--on-accent)]"}`}>
                  Done
                </button>
              </div>
            </div>
          </div>
        );
      })}
      {waiting.length > 0 && (
        <div className="flex justify-start sm:justify-end">
          <button type="button" aria-pressed={muted} aria-label={muted ? "Unmute waiter alarm sound" : "Mute waiter alarm sound"}
            onClick={() => { setMuted((m) => !m); unlockAlarmAudio(); }}
            className="min-h-11 rounded-full border border-[var(--brand-line)] bg-white px-4 py-2 text-sm font-semibold text-[var(--brand-ink)] shadow">
            {muted ? "অ্যালার্মের শব্দ বন্ধ — চালু করুন" : "অ্যালার্মের শব্দ চালু আছে — বন্ধ করুন"}
          </button>
        </div>
      )}
    </section>
  );
}

function WaiterCallHistory({ history, floorMode, floors }: { history: WaiterCall[]; floorMode: FloorMode; floors: Array<{ floor: number; label: string; tables: number }> }) {
  if (history.length === 0) return null;
  return (
    <section aria-label="Waiter call history" className="mt-6 rounded-xl border border-[var(--brand-line)] bg-white p-4">
      <h2 className="flex items-center gap-2 font-semibold text-[var(--brand-ink)]">
        <Bell size={17} aria-hidden /> ওয়েটার ডাকের ইতিহাস
      </h2>
      <ul className="mt-2 space-y-1.5 text-sm">
        {history.slice(0, 15).map((c) => {
          const responseMs = c.resolvedAt
            ? new Date(c.resolvedAt).getTime() - new Date(c.createdAt).getTime()
            : null;
          return (
            <li key={c.id} className="flex flex-wrap justify-between gap-2 border-b border-[var(--brand-line)] pb-1.5 last:border-0">
              <span>
                <strong>{tableName(c.tableNo, floorMode)}{floorMode === "multi" ? ` (${floorName(c.tableNo, floors)})` : ""}</strong> · {waiterReasonLabel(c.reason)}
                {c.note ? ` · “${c.note}”` : ""}
                {c.callCount > 1 ? ` · ${c.callCount} বার ডাকা` : ""}
              </span>
              <span className="text-[var(--dim)]">
                {fmtDT(c.createdAt)} · {c.status === "done" ? "Done" : c.status === "acknowledged" ? "আসছি" : "অপেক্ষায়"}
                {responseMs !== null ? ` · সাড়া ${elapsedLabel(c.createdAt, new Date(c.createdAt).getTime() + responseMs)}` : ""}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function ManagerView({
  restaurantId, pin, onBrand, onReceipt, openTable, onOpenKitchen, onSwitchBranch,
}: {
  restaurantId: number;
  pin: string;
  onSwitchBranch: (id: number) => void;
  onBrand: (b: CustomerState["brand"]) => void;
  onReceipt: (b: Bill, reprint?: boolean) => void;
  openTable: (t: number) => void;
  onOpenKitchen: () => void;
}) {
  const { lang, t } = useLang();
  const [notice, setNotice] = useState("");
  const [moreOpen, setMoreOpen] = useState(false);
  const [billTable, setBillTable] = useState<number | null>(null);
  const [orderSearch, setOrderSearch] = useState("");
  const [parcelSettlePhone, setParcelSettlePhone] = useState<string | null>(null);
  const [section, setSection] = useState<ManagerSection>("overview");
  const [qrPerPage, setQrPerPage] = useState<6 | 8>(6);
  const [qrIncludeReception, setQrIncludeReception] = useState(true);
  const [qrBusy, setQrBusy] = useState("");
  const [qrPreview, setQrPreview] = useState<QrPreviewState | null>(null);
  const monthNow = new Date().toISOString().slice(0, 7);
  const monthExpenses = useQuery({
    queryKey: ["expenses", restaurantId, monthNow],
    queryFn: () => api.getExpenses({ restaurantId, pin, month: monthNow }),
  });
  const state = useQuery({
    queryKey: ["manager", restaurantId, pin],
    queryFn: () => api.getManagerState({ restaurantId, pin }),
    refetchInterval: 3000,
  });
  const data = state.data;
  useEffect(() => { if (data) onBrand(data.brand); }, [data?.brand.restaurantName, data?.brand.baseColor]); // eslint-disable-line

  const buildAllQrCards = (): QrCardInfo[] => {
    if (!data) return [];
    const cards: QrCardInfo[] = data.tables.map((row) => ({
      elementId: `table-qr-${row.tableNo}`,
      restaurantName: data.brand.restaurantName,
      logoUrl: data.brand.logoUrl,
      baseColor: data.profile.baseColor,
      bigLabel: `Table ${row.tableId}`,
      subLabel: row.floorLabel,
      detail: `${row.seats} seats${row.zone ? ` · ${row.zone}` : ""}`,
      wifiSsid: data.profile.wifiSsid,
      linkLabel: `/r/${data.tenant.slug}`,
    }));
    if (qrIncludeReception) {
      cards.push({
        elementId: "reception-parcel-qr",
        restaurantName: data.brand.restaurantName,
        logoUrl: data.brand.logoUrl,
        baseColor: data.profile.baseColor,
        bigLabel: "RECEPTION",
        subLabel: "Parcel order · নিয়ে যাবেন",
        detail: "Takeaway · নাম ও ফোন দিলেই হবে",
        wifiSsid: data.profile.wifiSsid,
        linkLabel: `/r/${data.tenant.slug}`,
      });
    }
    return cards;
  };
  if (state.isPending) return <SkeletonScreen label={t("ড্যাশবোর্ড লোড হচ্ছে…", "Loading dashboard…")} />;
  if (state.error || !data) {
    return <LoadError message={t("ড্যাশবোর্ড লোড করা যায়নি।", "Dashboard could not be loaded.")} onRetry={() => state.refetch()} />;
  }

  if (data.tenant.status === "expired" || data.tenant.status === "suspended") {
    return <RenewScreen brand={data.brand} tenant={data.tenant} />;
  }

  const unpaidByTable = new Map<number, Order[]>();
  for (const o of data.orders) {
    if (!o.paid && o.status !== "cancelled" && o.orderType === "dine_in") {
      const list = unpaidByTable.get(o.tableNo) ?? [];
      list.push(o);
      unpaidByTable.set(o.tableNo, list);
    }
  }
  const billTables = [...unpaidByTable.keys()].sort((a, b) => a - b);
  const activeBillTable = billTable !== null && unpaidByTable.has(billTable)
    ? billTable
    : billTables[0] ?? null;

  return (
    <main className="mx-auto max-w-7xl px-4 pb-32 lg:pb-16">
      {qrPreview && <QrPreviewModal preview={qrPreview} onClose={() => setQrPreview(null)} />}
      <div className="lg:flex lg:gap-8">
        <aside className="hidden w-52 shrink-0 lg:block">
          <nav aria-label={t("ম্যানেজার অংশ", "Manager sections")} className="sticky top-48 space-y-1 pt-6 xl:top-44">
            {MANAGER_NAV.filter((n) => n.main).map((n) => (
              <button
                key={n.id}
                type="button"
                aria-pressed={section === n.id}
                onClick={() => setSection(n.id)}
                className={`flex min-h-12 w-full items-center justify-between rounded-lg px-3.5 py-2.5 text-left text-base font-semibold ${
                  section === n.id ? "bg-[var(--brand)] text-[var(--on-accent)]" : "text-[var(--brand-ink)] hover:bg-[var(--brand-soft)]"
                }`}
              >
                {n[lang]}
                {n.id === "bookings" && data.pendingBookings > 0 && (
                  <span className="rounded-full bg-[var(--brand-soft)] px-2 py-0.5 text-xs font-bold text-[var(--brand-ink)]">{data.pendingBookings}</span>
                )}
                {n.id === "orders" && data.waiterCalls.length > 0 && (
                  <span className="rounded-full bg-[#b91c1c] px-2 py-0.5 text-xs font-bold text-white">{data.waiterCalls.length}</span>
                )}
              </button>
            ))}
            <button
              type="button"
              aria-expanded={moreOpen}
              onClick={() => setMoreOpen((o) => !o)}
              className={`flex min-h-12 w-full items-center gap-2 rounded-lg px-3.5 py-2.5 text-left text-base font-semibold ${
                MANAGER_NAV.some((n) => !n.main && n.id === section)
                  ? "bg-[var(--brand)] text-[var(--on-accent)]"
                  : "text-[var(--brand-ink)] hover:bg-[var(--brand-soft)]"
              }`}
            >
              <MoreVertical size={17} aria-hidden /> {t("আরো", "More")}
              <span className="ml-auto text-xs opacity-70">{moreOpen ? "▴" : "▾"}</span>
            </button>
            {moreOpen && MANAGER_NAV.filter((n) => !n.main).map((n) => (
              <button
                key={n.id}
                type="button"
                aria-pressed={section === n.id}
                onClick={() => setSection(n.id)}
                className={`flex min-h-11 w-full items-center rounded-lg py-2 pl-10 pr-3.5 text-left text-sm font-medium ${
                  section === n.id ? "bg-[var(--brand)] text-[var(--on-accent)]" : "text-[var(--brand-ink)] hover:bg-[var(--brand-soft)]"
                }`}
              >
                {n[lang]}
              </button>
            ))}
          </nav>
        </aside>
        <div className="min-w-0 flex-1">
      <div className="flex flex-wrap items-center gap-3 py-6">
        <LogoMark name={data.brand.restaurantName} logoUrl={data.brand.logoUrl} size={48} />
        <div>
          <h1 className="font-serif-display text-3xl font-bold text-[var(--brand-ink)]">{t("ম্যানেজার ড্যাশবোর্ড", "Manager dashboard")}</h1>
          <p className="text-sm text-[var(--dim)]">
            {data.brand.restaurantName} · eivhai.com/{data.tenant.slug} · {planLabel(data.tenant.plan)} plan ·{" "}
            {data.tenant.billing.state === "trial" || data.tenant.billing.state === "trial_paid"
              ? t(`ফ্রি trial ${dateLabel(data.tenant.trialEndsAt)} পর্যন্ত`, `Free trial until ${dateLabel(data.tenant.trialEndsAt)}`)
              : t(`Advance পরিশোধিত cycle ${dateLabel(data.tenant.billing.cycleEndsAt)} পর্যন্ত`, `Advance-paid cycle until ${dateLabel(data.tenant.billing.cycleEndsAt)}`)}
            {" "}({money(data.tenant.planPrice)}/{t("মাস", "month")})
          </p>
        </div>
      </div>
      {notice && <p role="status" className="mb-4 rounded-lg bg-[var(--brand-soft)] px-4 py-3 text-sm font-medium text-[var(--brand-ink)]">{notice}</p>}
      {data.pinIsDefault && !isDemoMode() && (
        <p role="alert" className="mb-4 rounded-lg border-2 border-[#b91c1c] bg-white px-4 py-3 font-semibold text-[#b91c1c]">
          {t("সতর্কতা: demo PIN (1234) এখনো চালু আছে — Settings থেকে এখনই নিজের শক্ত manager PIN বসান।",
             "Warning: the demo PIN (1234) is still active — set your own strong manager PIN in Settings now.")}
        </p>
      )}
      {data.broadcasts.map((b) => (
        <div key={b.id} role="status" className="mb-4 rounded-lg border border-[var(--brand)] bg-[var(--brand-soft)] px-4 py-3 text-[var(--brand-ink)]">
          <p className="font-bold">{b.title}</p>
          <p className="text-sm">{b.body}</p>
          <p className="mt-0.5 text-xs opacity-75">{fmtDT(b.createdAt)}</p>
        </div>
      ))}
      <WaiterAlarmBanner restaurantId={restaurantId} pin={pin} calls={data.waiterCalls} floorMode={data.brand.floorMode} floors={data.brand.floors} onNotice={setNotice} />
      <p role={data.tenant.billing.state === "grace" || data.tenant.billing.state === "suspended" ? "alert" : "status"}
        className={`mb-4 rounded-lg border px-4 py-3 text-sm font-medium ${data.tenant.billing.state === "grace" || data.tenant.billing.state === "suspended" ? "border-[#b91c1c] bg-white text-[#b91c1c]" : "border-[var(--brand)] bg-[var(--brand-soft)] text-[var(--brand-ink)]"}`}>
        <strong>{billingLabel(data.tenant.billing, t)}.</strong>{" "}
        {data.tenant.billing.state === "trial" && t(
          `30 দিনের free trial (Standard-এর সব ফিচার) ${dateLabel(data.tenant.trialEndsAt)} পর্যন্ত, আর ${Math.max(0, data.tenant.billing.daysLeft)} দিন বাকি। Subscription prepaid: প্রথম মাসের ${money(data.tenant.planPrice)} trial শেষ হওয়ার আগেই (${dateLabel(data.tenant.billing.payBeforeAt)}-এর আগে) bKash/Nagad-এ advance দিলে ordering নিরবচ্ছিন্ন চলবে।`,
          `30-day free trial (full Standard features) until ${dateLabel(data.tenant.trialEndsAt)}, ${Math.max(0, data.tenant.billing.daysLeft)} day(s) left. Billing is prepaid: pay the first month (${money(data.tenant.planPrice)}) in advance before the trial ends (before ${dateLabel(data.tenant.billing.payBeforeAt)}) via bKash/Nagad to keep ordering running without a break.`)}
        {data.tenant.billing.state === "trial_paid" && t(
          `Trial ${dateLabel(data.tenant.trialEndsAt)} পর্যন্ত, তারপরের মাসও advance পরিশোধ হয়েছে — পরের payment ${dateLabel(data.tenant.billing.payBeforeAt)}-এর আগে দিতে হবে।`,
          `Trial until ${dateLabel(data.tenant.trialEndsAt)} and the following month is already paid in advance — the next payment is due before ${dateLabel(data.tenant.billing.payBeforeAt)}.`)}
        {data.tenant.billing.state === "paid" && t(
          `এই cycle ${dateLabel(data.tenant.billing.cycleEndsAt)} পর্যন্ত advance পরিশোধিত। পরের মাসের ${money(data.tenant.planPrice)} ওই তারিখের আগেই advance দিতে হবে — postpaid নেই।`,
          `This cycle is paid in advance until ${dateLabel(data.tenant.billing.cycleEndsAt)}. The next month (${money(data.tenant.planPrice)}) must be paid in advance before that date — no postpaid.`)}
        {data.tenant.billing.state === "grace" && t(
          `নতুন মাস শুরু হয়ে গেছে কিন্তু advance payment হয়নি, তাই ordering বন্ধ আছে। ${dateLabel(data.tenant.billing.graceEndsAt)} পর্যন্ত grace period — এর মধ্যে ${money(data.tenant.planPrice)} advance দিলেই সব আবার চালু হবে, data নিরাপদে আছে।`,
          `The new month has started without the advance payment, so ordering is paused. Grace period until ${dateLabel(data.tenant.billing.graceEndsAt)} — pay ${money(data.tenant.planPrice)} in advance within it and everything reopens; your data is safe.`)}
        {data.tenant.billing.state === "suspended" && t(
          `Advance payment বাকি থাকায় workspace suspended — ordering বন্ধ, কিন্তু menu/order/bill সব নিরাপদে আছে। ${money(data.tenant.planPrice)} advance payment হলেই আবার চালু হবে।`,
          `Workspace suspended for overdue advance payment — ordering is paused, but menu, orders and bills are all safe. It reopens as soon as the ${money(data.tenant.planPrice)} advance payment is recorded.`)}
      </p>

      {section === "overview" && (<>
      <section aria-label="Today" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          [t("আজকের বিক্রি", "Today's sales"), money(data.todaySales)],
          [t("আজ cash", "Cash today"), money(data.todayCashSales)],
          [t("আজ online (PortPos)", "Online (PortPos) today"), money(data.todayOnlineSales)],
          [t("Gateway fee বাদে net", "Net after gateway fees"), money(data.todayNet)],
          [t("আজকের অর্ডার", "Orders today"), String(data.todayOrders)],
          [t("বিল পরিশোধ হয়েছে", "Bills settled"), String(data.todayPaidOrders)],
          [t("আজ gateway fee", "Gateway fees today"), money(data.todayFees)],
          [t("টেবিল", "Tables"), `${data.tenant.tableCount} / ${data.tenant.maxTables}`],
        ].map(([label, value]) => (
          <div key={label} className="flex min-w-0 flex-col rounded-xl bg-[var(--brand)] p-4 text-[var(--on-accent)]">
            <p className="min-h-8 text-xs uppercase leading-4 tracking-widest opacity-75">{label}</p>
            <p className="mt-1 text-2xl font-bold">{value}</p>
          </div>
        ))}
      </section>

      {(data.pendingBookings > 0 || data.orders.some((o) => o.billRequested && !o.paid)) && (
        <section aria-label="Alerts" className="mt-6 rounded-xl border border-[var(--brand)] bg-[var(--brand-soft)] p-4">
          <h2 className="flex items-center gap-2 font-semibold text-[var(--brand-ink)]">
            <BellRing size={17} aria-hidden /> {t("মনোযোগ দিন", "Needs attention")}
          </h2>
          <ul className="mt-2 space-y-2">
            {data.pendingBookings > 0 && (
              <li className="flex items-center justify-between gap-3 text-sm">
                <span>
                  <strong>{data.pendingBookings} {t("টি নতুন বুকিং অনুরোধ", "new booking requests")}</strong>
                  {" "}— {t("কাস্টমারকে কল করে নিশ্চিত করুন।", "call the customer to confirm.")}
                </span>
                <span className="shrink-0 rounded-full bg-[var(--brand)] px-2.5 py-1 text-xs font-bold text-[var(--on-accent)]">
                  New
                </span>
              </li>
            )}
            {[...new Set(data.orders.filter((o) => o.billRequested && !o.paid).map((o) => o.tableNo))].map((tbl) => (
              <li key={`bill-${tbl}`} className="flex items-center justify-between gap-3 text-sm">
                <span><strong>{tableName(tbl)}</strong> {t("বিল চেয়েছেন", "requested their bill")}</span>
                <button
                  type="button"
                  onClick={() => { setBillTable(tbl); setSection("billing"); }}
                  className="shrink-0 rounded-lg bg-[var(--brand)] px-3 py-1.5 font-medium text-[var(--on-accent)]"
                >
                  {t("বিল খুলুন", "Open bill")}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <WaiterCallHistory history={data.waiterCallHistory} floorMode={data.brand.floorMode} floors={data.brand.floors} />

      <section aria-label="Overview charts" className="mt-6 grid gap-3 lg:grid-cols-3">
        <div className="rounded-xl border border-[var(--brand-line)] bg-white p-4">
          <h3 className="text-sm font-semibold text-[var(--brand-ink)]">Today: cash vs online</h3>
          {(() => {
            const total = Math.max(1, data.todayCashSales + data.todayOnlineSales);
            return (
              <div className="mt-3 space-y-2 text-sm">
                <div>
                  <div className="flex justify-between"><span>Cash</span><strong>{money(data.todayCashSales)}</strong></div>
                  <div className="mt-1 h-3 rounded bg-[var(--brand-soft)]"><div className="h-3 rounded bg-[var(--brand)]" style={{ width: `${(data.todayCashSales / total) * 100}%` }} /></div>
                </div>
                <div>
                  <div className="flex justify-between"><span>Online (PortPos)</span><strong>{money(data.todayOnlineSales)}</strong></div>
                  <div className="mt-1 h-3 rounded bg-[var(--brand-soft)]"><div className="h-3 rounded bg-[var(--sage)]" style={{ width: `${(data.todayOnlineSales / total) * 100}%` }} /></div>
                </div>
              </div>
            );
          })()}
        </div>
        <div className="rounded-xl border border-[var(--brand-line)] bg-white p-4">
          <h3 className="text-sm font-semibold text-[var(--brand-ink)]">This month</h3>
          <dl className="mt-3 space-y-1.5 text-sm">
            <div className="flex justify-between"><dt className="text-[var(--dim)]">Sales</dt><dd className="font-semibold">{money(monthExpenses.data?.salesThisMonth ?? 0)}</dd></div>
            <div className="flex justify-between"><dt className="text-[var(--dim)]">Expenses</dt><dd className="font-semibold">{money(monthExpenses.data?.totalExpenses ?? 0)}</dd></div>
            <div className="flex justify-between border-t border-[var(--brand-line)] pt-1.5"><dt>Net profit</dt><dd className="font-bold text-[var(--brand-ink)]">{money(monthExpenses.data?.netProfit ?? 0)}</dd></div>
          </dl>
          <button type="button" onClick={() => setSection("expenses")} className="mt-2 text-sm font-medium text-[var(--brand)] underline">Open expenses</button>
        </div>
        <div className="rounded-xl border border-[var(--brand-line)] bg-white p-4">
          <h3 className="text-sm font-semibold text-[var(--brand-ink)]">Subscription</h3>
          <p className="mt-2 text-sm text-[var(--dim)]">
            {planLabel(data.tenant.plan)} · {data.tenant.status} ·{" "}
            {billingLabel(data.tenant.billing, t)}
          </p>
          <p className="mt-1 text-sm font-semibold text-[var(--brand-ink)]">
            {money(data.tenant.planPrice)}/{t("মাস (prepaid)", "month (prepaid)")} ·{" "}
            {t(`পরের payment ${dateLabel(data.tenant.billing.payBeforeAt)}-এর আগে`, `next payment due before ${dateLabel(data.tenant.billing.payBeforeAt)}`)}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={() => setSection("bookings")} className="rounded-lg bg-[var(--brand-soft)] px-3 py-1.5 text-sm font-medium text-[var(--brand-ink)]">
              Bookings{data.pendingBookings > 0 ? ` (${data.pendingBookings} new)` : ""}
            </button>
            <button type="button" onClick={onOpenKitchen} className="rounded-lg bg-[var(--brand)] px-3 py-1.5 text-sm font-medium text-[var(--on-accent)]">Open kitchen display</button>
          </div>
        </div>
      </section>
      <ReviewsPanel data={data} />
      <SuggestionInbox suggestions={data.suggestions} restaurantId={restaurantId} pin={pin}
        scope="manager"
        title={t("Customer পরামর্শ (নাম ছাড়া)", "Customer suggestions (anonymous)")}
        emptyText={t("এখনো কোনো পরামর্শ আসেনি। Customer More menu বা বিলের পর নাম ছাড়াই পরামর্শ পাঠাতে পারবেন।", "No suggestions yet. Customers can send anonymous suggestions from the More menu or after their bill.")} />
      {data.branches.length > 1 && (
        <section aria-label="All branches" className="mt-4 rounded-xl border border-[var(--brand-line)] bg-white p-4">
          <h3 className="text-sm font-semibold text-[var(--brand-ink)]">
            সব শাখা (multi-branch) · আজকের মোট বিক্রি {money(data.branches.reduce((sum, b) => sum + b.todaySales, 0))}
          </h3>
          <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {data.branches.map((b) => (
              <div key={b.id} className={`rounded-lg border p-3 text-sm ${b.id === restaurantId ? "border-[var(--brand)] bg-[var(--brand-soft)]" : "border-[var(--brand-line)]"}`}>
                <p className="font-semibold text-[var(--brand-ink)]">{b.name}</p>
                <p className="text-[var(--dim)]">eivhai.com/{b.slug} · {planLabel(b.plan)} · {statusLabel(b.status)}</p>
                <p className="mt-1">আজ {money(b.todaySales)} · {b.todayOrders} অর্ডার</p>
                {b.id !== restaurantId && (
                  <button type="button" onClick={() => onSwitchBranch(b.id)}
                    className="mt-2 rounded-lg bg-[var(--brand)] px-3 py-2 text-sm font-semibold text-[var(--on-accent)]">
                    এই শাখায় যান
                  </button>
                )}
              </div>
            ))}
          </div>
          <p className="mt-2 text-xs text-[var(--dim)]">শাখা বদলালে ওই শাখার manager PIN লাগতে পারে। নতুন শাখা যোগ করতে একই মালিকের ফোন নম্বর দিয়ে আরেকটা restaurant register করুন।</p>
        </section>
      )}
      {data.stock.some((x) => x.low) && (
        <p role="alert" className="mt-4 rounded-xl border border-[var(--brand)] bg-[var(--brand-soft)] px-4 py-3 text-sm font-medium text-[var(--brand-ink)]">
          Low stock: {data.stock.filter((x) => x.low).map((x) => `${x.name} (${x.qty} ${x.unit})`).join(", ")}
          {" "}<button type="button" onClick={() => setSection("expenses")} className="font-semibold underline">Open stock</button>
        </p>
      )}
      </>)}
      {section === "pos" && (
        <CaptainPos restaurantId={restaurantId} pin={pin} data={data} onNotice={setNotice} />
      )}
      {section === "staff" && (
        <StaffSection restaurantId={restaurantId} pin={pin} data={data} onNotice={setNotice} />
      )}
      {section === "billing" && (
      <section aria-label="Settle a table bill" className="mt-6">
        <h2 className="font-serif-display text-2xl font-bold text-[var(--brand-ink)]">Billing</h2>
        {billTables.length === 0 ? (
          <p className="mt-2 text-sm text-[var(--dim)]">No open table bills right now.</p>
        ) : (
          <>
            <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Table with open bill">
              {billTables.map((t) => (
                <button
                  key={t}
                  type="button"
                  aria-pressed={activeBillTable === t}
                  onClick={() => setBillTable(t)}
                  className={`rounded-lg px-4 py-2 text-sm font-semibold ${
                    activeBillTable === t
                      ? "bg-[var(--brand)] text-[var(--on-accent)]"
                      : "border border-[var(--brand-line)] bg-white text-[var(--brand-ink)]"
                  }`}
                >
                  {tableName(t)} · {money((unpaidByTable.get(t) ?? []).reduce((s, o) => s + o.total, 0))}
                </button>
              ))}
            </div>
            {activeBillTable !== null && (
              <div className="max-w-xl">
                <BillPanel
                  key={activeBillTable}
                  restaurantId={restaurantId}
                  brandName={data.brand.restaurantName}
                  logoUrl={data.brand.logoUrl}
                  orders={unpaidByTable.get(activeBillTable) ?? []}
                  vatRate={data.billing.vatRate}
                  serviceRate={data.billing.serviceRate}
                  tableNo={activeBillTable}
                  allowDiscount
                  managerPin={pin}
                  onReceipt={onReceipt}
                  onNotice={setNotice}
                />
              </div>
            )}
          </>
        )}
      </section>
      )}
      {section === "orders" && (
        <section aria-label="Orders" className="mt-6">
          <h2 className="font-serif-display text-2xl font-bold text-[var(--brand-ink)]">Orders · all tables</h2>
          <label htmlFor="order-search" className="mt-3 block text-sm font-medium">Search orders</label>
          <input
            id="order-search"
            aria-label="Search orders by order ID, table or date"
            value={orderSearch}
            onChange={(e) => setOrderSearch(e.target.value)}
            placeholder="Order ID (T07-20261223-0116), table, or date"
            className="mt-1 w-full rounded-lg border border-[var(--brand-line)] bg-white px-3 py-2.5"
          />
          <div className="mt-3 space-y-2">
            {data.orders.length === 0 && <p className="text-sm text-[var(--dim)]">No orders yet today.</p>}
            {data.orders
              .filter((o) => {
                const q = orderSearch.trim().toLowerCase();
                if (!q) return true;
                const dateStr = fmtD(o.createdAt);
                return o.orderCode.toLowerCase().includes(q)
                  || o.customerName.toLowerCase().includes(q)
                  || o.customerPhone.includes(q)
                  || String(o.tableNo) === q
                  || `table ${pad(o.tableNo)}`.includes(q)
                  || dateStr.includes(q)
                  || o.createdAt.slice(0, 10).includes(q);
              })
              .slice(0, 30).map((o) => (
              <article key={o.id} className="rounded-xl border border-[var(--brand-line)] bg-white p-3.5 text-sm">
                <div className="flex justify-between gap-2">
                  <strong className="text-[var(--brand-ink)]">{o.orderCode} · {tableName(o.tableNo)}</strong>
                  <span className="text-[var(--dim)]">
                    {fmtT(o.createdAt)}
                  </span>
                </div>
                <p className="mt-0.5 text-[var(--dim)]">
                  {o.items.map((i) => `${i.qty}× ${i.name}${i.modifierLabel ? ` (${i.modifierLabel})` : ""}`).join(", ")}
                </p>
                <p className="mt-1 flex justify-between">
                  <span className="capitalize">
                    {o.orderType === "delivery" ? `Delivery · ${o.platform}${o.externalRef ? ` #${o.externalRef}` : ""} · commission ${o.commissionPct}% · ` : ""}
                    {o.orderType === "parcel" ? "Parcel · " : ""}
                    {o.orderType === "parcel" && o.status === "served" ? "picked up" : o.status}
                    {o.paid ? ` · paid (${o.paymentMethod})` : " · unpaid"}
                    {o.extraMinutes > 0 && o.status !== "served" && (
                      <span className="ml-1 rounded-full bg-[var(--brand)] px-2 py-0.5 text-xs font-bold normal-case text-[var(--on-accent)]">
                        Delayed +{o.extraMinutes} min · ETA {o.prepMinutes + o.extraMinutes} min
                      </span>
                    )}
                    {o.orderType !== "dine_in" ? ` · ${o.customerName} ${o.customerPhone}` : ""}
                  </span>
                  <strong>{money(o.total)}</strong>
                </p>
              </article>
            ))}
          </div>
        </section>
      )}
      {section === "billing" && (
        <section aria-label="Payment records" className="mt-10">
          <h2 className="font-serif-display text-2xl font-bold text-[var(--brand-ink)]">Payment records</h2>
          <div className="mt-3 space-y-2">
            {data.bills.length === 0 && <p className="text-sm text-[var(--dim)]">No settled bills yet.</p>}
            {data.bills.slice(0, 30).map((b) => (
              <article key={b.id} className="flex items-center justify-between gap-3 rounded-xl border border-[var(--brand-line)] bg-white p-3.5 text-sm">
                <div className="min-w-0">
                  <strong className="text-[var(--brand-ink)]">{b.invoiceNo}</strong>
                  <p className="text-[var(--dim)]">
                    {tableName(b.tableNo)} · {b.method}
                    {b.provider === "portpos" ? " · PortPos" : " · manual"} ·{" "}
                    {fmtDT(b.createdAt)}
                  </p>
                  {b.orderCodes.length > 0 && (
                    <p className="break-all text-xs text-[var(--dim)]">Order {b.orderCodes.join(", ")}</p>
                  )}
                  {b.provider === "portpos" && (
                    <p className="break-all text-xs text-[var(--dim)]">
                      Txn {b.providerTxnId} · fee {money(b.feeAmount)} · net {money(b.netAmount)}
                    </p>
                  )}
                </div>
                <div className="shrink-0 text-right">
                  <p className="font-bold">{money(b.total)}</p>
                  <button type="button" onClick={() => onReceipt(b, true)} className="font-medium text-[var(--brand)] underline">
                    Reprint receipt
                  </button>
                  {data.contacts[0] && (
                    <a
                      href={waLink(data.contacts[0].phone, `${data.brand.restaurantName} — বিল ${b.invoiceNo}: মোট ${money(b.total)} (${b.method})। ধন্যবাদ!`)}
                      target="_blank" rel="noreferrer"
                      className="block font-medium text-[var(--brand)] underline"
                    >
                      WhatsApp-এ বিল পাঠান
                    </a>
                  )}
                </div>
              </article>
            ))}
            {data.paymentAttempts.length > 0 && (
              <>
                <h3 className="pt-3 text-sm font-semibold text-[var(--brand-ink)]">PortPos payment attempts</h3>
                {data.paymentAttempts.slice(0, 12).map((a) => (
                  <article key={a.id} className="rounded-xl border border-dashed border-[var(--brand-line)] bg-white p-3 text-sm">
                    <div className="flex flex-wrap justify-between gap-2">
                      <strong className="text-[var(--brand-ink)]">{a.invoiceNo}</strong>
                      <span className="rounded-full bg-[var(--brand-soft)] px-2 py-0.5 text-xs font-bold capitalize text-[var(--brand-ink)]">
                        {a.status} · {a.mode}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[var(--dim)]">
                      {tableName(a.tableNo)} · {a.method || "—"} · {money(a.amount)}
                      {a.status === "success" ? ` · fee ${money(a.feeAmount)} · net ${money(a.netAmount)}` : ""}
                      {" · "}
                      {fmtDT(a.createdAt)}
                    </p>
                    {a.providerTxnId && <p className="break-all text-xs text-[var(--dim)]">Txn {a.providerTxnId}</p>}
                    {a.failureReason && <p className="text-xs text-[var(--dim)]">{a.failureReason}</p>}
                  </article>
                ))}
              </>
            )}
          </div>
        </section>
      )}
      {section === "billing" && (
      <OffersManager restaurantId={restaurantId} pin={pin} data={data} onNotice={setNotice} />
      )}
      {section === "billing" && (
        <ZReportPanel restaurantId={restaurantId} pin={pin} data={data} onNotice={setNotice} />
      )}
      {(section === "overview" || section === "billing" || section === "tables") && (
        <CashPendingPanel restaurantId={restaurantId} pin={pin} data={data} onNotice={setNotice} />
      )}
      {section === "billing" && (
        <CharityPanel restaurantId={restaurantId} pin={pin} data={data} onNotice={setNotice} />
      )}
      {section === "billing" && (
        <WhatsAppPanel data={data} />
      )}
      {section === "bookings" && (
      <BookingsInbox restaurantId={restaurantId} pin={pin} data={data} onNotice={setNotice} />
      )}
      {section === "orders" && (
      <section aria-label="Parcel orders" className="mt-10">
        <h2 className="font-serif-display text-2xl font-bold text-[var(--brand-ink)]">Parcel orders</h2>
        <p className="mt-1 text-sm text-[var(--dim)]">
          Takeaway orders from the reception QR. Status: preparing → ready → picked up.
          Unpaid parcels can be settled at pickup (cash/bKash) or paid online by the customer via PortPos.
        </p>
        <div className="mt-3 space-y-2">
          {data.orders.filter((o) => o.orderType === "parcel").length === 0 && (
            <p className="text-sm text-[var(--dim)]">No parcel orders yet.</p>
          )}
          {data.orders.filter((o) => o.orderType === "parcel").slice(0, 20).map((o) => (
            <article key={o.id} className="rounded-xl border border-[var(--brand-line)] bg-white p-3.5 text-sm">
              <div className="flex flex-wrap justify-between gap-2">
                <strong className="text-[var(--brand-ink)]">
                  {o.orderCode}
                  <span className="ml-2 rounded-full bg-[var(--brand)] px-2 py-0.5 text-xs font-bold uppercase tracking-wide text-[var(--on-accent)]">
                    Parcel
                  </span>
                </strong>
                <span className="text-[var(--dim)]">
                  {o.status === "served" ? "Picked up" : o.status === "cooking" ? "Preparing" : o.status}
                  {o.paid ? ` · paid (${o.paymentMethod})` : " · unpaid"}
                </span>
              </div>
              <p className="mt-0.5 text-[var(--dim)]">
                {o.customerName} · {o.customerPhone}
                {o.pickupAt
                  ? ` · pickup ${fmtDT(o.pickupAt)}`
                  : " · pickup ASAP"}
                {" · "}{o.items.map((i) => `${i.qty}× ${i.name}`).join(", ")}
                {o.parcelFee > 0 ? ` · packaging ${money(o.parcelFee)}` : ""}
              </p>
              <div className="mt-1 flex items-center justify-between">
                <strong>{money(o.total)}</strong>
                {!o.paid && o.status !== "cancelled" && (
                  <button
                    type="button"
                    aria-expanded={parcelSettlePhone === o.customerPhone}
                    onClick={() => setParcelSettlePhone(
                      parcelSettlePhone === o.customerPhone ? null : o.customerPhone,
                    )}
                    className="rounded-lg bg-[var(--brand)] px-3 py-1.5 text-sm font-medium text-[var(--on-accent)]"
                  >
                    Settle at pickup
                  </button>
                )}
              </div>
              {parcelSettlePhone === o.customerPhone && !o.paid && (
                <div className="max-w-xl">
                  <BillPanel
                    restaurantId={restaurantId}
                    brandName={data.brand.restaurantName}
                    logoUrl={data.brand.logoUrl}
                    orders={data.orders.filter(
                      (x) => x.orderType === "parcel" && !x.paid
                        && x.status !== "cancelled" && x.customerPhone === o.customerPhone,
                    )}
                    vatRate={data.billing.vatRate}
                    serviceRate={data.billing.serviceRate}
                    tableNo={0}
                    customerPhone={o.customerPhone}
                    allowDiscount
                    managerPin={pin}
                    onReceipt={onReceipt}
                    onNotice={setNotice}
                  />
                </div>
              )}
            </article>
          ))}
        </div>
      </section>

      )}
      {section === "orders" && (
        <DeliveryIntake restaurantId={restaurantId} pin={pin} data={data} onNotice={setNotice} />
      )}
      {section === "games" && (
      <GameLeaderboardManager restaurantId={restaurantId} pin={pin} data={data} onNotice={setNotice} />
      )}
      {section === "expenses" && (<>
      <ExpensesSection restaurantId={restaurantId} pin={pin} brandName={data.brand.restaurantName} onNotice={setNotice} />
      <StockManager restaurantId={restaurantId} pin={pin} data={data} onNotice={setNotice} />
      </>)}
      {section === "menu" && (
      <MenuManager restaurantId={restaurantId} pin={pin} data={data} onNotice={setNotice} />
      )}
      {section === "tables" && (
      <section aria-label="Table QR codes" className="mt-6">
        <h2 className="font-serif-display text-2xl font-bold text-[var(--brand-ink)]">Table QR codes</h2>
        <p className="mt-1 max-w-2xl text-sm text-[var(--dim)]">
          Print and place one on each table. Every QR encodes a real working URL — scanning
          opens the customer menu with that table pre-selected. Until you set your public
          ordering link in profile settings (your production domain), the codes point to
          this page's address. The reception stand card opens parcel ordering.
        </p>
        <FloorView restaurantId={restaurantId} pin={pin} data={data} onNotice={setNotice} />
        <div className="mt-6 rounded-2xl border border-[var(--brand-line)] bg-white p-4 shadow-[var(--shadow-card)]">
          <h3 className="font-serif-display text-lg font-bold text-[var(--brand-ink)]">
            সব টেবিলের QR একসাথে — A4 PDF
          </h3>
          <p className="mt-1 text-sm text-[var(--dim)]">
            A4 কাগজে print করে দাগ বরাবর কেটে প্রতিটা টেবিলে বসান। প্রতিটা কার্ডে QR-এর
            ঠিক নিচে বড় করে টেবিল নম্বর থাকবে।
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <div className="flex overflow-hidden rounded-xl border border-[var(--brand-line)]" role="group" aria-label="A4 পেজে কয়টা QR কার্ড">
              {([6, 8] as const).map((n) => (
                <button key={n} type="button" aria-pressed={qrPerPage === n}
                  onClick={() => setQrPerPage(n)}
                  className={`min-h-12 px-4 font-bold ${qrPerPage === n ? "bg-[var(--brand)] text-[var(--on-accent)]" : "bg-white text-[var(--brand-ink)]"}`}>
                  পেজে {n}টা{n === 6 ? " (বড় কার্ড)" : ""}
                </button>
              ))}
            </div>
            <label className="flex min-h-12 items-center gap-2 font-medium text-[var(--brand-ink)]">
              <input type="checkbox" checked={qrIncludeReception}
                onChange={(e) => setQrIncludeReception(e.target.checked)}
                className="h-5 w-5 accent-[var(--brand)]" />
              Reception parcel QR-ও যোগ করুন
            </label>
            <button type="button"
              onClick={() => {
                const cards = buildAllQrCards();
                setQrPreview({
                  title: "A4 QR PDF — Preview",
                  cards,
                  perPage: qrPerPage,
                  downloadLabel: "Download / Print PDF",
                  onDownload: async () => {
                    await downloadQrA4Pdf(cards, qrPerPage, `${data.tenant.slug}-table-qr-a4-${qrPerPage}per-page.pdf`);
                    setNotice(`A4 PDF download হয়েছে — পেজে ${qrPerPage}টা করে কার্ড, দাগ বরাবর কেটে টেবিলে বসান।`);
                  },
                });
              }}
              className="min-h-12 rounded-xl border-2 border-[var(--brand)] bg-white px-5 font-bold text-[var(--brand-ink)]">
              Preview দেখুন
            </button>
            <button type="button" disabled={qrBusy !== ""}
              onClick={async () => {
                setQrBusy("a4");
                try {
                  await downloadQrA4Pdf(buildAllQrCards(), qrPerPage, `${data.tenant.slug}-table-qr-a4-${qrPerPage}per-page.pdf`);
                  setNotice(`A4 PDF download হয়েছে — পেজে ${qrPerPage}টা করে কার্ড, দাগ বরাবর কেটে টেবিলে বসান।`);
                } catch {
                  setNotice("PDF তৈরি করা যায়নি — আবার চেষ্টা করুন।");
                } finally {
                  setQrBusy("");
                }
              }}
              className="min-h-12 rounded-xl bg-[var(--brand)] px-5 font-bold text-[var(--on-accent)] disabled:opacity-50">
              {qrBusy === "a4" ? "PDF তৈরি হচ্ছে…" : "Download all QR — A4 PDF"}
            </button>
          </div>
        </div>
        <div className="mt-6 max-w-sm">
          <div
            id="reception-parcel-qr"
            className="rounded-2xl p-6 text-center text-white shadow-lg"
            style={{ background: data.profile.baseColor }}
          >
            <div className="flex justify-center">
              <LogoMark name={data.brand.restaurantName} logoUrl={data.brand.logoUrl} size={56} />
            </div>
            <p className="font-serif-display mt-2 text-2xl font-bold">{data.brand.restaurantName}</p>
            <p className="mt-1 text-lg font-semibold">Parcel order করুন — QR scan করুন</p>
            <p className="text-sm opacity-85">Takeaway order · নাম ও ফোন দিলেই হবে · login লাগবে না</p>
            <div className="mx-auto mt-4 w-fit rounded-xl bg-white p-3">
              <QRCode
                value={qrOrderUrl(data.orderBaseUrl, data.tenant.slug, undefined, true, data.parcelToken)}
                size={168}
                fgColor={mixHex(data.profile.baseColor, "#000000", 0.25)}
              />
            </div>
            <p className="font-serif-display mt-3 text-3xl font-extrabold tracking-wide">RECEPTION</p>
            <p className="text-base font-semibold opacity-90">Parcel order · নিয়ে যাবেন</p>
            <p className="mt-1 text-sm opacity-85">eivhai.com/{data.tenant.slug}</p>
            <p className="mt-1 text-sm font-semibold">
              {data.profile.wifiSsid ? `ফ্রি Wi-Fi: ${data.profile.wifiSsid}` : "ফ্রি Wi-Fi আছে"}
            </p>
          </div>
          <button type="button"
            onClick={() => {
              const info: QrCardInfo = {
                elementId: "reception-parcel-qr", restaurantName: data.brand.restaurantName,
                logoUrl: data.brand.logoUrl, baseColor: data.profile.baseColor,
                bigLabel: "RECEPTION", subLabel: "Parcel order · নিয়ে যাবেন",
                detail: "Takeaway · নাম ও ফোন দিলেই হবে",
                wifiSsid: data.profile.wifiSsid, linkLabel: `/r/${data.tenant.slug}`,
              };
              setQrPreview({
                title: "Reception QR — Preview", cards: [info], perPage: 1,
                downloadLabel: "Download / Print PDF",
                onDownload: async () => {
                  await downloadQrCardPdf(info, `${data.tenant.slug}-reception-parcel-qr.pdf`);
                  setNotice("Reception QR PDF download হয়েছে।");
                },
              });
            }}
            className="mt-2 min-h-11 w-full rounded-lg border-2 border-[var(--brand)] bg-white font-bold text-[var(--brand-ink)]">
            Preview দেখুন
          </button>
          <div className="mt-2 grid grid-cols-3 gap-2">
            {([
              ["PNG", () => downloadQrCardPng({
                elementId: "reception-parcel-qr", restaurantName: data.brand.restaurantName,
                logoUrl: data.brand.logoUrl, baseColor: data.profile.baseColor,
                bigLabel: "RECEPTION", subLabel: "Parcel order · নিয়ে যাবেন",
                detail: "Takeaway · নাম ও ফোন দিলেই হবে",
                wifiSsid: data.profile.wifiSsid, linkLabel: `/r/${data.tenant.slug}`,
              }, `${data.tenant.slug}-reception-parcel-qr.png`)],
              ["PDF", () => downloadQrCardPdf({
                elementId: "reception-parcel-qr", restaurantName: data.brand.restaurantName,
                logoUrl: data.brand.logoUrl, baseColor: data.profile.baseColor,
                bigLabel: "RECEPTION", subLabel: "Parcel order · নিয়ে যাবেন",
                detail: "Takeaway · নাম ও ফোন দিলেই হবে",
                wifiSsid: data.profile.wifiSsid, linkLabel: `/r/${data.tenant.slug}`,
              }, `${data.tenant.slug}-reception-parcel-qr.pdf`)],
              ["SVG", () => downloadQrSvg("reception-parcel-qr", `${data.tenant.slug}-reception-parcel-qr.svg`)],
            ] as const).map(([label, fn]) => (
              <button key={label} type="button"
                aria-label={`Download reception parcel QR card (${label})`}
                onClick={() => { void Promise.resolve(fn()).catch(() => setNotice("Download করা যায়নি — আবার চেষ্টা করুন।")); }}
                className="min-h-11 rounded-lg border border-[var(--brand)] bg-white py-2.5 font-bold text-[var(--brand-ink)]">
                {label}
              </button>
            ))}
          </div>
          <p className="mt-1 text-xs text-[var(--dim)]">
            Print this stand card for the reception desk. For a paper printout, use your browser/device print option.
          </p>
        </div>
        {[...new Set(data.tables.map((t) => t.floorLabel))].map((label) => (
          <div key={label || "all"} className="mt-5">
            {label && <h4 className="font-serif-display text-lg font-bold text-[var(--brand-ink)]">{label}</h4>}
            <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {data.tables.filter((x) => x.floorLabel === label).map((row) => {
                const t = row.tableNo;
                const value = qrOrderUrl(data.orderBaseUrl, data.tenant.slug, t, false, data.tableTokens.find((x) => x.tableNo === t)?.token ?? "");
                return (
                  <div key={t} id={`table-qr-${t}`} className="rounded-xl border border-[var(--brand-line)] bg-white p-4 text-center">
                    <div className="flex justify-center">
                      <LogoMark name={data.brand.restaurantName} logoUrl={data.brand.logoUrl} size={36} />
                    </div>
                    <p className="font-serif-display mt-1 text-sm font-bold text-[var(--brand-ink)]">{data.brand.restaurantName}</p>
                    <div className="mx-auto mt-2 w-fit bg-white p-1">
                      <QRCode value={value} size={104} fgColor={mixHex(data.profile.baseColor, "#000000", 0.25)} />
                    </div>
                    <p className="mt-2 text-2xl font-extrabold leading-tight tracking-tight text-[var(--brand-ink)]">Table {row.tableId}</p>
                    {label && <p className="text-base font-bold text-[var(--brand)]">{label}</p>}
                    <p className="text-xs font-semibold text-[var(--brand-ink)]">
                      {row.seats} seats{row.zone ? ` · ${row.zone}` : ""}
                    </p>
                    <p className="text-xs text-[var(--dim)]">Scan to order · login লাগবে না</p>
                    <p className="mt-1 break-words text-sm font-semibold text-[var(--brand-ink)]">
                      {data.profile.wifiSsid ? `ফ্রি Wi-Fi: ${data.profile.wifiSsid}` : "ফ্রি Wi-Fi আছে"}
                    </p>
                    <div className="mt-3 grid grid-cols-3 gap-1.5">
                      {([
                        ["PNG", () => downloadQrCardPng({
                          elementId: `table-qr-${t}`, restaurantName: data.brand.restaurantName,
                          logoUrl: data.brand.logoUrl, baseColor: data.profile.baseColor,
                          bigLabel: `Table ${row.tableId}`, subLabel: label,
                          detail: `${row.seats} seats${row.zone ? ` · ${row.zone}` : ""}`,
                          wifiSsid: data.profile.wifiSsid, linkLabel: `/r/${data.tenant.slug}`,
                        }, `${data.tenant.slug}-table-${row.tableId}-qr.png`)],
                        ["PDF", () => downloadQrCardPdf({
                          elementId: `table-qr-${t}`, restaurantName: data.brand.restaurantName,
                          logoUrl: data.brand.logoUrl, baseColor: data.profile.baseColor,
                          bigLabel: `Table ${row.tableId}`, subLabel: label,
                          detail: `${row.seats} seats${row.zone ? ` · ${row.zone}` : ""}`,
                          wifiSsid: data.profile.wifiSsid, linkLabel: `/r/${data.tenant.slug}`,
                        }, `${data.tenant.slug}-table-${row.tableId}-qr.pdf`)],
                        ["SVG", () => downloadQrSvg(`table-qr-${t}`, `${data.tenant.slug}-table-${row.tableId}-qr.svg`)],
                      ] as const).map(([dlLabel, fn]) => (
                        <button key={dlLabel} type="button"
                          aria-label={`Download Table ${row.tableId} QR card (${dlLabel})`}
                          onClick={() => { void Promise.resolve(fn()).catch(() => setNotice("Download করা যায়নি — আবার চেষ্টা করুন।")); }}
                          className="min-h-11 rounded-lg border border-[var(--brand)] bg-white px-1 py-2 text-sm font-bold text-[var(--brand-ink)]">
                          {dlLabel}
                        </button>
                      ))}
                    </div>
                    <button type="button"
                      aria-label={`Preview Table ${row.tableId} QR card`}
                      onClick={() => {
                        const info: QrCardInfo = {
                          elementId: `table-qr-${t}`, restaurantName: data.brand.restaurantName,
                          logoUrl: data.brand.logoUrl, baseColor: data.profile.baseColor,
                          bigLabel: `Table ${row.tableId}`, subLabel: label,
                          detail: `${row.seats} seats${row.zone ? ` · ${row.zone}` : ""}`,
                          wifiSsid: data.profile.wifiSsid, linkLabel: `/r/${data.tenant.slug}`,
                        };
                        setQrPreview({
                          title: `Table ${row.tableId} QR — Preview`, cards: [info], perPage: 1,
                          downloadLabel: "Download / Print PDF",
                          onDownload: async () => {
                            await downloadQrCardPdf(info, `${data.tenant.slug}-table-${row.tableId}-qr.pdf`);
                            setNotice(`Table ${row.tableId} QR PDF download হয়েছে।`);
                          },
                        });
                      }}
                      className="mt-2 min-h-11 w-full rounded-lg border-2 border-[var(--brand)] bg-white text-sm font-bold text-[var(--brand-ink)]">
                      Preview দেখুন
                    </button>
                    <button type="button" onClick={() => openTable(t)}
                      className="mt-1 min-h-11 w-full text-sm font-semibold text-[var(--brand)] underline underline-offset-2">
                      Preview table view
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </section>

      )}
      {section === "reports" && !data.tenant.features.reports && (
        <section aria-label="Reports" className="mt-6 max-w-2xl rounded-xl border border-dashed border-[var(--brand)] bg-[var(--brand-soft)] p-5">
          <h2 className="font-serif-display text-2xl font-bold text-[var(--brand-ink)]">Reports — Premium plan</h2>
          <p className="mt-2 text-sm leading-relaxed text-[var(--dim)]">
            Best seller, peak hour, food cost % আর delivery commission report Premium (৳১,৯৯৯/মাস) প্ল্যানে পাওয়া যায়।
            এই restaurant এখন {planLabel(data.tenant.plan)} প্ল্যানে আছে।
          </p>
        </section>
      )}
      {section === "reports" && data.tenant.features.reports && (
        <section aria-label="Reports" className="mt-6">
          <h2 className="font-serif-display text-2xl font-bold text-[var(--brand-ink)]">Reports</h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              ["Sales today", money(data.todaySales)],
              ["Cash today", money(data.todayCashSales)],
              ["Online today", money(data.todayOnlineSales)],
              ["Gateway fees today", money(data.todayFees)],
              ["Net today", money(data.todayNet)],
              ["Sales this month", money(monthExpenses.data?.salesThisMonth ?? 0)],
              ["Expenses this month", money(monthExpenses.data?.totalExpenses ?? 0)],
              ["Net profit this month", money(monthExpenses.data?.netProfit ?? 0)],
            ].map(([label, value]) => (
              <div key={label} className="rounded-xl border border-[var(--brand-line)] bg-white p-4">
                <p className="text-xs uppercase tracking-widest text-[var(--dim)]">{label}</p>
                <p className="mt-1 text-xl font-bold text-[var(--brand-ink)]">{value}</p>
              </div>
            ))}
          </div>
          <div className="mt-4 grid gap-3 lg:grid-cols-3">
            <div className="rounded-xl border border-[var(--brand-line)] bg-white p-4">
              <h3 className="text-sm font-semibold text-[var(--brand-ink)]">Best sellers (by quantity)</h3>
              <div className="mt-3 space-y-2 text-sm">
                {data.topItems.length === 0 && <p className="text-[var(--dim)]">No orders yet.</p>}
                {data.topItems.map((i) => {
                  const max = Math.max(1, ...data.topItems.map((x) => x.qty));
                  return (
                    <div key={i.name}>
                      <div className="flex justify-between gap-2"><span className="min-w-0 truncate">{i.name}</span><strong>{i.qty}× · {money(i.revenue)}</strong></div>
                      <div className="mt-1 h-3 rounded bg-[var(--brand-soft)]"><div className="h-3 rounded bg-[var(--brand)]" style={{ width: `${(i.qty / max) * 100}%` }} /></div>
                    </div>
                  );
                })}
              </div>
            </div>
            <div className="rounded-xl border border-[var(--brand-line)] bg-white p-4">
              <h3 className="text-sm font-semibold text-[var(--brand-ink)]">Peak hours (sales by hour)</h3>
              <div className="mt-3 space-y-2 text-sm">
                {data.salesByHour.length === 0 && <p className="text-[var(--dim)]">No settled bills yet.</p>}
                {data.salesByHour.map((h) => {
                  const max = Math.max(1, ...data.salesByHour.map((x) => x.total));
                  const label = h.hour === 0 ? "12 AM" : h.hour < 12 ? `${h.hour} AM` : h.hour === 12 ? "12 PM" : `${h.hour - 12} PM`;
                  return (
                    <div key={h.hour}>
                      <div className="flex justify-between"><span>{label}</span><strong>{money(h.total)}</strong></div>
                      <div className="mt-1 h-3 rounded bg-[var(--brand-soft)]"><div className="h-3 rounded bg-[var(--sage)]" style={{ width: `${(h.total / max) * 100}%` }} /></div>
                    </div>
                  );
                })}
              </div>
            </div>
            <div className="rounded-xl border border-[var(--brand-line)] bg-white p-4">
              <h3 className="text-sm font-semibold text-[var(--brand-ink)]">Sales by day (last 7)</h3>
              <div className="mt-3 space-y-2 text-sm">
                {data.salesByDay.length === 0 && <p className="text-[var(--dim)]">No settled bills yet.</p>}
                {data.salesByDay.map((d) => {
                  const max = Math.max(1, ...data.salesByDay.map((x) => x.total));
                  return (
                    <div key={d.day}>
                      <div className="flex justify-between"><span>{d.day}</span><strong>{money(d.total)}</strong></div>
                      <div className="mt-1 h-3 rounded bg-[var(--brand-soft)]"><div className="h-3 rounded bg-[var(--brand-mid)]" style={{ width: `${(d.total / max) * 100}%` }} /></div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
          <div className="mt-4 rounded-xl border border-[var(--brand-line)] bg-white p-4">
            <h3 className="text-sm font-semibold text-[var(--brand-ink)]">PortPos attempts by status</h3>
            <div className="mt-3 space-y-2 text-sm">
              {(["success", "pending", "failed", "cancelled"] as const).map((st) => {
                const n = data.paymentAttempts.filter((a) => a.status === st).length;
                const max = Math.max(1, data.paymentAttempts.length);
                return (
                  <div key={st}>
                    <div className="flex justify-between capitalize"><span>{st}</span><strong>{n}</strong></div>
                    <div className="mt-1 h-3 rounded bg-[var(--brand-soft)]"><div className="h-3 rounded bg-[var(--brand)]" style={{ width: `${(n / max) * 100}%` }} /></div>
                  </div>
                );
              })}
            </div>
            <p className="mt-3 text-sm text-[var(--dim)]">Monthly expense CSV and printable report are in the Expenses section.</p>
          </div>
          <div className="mt-4 grid gap-3 lg:grid-cols-2">
            <div className="rounded-xl border border-[var(--brand-line)] bg-white p-4">
              <h3 className="text-sm font-semibold text-[var(--brand-ink)]">Recipe costing · food cost %</h3>
              {data.plateCosts.length === 0 ? (
                <p className="mt-2 text-sm text-[var(--dim)]">Menu &amp; Items-এ dish edit করে recipe (উপকরণ + পরিমাণ) বসান, আর Expenses → Stock-এ raw material-এর unit price দিন — plate cost ও food cost % এখানে আসবে।</p>
              ) : (
                <ul className="mt-3 space-y-2 text-sm">
                  {data.plateCosts.map((c) => (
                    <li key={c.menuItemId} className="flex flex-wrap justify-between gap-2">
                      <span>{c.name}</span>
                      <span>দাম {money(c.price)} · plate cost {money(c.plateCost)} · <strong>food cost {c.foodCostPct}%</strong></span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="rounded-xl border border-[var(--brand-line)] bg-white p-4">
              <h3 className="text-sm font-semibold text-[var(--brand-ink)]">Delivery commission</h3>
              <p className="mt-2 text-sm text-[var(--dim)]">
                Foodpanda/Pathao-style delivery অর্ডারে মোট commission: <strong className="text-[var(--brand-ink)]">{money(data.commissionTotal)}</strong>
                {" "}({data.orders.filter((o) => o.orderType === "delivery").length}টি delivery অর্ডার)
              </p>
            </div>
          </div>
        </section>
      )}
      {section === "kitchen" && (
        <section aria-label="Kitchen display" className="mt-6 max-w-2xl">
          <h2 className="font-serif-display text-2xl font-bold text-[var(--brand-ink)]">Kitchen display</h2>
          <p className="mt-2 text-sm leading-relaxed text-[var(--dim)]">
            The kitchen board opens without login so it can run on a kitchen tablet — new orders
            appear automatically with a sound alert, and the chef taps one big READY button per order.
            Keep this link on staff devices only.
          </p>
          <button type="button" onClick={onOpenKitchen} className="mt-4 rounded-lg bg-[var(--brand)] px-5 py-3 font-semibold text-[var(--on-accent)]">
            Open kitchen display
          </button>
        </section>
      )}
      {section === "settings" && (<>
      <section aria-label="Production stack" className="mt-6 max-w-3xl">
        <h2 className="font-serif-display text-2xl font-bold text-[var(--brand-ink)]">Production stack path</h2>
        <div className="mt-3 rounded-xl border border-[var(--brand-line)] bg-white p-4 text-sm leading-relaxed text-[var(--dim)]">
          <p>
            This hosted build mirrors the production architecture so it ports cleanly: the backend is
            organised Laravel-style, one module per domain — <strong className="text-[var(--brand-ink)]">tenants/subscriptions</strong>,{" "}
            <strong className="text-[var(--brand-ink)]">menu</strong>,{" "}
            <strong className="text-[var(--brand-ink)]">orders</strong>,{" "}
            <strong className="text-[var(--brand-ink)]">billing</strong>,{" "}
            <strong className="text-[var(--brand-ink)]">payments (PortPos)</strong> and{" "}
            <strong className="text-[var(--brand-ink)]">staff</strong> — each with its own controller
            (API actions) and service logic (tenant isolation, PIN checks, plan limits, payment verification).
          </p>
          <p className="mt-2">
            Data is relational SQL, not documents: <code>restaurants</code> (tenant profile, plan,
            subscription, PortPos config), <code>subscription_payments</code>, <code>menu_items</code>,{" "}
            <code>orders</code>, <code>order_items</code>, <code>bills</code> (provider, txn, fee, net),{" "}
            <code>payment_attempts</code> and <code>waiter_calls</code> — every row scoped by restaurant_id.
          </p>
          <p className="mt-2">
            To run it as a standalone product: <strong className="text-[var(--brand-ink)]">Laravel (PHP) API + MySQL</strong>{" "}
            with this React PWA as the frontend — Sanctum auth, queues/scheduler for prepaid
            subscription billing, Reverb (or polling) for the live chef screen, and the same
            offline outbox sync API. It runs on cheap Bangladeshi shared hosting or a small VPS,
            or containerised with Docker. The module boundaries and table names above carry
            over unchanged.
          </p>
        </div>
      </section>

      <SettingsForm
        key={`${data.profile.name}|${data.profile.baseColor}|${data.profile.tableCount}|${data.billing.vatRate}|${data.orderBaseUrl}|${data.portpos.status}`}
        restaurantId={restaurantId}
        pin={pin}
        data={data}
        onNotice={setNotice}
        onReceipt={onReceipt}
      />
      <HardwareSection restaurantId={restaurantId} restaurantName={data.profile.name}
        ownerName={data.profile.ownerName} phone={data.profile.phone} />
      </>)}
        </div>
      </div>
      <nav aria-label={t("ম্যানেজার অংশ", "Manager sections")} className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-[var(--brand-line)] bg-white/95 backdrop-blur lg:hidden">
        <div className="grid grid-cols-6">
          {MANAGER_NAV.filter((n) => n.main).map((n) => {
            const Icon = n.id === "overview" ? LayoutDashboard
              : n.id === "orders" ? UtensilsCrossed
              : n.id === "tables" ? Table2
              : n.id === "billing" ? Receipt
              : CalendarCheck;
            return (
              <button
                key={n.id}
                type="button"
                aria-pressed={section === n.id}
                onClick={() => setSection(n.id)}
                className={`relative flex min-h-[60px] flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-xs font-semibold leading-tight ${
                  section === n.id ? "bg-[var(--brand)] text-[var(--on-accent)]" : "text-[var(--brand-ink)]"
                }`}
              >
                <Icon size={20} aria-hidden />
                {n.id === "tables" ? t("টেবিল", "Tables") : n.id === "billing" ? t("বিল", "Billing") : n[lang]}
                {n.id === "bookings" && data.pendingBookings > 0 && (
                  <span className="absolute right-1.5 top-1.5 rounded-full bg-[#b91c1c] px-1.5 py-0.5 text-xs font-bold text-white">{data.pendingBookings}</span>
                )}
                {n.id === "orders" && data.waiterCalls.length > 0 && (
                  <span className="absolute right-1.5 top-1.5 rounded-full bg-[#b91c1c] px-1.5 py-0.5 text-xs font-bold text-white">{data.waiterCalls.length}</span>
                )}
              </button>
            );
          })}
          <button
            type="button"
            aria-label={t("আরো অপশন", "More options")}
            onClick={() => setMoreOpen(true)}
            className={`flex min-h-[60px] flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-xs font-semibold leading-tight ${
              MANAGER_NAV.some((n) => !n.main && n.id === section) ? "bg-[var(--brand)] text-[var(--on-accent)]" : "text-[var(--brand-ink)]"
            }`}
          >
            <MoreVertical size={20} aria-hidden />
            {t("আরো", "More")}
          </button>
        </div>
      </nav>
      <div className="lg:hidden">
        <MoreSheet open={moreOpen} onClose={() => setMoreOpen(false)} title={t("আরো অপশন", "More options")}>
          <div className="space-y-1">
            {MANAGER_NAV.filter((n) => !n.main).map((n) => (
              <MoreItem key={n.id}
                icon={n.id === "pos" ? <CreditCard size={21} aria-hidden />
                  : n.id === "kitchen" ? <ChefHat size={21} aria-hidden />
                  : n.id === "menu" ? <UtensilsCrossed size={21} aria-hidden />
                  : n.id === "games" ? <Gamepad2 size={21} aria-hidden />
                  : n.id === "settings" ? <Pencil size={21} aria-hidden />
                  : <Receipt size={21} aria-hidden />}
                label={n[lang]}
                hint={n.id === "settings" ? t("প্রিন্টার, প্রোফাইল, PIN, PortPos", "Printer, profile, PIN, PortPos")
                  : n.id === "menu" ? t("আইটেম, ছবি, size, recipe", "Items, photos, sizes, recipes")
                  : n.id === "reports" ? t("বিক্রি, food cost, Z-report", "Sales, food cost, Z-report")
                  : undefined}
                onClick={() => { setMoreOpen(false); setSection(n.id); }} />
            ))}
          </div>
        </MoreSheet>
      </div>
    </main>
  );
}


/* -------- Counter POS / delivery / staff / Z-report / WhatsApp -------- */

type PosLine = { menuItemId: number; qty: number; variant: string; addons: string[]; requirement: string };

function PosItemPicker({
  data, lines, setLines,
}: {
  data: ManagerState;
  lines: PosLine[];
  setLines: (l: PosLine[]) => void;
}) {
  const [search, setSearch] = useState("");
  const [modifierItem, setModifierItem] = useState<MenuItem | null>(null);
  const add = (item: MenuItem, variant: string, addons: string[], requirement = "") => {
    const key = (l: PosLine) => `${l.menuItemId}|${l.variant}|${l.addons.join("+")}|${l.requirement}`;
    const target = `${item.id}|${variant}|${addons.join("+")}|${requirement}`;
    if (lines.some((l) => key(l) === target)) {
      setLines(lines.map((l) => (key(l) === target ? { ...l, qty: l.qty + 1 } : l)));
    } else {
      setLines([...lines, { menuItemId: item.id, qty: 1, variant, addons, requirement }]);
    }
  };
  const shown = data.menu.filter((m) => m.available
    && (!search.trim() || m.name.toLowerCase().includes(search.trim().toLowerCase())
      || m.category.toLowerCase().includes(search.trim().toLowerCase())));
  const total = lines.reduce((sum, l) => {
    const item = data.menu.find((m) => m.id === l.menuItemId);
    if (!item) return sum;
    const unit = item.price
      + (item.variants.find((v) => v.name === l.variant)?.priceDelta ?? 0)
      + l.addons.reduce((s2, a) => s2 + (item.addons.find((x) => x.name === a)?.price ?? 0), 0);
    return sum + unit * l.qty;
  }, 0);
  return (
    <div>
      <label htmlFor="pos-search" className="text-sm font-medium">Item খুঁজুন</label>
      <input id="pos-search" aria-label="Search menu items" value={search}
        onChange={(e) => setSearch(e.target.value)} placeholder="Burger, biryani, coffee…"
        className="mt-1 w-full rounded-lg border border-[var(--brand-line)] bg-white px-3 py-2.5" />
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
        {shown.map((m) => (
          <div key={m.id} className="overflow-hidden rounded-xl border border-[var(--brand-line)] bg-white">
            <button type="button" aria-label={`Add ${m.name}`}
              onClick={() => (m.variants.length > 0 || m.addons.length > 0 ? setModifierItem(m) : add(m, "", []))}
              className="block min-h-16 w-full p-3 text-left">
              {m.imageUrl && <img src={m.imageUrl} alt={m.name} loading="lazy" onError={(e) => { e.currentTarget.style.display = "none"; }} className="mb-2 h-20 w-full rounded-lg object-cover" />}
              <span className="block font-semibold text-[var(--brand-ink)]">{m.name}</span>
              <span className="text-sm text-[var(--dim)]">{money(m.price)} · {categoryLabel(m.category)}</span>
            </button>
            <button type="button" aria-label={`Customize ${m.name} — size, add-on, extra requirement`}
              onClick={() => setModifierItem(m)}
              className="block min-h-11 w-full border-t border-[var(--brand-line)] px-3 py-1.5 text-left text-xs font-semibold text-[var(--brand)]">
              কাস্টমাইজ ✎ (ঝাল কম/বেশি, extra sauce…)
            </button>
          </div>
        ))}
        {shown.length === 0 && <p className="text-sm text-[var(--dim)]">কোনো item মিলল না।</p>}
      </div>
      {lines.length > 0 && (
        <ul className="mt-3 space-y-1.5 rounded-xl bg-[var(--brand-soft)] p-3.5 text-sm">
          {lines.map((l, i) => {
            const item = data.menu.find((m) => m.id === l.menuItemId);
            if (!item) return null;
            return (
              <li key={i} className="flex items-center justify-between gap-2">
                <span>{l.qty} × {item.name}{l.variant ? ` (${l.variant})` : ""}{l.addons.length ? ` + ${l.addons.join(", ")}` : ""}{l.requirement ? <span className="block text-xs font-semibold text-[var(--brand-ink)]">✎ {l.requirement}</span> : null}</span>
                <span className="flex items-center gap-1">
                  <button type="button" aria-label={`Remove one ${item.name}`}
                    onClick={() => setLines(lines.map((x, j) => (j === i ? { ...x, qty: x.qty - 1 } : x)).filter((x) => x.qty > 0))}
                    className="flex h-11 w-11 items-center justify-center rounded-lg border border-[var(--brand-line)] bg-white"><Minus size={14} aria-hidden /></button>
                  <button type="button" aria-label={`Add one more ${item.name}`}
                    onClick={() => setLines(lines.map((x, j) => (j === i ? { ...x, qty: x.qty + 1 } : x)))}
                    className="flex h-11 w-11 items-center justify-center rounded-lg bg-[var(--brand)] text-[var(--on-accent)]"><Plus size={14} aria-hidden /></button>
                </span>
              </li>
            );
          })}
          <li className="flex justify-between border-t border-[var(--brand-line)] pt-1.5 font-bold text-[var(--brand-ink)]">
            <span>মোট</span><span>{money(total)}</span>
          </li>
        </ul>
      )}
      {modifierItem && (
        <ModifierSheet item={modifierItem} onClose={() => setModifierItem(null)}
          onAdd={(variant, addons, requirement) => { add(modifierItem, variant, addons, requirement); setModifierItem(null); }} />
      )}
    </div>
  );
}

function CaptainPos({
  restaurantId, pin, data, onNotice,
}: {
  restaurantId: number; pin: string; data: ManagerState; onNotice: (s: string) => void;
}) {
  const queryClient = useQueryClient();
  const [table, setTable] = useState(1);
  const [lines, setLines] = useState<PosLine[]>([]);
  const [note, setNote] = useState("");
  const [parcelName, setParcelName] = useState("");
  const [parcelPhone, setParcelPhone] = useState("");
  const [isParcel, setIsParcel] = useState(false);
  const place = useMutation({
    mutationFn: () => api.placeOrder({
      restaurantId,
      tableNo: isParcel ? 0 : table,
      orderType: isParcel ? "parcel" : "dine_in",
      customerName: isParcel ? parcelName.trim() : "",
      customerPhone: isParcel ? parcelPhone.trim() : "",
      note: note.trim(),
      source: "captain",
      managerPin: pin,
      items: lines,
    }),
    onSuccess: (r) => {
      onNotice(`Captain order ${r.orderCode} kitchen-এ পাঠানো হয়েছে (${money(r.total)})।`);
      setLines([]); setNote("");
    },
    onError: (e) => onNotice(e instanceof Error ? e.message : "Order পাঠানো যায়নি।"),
    onSettled: () => queryClient.invalidateQueries(),
  });
  const running = data.orders.filter((o) => !o.paid && o.status !== "cancelled"
    && (isParcel ? o.orderType === "parcel" && o.customerPhone === parcelPhone.trim()
      : o.orderType === "dine_in" && o.tableNo === table));
  return (
    <section aria-label="Counter POS captain ordering" className="mt-6">
      <h2 className="font-serif-display text-2xl font-bold text-[var(--brand-ink)]">Counter POS · Captain ordering</h2>
      <p className="mt-1 max-w-2xl text-sm text-[var(--dim)]">
        যারা QR scan করে না, তাদের জন্য waiter/manager নিজে order নিন — item-এ tap করলেই cart-এ যাবে,
        তারপর এক tap-এ kitchen-এ। Standard/Premium প্ল্যানে।
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-2" role="group" aria-label="POS order type">
        <button type="button" aria-pressed={!isParcel} onClick={() => setIsParcel(false)}
          className={`min-h-11 rounded-lg px-4 font-semibold ${!isParcel ? "bg-[var(--brand)] text-[var(--on-accent)]" : "border border-[var(--brand-line)] bg-white text-[var(--brand-ink)]"}`}>
          টেবিল
        </button>
        <button type="button" aria-pressed={isParcel} onClick={() => setIsParcel(true)}
          className={`min-h-11 rounded-lg px-4 font-semibold ${isParcel ? "bg-[var(--brand)] text-[var(--on-accent)]" : "border border-[var(--brand-line)] bg-white text-[var(--brand-ink)]"}`}>
          Parcel
        </button>
        {!isParcel && (
          <>
            <label htmlFor="pos-table" className="text-sm font-medium">টেবিল নম্বর</label>
            <select id="pos-table" aria-label="POS table number" value={table}
              onChange={(e) => setTable(Number(e.target.value))}
              className="min-h-11 rounded-lg border border-[var(--brand-line)] bg-white px-3">
              {data.tables.map((t) => (
                <option key={t.tableNo} value={t.tableNo}>
                  Table {t.tableId}{t.floorLabel ? ` · ${t.floorLabel}` : ""}
                </option>
              ))}
            </select>
          </>
        )}
        {isParcel && (
          <>
            <input aria-label="Parcel customer name" {...FIELDS.placeOrder.customerName} value={parcelName} onChange={(e) => setParcelName(e.target.value)}
              placeholder="নাম" className="min-h-11 rounded-lg border border-[var(--brand-line)] bg-white px-3" />
            <input aria-label="Parcel customer phone" {...FIELDS.placeOrder.customerPhone} value={parcelPhone} onChange={(e) => setParcelPhone(e.target.value)}
              placeholder="ফোন" inputMode="tel" className="min-h-11 rounded-lg border border-[var(--brand-line)] bg-white px-3" />
          </>
        )}
      </div>
      <div className="mt-4">
        <PosItemPicker data={data} lines={lines} setLines={setLines} />
      </div>
      <label htmlFor="pos-note" className="mt-4 block text-sm font-medium">Kitchen note (ঐচ্ছিক)</label>
      <input id="pos-note" aria-label="POS kitchen note" {...FIELDS.placeOrder.note} value={note} onChange={(e) => setNote(e.target.value)}
        placeholder="e.g. less spicy" className="mt-1 w-full max-w-xl rounded-lg border border-[var(--brand-line)] bg-white px-3 py-2.5" />
      <button type="button" disabled={place.isPending || lines.length === 0}
        onClick={() => place.mutate()}
        className="mt-4 min-h-12 rounded-xl bg-[var(--brand)] px-6 py-3 font-semibold text-[var(--on-accent)] disabled:opacity-50">
        {place.isPending ? "পাঠানো হচ্ছে…" : "Kitchen-এ order পাঠান"}
      </button>
      {running.length > 0 && (
        <div className="mt-5 max-w-xl rounded-xl border border-[var(--brand-line)] bg-white p-4 text-sm">
          <h3 className="font-semibold text-[var(--brand-ink)]">Running bill {isParcel ? "(parcel)" : `· ${tableName(table)}`}</h3>
          <ul className="mt-2 space-y-1">
            {running.map((o) => (
              <li key={o.id} className="flex justify-between gap-2">
                <span>{o.orderCode} · {o.items.map((i) => `${i.qty}× ${i.name}`).join(", ")}</span>
                <strong>{money(o.total)}</strong>
              </li>
            ))}
            <li className="flex justify-between border-t border-[var(--brand-line)] pt-1.5 font-bold">
              <span>চলতি মোট (VAT ছাড়া)</span>
              <span>{money(running.reduce((sum, o) => sum + o.total, 0))}</span>
            </li>
          </ul>
          <p className="mt-1 text-xs text-[var(--dim)]">Bill settle করতে Billing &amp; Payments অংশে যান।</p>
        </div>
      )}
    </section>
  );
}

function DeliveryIntake({
  restaurantId, pin, data, onNotice,
}: {
  restaurantId: number; pin: string; data: ManagerState; onNotice: (s: string) => void;
}) {
  const queryClient = useQueryClient();
  const [platform, setPlatform] = useState("Foodpanda");
  const [externalRef, setExternalRef] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [commissionPct, setCommissionPct] = useState("20");
  const [lines, setLines] = useState<PosLine[]>([]);
  const create = useMutation({
    mutationFn: () => api.createDeliveryOrder({
      restaurantId, pin, platform: platform.trim(), externalRef: externalRef.trim(),
      customerName: customerName.trim(), customerPhone: customerPhone.trim(),
      commissionPct: Number(commissionPct) || 0, items: lines,
    }),
    onSuccess: (r) => {
      onNotice(`Delivery order ${r.orderCode} kitchen-এ গেছে (${platform}, ${money(r.total)})।`);
      setLines([]); setExternalRef("");
    },
    onError: (e) => onNotice(e instanceof Error ? e.message : "Delivery order যোগ করা যায়নি।"),
    onSettled: () => queryClient.invalidateQueries(),
  });
  const deliveryOrders = data.orders.filter((o) => o.orderType === "delivery");
  const inputCls = "min-h-11 w-full rounded-lg border border-[var(--brand-line)] bg-white px-3 py-2.5";
  return (
    <section aria-label="Delivery orders" className="mt-10">
      <h2 className="font-serif-display text-2xl font-bold text-[var(--brand-ink)]">Delivery orders (Foodpanda / Pathao)</h2>
      <p className="mt-1 max-w-2xl text-sm text-[var(--dim)]">
        Platform থেকে আসা order এখানে বসান — kitchen display-তে DELIVERY লেখা সহ দেখাবে,
        commission Reports-এ হিসাব হবে। পরে সরাসরি API যোগ করার মতো করে সাজানো।
      </p>
      <div className="mt-3 space-y-2">
        {deliveryOrders.length === 0 && <p className="text-sm text-[var(--dim)]">এখনো কোনো delivery order নেই।</p>}
        {deliveryOrders.slice(0, 15).map((o) => (
          <article key={o.id} className="rounded-xl border border-[var(--brand-line)] bg-white p-3.5 text-sm">
            <div className="flex flex-wrap justify-between gap-2">
              <strong className="text-[var(--brand-ink)]">
                {o.orderCode}
                <span className="ml-2 rounded-full bg-[var(--brand)] px-2 py-0.5 text-xs font-bold uppercase tracking-wide text-[var(--on-accent)]">
                  Delivery · {o.platform}
                </span>
              </strong>
              <span className="text-[var(--dim)]">{o.status}{o.paid ? ` · paid (${o.paymentMethod})` : " · unpaid"}</span>
            </div>
            <p className="mt-0.5 text-[var(--dim)]">
              {o.externalRef ? `Ref #${o.externalRef} · ` : ""}{o.customerName} {o.customerPhone} ·{" "}
              {o.items.map((i) => `${i.qty}× ${i.name}${i.modifierLabel ? ` (${i.modifierLabel})` : ""}`).join(", ")}
              {" "}· commission {o.commissionPct}% ({money(Math.round((o.total * o.commissionPct) / 100))})
            </p>
            <strong>{money(o.total)}</strong>
          </article>
        ))}
      </div>
      <form className="mt-4 rounded-xl border border-[var(--brand-line)] bg-white p-4"
        onSubmit={(e) => { e.preventDefault(); if (lines.length > 0) create.mutate(); }}>
        <h3 className="font-serif-display text-lg font-bold text-[var(--brand-ink)]">নতুন delivery order বসান</h3>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label htmlFor="del-platform" className="text-sm font-medium">Platform</label>
            <select id="del-platform" aria-label="Delivery platform" value={platform}
              onChange={(e) => setPlatform(e.target.value)} className={inputCls}>
              <option>Foodpanda</option><option>Pathao Food</option><option>Other</option>
            </select>
          </div>
          <div>
            <label htmlFor="del-ref" className="text-sm font-medium">Platform order ID</label>
            <input id="del-ref" aria-label="Platform order reference" {...FIELDS.createDeliveryOrder.externalRef} value={externalRef}
              onChange={(e) => setExternalRef(e.target.value)} placeholder="e.g. FP-8841" className={inputCls} />
          </div>
          <div>
            <label htmlFor="del-commission" className="text-sm font-medium">Commission %</label>
            <input id="del-commission" aria-label="Delivery commission percent" {...FIELDS.createDeliveryOrder.commissionPct} inputMode="decimal"
              value={commissionPct} onChange={(e) => setCommissionPct(e.target.value)} className={inputCls} />
          </div>
          <div>
            <label htmlFor="del-name" className="text-sm font-medium">Customer নাম</label>
            <input id="del-name" aria-label="Delivery customer name" {...FIELDS.createDeliveryOrder.customerName} value={customerName}
              onChange={(e) => setCustomerName(e.target.value)} className={inputCls} />
          </div>
          <div>
            <label htmlFor="del-phone" className="text-sm font-medium">Customer ফোন</label>
            <input id="del-phone" aria-label="Delivery customer phone" {...FIELDS.createDeliveryOrder.customerPhone} inputMode="tel" value={customerPhone}
              onChange={(e) => setCustomerPhone(e.target.value)} className={inputCls} />
          </div>
        </div>
        <div className="mt-4">
          <PosItemPicker data={data} lines={lines} setLines={setLines} />
        </div>
        <button type="submit" disabled={create.isPending || lines.length === 0}
          className="mt-4 min-h-12 rounded-xl bg-[var(--brand)] px-6 py-3 font-semibold text-[var(--on-accent)] disabled:opacity-50">
          {create.isPending ? "যোগ হচ্ছে…" : "Delivery order kitchen-এ পাঠান"}
        </button>
      </form>
    </section>
  );
}

function StaffSection({
  restaurantId, pin, data, onNotice,
}: {
  restaurantId: number; pin: string; data: ManagerState; onNotice: (s: string) => void;
}) {
  const queryClient = useQueryClient();
  const todayKey = new Date().toISOString().slice(0, 10);
  const monthKey = todayKey.slice(0, 7);
  const [form, setForm] = useState({ name: "", role: "Waiter", phone: "", monthlySalary: "" });
  const [pay, setPay] = useState<Record<number, string>>({});
  const invalidate = () => queryClient.invalidateQueries();
  const save = useMutation({
    mutationFn: () => api.saveStaff({
      restaurantId, pin, name: form.name.trim(), role: form.role.trim() || "Waiter",
      phone: form.phone.trim(), monthlySalary: Number(form.monthlySalary) || 0,
    }),
    onSuccess: () => { onNotice(`${form.name} staff তালিকায় যোগ হয়েছে।`); setForm({ name: "", role: "Waiter", phone: "", monthlySalary: "" }); },
    onError: (e) => onNotice(e instanceof Error ? e.message : "Staff যোগ করা যায়নি।"),
    onSettled: invalidate,
  });
  const remove = useMutation({
    mutationFn: (id: number) => api.deleteStaff({ restaurantId, pin, id }),
    onSuccess: () => onNotice("Staff সরানো হয়েছে।"),
    onError: (e) => onNotice(e instanceof Error ? e.message : "সরানো যায়নি।"),
    onSettled: invalidate,
  });
  const attend = useMutation({
    mutationFn: (args: { staffId: number; status: "present" | "absent" | "half" | "leave" }) =>
      api.markAttendance({ restaurantId, pin, staffId: args.staffId, attDate: todayKey, status: args.status }),
    onError: (e) => onNotice(e instanceof Error ? e.message : "হাজিরা দেওয়া যায়নি।"),
    onSettled: invalidate,
  });
  const salary = useMutation({
    mutationFn: (args: { staffId: number; kind: "salary" | "advance" | "bonus" }) =>
      api.addSalaryRecord({
        restaurantId, pin, staffId: args.staffId, month: monthKey,
        amount: Number(pay[args.staffId]) || 0, kind: args.kind,
      }),
    onSuccess: () => onNotice("বেতন/advance রেকর্ড হয়েছে — Expenses-এও যোগ হয়েছে।"),
    onError: (e) => onNotice(e instanceof Error ? e.message : "রেকর্ড করা যায়নি।"),
    onSettled: invalidate,
  });
  const inputCls = "min-h-11 w-full rounded-lg border border-[var(--brand-line)] bg-white px-3 py-2.5";
  const monthTotal = data.staffList.reduce((sum, x) => sum + x.monthPaid, 0);
  return (
    <section aria-label="Staff attendance and payroll" className="mt-6">
      <h2 className="font-serif-display text-2xl font-bold text-[var(--brand-ink)]">Staff · হাজিরা ও বেতন</h2>
      <p className="mt-1 max-w-2xl text-sm text-[var(--dim)]">
        আজকের হাজিরা এক tap-এ, বেতন/advance/bonus রেকর্ড করলেই মাসের খরচে (Expenses) যোগ হবে।
        এই মাসে মোট দেওয়া হয়েছে {money(monthTotal)}।
      </p>
      <div className="mt-4 space-y-2">
        {data.staffList.length === 0 && <p className="text-sm text-[var(--dim)]">এখনো staff যোগ করা হয়নি — নিচে যোগ করুন।</p>}
        {data.staffList.map((member) => (
          <article key={member.id} className="rounded-xl border border-[var(--brand-line)] bg-white p-3.5 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <strong className="text-[var(--brand-ink)]">{member.name}</strong>
                <span className="text-[var(--dim)]"> · {member.role}{member.phone ? ` · ${member.phone}` : ""}</span>
                <p className="text-[var(--dim)]">
                  মাসিক বেতন {money(member.monthlySalary)} · এই মাসে দেওয়া {money(member.monthPaid)}
                  {member.todayStatus ? ` · আজ: ${member.todayStatus}` : " · আজ হাজিরা বাকি"}
                </p>
              </div>
              <DangerButton label={<Trash2 size={15} aria-hidden />} confirmLabel={`Remove staff ${member.name}`}
                onConfirm={() => remove.mutate(member.id)}
                className="flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-[var(--brand-line)] text-[var(--brand-ink)]" />
            </div>
            <div className="mt-2.5 flex flex-wrap gap-1.5" role="group" aria-label={`Attendance for ${member.name}`}>
              {(["present", "absent", "half", "leave"] as const).map((st) => (
                <button key={st} type="button" aria-pressed={member.todayStatus === st}
                  onClick={() => attend.mutate({ staffId: member.id, status: st })}
                  className={`min-h-11 rounded-lg px-3.5 font-semibold capitalize ${member.todayStatus === st ? "bg-[var(--brand)] text-[var(--on-accent)]" : "bg-[var(--brand-soft)] text-[var(--brand-ink)]"}`}>
                  {st === "present" ? "Present" : st === "absent" ? "Absent" : st === "half" ? "Half day" : "Leave"}
                </button>
              ))}
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              <input aria-label={`Pay amount for ${member.name}`} {...FIELDS.addSalaryRecord.amount} inputMode="numeric"
                value={pay[member.id] ?? ""} onChange={(e) => setPay({ ...pay, [member.id]: e.target.value })}
                placeholder="টাকা" className="min-h-11 w-28 rounded-lg border border-[var(--brand-line)] px-3" />
              {(["salary", "advance", "bonus"] as const).map((kind) => (
                <button key={kind} type="button"
                  disabled={!(Number(pay[member.id]) > 0) || salary.isPending}
                  onClick={() => salary.mutate({ staffId: member.id, kind })}
                  className="min-h-11 rounded-lg bg-[var(--brand-soft)] px-3.5 font-semibold capitalize text-[var(--brand-ink)] disabled:opacity-50">
                  {kind} দিন
                </button>
              ))}
            </div>
          </article>
        ))}
      </div>
      <form className="mt-4 grid gap-3 rounded-xl border border-[var(--brand-line)] bg-white p-4 sm:grid-cols-2 lg:grid-cols-4"
        onSubmit={(e) => { e.preventDefault(); if (form.name.trim()) save.mutate(); }}>
        <div>
          <label htmlFor="staff-name" className="text-sm font-medium">নাম</label>
          <input id="staff-name" aria-label="Staff name" {...FIELDS.saveStaff.name} value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })} className={inputCls} placeholder="e.g. Rahim" />
        </div>
        <div>
          <label htmlFor="staff-role" className="text-sm font-medium">পদ</label>
          <select id="staff-role" aria-label="Staff role" value={form.role}
            onChange={(e) => setForm({ ...form, role: e.target.value })} className={inputCls}>
            {["Waiter", "Chef", "Cashier", "Manager", "Cleaner", "Delivery"].map((r) => <option key={r}>{r}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="staff-phone" className="text-sm font-medium">ফোন</label>
          <input id="staff-phone" aria-label="Staff phone" {...FIELDS.saveStaff.phone} inputMode="tel" value={form.phone}
            onChange={(e) => setForm({ ...form, phone: e.target.value })} className={inputCls} />
        </div>
        <div>
          <label htmlFor="staff-salary" className="text-sm font-medium">মাসিক বেতন (৳)</label>
          <input id="staff-salary" aria-label="Staff monthly salary" {...FIELDS.saveStaff.monthlySalary} inputMode="numeric" value={form.monthlySalary}
            onChange={(e) => setForm({ ...form, monthlySalary: e.target.value })} className={inputCls} placeholder="15000" />
        </div>
        <button type="submit" disabled={save.isPending || !form.name.trim()}
          className="min-h-11 rounded-lg bg-[var(--brand)] py-2.5 font-semibold text-[var(--on-accent)] disabled:opacity-50 sm:col-span-2 lg:col-span-4">
          Staff যোগ করুন
        </button>
      </form>
      {data.salaryRecords.length > 0 && (
        <div className="mt-4 rounded-xl border border-[var(--brand-line)] bg-white p-4 text-sm">
          <h3 className="font-semibold text-[var(--brand-ink)]">বেতনের রেকর্ড</h3>
          <ul className="mt-2 space-y-1">
            {data.salaryRecords.slice(0, 12).map((r) => (
              <li key={r.id} className="flex flex-wrap justify-between gap-2">
                <span>{data.staffList.find((x) => x.id === r.staffId)?.name ?? "Staff"} · {r.kind} · {r.month}</span>
                <strong>{money(r.amount)}</strong>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function ZReportPanel({
  restaurantId, pin, data, onNotice,
}: {
  restaurantId: number; pin: string; data: ManagerState; onNotice: (s: string) => void;
}) {
  const queryClient = useQueryClient();
  const [counted, setCounted] = useState("");
  const close = useMutation({
    mutationFn: () => api.closeDay({ restaurantId, pin, cashCounted: Number(counted) || 0 }),
    onSuccess: () => onNotice("Day-end Z-report বন্ধ করা হয়েছে।"),
    onError: (e) => onNotice(e instanceof Error ? e.message : "Close করা যায়নি।"),
    onSettled: () => queryClient.invalidateQueries(),
  });
  const z = data.zToday;
  const diff = (Number(counted) || 0) - z.cashExpected;
  return (
    <section aria-label="Day end Z report" className="mt-10">
      <h2 className="font-serif-display text-2xl font-bold text-[var(--brand-ink)]">Day-end Z-report</h2>
      <div className="print-sheet mt-3 rounded-xl border border-[var(--brand-line)] bg-white p-4 text-sm">
        <p className="text-center font-bold">{data.brand.restaurantName} — Z-report</p>
        <p className="text-center">{fmtD(new Date().toISOString())}</p>
        <dl className="mt-3 space-y-1">
          {[
            ["মোট বিক্রি", money(z.salesTotal)],
            ["Cash (expected)", money(z.cashExpected)],
            ["Online (PortPos)", money(z.onlineTotal)],
            ["Discount মোট", money(z.discountTotal)],
            ["VAT মোট", money(z.vatTotal)],
            ["Bill সংখ্যা", String(z.bills)],
            ["Cash গোনা হয়েছে", z.closed ? money(z.cashCounted) : "—"],
            ["পার্থক্য", z.closed ? money(z.cashCounted - z.cashExpected) : "—"],
          ].map(([label, value]) => (
            <div key={label} className="flex justify-between"><dt>{label}</dt><dd className="font-semibold">{value}</dd></div>
          ))}
        </dl>
        {z.closed && <p className="mt-2 text-center font-bold">✓ আজকের দিন বন্ধ করা হয়েছে</p>}
      </div>
      <div className="no-print mt-3 flex flex-wrap items-center gap-2">
        <label htmlFor="z-counted" className="text-sm font-medium">Cash গুনে বসান (৳)</label>
        <input id="z-counted" aria-label="Counted cash" {...FIELDS.closeDay.cashCounted} inputMode="numeric" value={counted}
          onChange={(e) => setCounted(e.target.value)}
          className="min-h-11 w-36 rounded-lg border border-[var(--brand-line)] bg-white px-3" />
        {counted && (
          <span className="text-sm font-semibold text-[var(--brand-ink)]">
            পার্থক্য: {diff === 0 ? "মিলেছে ✓" : `${diff > 0 ? "+" : "−"}${money(Math.abs(diff))}`}
          </span>
        )}
        <button type="button" disabled={close.isPending || !counted} onClick={() => close.mutate()}
          className="min-h-11 rounded-lg bg-[var(--brand)] px-5 font-semibold text-[var(--on-accent)] disabled:opacity-50">
          দিন বন্ধ করুন (Z-close)
        </button>
        <button type="button" onClick={() => window.print()}
          className="flex min-h-11 items-center gap-2 rounded-lg border border-[var(--brand)] px-4 font-semibold text-[var(--brand-ink)]">
          <Printer size={16} aria-hidden /> Z-report print
        </button>
      </div>
    </section>
  );
}



function CashPendingPanel({
  restaurantId, pin, data, onNotice,
}: {
  restaurantId: number; pin: string; data: ManagerState; onNotice: (s: string) => void;
}) {
  const queryClient = useQueryClient();
  const confirm = useMutation({
    mutationFn: (tableNo: number) => api.confirmCashReceived({ restaurantId, pin, tableNo }),
    onSuccess: (r) => onNotice(r.bill ? `Cash received — ${r.bill.invoiceNo} settled. Table এখন cleaning-এ যাবে।` : "নেট নেই — cash confirm এই ডিভাইসে সেভ হয়েছে, নেট এলেই settle হবে।"),
    onError: (e) => onNotice(e instanceof Error ? e.message : "Confirm করা যায়নি।"),
    onSettled: () => queryClient.invalidateQueries(),
  });
  const cancel = useMutation({
    mutationFn: (tableNo: number) => api.cancelCashPending({ restaurantId, pin, tableNo }),
    onSuccess: () => onNotice("Cash pending cancel হয়েছে — table আবার occupied।"),
    onError: (e) => onNotice(e instanceof Error ? e.message : "Cancel করা যায়নি।"),
    onSettled: () => queryClient.invalidateQueries(),
  });
  const confirmShare = useMutation({
    mutationFn: (shareId: number) => api.confirmShareCash({ restaurantId, pin, shareId }),
    onSuccess: (r) => onNotice(r.message),
    onError: (e) => onNotice(e instanceof Error ? e.message : "Share confirm করা যায়নি।"),
    onSettled: () => queryClient.invalidateQueries(),
  });
  const cleaning = data.tables.filter((t) => t.status === "cleaning");
  if (data.cashPending.length === 0 && data.pendingShares.length === 0 && cleaning.length === 0) return null;
  return (
    <section aria-label="Cash pending and cleaning alerts" className="mt-6 rounded-xl border-2 border-[var(--brand)] bg-[var(--brand-soft)] p-4">
      <h2 className="font-serif-display text-xl font-bold text-[var(--brand-ink)]">
        Cash pending · Cleaning alert
      </h2>
      <div className="mt-3 space-y-2">
        {data.cashPending.map((c) => (
          <div key={c.tableNo} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white px-4 py-3">
            <p className="text-sm">
              <strong className="text-[var(--brand-ink)]">{tableName(c.tableNo)}</strong> — cash pending{" "}
              <strong>{money(c.amount)}</strong>
              {c.orderCodes.length > 0 && <span className="text-[var(--dim)]"> · {c.orderCodes.join(", ")}</span>}
              {c.tipAmount > 0 && <span className="text-[var(--dim)]"> · tip {money(c.tipAmount)}</span>}
              {c.charityAmount > 0 && <span className="text-[var(--dim)]"> · অনুদান {money(c.charityAmount)}</span>}
            </p>
            <div className="flex gap-2">
              <button type="button" disabled={confirm.isPending} onClick={() => confirm.mutate(c.tableNo)}
                className="min-h-12 rounded-lg bg-[var(--brand)] px-5 font-bold text-[var(--on-accent)] disabled:opacity-50">
                Cash পেয়েছি — Done ✓
              </button>
              <button type="button" disabled={cancel.isPending} onClick={() => cancel.mutate(c.tableNo)}
                className="min-h-12 rounded-lg border border-[var(--brand-line)] bg-white px-4 font-semibold text-[var(--brand-ink)] disabled:opacity-50">
                Cancel
              </button>
            </div>
          </div>
        ))}
        {data.pendingShares.map((x) => (
          <div key={x.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white px-4 py-3">
            <p className="text-sm">
              <strong className="text-[var(--brand-ink)]">{tableName(x.tableNo)}</strong> — split share cash pending{" "}
              <strong>{money(x.amount)}</strong>
              {x.payerName && <span className="text-[var(--dim)]"> · {x.payerName}</span>}
            </p>
            <button type="button" disabled={confirmShare.isPending} onClick={() => confirmShare.mutate(x.id)}
              className="min-h-12 rounded-lg bg-[var(--brand)] px-5 font-bold text-[var(--on-accent)] disabled:opacity-50">
              Share cash পেয়েছি — Done ✓
            </button>
          </div>
        ))}
        {cleaning.length > 0 && (
          <p className="rounded-lg bg-white px-4 py-3 text-sm font-medium text-[var(--brand-ink)]">
            {cleaning.length}টি table cleaning দরকার: {cleaning.map((t) => `${tableName(t.tableNo)}`).join(", ")} —
            Tables &amp; QR অংশে “Cleaned — Ready” tap করুন।
          </p>
        )}
      </div>
    </section>
  );
}

function CharityPanel({
  restaurantId, pin, data, onNotice,
}: {
  restaurantId: number; pin: string; data: ManagerState; onNotice: (s: string) => void;
}) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState({ date: new Date().toISOString().slice(0, 10), amount: "", meals: "", note: "" });
  const add = useMutation({
    mutationFn: () => api.addCharitySpending({
      restaurantId, pin, spendDate: form.date,
      amount: Number(form.amount) || 0, meals: Number(form.meals) || 0, note: form.note.trim(),
    }),
    onSuccess: () => { onNotice("Charity খরচ record হয়েছে — public board-এ দেখাবে।"); setForm({ ...form, amount: "", meals: "", note: "" }); },
    onError: (e) => onNotice(e instanceof Error ? e.message : "Record করা যায়নি।"),
    onSettled: () => queryClient.invalidateQueries(),
  });
  const c = data.charity;
  const inputCls = "min-h-11 rounded-lg border border-[var(--brand-line)] bg-white px-3";
  return (
    <section aria-label="Tips and charity fund" className="mt-8 rounded-xl border border-[var(--brand-line)] bg-white p-5">
      <h2 className="font-serif-display text-2xl font-bold text-[var(--brand-ink)]">Tips ও {c.fundName}</h2>
      <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {[
          ["আজ tip", money(data.tipsToday)],
          ["এই মাসে tip", money(data.tipsMonth)],
          ["অনুদান জমা", money(c.collected)],
          ["খরচ হয়েছে", money(c.spent)],
          ["Fund balance", money(c.balance)],
          ["খাওয়ানো হয়েছে", `${c.mealsServed} জন`],
        ].map(([label, value]) => (
          <div key={label} className="rounded-lg bg-[var(--brand-soft)] px-3 py-2.5">
            <p className="text-xs font-medium text-[var(--dim)]">{label}</p>
            <p className="text-lg font-bold text-[var(--brand-ink)]">{value}</p>
          </div>
        ))}
      </div>
      <p className="mt-2 text-xs text-[var(--dim)]">
        Tip staff-দের মধ্যে ভাগ করে দিন (নিজেদের নিয়ম অনুযায়ী)। অনুদান bill/VAT থেকে আলাদা হিসাব — receipt-এ আলাদা line-এ থাকে।
      </p>
      <form className="mt-4 grid gap-2 sm:grid-cols-5"
        onSubmit={(e) => { e.preventDefault(); if (!(Number(form.amount) > 0)) { onNotice("খরচের পরিমাণ দিন।"); return; } add.mutate(); }}>
        <input aria-label="Charity spending date" type="date" value={form.date}
          onChange={(e) => setForm({ ...form, date: e.target.value })} className={inputCls} />
        <input aria-label="Charity spending amount" {...FIELDS.addCharitySpending.amount} value={form.amount}
          onChange={(e) => setForm({ ...form, amount: e.target.value })} placeholder="খরচ ৳" className={inputCls} />
        <input aria-label="People fed" {...FIELDS.addCharitySpending.meals} value={form.meals}
          onChange={(e) => setForm({ ...form, meals: e.target.value })} placeholder="কয়জন খেয়েছে" className={inputCls} />
        <input aria-label="Charity spending note" {...FIELDS.addCharitySpending.note} value={form.note}
          onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="Note (যেমন শুক্রবারের খাবার)" className={inputCls} />
        <button type="submit" disabled={add.isPending}
          className="min-h-11 rounded-lg bg-[var(--brand)] px-4 font-semibold text-[var(--on-accent)] disabled:opacity-50">
          খরচ record করুন
        </button>
      </form>
      {c.spending.length > 0 && (
        <ul className="mt-3 space-y-1 text-sm">
          {c.spending.map((x) => (
            <li key={x.id} className="flex flex-wrap justify-between gap-2 border-b border-[var(--brand-line)] py-1.5">
              <span>{x.spendDate} · {x.meals} জনকে খাওয়ানো{x.note ? ` · ${x.note}` : ""}</span>
              <strong className="text-[var(--brand-ink)]">{money(x.amount)}</strong>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function WhatsAppPanel({ data }: { data: ManagerState }) {
  const [message, setMessage] = useState(
    `আসসালামু আলাইকুম! ${data.brand.restaurantName} থেকে জানাচ্ছি — আমাদের নতুন অফার চলছে। বিস্তারিত জানতে reply করুন। (না চাইলে STOP লিখে পাঠান)`,
  );
  return (
    <section aria-label="WhatsApp offers" className="mt-10">
      <h2 className="font-serif-display text-2xl font-bold text-[var(--brand-ink)]">WhatsApp-এ অফার পাঠান</h2>
      <p className="mt-1 max-w-2xl text-sm text-[var(--dim)]">
        শুধু booking/parcel-এ customer নিজে যে নম্বর দিয়েছে, সেই নম্বরগুলোই এখানে আছে।
        Message লিখে যাকে পাঠাতে চান তার পাশের WhatsApp বাটনে tap করুন — opt-out লাইন message-এ রাখা আছে।
      </p>
      <label htmlFor="wa-message" className="mt-3 block text-sm font-medium">অফারের message</label>
      <textarea id="wa-message" aria-label="WhatsApp offer message" value={message}
        onChange={(e) => setMessage(e.target.value)} rows={3}
        className="mt-1 w-full max-w-2xl rounded-lg border border-[var(--brand-line)] bg-white px-3 py-2.5" />
      <div className="mt-3 space-y-2">
        {data.contacts.length === 0 && (
          <p className="text-sm text-[var(--dim)]">এখনো কোনো booking/parcel customer নম্বর নেই।</p>
        )}
        {data.contacts.map((c) => (
          <div key={c.phone} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--brand-line)] bg-white p-3.5 text-sm">
            <span><strong className="text-[var(--brand-ink)]">{c.name || "Customer"}</strong> · {c.phone} · {c.source}</span>
            <a href={waLink(c.phone, message)} target="_blank" rel="noreferrer"
              className="flex min-h-11 items-center rounded-lg bg-[var(--brand)] px-4 font-semibold text-[var(--on-accent)]">
              WhatsApp পাঠান
            </a>
          </div>
        ))}
      </div>
    </section>
  );
}



function FloorView({
  restaurantId, pin, data, onNotice,
}: {
  restaurantId: number; pin: string; data: ManagerState; onNotice: (s: string) => void;
}) {
  const queryClient = useQueryClient();
  const { lang } = useLang();
  const [mode, setMode] = useState<"same" | "custom">("custom");
  const [numbering, setNumbering] = useState<FloorMode>(data.brand.floorMode);
  const [floorFilter, setFloorFilter] = useState("all");
  const [sameCount, setSameCount] = useState(String(data.tables.length || data.tenant.tableCount));
  const [sameSeats, setSameSeats] = useState("4");
  const [sameZone, setSameZone] = useState("Indoor");
  const [draft, setDraft] = useState<Record<number, { seats: string; zone: string }>>({});
  type FloorDraft = { floor: number; label: string; tables: string; seats: string; zone: string };
  const [floorDrafts, setFloorDrafts] = useState<FloorDraft[]>(() =>
    data.brand.floors.length > 0
      ? data.brand.floors.map((f) => {
          const first = data.tables.find((t) => t.floorNo === f.floor);
          return { floor: f.floor, label: f.label, tables: String(f.tables), seats: String(first?.seats ?? 4), zone: first?.zone ?? "" };
        })
      : [
          { floor: 1, label: "1st Floor", tables: "10", seats: "4", zone: "Indoor" },
          { floor: 2, label: "2nd Floor", tables: "8", seats: "4", zone: "Indoor" },
        ]);
  const save = useMutation({
    mutationFn: (payload: {
      floorMode: FloorMode;
      floors: Array<{ floor: number; label: string; tables: number }>;
      tables: Array<{ tableNo: number; seats: number; zone: string; floorNo: number; floorLabel: string }>;
    }) => api.saveTableLayout({ restaurantId, pin, ...payload }),
    onSuccess: () => {
      onNotice("টেবিল layout save হয়েছে — order history আগের মতোই আছে, পুরনো QR-ও নতুন টেবিলে কাজ করবে।");
      setDraft({});
    },
    onError: (e) => onNotice(e instanceof Error ? e.message : "Layout save করা যায়নি।"),
    onSettled: () => queryClient.invalidateQueries(),
  });
  const statusLabel = {
    free: "Free · খালি", occupied: "Occupied · চলছে", reserved: "Reserved · বুকিং",
    bill_pending: "Bill pending · cash বাকি", cleaning: "Cleaning · পরিষ্কার দরকার",
  } as const;
  const floorNow = useNowTick(data.waiterCalls.length > 0);
  const ackCall = useMutation({
    mutationFn: (callId: number) => api.acknowledgeWaiterCall({ restaurantId, pin, callId }),
    onError: (e) => onNotice(e instanceof Error ? e.message : "Acknowledge করা যায়নি।"),
    onSettled: () => queryClient.invalidateQueries(),
  });
  const doneCall = useMutation({
    mutationFn: (callId: number) => api.resolveWaiterCall({ restaurantId, pin, callId }),
    onError: (e) => onNotice(e instanceof Error ? e.message : "Done করা যায়নি।"),
    onSettled: () => queryClient.invalidateQueries(),
  });
  const cleaned = useMutation({
    mutationFn: (tableNo: number) => api.markTableCleaned({ restaurantId, tableNo }),
    onSuccess: () => onNotice("Table cleaned — এখন Free, পরের customer বসতে পারবেন।"),
    onError: (e) => onNotice(e instanceof Error ? e.message : "Update করা যায়নি।"),
    onSettled: () => queryClient.invalidateQueries(),
  });
  const totalSeats = data.tables.reduce((sum, t) => sum + t.seats, 0);
  const inputCls = "min-h-11 rounded-lg border border-[var(--brand-line)] bg-white px-3 py-2";
  const floorLabels = [...new Set(data.tables.map((t) => t.floorLabel))];
  const shownTables = floorFilter === "all"
    ? data.tables
    : data.tables.filter((t) => t.floorLabel === floorFilter);
  const multiTotal = floorDrafts.reduce((sum, f) => sum + (Number(f.tables) || 0), 0);

  const saveMulti = () => {
    const floors = floorDrafts
      .map((f) => ({ floor: f.floor, label: f.label.trim() || ordinalFloor(f.floor), tables: Math.max(0, Number(f.tables) || 0) }))
      .filter((f) => f.tables > 0);
    if (floors.length === 0) { onNotice("অন্তত একটা floor-এ টেবিল সংখ্যা দিন।"); return; }
    if (new Set(floors.map((f) => f.floor)).size !== floors.length) {
      onNotice("একই floor দুইবার দেওয়া যাবে না — প্রতিটা floor একবারই রাখুন।");
      return;
    }
    const tables = floorDrafts.flatMap((f) => {
      const count = Math.max(0, Number(f.tables) || 0);
      return Array.from({ length: count }, (_, i) => {
        const tableNo = f.floor * 100 + i + 1;
        const prev = data.tables.find((t) => t.tableNo === tableNo);
        return {
          tableNo,
          seats: prev?.seats ?? Math.max(1, Number(f.seats) || 4),
          zone: prev?.zone ?? f.zone,
          floorNo: f.floor,
          floorLabel: f.label.trim() || ordinalFloor(f.floor),
        };
      });
    });
    save.mutate({ floorMode: "multi", floors, tables });
  };

  return (
    <div className="mt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-serif-display text-xl font-bold text-[var(--brand-ink)]">
          Floor view · {data.tables.length} টেবিল · মোট {totalSeats} seat
          {data.brand.floorMode === "multi" ? ` · ${data.brand.floors.length} floor` : " · Single floor (T1, T2…)"}
        </h3>
        <p className="text-sm text-[var(--dim)]">
          {data.tables.filter((t) => t.status === "free").length} free ·{" "}
          {data.tables.filter((t) => t.status === "occupied").length} occupied ·{" "}
          {data.tables.filter((t) => t.status === "reserved").length} reserved ·{" "}
          {data.tables.filter((t) => t.status === "bill_pending").length} cash pending ·{" "}
          {data.tables.filter((t) => t.status === "cleaning").length} cleaning
        </p>
      </div>
      {data.brand.floorMode === "multi" && floorLabels.length > 1 && (
        <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Filter tables by floor">
          {["all", ...floorLabels].map((label) => (
            <button key={label} type="button" aria-pressed={floorFilter === label}
              onClick={() => setFloorFilter(label)}
              className={`min-h-11 rounded-full px-4 py-2 text-sm font-semibold ${floorFilter === label ? "bg-[var(--brand)] text-[var(--on-accent)]" : "border border-[var(--brand-line)] bg-white text-[var(--brand-ink)]"}`}>
              {label === "all" ? "সব floor" : label}
            </button>
          ))}
        </div>
      )}
      {[...new Set(shownTables.map((t) => t.floorLabel))].map((label) => (
        <div key={label || "all"} className="mt-4">
          {label && <h4 className="font-serif-display text-lg font-bold text-[var(--brand-ink)]">{label}</h4>}
          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5" role="list" aria-label={label ? `Live table status, ${label}` : "Live table status"}>
            {shownTables.filter((t) => t.floorLabel === label).map((t) => {
              const call = data.waiterCalls.find((c) => c.tableNo === t.tableNo);
              return (
                <div key={t.tableNo} role="listitem"
                  aria-label={call ? `Table ${t.tableId} is calling a waiter` : undefined}
                  className={`rounded-xl border p-3.5 text-center ${call && call.status === "waiting" ? "border-2 border-[#b91c1c] ring-4 ring-[#b91c1c]/30 motion-safe:animate-pulse" : ""} ${
                    t.status === "occupied" || t.status === "bill_pending"
                      ? "border-[var(--brand)] bg-[var(--brand)] text-[var(--on-accent)]"
                      : t.status === "cleaning"
                        ? "border-dashed border-[var(--brand)] bg-[var(--brand-soft)] text-[var(--brand-ink)]"
                        : t.status === "reserved"
                          ? "border-[var(--brand)] bg-[var(--brand-soft)] text-[var(--brand-ink)]"
                          : "border-[var(--brand-line)] bg-white text-[var(--brand-ink)]"
                  }`}>
                  <p className="font-serif-display text-lg font-bold">Table {t.tableId}</p>
                  {t.floorLabel && <p className="text-xs font-bold opacity-85">{t.floorLabel}</p>}
                  <p className="text-sm font-semibold">{t.seats} seats{t.zone ? ` · ${t.zone}` : ""}</p>
                  <p className="mt-1 text-xs font-bold uppercase tracking-wide opacity-85">{statusLabel[t.status]}</p>
                  {t.guestsToday > 0 && <p className="text-xs opacity-85">আজ বুকিং: {t.guestsToday} জন</p>}
                  {t.status === "cleaning" && (
                    <>
                      <p className="text-xs opacity-85">
                        {Math.max(0, Math.floor((Date.now() - t.cleaningSince) / 60000))} min ধরে অপেক্ষা
                      </p>
                      <button type="button" disabled={cleaned.isPending}
                        onClick={() => cleaned.mutate(t.tableNo)}
                        className="mt-2 min-h-12 w-full rounded-lg bg-[var(--brand)] px-3 font-bold text-[var(--on-accent)] disabled:opacity-50">
                        Cleaned — Ready ✓
                      </button>
                    </>
                  )}
                  {t.status === "bill_pending" && (
                    <p className="mt-1 text-xs font-semibold">Cash পেলে নিচে Done করুন</p>
                  )}
                  {call && (
                    <div className="mt-2 rounded-lg bg-[#b91c1c] p-2 text-white">
                      <p className="flex items-center justify-center gap-1.5 text-sm font-bold">
                        <BellRing size={16} aria-hidden />
                        {call.status === "waiting" ? "ওয়েটার ডাকছেন" : "আসছি ✓"} · {waiterReasonLabel(call.reason, lang)}
                      </p>
                      <p className="text-xs font-medium opacity-90">
                        অপেক্ষা {elapsedLabel(call.createdAt, floorNow)}{call.callCount > 1 ? ` · ×${call.callCount}` : ""}{call.note ? ` · ${call.note}` : ""}
                      </p>
                      <div className="mt-1.5 flex gap-1.5">
                        {call.status === "waiting" && (
                          <button type="button" disabled={ackCall.isPending}
                            aria-label={`Acknowledge waiter call from table ${t.tableId} in floor view`}
                            onClick={() => ackCall.mutate(call.id)}
                            className="min-h-11 flex-1 rounded-lg bg-white px-2 font-bold text-[#b91c1c] disabled:opacity-50">
                            আসছি ✓
                          </button>
                        )}
                        <button type="button" disabled={doneCall.isPending}
                          aria-label={`Mark waiter call from table ${t.tableId} done in floor view`}
                          onClick={() => doneCall.mutate(call.id)}
                          className="min-h-11 flex-1 rounded-lg bg-[#7f1d1d] px-2 font-bold text-white disabled:opacity-50">
                          Done
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ))}

      <div className="mt-5 rounded-xl border border-[var(--brand-line)] bg-white p-4">
        <h4 className="font-semibold text-[var(--brand-ink)]">টেবিল numbering ও setup</h4>
        <div className="mt-2 grid gap-2 sm:grid-cols-2" role="group" aria-label="Table numbering mode">
          <button type="button" aria-pressed={numbering === "simple"} onClick={() => setNumbering("simple")}
            className={`min-h-12 rounded-xl px-4 py-3 text-left font-semibold ${numbering === "simple" ? "bg-[var(--brand)] text-[var(--on-accent)]" : "border border-[var(--brand-line)] bg-white text-[var(--brand-ink)]"}`}>
            Single floor
            <span className="block text-sm font-medium opacity-85">T1, T2 … T13 — একতলা restaurant-এর জন্য</span>
          </button>
          <button type="button" aria-pressed={numbering === "multi"} onClick={() => setNumbering("multi")}
            className={`min-h-12 rounded-xl px-4 py-3 text-left font-semibold ${numbering === "multi" ? "bg-[var(--brand)] text-[var(--on-accent)]" : "border border-[var(--brand-line)] bg-white text-[var(--brand-ink)]"}`}>
            Multi-floor
            <span className="block text-sm font-medium opacity-85">T107, T316 — প্রথম সংখ্যাটাই floor (Ground = T007)</span>
          </button>
        </div>
        <p className="mt-2 text-xs text-[var(--dim)]">
          পরে mode বদলানো যাবে — order history মুছবে না, আর পুরনো QR card-ও নতুন টেবিলে কাজ করবে (alias)।
          নতুন QR কার্ডে বড় করে Table ID আর floor-এর নাম থাকবে।
        </p>

        {numbering === "multi" ? (
          <div className="mt-4">
            <div className="space-y-2">
              {floorDrafts.map((f, i) => (
                <div key={i} className="grid grid-cols-2 items-end gap-2 rounded-xl bg-[var(--brand-soft)] p-3 sm:grid-cols-[110px_1fr_90px_80px_1fr_auto]">
                  <div>
                    <label htmlFor={`floor-no-${i}`} className="text-xs font-semibold">Floor</label>
                    <select id={`floor-no-${i}`} aria-label={`Floor number ${i + 1}`} value={f.floor}
                      onChange={(e) => {
                        const floor = Number(e.target.value);
                        setFloorDrafts(floorDrafts.map((x, j) => j === i
                          ? { ...x, floor, label: x.label === ordinalFloor(x.floor) || !x.label ? ordinalFloor(floor) : x.label }
                          : x));
                      }}
                      className={`${inputCls} w-full`}>
                      {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => (
                        <option key={n} value={n}>{n === 0 ? "Ground (0)" : ordinalFloor(n)}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor={`floor-label-${i}`} className="text-xs font-semibold">Floor-এর নাম</label>
                    <input id={`floor-label-${i}`} aria-label={`Floor name ${i + 1}`} value={f.label}
                      onChange={(e) => setFloorDrafts(floorDrafts.map((x, j) => j === i ? { ...x, label: e.target.value } : x))}
                      placeholder={ordinalFloor(f.floor)} className={`${inputCls} w-full`} />
                  </div>
                  <div>
                    <label htmlFor={`floor-tables-${i}`} className="text-xs font-semibold">টেবিল সংখ্যা</label>
                    <input id={`floor-tables-${i}`} aria-label={`Tables on floor ${f.floor}`} inputMode="numeric" value={f.tables}
                      onChange={(e) => setFloorDrafts(floorDrafts.map((x, j) => j === i ? { ...x, tables: e.target.value } : x))}
                      className={`${inputCls} w-full`} />
                  </div>
                  <div>
                    <label htmlFor={`floor-seats-${i}`} className="text-xs font-semibold">Seat/টেবিল</label>
                    <input id={`floor-seats-${i}`} aria-label={`Seats per table on floor ${f.floor}`} inputMode="numeric" value={f.seats}
                      onChange={(e) => setFloorDrafts(floorDrafts.map((x, j) => j === i ? { ...x, seats: e.target.value } : x))}
                      className={`${inputCls} w-full`} />
                  </div>
                  <div>
                    <label htmlFor={`floor-zone-${i}`} className="text-xs font-semibold">Zone</label>
                    <select id={`floor-zone-${i}`} aria-label={`Zone on floor ${f.floor}`} value={f.zone}
                      onChange={(e) => setFloorDrafts(floorDrafts.map((x, j) => j === i ? { ...x, zone: e.target.value } : x))}
                      className={`${inputCls} w-full`}>
                      {["Indoor", "Rooftop", "Family zone", "Outdoor", ""].map((z) => (
                        <option key={z || "none"} value={z}>{z || "—"}</option>
                      ))}
                    </select>
                  </div>
                  <button type="button" aria-label={`Remove floor ${f.floor}`}
                    disabled={floorDrafts.length <= 1}
                    onClick={() => setFloorDrafts(floorDrafts.filter((_, j) => j !== i))}
                    className="min-h-11 rounded-lg border border-[var(--brand-line)] bg-white px-3 font-semibold text-[var(--brand-ink)] disabled:opacity-40">
                    বাদ দিন
                  </button>
                  <p className="text-xs font-semibold text-[var(--brand-ink)] sm:col-span-6">
                    এই floor-এর টেবিল: T{f.floor}01 … T{f.floor}{pad(Math.max(0, Number(f.tables) || 0))}
                    {Number(f.tables) >= 7 ? ` · যেমন ${f.floor === 0 ? "T007" : `T${f.floor}07`} = ${f.label || ordinalFloor(f.floor)}-এর ৭ নম্বর টেবিল` : ""}
                  </p>
                </div>
              ))}
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button"
                onClick={() => {
                  const next = Math.min(9, Math.max(...floorDrafts.map((f) => f.floor)) + 1);
                  setFloorDrafts([...floorDrafts, { floor: next, label: ordinalFloor(next), tables: "8", seats: "4", zone: "Indoor" }]);
                }}
                className="min-h-11 rounded-lg border border-[var(--brand)] bg-white px-4 font-semibold text-[var(--brand-ink)]">
                + আরেকটা floor যোগ করুন
              </button>
              <button type="button" disabled={save.isPending || multiTotal === 0} onClick={saveMulti}
                className="min-h-11 rounded-lg bg-[var(--brand)] px-5 font-semibold text-[var(--on-accent)] disabled:opacity-50">
                {save.isPending ? "Save হচ্ছে…" : `Multi-floor layout save করুন (মোট ${multiTotal} টেবিল)`}
              </button>
            </div>
            <p className="mt-2 text-xs text-[var(--dim)]">
              সর্বোচ্চ {data.tenant.maxTables} টেবিল এই plan-এ। প্রতি টেবিলের seat/zone পরে custom mode-এ আলাদা করে বদলানো যাবে।
            </p>
          </div>
        ) : (
          <>
            <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Table setup mode">
              <button type="button" aria-pressed={mode === "same"} onClick={() => setMode("same")}
                className={`min-h-11 rounded-lg px-4 font-semibold ${mode === "same" ? "bg-[var(--brand)] text-[var(--on-accent)]" : "bg-[var(--brand-soft)] text-[var(--brand-ink)]"}`}>
                সব টেবিলে একই seat
              </button>
              <button type="button" aria-pressed={mode === "custom"} onClick={() => setMode("custom")}
                className={`min-h-11 rounded-lg px-4 font-semibold ${mode === "custom" ? "bg-[var(--brand)] text-[var(--on-accent)]" : "bg-[var(--brand-soft)] text-[var(--brand-ink)]"}`}>
                প্রতি টেবিল আলাদা (custom)
              </button>
            </div>
            {mode === "same" ? (
              <form className="mt-3 grid gap-3 sm:grid-cols-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  const count = Math.max(1, Number(sameCount) || 0);
                  const seats = Math.max(1, Number(sameSeats) || 4);
                  save.mutate({
                    floorMode: "simple", floors: [],
                    tables: Array.from({ length: count }, (_, i) => ({
                      tableNo: i + 1, seats, zone: sameZone.trim(), floorNo: 0, floorLabel: "",
                    })),
                  });
                }}>
                <div>
                  <label htmlFor="same-count" className="text-sm font-medium">টেবিল সংখ্যা (সর্বোচ্চ {data.tenant.maxTables})</label>
                  <input id="same-count" aria-label="Number of tables, same seats" inputMode="numeric"
                    value={sameCount} onChange={(e) => setSameCount(e.target.value)} className={`${inputCls} w-full`} />
                </div>
                <div>
                  <label htmlFor="same-seats" className="text-sm font-medium">প্রতি টেবিলে seat</label>
                  <input id="same-seats" aria-label="Seats per table" inputMode="numeric"
                    value={sameSeats} onChange={(e) => setSameSeats(e.target.value)} className={`${inputCls} w-full`} />
                </div>
                <div>
                  <label htmlFor="same-zone" className="text-sm font-medium">Zone</label>
                  <select id="same-zone" aria-label="Table zone" value={sameZone}
                    onChange={(e) => setSameZone(e.target.value)} className={`${inputCls} w-full`}>
                    {["Indoor", "Rooftop", "Family zone", "Outdoor", ""].map((z) => (
                      <option key={z || "none"} value={z}>{z || "—"}</option>
                    ))}
                  </select>
                </div>
                <button type="submit" disabled={save.isPending}
                  className="min-h-11 self-end rounded-lg bg-[var(--brand)] px-4 font-semibold text-[var(--on-accent)] disabled:opacity-50">
                  {save.isPending ? "Save হচ্ছে…" : "এক tap-এ সব টেবিল তৈরি করুন"}
                </button>
                <p className="text-xs text-[var(--dim)] sm:col-span-4">
                  টেবিল হবে T1, T2 … T{sameCount || 10}। পরে custom mode-এ যেকোনো টেবিল আলাদা করে বদলানো যাবে, QR code নষ্ট হবে না।
                </p>
              </form>
            ) : (
              <form className="mt-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  save.mutate({
                    floorMode: "simple", floors: [],
                    tables: data.tables.map((t) => ({
                      tableNo: t.tableNo,
                      seats: Math.max(1, Number(draft[t.tableNo]?.seats ?? t.seats) || t.seats),
                      zone: draft[t.tableNo]?.zone ?? t.zone,
                      floorNo: 0, floorLabel: "",
                    })),
                  });
                }}>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {data.tables.map((t) => (
                    <div key={t.tableNo} className="flex items-center gap-2 rounded-lg bg-[var(--brand-soft)] px-3 py-2 text-sm">
                      <strong className="shrink-0 text-[var(--brand-ink)]">Table {t.tableId}</strong>
                      <input aria-label={`Seats for table ${t.tableId}`} inputMode="numeric"
                        value={draft[t.tableNo]?.seats ?? String(t.seats)}
                        onChange={(e) => setDraft({ ...draft, [t.tableNo]: { seats: e.target.value, zone: draft[t.tableNo]?.zone ?? t.zone } })}
                        className="min-h-11 w-16 rounded-lg border border-[var(--brand-line)] bg-white px-2 text-center" />
                      <span className="text-[var(--dim)]">seats</span>
                      <select aria-label={`Zone for table ${t.tableId}`}
                        value={draft[t.tableNo]?.zone ?? t.zone}
                        onChange={(e) => setDraft({ ...draft, [t.tableNo]: { seats: draft[t.tableNo]?.seats ?? String(t.seats), zone: e.target.value } })}
                        className="min-h-11 flex-1 rounded-lg border border-[var(--brand-line)] bg-white px-2">
                        {["Indoor", "Rooftop", "Family zone", "Outdoor", ""].map((z) => (
                          <option key={z || "none"} value={z}>{z || "—"}</option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
                <button type="submit" disabled={save.isPending}
                  className="mt-3 min-h-11 rounded-lg bg-[var(--brand)] px-5 font-semibold text-[var(--on-accent)] disabled:opacity-50">
                  {save.isPending ? "Save হচ্ছে…" : "Custom layout save করুন"}
                </button>
              </form>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function GameLeaderboardManager({
  restaurantId, pin, data, onNotice,
}: {
  restaurantId: number;
  pin: string;
  data: ManagerState;
  onNotice: (s: string) => void;
}) {
  const queryClient = useQueryClient();
  const honour = useMutation({
    mutationFn: (tableNo: number) => api.honourGameReward({ restaurantId, pin, tableNo }),
    onSuccess: (_r, tableNo) => onNotice(`Free dessert honoured for ${tableName(tableNo)}.`),
    onError: (e) => onNotice(e instanceof Error ? e.message : "Could not record the reward."),
    onSettled: () => queryClient.invalidateQueries(),
  });
  const leader = data.gameLeaderboard[0];
  return (
    <section aria-label="Games leaderboard" className="mt-12 max-w-3xl">
      <h2 className="font-serif-display text-2xl font-bold text-[var(--brand-ink)]">Games · table ranking</h2>
      {!data.tenant.features.crossTable ? (
        <p className="mt-2 text-sm text-[var(--dim)]">
          Table-vs-table quiz ranking is on the Pro plan. This restaurant is on {planLabel(data.tenant.plan)} —
          single-player and same-table games still run for customers.
        </p>
      ) : data.gameLeaderboard.length === 0 ? (
        <p className="mt-2 text-sm text-[var(--dim)]">No quiz scores yet. The leading table wins a free dessert.</p>
      ) : (
        <ol className="mt-3 space-y-2">
          {data.gameLeaderboard.map((r, i) => (
            <li key={r.tableNo} className="flex items-center justify-between gap-3 rounded-xl border border-[var(--brand-line)] bg-white p-3.5 text-sm">
              <span>
                <strong className="text-[var(--brand-ink)]">{i + 1}. {tableName(r.tableNo)}</strong>
                <span className="text-[var(--dim)]"> · {r.topPlayer} · {r.plays} play{r.plays === 1 ? "" : "s"}</span>
              </span>
              <span className="flex items-center gap-3">
                <strong>{r.bestScore}</strong>
                {i === 0 && leader && (
                  <button
                    type="button"
                    disabled={honour.isPending}
                    onClick={() => honour.mutate(r.tableNo)}
                    className="rounded-lg bg-[var(--brand)] px-3 py-1.5 font-medium text-[var(--on-accent)] disabled:opacity-50"
                  >
                    Honour free dessert
                  </button>
                )}
              </span>
            </li>
          ))}
        </ol>
      )}
      {data.gameRewards.length > 0 && (
        <ul className="mt-3 space-y-1 text-sm text-[var(--dim)]">
          {data.gameRewards.map((r) => (
            <li key={r.id}>
              {tableName(r.tableNo)} — {r.note} · {r.honoured ? "honoured" : "pending"} ·{" "}
              {fmtDT(r.createdAt)}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}


/* Manager-defined menu categories: add / rename / delete / reorder.
   Customer menu chips follow this list and order. */
function CategoryManager({
  restaurantId, pin, data, onNotice,
}: {
  restaurantId: number; pin: string; data: ManagerState; onNotice: (s: string) => void;
}) {
  const queryClient = useQueryClient();
  const { t } = useLang();
  const [newName, setNewName] = useState("");
  const [renames, setRenames] = useState<Record<number, string>>({});
  const [error, setError] = useState("");
  const categories = data.categories ?? [];
  const done = (msg: string) => { setError(""); onNotice(msg); };
  const fail = (e: unknown) => setError(e instanceof Error ? e.message : t("Category save করা যায়নি।", "Could not save the category."));
  const saveCat = useMutation({
    mutationFn: (args: { id: number | null; name: string }) =>
      api.saveMenuCategory({ restaurantId, pin, id: args.id, name: args.name.trim() }),
    onSuccess: (r, args) => {
      if (args.id === null) setNewName("");
      done(args.id === null
        ? t(`“${r.name}” category যোগ হয়েছে — এখন item-এ এই category বেছে দিন।`, `Category “${r.name}” added — pick it on items now.`)
        : t(`Category-র নাম “${r.name}” হয়েছে — ওই category-র সব item-ও বদলে গেছে।`, `Category renamed to “${r.name}” — its items moved with it.`));
    },
    onError: fail,
    onSettled: () => queryClient.invalidateQueries(),
  });
  const deleteCat = useMutation({
    mutationFn: (id: number) => api.deleteMenuCategory({ restaurantId, pin, id, moveToId: null }),
    onSuccess: (r) => done(r.movedItems > 0
      ? t(`Category মুছে গেছে — ${r.movedItems}টা item “${r.movedTo}”-তে চলে গেছে।`, `Category deleted — ${r.movedItems} item(s) moved to “${r.movedTo}”.`)
      : t("Category মুছে গেছে।", "Category deleted.")),
    onError: fail,
    onSettled: () => queryClient.invalidateQueries(),
  });
  const reorder = useMutation({
    mutationFn: (orderedIds: number[]) => api.reorderMenuCategories({ restaurantId, pin, orderedIds }),
    onSuccess: () => done(t("Category-র ক্রম save হয়েছে — customer মেনুতে এই ক্রমেই দেখাবে।", "Category order saved — the customer menu follows it.")),
    onError: fail,
    onSettled: () => queryClient.invalidateQueries(),
  });
  const move = (idx: number, dir: -1 | 1) => {
    const ids = categories.map((c) => c.id);
    const j = idx + dir;
    if (j < 0 || j >= ids.length) return;
    const tmp = ids[idx]!; ids[idx] = ids[j]!; ids[j] = tmp;
    reorder.mutate(ids);
  };
  return (
    <div className="mt-4 rounded-xl border border-[var(--brand-line)] bg-white p-4">
      <h3 className="font-serif-display text-lg font-bold text-[var(--brand-ink)]">
        {t("মেনুর category (নিজের মতো সাজান)", "Menu categories (make your own)")}
      </h3>
      <p className="mt-1 text-sm text-[var(--dim)]">
        {t("Burger/Pizza-তেই আটকে থাকতে হবে না — নিজের category যোগ করুন (যেমন: কাচ্চি, সি-ফুড, জুস), নাম বদলান, ক্রম সাজান। Customer মেনুতে ঠিক এগুলোই দেখাবে।",
           "You are not stuck with Burger/Pizza — add your own categories (e.g. Kacchi, Seafood, Juice), rename and reorder them. The customer menu shows exactly these.")}
      </p>
      <ul className="mt-3 space-y-2">
        {categories.map((c, idx) => {
          const draft = renames[c.id] ?? c.name;
          const changed = draft.trim() !== c.name && draft.trim().length > 0;
          return (
            <li key={c.id} className="flex flex-wrap items-center gap-2 rounded-lg bg-[var(--brand-soft)] px-3 py-2">
              <span className="flex shrink-0 flex-col">
                <button type="button" aria-label={t(`${c.name} উপরে তুলুন`, `Move ${c.name} up`)}
                  disabled={idx === 0 || reorder.isPending} onClick={() => move(idx, -1)}
                  className="flex min-h-9 min-w-11 items-center justify-center rounded-md text-base font-bold text-[var(--brand-ink)] disabled:opacity-30">▲</button>
                <button type="button" aria-label={t(`${c.name} নিচে নামান`, `Move ${c.name} down`)}
                  disabled={idx === categories.length - 1 || reorder.isPending} onClick={() => move(idx, 1)}
                  className="flex min-h-9 min-w-11 items-center justify-center rounded-md text-base font-bold text-[var(--brand-ink)] disabled:opacity-30">▼</button>
              </span>
              <input
                aria-label={t(`Category-র নাম: ${c.name}`, `Category name: ${c.name}`)}
                {...FIELDS.saveMenuCategory.name}
                value={draft}
                onChange={(e) => setRenames({ ...renames, [c.id]: e.target.value })}
                className="min-h-11 min-w-0 flex-1 rounded-lg border border-[var(--brand-line)] bg-white px-3 font-semibold text-[var(--brand-ink)]"
              />
              <span className="shrink-0 text-sm text-[var(--dim)]">{c.itemCount} {t("item", "items")}</span>
              {changed && (
                <button type="button" disabled={saveCat.isPending}
                  aria-label={t(`${c.name}-এর নতুন নাম save করুন`, `Save new name for ${c.name}`)}
                  onClick={() => saveCat.mutate({ id: c.id, name: draft })}
                  className="min-h-11 shrink-0 rounded-lg bg-[var(--brand)] px-4 font-bold text-[var(--on-accent)] disabled:opacity-50">
                  {t("নাম save", "Save name")}
                </button>
              )}
              <DangerButton label={<Trash2 size={16} aria-hidden />}
                confirmLabel={t(`${c.name} category মুছুন (item অন্য category-তে যাবে)`, `Delete category ${c.name} (items move to another category)`)}
                onConfirm={() => deleteCat.mutate(c.id)}
                className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg border border-[var(--brand-line)] bg-white text-[var(--brand-ink)]" />
            </li>
          );
        })}
      </ul>
      <form
        className="mt-3 flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!newName.trim()) { setError(t("নতুন category-র নাম লিখুন।", "Write the new category name.")); return; }
          saveCat.mutate({ id: null, name: newName });
        }}
      >
        <label htmlFor="new-category" className="sr-only">{t("নতুন category-র নাম", "New category name")}</label>
        <input id="new-category" aria-label={t("নতুন category-র নাম", "New category name")}
          {...FIELDS.saveMenuCategory.name}
          value={newName} onChange={(e) => setNewName(e.target.value)}
          placeholder={t("যেমন: কাচ্চি, জুস, সি-ফুড…", "e.g. Kacchi, Juice, Seafood…")}
          className="min-h-12 min-w-0 flex-1 rounded-lg border border-[var(--brand-line)] bg-white px-3" />
        <button type="submit" disabled={saveCat.isPending}
          className="min-h-12 shrink-0 rounded-lg bg-[var(--brand)] px-5 font-bold text-[var(--on-accent)] disabled:opacity-50">
          + {t("Category যোগ করুন", "Add category")}
        </button>
      </form>
      {error && <p role="alert" className="mt-2 text-sm font-semibold text-[var(--brand-ink)]">{error}</p>}
    </div>
  );
}

function MenuManager({
  restaurantId, pin, data, onNotice,
}: {
  restaurantId: number;
  pin: string;
  data: ManagerState;
  onNotice: (s: string) => void;
}) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<MenuItem | null>(null);
  const firstCategory = data.categories?.[0]?.name ?? "Bangla";
  const [form, setForm] = useState({ name: "", category: firstCategory, description: "", price: "", rating: "4.5", prepMinutes: "15", available: true, spiceLevel: "none", allergyTags: "", variantsText: "", addonsText: "" });
  const parseOptions = (text: string, kind: "variant" | "addon") =>
    text.split("\n").map((line) => line.trim()).filter(Boolean).map((line) => {
      const [namePart, pricePart] = line.split(":");
      const name = (namePart ?? "").trim();
      const amount = Number((pricePart ?? "0").trim()) || 0;
      return kind === "variant" ? { name, priceDelta: amount } : { name, price: amount };
    }).filter((x) => x.name);
  const [formError, setFormError] = useState("");
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState("");
  const [removeImage, setRemoveImage] = useState(false);
  const resetForm = () => {
    setEditing(null);
    setForm({ name: "", category: firstCategory, description: "", price: "", rating: "4.5", prepMinutes: "15", available: true, spiceLevel: "none", allergyTags: "", variantsText: "", addonsText: "" });
    setImageFile(null); setImagePreview(""); setRemoveImage(false);
  };

  const save = useMutation({
    mutationFn: async () => {
      const saved = await api.saveMenuItem({
      restaurantId,
      pin,
      id: editing?.id ?? null,
      name: form.name.trim(),
      category: form.category,
      description: form.description.trim(),
      price: Number(form.price),
      rating: Number(form.rating) || 4.5,
      prepMinutes: Number(form.prepMinutes) || 15,
      available: form.available,
      spiceLevel: form.spiceLevel as "none" | "mild" | "medium" | "hot",
      allergyTags: form.allergyTags.trim(),
        variants: parseOptions(form.variantsText, "variant") as Array<{ name: string; priceDelta: number }>,
        addons: parseOptions(form.addonsText, "addon") as Array<{ name: string; price: number }>,
      });
      if (imageFile) {
        const { dataBase64, mimeType } = await foodPhotoBase64(imageFile);
        await api.uploadMenuItemImage({ restaurantId, pin, menuItemId: saved.id, dataBase64, mimeType });
      } else if (removeImage && editing?.imageUrl) {
        await api.removeMenuItemImage({ restaurantId, pin, menuItemId: saved.id });
      }
      return saved;
    },
    onSuccess: () => {
      onNotice(editing ? `“${form.name}” updated.` : `“${form.name}” added to the menu.`);
      resetForm();
    },
    onError: (e) => setFormError(e instanceof Error ? e.message : "Could not save the item."),
    onSettled: () => queryClient.invalidateQueries(),
  });
  const remove = useMutation({
    mutationFn: (id: number) => api.deleteMenuItem({ restaurantId, pin, id }),
    onSuccess: () => onNotice("Menu item removed."),
    onError: (e) => onNotice(e instanceof Error ? e.message : "Could not remove the item."),
    onSettled: () => queryClient.invalidateQueries(),
  });
  const toggle = useMutation({
    mutationFn: (m: MenuItem) => api.saveMenuItem({
      restaurantId, pin, id: m.id, name: m.name,
      category: m.category,
      description: m.description, price: m.price, rating: m.rating,
      prepMinutes: m.prepMinutes, available: !m.available,
      spiceLevel: m.spiceLevel, allergyTags: m.allergyTags,
      variants: m.variants, addons: m.addons,
    }),
    onError: (e) => onNotice(e instanceof Error ? e.message : "Could not update availability."),
    onSettled: () => queryClient.invalidateQueries(),
  });

  const startEdit = (m: MenuItem) => {
    setEditing(m);
    setImageFile(null); setImagePreview(""); setRemoveImage(false);
    setForm({
      name: m.name, category: m.category, description: m.description,
      price: String(m.price), rating: String(m.rating),
      prepMinutes: String(m.prepMinutes), available: m.available,
      spiceLevel: m.spiceLevel, allergyTags: m.allergyTags,
      variantsText: m.variants.map((v) => `${v.name}: ${v.priceDelta}`).join("\n"),
      addonsText: m.addons.map((a) => `${a.name}: ${a.price}`).join("\n"),
    });
  };

  const inputCls = "w-full rounded-lg border border-[var(--brand-line)] bg-white px-3 py-2.5";

  return (
    <section aria-label="Menu management" className="mt-12">
      <h2 className="font-serif-display text-2xl font-bold text-[var(--brand-ink)]">Menu management</h2>
      <div className="mt-3 rounded-xl border border-dashed border-[var(--brand-line)] bg-white p-3.5">
        <p className="text-sm font-bold text-[var(--brand-ink)]">পানি ও কোল্ড ড্রিংকস দ্রুত যোগ করুন</p>
        <p className="mt-0.5 text-sm text-[var(--dim)]">
          এক tap-এ ফর্মে বসে যাবে — দাম আর size মিলিয়ে “Add dish” চাপলেই customer order করতে পারবে।
          না যোগ করলে menu-তে দেখাবেও না।
        </p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {[
            { name: "Mineral Water", price: "20", variantsText: "500ml: 0\n1L: 15\n2L: 40", description: "পানি — ঠান্ডা bottle" },
            { name: "Coca-Cola", price: "40", variantsText: "250ml: 0\n500ml: 30\n1L: 60", description: "কোল্ড ড্রিংকস — ঠান্ডা" },
            { name: "Sprite", price: "40", variantsText: "250ml: 0\n500ml: 30\n1L: 60", description: "কোল্ড ড্রিংকস — ঠান্ডা" },
            { name: "Fanta", price: "40", variantsText: "250ml: 0\n500ml: 30\n1L: 60", description: "কোল্ড ড্রিংকস — ঠান্ডা" },
            { name: "Mojo", price: "40", variantsText: "250ml: 0\n500ml: 30\n1L: 60", description: "কোল্ড ড্রিংকস — ঠান্ডা" },
          ].map((preset) => (
            <button key={preset.name} type="button" aria-label={`Quick add ${preset.name} to the form`}
              onClick={() => {
                setEditing(null); setImageFile(null); setImagePreview(""); setRemoveImage(false); setFormError("");
                setForm({ name: preset.name, category: "Drinks", description: preset.description, price: preset.price, rating: "4.8", prepMinutes: "1", available: true, spiceLevel: "none", allergyTags: "", variantsText: preset.variantsText, addonsText: "" });
              }}
              className="min-h-11 rounded-full border border-[var(--brand-line)] bg-[var(--brand-soft)] px-3.5 py-2 text-sm font-semibold text-[var(--brand-ink)]">
              + {preset.name}
            </button>
          ))}
        </div>
      </div>
      <CategoryManager restaurantId={restaurantId} pin={pin} data={data} onNotice={onNotice} />
      <div className="mt-4 grid gap-6 lg:grid-cols-[1fr_380px]">
        <div className="space-y-2">
          {data.menu.map((m) => (
            <article key={m.id} className={`flex flex-wrap items-center gap-3 rounded-xl border border-[var(--brand-line)] bg-white p-3.5 text-sm ${m.available ? "" : "opacity-55"}`}>
              {m.imageUrl && (
                <img src={m.imageUrl} alt={m.name} loading="lazy" onError={(e) => { e.currentTarget.style.display = "none"; }} className="h-14 w-14 shrink-0 rounded-lg object-cover" />
              )}
              <div className="min-w-0 flex-1">
                <strong className="text-[var(--brand-ink)]">{m.name}</strong>
                <p className="break-words text-[var(--dim)]">
                  {categoryLabel(m.category)} · {money(m.price)} · ★ {m.rating.toFixed(1)} · {m.prepMinutes} min{m.imageUrl ? " · ছবি আছে" : ""}
                  {m.variants.length > 0 ? ` · Size: ${m.variants.map((v) => v.name).join("/")}` : ""}
                  {m.addons.length > 0 ? ` · Add-on: ${m.addons.map((a) => a.name).join(", ")}` : ""}
                  {(() => { const c = data.plateCosts.find((x) => x.menuItemId === m.id); return c ? ` · Plate cost ${money(c.plateCost)} (${c.foodCostPct}%)` : ""; })()}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  aria-pressed={m.available}
                  aria-label={`${m.name} availability`}
                  onClick={() => toggle.mutate(m)}
                  className={`rounded-lg px-3 py-2 text-xs font-semibold ${m.available ? "bg-[var(--brand-soft)] text-[var(--brand-ink)]" : "border border-[var(--brand-line)] text-[var(--dim)]"}`}
                >
                  {m.available ? "Available" : "Off"}
                </button>
                <button type="button" aria-label={`Edit ${m.name}`} onClick={() => startEdit(m)} className="flex h-11 w-11 items-center justify-center rounded-lg border border-[var(--brand-line)]"><Pencil size={15} aria-hidden /></button>
                <DangerButton label={<Trash2 size={15} aria-hidden />} confirmLabel={`Delete ${m.name}`}
                        onConfirm={() => remove.mutate(m.id)}
                        className="flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-[var(--brand-line)] text-[var(--brand-ink)]" />
              </div>
            </article>
          ))}
        </div>

        <form
          className="h-fit rounded-xl border border-[var(--brand-line)] bg-white p-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!form.name.trim()) { setFormError("Give the dish a name."); return; }
            if (!Number(form.price) || Number(form.price) < 1) { setFormError("Enter a price in taka."); return; }
            setFormError("");
            save.mutate();
          }}
        >
          <h3 className="font-serif-display text-lg font-bold text-[var(--brand-ink)]">
            {editing ? `Edit “${editing.name}”` : "Add a dish"}
          </h3>
          <div className="mt-3 space-y-3">
            <div className="rounded-xl border-2 border-dashed border-[var(--brand)] bg-[var(--brand-soft)] p-3.5">
              <label htmlFor="dish-image" className="text-base font-bold text-[var(--brand-ink)]">
                খাবারের ছবি upload করুন <span className="font-medium text-[var(--dim)]">(JPG/PNG/WebP, সর্বোচ্চ ৫ MB)</span>
              </label>
              <p className="mt-0.5 text-sm text-[var(--dim)]">
                ছবি দিলে customer menu-তে ছবিসহ দেখাবে। Upload-এর আগে ছবি নিজে থেকে ছোট/compress হয়ে যাবে, যাতে menu দ্রুত load হয়।
              </p>
              {(imagePreview || (editing?.imageUrl && !removeImage)) ? (
                <img src={imagePreview || editing?.imageUrl} alt={`${form.name || "Dish"} photo preview`}
                  className="mt-2.5 h-40 w-full rounded-lg object-cover" />
              ) : (
                <div aria-hidden className="mt-2.5 flex h-24 items-center justify-center rounded-lg bg-white text-[var(--brand)]"><UtensilsCrossed size={40} /></div>
              )}
              <input id="dish-image" aria-label="Upload food photo (optional)" type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={(e) => {
                  const file = e.target.files?.[0] ?? null;
                  if (file && !["image/png", "image/jpeg", "image/webp", "image/gif"].includes(file.type)) {
                    setFormError("শুধু ছবি (PNG/JPG/WebP/GIF) upload করা যাবে।");
                    e.target.value = ""; return;
                  }
                  if (file && file.size > 5 * 1024 * 1024) {
                    setFormError("ছবি ৫ MB-এর বেশি হতে পারবে না — ছোট ছবি বেছে নিন।");
                    e.target.value = ""; return;
                  }
                  setFormError("");
                  setImageFile(file);
                  setRemoveImage(false);
                  setImagePreview((prev) => {
                    if (prev.startsWith("blob:")) URL.revokeObjectURL(prev);
                    return file ? URL.createObjectURL(file) : "";
                  });
                }}
                className="mt-2.5 block w-full rounded-lg bg-white px-3 py-2.5 text-sm file:mr-3 file:min-h-11 file:rounded-lg file:border-0 file:bg-[var(--brand)] file:px-4 file:font-bold file:text-[var(--on-accent)]" />
              <div className="mt-1.5 flex flex-wrap items-center gap-x-4">
                {imageFile && (
                  <span className="text-sm font-semibold text-[var(--brand-ink)]">
                    ✓ ছবি বেছে নেওয়া হয়েছে — “{editing ? "Save changes" : "Add dish"}” চাপলেই upload হবে।
                  </span>
                )}
                {editing?.imageUrl && !imageFile && !removeImage && (
                  <button type="button" aria-label={`Remove photo of ${editing.name}`}
                    onClick={() => setRemoveImage(true)}
                    className="min-h-11 text-sm font-semibold text-[var(--brand)] underline underline-offset-2">
                    ছবি সরিয়ে ফেলুন
                  </button>
                )}
                {removeImage && (
                  <span className="text-sm font-semibold text-[var(--brand-ink)]">Save করলেই ছবি সরে যাবে।</span>
                )}
              </div>
            </div>
            <div>
              <label htmlFor="dish-name" className="text-sm font-medium">Name</label>
              <input id="dish-name" aria-label="Dish name" {...FIELDS.saveMenuItem.name} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={inputCls} placeholder="e.g. Chicken Shawarma" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="dish-cat" className="text-sm font-medium">Category</label>
                <select id="dish-cat" aria-label="Dish category" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className={inputCls}>
                  {(data.categories ?? []).map((c) => <option key={c.id} value={c.name}>{categoryLabel(c.name)}</option>)}
                  {!(data.categories ?? []).some((c) => c.name === form.category) && (
                    <option value={form.category}>{categoryLabel(form.category)}</option>
                  )}
                </select>
                <p className="mt-1 text-xs text-[var(--dim)]">নতুন category লাগলে উপরের category অংশ থেকে যোগ করুন।</p>
              </div>
              <div>
                <label htmlFor="dish-price" className="text-sm font-medium">Price (৳)</label>
                <input id="dish-price" aria-label="Dish price in taka" {...FIELDS.saveMenuItem.price} value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} className={inputCls} placeholder="350" />
              </div>
              <div>
                <label htmlFor="dish-rating" className="text-sm font-medium">Rating</label>
                <input id="dish-rating" aria-label="Dish rating" {...FIELDS.saveMenuItem.rating} value={form.rating} onChange={(e) => setForm({ ...form, rating: e.target.value })} className={inputCls} />
              </div>
              <div>
                <label htmlFor="dish-prep" className="text-sm font-medium">Preparation time (min)</label>
                <input id="dish-prep" aria-label="Preparation time in minutes" {...FIELDS.saveMenuItem.prepMinutes} value={form.prepMinutes} onChange={(e) => setForm({ ...form, prepMinutes: e.target.value })} className={inputCls} />
              </div>
            </div>
            <div>
              <label htmlFor="dish-desc" className="text-sm font-medium">Description</label>
              <input id="dish-desc" aria-label="Dish description" {...FIELDS.saveMenuItem.description} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className={inputCls} placeholder="Short, appetising line" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="dish-spice" className="text-sm font-medium">Spice level</label>
                <select id="dish-spice" aria-label="Spice level" value={form.spiceLevel} onChange={(e) => setForm({ ...form, spiceLevel: e.target.value })} className={inputCls}>
                  <option value="none">No spice</option>
                  <option value="mild">ঝাল কম (Mild)</option>
                  <option value="medium">ঝাল মাঝারি (Medium)</option>
                  <option value="hot">ঝাল বেশি (Hot)</option>
                </select>
              </div>
              <div>
                <label htmlFor="dish-allergy" className="text-sm font-medium">Allergy tags</label>
                <input id="dish-allergy" aria-label="Allergy tags" {...FIELDS.saveMenuItem.allergyTags} value={form.allergyTags} onChange={(e) => setForm({ ...form, allergyTags: e.target.value })} className={inputCls} placeholder="nuts, dairy, gluten" />
              </div>
            </div>
            <div>
              <label htmlFor="dish-variants" className="text-sm font-medium">Size variants (প্রতি লাইনে: নাম: দামের পার্থক্য)</label>
              <textarea id="dish-variants" aria-label="Size variants, one per line as name colon price difference"
                value={form.variantsText} onChange={(e) => setForm({ ...form, variantsText: e.target.value })}
                rows={3} placeholder={"Half: -80\nFull: 0\nLarge: 120\n(পানি/ড্রিংকস: 500ml: 0, 1L: 15)"} className={inputCls} />
            </div>
            <div>
              <label htmlFor="dish-addons" className="text-sm font-medium">Add-ons (প্রতি লাইনে: নাম: অতিরিক্ত দাম)</label>
              <textarea id="dish-addons" aria-label="Add-ons, one per line as name colon extra price"
                value={form.addonsText} onChange={(e) => setForm({ ...form, addonsText: e.target.value })}
                rows={3} placeholder={"Extra cheese: 60\nExtra sauce: 20\nExtra egg: 30"} className={inputCls} />
            </div>
            <label className="flex items-center gap-2 text-sm font-medium">
              <input type="checkbox" checked={form.available} onChange={(e) => setForm({ ...form, available: e.target.checked })} className="h-4 w-4 accent-[var(--brand)]" />
              Available to order
            </label>
            {formError && <p role="alert" className="text-sm font-medium text-[var(--brand-ink)]">{formError}</p>}
            <div className="flex gap-2">
              <button type="submit" disabled={save.isPending} className="flex-1 rounded-lg bg-[var(--brand)] py-2.5 font-semibold text-[var(--on-accent)] disabled:opacity-50">
                {save.isPending ? "Saving…" : editing ? "Save changes" : "Add dish"}
              </button>
              {editing && (
                <button type="button" onClick={resetForm} className="rounded-lg border border-[var(--brand-line)] px-4 font-medium">
                  Cancel
                </button>
              )}
            </div>
          </div>
        </form>
      </div>
      {editing && (
        <RecipeEditor key={editing.id} restaurantId={restaurantId} pin={pin} data={data}
          menuItem={editing} onNotice={onNotice} />
      )}
      <BulkMenuAdd restaurantId={restaurantId} pin={pin} onNotice={onNotice}
        categoryNames={(data.categories ?? []).map((c) => c.name)} />
    </section>
  );
}

function RecipeEditor({
  restaurantId, pin, data, menuItem, onNotice,
}: {
  restaurantId: number; pin: string; data: ManagerState;
  menuItem: MenuItem; onNotice: (s: string) => void;
}) {
  const queryClient = useQueryClient();
  const [qtys, setQtys] = useState<Record<number, string>>(() => Object.fromEntries(
    data.recipes.filter((r) => r.menuItemId === menuItem.id).map((r) => [r.stockItemId, String(r.qty)]),
  ));
  const save = useMutation({
    mutationFn: () => api.saveRecipe({
      restaurantId, pin, menuItemId: menuItem.id,
      lines: Object.entries(qtys)
        .map(([stockItemId, qty]) => ({ stockItemId: Number(stockItemId), qty: Number(qty) || 0 }))
        .filter((l) => l.qty > 0),
    }),
    onSuccess: () => onNotice(`“${menuItem.name}”-এর recipe save হয়েছে — order served হলে stock নিজে থেকে কমবে।`),
    onError: (e) => onNotice(e instanceof Error ? e.message : "Recipe save করা যায়নি।"),
    onSettled: () => queryClient.invalidateQueries(),
  });
  const plateCost = data.stock.reduce((sum, x) => sum + (Number(qtys[x.id]) || 0) * x.unitPrice, 0);
  return (
    <section aria-label={`Recipe for ${menuItem.name}`} className="mt-6 rounded-xl border border-[var(--brand-line)] bg-white p-4">
      <h3 className="font-serif-display text-lg font-bold text-[var(--brand-ink)]">
        Recipe · {menuItem.name}
      </h3>
      <p className="mt-1 text-sm text-[var(--dim)]">
        এক plate-এ কোন উপকরণ কতটুকু লাগে বসান। Stock-এর unit price থেকে plate cost হিসাব হবে
        {plateCost > 0 ? <> — এখন plate cost <strong className="text-[var(--brand-ink)]">{money(Math.round(plateCost))}</strong>
        {" "}(food cost {menuItem.price > 0 ? Math.round((plateCost / menuItem.price) * 1000) / 10 : 0}%)</> : null}।
        Order served/picked up হলেই stock auto কমবে।
      </p>
      {data.stock.length === 0 ? (
        <p className="mt-2 text-sm text-[var(--dim)]">আগে Expenses → Raw material stock-এ উপকরণ যোগ করুন (unit price সহ)।</p>
      ) : (
        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {data.stock.map((x) => (
            <div key={x.id} className="flex items-center justify-between gap-2 rounded-lg bg-[var(--brand-soft)] px-3 py-2 text-sm">
              <span>{x.name} <span className="text-[var(--dim)]">({x.unit}{x.unitPrice ? ` · ${money(x.unitPrice)}/${x.unit}` : ""})</span></span>
              <input aria-label={`Recipe quantity of ${x.name} for ${menuItem.name}`} inputMode="decimal"
                value={qtys[x.id] ?? ""} onChange={(e) => setQtys({ ...qtys, [x.id]: e.target.value })}
                placeholder="0" className="min-h-11 w-20 rounded-lg border border-[var(--brand-line)] bg-white px-2.5" />
            </div>
          ))}
        </div>
      )}
      <button type="button" disabled={save.isPending || data.stock.length === 0} onClick={() => save.mutate()}
        className="mt-4 min-h-11 rounded-lg bg-[var(--brand)] px-5 font-semibold text-[var(--on-accent)] disabled:opacity-50">
        Recipe save করুন
      </button>
    </section>
  );
}

function BulkMenuAdd({
  restaurantId, pin, onNotice, categoryNames,
}: {
  restaurantId: number;
  pin: string;
  onNotice: (s: string) => void;
  categoryNames: string[];
}) {
  const queryClient = useQueryClient();
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const bulk = useMutation({
    mutationFn: (items: Array<{
      name: string; category: MenuCategory;
      description: string; price: number; prepMinutes: number;
    }>) => api.bulkAddMenuItems({ restaurantId, pin, items }),
    onSuccess: (r) => {
      setText("");
      setError("");
      onNotice(`${r.added} item${r.added === 1 ? "" : "s"} added — they are live on the customer menu now.`);
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Could not add the items."),
    onSettled: () => queryClient.invalidateQueries(),
  });
  const parseAndAdd = () => {
    const items = [];
    for (const rawLine of text.split("\n")) {
      const line = rawLine.trim();
      if (!line) continue;
      const parts = line.split(/[,|\t]/).map((x) => x.trim()).filter(Boolean);
      let name = ""; let category = "Bangla"; let price = 0; let prep = 15; let description = "";
      if (parts.length >= 2 && !Number.isNaN(Number(parts[parts.length - 1]))) {
        // Name, Category, Price, Prep  OR  Name, Price
        name = parts[0] ?? "";
        const nums = parts.filter((x) => !Number.isNaN(Number(x))).map(Number);
        price = nums[0] ?? 0;
        prep = nums[1] ?? 15;
        // Any word after the name is the category — new ones are created.
        const words = parts.slice(1).filter((x) => Number.isNaN(Number(x)));
        const cat = words[0];
        if (cat) category = cat;
        description = words.slice(1).join(", ");
      } else {
        const match = line.match(/^(.*?)\s*[-–—:]\s*(\d+)\s*(?:tk|taka|৳)?$/i);
        if (!match) continue;
        name = (match[1] ?? "").trim();
        price = Number(match[2]);
      }
      if (name && price >= 1) {
        items.push({
          name,
          category,
          description, price, prepMinutes: Math.min(120, Math.max(1, prep || 15)),
        });
      }
    }
    if (items.length === 0) {
      setError("No items recognised. Use one per line: Name, Category, Price, Prep minutes — or simply Name - 350.");
      return;
    }
    setError("");
    bulk.mutate(items.slice(0, 50));
  };
  return (
    <div className="mt-6 max-w-3xl rounded-xl border border-[var(--brand-line)] bg-white p-4">
      <h3 className="font-serif-display text-lg font-bold text-[var(--brand-ink)]">Bulk add items (paste list)</h3>
      <p className="mt-1 text-sm text-[var(--dim)]">
        One item per line: <code>Name, Category, Price, Prep minutes</code> — or simply <code>Name - 350</code>.
        Category যেকোনো নাম হতে পারে{categoryNames.length > 0 ? <> — এখন আছে: {categoryNames.join(", ")}</> : null};
        নতুন নাম দিলে সেই category নিজে থেকেই তৈরি হয়ে যাবে।
      </p>
      <label htmlFor="bulk-items" className="mt-3 block text-sm font-medium">Items list</label>
      <textarea
        id="bulk-items"
        aria-label="Bulk menu items list"
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={5}
        placeholder={"Chicken Shawarma, Fast Food, 280, 12\nMint Lemonade, Juice, 150, 5\nBeef Kala Bhuna - 420"}
        className="mt-1 w-full rounded-lg border border-[var(--brand-line)] px-3 py-2.5"
      />
      {error && <p role="alert" className="mt-2 text-sm font-medium text-[var(--brand-ink)]">{error}</p>}
      <button
        type="button"
        disabled={bulk.isPending || !text.trim()}
        onClick={parseAndAdd}
        className="mt-3 rounded-lg bg-[var(--brand)] px-5 py-2.5 font-semibold text-[var(--on-accent)] disabled:opacity-50"
      >
        {bulk.isPending ? "Adding…" : "Add all items"}
      </button>
    </div>
  );
}

function SettingsForm({
  restaurantId, pin, data, onNotice, onReceipt,
}: {
  restaurantId: number;
  pin: string;
  data: ManagerState;
  onNotice: (s: string) => void;
  onReceipt: (b: Bill, reprint?: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(data.profile.name);
  const [tagline, setTagline] = useState(data.profile.tagline);
  const [ownerName, setOwnerName] = useState(data.profile.ownerName);
  const [phone, setPhone] = useState(data.profile.phone);
  const [address, setAddress] = useState(data.profile.address);
  const [area, setArea] = useState(data.profile.area);
  const [city, setCity] = useState(data.profile.city);
  const [facebookUrl, setFacebookUrl] = useState(data.profile.facebookUrl);
  const [openingHours, setOpeningHours] = useState(data.profile.openingHours);
  const [color, setColor] = useState(data.profile.baseColor);
  const [tableCount, setTableCount] = useState(String(data.profile.tableCount));
  const [baseUrl, setBaseUrl] = useState(data.orderBaseUrl);
  const [vat, setVat] = useState(String(data.billing.vatRate));
  const [service, setService] = useState(String(data.billing.serviceRate));
  const [parcelFee, setParcelFee] = useState(String(data.profile.parcelFee));
  const [wifiSsid, setWifiSsid] = useState(data.profile.wifiSsid);
  const [managerPin, setManagerPin] = useState("");
  const [error, setError] = useState("");
  const [hours, setHours] = useState<Record<string, { open: string; close: string; closed: boolean }>>(
    () => Object.fromEntries(
      DAY_LABELS.map(([key]) => [key, data.profile.hours[key] ?? { open: "10:00", close: "23:00", closed: false }]),
    ),
  );
  const [specialClosed, setSpecialClosed] = useState(data.profile.specialClosedDates.join("\n"));
  const [allowPreorder, setAllowPreorder] = useState(data.profile.allowPreorder);
  const [gamesEnabled, setGamesEnabled] = useState(data.profile.gamesEnabled);
  const [readingEnabled, setReadingEnabled] = useState(data.profile.readingEnabled);
  const [reviewsEnabled, setReviewsEnabled] = useState(data.profile.reviewsEnabled);
  const [charityEnabled, setCharityEnabled] = useState(data.profile.charityEnabled);
  const [charityFundName, setCharityFundName] = useState(data.profile.charityFundName);
  const [charityMessage, setCharityMessage] = useState(data.profile.charityMessage);
  const [receiptWidth, setReceiptWidth] = useState<58 | 76 | 80 | 110 | 210>(
    ([58, 76, 80, 110, 210].includes(data.profile.receiptWidth) ? data.profile.receiptWidth : 80) as 58 | 76 | 80 | 110 | 210,
  );
  const [receiptFont, setReceiptFont] = useState<"small" | "normal" | "large">(
    data.profile.receiptFont === "small" || data.profile.receiptFont === "large" ? data.profile.receiptFont : "normal",
  );
  const [printerReq, setPrinterReq] = useState({ sizeMm: "", model: "", note: "" });
  const requestSize = useMutation({
    mutationFn: () => api.requestPrinterSize({
      restaurantId, pin, sizeMm: Number(printerReq.sizeMm) || 0,
      printerModel: printerReq.model.trim(), note: printerReq.note.trim(),
    }),
    onSuccess: () => { onNotice("Printer size request platform owner-এর কাছে পাঠানো হয়েছে।"); setPrinterReq({ sizeMm: "", model: "", note: "" }); },
    onError: (e) => setError(e instanceof Error ? e.message : "Request পাঠানো যায়নি।"),
    onSettled: () => queryClient.invalidateQueries(),
  });
  const [bookingBlocked, setBookingBlocked] = useState(data.profile.bookingBlocked.join("\n"));
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreview, setLogoPreview] = useState("");
  const [suggestions, setSuggestions] = useState<Array<{ name: string; color: string }>>([]);

  const save = useMutation({
    mutationFn: () => api.updateSettings({
      restaurantId,
      pin,
      restaurantName: name.trim(),
      tagline: tagline.trim(),
      ownerName: ownerName.trim(),
      phone: phone.trim(),
      address: address.trim(),
      area: area.trim(),
      city: city.trim(),
      facebookUrl: facebookUrl.trim(),
      openingHours: openingHours.trim(),
      baseColor: color,
      tableCount: Number(tableCount) || data.profile.tableCount,
      orderBaseUrl: baseUrl.trim(),
      managerPin: managerPin.trim(),
      vatRate: Number(vat) || 0,
      serviceRate: Number(service) || 0,
      parcelFee: Number(parcelFee) || 0,
      hoursJson: JSON.stringify(hours),
      specialClosedJson: JSON.stringify(
        specialClosed.split("\n").map((x) => x.trim()).filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x)),
      ),
      allowPreorder,
      gamesEnabled,
      readingEnabled,
      reviewsEnabled,
      charityEnabled,
      charityFundName: charityFundName.trim(),
      charityMessage: charityMessage.trim(),
      receiptWidth,
      receiptFont,
      bookingBlockedJson: JSON.stringify(
        bookingBlocked.split("\n").map((x) => x.trim()).filter(Boolean),
      ),
      wifiSsid: wifiSsid.trim(),
    }),
    onSuccess: () => {
      setManagerPin("");
      onNotice("Profile saved — customer menu, kitchen, bills and QR cards now use the updated profile and colour shades.");
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Could not save settings."),
    onSettled: () => queryClient.invalidateQueries(),
  });
  const saveTheme = useMutation({
    mutationFn: () => api.updateBrandColor({ restaurantId, pin, baseColor: color }),
    onSuccess: () => onNotice("থিম সেট হয়েছে ✓ — customer, chef, manager, bill আর QR card, সব জায়গায় নতুন রঙ দেখাবে।"),
    onError: (e) => setError(e instanceof Error ? e.message : "থিম save করা যায়নি — আবার চেষ্টা করুন।"),
    onSettled: () => queryClient.invalidateQueries(),
  });
  const uploadLogo = useMutation({
    mutationFn: async () => {
      if (!logoFile) throw new Error("Choose a logo image first.");
      const { dataBase64, mimeType } = await fileToBase64(logoFile);
      return api.uploadLogo({ restaurantId, pin, dataBase64, mimeType });
    },
    onSuccess: () => onNotice("Logo uploaded — it now shows on the customer menu, receipts and QR table cards."),
    onError: (e) => setError(e instanceof Error ? e.message : "Logo upload failed."),
    onSettled: () => queryClient.invalidateQueries(),
  });

  const onLogoPick = async (file: File | null) => {
    setLogoFile(file);
    setSuggestions([]);
    if (!file) { setLogoPreview(""); return; }
    setLogoPreview(URL.createObjectURL(file));
    const dominant = await extractLogoDominantColor(file);
    if (dominant) setSuggestions(logoThemeSuggestions(dominant));
  };

  const inputCls = "w-full rounded-lg border border-[var(--brand-line)] bg-white px-3 py-2.5";
  const field = (
    label: string, id: string, value: string, set: (v: string) => void,
    extra?: ReactNode,
  ) => (
    <div>
      <label htmlFor={id} className="text-sm font-medium">{label}</label>
      <input
        id={id}
        aria-label={label}
        value={value}
        onChange={(e) => set(e.target.value)}
        className={inputCls}
      />
      {extra}
    </div>
  );

  return (
    <section aria-label="Restaurant profile and settings" className="mt-12">
      <h2 className="font-serif-display text-2xl font-bold text-[var(--brand-ink)]">Restaurant profile &amp; settings</h2>
      <p className="mt-1 max-w-3xl text-sm text-[var(--dim)]">
        Your unique link: <strong className="text-[var(--brand-ink)]">eivhai.com/{data.profile.slug}</strong>
        {" "}(table QR: eivhai.com/{data.profile.slug}?table=T107 pattern).
        Plan: {planLabel(data.tenant.plan)} · {statusLabel(data.tenant.status)} · up to {data.tenant.maxTables} tables.
        Billing is prepaid: {billingLabel(data.tenant.billing, (_bn, en) => en)} — next payment ({money(data.tenant.planPrice)}) due before {dateLabel(data.tenant.billing.payBeforeAt)} (before the next cycle starts).
      </p>
      <p className="mt-2 max-w-3xl rounded-lg border border-dashed border-[var(--brand-line)] bg-white px-4 py-3 text-sm text-[var(--dim)]">
        Login policy: customers never log in (QR scan opens the menu directly) and the kitchen
        display opens without a PIN for the kitchen tablet — keep the kitchen display link on
        staff devices only. Only the manager PIN protects this dashboard, menu, billing
        settlement, settings and PortPos config.
      </p>
      <form
        className="mt-4 grid max-w-3xl gap-4 rounded-xl border border-[var(--brand-line)] bg-white p-4 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) { setError("Restaurant name cannot be empty."); return; }
          setError("");
          save.mutate();
        }}
      >
        <div>
          <label htmlFor="set-name" className="text-sm font-medium">Restaurant name</label>
          <input id="set-name" aria-label="Restaurant name" {...FIELDS.updateSettings.restaurantName} value={name} onChange={(e) => setName(e.target.value)} className={inputCls} />
        </div>
        {field("Tagline", "set-tagline", tagline, setTagline)}
        {field("Owner name", "set-owner", ownerName, setOwnerName)}
        {field("Phone", "set-phone", phone, setPhone)}
        {field("Address", "set-address", address, setAddress)}
        {field("Area", "set-area", area, setArea)}
        {field("City", "set-city", city, setCity)}
        {field("Opening hours", "set-hours", openingHours, setOpeningHours)}
        {field("Facebook page link", "set-fb", facebookUrl, setFacebookUrl)}
        <div>
          <label htmlFor="set-tables" className="text-sm font-medium">
            Number of tables (plan max {data.tenant.maxTables})
          </label>
          <input
            id="set-tables"
            aria-label="Number of tables"
            {...FIELDS.updateSettings.tableCount}
            value={tableCount}
            onChange={(e) => setTableCount(e.target.value)}
            className={inputCls}
          />
        </div>

        <div className="rounded-lg bg-[var(--brand-soft)] p-3 sm:col-span-2">
          <p className="text-sm font-semibold text-[var(--brand-ink)]">Logo</p>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            {logoPreview
              ? <img src={logoPreview} alt="New logo preview" className="h-14 w-14 rounded-full object-cover" />
              : <LogoMark name={name || data.profile.name} logoUrl={data.profile.logoUrl} size={56} />}
            <div>
              <label htmlFor="set-logo" className="text-sm font-medium">Upload logo image</label>
              <input
                id="set-logo"
                aria-label="Upload logo image"
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={(e) => void onLogoPick(e.target.files?.[0] ?? null)}
                className="mt-1 block text-sm"
              />
              <p className="mt-1 text-xs text-[var(--dim)]">
                PNG/JPG/WEBP. We suggest matching theme colours from your logo below.
                No logo? Your initials show in the brand colour.
              </p>
            </div>
            <button
              type="button"
              disabled={!logoFile || uploadLogo.isPending}
              onClick={() => uploadLogo.mutate()}
              className="rounded-lg bg-[var(--brand)] px-4 py-2.5 font-semibold text-[var(--on-accent)] disabled:opacity-50"
            >
              {uploadLogo.isPending ? "Uploading…" : "Upload logo"}
            </button>
          </div>
        </div>

        <div className="rounded-lg bg-[var(--brand-soft)] p-3 sm:col-span-2">
          <p className="text-sm font-semibold text-[var(--brand-ink)]">Opening hours (public profile)</p>
          <p className="mt-0.5 text-xs text-[var(--dim)]">
            Customers see these hours with a live Open now / Closed badge on eivhai.com/{data.profile.slug}.
            Close time after midnight (e.g. 02:00) is supported.
          </p>
          <div className="mt-3 space-y-2">
            {DAY_LABELS.map(([key, label]) => {
              const h = hours[key] ?? { open: "10:00", close: "23:00", closed: false };
              const update = (patch: Partial<typeof h>) =>
                setHours((prev) => ({ ...prev, [key]: { ...h, ...patch } }));
              return (
                <div key={key} className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="w-24 font-medium">{label}</span>
                  <input
                    aria-label={`${label} opening time`}
                    type="time"
                    value={h.open}
                    disabled={h.closed}
                    onChange={(e) => update({ open: e.target.value })}
                    className="rounded-lg border border-[var(--brand-line)] bg-white px-2.5 py-2 disabled:opacity-40"
                  />
                  <span aria-hidden>–</span>
                  <input
                    aria-label={`${label} closing time`}
                    type="time"
                    value={h.close}
                    disabled={h.closed}
                    onChange={(e) => update({ close: e.target.value })}
                    className="rounded-lg border border-[var(--brand-line)] bg-white px-2.5 py-2 disabled:opacity-40"
                  />
                  <label className="flex items-center gap-1.5 font-medium">
                    <input
                      type="checkbox"
                      aria-label={`${label} closed`}
                      checked={h.closed}
                      onChange={(e) => update({ closed: e.target.checked })}
                      className="h-4 w-4 accent-[var(--brand)]"
                    />
                    Closed
                  </label>
                </div>
              );
            })}
          </div>
          <label htmlFor="set-special-closed" className="mt-3 block text-sm font-medium">
            Special closed days / holidays (one date per line, YYYY-MM-DD)
          </label>
          <textarea
            id="set-special-closed"
            aria-label="Special closed days"
            value={specialClosed}
            onChange={(e) => setSpecialClosed(e.target.value)}
            rows={2}
            placeholder={"2026-12-25\n2027-01-01"}
            className="mt-1 w-full rounded-lg border border-[var(--brand-line)] bg-white px-3 py-2.5"
          />
          <label htmlFor="set-booking-blocked" className="mt-3 block text-sm font-medium">
            Blocked booking slots/days (one per line: YYYY-MM-DD or YYYY-MM-DD HH:MM)
          </label>
          <textarea
            id="set-booking-blocked"
            aria-label="Blocked booking slots"
            value={bookingBlocked}
            onChange={(e) => setBookingBlocked(e.target.value)}
            rows={2}
            placeholder={"2026-12-31\n2027-01-01 19:00"}
            className="mt-1 w-full rounded-lg border border-[var(--brand-line)] bg-white px-3 py-2.5"
          />
          <label className="mt-2 flex items-center gap-2 text-sm font-medium">
            <input
              type="checkbox"
              checked={allowPreorder}
              onChange={(e) => setAllowPreorder(e.target.checked)}
              className="h-4 w-4 accent-[var(--brand)]"
            />
            Allow parcel pre-order while closed (for opening time)
          </label>
          <label className="mt-2 flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" checked={gamesEnabled} onChange={(e) => setGamesEnabled(e.target.checked)} className="h-4 w-4 accent-[var(--brand)]" />
            Waiting games on customer screen
          </label>
          <label className="mt-2 flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" checked={readingEnabled} onChange={(e) => setReadingEnabled(e.target.checked)} className="h-4 w-4 accent-[var(--brand)]" />
            Reading corner (ebook shelf) on customer screen
          </label>
          <label className="mt-2 flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" checked={reviewsEnabled} onChange={(e) => setReviewsEnabled(e.target.checked)} className="h-4 w-4 accent-[var(--brand)]" />
            Customer review / feedback (private to manager)
          </label>
          <div className="mt-3">
            <label htmlFor="set-receipt-width" className="text-sm font-medium">Thermal printer receipt size</label>
            <select id="set-receipt-width" aria-label="Thermal receipt width" value={receiptWidth}
              onChange={(e) => setReceiptWidth(Number(e.target.value) as 58 | 76 | 80 | 110 | 210)}
              className="mt-1 min-h-11 w-full rounded-lg border border-[var(--brand-line)] bg-white px-3">
              <option value={58}>58mm (small thermal)</option>
              <option value={76}>76mm (thermal)</option>
              <option value={80}>80mm (standard thermal)</option>
              <option value={110}>110mm (wide thermal)</option>
              <option value={210}>A4 (210mm fallback)</option>
            </select>
            <label htmlFor="set-receipt-font" className="mt-2 block text-sm font-medium">Receipt font size</label>
            <select id="set-receipt-font" aria-label="Receipt font size" value={receiptFont}
              onChange={(e) => setReceiptFont(e.target.value as "small" | "normal" | "large")}
              className="mt-1 min-h-11 w-full rounded-lg border border-[var(--brand-line)] bg-white px-3">
              <option value="small">Small (dense)</option>
              <option value="normal">Normal</option>
              <option value="large">Large (easy read)</option>
            </select>
            <button type="button" onClick={() => onReceipt({
              id: 0, invoiceNo: "TEST-PRINT", tableNo: 1,
              items: [{ name: "Test item", price: 100, qty: 1, modifierLabel: "" }],
              subtotal: 100, vatRate: 5, vatAmount: 5, serviceRate: 0, serviceAmount: 0,
              discountPct: 0, discountAmount: 0, couponCode: "", total: 105, method: "Cash",
              tendered: 105, changeAmount: 0, createdAt: new Date().toISOString(),
              provider: "manual", providerTxnId: "", feeAmount: 0, netAmount: 105,
              orderCodes: ["T01-TEST"], tipAmount: 0, charityAmount: 0,
            })}
              className="mt-2 min-h-11 rounded-lg border border-[var(--brand)] bg-white px-4 font-semibold text-[var(--brand-ink)]">
              Test print ({receiptWidth === 210 ? "A4" : `${receiptWidth}mm`})
            </button>
            <div className="mt-3 rounded-lg bg-[var(--brand-soft)] p-3">
              <p className="text-sm font-semibold text-[var(--brand-ink)]">আপনার printer-এর size তালিকায় নেই?</p>
              <div className="mt-2 grid gap-2 sm:grid-cols-3">
                <input aria-label="Requested paper size in mm" {...FIELDS.requestPrinterSize.sizeMm}
                  value={printerReq.sizeMm} onChange={(e) => setPrinterReq({ ...printerReq, sizeMm: e.target.value })}
                  placeholder="Size (mm)" className="min-h-11 rounded-lg border border-[var(--brand-line)] bg-white px-3" />
                <input aria-label="Printer model" {...FIELDS.requestPrinterSize.printerModel}
                  value={printerReq.model} onChange={(e) => setPrinterReq({ ...printerReq, model: e.target.value })}
                  placeholder="Printer model" className="min-h-11 rounded-lg border border-[var(--brand-line)] bg-white px-3" />
                <input aria-label="Printer request note" {...FIELDS.requestPrinterSize.note}
                  value={printerReq.note} onChange={(e) => setPrinterReq({ ...printerReq, note: e.target.value })}
                  placeholder="Note" className="min-h-11 rounded-lg border border-[var(--brand-line)] bg-white px-3" />
              </div>
              <button type="button" disabled={requestSize.isPending || !(Number(printerReq.sizeMm) > 0)}
                onClick={() => requestSize.mutate()}
                className="mt-2 min-h-11 rounded-lg bg-[var(--brand)] px-4 font-semibold text-[var(--on-accent)] disabled:opacity-50">
                Request new size
              </button>
            </div>
          </div>
          <label className="mt-2 flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" checked={charityEnabled} onChange={(e) => setCharityEnabled(e.target.checked)} className="h-4 w-4 accent-[var(--brand)]" />
            Charity fund অনুদান option (bill-এ, সম্পূর্ণ ঐচ্ছিক)
          </label>
          {charityEnabled && (
            <div className="mt-2 grid gap-2">
              <input aria-label="Charity fund name" {...FIELDS.updateSettings.charityFundName} value={charityFundName}
                onChange={(e) => setCharityFundName(e.target.value)}
                placeholder="Fund-এর নাম (যেমন মানবিক ফান্ড)"
                className="min-h-11 rounded-lg border border-[var(--brand-line)] bg-white px-3" />
              <input aria-label="Charity fund message" {...FIELDS.updateSettings.charityMessage} value={charityMessage}
                onChange={(e) => setCharityMessage(e.target.value)}
                placeholder="Customer-কে দেখানো বার্তা"
                className="min-h-11 rounded-lg border border-[var(--brand-line)] bg-white px-3" />
            </div>
          )}
          {data.profile.referralCode && (
            <p className="mt-3 rounded-lg bg-[var(--brand-soft)] px-3 py-2 text-sm text-[var(--brand-ink)]">
              Your referral code: <strong>{data.profile.referralCode}</strong> — another restaurant
              joining with this code earns you 1 free month.
            </p>
          )}
        </div>

        <div className="sm:col-span-2">
          <p className="text-base font-bold text-[var(--brand-ink)]">Brand colour theme (one colour, all shades)</p>
          <p className="mt-0.5 text-sm text-[var(--dim)]">
            রঙ বাছলেই এই স্ক্রিনে সঙ্গে সঙ্গে দেখাবে। পছন্দ হলে নিচের বাটনে চাপুন — customer, chef,
            manager, bill আর QR card সব জায়গায় সেট হয়ে যাবে।
          </p>
          <div className="mt-2">
            <ThemePicker color={color} suggestions={suggestions}
              onChange={(c) => { setColor(c); applyBrandColor(c); }} />
          </div>
          <button type="button" disabled={saveTheme.isPending}
            onClick={() => saveTheme.mutate()}
            className="mt-3 min-h-12 w-full rounded-xl bg-[var(--brand)] px-5 text-base font-bold text-[var(--on-accent)] disabled:opacity-50 sm:w-auto">
            {saveTheme.isPending ? "থিম সেট হচ্ছে…" : "✓ এই থিম সেট করুন (Save theme)"}
          </button>
          {color.toLowerCase() !== data.profile.baseColor.toLowerCase() && (
            <p className="mt-2 text-sm font-semibold text-[var(--brand-ink)]">
              নতুন রঙ {color} বেছে নেওয়া হয়েছে — সবার জন্য চালু করতে উপরের বাটনে চাপুন।
            </p>
          )}
        </div>

        <div>
          <label htmlFor="set-url" className="text-sm font-medium">Public ordering link (for table QR codes)</label>
          <input id="set-url" aria-label="Public ordering link" {...FIELDS.updateSettings.orderBaseUrl} value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} className={inputCls} placeholder="https://eivhai.com" />
          <p className="mt-1 text-xs text-[var(--dim)]">
            QR print করার আগে নিজের production domain বসান (যেমন https://eivhai.com — restaurant লিংক হবে eivhai.com/your-restaurant?table=T107 ধরনের) — প্রতিটা টেবিলের QR-এ
            restaurant, টেবিল নম্বর আর গোপন table code থাকবে। খালি রাখলে QR এই পেজের ঠিকানায় যাবে (demo-র জন্য)।
          </p>
        </div>
        <div>
          <label htmlFor="set-vat" className="text-sm font-medium">VAT rate %</label>
          <input id="set-vat" aria-label="VAT rate percent" {...FIELDS.updateSettings.vatRate} value={vat} onChange={(e) => setVat(e.target.value)} className={inputCls} />
        </div>
        <div>
          <label htmlFor="set-service" className="text-sm font-medium">Service charge %</label>
          <input id="set-service" aria-label="Service charge percent" {...FIELDS.updateSettings.serviceRate} value={service} onChange={(e) => setService(e.target.value)} className={inputCls} />
        </div>
        <div>
          <label htmlFor="set-parcel-fee" className="text-sm font-medium">Parcel / packaging fee (৳)</label>
          <input id="set-parcel-fee" aria-label="Parcel packaging fee in taka" {...FIELDS.updateSettings.parcelFee} value={parcelFee} onChange={(e) => setParcelFee(e.target.value)} className={inputCls} />
        </div>
        <div>
          <label htmlFor="set-wifi-ssid" className="text-sm font-medium">Customer free Wi-Fi নাম (SSID)</label>
          <input id="set-wifi-ssid" aria-label="Customer Wi-Fi name" {...FIELDS.updateSettings.wifiSsid} value={wifiSsid} onChange={(e) => setWifiSsid(e.target.value)} className={inputCls} placeholder="e.g. Cafe Agrabad WiFi" />
          <p className="mt-1 text-xs text-[var(--dim)]">টেবিল QR কার্ডে ও customer মেনুতে শুধু Wi-Fi-র নাম দেখাবে (password লাগবে না)। Restaurant-এ customer-দের জন্য free Wi-Fi রাখা ভালো; নেট চলে গেলে কাজ ডিভাইসে সেভ থেকে পরে sync হবে।</p>
        </div>

        <div>
          <label htmlFor="set-mpin" className="text-sm font-medium">New manager PIN (blank = keep)</label>
          <input id="set-mpin" aria-label="New manager PIN" {...FIELDS.updateSettings.managerPin} value={managerPin} onChange={(e) => setManagerPin(e.target.value)} className={inputCls} placeholder="••••" />
        </div>
        <p className="text-sm text-[var(--dim)] sm:col-span-2">
          শুধু manager-এর login লাগে — customer আর chef/kitchen screen-এ কোনো PIN লাগে না।
        </p>
        {error && <p role="alert" className="text-sm font-medium text-[var(--brand-ink)] sm:col-span-2">{error}</p>}
        <button type="submit" disabled={save.isPending} className="rounded-lg bg-[var(--brand)] py-3 font-semibold text-[var(--on-accent)] disabled:opacity-50 sm:col-span-2">
          {save.isPending ? "Saving…" : "Save profile & settings"}
        </button>
      </form>

      <PortPosPanel restaurantId={restaurantId} pin={pin} data={data} onNotice={onNotice} />
      <DemoReset restaurantId={restaurantId} pin={pin} onNotice={onNotice} />
    </section>
  );
}

function PortPosPanel({
  restaurantId, pin, data, onNotice,
}: {
  restaurantId: number;
  pin: string;
  data: ManagerState;
  onNotice: (s: string) => void;
}) {
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<"sandbox" | "live">(data.portpos.mode);
  const [merchantKey, setMerchantKey] = useState("");
  const [appKey, setAppKey] = useState("");
  const [cardFee, setCardFee] = useState(String(data.portpos.cardFeeRate));
  const [mfsFee, setMfsFee] = useState(String(data.portpos.mfsFeeRate));
  const [fixedFee, setFixedFee] = useState(String(data.portpos.fixedFee));
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: (clearKeys: boolean) => api.updatePortPosSettings({
      restaurantId, pin, mode,
      merchantKey: merchantKey.trim(),
      appKey: appKey.trim(),
      clearKeys,
      cardFeeRate: Number(cardFee) || 0,
      mfsFeeRate: Number(mfsFee) || 0,
      fixedFee: Number(fixedFee) || 0,
    }),
    onSuccess: (r) => {
      setMerchantKey(""); setAppKey(""); setError("");
      onNotice(
        r.status === "live"
          ? "PortPos saved in Live mode — keys are stored server-side only. Live checkout runs from the production backend."
          : "PortPos saved in Sandbox mode — customers can test the full online payment flow; no real money moves.",
      );
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Could not save PortPos settings."),
    onSettled: () => queryClient.invalidateQueries(),
  });
  const inputCls = "w-full rounded-lg border border-[var(--brand-line)] bg-white px-3 py-2.5";
  const statusText = data.portpos.status === "live"
    ? "Live"
    : data.portpos.status === "sandbox" ? "Sandbox (simulation)" : "Not connected";
  return (
    <div className="mt-6 max-w-3xl rounded-xl border border-[var(--brand-line)] bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-serif-display text-lg font-bold text-[var(--brand-ink)]">PortPos online payment</h3>
        <span className="rounded-full bg-[var(--brand-soft)] px-3 py-1 text-xs font-bold text-[var(--brand-ink)]">
          Status: {statusText}
        </span>
      </div>
      <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">
        PortPos (formerly PortWallet, by Portonics) is a Bangladesh Bank licensed payment
        gateway, PCI DSS Level 1. No setup or monthly fee — card {data.portpos.cardFeeRate}% + ৳{data.portpos.fixedFee},
        bKash/Nagad/net banking {data.portpos.mfsFeeRate}% + ৳{data.portpos.fixedFee} per transaction.
        {!data.tenant.features.portpos && (
          <> Online payment needs the Standard or Premium plan — this restaurant is on {planLabel(data.tenant.plan)}.</>
        )}
      </p>
      <div className="mt-3 flex rounded-full border border-[var(--brand-line)] bg-white p-1" role="group" aria-label="PortPos mode">
        {(["sandbox", "live"] as const).map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={mode === m}
            onClick={() => setMode(m)}
            className={`flex-1 rounded-full py-2 text-sm font-semibold capitalize ${mode === m ? "bg-[var(--brand)] text-[var(--on-accent)]" : "text-[var(--dim)]"}`}
          >
            {m === "sandbox" ? "Sandbox (test)" : "Live"}
          </button>
        ))}
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="pp-merchant" className="text-sm font-medium">
            Merchant key {data.portpos.hasMerchantKey ? `(saved: ${data.portpos.merchantKeyMasked})` : "(not set)"}
          </label>
          <input
            id="pp-merchant"
            aria-label="PortPos merchant key"
            {...FIELDS.updatePortPosSettings.merchantKey}
            type="password"
            value={merchantKey}
            onChange={(e) => setMerchantKey(e.target.value)}
            placeholder={data.portpos.hasMerchantKey ? "Blank = keep saved key" : "Paste merchant key"}
            className={inputCls}
          />
        </div>
        <div>
          <label htmlFor="pp-app" className="text-sm font-medium">
            App key {data.portpos.hasAppKey ? `(saved: ${data.portpos.appKeyMasked})` : "(not set)"}
          </label>
          <input
            id="pp-app"
            aria-label="PortPos app key"
            {...FIELDS.updatePortPosSettings.appKey}
            type="password"
            value={appKey}
            onChange={(e) => setAppKey(e.target.value)}
            placeholder={data.portpos.hasAppKey ? "Blank = keep saved key" : "Paste app key"}
            className={inputCls}
          />
        </div>
        <div>
          <label htmlFor="pp-card-fee" className="text-sm font-medium">Card fee %</label>
          <input id="pp-card-fee" aria-label="PortPos card fee percent" {...FIELDS.updatePortPosSettings.cardFeeRate} value={cardFee} onChange={(e) => setCardFee(e.target.value)} className={inputCls} />
        </div>
        <div>
          <label htmlFor="pp-mfs-fee" className="text-sm font-medium">bKash/Nagad/net banking fee %</label>
          <input id="pp-mfs-fee" aria-label="PortPos MFS fee percent" {...FIELDS.updatePortPosSettings.mfsFeeRate} value={mfsFee} onChange={(e) => setMfsFee(e.target.value)} className={inputCls} />
        </div>
        <div>
          <label htmlFor="pp-fixed-fee" className="text-sm font-medium">Fixed fee per transaction (৳)</label>
          <input id="pp-fixed-fee" aria-label="PortPos fixed fee in taka" {...FIELDS.updatePortPosSettings.fixedFee} value={fixedFee} onChange={(e) => setFixedFee(e.target.value)} className={inputCls} />
        </div>
      </div>
      <p className="mt-2 text-xs text-[var(--dim)]">
        Keys are stored on the server only, shown masked, and never sent to the customer app.
        In production they belong in backend environment variables.
      </p>
      {error && <p role="alert" className="mt-2 text-sm font-medium text-[var(--brand-ink)]">{error}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={save.isPending}
          onClick={() => save.mutate(false)}
          className="rounded-lg bg-[var(--brand)] px-5 py-2.5 font-semibold text-[var(--on-accent)] disabled:opacity-50"
        >
          {save.isPending ? "Saving…" : "Save PortPos settings"}
        </button>
        {(data.portpos.hasMerchantKey || data.portpos.hasAppKey) && (
          <button
            type="button"
            disabled={save.isPending}
            onClick={() => save.mutate(true)}
            className="rounded-lg border border-[var(--brand-line)] px-4 py-2.5 font-medium disabled:opacity-50"
          >
            Remove saved keys
          </button>
        )}
      </div>
      <div className="mt-4 rounded-lg bg-[var(--brand-soft)] p-3 text-sm leading-relaxed text-[var(--brand-ink)]">
        <p className="font-semibold">Go-live checklist</p>
        <ol className="mt-1 list-decimal space-y-0.5 pl-5">
          <li>Open a PortPos merchant account for the restaurant (trade licence, eTIN/eBIN, owner NID, DBID may be asked).</li>
          <li>Copy the merchant key and app key from the PortPos merchant panel.</li>
          <li>Paste the keys above (production: backend env vars), keep Sandbox on and test a full payment.</li>
          <li>Switch to Live — customers then pay on PortPos's hosted checkout and bills are marked paid only after server-side callback verification.</li>
        </ol>
      </div>
    </div>
  );
}

function DemoReset({
  restaurantId, pin, onNotice,
}: {
  restaurantId: number;
  pin: string;
  onNotice: (s: string) => void;
}) {
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const reset = useMutation({
    mutationFn: () => api.resetDemoData({ restaurantId, pin }),
    onSuccess: () => { setConfirming(false); onNotice("Demo data reset for this restaurant — fresh menu, sample orders, bills, payment attempts and game scores."); },
    onError: (e) => onNotice(e instanceof Error ? e.message : "Could not reset demo data."),
    onSettled: () => queryClient.invalidateQueries(),
  });
  return (
    <div className="mt-4 max-w-3xl rounded-xl border border-dashed border-[var(--brand-line)] bg-white p-4">
      <h3 className="font-semibold text-[var(--brand-ink)]">Demo data</h3>
      <p className="mt-1 text-sm text-[var(--dim)]">
        This workspace ships with demo data (menu, sample orders, invoices, game scores) stored in the
        backend database for this restaurant only. Resetting wipes its orders, bills, waiter calls,
        payment attempts and scores, then reseeds the demo set.
      </p>
      {confirming ? (
        <div className="mt-3 flex gap-2">
          <button type="button" disabled={reset.isPending} onClick={() => reset.mutate()} className="rounded-lg bg-[var(--brand)] px-4 py-2.5 font-semibold text-[var(--on-accent)] disabled:opacity-50">
            {reset.isPending ? "Resetting…" : "Yes, reset demo data"}
          </button>
          <button type="button" onClick={() => setConfirming(false)} className="rounded-lg border border-[var(--brand-line)] px-4 py-2.5 font-medium">Cancel</button>
        </div>
      ) : (
        <button type="button" onClick={() => setConfirming(true)} className="mt-3 rounded-lg border border-[var(--brand)] px-4 py-2.5 font-semibold text-[var(--brand-ink)]">
          Reset demo data
        </button>
      )}
    </div>
  );
}


/* Optional hardware bundle from Ei Bhai: tablet + thermal printer + QR
   stands, one-time price, ordered together with the subscription.
   Software runs on the restaurant's own phone/tablet too — hardware is
   an add-on, never required. Prices are owner-set in super admin. */
function HardwareSection({
  restaurantId = 0, restaurantName = "", ownerName = "", phone = "",
}: {
  restaurantId?: number; restaurantName?: string; ownerName?: string; phone?: string;
}) {
  const { lang, t } = useLang();
  const queryClient = useQueryClient();
  const catalog = useQuery({
    queryKey: ["hardware-catalog"],
    queryFn: () => api.getHardwareCatalog({}),
  });
  const [qty, setQty] = useState<Record<string, number>>({});
  const [form, setForm] = useState({
    customerName: ownerName, restaurantName, phone, deliveryAddress: "", note: "",
  });
  const [msg, setMsg] = useState("");
  const items = catalog.data?.items ?? [];
  const chosen = items.filter((i) => (qty[i.itemKey] ?? 0) > 0);
  const total = chosen.reduce((sum, i) => sum + i.price * (qty[i.itemKey] ?? 0), 0);
  const submit = useMutation({
    mutationFn: () => api.submitHardwareOrder({
      restaurantId,
      customerName: form.customerName.trim(),
      restaurantName: form.restaurantName.trim(),
      phone: form.phone.trim(),
      items: chosen.map((i) => ({ itemKey: i.itemKey, qty: qty[i.itemKey] ?? 0 })),
      deliveryAddress: form.deliveryAddress.trim(),
      note: form.note.trim(),
    }),
    onSuccess: (r) => {
      setMsg(r.message);
      setQty({});
      void queryClient.invalidateQueries();
    },
    onError: (e) => setMsg(e instanceof Error ? e.message : t("Order করা যায়নি।", "Could not place the hardware order.")),
  });
  const inputCls = "w-full rounded-lg border border-[var(--brand-line)] bg-white px-3 py-2.5";
  const trySubmit = () => {
    if (chosen.length === 0) { setMsg(t("আগে hardware বেছে নিন (পরিমাণ দিন)।", "Choose at least one hardware item first.")); return; }
    if (!form.customerName.trim() || !form.restaurantName.trim()) { setMsg(t("আপনার নাম ও restaurant-এর নাম দিন।", "Give your name and restaurant name.")); return; }
    if (form.phone.trim().length < 6) { setMsg(t("সঠিক ফোন নম্বর দিন।", "Give a valid phone number.")); return; }
    if (form.deliveryAddress.trim().length < 3) { setMsg(t("Delivery ঠিকানা দিন।", "Give the delivery address.")); return; }
    submit.mutate();
  };
  return (
    <section id="hardware" aria-label="Optional hardware bundle" className="mx-auto mt-14 max-w-5xl scroll-mt-24">
      <h2 className="font-serif-display text-center text-3xl font-bold text-[var(--brand-ink)]">
        {t("Hardware bundle (optional add-on)", "Hardware bundle (optional add-on)")}
      </h2>
      <p className="mx-auto mt-2 max-w-3xl text-center text-sm leading-relaxed text-[var(--dim)]">
        {t("Subscription-এর সাথেই tablet, thermal printer আর QR stand card একসাথে কিনতে পারবেন — একবারের দাম, মাসিক নয়। Hardware বাধ্যতামূলক নয়: নিজের মোবাইল/tablet দিয়েও পুরো software চলবে।",
           "Buy a tablet, thermal printer and QR stand cards together with your subscription — one-time price, not monthly. Hardware is optional: the full software also runs on your own phone/tablet.")}
      </p>
      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((i) => (
          <article key={i.itemKey} className="rounded-2xl border border-[var(--brand-line)] bg-white p-5">
            <h3 className="font-serif-display text-lg font-bold text-[var(--brand-ink)]">
              {lang === "bn" ? i.nameBn : i.nameEn}
            </h3>
            <p className="mt-1 text-sm text-[var(--dim)]">{lang === "bn" ? i.descBn : i.descEn}</p>
            <p className="mt-3 text-xl font-bold text-[var(--brand-ink)]">
              {i.price > 0 ? money(i.price) : t("দাম জানতে order করুন", "Order to get the price")}
              {i.price > 0 && <span className="text-sm font-medium text-[var(--dim)]"> · {t("একবার", "one-time")}</span>}
            </p>
            <div className="mt-3 flex items-center gap-2">
              <button type="button" aria-label={`${t("কমান", "Decrease")} ${lang === "bn" ? i.nameBn : i.nameEn}`}
                onClick={() => setQty((q) => ({ ...q, [i.itemKey]: Math.max(0, (q[i.itemKey] ?? 0) - 1) }))}
                className="flex min-h-11 min-w-11 items-center justify-center rounded-full border border-[var(--brand-line)] font-bold">
                <Minus size={16} aria-hidden />
              </button>
              <span aria-label={`${t("পরিমাণ", "Quantity")} ${lang === "bn" ? i.nameBn : i.nameEn}`} className="min-w-8 text-center font-bold">
                {qty[i.itemKey] ?? 0}
              </span>
              <button type="button" aria-label={`${t("বাড়ান", "Increase")} ${lang === "bn" ? i.nameBn : i.nameEn}`}
                onClick={() => setQty((q) => ({ ...q, [i.itemKey]: Math.min(200, (q[i.itemKey] ?? 0) + 1) }))}
                className="flex min-h-11 min-w-11 items-center justify-center rounded-full bg-[var(--brand)] font-bold text-[var(--on-accent)]">
                <Plus size={16} aria-hidden />
              </button>
            </div>
          </article>
        ))}
      </div>
      {catalog.isPending && <p className="mt-4 text-center text-sm text-[var(--dim)]">{t("Hardware তালিকা লোড হচ্ছে…", "Loading hardware list…")}</p>}
      <form className="mx-auto mt-6 max-w-3xl rounded-2xl border border-[var(--brand-line)] bg-white p-5"
        onSubmit={(e) => { e.preventDefault(); trySubmit(); }}>
        <h3 className="font-serif-display text-xl font-bold text-[var(--brand-ink)]">
          {t("Hardware order / request", "Hardware order / request")}
        </h3>
        {chosen.length > 0 && (
          <p className="mt-2 text-sm font-semibold text-[var(--brand-ink)]">
            {chosen.map((i) => `${lang === "bn" ? i.nameBn : i.nameEn} × ${qty[i.itemKey]}`).join(" · ")}
            {total > 0 ? ` — ${t("মোট", "Total")} ${money(total)}` : ` — ${t("দাম ফোনে জানানো হবে", "price will be confirmed by phone")}`}
          </p>
        )}
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {([
            ["customerName", t("আপনার নাম *", "Your name *"), t("নাম", "Name")],
            ["restaurantName", t("Restaurant-এর নাম *", "Restaurant name *"), t("Restaurant", "Restaurant")],
            ["phone", t("ফোন নম্বর *", "Phone *"), "01XXXXXXXXX"],
            ["deliveryAddress", t("Delivery ঠিকানা *", "Delivery address *"), t("রোড, এলাকা, শহর", "Road, area, city")],
          ] as const).map(([key, label, ph]) => (
            <div key={key}>
              <label htmlFor={`hw-${key}-${restaurantId}`} className="text-sm font-medium">{label}</label>
              <input id={`hw-${key}-${restaurantId}`} aria-label={label} {...FIELDS.submitHardwareOrder[key]} value={form[key]}
                onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
                placeholder={ph} className={inputCls} />
            </div>
          ))}
          <div className="sm:col-span-2">
            <label htmlFor={`hw-note-${restaurantId}`} className="text-sm font-medium">{t("Note (optional)", "Note (optional)")}</label>
            <input id={`hw-note-${restaurantId}`} aria-label={t("Hardware order note", "Hardware order note")} {...FIELDS.submitHardwareOrder.note}
              value={form.note} onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))}
              placeholder={t("যেমন: subscription-এর সাথে একসাথে চাই", "e.g. together with my subscription")} className={inputCls} />
          </div>
        </div>
        {msg && <p role="status" className="mt-3 rounded-lg bg-[var(--brand-soft)] px-4 py-3 text-sm font-medium text-[var(--brand-ink)]">{msg}</p>}
        <button type="submit" disabled={submit.isPending}
          className="mt-4 min-h-12 w-full rounded-xl bg-[var(--brand)] px-4 font-bold text-[var(--on-accent)] disabled:opacity-50">
          {submit.isPending ? t("পাঠানো হচ্ছে…", "Sending…") : t("Hardware order পাঠান", "Send hardware order")}
        </button>
        <p className="mt-2 text-center text-xs text-[var(--dim)]">
          {t("Order পেলে এই ভাই ফোনে confirm করবে। নেট না থাকলে order এই ডিভাইসে সেভ থেকে পরে sync হবে।",
             "Ei Bhai will call to confirm. Without internet the order saves on this device and syncs later.")}
        </p>
      </form>
    </section>
  );
}

function HardwareAdminPanel({ pin, onNotice }: { pin: string; onNotice: (s: string) => void }) {
  const { t } = useLang();
  const queryClient = useQueryClient();
  const state = useQuery({
    queryKey: ["hardware-admin", pin],
    queryFn: () => api.getHardwareAdmin({ pin }),
    refetchInterval: 15000,
  });
  const [prices, setPrices] = useState<Record<number, string>>({});
  const saveItem = useMutation({
    mutationFn: (args: { id: number; price: number; active: boolean }) =>
      api.updateHardwareItem({ pin, ...args }),
    onSuccess: () => onNotice("Hardware price saved."),
    onError: (e) => onNotice(e instanceof Error ? e.message : "Could not save hardware price."),
    onSettled: () => queryClient.invalidateQueries(),
  });
  const setStatus = useMutation({
    mutationFn: (args: { id: number; status: "pending" | "confirmed" | "delivered" | "cancelled" }) =>
      api.updateHardwareOrderStatus({ pin, ...args }),
    onSuccess: () => onNotice("Hardware order status updated."),
    onError: (e) => onNotice(e instanceof Error ? e.message : "Could not update hardware order."),
    onSettled: () => queryClient.invalidateQueries(),
  });
  const data = state.data;
  const statusLabelHw = (st: string) => st === "pending" ? t("Pending — নতুন", "Pending — new")
    : st === "confirmed" ? t("Confirmed", "Confirmed")
    : st === "delivered" ? t("Delivered ✓", "Delivered ✓") : t("Cancelled", "Cancelled");
  return (
    <section aria-label="Hardware bundle admin" className="mt-8 rounded-xl border border-[var(--brand-line)] bg-white p-5">
      <h3 className="font-serif-display text-xl font-bold text-[var(--brand-ink)]">
        {t("Hardware bundle — দাম ও order inbox", "Hardware bundle — prices & order inbox")}
      </h3>
      <p className="mt-1 text-sm text-[var(--dim)]">
        {t("একবারের দাম এখানে বসান (০ = landing-এ “দাম জানতে order করুন”)। Restaurant-এর hardware order এখানে আসবে।",
           "Set one-time prices here (0 = landing shows “order to get the price”). Restaurant hardware orders land here.")}
      </p>
      {!data ? (
        <p className="mt-3 text-sm text-[var(--dim)]">{t("লোড হচ্ছে…", "Loading…")}</p>
      ) : (<>
        <ul className="mt-4 space-y-2">
          {data.items.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--brand-line)] p-3 text-sm">
              <span className="min-w-0 flex-1 font-semibold text-[var(--brand-ink)]">{i.nameBn}</span>
              <label className="flex items-center gap-1">
                ৳
                <input aria-label={`Price for ${i.nameEn}`} inputMode="numeric" {...FIELDS.updateHardwareItem.price}
                  value={prices[i.id] ?? String(i.price)}
                  onChange={(e) => setPrices((p) => ({ ...p, [i.id]: e.target.value }))}
                  className="min-h-11 w-28 rounded-lg border border-[var(--brand-line)] px-2" />
              </label>
              <label className="flex min-h-11 items-center gap-1.5 font-medium">
                <input type="checkbox" aria-label={`Active ${i.nameEn}`} checked={i.active}
                  onChange={(e) => saveItem.mutate({ id: i.id, price: Number(prices[i.id] ?? i.price) || 0, active: e.target.checked })} />
                {t("চালু", "Active")}
              </label>
              <button type="button" disabled={saveItem.isPending}
                onClick={() => saveItem.mutate({ id: i.id, price: Number(prices[i.id] ?? i.price) || 0, active: i.active })}
                className="min-h-11 rounded-lg bg-[var(--brand)] px-4 font-bold text-[var(--on-accent)] disabled:opacity-50">
                {t("দাম save", "Save price")}
              </button>
            </li>
          ))}
        </ul>
        <h4 className="mt-6 text-sm font-bold text-[var(--brand-ink)]">
          {t("Hardware order", "Hardware orders")} ({data.orders.length})
        </h4>
        {data.orders.length === 0 ? (
          <p className="mt-2 text-sm text-[var(--dim)]">{t("এখনো কোনো hardware order নেই।", "No hardware orders yet.")}</p>
        ) : (
          <ul className="mt-2 space-y-2">
            {data.orders.map((o) => {
              let lines: Array<{ nameBn: string; qty: number; price: number }> = [];
              try { lines = JSON.parse(o.itemsJson) as typeof lines; } catch { lines = []; }
              return (
                <li key={o.id} className="rounded-xl border border-[var(--brand-line)] p-3.5 text-sm">
                  <p>
                    <strong className="text-[var(--brand-ink)]">{o.restaurantName}</strong>
                    {" · "}{o.customerName} · {o.phone}
                    {o.total > 0 ? ` · ${money(o.total)}` : ` · ${t("দাম বাকি", "price TBC")}`}
                  </p>
                  <p className="mt-0.5 text-[var(--dim)]">
                    {lines.map((l) => `${l.nameBn} × ${l.qty}`).join(" · ")}
                  </p>
                  <p className="mt-0.5 text-[var(--dim)]">
                    {t("Delivery", "Delivery")}: {o.deliveryAddress}{o.note ? ` · ${o.note}` : ""}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-[var(--brand-soft)] px-2.5 py-1 text-xs font-bold text-[var(--brand-ink)]">
                      {statusLabelHw(o.status)}
                    </span>
                    {(["confirmed", "delivered", "cancelled"] as const).map((st) => (
                      <button key={st} type="button" disabled={setStatus.isPending || o.status === st}
                        onClick={() => setStatus.mutate({ id: o.id, status: st })}
                        className="min-h-11 rounded-lg border border-[var(--brand-line)] px-3 font-semibold text-[var(--brand-ink)] disabled:opacity-40">
                        {statusLabelHw(st)}
                      </button>
                    ))}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </>)}
    </section>
  );
}

/* ---------------- Landing / pricing / onboarding (Bangla sales page) ---------------- */

function Landing({
  tenants, onOpenTenant, onEnterDemo, onSignupComplete,
}: {
  tenants: PublicTenant[];
  onOpenTenant: (id: number, role: Role) => void;
  onEnterDemo: (role: Role) => void;
  onSignupComplete: (id: number, managerPin: string) => void;
}) {
  const { lang, t } = useLang();
  const [chosenPlan, setChosenPlan] = useState<Plan>("growth");
  const features = [
    [t("QR মেনু ও অর্ডার", "QR menu & ordering"), t("টেবিলে QR স্ক্যান করলেই মেনু — customer-এর কোনো login লাগে না, ফোন/ইমেইলও না। অর্ডার সরাসরি কিচেনে।", "Scan the table QR for the menu — no customer login, no phone or email. Orders go straight to the kitchen.")],
    [t("কিচেন ডিসপ্লে", "Kitchen display"), t("কিচেন ট্যাবলেটে live order queue ও timer, login ছাড়াই। Chef-এর হাত ব্যস্ত — order নিজে থেকে আসে, ready হলে একটা বড় ট্যাপ।", "Live order queue and timers on the kitchen tablet, no login. Orders arrive on their own; one big tap when ready.")],
    [t("বিলিং ও split bill", "Billing & split bill"), t("VAT, service charge, discount, split bill, cash change হিসাব, invoice নম্বরসহ receipt।", "VAT, service charge, discounts, split bill, cash change, and receipts with invoice numbers.")],
    [t("PortPos অনলাইন পেমেন্ট", "PortPos online payment"), t("bKash, Nagad, Card, Net banking — Bangladesh Bank licensed gateway দিয়ে verified payment, টেবিল থেকেই।", "bKash, Nagad, Card, net banking — verified payment through a Bangladesh Bank licensed gateway, right from the table.")],
    [t("ওয়েটিং গেমস ও বই", "Waiting games & books"), t("খাবার তৈরি হওয়ার সময় customer Ludo, দাবা, Tic-Tac-Toe খেলবে বা বই পড়বে — একই টেবিলে, কম্পিউটারের সাথে, টেবিল বনাম টেবিল challenge-ও।", "While food is prepared, customers play Ludo, Chess and Tic-Tac-Toe or read — same table, vs computer, even table-vs-table challenges.")],
    [t("নিজের brand, নিজের রঙ", "Your brand, your colour"), t("Restaurant-এর নাম, logo আর একটা base colour — পুরো app সেই রঙের shade-এ সাজবে। প্রতিটা restaurant-এর আলাদা workspace ও লিংক।", "Your restaurant name, logo and one base colour — the whole app is shaded from it. Every restaurant gets its own workspace and link.")],
  ];
  return (
    <main className="mx-auto max-w-6xl px-4 pb-20">
      <section className="py-12 text-center sm:py-16">
        <img src={eivhaiLogo} alt="এই ভাই — eivhai.com logo" width={150} height={170}
          className="mx-auto mb-5 h-auto w-[132px] rounded-2xl bg-white object-contain p-2 shadow-[var(--shadow-card)] ring-1 ring-[var(--brand-line)] sm:w-[150px]" />
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-[var(--dim)]">
          {t("বাংলাদেশের রেস্টুরেন্ট ও ক্যাফের জন্য", "For restaurants and cafes in Bangladesh")}
        </p>
        <h1 className="font-serif-display mx-auto mt-3 max-w-3xl text-4xl font-bold leading-tight text-[var(--brand-ink)] sm:text-5xl">
          {t("টেবিলে QR, অর্ডার সরাসরি কিচেনে", "QR on the table, orders straight to the kitchen")}
        </h1>
        <p className="mx-auto mt-4 max-w-2xl text-base leading-relaxed text-[var(--dim)]">
          {t("Customer QR স্ক্যান করে নিজে অর্ডার করবে, waiter ডাকবে, বিল দেবে bKash/Nagad/Card-এ — কোনো login ছাড়াই। আপনি পাবেন live kitchen display, billing, sales report আর নিজের brand colour-এ সাজানো পুরো system, মাসিক subscription-এ।",
             "Customers scan the QR to order, call the waiter and pay by bKash/Nagad/Card — no login at all. You get a live kitchen display, billing, sales reports and the whole system in your brand colour, on a monthly subscription.")}
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <a
            href="#signup"
            className="rounded-xl bg-[var(--brand)] px-6 py-3.5 font-semibold text-[var(--on-accent)]"
          >
            {t("৩০ দিনের free trial শুরু করুন", "Start the 30-day free trial")}
          </a>
          <a
            href="#pricing"
            className="rounded-xl border border-[var(--brand)] bg-white px-6 py-3.5 font-semibold text-[var(--brand-ink)]"
          >
            {t("প্ল্যান ও দাম দেখুন", "See plans & prices")}
          </a>
        </div>
        <p className="mt-3 text-sm text-[var(--dim)]">
          {t("যেকোনো সময় plan বদলানো যায় · customer-এর login লাগে না", "Change plans anytime · no customer login")}
        </p>
      </section>

      <section aria-label="Demo — visit all features" className="mt-4 rounded-3xl border border-[var(--brand)] bg-[var(--brand-soft)] p-5 sm:p-7">
        <h2 className="font-serif-display text-center text-3xl font-bold text-[var(--brand-ink)]">
          {t("Demo — সব feature ঘুরে দেখুন", "Demo — visit all features")}
        </h2>
        <p className="mx-auto mt-2 max-w-2xl text-center text-sm leading-relaxed text-[var(--dim)]">
          {t("Account login ছাড়াই সব screen ঘুরে দেখুন — Manager/Owner-এ demo PIN লাগবে (Fill demo info বসালেই হবে)। এটা demo data, আসল restaurant data-তে হাত পড়বে না।",
             "Visit every screen without an account login — Manager/Owner ask for the demo PIN (use Fill demo info). Demo data only; real restaurant data is untouched.")}
        </p>
        <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {([
            ["customer", User, t("Customer QR মেনু", "Customer QR menu"),
             t("Guest order, waiter call, বিল — login ছাড়া", "Guest ordering, waiter call, bill — no login"), ""],
            ["customer", UtensilsCrossed, t("Parcel অর্ডার", "Parcel order"),
             t("Customer screen-এ Parcel mode বেছে নিন", "Pick Parcel mode on the customer screen"), ""],
            ["profile", CalendarCheck, t("Booking ও তথ্য", "Booking & profile"),
             t("খোলার সময়, pre-booking, restaurant তথ্য", "Opening hours, pre-booking, restaurant info"), ""],
            ["customer", Gamepad2, t("Games ও বই", "Games & books"),
             t("Order-এর পর waiting screen-এ Ludo, দাবা, বই", "Ludo, chess and books on the waiting screen after ordering"), ""],
            ["chef", ChefHat, t("Chef / Kitchen", "Chef / Kitchen"),
             t("Live order queue, ready tap, +5/+10 মিনিট", "Live order queue, ready tap, +5/+10 minutes"),
             ""],
            ["manager", LayoutDashboard, t("Manager dashboard", "Manager dashboard"),
             t("Restaurant owner-এর screen — order, মেনু, বিলিং", "Restaurant owner's screen — orders, menu, billing"),
             t("Demo PIN 1234", "Demo PIN 1234")],
            ["manager", Receipt, t("Reports ও হিসাব", "Reports & accounts"),
             t("Manager dashboard-এর ভেতরে sales report, খরচ, Z-report", "Sales reports, expenses and Z-report inside the manager dashboard"),
             t("Demo PIN 1234", "Demo PIN 1234")],
            ["owner", ShieldCheck, t("Admin / Owner", "Admin / Owner"),
             t("Ei Bhai platform owner — সব restaurant ও subscription", "Ei Bhai platform owner — all restaurants & subscriptions"),
             t("Demo PIN 9999", "Demo PIN 9999")],
          ] as const).map(([role, Icon, title, body, badge]) => (
            <button
              key={title}
              type="button"
              onClick={() => onEnterDemo(role)}
              className="rounded-2xl border border-[var(--brand-line)] bg-white p-4 text-left shadow-[var(--shadow-card)] transition hover:border-[var(--brand)]"
            >
              <span className="flex items-center justify-between gap-2">
                <Icon size={22} aria-hidden className="text-[var(--brand)]" />
                {badge && (
                  <span className="rounded-full bg-[var(--brand-soft)] px-2 py-0.5 text-xs font-bold text-[var(--brand-ink)]">
                    {badge}
                  </span>
                )}
              </span>
              <span className="font-serif-display mt-2 block text-base font-bold text-[var(--brand-ink)]">{title}</span>
              <span className="mt-1 block text-sm leading-relaxed text-[var(--dim)]">{body}</span>
              <span className="mt-2 block text-sm font-bold text-[var(--brand)]">
                {t("খুলুন →", "Open →")}
              </span>
            </button>
          ))}
        </div>
        <p className="mt-4 text-center text-xs text-[var(--dim)]">
          {t("Demo restaurant: ", "Demo restaurant: ")}
          {tenants[0]?.name ?? "Café Agrabad"}
          {t(" · Demo visit — কিছুই আসল data-তে সেভ হয় না।", " · Demo visit — nothing saves to real data.")}
        </p>
      </section>

      <section aria-label="Features" className="mt-14 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {features.map(([title, body]) => (
          <article key={title} className="rounded-xl border border-[var(--brand-line)] bg-white p-5">
            <h2 className="font-serif-display text-lg font-bold text-[var(--brand-ink)]">{title}</h2>
            <p className="mt-1.5 text-sm leading-relaxed text-[var(--dim)]">{body}</p>
          </article>
        ))}
      </section>

      <section aria-label="How it works" className="mt-14">
        <h2 className="font-serif-display text-center text-3xl font-bold text-[var(--brand-ink)]">{t("যেভাবে কাজ করে", "How it works")}</h2>
        <ol className="mt-6 grid gap-4 sm:grid-cols-3">
          {[
            [t("১. Restaurant তৈরি করুন", "1. Create your restaurant"), t("নাম, logo, brand colour, টেবিল সংখ্যা আর মেনু বসান — ৫ মিনিটের onboarding wizard।", "Name, logo, brand colour, tables and menu — a 5-minute onboarding wizard.")],
            [t("২. টেবিলে QR বসান", "2. Put QR codes on tables"), t("প্রতিটা টেবিলের জন্য আলাদা QR code print করে বসিয়ে দিন। আপনার লিংক: eivhai.com/আপনার-restaurant?table=T107", "Print a QR code for each table. Your link: eivhai.com/your-restaurant?table=T107")],
            [t("৩. অর্ডার ও পেমেন্ট live", "3. Orders & payments live"), t("Customer অর্ডার করলেই কিচেনে দেখাবে, বিল PortPos-এ verified হয়ে আপনার dashboard-এ উঠবে।", "Orders appear in the kitchen instantly; bills verified via PortPos land on your dashboard.")],
          ].map(([title, body]) => (
            <li key={title} className="rounded-xl bg-[var(--brand-soft)] p-5">
              <h3 className="font-semibold text-[var(--brand-ink)]">{title}</h3>
              <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">{body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section id="pricing" aria-label="Pricing" className="mt-14 scroll-mt-24">
        <h2 className="font-serif-display text-center text-3xl font-bold text-[var(--brand-ink)]">{t("মাসিক প্ল্যান", "Monthly plans")}</h2>
        <p className="mt-2 text-center text-sm text-[var(--dim)]">
          {t("সব প্ল্যানে ৩০ দিনের free trial — trial-এ Standard প্ল্যানের সব ফিচার ফ্রি। তারপর subscription prepaid: প্রতিটা মাসের টাকা ওই মাস শুরু হওয়ার আগেই advance দিতে হয় (bKash/Nagad/cash) — postpaid নেই। Trial শেষের আগেই প্রথম মাসের টাকা দিলে ordering একদিনও বন্ধ হবে না।",
             "Every plan starts with a 30-day free trial — full Standard features free during the trial. After that, billing is prepaid: each month is paid in advance before that month starts (bKash/Nagad/cash) — no postpaid. Pay the first month before the trial ends and ordering never pauses.")}
        </p>
        <div className="mt-6 grid gap-4 lg:grid-cols-3">
          {(Object.keys(PLANS) as Plan[]).map((plan) => {
            const p = PLANS[plan];
            const featured = plan === "growth";
            return (
              <article
                key={plan}
                className={`rounded-2xl border p-6 ${featured ? "border-[var(--brand)] bg-[var(--brand)] text-[var(--on-accent)]" : "border-[var(--brand-line)] bg-white"}`}
              >
                <h3 className={`font-serif-display text-xl font-bold ${featured ? "" : "text-[var(--brand-ink)]"}`}>
                  {p.label}
                </h3>
                <p className={`mt-1 text-sm ${featured ? "opacity-85" : "text-[var(--dim)]"}`}>{lang === "bn" ? p.blurbBn : p.blurbEn}</p>
                <p className="mt-4">
                  <span className="text-4xl font-bold">{money(p.price)}</span>
                  <span className={featured ? "opacity-85" : "text-[var(--dim)]"}> / {t("মাস", "month")}</span>
                </p>
                <ul className="mt-4 space-y-2 text-sm">
                  {(lang === "bn" ? p.featuresBn : p.featuresEn).map((f) => (
                    <li key={f} className="flex gap-2">
                      <Check size={16} aria-hidden className="mt-0.5 shrink-0" /> {f}
                    </li>
                  ))}
                </ul>
                <a
                  href="#signup"
                  onClick={() => setChosenPlan(plan)}
                  className={`mt-6 block rounded-xl py-3 text-center font-semibold ${
                    featured
                      ? "bg-white text-[var(--brand-ink)]"
                      : "bg-[var(--brand)] text-[var(--on-accent)]"
                  }`}
                >
                  {t(`${p.label} দিয়ে free trial শুরু করুন`, `Start free trial with ${p.label}`)}
                </a>
              </article>
            );
          })}
        </div>
        <p className="mx-auto mt-4 max-w-3xl rounded-xl border border-[var(--brand)] bg-[var(--brand-soft)] px-4 py-3 text-center text-sm font-semibold leading-relaxed text-[var(--brand-ink)]">
          Restaurant-এ customer-দের জন্য free Wi-Fi রাখা ভালো (নেট গেলে offline সেভ + পরে sync আছে) — customer নিজের মোবাইলে QR স্ক্যান করে
          অর্ডার করবে, টেবিলের QR কার্ডে ও মেনুতে শুধু free Wi-Fi-র নাম দেখানো যায় (manager profile থেকে সেট করুন, password লাগবে না)।
        </p>
        <p className="mx-auto mt-4 max-w-3xl text-center text-sm leading-relaxed text-[var(--dim)]">
          অনলাইন পেমেন্টে PortPos gateway fee কাটে (Card 2.5% + ৳1, bKash/Nagad 2.2% + ৳1) —
          setup বা monthly gateway fee নেই। Customer ঠিক বিলের টাকাই দেয়, fee restaurant-এর।
        </p>
      </section>

      <HardwareSection />

      {tenants.length > 0 && (
        <section aria-label="Restaurants on the platform" className="mt-14">
          <h2 className="font-serif-display text-center text-3xl font-bold text-[var(--brand-ink)]">
            {t("Platform-এ থাকা restaurant", "Restaurants on the platform")}
          </h2>
          <p className="mt-2 text-center text-sm text-[var(--dim)]">
            {t("Demo workspace খুলে দেখুন — customer menu, kitchen আর manager dashboard।", "Open a demo workspace — customer menu, kitchen and manager dashboard.")}
          </p>
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {tenants.map((tenant) => (
              <article key={tenant.id} className="rounded-xl border border-[var(--brand-line)] bg-white p-5">
                <div className="flex items-center gap-3">
                  <span
                    aria-hidden
                    className="font-serif-display flex h-11 w-11 shrink-0 items-center justify-center rounded-full font-bold text-white"
                    style={{ background: tenant.baseColor }}
                  >
                    {initials(tenant.name)}
                  </span>
                  <div className="min-w-0">
                    <h3 className="font-serif-display truncate text-lg font-bold text-[var(--brand-ink)]">{tenant.name}</h3>
                    <p className="break-all text-sm text-[var(--dim)]">
                      {[tenant.area, tenant.city].filter(Boolean).join(", ")} · eivhai.com/{tenant.slug}
                    </p>
                  </div>
                </div>
                {tenant.tagline && <p className="mt-2 text-sm italic text-[var(--dim)]">{tenant.tagline}</p>}
                <p className="mt-2 text-xs font-semibold uppercase tracking-wide text-[var(--dim)]">
                  {planLabel(tenant.plan)} · {statusLabel(tenant.status)} · {tenant.tableCount} {t("টেবিল", "tables")}
                </p>
                <div className="mt-3 flex gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenTenant(tenant.id, "profile")}
                    className="flex-1 rounded-lg bg-[var(--brand)] py-2.5 text-sm font-semibold text-[var(--on-accent)]"
                  >
                    {t("তথ্য ও খোলার সময়", "Profile & hours")}
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenTenant(tenant.id, "customer")}
                    className="flex-1 rounded-lg border border-[var(--brand)] py-2.5 text-sm font-semibold text-[var(--brand-ink)]"
                  >
                    {t("কাস্টমার মেনু", "Customer menu")}
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenTenant(tenant.id, "manager")}
                    className="flex-1 rounded-lg border border-[var(--brand)] py-2.5 text-sm font-semibold text-[var(--brand-ink)]"
                  >
                    {t("ম্যানেজার", "Manager")}
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      <section id="signup" aria-label="Start free trial" className="mt-14 scroll-mt-24">
        <h2 className="font-serif-display text-center text-3xl font-bold text-[var(--brand-ink)]">
          {t("আপনার restaurant চালু করুন", "Launch your restaurant")}
        </h2>
        <p className="mt-2 text-center text-sm text-[var(--dim)]">
          {t("৫ ধাপের wizard — তথ্য, brand colour ও logo, টেবিল, প্রথম মেনু, তারপর QR code ready।", "A 5-step wizard — details, brand colour & logo, tables, first menu, then QR codes are ready.")}
        </p>
        <div className="mx-auto mt-6 max-w-3xl">
          <OnboardingWizard
            key={chosenPlan}
            initialPlan={chosenPlan}
            onComplete={onSignupComplete}
            onOpenTenant={onOpenTenant}
          />
        </div>
      </section>

      <section id="faq" aria-label="Frequently asked questions" className="mx-auto mt-16 max-w-3xl">
        <h2 className="font-serif-display text-center text-3xl font-bold text-[var(--brand-ink)]">
          {t("সাধারণ জিজ্ঞাসা", "Frequently asked questions")}
        </h2>
        <div className="mt-6 space-y-3">
          {[
            [t("Customer-এর কি app download বা login লাগবে?", "Do customers need an app or login?"),
             t("না। টেবিলের QR scan করলেই browser-এ মেনু খুলবে — অর্ডার, waiter ডাকা, বিল, সব login ছাড়া। Restaurant-এ customer-দের জন্য free Wi-Fi রাখা ভালো, তবে নেট চলে গেলেও কাজ আটকাবে না — অর্ডার ফোনে সেভ থেকে নেট এলেই sync হবে।",
               "No. Scanning the table QR opens the menu in the browser — ordering, calling the waiter and paying need no login. Free Wi-Fi is recommended, but if internet drops, work saves on the device and syncs when it returns.")],
            [t("ইন্টারনেট না থাকলে কি কাজ চলবে?", "Does it work without internet?"),
             t("হ্যাঁ — customer, শেফ, manager, billing, print আর owner, সবার কাজ নেট ছাড়াই চলবে। সবকিছু ওই ডিভাইসে সেভ থাকে, নেট এলেই নিজে নিজে database-এ update হয়ে যায় (duplicate হবে না)। একটাই সীমা: অন্য ডিভাইস, যেমন শেফের screen, offline অর্ডারটা sync হওয়ার পরই দেখবে — তাই restaurant-এ free Wi-Fi রাখা এখনো ভালো। Online payment (bKash/Nagad/Card)-এ নেট লাগবেই, cash নেট ছাড়াই চলবে।",
               "Yes — customer, chef, manager, billing, print and owner all keep working without internet. Everything saves on the device and auto-updates the database when internet returns (no duplicates). One limit: another device, like the chef screen, sees an offline order only after it syncs — so free Wi-Fi is still recommended. Online payment (bKash/Nagad/Card) needs internet; cash works offline.")],
            [t("Tablet/printer কি এই ভাই থেকে কেনা যাবে?", "Can I buy a tablet/printer from Ei Bhai?"),
             t("হ্যাঁ — subscription-এর সাথে optional hardware bundle: tablet POS, kitchen tablet, 58/80mm thermal printer আর QR stand card, একবারের দামে। Hardware বাধ্যতামূলক নয়, নিজের মোবাইল/tablet দিয়েও পুরো software চলবে। Landing-এর Hardware অংশ বা manager dashboard থেকে order করুন, আমরা ফোনে confirm করব।",
               "Yes — an optional hardware bundle with your subscription: tablet POS, kitchen tablet, 58/80mm thermal printers and QR stand cards at a one-time price. Hardware is not required; the full software runs on your own phone/tablet. Order from the Hardware section or the manager dashboard and we will call to confirm.")],
            [t("দাম কত? Free trial আছে?", "What does it cost? Is there a free trial?"),
             t("Basic ৳499, Standard ৳999, Premium ৳1,999 প্রতি মাসে। সব প্ল্যানে ৩০ দিনের free trial, trial-এ Standard-এর সব ফিচার ফ্রি।",
               "Basic ৳499, Standard ৳999, Premium ৳1,999 per month. Every plan starts with a 30-day free trial with full Standard features.")],
            [t("Subscription-এর টাকা কখন দিতে হয়? Prepaid নাকি postpaid?", "When is the subscription paid — prepaid or postpaid?"),
             t("Prepaid। ৩০ দিনের free trial-এর পর প্রতিটা মাসের টাকা ওই মাস শুরু হওয়ার আগেই advance দিতে হয় — যেমন trial শেষের আগেই প্রথম মাসের টাকা। সময়মতো advance না দিলে নতুন মাসে ordering বন্ধ থাকবে (৩ দিনের grace period, data মুছবে না); advance payment হলেই আবার চালু। Postpaid বা বাকিতে চলার সুযোগ নেই।",
               "Prepaid. After the 30-day free trial, each month is paid in advance before that month starts — for example, the first month before the trial ends. If the advance is not paid in time, ordering pauses in the new month (3-day grace period, data is never deleted) and reopens as soon as the advance payment is recorded. There is no postpaid option.")],
            [t("Online payment-এর টাকা কোথায় যাবে?", "Where does online payment money go?"),
             t("PortPos gateway দিয়ে সরাসরি আপনার restaurant-এর merchant account-এ settle হবে। আমরা শুধু মাসিক subscription নিই, customer-এর টাকা আমাদের কাছে আসে না। Gateway fee: Card 2.5% + ৳1, bKash/Nagad 2.2% + ৳1।",
               "Through PortPos it settles directly into your restaurant's merchant account. We only take the monthly subscription — customer money never passes through us. Gateway fees: Card 2.5% + ৳1, bKash/Nagad 2.2% + ৳1.")],
            [t("একাধিক floor / branch চলবে?", "Does it support multiple floors or branches?"),
             t("হ্যাঁ। Multi-floor numbering (T107 = 1st floor-এর ৭ নম্বর টেবিল) আর একই owner-এর একাধিক branch এক dashboard থেকে দেখা যায়।",
               "Yes. Multi-floor numbering (T107 = table 7 on the 1st floor) and multiple branches under one owner in a single dashboard.")],
            [t("Thermal printer-এ receipt print হবে?", "Can I print receipts on a thermal printer?"),
             t("হ্যাঁ — 58mm, 76mm ও 80mm thermal, A4-ও। Manager dashboard থেকে পুরনো bill আবার print (reprint) করা যায়, নেট না থাকলেও ডিভাইসে সেভ করা bill/ticket থেকে print হবে।",
               "Yes — 58mm, 76mm and 80mm thermal, plus A4. Old bills can be reprinted from the manager dashboard, and printing works offline from bills/tickets saved on the device.")],
            [t("অন্য টেবিলের কেউ কি আমার বিল দেখতে পারবে?", "Can another table see my bill?"),
             t("না। প্রতিটা টেবিলের QR-এ গোপন code থাকে; server সেই code যাচাই করে শুধু ওই টেবিলের অর্ডার আর বিল দেখায়।",
               "No. Each table QR carries a secret code; the server verifies it and only shows that table's orders and bill.")],
          ].map(([q, a]) => (
            <details key={q} className="rounded-xl border border-[var(--brand-line)] bg-white px-5 py-4">
              <summary className="cursor-pointer font-semibold text-[var(--brand-ink)]">{q}</summary>
              <p className="mt-2 text-sm leading-relaxed text-[var(--dim)]">{a}</p>
            </details>
          ))}
        </div>
      </section>

      <section aria-label="Install app" className="mx-auto mt-14 max-w-3xl rounded-2xl bg-[var(--brand)] px-6 py-8 text-center text-[var(--on-accent)]">
        <h2 className="font-serif-display text-2xl font-bold">
          {t("ফোনে app হিসেবে install করুন", "Install it as an app on your phone")}
        </h2>
        <p className="mx-auto mt-2 max-w-xl text-sm leading-relaxed opacity-90">
          {t("Manager আর kitchen tablet-এ home screen-এ যোগ করে রাখুন — এক tap-এ dashboard খুলবে। Android Chrome-এ menu (⋮) থেকে “Install app / Add to Home screen”, iPhone Safari-তে Share থেকে “Add to Home Screen”।",
             "Add it to the home screen on manager and kitchen tablets — one tap opens the dashboard. On Android Chrome use the menu (⋮) → “Install app / Add to Home screen”; on iPhone Safari use Share → “Add to Home Screen”.")}
        </p>
        <InstallButton />
      </section>

      <footer className="mx-auto mt-14 max-w-3xl border-t border-[var(--brand-line)] pt-8 text-sm leading-relaxed text-[var(--dim)]">
        <div className="grid gap-6 sm:grid-cols-2">
          <section id="privacy" aria-label="Privacy policy">
            <h2 className="font-serif-display text-lg font-bold text-[var(--brand-ink)]">Privacy</h2>
            <p className="mt-1">
              {t("Customer-এর login লাগে না। Parcel/booking-এর জন্য দেওয়া নাম-ফোন শুধু ওই order/booking-এর কাজে ব্যবহার হয়। Online payment PortPos-এর hosted checkout-এ হয় — card/MFS তথ্য আমাদের server-এ আসে না। প্রতিটা restaurant-এর data আলাদা workspace-এ থাকে, অন্য restaurant দেখতে পারে না।",
                 "Customers need no login. Names/phones given for parcel or booking are used only for that order/booking. Online payment happens on PortPos hosted checkout — card/MFS details never reach our server. Each restaurant's data lives in its own isolated workspace.")}
            </p>
          </section>
          <section id="terms" aria-label="Terms of service">
            <h2 className="font-serif-display text-lg font-bold text-[var(--brand-ink)]">Terms</h2>
            <p className="mt-1">
              {t("Prepaid মাসিক subscription: ৩০ দিনের free trial-এর পর প্রতিটা মাসের টাকা ওই মাস শুরু হওয়ার আগেই advance দিতে হয়, postpaid নেই। Advance payment না হলে নতুন মাসে ordering বন্ধ থাকবে (৩ দিনের grace, তারপর suspended) — data মুছবে না, advance payment হলেই আবার চালু হবে। মেনু, দাম ও খাবারের মান restaurant-এর দায়িত্ব। Customer-দের জন্য free Wi-Fi রাখা সুপারিশ করা হয়; নেট না থাকলে কাজ ডিভাইসে সেভ থেকে নেট এলেই database-এ sync হবে, তবে অন্য ডিভাইস sync-এর আগে তা দেখবে না। Online payment-এ নেট লাগবে।",
                 "Prepaid monthly subscription: after the 30-day free trial, each month is paid in advance before that month starts — no postpaid. Without the advance payment, ordering pauses in the new month (3-day grace, then suspended) — data is not deleted, and it reopens as soon as the advance payment is recorded. Menu, prices and food quality are the restaurant's responsibility. Free customer Wi-Fi is recommended; without internet, work saves on the device and syncs to the database when internet returns, but other devices see it only after sync. Online payment needs internet.")}
            </p>
          </section>
        </div>
        <div className="mt-8 grid gap-6 border-t border-[var(--brand-line)] pt-6 sm:grid-cols-3">
          <div>
            <img src={eivhaiLogo} alt="এই ভাই — eivhai.com logo" width={84} height={95}
              className="mb-2 h-auto w-[84px] rounded-xl bg-white object-contain p-1 ring-1 ring-[var(--brand-line)]" />
            <p className="font-serif-display text-lg font-bold text-[var(--brand-ink)]">এই ভাই</p>
            <p className="mt-1">
              {t("Restaurant QR Ordering SaaS — টেবিলে QR, অর্ডার সরাসরি কিচেনে।",
                 "Restaurant QR Ordering SaaS — QR on the table, orders straight to the kitchen.")}
            </p>
            <p className="mt-1">eivhai.com</p>
          </div>
          <nav aria-label="Footer">
            <p className="font-bold text-[var(--brand-ink)]">{t("লিংক", "Links")}</p>
            <ul className="mt-1 space-y-1">
              <li><a href="#pricing" className="underline">{t("প্ল্যান ও দাম", "Plans & pricing")}</a></li>
              <li><a href="#faq" className="underline">{t("সাধারণ জিজ্ঞাসা", "FAQ")}</a></li>
              <li><a href="#privacy" className="underline">Privacy</a></li>
              <li><a href="#terms" className="underline">Terms</a></li>
              <li><a href="#signup" className="underline">{t("৩০ দিনের free trial", "30-day free trial")}</a></li>
            </ul>
          </nav>
          <div>
            <p className="font-bold text-[var(--brand-ink)]">{t("যোগাযোগ", "Contact")}</p>
            <p className="mt-1">
              <span className="block">Developed by</span>
              <strong className="block whitespace-nowrap text-[var(--brand-ink)]">Gazi Shaharabi Anwar Tuhin</strong>
              <span className="block">AI Engineer</span>
            </p>
            <p className="mt-1">
              <a href="https://www.stuhin.tech/" target="_blank" rel="noreferrer" className="underline">stuhin.tech</a>
              {" · "}
              <a href="mailto:shaharabituhin@gmail.com" className="break-all underline">shaharabituhin@gmail.com</a>
            </p>
            <p className="mt-1">Chattogram, Bangladesh</p>
          </div>
        </div>
        <div className="mt-6 text-center">
          <p>
            © {new Date().getFullYear()} এই ভাই · eivhai.com · {t("বাংলাদেশের রেস্টুরেন্ট ও ক্যাফের জন্য QR ordering", "QR ordering for restaurants and cafes in Bangladesh")}
          </p>
          <p className="mt-2">
            <DeveloperLine />
          </p>
        </div>
      </footer>
    </main>
  );
}

function InstallButton() {
  const { t } = useLang();
  const [promptEvent, setPromptEvent] = useState<{ prompt: () => Promise<void> } | null>(null);
  const [hint, setHint] = useState("");
  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setPromptEvent(e as unknown as { prompt: () => Promise<void> });
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, []);
  return (
    <>
      <button
        type="button"
        aria-label={t("App install করুন", "Install app")}
        onClick={() => {
          if (promptEvent) void promptEvent.prompt();
          else setHint(t("Browser menu থেকে “Install app / Add to Home screen” বেছে নিন।",
            "Choose “Install app / Add to Home screen” from your browser menu."));
        }}
        className="mt-4 min-h-12 rounded-xl bg-white px-6 py-3 font-bold text-[var(--brand-ink)]"
      >
        {t("Install app", "Install app")}
      </button>
      {hint && <p role="status" className="mt-2 text-sm">{hint}</p>}
    </>
  );
}

type WizardItem = { name: string; category: string; price: string; prepMinutes: string; description: string };

function OnboardingWizard({
  initialPlan, onComplete, onOpenTenant,
}: {
  initialPlan: Plan;
  onComplete: (id: number, managerPin: string) => void;
  onOpenTenant: (id: number, role: Role) => void;
}) {
  const queryClient = useQueryClient();
  const [step, setStep] = useState(1);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [plan, setPlan] = useState<Plan>(initialPlan);
  const [form, setForm] = useState({
    name: "", ownerName: "", phone: "", area: "", city: "", address: "",
    tagline: "", openingHours: "", facebookUrl: "",
    tableCount: "10", managerPin: "", referralCode: "",
  });
  const [color, setColor] = useState("#0B3D26");
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreview, setLogoPreview] = useState("");
  const [suggestions, setSuggestions] = useState<Array<{ name: string; color: string }>>([]);
  const [items, setItems] = useState<WizardItem[]>([
    { name: "", category: "Bangla", price: "", prepMinutes: "15", description: "" },
    { name: "", category: "Burger", price: "", prepMinutes: "15", description: "" },
    { name: "", category: "Coffee", price: "", prepMinutes: "5", description: "" },
  ]);
  const [template, setTemplate] = useState<"none" | "cafe" | "fastfood" | "bangla">("none");
  const [created, setCreated] = useState<{ id: number; slug: string; trialEndsAt: string; tableTokens: Array<{ tableNo: number; token: string }> } | null>(null);
  const [numbering, setNumbering] = useState<FloorMode>("simple");
  const [wizFloors, setWizFloors] = useState<Array<{ floor: number; label: string; tables: string }>>([
    { floor: 1, label: "1st Floor", tables: "10" },
    { floor: 2, label: "2nd Floor", tables: "8" },
  ]);
  const [seatMode, setSeatMode] = useState<"same" | "mixed">("same");
  const [sameSeats, setSameSeats] = useState("4");
  const [mixedSeats, setMixedSeats] = useState("2,4,4,6,4,2,8,4,6,4");

  const set = (key: keyof typeof form) => (e: ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  const create = useMutation({
    mutationFn: async () => {
      const reg = await api.registerRestaurant({
        name: form.name.trim(),
        ownerName: form.ownerName.trim(),
        phone: form.phone.trim(),
        area: form.area.trim(),
        city: form.city.trim(),
        address: form.address.trim(),
        tagline: form.tagline.trim(),
        openingHours: form.openingHours.trim(),
        facebookUrl: form.facebookUrl.trim(),
        baseColor: color,
        plan,
        tableCount: Number(form.tableCount) || 10,
        tables: Array.from({ length: Number(form.tableCount) || 10 }, (_, i) => ({
          seats: seatMode === "same"
            ? Math.max(1, Number(sameSeats) || 4)
            : Math.max(1, Number(mixedSeats.split(",")[i % Math.max(1, mixedSeats.split(",").length)]?.trim()) || 4),
          zone: "Indoor",
        })),
        managerPin: form.managerPin.trim(),
        template,
        referralCode: form.referralCode.trim(),
        floorMode: numbering,
        floors: numbering === "multi"
          ? wizFloors.map((f) => ({ floor: f.floor, label: f.label.trim(), tables: Math.max(0, Number(f.tables) || 0) })).filter((f) => f.tables > 0)
          : [],
      });
      const validItems = items
        .filter((i) => i.name.trim() && Number(i.price) >= 1)
        .map((i) => ({
          name: i.name.trim(),
          category: i.category.trim() || "Bangla",
          description: i.description.trim(),
          price: Number(i.price),
          prepMinutes: Math.min(120, Math.max(1, Number(i.prepMinutes) || 15)),
        }));
      if (validItems.length > 0) {
        await api.bulkAddMenuItems({
          restaurantId: reg.restaurantId, pin: form.managerPin.trim(), items: validItems,
        });
      }
      if (logoFile) {
        const { dataBase64, mimeType } = await fileToBase64(logoFile);
        await api.uploadLogo({
          restaurantId: reg.restaurantId, pin: form.managerPin.trim(), dataBase64, mimeType,
        });
      }
      return reg;
    },
    onSuccess: (reg) => {
      setCreated({ id: reg.restaurantId, slug: reg.slug, trialEndsAt: reg.trialEndsAt, tableTokens: reg.tableTokens });
      setStep(5);
      setNotice("");
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Restaurant তৈরি করা যায়নি।"),
    onSettled: () => queryClient.invalidateQueries(),
  });

  const onLogoPick = async (file: File | null) => {
    setLogoFile(file);
    setSuggestions([]);
    if (!file) { setLogoPreview(""); return; }
    setLogoPreview(URL.createObjectURL(file));
    const dominant = await extractLogoDominantColor(file);
    if (dominant) setSuggestions(logoThemeSuggestions(dominant));
  };

  const inputCls = "w-full rounded-lg border border-[var(--brand-line)] bg-white px-3 py-2.5";
  const stepNames = ["Restaurant তথ্য", "Brand colour ও logo", "টেবিল ও PIN", "প্রথম মেনু", "QR ready"];
  const next = () => {
    setError("");
    if (step === 1) {
      if (form.name.trim().length < 2) { setError("Restaurant-এর নাম দিন।"); return; }
      if (!form.ownerName.trim()) { setError("Owner-এর নাম দিন।"); return; }
      if (form.phone.trim().length < 6) { setError("সঠিক ফোন নম্বর দিন।"); return; }
    }
    if (step === 3) {
      const tables = numbering === "multi"
        ? wizFloors.reduce((sum, f) => sum + (Number(f.tables) || 0), 0)
        : Number(form.tableCount) || 0;
      if (tables < 1 || tables > PLANS[plan].maxTables) {
        setError(`${planLabel(plan)} plan-এ সর্বোচ্চ ${PLANS[plan].maxTables}টি টেবিল।`);
        return;
      }
      if (form.managerPin.trim().length < 4) { setError("Manager PIN কমপক্ষে ৪ অক্ষরের দিন।"); return; }
      if (["1234", "0000", "1111", "2222", "9999"].includes(form.managerPin.trim())) {
        setError("1234-এর মতো সহজ PIN চলবে না — নিজের শক্ত manager PIN দিন।"); return;
      }
    }
    setStep((s) => Math.min(4, s + 1));
  };

  return (
    <div className="rounded-2xl border border-[var(--brand-line)] bg-white p-5">
      <ol className="flex flex-wrap gap-1.5" aria-label="Onboarding steps">
        {stepNames.map((label, i) => (
          <li
            key={label}
            aria-current={step === i + 1 ? "step" : undefined}
            className={`rounded-full px-3 py-1.5 text-xs font-semibold ${
              step === i + 1
                ? "bg-[var(--brand)] text-[var(--on-accent)]"
                : step > i + 1
                  ? "bg-[var(--brand-soft)] text-[var(--brand-ink)]"
                  : "bg-[var(--bg)] text-[var(--dim)]"
            }`}
          >
            {i + 1}. {label}
          </li>
        ))}
      </ol>
        <div className="mt-3 rounded-xl border border-[var(--brand)] bg-[var(--brand-soft)] px-4 py-3 text-sm text-[var(--brand-ink)]">
          <p className="font-bold">শুরু করার আগে checklist</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            <li>Restaurant-এ customer-দের জন্য <strong>free Wi-Fi</strong> রাখা ভালো — নেট চলে গেলেও offline সেভ হয়ে পরে sync হবে (Wi-Fi-র নাম পরে profile থেকে QR কার্ডে বসানো যাবে, password লাগবে না)</li>
            <li>টেবিলে QR কার্ড বসানোর জায়গা, reception-এ parcel QR stand</li>
            <li>কিচেনে একটা tablet/মোবাইল — kitchen display-র জন্য (নিজের device-ই চলবে; চাইলে নিচের <strong>Hardware bundle</strong> থেকে tablet + printer + QR stand একসাথে order করা যাবে, optional)</li>
            <li>মেনু ও দাম ready থাকলে ৫ মিনিটেই চালু</li>
          </ul>
        </div>

      {error && <p role="alert" className="mt-4 rounded-lg bg-[var(--brand-soft)] px-4 py-3 text-sm font-medium text-[var(--brand-ink)]">{error}</p>}
      {notice && <p role="status" className="mt-4 text-sm font-medium text-[var(--brand-ink)]">{notice}</p>}

      {step === 1 && (
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label htmlFor="wiz-plan" className="text-sm font-medium">প্ল্যান বেছে নিন (৩০ দিন free trial)</label>
            <div className="mt-2 grid grid-cols-3 gap-2" role="group" aria-label="Choose plan">
              {(Object.keys(PLANS) as Plan[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  aria-pressed={plan === p}
                  onClick={() => setPlan(p)}
                  className={`rounded-lg px-3 py-3 text-left ${plan === p ? "bg-[var(--brand)] text-[var(--on-accent)]" : "border border-[var(--brand-line)] text-[var(--brand-ink)]"}`}
                >
                  <span className="block font-semibold">{PLANS[p].label}</span>
                  <span className="block text-sm opacity-85">{money(PLANS[p].price)}/মাস</span>
                </button>
              ))}
            </div>
          </div>
          {([
            ["Restaurant-এর নাম *", "name", "যেমন: Café Agrabad"],
            ["Owner-এর নাম *", "ownerName", "আপনার নাম"],
            ["ফোন নম্বর *", "phone", "01XXXXXXXXX"],
            ["এলাকা (area)", "area", "যেমন: Agrabad"],
            ["শহর (city)", "city", "যেমন: Chattogram"],
            ["ঠিকানা", "address", "রোড / হোল্ডিং"],
            ["Tagline", "tagline", "এক লাইনে পরিচিতি"],
            ["খোলার সময়", "openingHours", "প্রতিদিন সকাল ১০টা – রাত ১১টা"],
            ["Facebook page link", "facebookUrl", "https://facebook.com/..."],
          ] as const).map(([label, key, placeholder]) => (
            <div key={key}>
              <label htmlFor={`wiz-${key}`} className="text-sm font-medium">{label}</label>
              <input
                id={`wiz-${key}`}
                aria-label={label}
                value={form[key]}
                onChange={set(key)}
                placeholder={placeholder}
                className={inputCls}
              />
            </div>
          ))}
        </div>
      )}

      {step === 2 && (
        <div className="mt-5 space-y-4">
          <div className="flex flex-wrap items-center gap-4 rounded-lg bg-[var(--brand-soft)] p-4">
            {logoPreview
              ? <img src={logoPreview} alt="Logo preview" className="h-16 w-16 rounded-full object-cover" />
              : (
                <span
                  aria-hidden
                  className="font-serif-display flex h-16 w-16 items-center justify-center rounded-full text-xl font-bold text-white"
                  style={{ background: color }}
                >
                  {initials(form.name || "Restaurant")}
                </span>
              )}
            <div>
              <label htmlFor="wiz-logo" className="text-sm font-semibold text-[var(--brand-ink)]">
                Logo upload করুন (optional)
              </label>
              <input
                id="wiz-logo"
                aria-label="Upload restaurant logo"
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={(e) => void onLogoPick(e.target.files?.[0] ?? null)}
                className="mt-1 block text-sm"
              />
              <p className="mt-1 text-xs text-[var(--dim)]">
                Logo দিলে তার রঙ থেকে matching theme সাজেস্ট করব। Logo না দিলে নামের initials brand colour-এ দেখাবে।
              </p>
            </div>
          </div>
          <ThemePicker color={color} onChange={setColor} suggestions={suggestions} />
        </div>
      )}

      {step === 3 && (
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <p className="text-sm font-bold text-[var(--brand-ink)]">টেবিল numbering কোনটা?</p>
            <div className="mt-2 grid gap-2 sm:grid-cols-2" role="group" aria-label="Table numbering mode">
              <button type="button" aria-pressed={numbering === "simple"} onClick={() => setNumbering("simple")}
                className={`min-h-12 rounded-xl px-4 py-3 text-left font-semibold ${numbering === "simple" ? "bg-[var(--brand)] text-[var(--on-accent)]" : "border border-[var(--brand-line)] bg-white text-[var(--brand-ink)]"}`}>
                Single floor
                <span className="block text-sm font-medium opacity-85">T1, T2 … T13</span>
              </button>
              <button type="button" aria-pressed={numbering === "multi"} onClick={() => setNumbering("multi")}
                className={`min-h-12 rounded-xl px-4 py-3 text-left font-semibold ${numbering === "multi" ? "bg-[var(--brand)] text-[var(--on-accent)]" : "border border-[var(--brand-line)] bg-white text-[var(--brand-ink)]"}`}>
                Multi-floor
                <span className="block text-sm font-medium opacity-85">T107, T316 — প্রথম সংখ্যাটাই floor</span>
              </button>
            </div>
            <p className="mt-1 text-xs text-[var(--dim)]">পরে manager panel থেকে বদলানো যাবে — history আর পুরনো QR থাকবে।</p>
          </div>
          {numbering === "multi" && (
            <div className="sm:col-span-2 rounded-xl border border-[var(--brand-line)] bg-[var(--brand-soft)] p-4">
              <p className="text-sm font-bold text-[var(--brand-ink)]">কোন floor-এ কয়টা টেবিল?</p>
              <div className="mt-2 space-y-2">
                {wizFloors.map((f, i) => (
                  <div key={i} className="grid grid-cols-[120px_1fr_90px_auto] items-end gap-2">
                    <div>
                      <label htmlFor={`wiz-floor-${i}`} className="text-xs font-semibold">Floor</label>
                      <select id={`wiz-floor-${i}`} aria-label={`Wizard floor number ${i + 1}`} value={f.floor}
                        onChange={(e) => {
                          const floor = Number(e.target.value);
                          setWizFloors(wizFloors.map((x, j) => j === i ? { ...x, floor, label: x.label === ordinalFloor(x.floor) || !x.label ? ordinalFloor(floor) : x.label } : x));
                        }}
                        className={inputCls}>
                        {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => (
                          <option key={n} value={n}>{n === 0 ? "Ground (0)" : ordinalFloor(n)}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor={`wiz-floor-label-${i}`} className="text-xs font-semibold">নাম</label>
                      <input id={`wiz-floor-label-${i}`} aria-label={`Wizard floor name ${i + 1}`} value={f.label}
                        onChange={(e) => setWizFloors(wizFloors.map((x, j) => j === i ? { ...x, label: e.target.value } : x))}
                        className={inputCls} />
                    </div>
                    <div>
                      <label htmlFor={`wiz-floor-tables-${i}`} className="text-xs font-semibold">টেবিল</label>
                      <input id={`wiz-floor-tables-${i}`} aria-label={`Wizard tables on floor ${f.floor}`} inputMode="numeric" value={f.tables}
                        onChange={(e) => setWizFloors(wizFloors.map((x, j) => j === i ? { ...x, tables: e.target.value } : x))}
                        className={inputCls} />
                    </div>
                    <button type="button" aria-label={`Remove wizard floor ${f.floor}`} disabled={wizFloors.length <= 1}
                      onClick={() => setWizFloors(wizFloors.filter((_, j) => j !== i))}
                      className="min-h-11 rounded-lg border border-[var(--brand-line)] bg-white px-3 font-semibold text-[var(--brand-ink)] disabled:opacity-40">
                      বাদ
                    </button>
                  </div>
                ))}
              </div>
              <button type="button"
                onClick={() => {
                  const next = Math.min(9, Math.max(...wizFloors.map((f) => f.floor)) + 1);
                  setWizFloors([...wizFloors, { floor: next, label: ordinalFloor(next), tables: "8" }]);
                }}
                className="mt-2 min-h-11 rounded-lg border border-[var(--brand)] bg-white px-4 font-semibold text-[var(--brand-ink)]">
                + আরেকটা floor
              </button>
              <p className="mt-1 text-xs text-[var(--dim)]">
                যেমন T107 = 1st Floor-এর ৭ নম্বর টেবিল, T316 = 3rd Floor-এর ১৬ নম্বর, Ground = T007।
                মোট {wizFloors.reduce((sum, f) => sum + (Number(f.tables) || 0), 0)} টেবিল ({planLabel(plan)} plan-এ সর্বোচ্চ {PLANS[plan].maxTables})।
              </p>
            </div>
          )}
          <div>
            <label htmlFor="wiz-tables" className="text-sm font-medium">
              {numbering === "multi" ? "টেবিল সংখ্যা (multi-floor-এ উপরের floor অনুযায়ী)" : `টেবিল সংখ্যা (${planLabel(plan)} plan-এ সর্বোচ্চ ${PLANS[plan].maxTables})`}
            </label>
            <input
              id="wiz-tables"
              aria-label="Number of tables"
              {...FIELDS.registerRestaurant.tableCount}
              value={form.tableCount}
              onChange={set("tableCount")}
              className={inputCls}
            />
          </div>
          <div className="sm:col-span-2 rounded-xl border border-[var(--brand-line)] bg-[var(--brand-soft)] p-4">
            <p className="text-sm font-bold text-[var(--brand-ink)]">প্রতি টেবিলে কয়জন বসতে পারবে?</p>
            <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Seat setup mode">
              <button type="button" aria-pressed={seatMode === "same"} onClick={() => setSeatMode("same")}
                className={`min-h-11 rounded-lg px-4 font-semibold ${seatMode === "same" ? "bg-[var(--brand)] text-[var(--on-accent)]" : "bg-white text-[var(--brand-ink)]"}`}>
                সব টেবিলে একই seat
              </button>
              <button type="button" aria-pressed={seatMode === "mixed"} onClick={() => setSeatMode("mixed")}
                className={`min-h-11 rounded-lg px-4 font-semibold ${seatMode === "mixed" ? "bg-[var(--brand)] text-[var(--on-accent)]" : "bg-white text-[var(--brand-ink)]"}`}>
                টেবিল অনুযায়ী আলাদা
              </button>
            </div>
            {seatMode === "same" ? (
              <div className="mt-3 max-w-xs">
                <label htmlFor="wiz-same-seats" className="text-sm font-medium">প্রতি টেবিলে seat</label>
                <input id="wiz-same-seats" aria-label="Seats per table, same for all" inputMode="numeric"
                  value={sameSeats} onChange={(e) => setSameSeats(e.target.value)} className={inputCls} />
                <p className="mt-1 text-xs text-[var(--dim)]">যেমন: {form.tableCount || 10} টেবিল × {sameSeats || 4} seat।</p>
              </div>
            ) : (
              <div className="mt-3">
                <label htmlFor="wiz-mixed-seats" className="text-sm font-medium">
                  Table 1, 2, 3… অনুযায়ী seat (কমা দিয়ে)
                </label>
                <input id="wiz-mixed-seats" aria-label="Seats per table in order, comma separated"
                  value={mixedSeats} onChange={(e) => setMixedSeats(e.target.value)} className={inputCls}
                  placeholder="2,4,4,6,4,2,8,4,6,4" />
                <p className="mt-1 text-xs text-[var(--dim)]">
                  যেমন Table 1: 2, Table 2: 4, Table 5: 6, family table: 8। পরে manager Tables অংশে zone সহ বদলানো যাবে।
                </p>
              </div>
            )}
          </div>
          <div>
            <label htmlFor="wiz-mpin" className="text-sm font-medium">Manager PIN * (dashboard login)</label>
            <input
              id="wiz-mpin"
              aria-label="Manager PIN"
              {...FIELDS.registerRestaurant.managerPin}
              type="password"
              inputMode="numeric"
              value={form.managerPin}
              onChange={set("managerPin")}
              placeholder="কমপক্ষে ৪ অক্ষর"
              className={inputCls}
            />
          </div>
          <div>
            <label htmlFor="wiz-ref" className="block text-sm font-medium">Referral code (থাকলে)</label>
            <input
              id="wiz-ref"
              aria-label="Referral code"
              {...FIELDS.registerRestaurant.referralCode}
              value={form.referralCode}
              onChange={set("referralCode")}
              placeholder="REF-XXXX — যিনি refer করেছেন তিনি ১ মাস free পাবেন"
              className={`${inputCls} uppercase`}
            />
            <p className="mt-1 text-xs text-[var(--dim)]">
              Kitchen display login ছাড়াই খুলবে (kitchen tablet-এর জন্য) — linkটা শুধু staff device-এ রাখুন।
              Customer-এরও কোনো login লাগে না। শুধু manager PIN-ই dashboard রক্ষা করে।
            </p>
          </div>
        </div>
      )}

      {step === 4 && (
        <div className="mt-5">
          <p className="text-sm text-[var(--dim)]">
            প্রথম কয়েকটা item বসান — পরে manager panel থেকে bulk paste করেও যোগ করা যাবে।
            খালি রাখলেও চলবে, মেনু পরে যোগ করা যায়।
          </p>
          <div className="mt-3 rounded-xl border border-[var(--brand-line)] bg-[var(--brand-soft)] p-4">
            <p className="text-sm font-bold text-[var(--brand-ink)]">Ready menu template দিয়ে শুরু করুন (পরে সব বদলানো যাবে)</p>
            <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Menu template">
              {([
                ["none", "Template ছাড়া"],
                ["cafe", "Café — Coffee, Dessert, Drinks"],
                ["fastfood", "Fast food — Burger, Pizza, Drinks"],
                ["bangla", "বাংলা — Biryani, Tehari, Drinks"],
              ] as const).map(([id, label]) => (
                <button key={id} type="button" aria-pressed={template === id}
                  onClick={() => setTemplate(id)}
                  className={`min-h-11 rounded-lg px-4 font-semibold ${template === id ? "bg-[var(--brand)] text-[var(--on-accent)]" : "bg-white text-[var(--brand-ink)]"}`}>
                  {label}
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-xs text-[var(--dim)]">
              Template নিলে category আর sample item (দামসহ) তৈরি থাকবে — manager panel থেকে দাম/নাম বদলে নিন।
            </p>
          </div>
          <datalist id="wizard-category-suggestions">
            {DEFAULT_CATEGORIES.map((c) => <option key={c} value={c} />)}
          </datalist>
          <div className="mt-3 space-y-3">
            {items.map((item, idx) => (
              <div key={idx} className="grid gap-2 rounded-lg border border-[var(--brand-line)] p-3 sm:grid-cols-[1fr_130px_110px_110px]">
                <div>
                  <label htmlFor={`wiz-item-name-${idx}`} className="text-xs font-medium">Item নাম</label>
                  <input
                    id={`wiz-item-name-${idx}`}
                    aria-label={`Menu item ${idx + 1} name`}
                    value={item.name}
                    onChange={(e) => setItems((list) => list.map((x, i) => i === idx ? { ...x, name: e.target.value } : x))}
                    placeholder="যেমন: Chicken Biryani"
                    className={inputCls}
                  />
                </div>
                <div>
                  <label htmlFor={`wiz-item-cat-${idx}`} className="text-xs font-medium">Category (নিজের মতো লিখুন)</label>
                  <input
                    id={`wiz-item-cat-${idx}`}
                    aria-label={`Menu item ${idx + 1} category`}
                    list="wizard-category-suggestions"
                    value={item.category}
                    onChange={(e) => setItems((list) => list.map((x, i) => i === idx ? { ...x, category: e.target.value } : x))}
                    placeholder="যেমন: কাচ্চি"
                    className={inputCls}
                  />
                </div>
                <div>
                  <label htmlFor={`wiz-item-price-${idx}`} className="text-xs font-medium">দাম (৳)</label>
                  <input
                    id={`wiz-item-price-${idx}`}
                    aria-label={`Menu item ${idx + 1} price`}
                    type="number"
                    min={1}
                    value={item.price}
                    onChange={(e) => setItems((list) => list.map((x, i) => i === idx ? { ...x, price: e.target.value } : x))}
                    placeholder="350"
                    className={inputCls}
                  />
                </div>
                <div>
                  <label htmlFor={`wiz-item-prep-${idx}`} className="text-xs font-medium">তৈরির সময় (মিনিট)</label>
                  <input
                    id={`wiz-item-prep-${idx}`}
                    aria-label={`Menu item ${idx + 1} prep minutes`}
                    type="number"
                    min={1}
                    max={120}
                    value={item.prepMinutes}
                    onChange={(e) => setItems((list) => list.map((x, i) => i === idx ? { ...x, prepMinutes: e.target.value } : x))}
                    className={inputCls}
                  />
                </div>
              </div>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setItems((list) => [...list, { name: "", category: "Bangla", price: "", prepMinutes: "15", description: "" }])}
            className="mt-3 rounded-lg border border-[var(--brand)] px-4 py-2.5 text-sm font-semibold text-[var(--brand-ink)]"
          >
            + আরও item যোগ করুন
          </button>
        </div>
      )}

      {step === 5 && created && (
        <div className="mt-5 text-center">
          <div className="flex justify-center">
            {logoPreview
              ? <img src={logoPreview} alt={`${form.name} logo`} className="h-16 w-16 rounded-full object-cover" />
              : (
                <span
                  aria-hidden
                  className="font-serif-display flex h-16 w-16 items-center justify-center rounded-full text-xl font-bold text-white"
                  style={{ background: color }}
                >
                  {initials(form.name)}
                </span>
              )}
          </div>
          <h3 className="font-serif-display mt-3 text-2xl font-bold text-[var(--brand-ink)]">
            {form.name} চালু হয়েছে
          </h3>
          <p className="mt-1 text-sm text-[var(--dim)]">
            আপনার লিংক <strong className="text-[var(--brand-ink)]">eivhai.com/{created.slug}</strong> ·{" "}
            {planLabel(plan)} plan · free trial {dateLabel(created.trialEndsAt)} পর্যন্ত।
            Subscription prepaid — প্রথম মাসের টাকা trial শেষ হওয়ার আগেই ({dateLabel(created.trialEndsAt)}-এর আগে) advance দিতে হবে, তাহলে ordering বন্ধ হবে না।
            টেবিলের QR code manager dashboard থেকে print করুন।
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {Array.from({ length: Math.min(5, Number(form.tableCount) || 5) }, (_, i) => i + 1).map((t) => (
              <div key={t} className="rounded-xl border border-[var(--brand-line)] p-3 text-center">
                <QRCode value={qrOrderUrl("", created.slug, t, false, created.tableTokens.find((x) => x.tableNo === t)?.token ?? "")} size={84} fgColor={mixHex(color, "#000000", 0.25)} />
                <p className="mt-1 text-xs font-semibold text-[var(--brand-ink)]">{tableName(t)}</p>
              </div>
            ))}
          </div>
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={() => onComplete(created.id, form.managerPin.trim())}
              className="rounded-xl bg-[var(--brand)] px-6 py-3 font-semibold text-[var(--on-accent)]"
            >
              Manager dashboard খুলুন
            </button>
            <button
              type="button"
              onClick={() => onOpenTenant(created.id, "customer")}
              className="rounded-xl border border-[var(--brand)] px-6 py-3 font-semibold text-[var(--brand-ink)]"
            >
              Customer menu দেখুন
            </button>
          </div>
        </div>
      )}

      {step < 5 && (
        <div className="mt-6 flex gap-2">
          {step > 1 && (
            <button
              type="button"
              onClick={() => { setError(""); setStep((s) => s - 1); }}
              className="rounded-lg border border-[var(--brand-line)] px-5 py-3 font-medium"
            >
              পেছনে
            </button>
          )}
          {step < 4 ? (
            <button
              type="button"
              onClick={next}
              className="flex-1 rounded-lg bg-[var(--brand)] py-3 font-semibold text-[var(--on-accent)]"
            >
              পরের ধাপ
            </button>
          ) : (
            <button
              type="button"
              disabled={create.isPending}
              onClick={() => { setError(""); create.mutate(); }}
              className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-[var(--brand)] py-3 font-semibold text-[var(--on-accent)] disabled:opacity-50"
            >
              <QrCode size={17} aria-hidden />
              {create.isPending ? "Restaurant তৈরি হচ্ছে…" : "Restaurant তৈরি করুন — QR ready করুন"}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/* ---------------- Platform super admin ---------------- */

function PlatformView({
  pin, onLock, onViewAs,
}: {
  pin: string;
  onLock: () => void;
  onViewAs: (restaurantId: number) => void;
}) {
  const queryClient = useQueryClient();
  const { t } = useLang();
  const [notice, setNotice] = useState("");
  const [moreOpen, setMoreOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [planFilter, setPlanFilter] = useState<"all" | Plan>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | Tenant["status"]>("all");
  const [cityFilter, setCityFilter] = useState("all");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [payAmount, setPayAmount] = useState("");
  const [payMethod, setPayMethod] = useState<"bKash" | "Nagad" | "Cash" | "Bank">("bKash");
  const [payMonths, setPayMonths] = useState("1");
  const [payNote, setPayNote] = useState("");
  const [tab, setTab] = useState<"overview" | "restaurants" | "subscriptions" | "payments" | "alerts">("overview");

  const state = useQuery({
    queryKey: ["platform", pin],
    queryFn: () => api.getPlatformState({ pin }),
    refetchInterval: 10000,
  });
  const data = state.data;
  const detail = useQuery({
    queryKey: ["platform-detail", pin, selectedId],
    queryFn: () => api.getPlatformRestaurantDetail({ pin, restaurantId: selectedId ?? 0 }),
    enabled: selectedId !== null,
  });

  const invalidate = () => queryClient.invalidateQueries();
  const subAction = useMutation({
    mutationFn: (args: {
      restaurantId: number;
      action: "activate" | "extend" | "suspend" | "reactivate" | "changePlan";
      months?: number;
      plan?: Plan;
    }) => api.updateTenantSubscription({ pin, months: 1, ...args }),
    onSuccess: (_r, args) => setNotice(
      args.action === "suspend"
        ? "Restaurant suspended — ordering is closed, data is kept."
        : args.action === "changePlan"
          ? `Plan changed to ${args.plan ? planLabel(args.plan) : ""}.`
          : "Subscription activated/extended by 1 month.",
    ),
    onError: (e) => setNotice(e instanceof Error ? e.message : "Action failed."),
    onSettled: invalidate,
  });
  const [setupAmounts, setSetupAmounts] = useState<Record<number, string>>({});
  const setupFeeAction = useMutation({
    mutationFn: (args: { restaurantId: number; amount: number; paid: boolean }) =>
      api.setSetupFee({ pin, ...args }),
    onSuccess: () => setNotice("Setup fee recorded."),
    onError: (e) => setNotice(e instanceof Error ? e.message : "Could not record setup fee."),
    onSettled: invalidate,
  });
  const recordPay = useMutation({
    mutationFn: (restaurantId: number) => api.recordSubscriptionPayment({
      pin,
      restaurantId,
      amount: Number(payAmount) || 0,
      method: payMethod,
      months: Number(payMonths) || 1,
      note: payNote.trim(),
    }),
    onSuccess: () => {
      setNotice("Subscription payment recorded and tenant extended.");
      setPayAmount(""); setPayNote("");
    },
    onError: (e) => setNotice(e instanceof Error ? e.message : "Could not record the payment."),
    onSettled: invalidate,
  });

  if (state.isPending) return <SkeletonScreen label={t("Owner panel লোড হচ্ছে…", "Loading platform panel…")} />;
  if (state.error || !data) {
    return (
      <main className="px-4 py-16 text-center">
        <p>{state.error instanceof Error ? state.error.message : "Platform panel could not be loaded."}</p>
        <button type="button" onClick={onLock} className="mt-3 rounded-lg bg-[var(--brand)] px-4 py-2 font-medium text-[var(--on-accent)]">
          Re-enter PIN
        </button>
      </main>
    );
  }

  const cities = [...new Set(data.tenants.map((t) => t.city).filter(Boolean))];
  const filtered = data.tenants.filter((t) => {
    const q = search.trim().toLowerCase();
    if (q && !`${t.name} ${t.slug} ${t.ownerName} ${t.phone} ${t.area} ${t.city}`.toLowerCase().includes(q)) return false;
    if (planFilter !== "all" && t.plan !== planFilter) return false;
    if (statusFilter !== "all" && t.status !== statusFilter) return false;
    if (cityFilter !== "all" && t.city !== cityFilter) return false;
    return true;
  });
  const selected = data.tenants.find((t) => t.id === selectedId) ?? null;
  const inputCls = "rounded-lg border border-[var(--brand-line)] bg-white px-3 py-2.5";

  return (
    <main className="mx-auto max-w-6xl px-4 pb-16">
      <div className="py-6">
        <h1 className="font-serif-display flex items-center gap-2 text-3xl font-bold text-[var(--brand-ink)]">
          <ShieldCheck size={28} aria-hidden /> {t("মালিকের প্যানেল", "Platform admin")}
        </h1>
        <p className="mt-1 text-sm text-[var(--dim)]">
          {t("সব রেস্টুরেন্ট, subscription আর আয়। এখানে tenant-এর তথ্য শুধু দেখা যায় — শুধু subscription action-এ বদল হয়।",
             "All restaurants, subscriptions and revenue. Tenant data is read-only here — only subscription actions change anything.")}
        </p>
      </div>
      {notice && <p role="status" className="mb-4 rounded-lg bg-[var(--brand-soft)] px-4 py-3 text-sm font-medium text-[var(--brand-ink)]">{notice}</p>}

      <nav aria-label={t("Owner অংশ", "Platform sections")} className="mb-6 flex flex-wrap gap-1.5 pb-1">
        {([
          ["overview", t("সারসংক্ষেপ", "Overview")],
          ["restaurants", t("রেস্টুরেন্ট", "Restaurants")],
          ["alerts", `${t("সতর্কতা", "Alerts")}${data.expiringSoon.length + data.inactive.length + data.paymentDue.length ? ` (${data.expiringSoon.length + data.inactive.length + data.paymentDue.length})` : ""}`],
        ] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={tab === id}
            onClick={() => setTab(id)}
            className={`min-h-11 shrink-0 rounded-full px-4 py-2 text-sm font-semibold ${tab === id ? "bg-[var(--brand)] text-[var(--on-accent)]" : "bg-[var(--brand-soft)] text-[var(--brand-ink)]"}`}
          >
            {label}
          </button>
        ))}
        <button
          type="button"
          aria-label={t("আরো অপশন — subscription, payment", "More options — subscriptions, payments")}
          onClick={() => setMoreOpen(true)}
          className={`inline-flex min-h-11 shrink-0 items-center gap-1 rounded-full px-4 py-2 text-sm font-semibold ${
            tab === "subscriptions" || tab === "payments" ? "bg-[var(--brand)] text-[var(--on-accent)]" : "bg-[var(--brand-soft)] text-[var(--brand-ink)]"}`}
        >
          <MoreVertical size={16} aria-hidden /> {t("আরো", "More")}
        </button>
      </nav>
      <MoreSheet open={moreOpen} onClose={() => setMoreOpen(false)} title={t("আরো অপশন", "More options")}>
        <div className="space-y-1">
          <MoreItem icon={<Receipt size={21} aria-hidden />}
            label={t("Subscription", "Subscriptions")}
            hint={t("Plan, trial, মেয়াদ শেষের তারিখ", "Plans, trials, expiry dates")}
            onClick={() => { setMoreOpen(false); setTab("subscriptions"); }} />
          <MoreItem icon={<CreditCard size={21} aria-hidden />}
            label={t("পেমেন্টের ইতিহাস", "Payments")}
            hint={t("Subscription পেমেন্টের রেকর্ড", "Subscription payment records")}
            onClick={() => { setMoreOpen(false); setTab("payments"); }} />
          <MoreItem icon={<ShieldCheck size={21} aria-hidden />}
            label={t("Panel lock করুন", "Lock panel")}
            hint={t("আবার PIN দিয়ে ঢুকতে হবে।", "You will need the PIN to enter again.")}
            onClick={() => { setMoreOpen(false); onLock(); }} />
        </div>
      </MoreSheet>
      {(tab === "overview" || tab === "subscriptions") && (<>
      <section aria-label="Platform KPIs" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          [t("মোট রেস্টুরেন্ট", "Total restaurants"), String(data.kpis.totalRestaurants)],
          [t("Active / Trial", "Active / Trial"), `${data.kpis.active} / ${data.kpis.trial}`],
          [t("Expired / Suspended", "Expired / Suspended"), `${data.kpis.expired} / ${data.kpis.suspended}`],
          [t("MRR (active plan)", "MRR (active plans)"), money(data.kpis.mrr)],
          [t("আজকের অর্ডার (সব)", "Orders today (platform)"), String(data.kpis.todayOrders)],
          [t("আজকের বিক্রি (সব)", "Sales today (platform)"), money(data.tenants.reduce((sum, x) => sum + x.salesToday, 0))],
          ["Total sales processed", money(data.kpis.totalSalesProcessed)],
          ["Subscription revenue this month", money(data.kpis.subscriptionRevenueThisMonth)],
          ["Expiring in 7 days", String(data.expiringSoon.length)],
          ["Setup fees collected", money(data.kpis.setupFeesCollected)],
          ["Setup fees pending", money(data.kpis.setupFeesPending)],
        ].map(([label, value]) => (
          <div key={label} className="flex min-w-0 flex-col rounded-xl bg-[var(--brand)] p-4 text-[var(--on-accent)]">
            <p className="min-h-8 text-xs uppercase leading-4 tracking-widest opacity-75">{label}</p>
            <p className="mt-1 text-2xl font-bold">{value}</p>
          </div>
        ))}
      </section>

      {data.expiringSoon.length > 0 && (
        <section aria-label="Expiring soon" className="mt-6 rounded-xl border border-[var(--brand)] bg-[var(--brand-soft)] p-4">
          <h2 className="flex items-center gap-2 font-semibold text-[var(--brand-ink)]">
            <BellRing size={17} aria-hidden /> Advance payment due soon (pay before next cycle, next 7 days)
          </h2>
          <ul className="mt-2 space-y-1.5 text-sm">
            {data.expiringSoon.map((t) => (
              <li key={t.id} className="flex flex-wrap justify-between gap-2">
                <span><strong>{t.name}</strong> · {t.status === "trial" ? "free trial" : "paid cycle"} · {money(t.amount)} advance due</span>
                <span>pay before {dateLabel(t.payBeforeAt)} · {t.daysLeft} day{t.daysLeft === 1 ? "" : "s"} left</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {tab === "overview" && (
        <section aria-label="Growth" className="mt-6 rounded-xl border border-[var(--brand-line)] bg-white p-4">
          <h2 className="text-sm font-semibold text-[var(--brand-ink)]">Growth · signups by month</h2>
          <div className="mt-3 space-y-2 text-sm">
            {data.signupsByMonth.length === 0 && <p className="text-[var(--dim)]">No signups yet.</p>}
            {data.signupsByMonth.map((m) => {
              const max = Math.max(1, ...data.signupsByMonth.map((x) => x.count));
              return (
                <div key={m.month}>
                  <div className="flex justify-between"><span>{m.month}</span><strong>{m.count} restaurant{m.count === 1 ? "" : "s"}</strong></div>
                  <div className="mt-1 h-3 rounded bg-[var(--brand-soft)]"><div className="h-3 rounded bg-[var(--brand)]" style={{ width: `${(m.count / max) * 100}%` }} /></div>
                </div>
              );
            })}
          </div>
          {(data.inactive.length > 0 || data.paymentDue.length > 0) && (
            <p className="mt-3 text-sm font-medium text-[var(--brand-ink)]">
              {data.inactive.length} inactive (3+ days) · {data.paymentDue.length} payment due —{" "}
              <button type="button" onClick={() => setTab("alerts")} className="font-semibold underline">Alerts দেখুন</button>
            </p>
          )}
        </section>
      )}
      </>)}
      {tab === "alerts" && (
        <section aria-label="Platform alerts">
          <h2 className="font-serif-display text-2xl font-bold text-[var(--brand-ink)]">Alerts</h2>
          {data.expiringSoon.length === 0 && data.inactive.length === 0 && data.paymentDue.length === 0 && (
            <p className="mt-3 text-sm text-[var(--dim)]">সব ঠিক আছে — কোনো alert নেই।</p>
          )}
          <h3 className="mt-5 text-sm font-bold text-[var(--brand-ink)]">Advance payment due in 7 days (prepaid)</h3>
          {data.expiringSoon.length === 0 ? (
            <p className="mt-2 text-sm text-[var(--dim)]">No advance payments due in the next 7 days.</p>
          ) : (
            <ul className="mt-3 space-y-2">
              {data.expiringSoon.map((t) => (
                <li key={t.id} className="flex flex-wrap justify-between gap-2 rounded-xl border border-[var(--brand)] bg-[var(--brand-soft)] p-3.5 text-sm">
                  <span><strong>{t.name}</strong> · {t.status === "trial" ? "free trial" : "paid cycle"} · {money(t.amount)} advance due</span>
                  <span>pay before {dateLabel(t.payBeforeAt)} · {t.daysLeft} day{t.daysLeft === 1 ? "" : "s"} left</span>
                </li>
              ))}
            </ul>
          )}
          <h3 className="mt-6 text-sm font-bold text-[var(--brand-ink)]">Inactive 3+ days</h3>
          {data.inactive.length === 0 ? (
            <p className="mt-2 text-sm text-[var(--dim)]">সব restaurant active আছে।</p>
          ) : (
            <ul className="mt-2 space-y-2">
              {data.inactive.map((x) => (
                <li key={x.id} className="flex flex-wrap justify-between gap-2 rounded-xl border border-[var(--brand-line)] bg-white p-3.5 text-sm">
                  <span><strong>{x.name}</strong></span>
                  <span>Last active {dateLabel(x.lastActiveAt)} · {x.daysInactive} days inactive</span>
                </li>
              ))}
            </ul>
          )}
          <h3 className="mt-6 text-sm font-bold text-[var(--brand-ink)]">Printer size requests</h3>
          {data.printerRequests.length === 0 ? (
            <p className="mt-2 text-sm text-[var(--dim)]">কোনো printer size request নেই।</p>
          ) : (
            <ul className="mt-2 space-y-2">
              {data.printerRequests.map((x) => (
                <li key={x.id} className="rounded-xl border border-[var(--brand-line)] bg-white p-3.5 text-sm">
                  <strong>{x.restaurantName}</strong> · {x.sizeMm}mm
                  {x.printerModel ? ` · ${x.printerModel}` : ""}
                  {x.note ? ` · ${x.note}` : ""}
                  <span className="block text-xs text-[var(--dim)]">{fmtDT(x.createdAt)} · {x.status}</span>
                </li>
              ))}
            </ul>
          )}
          <HardwareAdminPanel pin={pin} onNotice={setNotice} />
          <BroadcastForm pin={pin} broadcasts={data.broadcasts} onNotice={setNotice} />
          <SuggestionInbox suggestions={data.suggestions} restaurantId={1} pin={pin}
            scope="platform"
            title="Ei Bhai site suggestions (anonymous)"
            emptyText="No site suggestions yet. Customers can suggest improvements for the Ei Bhai site/app anonymously from the customer More menu." />
          <h3 className="mt-6 text-sm font-bold text-[var(--brand-ink)]">Payment due</h3>
          {data.paymentDue.length === 0 ? (
            <p className="mt-2 text-sm text-[var(--dim)]">কোনো payment বাকি নেই।</p>
          ) : (
            <ul className="mt-2 space-y-2">
              {data.paymentDue.map((x, i) => (
                <li key={`${x.id}-${i}`} className="flex flex-wrap justify-between gap-2 rounded-xl border border-[var(--brand)] bg-[var(--brand-soft)] p-3.5 text-sm">
                  <span><strong>{x.name}</strong> · {x.reason}{x.payBeforeAt ? ` · pay before ${dateLabel(x.payBeforeAt)}` : ""}</span>
                  <strong>{money(x.amount)}</strong>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      {(tab === "restaurants" || tab === "subscriptions") && (
      <section aria-label="Restaurants" className="mt-2">
        <h2 className="font-serif-display text-2xl font-bold text-[var(--brand-ink)]">Restaurants</h2>
        <div className="mt-3 flex flex-wrap gap-2">
          <input
            aria-label="Search restaurants"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, slug, owner, phone, area…"
            className={`${inputCls} min-w-56 flex-1`}
          />
          <select aria-label="Filter by plan" value={planFilter} onChange={(e) => setPlanFilter(e.target.value as "all" | Plan)} className={inputCls}>
            <option value="all">All plans</option>
            <option value="starter">Basic</option>
            <option value="growth">Standard</option>
            <option value="pro">Premium</option>
          </select>
          <select aria-label="Filter by status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as "all" | Tenant["status"])} className={inputCls}>
            <option value="all">All statuses</option>
            <option value="trial">Trial</option>
            <option value="active">Active</option>
            <option value="expired">Expired</option>
            <option value="suspended">Suspended</option>
          </select>
          <select aria-label="Filter by city" value={cityFilter} onChange={(e) => setCityFilter(e.target.value)} className={inputCls}>
            <option value="all">All cities</option>
            {cities.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>

        <div className="mt-4 space-y-3">
          {filtered.length === 0 && <p className="text-sm text-[var(--dim)]">No restaurants match the filters.</p>}
          {filtered.map((t) => (
            <article key={t.id} className="rounded-xl border border-[var(--brand-line)] bg-white p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span
                    aria-hidden
                    className="font-serif-display flex h-11 w-11 shrink-0 items-center justify-center rounded-full font-bold text-white"
                    style={{ background: t.baseColor }}
                  >
                    {initials(t.name)}
                  </span>
                  <div>
                    <h3 className="font-serif-display text-lg font-bold text-[var(--brand-ink)]">{t.name}</h3>
                    <p className="text-sm text-[var(--dim)]">
                      eivhai.com/{t.slug} · {[t.area, t.city].filter(Boolean).join(", ")} · {t.ownerName} · {t.phone}
                    </p>
                  </div>
                </div>
                <span className="rounded-full bg-[var(--brand-soft)] px-3 py-1 text-xs font-bold text-[var(--brand-ink)]">
                  {planLabel(t.plan)} {money(t.planPrice)}/mo · {statusLabel(t.status)}
                </span>
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-4">
                <div><dt className="text-[var(--dim)]">Tables</dt><dd className="font-medium">{t.tableCount} / {t.maxTables}</dd></div>
                <div><dt className="text-[var(--dim)]">Orders today</dt><dd className="font-medium">{t.ordersToday}</dd></div>
                <div><dt className="text-[var(--dim)]">Sales today / month</dt><dd className="font-medium">{money(t.salesToday)} / {money(t.salesThisMonth)}</dd></div>
                <div><dt className="text-[var(--dim)]">Last active</dt><dd className="font-medium">{dateLabel(t.lastActiveAt)}</dd></div>
                <div><dt className="text-[var(--dim)]">Trial ends</dt><dd className="font-medium">{dateLabel(t.trialEndsAt)}</dd></div>
                <div><dt className="text-[var(--dim)]">Advance-paid until</dt><dd className="font-medium">{dateLabel(t.billing.cycleEndsAt)}</dd></div>
                <div><dt className="text-[var(--dim)]">Billing (prepaid)</dt><dd className="font-medium">{billingLabel(t.billing, (_bn, en) => en)}</dd></div>
                <div><dt className="text-[var(--dim)]">Next payment due before</dt><dd className="font-medium">{dateLabel(t.billing.payBeforeAt)}{t.billing.paidInAdvance ? " · paid in advance ✓" : ""}</dd></div>
                <div><dt className="text-[var(--dim)]">Setup fee</dt><dd className="font-medium">{money(t.setupFee)} · {t.setupFeePaid ? "paid" : "unpaid"}</dd></div>
                <div><dt className="text-[var(--dim)]">Referral code</dt><dd className="font-medium">{t.referralCode || "—"}{t.referralCreditMonths > 0 ? ` · ${t.referralCreditMonths} free month credit` : ""}</dd></div>
                {t.referredByCode && <div><dt className="text-[var(--dim)]">Referred by</dt><dd className="font-medium">{t.referredByCode}</dd></div>}
              </dl>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={subAction.isPending}
                  onClick={() => subAction.mutate({ restaurantId: t.id, action: "extend", months: 1 })}
                  className="rounded-lg bg-[var(--brand)] px-3.5 py-2 text-sm font-semibold text-[var(--on-accent)] disabled:opacity-50"
                >
                  Activate / extend 1 month
                </button>
                <span className="flex items-center gap-1.5">
                  <input
                    aria-label={`Setup fee amount for ${t.name}`}
                    {...FIELDS.setSetupFee.amount}
                    value={setupAmounts[t.id] ?? String(t.setupFee)}
                    onChange={(e) => setSetupAmounts({ ...setupAmounts, [t.id]: e.target.value })}
                    className="w-24 rounded-lg border border-[var(--brand-line)] px-2.5 py-2 text-sm"
                  />
                  <button type="button" disabled={setupFeeAction.isPending}
                    onClick={() => setupFeeAction.mutate({ restaurantId: t.id, amount: Number(setupAmounts[t.id] ?? t.setupFee) || 0, paid: true })}
                    className="rounded-lg bg-[var(--brand-soft)] px-3 py-2 text-sm font-semibold text-[var(--brand-ink)] disabled:opacity-50">
                    Setup fee paid
                  </button>
                  <button type="button" disabled={setupFeeAction.isPending}
                    onClick={() => setupFeeAction.mutate({ restaurantId: t.id, amount: Number(setupAmounts[t.id] ?? t.setupFee) || 0, paid: false })}
                    className="rounded-lg border border-[var(--brand-line)] px-3 py-2 text-sm font-medium disabled:opacity-50">
                    Unpaid
                  </button>
                </span>
                {t.status === "suspended" ? (
                  <button
                    type="button"
                    disabled={subAction.isPending}
                    onClick={() => subAction.mutate({ restaurantId: t.id, action: "reactivate", months: 1 })}
                    className="rounded-lg border border-[var(--brand)] px-3.5 py-2 text-sm font-semibold text-[var(--brand-ink)] disabled:opacity-50"
                  >
                    Reactivate
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={subAction.isPending}
                    onClick={() => subAction.mutate({ restaurantId: t.id, action: "suspend" })}
                    className="rounded-lg border border-[var(--brand-line)] px-3.5 py-2 text-sm font-medium disabled:opacity-50"
                  >
                    Suspend
                  </button>
                )}
                <label className="flex items-center gap-2 text-sm">
                  Plan
                  <select
                    aria-label={`Change plan for ${t.name}`}
                    value={t.plan}
                    onChange={(e) => subAction.mutate({
                      restaurantId: t.id, action: "changePlan", plan: e.target.value as Plan,
                    })}
                    className="rounded-lg border border-[var(--brand-line)] bg-white px-2.5 py-2"
                  >
                    <option value="starter">Basic</option>
                    <option value="growth">Standard</option>
                    <option value="pro">Premium</option>
                  </select>
                </label>
                <button
                  type="button"
                  aria-expanded={selectedId === t.id}
                  onClick={() => {
                    setSelectedId(selectedId === t.id ? null : t.id);
                    setPayAmount(String(t.planPrice));
                  }}
                  className="rounded-lg border border-[var(--brand)] px-3.5 py-2 text-sm font-semibold text-[var(--brand-ink)]"
                >
                  {selectedId === t.id ? "Hide detail" : "Detail & payment"}
                </button>
                <button
                  type="button"
                  onClick={() => onViewAs(t.id)}
                  className="rounded-lg border border-[var(--brand-line)] px-3.5 py-2 text-sm font-medium"
                >
                  View as customer
                </button>
              </div>

              {selectedId === t.id && selected && (
                <div className="mt-4 grid gap-4 border-t border-dashed border-[var(--brand-line)] pt-4 lg:grid-cols-2">
                  <div>
                    <h4 className="font-semibold text-[var(--brand-ink)]">Record subscription payment</h4>
                    <p className="mt-0.5 text-xs text-[var(--dim)]">
                      Prepaid: this payment buys the NEXT cycle (paying early stacks from the cycle end; paying in grace starts today). Manual record (bKash/Nagad/cash).
                      PortPos subscription billing comes later.
                    </p>
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      <div>
                        <label htmlFor="pay-amount" className="text-xs font-medium">Amount (৳)</label>
                        <input id="pay-amount" aria-label="Subscription payment amount" {...FIELDS.recordSubscriptionPayment.amount} value={payAmount} onChange={(e) => setPayAmount(e.target.value)} className={`${inputCls} w-full`} />
                      </div>
                      <div>
                        <label htmlFor="pay-method" className="text-xs font-medium">Method</label>
                        <select id="pay-method" aria-label="Subscription payment method" value={payMethod} onChange={(e) => setPayMethod(e.target.value as typeof payMethod)} className={`${inputCls} w-full`}>
                          <option value="bKash">bKash</option>
                          <option value="Nagad">Nagad</option>
                          <option value="Cash">Cash</option>
                          <option value="Bank">Bank</option>
                        </select>
                      </div>
                      <div>
                        <label htmlFor="pay-months" className="text-xs font-medium">Months</label>
                        <input id="pay-months" aria-label="Subscription months" {...FIELDS.recordSubscriptionPayment.months} value={payMonths} onChange={(e) => setPayMonths(e.target.value)} className={`${inputCls} w-full`} />
                      </div>
                      <div>
                        <label htmlFor="pay-note" className="text-xs font-medium">Note</label>
                        <input id="pay-note" aria-label="Subscription payment note" {...FIELDS.recordSubscriptionPayment.note} value={payNote} onChange={(e) => setPayNote(e.target.value)} placeholder="Txn id / reference" className={`${inputCls} w-full`} />
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={recordPay.isPending || !(Number(payAmount) >= 1)}
                      onClick={() => recordPay.mutate(t.id)}
                      className="mt-3 rounded-lg bg-[var(--brand)] px-5 py-2.5 font-semibold text-[var(--on-accent)] disabled:opacity-50"
                    >
                      {recordPay.isPending ? "Recording…" : "Record advance payment"}
                    </button>
                  </div>
                  <div>
                    <h4 className="font-semibold text-[var(--brand-ink)]">Read-only support view</h4>
                    {detail.isPending && <p className="mt-1 text-sm text-[var(--dim)]">Loading tenant detail…</p>}
                    {detail.data && (
                      <div className="mt-1 space-y-2 text-sm">
                        <p className="text-[var(--dim)]">
                          {detail.data.profile.ownerName} · {detail.data.profile.phone} ·{" "}
                          {detail.data.profile.address || detail.data.profile.area}, {detail.data.profile.city}
                          {detail.data.profile.openingHours ? ` · ${detail.data.profile.openingHours}` : ""}
                          {" · "}joined {dateLabel(detail.data.profile.createdAt)}
                        </p>
                        <p>
                          <strong className="text-[var(--brand-ink)]">Menu ({detail.data.menu.length}):</strong>{" "}
                          {detail.data.menu.slice(0, 8).map((m) => `${m.name} ${money(m.price)}`).join(", ")}
                          {detail.data.menu.length > 8 ? "…" : ""}
                        </p>
                        <div>
                          <strong className="text-[var(--brand-ink)]">Recent orders</strong>
                          <ul className="mt-1 space-y-1">
                            {detail.data.orders.slice(0, 6).map((o) => (
                              <li key={o.id} className="flex justify-between gap-2 border-b border-[var(--brand-soft)] py-1">
                                <span>
                                  {o.orderCode} · {o.orderType === "parcel" ? "Parcel" : `${tableName(o.tableNo)}`} · {o.status}
                                  {o.paid ? ` · paid (${o.paymentMethod})` : ""}
                                </span>
                                <strong>{money(o.total)}</strong>
                              </li>
                            ))}
                            {detail.data.orders.length === 0 && <li className="text-[var(--dim)]">No orders yet.</li>}
                          </ul>
                        </div>
                        <div>
                          <strong className="text-[var(--brand-ink)]">Recent bills</strong>
                          <ul className="mt-1 space-y-1">
                            {detail.data.bills.slice(0, 6).map((b) => (
                              <li key={b.id} className="flex justify-between gap-2 border-b border-[var(--brand-soft)] py-1">
                                <span>{b.invoiceNo} · {b.method}{b.provider === "portpos" ? " · PortPos" : ""}</span>
                                <strong>{money(b.total)}</strong>
                              </li>
                            ))}
                            {detail.data.bills.length === 0 && <li className="text-[var(--dim)]">No bills yet.</li>}
                          </ul>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </article>
          ))}
        </div>
      </section>

      )}
      {(tab === "payments" || tab === "subscriptions") && (
      <section aria-label="Subscription payment history" className="mt-8">
        <h2 className="font-serif-display text-2xl font-bold text-[var(--brand-ink)]">Subscription payments</h2>
        <div className="mt-3 space-y-2">
          {data.subscriptionPayments.length === 0 && (
            <p className="text-sm text-[var(--dim)]">No subscription payments recorded yet.</p>
          )}
          {data.subscriptionPayments.map((p) => (
            <article key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--brand-line)] bg-white p-3.5 text-sm">
              <div>
                <strong className="text-[var(--brand-ink)]">{p.restaurantName}</strong>
                <p className="text-[var(--dim)]">
                  {p.method} · {p.months} month{p.months === 1 ? "" : "s"}
                  {p.note ? ` · ${p.note}` : ""} ·{" "}
                  {fmtDT(p.createdAt)}
                </p>
              </div>
              <strong>{money(p.amount)}</strong>
            </article>
          ))}
        </div>
      </section>
      )}
    </main>
  );
}

/* ---------------- Public restaurant profile (/r/<slug>) ---------------- */

function BroadcastForm({ pin, broadcasts, onNotice }: {
  pin: string;
  broadcasts: Array<{ id: number; title: string; body: string; createdAt: string }>;
  onNotice: (s: string) => void;
}) {
  const queryClient = useQueryClient();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [formError, setFormError] = useState("");
  const send = useMutation({
    mutationFn: () => api.sendBroadcast({ pin, title: title.trim(), body: body.trim() }),
    onSuccess: () => { setTitle(""); setBody(""); onNotice("Announcement সব manager dashboard-এ পাঠানো হয়েছে।"); },
    onError: (e) => onNotice(e instanceof Error ? e.message : "Announcement পাঠানো যায়নি।"),
    onSettled: () => queryClient.invalidateQueries(),
  });
  const inputCls = "w-full rounded-lg border border-[var(--brand-line)] bg-white px-3 py-2.5";
  return (
    <section aria-label="Broadcast to managers" className="mt-8 rounded-xl border border-[var(--brand-line)] bg-white p-5">
      <h3 className="font-serif-display text-xl font-bold text-[var(--brand-ink)]">
        সব manager-কে announcement পাঠান
      </h3>
      <p className="mt-1 text-sm text-[var(--dim)]">
        Maintenance, নতুন feature বা offer — প্রতিটা restaurant-এর manager dashboard-এ দেখাবে।
      </p>
      <form
        className="mt-3 grid gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!title.trim()) { setFormError("Announcement-এর title দিন।"); return; }
          if (!body.trim()) { setFormError("Announcement-এর বিবরণ দিন।"); return; }
          setFormError("");
          send.mutate();
        }}
      >
        <div>
          <label htmlFor="bc-title" className="text-sm font-medium">Title</label>
          <input id="bc-title" aria-label="Broadcast title" {...FIELDS.sendBroadcast.title} value={title}
            onChange={(e) => setTitle(e.target.value)} className={inputCls}
            placeholder="যেমন: আজ রাতে ১০ মিনিট maintenance" />
        </div>
        <div>
          <label htmlFor="bc-body" className="text-sm font-medium">বিবরণ</label>
          <textarea id="bc-body" aria-label="Broadcast message" {...FIELDS.sendBroadcast.body} value={body}
            onChange={(e) => setBody(e.target.value)} className={inputCls} rows={3}
            placeholder="Manager-দের যা জানাতে চান…" />
        </div>
        {formError && <p role="alert" className="text-sm font-medium text-[#b91c1c]">{formError}</p>}
        <button type="submit" disabled={send.isPending}
          className="min-h-12 rounded-lg bg-[var(--brand)] py-3 font-semibold text-[var(--on-accent)] disabled:opacity-50">
          {send.isPending ? "পাঠানো হচ্ছে…" : "সব manager-কে পাঠান"}
        </button>
      </form>
      {broadcasts.length > 0 && (
        <ul className="mt-4 space-y-2 text-sm">
          {broadcasts.map((b) => (
            <li key={b.id} className="rounded-lg bg-[var(--brand-soft)] px-3 py-2">
              <strong className="text-[var(--brand-ink)]">{b.title}</strong> · {b.body}
              <span className="block text-xs text-[var(--dim)]">{fmtDT(b.createdAt)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function ProfileView({
  restaurantId, onBrand, onOrder,
}: {
  restaurantId: number;
  onBrand: (b: CustomerState["brand"]) => void;
  onOrder: (parcelMode: boolean) => void;
}) {
  const state = useQuery({
    queryKey: ["public-profile", restaurantId],
    queryFn: () => api.getPublicProfile({ restaurantId }),
    refetchInterval: 30000,
  });
  const data = state.data;
  useEffect(() => { if (data) onBrand(data.brand); }, [data?.brand.restaurantName, data?.brand.baseColor]); // eslint-disable-line
  if (state.isPending) return <main className="px-4 py-16 text-center text-[var(--dim)]">Loading restaurant profile…</main>;
  if (state.error || !data) {
    return (
      <main className="px-4 py-16 text-center">
        <p>{state.error instanceof Error ? state.error.message : "Profile could not be loaded."}</p>
        <button type="button" onClick={() => state.refetch()} className="mt-3 rounded-lg bg-[var(--brand)] px-4 py-2 text-[var(--on-accent)]">
          Try again
        </button>
      </main>
    );
  }
  const { brand, tenant, menu, charity } = data;
  return (
    <main className="mx-auto max-w-3xl px-4 pb-16">
      <section className="border-b border-[var(--brand-line)] py-10 text-center">
        <div className="flex justify-center">
          <LogoMark name={brand.restaurantName} logoUrl={brand.logoUrl} size={80} />
        </div>
        <h1 className="font-serif-display mt-3 text-4xl font-bold text-[var(--brand-ink)]">
          {brand.restaurantName}
        </h1>
        {brand.tagline && <p className="mt-1 italic text-[var(--dim)]">{brand.tagline}</p>}
        <p className="mt-2 text-sm text-[var(--dim)]">
          {[brand.address, brand.area, brand.city].filter(Boolean).join(", ") || brand.location}
        </p>
        <p className="mt-3 flex flex-wrap items-center justify-center gap-2">
          <OpenBadge brand={brand} />
          <span className="rounded-full bg-[var(--brand-soft)] px-3 py-1 text-xs font-bold text-[var(--brand-ink)]">
            eivhai.com/{brand.slug}
          </span>
        </p>
        <p className="mt-3 flex flex-wrap justify-center gap-x-4 text-sm">
          {brand.phone && <span className="text-[var(--dim)]">{brand.phone}</span>}
          {brand.facebookUrl && (
            <a href={brand.facebookUrl} target="_blank" rel="noreferrer" className="font-semibold text-[var(--brand)] underline">
              Facebook page
            </a>
          )}
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <button
            type="button"
            onClick={() => onOrder(true)}
            className="rounded-xl bg-[var(--brand)] px-6 py-3.5 font-semibold text-[var(--on-accent)]"
          >
            Parcel order করুন
          </button>
          <button
            type="button"
            onClick={() => onOrder(false)}
            className="rounded-xl border border-[var(--brand)] bg-white px-6 py-3.5 font-semibold text-[var(--brand-ink)]"
          >
            Dine-in menu দেখুন
          </button>
          <button
            type="button"
            aria-label={`Share ${brand.restaurantName}`}
            onClick={() => {
              const text = `${brand.restaurantName}${brand.tagline ? ` — ${brand.tagline}` : ""} · ${[brand.area, brand.city].filter(Boolean).join(", ")} · /r/${brand.slug}`;
              if (navigator.share) void navigator.share({ title: brand.restaurantName, text }).catch(() => {});
              else void navigator.clipboard?.writeText(text).catch(() => {});
            }}
            className="rounded-xl border border-[var(--brand-line)] bg-white px-6 py-3.5 font-semibold text-[var(--brand-ink)]"
          >
            শেয়ার করুন
          </button>
        </div>
        <p className="mt-3 text-sm text-[var(--dim)]">
          Dine-in: টেবিলে বসে QR scan করুন ({tenant.tableCount}টি টেবিল)।
          Parcel: reception-এর QR scan করুন বা উপরের বাটনে order করুন — login লাগবে না।
          {!brand.openNow && brand.allowPreorder
            ? " এখন বন্ধ, তবে opening time-এর জন্য parcel pre-order করা যাবে।"
            : ""}
        </p>
      </section>

      <section aria-label="Opening hours" className="mt-8 rounded-xl border border-[var(--brand-line)] bg-white p-5">
        <h2 className="font-serif-display text-2xl font-bold text-[var(--brand-ink)]">Opening hours</h2>
        <div className="mt-3">
          <HoursTable brand={brand} />
        </div>
      </section>

      {charity.enabled && (
        <section aria-label="Charity board" className="mt-8 rounded-xl border border-dashed border-[var(--brand)] bg-[var(--brand-soft)] p-5">
          <h2 className="font-serif-display text-2xl font-bold text-[var(--brand-ink)]">{charity.fundName}</h2>
          <p className="mt-1 text-sm text-[var(--dim)]">{charity.message}</p>
          <div className="mt-3 grid grid-cols-3 gap-3 text-center">
            <div className="rounded-lg bg-white px-2 py-3">
              <p className="text-lg font-bold text-[var(--brand-ink)]">{money(charity.collected)}</p>
              <p className="text-xs text-[var(--dim)]">মোট অনুদান</p>
            </div>
            <div className="rounded-lg bg-white px-2 py-3">
              <p className="text-lg font-bold text-[var(--brand-ink)]">{charity.mealsServed} জন</p>
              <p className="text-xs text-[var(--dim)]">খাওয়ানো হয়েছে</p>
            </div>
            <div className="rounded-lg bg-white px-2 py-3">
              <p className="text-lg font-bold text-[var(--brand-ink)]">{money(charity.balance)}</p>
              <p className="text-xs text-[var(--dim)]">Fund balance</p>
            </div>
          </div>
          {charity.spending.length > 0 && (
            <ul className="mt-3 space-y-1 text-sm">
              {charity.spending.slice(0, 5).map((x) => (
                <li key={x.id} className="flex flex-wrap justify-between gap-2">
                  <span>{x.spendDate} · {x.meals} জনকে খাবার{x.note ? ` · ${x.note}` : ""}</span>
                  <strong className="text-[var(--brand-ink)]">{money(x.amount)}</strong>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-2 text-xs text-[var(--dim)]">Bill দেওয়ার সময় চাইলে অনুদান যোগ করতে পারবেন — সম্পূর্ণ ঐচ্ছিক।</p>
        </section>
      )}
      <BookingForm restaurantId={restaurantId} brandName={brand.restaurantName} tables={data.tables} />

      <section aria-label="Menu preview" className="mt-8">
        <h2 className="font-serif-display text-2xl font-bold text-[var(--brand-ink)]">Menu</h2>
        {menu.length === 0 && <p className="mt-2 text-sm text-[var(--dim)]">Menu is being prepared.</p>}
        <div className="mt-3 space-y-2">
          {menu.map((m) => (
            <article
              key={m.id}
              className={`flex items-start justify-between gap-4 rounded-xl border border-[var(--brand-line)] bg-white p-4 ${m.available ? "" : "opacity-50"}`}
            >
              {m.imageUrl && (
                <img src={m.imageUrl} alt={m.name} loading="lazy" onError={(e) => { e.currentTarget.style.display = "none"; }} className="h-[72px] w-[72px] shrink-0 rounded-xl object-cover" />
              )}
              <div className="min-w-0 flex-1">
                <h3 className="font-serif-display text-lg font-bold text-[var(--brand-ink)]">{m.name}</h3>
                <p className="text-sm text-[var(--dim)]">{m.description}</p>
                <p className="mt-1 flex items-center gap-3 text-xs text-[var(--dim)]">
                  <span className="inline-flex items-center gap-1"><Star size={12} aria-hidden /> {m.rating.toFixed(1)}</span>
                  <span className="inline-flex items-center gap-1"><Clock size={12} aria-hidden /> {m.prepMinutes} min</span>
                  <span>{categoryLabel(m.category)}</span>
                  {!m.available && <span className="font-semibold">Unavailable</span>}
                </p>
              </div>
              <p className="shrink-0 font-semibold text-[var(--brand-ink)]">{money(m.price)}</p>
            </article>
          ))}
        </div>
      </section>
    </main>
  );
}

function BookingForm({
  restaurantId, brandName, tables,
}: {
  restaurantId: number;
  brandName: string;
  tables: Array<{ tableNo: number; tableId: string; floorLabel: string; seats: number }>;
}) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState({
    name: "", phone: "", date: "", time: "19:00", guests: "2",
    occasion: "", preferredTable: "", surprise: false,
  });
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [doneAt, setDoneAt] = useState("");
  const nowTick = useNowTick(!!doneAt);
  const submit = useMutation({
    mutationFn: () => api.createBooking({
      restaurantId,
      customerName: form.name.trim(),
      customerPhone: form.phone.trim(),
      bookingDate: form.date,
      bookingTime: form.time,
      guests: Number(form.guests) || 2,
      occasion: form.occasion.trim(),
      surprise: form.surprise,
      preferredTable: form.preferredTable ? Number(form.preferredTable) : null,
    }),
    onSuccess: (r) => {
      setDone(r.message);
      setDoneAt(`${form.date}T${form.time}:00+06:00`);
      setError("");
      setForm({ name: "", phone: "", date: "", time: "19:00", guests: "2", occasion: "", preferredTable: "", surprise: false });
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Booking request could not be sent."),
    onSettled: () => queryClient.invalidateQueries(),
  });
  const inputCls = "w-full rounded-lg border border-[var(--brand-line)] bg-white px-3 py-2.5";
  return (
    <section aria-label="Table pre-booking" className="mt-8 rounded-xl border border-[var(--brand-line)] bg-white p-5">
      <h2 className="font-serif-display text-2xl font-bold text-[var(--brand-ink)]">Table pre-book করুন</h2>
      <p className="mt-1 text-sm text-[var(--dim)]">
        Request পাঠান — {brandName} থেকে ফোনে কল করে confirm করা হবে। কোনো login লাগবে না।
      </p>
      {done ? (
        <div role="status" className="mt-4 rounded-lg bg-[var(--brand-soft)] px-4 py-3 font-medium text-[var(--brand-ink)]">
          <p>{done}</p>
          {doneAt && new Date(doneAt).getTime() > nowTick && (
            <p className="mt-1 text-sm">
              Booking-এর আর বাকি{" "}
              <strong>
                {Math.floor((new Date(doneAt).getTime() - nowTick) / 86400000)} দিন{" "}
                {Math.floor(((new Date(doneAt).getTime() - nowTick) % 86400000) / 3600000)} ঘণ্টা{" "}
                {Math.floor(((new Date(doneAt).getTime() - nowTick) % 3600000) / 60000)} মিনিট
              </strong>
              {" "}· {fmtDT(doneAt)}
            </p>
          )}
          {doneAt && (
            <button
              type="button"
              onClick={() => {
                const start = new Date(doneAt);
                const end = new Date(start.getTime() + 2 * 3600000);
                const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").split(".")[0] + "Z";
                const ics = [
                  "BEGIN:VCALENDAR", "VERSION:2.0", "BEGIN:VEVENT",
                  `DTSTART:${stamp(start)}`, `DTEND:${stamp(end)}`,
                  `SUMMARY:Table booking — ${brandName}`,
                  `DESCRIPTION:${done}`,
                  "END:VEVENT", "END:VCALENDAR",
                ].join("\r\n");
                downloadBlob(new Blob([ics], { type: "text/calendar" }), "table-booking.ics");
              }}
              className="mt-3 min-h-11 rounded-lg bg-[var(--brand)] px-4 py-2 font-semibold text-[var(--on-accent)]"
            >
              Calendar-এ যোগ করুন (.ics)
            </button>
          )}
        </div>
      ) : (
        <form
          className="mt-4 grid gap-3 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!form.name.trim()) { setError("আপনার নাম দিন।"); return; }
            if (form.phone.trim().length < 6) { setError("সঠিক ফোন নম্বর দিন — এই নম্বরে কল করে confirm করা হবে।"); return; }
            if (!form.date) { setError("Booking-এর তারিখ বেছে নিন।"); return; }
            if (!form.time) { setError("Booking-এর সময় বেছে নিন।"); return; }
            setError("");
            submit.mutate();
          }}
        >
          <div>
            <label htmlFor="bk-name" className="text-sm font-medium">Your name *</label>
            <input id="bk-name" aria-label="Your name for booking" {...FIELDS.createBooking.customerName} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={inputCls} placeholder="e.g. Farhana" />
          </div>
          <div>
            <label htmlFor="bk-phone" className="text-sm font-medium">Phone number *</label>
            <input id="bk-phone" aria-label="Phone number for booking" {...FIELDS.createBooking.customerPhone} inputMode="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className={inputCls} placeholder="01XXXXXXXXX" />
          </div>
          <div>
            <label htmlFor="bk-date" className="text-sm font-medium">Date *</label>
            <input id="bk-date" aria-label="Booking date" type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} className={inputCls} />
          </div>
          <div>
            <label htmlFor="bk-time" className="text-sm font-medium">Time *</label>
            <input id="bk-time" aria-label="Booking time" type="time" value={form.time} onChange={(e) => setForm({ ...form, time: e.target.value })} className={inputCls} />
          </div>
          <div>
            <label htmlFor="bk-guests" className="text-sm font-medium">Guests</label>
            <input id="bk-guests" aria-label="Number of guests" {...FIELDS.createBooking.guests} value={form.guests} onChange={(e) => setForm({ ...form, guests: e.target.value })} className={inputCls} />
          </div>
          <div>
            <label htmlFor="bk-table" className="text-sm font-medium">Preferred table (optional)</label>
            <select id="bk-table" aria-label="Preferred table" value={form.preferredTable} onChange={(e) => setForm({ ...form, preferredTable: e.target.value })} className={inputCls}>
              <option value="">Any table</option>
              {tables.map((t) => (
                <option key={t.tableNo} value={t.tableNo}>
                  Table {t.tableId}{t.floorLabel ? ` · ${t.floorLabel}` : ""} · {t.seats} seats
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="bk-occasion" className="text-sm font-medium">Occasion (optional)</label>
            <select id="bk-occasion" aria-label="Booking occasion" value={form.occasion} onChange={(e) => setForm({ ...form, occasion: e.target.value })} className={inputCls}>
              <option value="">Just a meal</option>
              <option value="Birthday">Birthday</option>
              <option value="Anniversary">Anniversary</option>
              <option value="Family dinner">Family dinner</option>
              <option value="Business meal">Business meal</option>
              <option value="Date">Date</option>
            </select>
          </div>
          <label className="flex items-end gap-2 pb-2 text-sm font-medium">
            <input type="checkbox" checked={form.surprise} onChange={(e) => setForm({ ...form, surprise: e.target.checked })} className="h-4 w-4 accent-[var(--brand)]" />
            Keep it a surprise (manager will note the table)
          </label>
          {error && <p role="alert" className="text-sm font-medium text-[var(--brand-ink)] sm:col-span-2">{error}</p>}
          <button
            type="submit"
            disabled={submit.isPending}
            className="rounded-lg bg-[var(--brand)] py-3 font-semibold text-[var(--on-accent)] disabled:opacity-50 sm:col-span-2"
          >
            {submit.isPending ? "Sending request…" : "Send booking request"}
          </button>
        </form>
      )}
    </section>
  );
}

function BookingsInbox({
  restaurantId, pin, data, onNotice,
}: {
  restaurantId: number;
  pin: string;
  data: ManagerState;
  onNotice: (s: string) => void;
}) {
  const queryClient = useQueryClient();
  const [reschedule, setReschedule] = useState<Record<number, { date: string; time: string }>>({});
  const update = useMutation({
    mutationFn: (args: {
      bookingId: number;
      status: "pending" | "confirmed" | "declined" | "completed" | "no_show";
      bookingDate?: string;
      bookingTime?: string;
    }) => api.updateBookingStatus({ restaurantId, pin, ...args }),
    onSuccess: (_r, args) => onNotice(
      args.status === "confirmed"
        ? "Booking confirmed — call the customer to let them know."
        : args.status === "declined"
          ? "Booking declined — call the customer to let them know."
          : "Booking updated.",
    ),
    onError: (e) => onNotice(e instanceof Error ? e.message : "Could not update the booking."),
    onSettled: () => queryClient.invalidateQueries(),
  });
  const sorted = [...data.bookings].sort((a, b) =>
    `${a.bookingDate} ${a.bookingTime}`.localeCompare(`${b.bookingDate} ${b.bookingTime}`));
  const statusText: Record<string, string> = {
    pending: "New request", confirmed: "Confirmed", declined: "Declined",
    completed: "Completed", no_show: "No-show",
  };
  return (
    <section aria-label="Booking requests" className="mt-10">
      <h2 className="font-serif-display flex items-center gap-2 text-2xl font-bold text-[var(--brand-ink)]">
        Booking requests
        {data.pendingBookings > 0 && (
          <span className="rounded-full bg-[var(--brand)] px-2.5 py-0.5 text-xs font-bold text-[var(--on-accent)]">
            {data.pendingBookings} new
          </span>
        )}
      </h2>
      <p className="mt-1 text-sm text-[var(--dim)]">
        Guests request from the public profile page — call them to confirm, then mark the status here.
      </p>
      <div className="mt-3 space-y-2">
        {sorted.length === 0 && <p className="text-sm text-[var(--dim)]">No booking requests yet.</p>}
        {sorted.map((b) => {
          const rs = reschedule[b.id] ?? { date: b.bookingDate, time: b.bookingTime };
          return (
            <article key={b.id} className="rounded-xl border border-[var(--brand-line)] bg-white p-3.5 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong className="text-[var(--brand-ink)]">
                  {b.bookingCode}
                  {b.status === "pending" && (
                    <span className="ml-2 rounded-full bg-[var(--brand)] px-2 py-0.5 text-xs font-bold uppercase tracking-wide text-[var(--on-accent)]">
                      New
                    </span>
                  )}
                </strong>
                <span className="rounded-full bg-[var(--brand-soft)] px-2.5 py-1 text-xs font-bold text-[var(--brand-ink)]">
                  {statusText[b.status] ?? b.status}
                </span>
              </div>
              <p className="mt-1 text-[var(--dim)]">
                {b.customerName} · {b.customerPhone} · {b.guests} guest{b.guests === 1 ? "" : "s"}
                {" · "}{fmtDT(`${b.bookingDate}T${b.bookingTime}:00`)}
                {b.preferredTable ? ` · prefers ${tableName(b.preferredTable)}` : ""}
                {b.occasion ? ` · ${b.occasion}` : ""}{b.surprise ? " · SURPRISE — table note" : ""}
              </p>
              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                <a
                  href={`tel:${b.customerPhone.replace(/[^+\d]/g, "")}`}
                  className="rounded-lg bg-[var(--brand)] px-3.5 py-2 font-semibold text-[var(--on-accent)]"
                >
                  Call {b.customerPhone}
                </a>
                {b.status === "pending" && (
                  <>
                    <button
                      type="button"
                      disabled={update.isPending}
                      onClick={() => update.mutate({ bookingId: b.id, status: "confirmed" })}
                      className="rounded-lg border border-[var(--brand)] px-3.5 py-2 font-semibold text-[var(--brand-ink)] disabled:opacity-50"
                    >
                      Confirm
                    </button>
                    <button
                      type="button"
                      disabled={update.isPending}
                      onClick={() => update.mutate({ bookingId: b.id, status: "declined" })}
                      className="rounded-lg border border-[var(--brand-line)] px-3.5 py-2 font-medium disabled:opacity-50"
                    >
                      Decline
                    </button>
                  </>
                )}
                {b.status === "confirmed" && (
                  <>
                    <button
                      type="button"
                      disabled={update.isPending}
                      onClick={() => update.mutate({ bookingId: b.id, status: "completed" })}
                      className="rounded-lg border border-[var(--brand)] px-3.5 py-2 font-semibold text-[var(--brand-ink)] disabled:opacity-50"
                    >
                      Completed
                    </button>
                    <button
                      type="button"
                      disabled={update.isPending}
                      onClick={() => update.mutate({ bookingId: b.id, status: "no_show" })}
                      className="rounded-lg border border-[var(--brand-line)] px-3.5 py-2 font-medium disabled:opacity-50"
                    >
                      No-show
                    </button>
                  </>
                )}
              </div>
              {(b.status === "pending" || b.status === "confirmed") && (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <label className="text-xs font-medium" htmlFor={`rs-date-${b.id}`}>Reschedule</label>
                  <input
                    id={`rs-date-${b.id}`}
                    aria-label={`Reschedule date for ${b.bookingCode}`}
                    type="date"
                    value={rs.date}
                    onChange={(e) => setReschedule((prev) => ({ ...prev, [b.id]: { ...rs, date: e.target.value } }))}
                    className="rounded-lg border border-[var(--brand-line)] bg-white px-2.5 py-2"
                  />
                  <input
                    aria-label={`Reschedule time for ${b.bookingCode}`}
                    type="time"
                    value={rs.time}
                    onChange={(e) => setReschedule((prev) => ({ ...prev, [b.id]: { ...rs, time: e.target.value } }))}
                    className="rounded-lg border border-[var(--brand-line)] bg-white px-2.5 py-2"
                  />
                  <button
                    type="button"
                    disabled={update.isPending || (rs.date === b.bookingDate && rs.time === b.bookingTime)}
                    onClick={() => update.mutate({
                      bookingId: b.id,
                      status: b.status === "pending" ? "confirmed" : b.status,
                      bookingDate: rs.date,
                      bookingTime: rs.time,
                    })}
                    className="rounded-lg border border-[var(--brand)] px-3.5 py-2 font-semibold text-[var(--brand-ink)] disabled:opacity-50"
                  >
                    Reschedule &amp; confirm
                  </button>
                </div>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}

/* ---------------- Expenses (manager only) ---------------- */

const EXPENSE_CATEGORIES = [
  "Raw materials", "Shop rent", "Electricity", "Gas", "Water",
  "Staff salary", "Internet", "Marketing", "Maintenance", "Other",
] as const;

function OffersManager({ restaurantId, pin, data, onNotice }: {
  restaurantId: number; pin: string; data: ManagerState; onNotice: (s: string) => void;
}) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState({
    title: "", code: "", kind: "percent", value: "10", minOrder: "0",
    validFrom: "", validTo: "", autoApply: false,
  });
  const save = useMutation({
    mutationFn: () => api.saveOffer({
      restaurantId, pin, title: form.title.trim(), code: form.code.trim(),
      kind: form.kind as "percent" | "flat" | "free_item",
      value: Number(form.value) || 0, minOrder: Number(form.minOrder) || 0,
      validFrom: form.validFrom, validTo: form.validTo, autoApply: form.autoApply, active: true,
    }),
    onSuccess: () => { onNotice("Offer saved — customers see it on the menu and bill."); setForm({ title: "", code: "", kind: "percent", value: "10", minOrder: "0", validFrom: "", validTo: "", autoApply: false }); },
    onError: (e) => onNotice(e instanceof Error ? e.message : "Could not save the offer."),
    onSettled: () => queryClient.invalidateQueries(),
  });
  const remove = useMutation({
    mutationFn: (id: number) => api.deleteOffer({ restaurantId, pin, id }),
    onSuccess: () => onNotice("Offer removed."),
    onError: (e) => onNotice(e instanceof Error ? e.message : "Could not remove the offer."),
    onSettled: () => queryClient.invalidateQueries(),
  });
  const toggleActive = useMutation({
    mutationFn: (o: ManagerState["offers"][number]) => api.saveOffer({
      restaurantId, pin, id: o.id, title: o.title, code: o.code, kind: o.kind,
      value: o.value, minOrder: o.minOrder, validFrom: o.validFrom, validTo: o.validTo,
      autoApply: o.autoApply, active: !o.active,
    }),
    onError: (e) => onNotice(e instanceof Error ? e.message : "Could not update the offer."),
    onSettled: () => queryClient.invalidateQueries(),
  });
  const inputCls = "w-full rounded-lg border border-[var(--brand-line)] bg-white px-3 py-2.5";
  return (
    <section aria-label="Offers and coupons" className="mt-10">
      <h2 className="font-serif-display text-2xl font-bold text-[var(--brand-ink)]">Offers & coupons</h2>
      <div className="mt-3 space-y-2">
        {data.offers.length === 0 && <p className="text-sm text-[var(--dim)]">No offers yet — create one below.</p>}
        {data.offers.map((o) => (
          <article key={o.id} className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--brand-line)] bg-white p-3.5 text-sm ${o.active ? "" : "opacity-55"}`}>
            <div className="min-w-0">
              <strong className="text-[var(--brand-ink)]">{o.title}</strong>
              <p className="text-[var(--dim)]">
                {o.kind === "percent" ? `${o.value}% off` : o.kind === "flat" ? `${money(o.value)} off` : `Free item value ${money(o.value)}`}
                {o.code ? ` · code ${o.code}` : ""}{o.autoApply ? " · auto-apply" : ""}
                {o.minOrder > 0 ? ` · min order ${money(o.minOrder)}` : ""}
                {o.validFrom || o.validTo ? ` · ${o.validFrom || "…"} → ${o.validTo || "…"}` : ""}
                {` · used ${o.usageCount}×`}
              </p>
            </div>
            <div className="flex shrink-0 gap-1.5">
              <button type="button" aria-pressed={o.active} onClick={() => toggleActive.mutate(o)}
                className="rounded-lg bg-[var(--brand-soft)] px-3 py-2 text-xs font-semibold text-[var(--brand-ink)]">
                {o.active ? "Active" : "Off"}
              </button>
              <DangerButton label={<Trash2 size={15} aria-hidden />} confirmLabel={`Delete offer ${o.title}`}
                onConfirm={() => remove.mutate(o.id)}
                className="flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-[var(--brand-line)] text-[var(--brand-ink)]" />
            </div>
          </article>
        ))}
      </div>
      <form
        className="mt-4 grid gap-3 rounded-xl border border-[var(--brand-line)] bg-white p-4 sm:grid-cols-2"
        onSubmit={(e) => { e.preventDefault(); if (form.title.trim()) save.mutate(); }}
      >
        <div className="sm:col-span-2">
          <label htmlFor="offer-title" className="text-sm font-medium">Offer title *</label>
          <input id="offer-title" aria-label="Offer title" {...FIELDS.saveOffer.title} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className={inputCls} placeholder="e.g. 10% off above ৳500" />
        </div>
        <div>
          <label htmlFor="offer-kind" className="text-sm font-medium">Type</label>
          <select id="offer-kind" aria-label="Offer type" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })} className={inputCls}>
            <option value="percent">% off</option>
            <option value="flat">Flat ৳ off</option>
            <option value="free_item">Free item / dessert value</option>
          </select>
        </div>
        <div>
          <label htmlFor="offer-value" className="text-sm font-medium">{form.kind === "percent" ? "Percent %" : "Value ৳"}</label>
          <input id="offer-value" aria-label="Offer value" {...FIELDS.saveOffer.value} value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} className={inputCls} />
        </div>
        <div>
          <label htmlFor="offer-code" className="text-sm font-medium">Coupon code (optional)</label>
          <input id="offer-code" aria-label="Coupon code" {...FIELDS.saveOffer.code} value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} className={`${inputCls} uppercase`} placeholder="WELCOME10" />
        </div>
        <div>
          <label htmlFor="offer-min" className="text-sm font-medium">Minimum order ৳</label>
          <input id="offer-min" aria-label="Minimum order" {...FIELDS.saveOffer.minOrder} value={form.minOrder} onChange={(e) => setForm({ ...form, minOrder: e.target.value })} className={inputCls} />
        </div>
        <div>
          <label htmlFor="offer-from" className="text-sm font-medium">Valid from</label>
          <input id="offer-from" aria-label="Valid from date" type="date" value={form.validFrom} onChange={(e) => setForm({ ...form, validFrom: e.target.value })} className={inputCls} />
        </div>
        <div>
          <label htmlFor="offer-to" className="text-sm font-medium">Valid to</label>
          <input id="offer-to" aria-label="Valid to date" type="date" value={form.validTo} onChange={(e) => setForm({ ...form, validTo: e.target.value })} className={inputCls} />
        </div>
        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" checked={form.autoApply} onChange={(e) => setForm({ ...form, autoApply: e.target.checked })} className="h-4 w-4 accent-[var(--brand)]" />
          Auto-apply (no code needed)
        </label>
        <button type="submit" disabled={save.isPending || !form.title.trim()}
          className="rounded-lg bg-[var(--brand)] py-2.5 font-semibold text-[var(--on-accent)] disabled:opacity-50">
          {save.isPending ? "Saving…" : "Create offer"}
        </button>
      </form>
    </section>
  );
}

function StockManager({ restaurantId, pin, data, onNotice }: {
  restaurantId: number; pin: string; data: ManagerState; onNotice: (s: string) => void;
}) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState({ name: "", qty: "", unit: "kg", threshold: "", unitPrice: "" });
  const [adjust, setAdjust] = useState<Record<number, string>>({});
  const save = useMutation({
    mutationFn: () => api.saveStockItem({
      restaurantId, pin, name: form.name.trim(), qty: Number(form.qty) || 0,
      unit: form.unit.trim() || "kg", threshold: Number(form.threshold) || 0,
     unitPrice: Number(form.unitPrice) || 0 }),
    onSuccess: () => { onNotice("Stock item saved."); setForm({ name: "", qty: "", unit: "kg", threshold: "", unitPrice: "" }); },
    onError: (e) => onNotice(e instanceof Error ? e.message : "Could not save stock."),
    onSettled: () => queryClient.invalidateQueries(),
  });
  const adjustStock = useMutation({
    mutationFn: (args: { id: number; delta: number }) => api.adjustStock({ restaurantId, pin, ...args }),
    onError: (e) => onNotice(e instanceof Error ? e.message : "Could not adjust stock."),
    onSettled: () => queryClient.invalidateQueries(),
  });
  const remove = useMutation({
    mutationFn: (id: number) => api.deleteStockItem({ restaurantId, pin, id }),
    onError: (e) => onNotice(e instanceof Error ? e.message : "Could not delete stock item."),
    onSettled: () => queryClient.invalidateQueries(),
  });
  const inputCls = "rounded-lg border border-[var(--brand-line)] bg-white px-3 py-2.5";
  const low = data.stock.filter((x) => x.low);
  return (
    <section aria-label="Raw material stock" className="mt-10">
      <h2 className="font-serif-display text-2xl font-bold text-[var(--brand-ink)]">Raw material stock</h2>
      {low.length > 0 && (
        <p role="alert" className="mt-2 rounded-lg border border-[var(--brand)] bg-[var(--brand-soft)] px-3.5 py-2.5 text-sm font-medium text-[var(--brand-ink)]">
          Low stock: {low.map((x) => `${x.name} (${x.qty} ${x.unit})`).join(", ")} — reorder soon.
        </p>
      )}
      <div className="mt-3 space-y-2">
        {data.stock.length === 0 && <p className="text-sm text-[var(--dim)]">No stock items yet — add chicken, rice, oil… below.</p>}
        {data.stock.map((x) => (
          <article key={x.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--brand-line)] bg-white p-3.5 text-sm">
            <div className="min-w-0">
              <strong className="text-[var(--brand-ink)]">{x.name}</strong>
              {x.low && <span className="ml-2 rounded-full bg-[var(--brand)] px-2 py-0.5 text-xs font-bold text-[var(--on-accent)]">LOW</span>}
              <p className="text-[var(--dim)]">
                {x.qty} {x.unit} in stock · alert at ≤ {x.threshold} {x.unit}
                {x.unitPrice ? ` · ${money(x.unitPrice)}/${x.unit}` : " · unit price বসালে plate cost হিসাব হবে"}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <input
                aria-label={`Adjust ${x.name} quantity`}
                inputMode="decimal"
                value={adjust[x.id] ?? ""}
                onChange={(e) => setAdjust({ ...adjust, [x.id]: e.target.value })}
                placeholder="qty"
                className="w-20 rounded-lg border border-[var(--brand-line)] px-2.5 py-2"
              />
              <button type="button" onClick={() => adjustStock.mutate({ id: x.id, delta: Math.abs(Number(adjust[x.id]) || 0) })}
                className="rounded-lg bg-[var(--brand)] px-3 py-2 text-xs font-semibold text-[var(--on-accent)]">+ Add</button>
              <button type="button" onClick={() => adjustStock.mutate({ id: x.id, delta: -Math.abs(Number(adjust[x.id]) || 0) })}
                className="rounded-lg bg-[var(--brand-soft)] px-3 py-2 text-xs font-semibold text-[var(--brand-ink)]">− Use</button>
              <button type="button" aria-label={`Delete stock ${x.name}`} onClick={() => remove.mutate(x.id)}
                className="flex h-11 w-11 items-center justify-center rounded-lg border border-[var(--brand-line)] text-[var(--brand-ink)]">
                <Trash2 size={15} aria-hidden />
              </button>
            </div>
          </article>
        ))}
      </div>
      <form
        className="mt-4 grid gap-3 rounded-xl border border-[var(--brand-line)] bg-white p-4 sm:grid-cols-5"
        onSubmit={(e) => { e.preventDefault(); if (form.name.trim()) save.mutate(); }}
      >
        <input aria-label="Stock item name" {...FIELDS.saveStockItem.name} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Item (e.g. Chicken)" className={`${inputCls} sm:col-span-2`} />
        <input aria-label="Stock quantity" {...FIELDS.saveStockItem.qty} value={form.qty} onChange={(e) => setForm({ ...form, qty: e.target.value })} placeholder="Qty" className={inputCls} />
        <input aria-label="Stock unit" {...FIELDS.saveStockItem.unit} value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} placeholder="kg" className={inputCls} />
        <input aria-label="Low stock threshold" {...FIELDS.saveStockItem.threshold} value={form.threshold} onChange={(e) => setForm({ ...form, threshold: e.target.value })} placeholder="Alert at ≤" className={inputCls} />
        <input aria-label="Stock unit price in taka" {...FIELDS.saveStockItem.unitPrice} value={form.unitPrice} onChange={(e) => setForm({ ...form, unitPrice: e.target.value })} placeholder="Unit price ৳ (recipe costing)" className={`${inputCls} sm:col-span-5`} />
        <button type="submit" disabled={save.isPending || !form.name.trim()}
          className="rounded-lg bg-[var(--brand)] py-2.5 font-semibold text-[var(--on-accent)] disabled:opacity-50 sm:col-span-5">
          Add stock item
        </button>
      </form>
      <WastageLog restaurantId={restaurantId} pin={pin} data={data} onNotice={onNotice} />
    </section>
  );
}

function WastageLog({
  restaurantId, pin, data, onNotice,
}: {
  restaurantId: number; pin: string; data: ManagerState; onNotice: (s: string) => void;
}) {
  const queryClient = useQueryClient();
  const [stockItemId, setStockItemId] = useState("");
  const [qty, setQty] = useState("");
  const [reason, setReason] = useState("");
  const add = useMutation({
    mutationFn: () => api.addWastage({
      restaurantId, pin, stockItemId: Number(stockItemId), qty: Number(qty) || 0, reason: reason.trim(),
    }),
    onSuccess: () => { onNotice("Wastage log হয়েছে — stock থেকে কমানো হয়েছে।"); setQty(""); setReason(""); },
    onError: (e) => onNotice(e instanceof Error ? e.message : "Wastage log করা যায়নি।"),
    onSettled: () => queryClient.invalidateQueries(),
  });
  const inputCls = "min-h-11 rounded-lg border border-[var(--brand-line)] bg-white px-3 py-2.5";
  return (
    <div className="mt-6 rounded-xl border border-[var(--brand-line)] bg-white p-4">
      <h3 className="font-serif-display text-lg font-bold text-[var(--brand-ink)]">Wastage log</h3>
      <form className="mt-3 grid gap-3 sm:grid-cols-4"
        onSubmit={(e) => { e.preventDefault(); if (stockItemId && Number(qty) > 0) add.mutate(); }}>
        <select aria-label="Wastage stock item" value={stockItemId} onChange={(e) => setStockItemId(e.target.value)} className={inputCls}>
          <option value="">উপকরণ বেছে নিন</option>
          {data.stock.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.unit})</option>)}
        </select>
        <input aria-label="Wastage quantity" {...FIELDS.addWastage.qty} inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)}
          placeholder="পরিমাণ" className={inputCls} />
        <input aria-label="Wastage reason" {...FIELDS.addWastage.reason} value={reason} onChange={(e) => setReason(e.target.value)}
          placeholder="কারণ (e.g. নষ্ট হয়ে গেছে)" className={inputCls} />
        <button type="submit" disabled={add.isPending || !stockItemId || !(Number(qty) > 0)}
          className="min-h-11 rounded-lg bg-[var(--brand)] font-semibold text-[var(--on-accent)] disabled:opacity-50">
          Wastage যোগ করুন
        </button>
      </form>
      {data.wastage.length > 0 && (
        <ul className="mt-3 space-y-1 text-sm">
          {data.wastage.slice(0, 10).map((w) => (
            <li key={w.id} className="flex flex-wrap justify-between gap-2">
              <span>{w.itemName} · {w.qty} {w.unit}{w.reason ? ` · ${w.reason}` : ""}</span>
              <span className="text-[var(--dim)]">{fmtD(w.createdAt)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ReviewsPanel({ data }: { data: ManagerState }) {
  return (
    <section aria-label="Customer reviews" className="mt-6 rounded-xl border border-[var(--brand-line)] bg-white p-4">
      <h3 className="font-serif-display text-lg font-bold text-[var(--brand-ink)]">
        Customer reviews {data.reviews.count > 0 ? `· ★ ${data.reviews.average} (${data.reviews.count})` : ""}
      </h3>
      {data.reviews.lowCount > 0 && (
        <p role="alert" className="mt-1 text-sm font-medium text-[var(--brand-ink)]">
          {data.reviews.lowCount} low rating{data.reviews.lowCount === 1 ? "" : "s"} (≤2★) — check recent feedback below.
        </p>
      )}
      {data.reviews.recent.length === 0 ? (
        <p className="mt-1 text-sm text-[var(--dim)]">No reviews yet. Customers can rate after payment — feedback is private to you.</p>
      ) : (
        <ul className="mt-2 space-y-2 text-sm">
          {data.reviews.recent.slice(0, 8).map((r) => (
            <li key={r.id} className="flex flex-wrap justify-between gap-2 border-b border-[var(--brand-line)] pb-2 last:border-0">
              <span>
                <strong className="text-[var(--brand)]">{"★".repeat(r.rating)}{"☆".repeat(5 - r.rating)}</strong>
                {r.tableNo > 0 ? ` · ${tableName(r.tableNo)}` : " · Parcel"}
                {r.comment ? ` — “${r.comment}”` : ""}
              </span>
              <span className="text-[var(--dim)]">{fmtD(r.createdAt)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function ExpensesSection({
  restaurantId, pin, brandName, onNotice,
}: {
  restaurantId: number;
  pin: string;
  brandName: string;
  onNotice: (s: string) => void;
}) {
  const queryClient = useQueryClient();
  const today = new Date();
  const p2 = (n: number) => String(n).padStart(2, "0");
  const [month, setMonth] = useState(`${today.getFullYear()}-${p2(today.getMonth() + 1)}`);
  const [form, setForm] = useState({
    date: `${today.getFullYear()}-${p2(today.getMonth() + 1)}-${p2(today.getDate())}`,
    category: "Raw materials" as (typeof EXPENSE_CATEGORIES)[number],
    amount: "", note: "", supplier: "", item: "", qty: "", unit: "kg",
    unitPrice: "", paid: true, dueDate: "", recurring: false,
  });
  const [error, setError] = useState("");
  const state = useQuery({
    queryKey: ["expenses", restaurantId, month],
    queryFn: () => api.getExpenses({ restaurantId, pin, month }),
  });
  const data = state.data;
  const add = useMutation({
    mutationFn: () => api.addExpense({
      restaurantId, pin,
      expenseDate: form.date,
      category: form.category,
      amount: Number(form.amount) || Math.round((Number(form.qty) || 0) * (Number(form.unitPrice) || 0)),
      note: form.note.trim(),
      supplier: form.supplier.trim(),
      item: form.item.trim(),
      qty: Number(form.qty) || 0,
      unit: form.unit.trim(),
      unitPrice: Number(form.unitPrice) || 0,
      paid: form.paid,
      dueDate: form.dueDate,
      recurring: form.recurring,
    }),
    onSuccess: () => {
      onNotice("Expense saved.");
      setForm((f) => ({ ...f, amount: "", note: "", item: "", qty: "", unitPrice: "" }));
      setError("");
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Could not save the expense."),
    onSettled: () => queryClient.invalidateQueries(),
  });
  const update = useMutation({
    mutationFn: (args: { expenseId: number; action: "markPaid" | "markUnpaid" | "delete" }) =>
      api.updateExpense({ restaurantId, pin, ...args }),
    onSuccess: () => onNotice("Expense updated."),
    onError: (e) => onNotice(e instanceof Error ? e.message : "Could not update the expense."),
    onSettled: () => queryClient.invalidateQueries(),
  });
  const inputCls = "w-full rounded-lg border border-[var(--brand-line)] bg-white px-3 py-2.5";
  const exportCsv = () => {
    if (!data) return;
    const rows = [
      ["Date", "Category", "Amount (BDT)", "Paid", "Supplier", "Item", "Qty", "Unit", "Unit price", "Due date", "Recurring", "Note"],
      ...data.expenses.map((e) => [
        e.expenseDate, e.category, String(e.amount), e.paid ? "Paid" : "Unpaid",
        e.supplier, e.item, String(e.qty || ""), e.unit, String(e.unitPrice || ""),
        e.dueDate, e.recurring ? "Yes" : "No", e.note,
      ]),
      [],
      ["Sales this month", String(data.salesThisMonth)],
      ["Total expenses", String(data.totalExpenses)],
      ["Net profit (sales - expenses)", String(data.netProfit)],
    ];
    const csv = rows
      .map((r) => r.map((c) => `"${String(c).replaceAll('"', '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${brandName.replace(/\s+/g, "-").toLowerCase()}-expenses-${month}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <section aria-label="Expenses and profit" className="mt-12">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-serif-display text-2xl font-bold text-[var(--brand-ink)]">
          Expenses &amp; profit
        </h2>
        <div className="flex items-center gap-2">
          <label htmlFor="expense-month" className="text-sm font-medium">Month</label>
          <input
            id="expense-month"
            aria-label="Expense month"
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="rounded-lg border border-[var(--brand-line)] bg-white px-3 py-2"
          />
          <button
            type="button"
            onClick={exportCsv}
            disabled={!data}
            className="rounded-lg border border-[var(--brand)] px-4 py-2 text-sm font-semibold text-[var(--brand-ink)] disabled:opacity-50"
          >
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="rounded-lg border border-[var(--brand-line)] px-4 py-2 text-sm font-medium"
          >
            Print report
          </button>
        </div>
      </div>

      {state.isPending && <p className="mt-3 text-sm text-[var(--dim)]">Loading expenses…</p>}
      {state.error && (
        <p className="mt-3 text-sm font-medium text-[var(--brand-ink)]">
          {state.error instanceof Error ? state.error.message : "Expenses could not be loaded."}
        </p>
      )}
      {data && (
        <>
          <div className="print-sheet mt-4 rounded-xl border border-[var(--brand-line)] bg-white p-4">
            <p className="font-bold">{brandName} — monthly report {month}</p>
            <dl className="mt-2 space-y-1">
              <div className="flex justify-between"><dt>Sales this month</dt><dd>{money(data.salesThisMonth)}</dd></div>
              <div className="flex justify-between"><dt>Total expenses</dt><dd>−{money(data.totalExpenses)}</dd></div>
              <div className="flex justify-between border-t border-neutral-300 pt-1 font-bold">
                <dt>Net profit</dt><dd>{money(data.netProfit)}</dd>
              </div>
              <div className="flex justify-between text-[var(--dim)]"><dt>Paid / unpaid expenses</dt><dd>{money(data.paidExpenses)} / {money(data.unpaidExpenses)}</dd></div>
            </dl>
            {data.summaryByCategory.length > 0 && (
              <div className="mt-3 border-t border-dashed border-neutral-300 pt-2">
                <p className="font-semibold">By category</p>
                <ul className="mt-1 space-y-0.5">
                  {data.summaryByCategory.map((c) => (
                    <li key={c.category} className="flex justify-between">
                      <span>{c.category}</span><span>{money(c.total)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {data.dueSoon.length > 0 && (
            <div className="mt-4 rounded-xl border border-[var(--brand)] bg-[var(--brand-soft)] p-4">
              <h3 className="flex items-center gap-2 font-semibold text-[var(--brand-ink)]">
                <BellRing size={16} aria-hidden /> Due soon / overdue
              </h3>
              <ul className="mt-2 space-y-1 text-sm">
                {data.dueSoon.map((d) => (
                  <li key={d.id} className="flex flex-wrap justify-between gap-2">
                    <span><strong>{d.category}</strong>{d.note ? ` · ${d.note}` : ""}</span>
                    <span>{money(d.amount)} · due {d.dueDate}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="mt-4 grid gap-6 lg:grid-cols-[1fr_360px]">
            <div className="space-y-2">
              {data.expenses.length === 0 && (
                <p className="text-sm text-[var(--dim)]">No expenses recorded for {month} yet.</p>
              )}
              {data.expenses.map((e) => (
                <article key={e.id} className="rounded-xl border border-[var(--brand-line)] bg-white p-3.5 text-sm">
                  <div className="flex flex-wrap justify-between gap-2">
                    <strong className="text-[var(--brand-ink)]">{e.category}</strong>
                    <span className="font-bold">{money(e.amount)}</span>
                  </div>
                  <p className="mt-0.5 text-[var(--dim)]">
                    {e.expenseDate} · {e.paid ? "Paid" : "Unpaid"}
                    {e.dueDate ? ` · due ${e.dueDate}` : ""}
                    {e.recurring ? " · recurring" : ""}
                    {e.supplier ? ` · ${e.supplier}` : ""}
                  </p>
                  {(e.item || e.note) && (
                    <p className="text-[var(--dim)]">
                      {e.item
                        ? `${e.item}${e.qty ? ` — ${e.qty} ${e.unit} × ${money(e.unitPrice)}` : ""}`
                        : ""}
                      {e.item && e.note ? " · " : ""}{e.note}
                    </p>
                  )}
                  <div className="mt-2 flex gap-2">
                    <button
                      type="button"
                      disabled={update.isPending}
                      onClick={() => update.mutate({
                        expenseId: e.id, action: e.paid ? "markUnpaid" : "markPaid",
                      })}
                      className="rounded-lg border border-[var(--brand)] px-3 py-1.5 text-xs font-semibold text-[var(--brand-ink)] disabled:opacity-50"
                    >
                      {e.paid ? "Mark unpaid" : "Mark paid"}
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete ${e.category} expense`}
                      disabled={update.isPending}
                      onClick={() => update.mutate({ expenseId: e.id, action: "delete" })}
                      className="rounded-lg border border-[var(--brand-line)] px-3 py-1.5 text-xs font-medium disabled:opacity-50"
                    >
                      Delete
                    </button>
                  </div>
                </article>
              ))}
            </div>

            <form
              className="h-fit rounded-xl border border-[var(--brand-line)] bg-white p-4"
              onSubmit={(ev) => {
                ev.preventDefault();
                const amount = Number(form.amount)
                  || Math.round((Number(form.qty) || 0) * (Number(form.unitPrice) || 0));
                if (!form.date) { setError("Expense-এর তারিখ দিন।"); return; }
                if (amount < 1) { setError("Amount দিন — অথবা raw material হলে qty × unit price দিন।"); return; }
                setError("");
                add.mutate();
              }}
            >
              <h3 className="font-serif-display text-lg font-bold text-[var(--brand-ink)]">Add expense</h3>
              <div className="mt-3 space-y-3">
                <div>
                  <label htmlFor="exp-date" className="text-sm font-medium">Date</label>
                  <input id="exp-date" aria-label="Expense date" type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} className={inputCls} />
                </div>
                <div>
                  <label htmlFor="exp-cat" className="text-sm font-medium">Category</label>
                  <select
                    id="exp-cat"
                    aria-label="Expense category"
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value as (typeof EXPENSE_CATEGORIES)[number] })}
                    className={inputCls}
                  >
                    {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
                {form.category === "Raw materials" && (
                  <>
                    <div>
                      <label htmlFor="exp-item" className="text-sm font-medium">Item</label>
                      <input id="exp-item" aria-label="Raw material item" {...FIELDS.addExpense.item} value={form.item} onChange={(e) => setForm({ ...form, item: e.target.value })} className={inputCls} placeholder="e.g. Chicken" />
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label htmlFor="exp-qty" className="text-sm font-medium">Qty</label>
                        <input id="exp-qty" aria-label="Raw material quantity" {...FIELDS.addExpense.qty} value={form.qty} onChange={(e) => setForm({ ...form, qty: e.target.value })} className={inputCls} placeholder="50" />
                      </div>
                      <div>
                        <label htmlFor="exp-unit" className="text-sm font-medium">Unit</label>
                        <input id="exp-unit" aria-label="Raw material unit" {...FIELDS.addExpense.unit} value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} className={inputCls} placeholder="kg" />
                      </div>
                      <div>
                        <label htmlFor="exp-unit-price" className="text-sm font-medium">Unit price (৳)</label>
                        <input id="exp-unit-price" aria-label="Raw material unit price" {...FIELDS.addExpense.unitPrice} value={form.unitPrice} onChange={(e) => setForm({ ...form, unitPrice: e.target.value })} className={inputCls} placeholder="250" />
                      </div>
                    </div>
                    <div>
                      <label htmlFor="exp-supplier" className="text-sm font-medium">Supplier</label>
                      <input id="exp-supplier" aria-label="Supplier name" {...FIELDS.addExpense.supplier} value={form.supplier} onChange={(e) => setForm({ ...form, supplier: e.target.value })} className={inputCls} placeholder="Supplier / bazaar name" />
                    </div>
                  </>
                )}
                <div>
                  <label htmlFor="exp-amount" className="text-sm font-medium">
                    Amount (৳){form.category === "Raw materials" ? " — blank = qty × unit price" : ""}
                  </label>
                  <input id="exp-amount" aria-label="Expense amount" {...FIELDS.addExpense.amount} value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} className={inputCls} placeholder="45000" />
                </div>
                <div>
                  <label htmlFor="exp-note" className="text-sm font-medium">Note</label>
                  <input id="exp-note" aria-label="Expense note" {...FIELDS.addExpense.note} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} className={inputCls} placeholder="e.g. Monthly shop rent" />
                </div>
                <div>
                  <label htmlFor="exp-due" className="text-sm font-medium">Due date (rent/bills)</label>
                  <input id="exp-due" aria-label="Expense due date" type="date" value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} className={inputCls} />
                </div>
                <div className="flex flex-wrap gap-4">
                  <label className="flex items-center gap-2 text-sm font-medium">
                    <input type="checkbox" checked={form.paid} onChange={(e) => setForm({ ...form, paid: e.target.checked })} className="h-4 w-4 accent-[var(--brand)]" />
                    Paid
                  </label>
                  <label className="flex items-center gap-2 text-sm font-medium">
                    <input type="checkbox" checked={form.recurring} onChange={(e) => setForm({ ...form, recurring: e.target.checked })} className="h-4 w-4 accent-[var(--brand)]" />
                    Recurring (monthly)
                  </label>
                </div>
                {error && <p role="alert" className="text-sm font-medium text-[var(--brand-ink)]">{error}</p>}
                <button
                  type="submit"
                  disabled={add.isPending}
                  className="w-full rounded-lg bg-[var(--brand)] py-2.5 font-semibold text-[var(--on-accent)] disabled:opacity-50"
                >
                  {add.isPending ? "Saving…" : "Add expense"}
                </button>
              </div>
            </form>
          </div>
        </>
      )}
    </section>
  );
}
