# Data Plan

No external data sources are fetched at runtime. The artifact is a multi-tenant
restaurant QR ordering SaaS populated by owner onboarding, customer/staff input,
and seeded demo tenants (Café Agrabad on Standard/active, Dhaba House on
Basic/trial, Rooftop 71 on Premium/expired). Internal plan keys remain
starter/growth/pro in the database; labels shown are Basic/Standard/Premium.

Payment gateway facts supplied by the parent agent from its research (23 Dec
2026): PortPos (formerly PortWallet, by Portonics Limited) is a Bangladesh Bank
licensed PSO and PCI DSS Level 1 certified; no setup or monthly fee; card
2.5% + ৳1, bKash/Nagad/net banking 2.2% + ৳1 per transaction; merchant account
may require trade licence, eTIN/eBIN, NID and DBID. No real merchant keys exist
yet, so online payment runs as a clearly labelled sandbox simulation with the
full intent → hosted-checkout → server-side verification flow; keys, when
provided, are stored server-side only and shown masked. No PortPos URLs were
supplied, so none are linked.

Subscription plans (set by the owner, 23 Dec 2026): Basic ৳499/mo (up to 10
tables, QR menu + order + billing + chef display), Standard ৳999/mo (up to 25
tables, parcel, booking, offers, expenses/stock, counter POS, delivery intake,
staff attendance/payroll, games/reading, PortPos), Premium ৳1,999/mo
(unlimited tables, cross-table games/leaderboard, reports incl. food cost %,
multi-branch ready, priority support). 30-day free trial with full Standard
features. Subscription payments are recorded manually (bKash/Nagad/cash) by the
platform super admin for now.

Offline-first (owner decision reversed 23 Dec 2026): all roles (customer,
chef, manager/billing/print, owner) work without internet — app-shell +
read cache on device, IndexedDB outbox with client UUIDs, idempotent
server sync (sync_receipts dedupe, last-write-wins in sync-arrival order,
client+server timestamps), auto-sync on reconnect, Bangla/English status
bar with pending count. Honest limit in UI: another device sees offline
work only after sync; free customer Wi-Fi still recommended. Online
payment/PIN reset/gateway keys never queue. Manager sets Wi-Fi SSID in
profile; shown on table QR cards and customer menu header.

Optional hardware bundle (23 Dec 2026): tablet POS, kitchen tablet,
58/80mm thermal printers, QR stand cards, full bundle — one-time prices
owner-editable in super admin (seeded at 0 = ask-for-price; no prices
invented), order form on landing + manager Settings, owner inbox
pending/confirmed/delivered/cancelled. Software works on own devices;
hardware optional.

Competitor-parity modules (23 Dec 2026): recipe costing with plate cost/food
cost % and auto stock deduction on served, wastage log, counter POS/captain
ordering, item size variants + add-ons, manual/API-ready Foodpanda/Pathao-style
delivery intake with commission tracking, staff attendance + salary/advance/
bonus records feeding expenses, day-end Z-report with cash expected vs counted,
multi-branch via shared owner phone group with branch switcher and combined
overview, WhatsApp bill/offer links (wa.me) only to numbers customers gave for
booking/parcel, with opt-out wording. No real delivery-platform API credentials
exist yet, so delivery intake is manual and structured for API later.

Reading corner content (23 Dec 2026): short public-domain excerpts/summaries
(Rabindranath, Sarat Chandra, Bankim, Jane Austen, Conan Doyle, Lewis Carroll)
plus original summaries only for modern copyrighted titles (Himu, Feluda,
Atomic Habits) — no copyrighted book text. Expanded later 23 Dec 2026 at
owner request to 18 books: added Nazrul (অগ্নিবীণা/বিদ্রোহী), চোখের বালি,
শ্রীকান্ত, বিষবৃক্ষ, ঠাকুরমার ঝুলি, A Tale of Two Cities, Frankenstein,
The Great Gatsby, Treasure Island — same short excerpt/summary format,
existing book ids unchanged. Ratings shown are approximate
reader ratings for shelf display. Reading progress/bookmarks save per device
(localStorage); manager can toggle games/reading/reviews per tenant.

