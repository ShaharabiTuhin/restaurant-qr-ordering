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
   on the production server). Shared hosting (e.g. Hostinger Premium)
   cannot run this backend — buy the domain only and host the app on a
   proper server/VPS or PaaS.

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
per-artifact SQLite). It runs as-is inside Muse. For standalone
deployment outside Muse, port the actions to **NestJS + MySQL + Docker**
(the owner's target stack) — the action handlers map 1:1 to REST
endpoints and the schema is already relational.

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

- [ ] Port to NestJS + MySQL + Docker for standalone hosting; add
      Redis/gateway rate limiting and bcrypt/argon2 PIN hashing.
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
cd ~/Downloads && unzip -o restaurant-qr-ordering-source-v4.zip && cd restaurant-qr-ordering && test -f package.json && test -f .gitignore && git init && git add . && git status --short
```

Check `git status`: if `.env`, `app.db` or `node_modules` appears, STOP
and fix `.gitignore` first. Then:

```bash
git commit -m "Ei Bhai (eivhai.com) restaurant QR ordering SaaS" && git branch -M main && git remote add origin https://github.com/ShaharabiTuhin/restaurant-qr-ordering.git && git push -u origin main
```

GitHub password will not work for push — use a Personal Access Token
(GitHub → Settings → Developer settings → Personal access tokens,
`repo` scope) and never share the token with anyone.
