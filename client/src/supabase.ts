// Supabase client for the real Ei Bhai backend (Auth + Postgres + RLS).
// Configured only when VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY are set
// (Vercel env, publishable/anon key only — never the secret/service key).
// Without them the app stays in the in-memory demo fallback, so the site
// never breaks. See supabase_schema.sql + README setup steps.
import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";

const url = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim();
const anonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim();

export const supabaseConfigured = Boolean(url && anonKey);
export const supabase: SupabaseClient | null = supabaseConfigured
  ? createClient(url as string, anonKey as string)
  : null;

/* Demo visit mode (31 Dec 2026 standing rule): visitors must be able to
   switch/visit ALL pages/features without any login, even when the real
   Supabase backend is configured. Entering demo (Demo section, header Demo
   button, or ?demo=1) flips the data layer to the in-memory demo stub —
   demo PINs then work and NOTHING touches real restaurant data. Leaving
   demo (Exit demo) returns to the real backend, where staff pages stay
   login-gated and customers only get Back/Home + their own data. */
const DEMO_VISIT_KEY = "eivhai-demo-visit";
export function isDemoVisit(): boolean {
  try {
    if (new URLSearchParams(window.location.search).get("demo") === "1") {
      sessionStorage.setItem(DEMO_VISIT_KEY, "1");
      return true;
    }
    return sessionStorage.getItem(DEMO_VISIT_KEY) === "1";
  } catch { return false; }
}
export function setDemoVisit(on: boolean): void {
  try {
    if (on) sessionStorage.setItem(DEMO_VISIT_KEY, "1");
    else sessionStorage.removeItem(DEMO_VISIT_KEY);
  } catch { /* private mode */ }
}
/** Demo UI/data active: no backend configured, or visitor entered demo. */
export function isDemoMode(): boolean {
  return !supabaseConfigured || isDemoVisit();
}

export type ProfileRole = "admin" | "manager" | "customer";
export interface Profile {
  id: string;
  email: string;
  display_name: string;
  phone: string;
  role: ProfileRole;
  restaurant_id: number | null;
}

/** Same rule as the chatbot: only @gmail.com may sign up / sign in. */
export function isGmail(email: string): boolean {
  return /^[^\s@]+@gmail\.com$/i.test(email.trim());
}
export const GMAIL_ONLY_ERROR =
  "Only @gmail.com addresses are allowed. শুধু @gmail.com ঠিকানা ব্যবহার করা যাবে।";

export async function currentUser(): Promise<User | null> {
  if (!supabase) return null;
  const { data } = await supabase.auth.getUser();
  return data.user ?? null;
}

export async function currentProfile(): Promise<Profile | null> {
  if (!supabase) return null;
  const user = await currentUser();
  if (!user) return null;
  const { data, error } = await supabase
    .from("profiles")
    .select("id,email,display_name,phone,role,restaurant_id")
    .eq("id", user.id)
    .maybeSingle();
  if (error || !data) {
    // Profile row is created by a DB trigger on sign-up; if it is missing
    // (e.g. schema run after the user was created) treat as customer.
    return {
      id: user.id, email: user.email ?? "", display_name: "",
      phone: "", role: "customer", restaurant_id: null,
    };
  }
  return data as Profile;
}

export async function signIn(email: string, password: string): Promise<Profile> {
  if (!supabase) throw new Error("Backend is not configured yet (demo mode).");
  if (!isGmail(email)) throw new Error(GMAIL_ONLY_ERROR);
  const { error } = await supabase.auth.signInWithPassword({
    email: email.trim().toLowerCase(), password,
  });
  if (error) throw new Error(error.message);
  const profile = await currentProfile();
  if (!profile) throw new Error("Login succeeded but profile could not be loaded.");
  return profile;
}

export async function signUp(
  email: string, password: string, displayName: string,
): Promise<{ profile: Profile | null; needsEmailConfirm: boolean }> {
  if (!supabase) throw new Error("Backend is not configured yet (demo mode).");
  if (!isGmail(email)) throw new Error(GMAIL_ONLY_ERROR);
  const { data, error } = await supabase.auth.signUp({
    email: email.trim().toLowerCase(), password,
    options: { data: { display_name: displayName.trim() } },
  });
  if (error) throw new Error(error.message);
  if (!data.session) return { profile: null, needsEmailConfirm: true };
  return { profile: await currentProfile(), needsEmailConfirm: false };
}

/** Continue with Google (Supabase Google provider). New Google users get
 *  a customer profile from the DB trigger; Admin/Manager roles are still
 *  only set by the platform owner in SQL. Redirects back to this page. */
export async function signInWithGoogle(): Promise<void> {
  if (!supabase) throw new Error("Backend is not configured yet (demo mode).");
  const { error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: window.location.origin + window.location.pathname },
  });
  if (error) throw new Error(error.message);
}

export async function signOut(): Promise<void> {
  await supabase?.auth.signOut();
}

/** Logged-in customer's saved order history (RLS: own orders only). */
export async function myOrders(limit = 20) {
  if (!supabase) return [];
  const user = await currentUser();
  if (!user) return [];
  const { data, error } = await supabase
    .from("orders")
    .select("id,order_code,table_no,status,total,created_at,restaurants(name),order_items(name,qty,price)")
    .eq("customer_id", user.id)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(error.message);
  return data ?? [];
}