Table lifecycle, tips, charity, split, order IDs (23 Dec 2026): per-table seat
capacity + zone set at onboarding (all-same or per-table) and in manager
Tables floor view (Free/Occupied/Bill pending cash/Reserved/Cleaning).
Customer cash payment stays "Cash pending" until manager taps Done
(confirmCashReceived); split-bill cash shares likewise pending until manager
confirms; online PortPos verified payment settles immediately. After Done the
table is Needs cleaning until waiter/manager taps "Cleaned — Ready". Tips
(preset/custom, optional) and charity donation (Manobik Fund, never
pre-ticked, manager can rename/disable) are recorded separately on bills,
shown on receipts; manager records charity spending (meals fed) shown on a
transparent public charity board. Order ID format T07-231226-0150-003
(table-DDMMYY-HHMM 24h-daily serial from 000, Asia/Dhaka, shared sequence for
parcel P- and delivery D-); table/date/time/serial stored separately.
Display dates DD/MM/YY, times 24h. Forgot-PIN demo code is shown in a
simulated SMS panel by explicit owner request for the hosted demo only;
production must send via SMS/email provider and never return the code.

Menu photos, size, extra requirements, drinks (23 Dec 2026): each menu item
has an optional manager-uploaded food photo (blob storage, client-side
downscaled to max 1200px JPEG for slow mobile internet); with no photo the
item renders with no image anywhere (customer menu, customize sheet, POS,
manager list, public profile) — no placeholder. Size variants and priced
add-ons (e.g. Extra sauce) are manager-defined per item. Customers (and
captain/POS, delivery intake) can add a per-item extra requirement via quick
chips (ঝাল কম/বেশি/ছাড়া, Extra sauce, Sauce কম, লবণ কম, পেঁয়াজ ছাড়া, তেল কম;
drinks/coffee: বরফ কম/ছাড়া, বেশি ঠান্ডা, চিনি কম/ছাড়া/বেশি) plus free text;
it is stored on the order item's modifier label (✎ …) so chef, manager,
receipt and bill all show it. New "Drinks" category (পানি/কোল্ড ড্রিংকস):
manager quick-add presets (Mineral Water, Coca-Cola, Sprite, Fanta, Mojo
with ml size variants) prefill the form for price review — drinks appear
only if the manager adds them; fresh demo seed includes Mineral Water +
Coca-Cola.

Call waiter / Need help alarm (23 Dec 2026): prominent floating button on
customer mobile (always reachable, above the cart bar) plus in-page button;
optional reason (পানি/বিল/সমস্যা/অন্য কিছু) + note. Manager screen (all
sections, 3s polling) shows a flashing red alarm banner with table, reason,
24h time and live waiting timer, WebAudio beep + vibration repeating every
20s until acknowledged (mute toggle; sound unlocks on first tap per browser
autoplay rules). Acknowledge (আসছি) stops the alarm, Done clears; floor view
highlights the calling table with the same actions. Calls are logged in
waiter_calls with reason/note/call count/ack/resolve timestamps and shown as
history in manager overview. Spam control: one active call per table, 60s
cooldown, then urgent re-call re-alarms the same row (callCount++).

Multi-floor tables (23 Dec 2026): numbering mode chosen in onboarding setup
and changeable later in manager Tables & QR. Single floor = T1, T2 … T13
(order ID T13-DDMMYY-HHMM-serial). Multi-floor = first digit is the floor:
T107 = 1st floor table 7, T316 = 3rd floor table 16, ground = T007 (floor 0,
manager can rename floors, e.g. "Rooftop"). tableNo stores floor*100+seq;
floors defined with tables/seats/zone per floor. QR cards grouped by floor
with big "Table T107" + floor name under the QR; customer table selector,
floor view (grouped + filterable), waiter alarm, kitchen, POS, booking and
billing all show floor+table. Switching modes never touches order/bill
history and writes old->new table aliases so already-printed QR cards keep
resolving to the same-sequence table on the first floor (customer state
returns resolvedTableNo and the client syncs).

Language, declutter, UX, waiting games (23 Dec 2026): global Bangla/English
toggle in the header on every role screen (landing, customer, chef, manager,
owner, PIN gates), persisted per device (localStorage eivhai-lang,
Bangla default). Main screens keep only daily work; rare items sit in a
3-dot More sheet — customer (offers, games, reading, info, charity, allergy),
chef (voice/sound/refresh), manager (main nav Overview/Orders/Tables/
Billing/Bookings; POS, kitchen, menu, expenses, staff, games, reports,
settings under More; mobile bottom bar 5 + More), owner (Overview/
Restaurants/Alerts; Subscriptions/Payments/lock under More). After an order
is placed the customer waiting section leads with status/countdown plus big
Play / Read cards (one tap); before ordering games/books stay in More.
UX: menu search + category chips, order in 2 taps (Add → Place order with
total), sticky cart bar with per-line qty and Undo after removal, skeleton
loading, clear empty states, confirm only for destructive deletes (menu
item/staff/offer), plain Bangla/English errors with next step, 44px+
touch targets. Games: Ludo (2–4 players same table or vs computer, quick
2-token version), Chess/দাবা (vs computer easy + same-table 2P, legal
moves/check/checkmate, no castling/en-passant), Tic-Tac-Toe (vs computer,
same-table 2P, cross-table challenge ranking on Premium) alongside memory/
tap race/quiz; wins submit scores (game enum extended ludo/chess/ttt, no
migration needed) feeding the existing leaderboard/reward system.

