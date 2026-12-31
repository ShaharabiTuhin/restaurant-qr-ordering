# এই ভাই (Ei Bhai) — Restaurant QR Ordering SaaS · eivhai.com

Multi-tenant QR ordering system for Bangladeshi restaurants and cafes.
Customers scan the table QR, order, call the waiter and pay from their own
phone — no login. Kitchen gets a live display, the manager gets billing,
expenses, stock, staff and reports, and the platform owner gets a
subscription dashboard. Customers can also send **anonymous
suggestions** (no login/name/phone): restaurant feedback goes
privately to the manager inbox, Ei Bhai site suggestions go to the
owner inbox; both can mark seen/resolved.

Plans: **Basic ৳499/mo · Standard ৳999/mo · Premium ৳1,999/mo**,
30-day free trial (Standard features). **Billing is prepaid:** after
the trial, each month is paid in advance before that month starts
(pay-before date = cycle end); unpaid next cycle pauses ordering
(3-day grace, then suspended, data kept safe) — no postpaid.
Online payment via **PortPos**
(each restaurant's own merchant account; money settles directly to the
restaurant, the platform only takes the subscription).

Developed by **Gazi Shaharabi Anwar Tuhin** — https://www.stuhin.tech/ ·
shaharabituhin@gmail.com · Chattogram, Bangladesh.


## PLAN — Demo vs Real mode, header/footer (permanent, all future projects)

This plan stays in the README permanently and applies to Ei Bhai and to
Tuhin's future projects:

- **Demo mode:** visitors switch/visit **all pages/features without an
  account login** — demo section on the landing page, a visible page
  switcher (Home / Customer / Info-Booking / Chef / Manager / Owner),
  and Back/Home on every screen. **Demo PIN is kept:** Manager/Owner
  demo still shows the PIN gate — "Fill demo info" inserts the demo
  PIN (Manager 1234 / Owner 9999), then the dashboard opens. Demo always runs on demo data and never touches real
  restaurant data, even when the real backend is configured
  (enter via the Demo section, the header "Visit demo" button, or
  `?demo=1`; leave via "Exit demo").
- **Real mode:** role pages stay **login-gated** (Admin = Tuhin,
  Manager = restaurant owner, each only their own scope via RLS).
  A real customer gets only **Back/Home + their own data** (guest
  ordering, or login to save their own order history) — never a
  switcher into chef/manager/admin pages.
- **Header always visible on ALL subpages** (customer, chef, manager,
  admin, profile, parcel, booking, games) and in every mode — sticky
  at the top with logo, Back/Home, demo page switcher, Login, and
  language toggle, so switching is always possible. (For now/demo;
  production hosting later may differ.) Note: `overflow-x: clip`, not
  `hidden`, on html/body — `hidden` breaks `position: sticky` and the
  header scrolls away.
- **Footer on every screen** with developer info (name, AI Engineer,
  Portfolio/GitHub/LinkedIn, no phone), placed after the content so
  chef/POS workflow is never blocked.

## Full UI/UX overlap audit — changelog 31 Dec 2026 (latest)

- Screenshot-audited landing/customer/chef/manager/admin/profile on
  desktop (1440px) and mobile (390px), manager/owner dashboards opened
  via demo PIN (Fill demo info 1234/9999, PIN gate kept).
- Header stays one row on phones (subpage restaurant name hidden <480px,
  compact Login/language), demo switcher is a clean snap-scroll row with
  no visible scrollbar, tenant picker no longer squeezes shut.
- Chef heading is a fixed grid (title never displaced), order-summary
  chips scroll in one row; manager sidebar sticky offset clears the
  always-on header; alarm pill aligns left on phones.
- Menu cards equal-height with the price/Add row pinned to the bottom;
  KPI cards equal height with reserved label space; waiter FAB smaller;
  sync strip compact and centred on phones.
