// Account panel — real Supabase login, clearly separated from demo PINs.
//
// Roles (Tuhin's definition):
//   Admin    = Tuhin himself, Ei Bhai platform owner — all restaurants.
//   Manager  = Tuhin's customer, the restaurant owner — own restaurant only.
//   Customer = the manager's customer — order as guest, or log in to save
//              own order history.
// When Supabase env is missing the panel explains demo mode (PINs) and
// nothing here is required — guest ordering always works.
import { useEffect, useState } from "react";
import {
  supabase, supabaseConfigured, isDemoMode, currentProfile, signIn, signUp, signOut,
  signInWithGoogle,
  myOrders, type Profile,
} from "./supabase";

interface Props {
  dark?: boolean;
  onOpenManager: (restaurantId: number) => void;
  onOpenAdmin: () => void;
}

type OrderRow = {
  id: number; order_code: string; table_no: number; status: string;
  total: number; created_at: string;
  restaurants?: { name: string } | null;
  order_items?: { name: string; qty: number; price: number }[];
};

const roleLabel = (p: Profile) =>
  p.role === "admin"
    ? "Admin — Ei Bhai platform owner (সব restaurant)"
    : p.role === "manager"
      ? "Manager — restaurant owner (নিজের restaurant)"
      : "Customer — আমার order history সেভ থাকবে";