Fix pass (23 Dec 2026, owner bug report): role nav only in landing header;
inside chef/manager/owner screens role switching lives in the header 3-dot
menu, customer screen shows no role nav at all (only a minimal home link in
its own More sheet) and no restaurant switcher. Brand theme: picking a
colour applies live to the whole screen (all shades set explicitly) and a
"Save theme" button persists it via updateBrandColor; QR codes use the brand
colour. Menu categories are manager-defined (menu_categories table):
add/rename/delete (items move to another category)/reorder in manager Menu;
customer chips follow that list/order; saving an item, bulk paste or
onboarding with a new category name creates it. Item image upload is a
prominent dashed area at the top of the item form with preview/remove.
Waiting games are on every plan (cross-table ranking stays Premium); after
placing a dine-in order the waiting section auto-opens games and scrolls
into view. Typography: Noto Sans Bengali added, readable scale (body/input
16px), cart bar/drawer resized for 360px, menu card price/Add on own row,
touch targets >=44px. Chef kitchen board redesigned: dark brand board, live
clock + counts, status columns, big table/floor, timer colour states with
progress bar, highlighted notes/modifiers, parcel/delivery badges, +5/+10
and 72px Ready buttons, new-order flash. QR downloads: per-table PNG/PDF/SVG
card (logo, restaurant, QR, BIG "Table T107 · floor" directly under QR,
seats, free Wi-Fi name only — Wi-Fi password removed from QR cards, customer
menu and manager settings), reception parcel card likewise, and "Download
all QR — A4 PDF" (6 per page default 2x3, or 8 per page 2x4, dashed cut
guides, reception card optional) generated client-side as a real PDF.
Project ZIP for the owner is built from source (no node_modules/secrets)
with README + .env.example.
QR PDF preview (23 Dec 2026): before downloading, manager can preview the
exact A4 pages (6 or 8 per page, page navigation, cut guides, big table
numbers) and each single table/reception card in a modal rendered from the
same canvas the PDF is built from, then Download/Print PDF from the preview.
QR codes always encode a real working URL (manager's public ordering link if
set, else current page address) with r/table/parcel params.

Security/SEO/QA fix pass (23 Dec 2026, v3 ZIP): per-table QR secret token
(?r=slug&table=n&k=token) verified server-side on customer reads/writes;
seeded demo tenants stay open by design for landing-page trials, onboarded
tenants are token-enforced. Wi-Fi password column purged (heal drop +
migration 0022 also drops chef_pin, adds qr_secret + broadcasts); chef has
no PIN (only manager + platform login). Daily order serial is max-based
from 000 (Asia/Dhaka, shared dine-in/parcel/delivery sequence), duplicate
serials repaired on seed heal, order_date/time/daily_serial backfilled.
Demo backfill adds Drinks items, menu_categories rows, sample
variants/addons/spice/allergy without overwriting manager edits; Rooftop 71
demo is multi-floor (Ground 6 / 1st Floor 10 incl. T107 / Rooftop 14).
Weak PINs rejected, demo-PIN warning on manager dashboard, platform PIN
lockout, rate limits (registration/orders/booking/payment/games/reviews),
input sanitisation, customer cash stays pending until manager confirms and
any supplied manager PIN must verify before paid, PIN-reset code shown
in-browser only for demo tenants. SEO: Bangla title/meta, canonical + OG +
Twitter, JSON-LD SoftwareApplication/FAQPage, FAQ + Privacy/Terms sections,
custom 404 for unknown slug, client/public robots.txt + sitemap.xml +
manifest + sw.js (production server serves at root; PWA icons still empty).
The earlier working domain (assumed, purchase unconfirmed) was
superseded 23 Dec 2026 by the final brand below.
Cross-project ideas shipped: PWA install section, owner broadcast to manager
dashboards, public-profile share button, leaderboard medals, booking
countdown + .ics calendar download, onboarding menu templates
(cafe/fast-food/Bangla), launch checklist in onboarding + README.
Typography: 12/14/16/20/24/32 scale, body 16px/1.5, dim darkened for
contrast, 44px targets. Footer: (then the working name) + Developed by Gazi Shaharabi
Anwar Tuhin, stuhin.tech, shaharabituhin@gmail.com, Chattogram (no phone,
no PINs); customer footer minimal "Powered by …".