- Systematic CSS guards: grid/flex children shrink (`min-width: 0`),
  long words wrap, images keep their box (`object-fit: cover`), tables
  capped to viewport, modals inside phone viewport, footers clear the
  fixed bottom nav. Re-screenshot verified: no horizontal overflow on
  any screen at either width. (Food photos are Unsplash CDN — if one
  fails it hides instead of leaving a broken box.)

## Demo without login fix — changelog 31 Dec 2026

- **Root cause:** demo mode was tied to "no Supabase env", so on the
  live site (backend configured) the switcher disappeared for
  customers and Manager/Owner demanded login/PIN.
- **Fix:** explicit demo-visit state (`?demo=1`, Demo section cards,
  header "Visit demo" button) flips the data layer to in-memory demo
  data even on the live site. Switcher + Back/Home work guest on every
  screen including customer; Manager/Owner keep the demo PIN gate
  (Fill demo info 1234/9999, corrected 31 Dec — PIN is NOT removed).
  Header stays sticky on all subpages (`overflow-x: clip` fix).
  "Exit demo" returns to the real backend with role pages
  login-gated again. Real customer navigation is unchanged
  (Back/Home + own orders only).

## Customer navigation + developer-line fix — changelog 31 Dec 2026 (latest)

- **Back/Home everywhere:** every non-home screen (customer, profile,
  chef, manager, admin) now has a clear **← হোম / Home** button in the
  header, and the logo/name also goes home. Going home clears the
  QR/role URL params, so a reload stays on the landing/restaurant list
  instead of bouncing back into the customer page.
- **Demo switcher:** in demo mode (no Supabase env) a visible **Demo**
  bar under the header switches between all pages from anywhere —
  Home, Customer, Info/Booking, Chef, Manager, Owner — plus the same
  list in the ⋮ sheet.
- **Real mode locked down:** a real customer (customer/profile screens)
  sees no switcher at all — only Back/Home and their own orders via
  Login. The landing header nav shows only Home/Customer; Chef/
  Manager/Admin are reached through Login (manager/admin email +
  RLS), and the demo-section staff cards are labelled
  "login required". Staff screens keep a switcher, but manager/admin
  content still requires the proper login — opening the gate is not
  access, and demo PINs still unlock nothing in real mode.
- **Developer info line break fixed:** one shared developer-credit
  layout in all footers (landing, customer, role screens) — a single
  centred line on desktop, clean stacked centred lines on mobile
  ("Developed by" / name / "AI Engineer" / links), and the name
  **Gazi Shaharabi Anwar Tuhin** never breaks mid-name.

## Header/footer, food photos, richer demo — changelog 31 Dec 2026

- **Header + footer everywhere:** sticky header (logo/name, Login,
  language) on all screens; landing keeps its full footer, customer
  menu its compact powered-by footer, and profile/chef/manager/admin
  screens now end with a shared footer (এই ভাই · eivhai.com, developer
  Gazi Shaharabi Anwar Tuhin, AI Engineer, Portfolio/GitHub/LinkedIn).
  Footer is after the content, so chef/POS workflow is never blocked.
- **Text/alignment/colour audit:** one type scale (12 caption / 14
  secondary / 16 body / 20 / 24 / 32 headings / 48 hero only), one
  deep-green shade family, balanced heading wrap, dark chef surface
  contrast variables (`--dim` lifted for >=4.5:1 on the dark green),
  consistent max-width/padding in header and footer, 44px footer links.
- **Food image upload:** manager add/edit dish form uploads a food
  photo (preview, PNG/JPG/WebP/GIF only, max 5 MB, client-side resize
  to max 1200px JPEG before upload). Real mode stores it in the
  Supabase Storage bucket **`menu-images`** (created by
  `supabase_schema.sql`: public read, only that restaurant's manager
  or admin can write, path `<restaurant_id>/<item>-<ts>.jpg`) and saves
  the public URL to `menu_items.image_url`; customer menu shows it.
  Availability toggles/text edits no longer wipe the photo. Demo mode
  keeps the compressed photo in memory (data URL, resets on reload).