export function AuthPanel({ dark = false, onOpenManager, onOpenAdmin }: Props) {
  const [open, setOpen] = useState(false);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [tab, setTab] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [orders, setOrders] = useState<OrderRow[]>([]);

  const refresh = async () => {
    const p = await currentProfile().catch(() => null);
    setProfile(p);
    if (p?.role === "customer") {
      setOrders((await myOrders().catch(() => [])) as OrderRow[]);
    } else {
      setOrders([]);
    }
  };

  useEffect(() => {
    if (!supabaseConfigured) return;
    void refresh();
    const { data } = supabase!.auth.onAuthStateChange(() => void refresh());
    return () => data.subscription.unsubscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(""); setNotice(""); setBusy(true);
    try {
      if (tab === "login") {
        const p = await signIn(email, password);
        setProfile(p);
        setNotice(`স্বাগতম! আপনি ${roleLabel(p)} হিসেবে login করেছেন।`);
        await refresh();
      } else {
        const r = await signUp(email, password, name);
        if (r.needsEmailConfirm) {
          setNotice("Account তৈরি হয়েছে — email-এ confirmation link পাঠানো হয়েছে, ওটা click করে তারপর login করুন।");
          setTab("login");
        } else {
          setProfile(r.profile);
          setNotice("Account তৈরি ও login হয়ে গেছে — এখন আপনার order গুলো সেভ থাকবে।");
          await refresh();
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login করা যায়নি।");
    } finally {
      setBusy(false);
    }
  };

  const logout = async () => {
    await signOut();
    setProfile(null); setOrders([]); setNotice("Logout হয়েছে। Guest হিসেবে order করা যাবে।");
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-sm font-semibold sm:px-3.5 ${
          dark
            ? "border-white/30 text-white"
            : "border-[var(--brand-line)] bg-white text-[var(--brand-ink)]"
        }`}
      >
        {profile
          ? `${profile.role === "admin" ? "Admin" : profile.role === "manager" ? "Manager" : "আমার অ্যাকাউন্ট"}`
          : "Login"}
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-3 sm:items-center"
          role="dialog" aria-modal="true" aria-label="Account login"
          onClick={() => setOpen(false)}
        >
          <div
            className="glass modal-pop max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-3xl p-5 text-[var(--text)] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-serif-display text-xl font-bold text-[var(--brand-ink)]">
                  এই ভাই অ্যাকাউন্ট
                </h2>
                <p className="mt-1 text-sm text-[var(--dim)]">
                  Customer guest হিসেবেই order করতে পারবেন — login করলে নিজের
                  order history সেভ থাকবে। Restaurant owner (Manager) ও platform
                  Admin একই login ব্যবহার করবেন।
                </p>
              </div>
              <button type="button" aria-label="Close" onClick={() => setOpen(false)}
                className="flex min-h-11 min-w-11 items-center justify-center rounded-full border border-[var(--brand-line)] text-lg">
                ×
              </button>
            </div>

            {isDemoMode() && (
              <div className="mt-4 rounded-2xl bg-[var(--brand-soft)] p-4 text-sm leading-relaxed">
                <p className="font-bold text-[var(--brand-ink)]">এখন Demo mode চলছে</p>
                <p className="mt-1">
                  Account login ছাড়াই সব page ঘুরে দেখতে পারবেন — Manager/Owner
                  dashboard-এ demo PIN লাগবে (Fill demo info বসালেই হবে)। এটা demo data;
                  আসল account-এ ঢুকতে উপরে Exit demo দিয়ে বের হয়ে login করুন।
                </p>
              </div>
            )}

            {supabaseConfigured && !isDemoMode() && profile && (
              <div className="mt-4 space-y-3">
                <div className="rounded-2xl bg-[var(--brand-soft)] p-4 text-sm">
                  <p className="font-bold text-[var(--brand-ink)]">
                    {profile.display_name || profile.email}
                  </p>
                  <p className="mt-0.5">{roleLabel(profile)}</p>
                  <p className="text-[var(--dim)]">{profile.email}</p>
                </div>
                {profile.role === "admin" && (
                  <button type="button"
                    onClick={() => { setOpen(false); onOpenAdmin(); }}
                    className="w-full rounded-xl bg-[var(--brand)] py-3 font-semibold text-[var(--on-accent)]">
                    Admin dashboard খুলুন (সব restaurant)
                  </button>
                )}
                {profile.role === "manager" && profile.restaurant_id && (
                  <button type="button"
                    onClick={() => { setOpen(false); onOpenManager(profile.restaurant_id as number); }}
                    className="w-full rounded-xl bg-[var(--brand)] py-3 font-semibold text-[var(--on-accent)]">
                    আমার restaurant dashboard খুলুন
                  </button>
                )}
                {profile.role === "manager" && !profile.restaurant_id && (
                  <p className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm">
                    আপনার Manager account-এ এখনো কোনো restaurant যুক্ত হয়নি।
                    Ei Bhai Admin-কে বলুন আপনার restaurant_id বসিয়ে দিতে।
                  </p>
                )}
                {profile.role === "customer" && (
                  <div>
                    <h3 className="font-bold text-[var(--brand-ink)]">আমার সেভ করা order</h3>
                    {orders.length === 0 ? (
                      <p className="mt-1 text-sm text-[var(--dim)]">
                        এখনো কোনো order নেই — login অবস্থায় order করলে এখানে সেভ থাকবে।
                      </p>
                    ) : (
                      <ul className="mt-2 space-y-2">
                        {orders.map((o) => (
                          <li key={o.id} className="rounded-xl border border-[var(--brand-line)] p-3 text-sm">
                            <div className="flex justify-between gap-2 font-semibold">
                              <span>{o.restaurants?.name ?? "Restaurant"} · Table {o.table_no}</span>
                              <span>৳{o.total}</span>
                            </div>
                            <p className="text-[var(--dim)]">
                              {o.order_code} · {o.status} ·{" "}
                              {new Date(o.created_at).toLocaleString()}
                            </p>
                            <p>{(o.order_items ?? []).map((i) => `${i.name} ×${i.qty}`).join(", ")}</p>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
                <button type="button" onClick={() => void logout()}
                  className="w-full rounded-xl border border-[var(--brand-line)] py-3 font-semibold">
                  Logout
                </button>
              </div>
            )}

            {supabaseConfigured && !isDemoMode() && !profile && (
              <>
                <div className="mt-4 grid grid-cols-2 gap-1 rounded-2xl border border-[var(--brand-line)] p-1" role="tablist">
                  {(["login", "signup"] as const).map((code) => (
                    <button key={code} type="button" role="tab" aria-selected={tab === code}
                      onClick={() => { setTab(code); setError(""); }}
                      className={`tab-glide min-h-11 rounded-xl text-sm font-bold ${
                        tab === code ? "bg-[var(--brand)] text-[var(--on-accent)]" : "text-[var(--dim)]"
                      }`}>
                      {code === "login" ? "Login" : "নতুন account"}
                    </button>
                  ))}
                </div>
                <form onSubmit={submit} className="mt-4 space-y-3">
                  {tab === "signup" && (
                    <label className="block text-sm font-medium">
                      নাম (optional)
                      <input value={name} onChange={(e) => setName(e.target.value)}
                        autoComplete="name" placeholder="আপনার নাম"
                        className="mt-1 w-full rounded-xl border border-[var(--brand-line)] px-3 py-2.5" />
                    </label>
                  )}
                  <label className="block text-sm font-medium">
                    Gmail
                    <input value={email} onChange={(e) => setEmail(e.target.value)}
                      type="email" required autoComplete="email"
                      placeholder="you@gmail.com"
                      className="mt-1 w-full rounded-xl border border-[var(--brand-line)] px-3 py-2.5" />
                    <span className="mt-1 block text-xs text-[var(--dim)]">
                      শুধু @gmail.com ঠিকানা ব্যবহার করা যাবে।
                    </span>
                  </label>
                  <label className="block text-sm font-medium">
                    Password
                    <input value={password} onChange={(e) => setPassword(e.target.value)}
                      type="password" required minLength={6}
                      autoComplete={tab === "login" ? "current-password" : "new-password"}
                      className="mt-1 w-full rounded-xl border border-[var(--brand-line)] px-3 py-2.5" />
                  </label>
                  {error && (
                    <p role="alert" className="error-shake rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-800">
                      {error}
                    </p>
                  )}
                  <button type="button"
                    onClick={() => {
                      setTab("login");
                      setEmail("demo.manager@gmail.com");
                      setPassword("demo1234");
                      setError("");
                      setNotice("Demo তথ্য বসানো হয়েছে — এই demo account Admin তৈরি করে Manager role দিলে তবেই login হবে। নিজের আসল account থাকলে নিজের email/password ব্যবহার করুন।");
                    }}
                    className="w-full rounded-xl border border-dashed border-[var(--brand)] bg-[var(--brand-soft)] py-2.5 text-sm font-bold text-[var(--brand-ink)]">
                    Fill demo info — demo manager তথ্য বসান
                  </button>
                  <button type="submit" disabled={busy}
                    className="w-full rounded-xl bg-[var(--brand)] py-3 font-semibold text-[var(--on-accent)] disabled:opacity-60">
                    {busy ? "অপেক্ষা করুন…" : tab === "login" ? "Login করুন" : "Account তৈরি করুন"}
                  </button>
                </form>
                <div className="mt-4 flex items-center gap-3 text-xs font-semibold text-[var(--dim)]">
                  <span className="h-px flex-1 bg-[var(--brand-line)]" /> অথবা
                  <span className="h-px flex-1 bg-[var(--brand-line)]" />
                </div>
                <button type="button" disabled={busy}
                  onClick={() => {
                    setError(""); setBusy(true);
                    signInWithGoogle().catch((err) => {
                      setBusy(false);
                      setError(err instanceof Error ? err.message : "Google login করা যায়নি।");
                    });
                  }}
                  className="mt-3 flex w-full items-center justify-center gap-2.5 rounded-xl border border-[var(--brand-line)] bg-white py-3 font-semibold disabled:opacity-60">
                  <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden>
                    <path fill="#FFC107" d="M43.6 20.1H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.9 1.2 8 3l5.7-5.7C34.3 6.1 29.3 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.3-.1-2.6-.4-3.9z"/>
                    <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.9 1.2 8 3l5.7-5.7C34.3 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/>
                    <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16 44 24 44z"/>
                    <path fill="#1976D2" d="M43.6 20.1H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C36.9 39.2 44 34 44 24c0-1.3-.1-2.6-.4-3.9z"/>
                  </svg>
                  Continue with Google
                </button>
                <button type="button" onClick={() => setOpen(false)}
                  className="mt-3 w-full rounded-xl border border-[var(--brand-line)] py-3 font-semibold">
                  Guest হিসেবে চালিয়ে যান (login ছাড়া order)
                </button>
                <p className="mt-3 text-xs leading-relaxed text-[var(--dim)]">
                  নতুন account সবসময় Customer হিসেবে তৈরি হয়। Manager
                  (restaurant owner) ও Admin role শুধু Ei Bhai platform owner
                  বসাতে পারেন — নিজে থেকে কেউ Manager/Admin হতে পারবেন না।
                </p>
              </>
            )}

            {notice && (
              <p className="mt-3 rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900">
                {notice}
              </p>
            )}
          </div>
        </div>
      )}
    </>
  );
}