Final brand (23 Dec 2026, owner-approved): **এই ভাই (Ei Bhai)**,
domain **eivhai.com**, deep green **#0B3D26**. Logo is the owner's
final file (square box-font Bangla এই ভাই with QR finder squares at
the corners + eivhai.com below; brand sheet shows primary/stacked/
app-icon/horizontal/mono variants). Embedded trimmed as
`client/src/assets/eivhai-logo.png`, icon-only crop
`eivhai-icon.png` (header, favicon via JS, customer/receipt footer),
`client/public/favicon.png` + `icon-192.png`/`icon-512.png` for
standalone PWA. Every previous working-name/domain reference replaced (landing hero + footer, header, SEO meta/OG/
Twitter/JSON-LD, FAQ/Privacy/Terms copy, QR card + receipt
"Powered by এই ভাই · eivhai.com", README, robots/sitemap/manifest).
Restaurant URL pattern: eivhai.com/<slug>?table=T107 (QR still
encodes ?r=<slug>&table=<n>&k=<token> in this build; pretty path is
a production-server mapping). Default brand colour is now #0B3D26
(theme, schema/action defaults, onboarding, Deep Green preset);
existing tenants keep their chosen colour. Source ZIP v4:
workspace/your_files/restaurant-qr-ordering-source-v4.zip (includes
brand/ logo + sheet, .gitignore, README with private-repo warning,
.env.example; no secrets/node_modules/db).

Prepaid billing (23 Dec 2026, owner rule): after the 30-day free
trial, each month is paid BEFORE that month starts — payment buys
the next cycle, no postpaid. Server `billingOf` derives state
trial / trial_paid (next month paid in advance during trial) / paid
/ grace (3 days after cycle start unpaid, ordering paused) /
suspended, with cycleEndsAt = payBeforeAt = nextCycleStartsAt and
graceEndsAt; exposed on tenant + platform tenant rows. Paying early
stacks from the cycle end (advance), paying in grace starts a new
cycle that day; trial Standard features run until trial end even if
the next month is already paid. Manager banner + overview/settings,
owner due lists (pay-before dates, amounts, paid-in-advance badge),
landing pricing/FAQ/Terms, onboarding success and the paused-ordering
screen all state the prepaid rule in Bangla/English.

Anonymous suggestions (23 Dec 2026, owner request): customers can
suggest improvements with no login and no name/phone (optional
contact only if they choose, optional star rating). Two categories:
restaurant feedback -> that restaurant manager's private inbox;
Ei Bhai site/app suggestion -> platform owner inbox (manager never
sees it; owner sees which restaurant it came via as context only).
No table number stored, so a suggestion cannot be tied to a party.
Entry points: customer More menu + after order/bill button.
Spam rate-limit per restaurant; manager/owner mark seen/resolved
(suggestions table, migration 0023).

Production stack decision (23 Dec 2026, owner chose the best option):
**Laravel (PHP) API + MySQL + React PWA frontend** — supersedes the
earlier NestJS plan. Rationale: multi-tenancy/subscription/admin are
Laravel's strength, MySQL is native, cheap Bangladeshi shared hosting
runs PHP/MySQL (low launch cost), and PHP/Laravel closes an owner
skill gap. Architecture: Sanctum auth (PIN login kept, bcrypt/argon2
hashes, throttle rate limits), single-DB multi-tenancy scoped by
restaurant_id with pretty slug routes + per-table QR tokens, queues +
scheduler for prepaid subscription billing (trial/pay-before/grace/
suspend) and SMS/email, Laravel Reverb WebSockets for the chef screen
on a VPS with the existing 3s polling as shared-hosting fallback,
offline outbox sync API (`POST /api/sync`, client-UUID idempotency via
sync_receipts, last-write-wins), PortPos per-restaurant keys encrypted
server-side with callback verification, Docker compose (app + MySQL +
queue + Reverb) for VPS/AWS. Full plan + migration steps from the
hosted demo are in README.md ("Production architecture"). No feature
changes in this decision. Source ZIP v6:
workspace/your_files/restaurant-qr-ordering-source-v6.zip.