- **Richer demo seed:** 3 restaurants (Café Agrabad, Dhaba House,
  Rooftop 71), each with its own menu incl. food photos (stable
  Unsplash CDN URLs), tables, 8 sample orders in every status, a
  waiting waiter call, reviews/suggestions and a pending booking —
  in both the in-memory demo and the SQL seed (re-run safe).
- Setup note: re-run the whole `supabase_schema.sql` once to create
  the `menu-images` bucket + storage policies and the extra seed;
  no new env vars, no secret keys in the frontend.

## Standing-lessons polish — changelog 31 Dec 2026 (later)

Micro-interactions: button press scale, glass auth modal with pop-in,
login tab glide, error shake, toast-in notices, optimistic kitchen
order-status (instant column move, rollback on error), deferred menu
search, existing skeleton/empty states kept. Security: demo PIN fill
and Forgot-PIN are hidden in real backend mode (PIN never grants real
manager/admin access; email login + RLS does), menu photo upload now
rejects non-image files and files over 5 MB before upload, no
`dangerouslySetInnerHTML` anywhere (names/menu/feedback render as
escaped React text), no tokens stored beyond the Supabase session.
Design stays one deep-green colour family with glass surfaces;
developer info in the landing footer.

## Real backend (Supabase) — changelog 31 Dec 2026

Ei Bhai now has a real backend: **Supabase Auth + Postgres + Row Level
Security**, frontend stays on Vercel. Roles, exactly as defined by the
owner:

- **Admin** = Tuhin himself, the Ei Bhai platform owner — sees all
  restaurants and subscriptions.
- **Manager** = Tuhin's customer, the restaurant owner — manages only
  their own restaurant (menu, orders, kitchen, waiter calls).
- **Customer** = the manager's customer — orders as **guest** with no
  login, or logs in to save their own order history.

What is real when Supabase is connected: restaurant/menu listing, guest
and customer order placement (prices checked server-side in the
`place_order` RPC — client-sent prices are ignored), waiter calls,
kitchen order status, manager dashboard orders/menu, admin restaurant
list, customer saved order history. RLS guarantees guests and customers
can never read anyone else's orders, and a manager can never touch
another restaurant. New sign-ups are always Customers; Manager/Admin
roles are only set by the Admin in SQL, never by the app. Only
`@gmail.com` addresses may sign up / sign in (same rule as the chatbot).

**Demo fallback:** if the two env vars below are missing, the site keeps
running exactly as before on in-memory demo data (Manager PIN `1234`,
Owner/Admin PIN `9999`, resets on reload) — it never breaks. In real
mode the PINs no longer unlock anything; email login does. The kitchen
(chef) screen needs one manager/admin login on the kitchen device,
because RLS does not expose orders to guests.

Not yet migrated (still demo data / clear "not migrated" error in real
mode): billing & PortPos payment, expenses, stock, staff, offers,
bookings, games/rewards, hardware orders, subscription payments,
broadcasts, logo upload. Cash ordering works end to end.

### Owner setup steps (one time, ~10 minutes)

1. supabase.com → **New project**, name `eivhai`, set a strong database
   password (save it in your password manager — never share it).
2. **SQL Editor → New query** → paste the whole `supabase_schema.sql`
   from this repo → **Run**. (Safe to re-run.)
3. **Authentication → Sign In / Providers → Email**: keep Email enabled.
   For smooth customer sign-up, turn **Confirm email OFF** (free-tier
   email rate limits otherwise block sign-ups).
3b. **Continue with Google** (same for Admin/Manager/Customer):
   - Supabase **Authentication → Sign In / Providers → Google** → enable.
     Supabase shows a **Callback URL** like
     `https://<project-ref>.supabase.co/auth/v1/callback` — copy it.
   - Google Cloud Console → APIs & Services → Credentials → Create
     **OAuth client ID** (Web application). Under **Authorized redirect
     URIs** paste that Supabase callback URL. Copy the Client ID and
     Client secret into the Supabase Google provider form and Save.
     (Never paste the Google client secret into the repo or Vercel.)
   - Supabase **Authentication → URL Configuration**: Site URL = your
     Vercel site URL; add the same URL under Redirect URLs.
   - New Google users become Customers automatically; promote
     Manager/Admin with the SQL in steps 7–8, same as email sign-ups.
4. **Project Settings → API Keys**: copy the **Project URL** and the
   **publishable (anon) key**. Never copy the secret/service-role key
   into the frontend or Vercel.
5. Vercel → this project → **Settings → Environment Variables** → add
   for Production:
   - `VITE_SUPABASE_URL` = the Project URL
   - `VITE_SUPABASE_ANON_KEY` = the publishable (anon) key
6. Vercel → **Deployments → Redeploy** (env vars only apply to new
   deployments). Open the site: the Login panel should no longer say
   "Demo mode", and Café Agrabad with its menu should load from the
   database.
7. Create your **Admin** account: on the site, Login → নতুন account
   with your Gmail. Then in Supabase **SQL Editor** run (your email):
   ```sql
   update public.profiles set role = 'admin'
   where email = 'shaharabituhin@gmail.com';
   ```
   Log out and back in — you will see "Admin dashboard খুলুন".
8. Onboard a **Manager** (restaurant owner): they sign up on the site
   with their Gmail, you add their restaurant (Admin dashboard / SQL),
   then link them:
   ```sql
   update public.profiles
      set role = 'manager', restaurant_id = 1  -- their restaurant id
    where email = 'manager@gmail.com';
   ```
9. Customers need nothing: guest ordering works immediately; those who
   sign up get saved order history automatically.
10. Optional demo manager account for the login form's **Fill demo
    info** button: sign up on the site as `demo.manager@gmail.com` /
    `demo1234`, then run the step-8 SQL for that email with
    `restaurant_id = 1`. Visitors can then one-click fill and log in as
    the demo restaurant's manager. (Demo-mode PINs — Manager `1234`,
    Admin `9999` — are also shown on the landing Demo section and the
    PIN screens' Fill demo info buttons.)

Free-tier note: Supabase free projects pause after long inactivity —
unpause in the dashboard if login suddenly fails.

## Public demo (Vercel) — changelog 31 Dec 2026

The repo now deploys as a **client-only public demo** on Vercel
(`vercel.json` + Vite build of `client/`). There is no backend in the
demo: `stubs/space-sdk/client.js` answers every action in the browser
from seeded in-memory demo data (Café Agrabad / Dhaba House / Rooftop 71,
demo menu, orders), so landing, customer menu, kitchen and manager
screens all work for trying the product. Demo PINs: manager `1234`,
platform owner `9999`. Demo data resets on page reload; nothing is
saved or sent anywhere. Production remains Laravel + MySQL (see below).
Local `file:` dependencies were replaced with public npm versions
(`lucide-react`, `react-qr-code`) so `bun install` works on Vercel.

## Offline-first (all roles) + optional hardware bundle

**No internet? Keep working.** Customer, chef, manager/billing, print
and platform owner all work offline: the app shell and last synced
menu/state are cached on the device (service worker + on-device read
cache), and every write (order, waiter call, chef status/+5/+10, cash
confirm, expenses, menu edits, bookings, bill settle/split/tip/charity,
owner subscription/broadcast actions, hardware orders…) is saved in an
IndexedDB outbox with a client UUID. When internet returns it auto-syncs
to the database; the server dedupes by UUID (`sync_receipts`), so
retries never duplicate orders or bills. Conflicts resolve
last-write-wins in sync-arrival order, with client + server timestamps
recorded. A status bar on every screen shows offline / pending count /
all-synced, with retry/discard for rejected items. Printing (58/76/80mm
thermal, A4) works offline from bills/tickets saved on the device;
games and the reading corner are already local.

Honest limits: another device (e.g. the chef screen) sees offline work
only after it syncs, so **free customer Wi-Fi is still recommended**.
Online payment (PortPos bKash/Nagad/Card), PIN verify/reset and gateway
key changes need live internet and are never queued. Queued manager/
owner actions keep their PIN in the device outbox only, to authorise
the replay.

**Hardware bundle (optional add-on):** restaurants can order a tablet
POS, kitchen tablet, 58/80mm thermal printer and QR stand cards (or the
full bundle) together with the subscription, from the landing Hardware
section or manager dashboard Settings. One-time prices are set by the
owner in super admin (Hardware bundle panel; 0 = "order to get the
price" until set). Orders land in the owner inbox as
pending → confirmed → delivered. Hardware is never required — the
software runs on the restaurant's own phone/tablet.

## ⚠️ Before you push / launch — read this first

1. **Keep the GitHub repository PRIVATE.** This source contains demo
   workspaces and demo PINs. Do not make it public until demo data and
   demo PINs are removed.
2. **Demo PINs must be changed before any real launch:**
   manager `1234`, platform owner `9999`. The manager dashboard shows a
   red warning while the demo PIN is active, and weak PINs
   (1234/0000/1111/9999…) are rejected for new/changed PINs — but the
   seeded demo tenants still use them so the demo can be opened.
3. **Never commit secrets.** `.env` is git-ignored; use `.env.example`
   as the template. PortPos keys live server-side only and are shown
   masked in the manager UI.
4. **Brand & domain:** এই ভাই (Ei Bhai), **eivhai.com**, deep green
   `#0B3D26`. Logo: square box-font Bangla "এই ভাই" with QR corner
   squares + eivhai.com below (`client/src/assets/eivhai-logo.png`,
   icon-only `eivhai-icon.png`, favicon/PWA icons in `client/public/`,
   original + brand sheet in `brand/`). SEO/canonical/OG/sitemap/footer
   point at eivhai.com. Restaurant URL pattern:
   `eivhai.com/<restaurant-slug>?table=T107` (in this build the QR
   encodes `?r=<slug>&table=<n>&k=<token>`; map the pretty path to it
   on the production server). The chosen production stack is
   **Laravel (PHP) + MySQL**, which runs on cheap Bangladeshi shared
   hosting or a small VPS — no expensive server needed to launch.

## What is in this ZIP

- `client/` — React + TypeScript + Tailwind client (landing, customer,
  chef/kitchen, manager, platform owner; Bangla/English toggle).
- `client/public/` — `robots.txt`, `sitemap.xml`, `manifest.webmanifest`,
  `sw.js` (production server must serve these at the site root).
- `server/src/` — typed server actions + Drizzle schema (SQLite here;
  see production notes for MySQL).
- `drizzle/` — SQL migrations, including
  `0022_qr_secret_broadcasts_drop_wifi_chef_pin.sql`.
- `DATA-PLAN.md` — product decisions, pricing, payment facts, QA notes.
- `brand/` — final এই ভাই logo + brand sheet (original files).

This source is in the Muse web-artifact format (typed actions +
per-artifact SQLite). It runs as-is inside Muse as the hosted demo.

## Production architecture (chosen stack: Laravel + MySQL)

Owner decision, 23 Dec 2026: the production stack is **Laravel (PHP)
API + MySQL + this React PWA frontend** — not NestJS. Why Laravel
fits this product best: multi-tenancy, subscription billing and admin
panels are Laravel's home ground; MySQL is its natural database;
Bangladeshi shared hosting runs PHP/MySQL cheaply, so launch cost
stays low for small restaurants; and PHP/Laravel closes a real skill
gap for the owner. The one thing to plan carefully is real-time
(chef screen), handled below.

- **Frontend:** the existing React + TypeScript PWA, built to static
  files and served by Laravel (or any static host) at eivhai.com.
  It talks to the API over JSON; the offline outbox/read-cache code
  (`client/src/offline.ts`) carries over unchanged.
- **Backend:** Laravel API. Each hosted action maps 1:1 to a REST
  endpoint, grouped by domain module (tenants/subscriptions, menu,
  orders, billing, payments, staff, games, suggestions, hardware).
  Eloquent models mirror `server/src/schema.ts` table-for-table;
  Laravel migrations replace the Drizzle ones.
- **Multi-tenancy:** single database, every operational table carries
  `restaurant_id`; a global Eloquent scope + middleware resolves the
  tenant from the slug and scopes every query, so tenants stay fully
  isolated exactly as in this build. Pretty URL
  `eivhai.com/<slug>?table=T107` is a Laravel route that resolves the
  slug + table and verifies the per-table QR token server-side.
- **Auth:** Laravel **Sanctum** tokens for manager/platform sessions
  (PIN login stays: PIN verified against a bcrypt/argon2 hash via
  `Hash::make`, lockout + `throttle` rate limiting built in).
  Customers and the chef display stay no-login, guarded by the
  per-table QR secret token as today.
- **Queues + scheduler:** Laravel queues (database driver is enough
  to start; Redis later) for SMS/email PIN resets, receipt/broadcast
  jobs and PortPos callback processing. The scheduler runs the
  **prepaid subscription billing** daily: trial-end reminders,
  pay-before due notices, grace start (ordering paused) and
  suspension after the 3-day grace — the same `billingOf` rules.
- **Real-time chef screen:** **Laravel Reverb** (first-party
  WebSockets) broadcasting new-order / waiter-call events to the
  kitchen and manager screens on a VPS; on shared hosting without
  WebSocket support, fall back to the current 3-second polling —
  the UI already polls, so both modes work.
- **Offline sync API:** `POST /api/sync` accepts the outbox batch;
  each queued write carries its client UUID, the server records it
  in `sync_receipts` and dedupes retries (idempotent — no duplicate
  orders/bills), last-write-wins in sync-arrival order with client +
  server timestamps kept, exactly as implemented here.
- **PortPos:** per-restaurant merchant keys stored encrypted
  server-side (Laravel `Crypt`), never sent to the frontend (masked
  in manager UI). Invoice creation, hosted-checkout redirect and
  server-side callback/IPN verification (tenant, table token,
  amount, invoice) before a bill is marked paid.
- **Hosting:** start on cheap BD shared hosting (PHP + MySQL) or a
  small VPS; **Docker** (app + MySQL + queue worker + Reverb in one
  compose file) when moving to a VPS/AWS. HTTPS everywhere, daily
  MySQL backups.

### Migration steps from this hosted demo

1. `laravel new eivhai` (API), configure MySQL, Sanctum, queues.
2. Recreate the schema as Laravel migrations from
   `server/src/schema.ts` (same table/column names); seed plans and
   demo tenants only in a demo environment.
3. Port each action in `server/src/actions.ts` to a controller
   method, keeping validation, tenant scoping, PIN checks, rate
   limits and the prepaid `billingOf` rules identical.
4. Point the React client's `api.ts` at the Laravel endpoints
   (same request/response shapes), keep the offline outbox as-is,
   and implement `POST /api/sync` with UUID dedupe.
5. Wire Reverb events (or keep polling), scheduler billing jobs,
   SMS/email provider, and real PortPos keys per restaurant.
6. Deploy on shared hosting/VPS with HTTPS, set each restaurant's
   public ordering link, reprint QR cards, scan-test a printed card,
   change demo PINs, and remove demo tenants before charging.

## Security model (current state, honestly)

Implemented:

- **Per-table QR secret token** (`?r=<slug>&table=<n>&k=<token>`),
  derived server-side from a per-restaurant secret, verified on customer
  reads/writes (order, waiter call, bill, split share, payment intent,
  game score, review). Without a valid token a real tenant's table
  orders/bill/shares are hidden and writes are rejected.
- **Demo tenants are open by design** (`cafe-agrabad`, `dhaba-house`,
  `rooftop-71`) so anyone can try ordering from the landing page.
  Restaurants created through onboarding are token-enforced.
- **Tenant isolation:** every operational table carries `restaurant_id`
  and actions scope queries by it.
- **PIN hashing + lockout:** manager/platform PINs are stored hashed
  (salted SHA-256 in this build), 5 failures → 5-minute lock.
- **Cash safety:** customer cash stays "Cash pending" until the manager
  confirms receipt; any supplied manager PIN must verify before a bill
  is marked paid. Online payment marks paid only after server-side
  verification of the PortPos callback (tenant, table token, amount,
  invoice).
- **Rate limits** on registration, orders, bookings, payment intents,
  game scores, reviews, waiter calls (60s cooldown), PIN reset codes.
- **Input sanitisation** (control/angle-bracket stripping + length caps)
  on customer/manager free text; React escapes output (XSS-safe).
- **Secrets never sent to the frontend:** PortPos keys masked, QR secret
  never exposed (only derived per-table tokens on the manager QR sheet),
  Wi-Fi password is not stored at all (column purged), chef has no PIN
  (kitchen display is no-login by design — keep it on a trusted device).
- **PIN reset:** code shown in-browser only for demo restaurants; for
  real tenants/platform it is never returned in an action response.

Production blockers (must do before charging real restaurants):

- [ ] Port to Laravel (PHP) API + MySQL for standalone hosting
      (Sanctum auth, queues/scheduler, Reverb or polling, Docker on
      VPS); bcrypt/argon2 PIN hashing via `Hash::make`.
- [ ] Real PortPos merchant keys + live hosted checkout (currently a
      clearly labelled sandbox simulation).
- [ ] Real SMS/email provider for PIN reset codes; remove the demo
      simulated-SMS panel.
- [ ] Register the production domain, set each restaurant's public
      ordering link, reprint QR cards, and scan-test a printed card.
- [ ] Serve `robots.txt` / `sitemap.xml` / manifest / service worker at
      the root; serve the PWA icons from `client/public/` and regenerate the sitemap with one URL per active restaurant.
- [ ] Change demo PINs / remove demo tenants; force PIN creation on
      first manager/platform access.
- [ ] Physical thermal-printer test (58/76/80mm + A4), database
      backups, uptime/error monitoring, HTTPS everywhere.

## SEO / AEO

Title/meta description (Bangla), canonical, Open Graph + Twitter cards,
JSON-LD `SoftwareApplication` (with plan offers) and `FAQPage`, FAQ
section on the landing page, Privacy/Terms sections, custom 404 for
unknown restaurant slugs, `robots.txt` + `sitemap.xml` in
`client/public/`. Public restaurant profiles are indexable; manager /
owner / chef paths are disallowed in robots.

## Push to GitHub (no VS Code, Mac Terminal)

Create an empty **Private** repo named `restaurant-qr-ordering` on
GitHub (do not add README/.gitignore there), unzip this ZIP in
Downloads, then:

```bash
cd ~/Downloads && unzip -o restaurant-qr-ordering-source-v6.zip && cd restaurant-qr-ordering && test -f package.json && test -f .gitignore && git init && git add . && git status --short
```

Check `git status`: if `.env`, `app.db` or `node_modules` appears, STOP
and fix `.gitignore` first. Then:

```bash
git commit -m "Ei Bhai (eivhai.com) restaurant QR ordering SaaS" && git branch -M main && git remote add origin https://github.com/ShaharabiTuhin/restaurant-qr-ordering.git && git push -u origin main
```

GitHub password will not work for push — use a Personal Access Token
(GitHub → Settings → Developer settings → Personal access tokens,
`repo` scope) and never share the token with anyone.
