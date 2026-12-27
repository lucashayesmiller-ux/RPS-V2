# Rick's Pro Shop · Rental Manager (v3 — Netlify + direct Supabase)

Same UI as the original static demo. Now backed by Supabase, with a
Shopify order sync, on Netlify's free tier (chosen over Vercel because
Netlify's free tier allows commercial use).

**Login:** shared staff passcode (real Supabase Auth login now — see the
security section below for what changed and why)

---

## Architecture — and why it's built this way

- **Frontend talks to Supabase directly**, using the *publishable* key
  (`frontend/supabase-config.js`) and Row Level Security policies
  (`supabase/schema.sql`). No backend API for listing, creating, or
  updating rentals — the browser calls Supabase's REST API itself.
- **One Netlify Function** (`netlify/functions/shopify-sync.js`) exists
  only because it holds the one genuine secret in this app: the Shopify
  Admin API token. That token can't go in the browser — anyone could
  copy it out of the page and hit Shopify's real API with it. Everything
  else (reads/writes to Supabase) uses the same publishable key the
  frontend uses, not a service-role key.

**Why not the Supabase secret/service-role key at all?** The service-role
key bypasses RLS entirely — anything holding it has full, unrestricted
database access, including tables and operations this app doesn't even
use. The only reason to reach for it is a case RLS genuinely can't
handle. There isn't one here: the frontend needs to read/write the
`rentals` table, and RLS already grants that to the publishable key (see
below); the sync function needs the same. So the service-role key is
simply never used anywhere in this codebase.

**Why this keeps Netlify usage (and cost) low**: regular app usage —
staff opening the app, checking in a rental, editing setup details —
never touches a Netlify Function at all, since it talks to Supabase
directly. The only function invocation is the Shopify sync, and that
only runs when someone taps the sync button. Free-tier Netlify function
limits aren't a realistic concern at this usage pattern.

## ⚠️ Read this before going live: the shared staff login

This app has one login for everyone — no individual staff accounts. The
in-app passcode screen calls Supabase Auth (`signInWithPassword`) against
a single shared account, and RLS policies are scoped to `authenticated`
(see `supabase/schema.sql`) — so without a valid session, nobody can read
or write the `rentals` table at all, even with the publishable key.
**This is now a real access boundary**, not a UI-only PIN — earlier
versions of this app used `anon` RLS policies, which meant the table was
reachable directly by anyone who copied the publishable key out of the
page source. That's fixed.

What this doesn't give you: since it's one shared account, there's no
per-staff audit trail (you can't tell which staff member made a change),
and revoking access means changing the passcode for everyone, not just
one person. Fine for a small shop; worth knowing if that ever matters
enough to want individual logins instead — that'd be a bigger change
(a real staff-accounts system), not built here.

**Treat the passcode like a real password, because it is one now** — it's
literally the password to a Supabase Auth account guarding customer
names, contact info, and physical measurements (including for minors).
Don't reuse something trivial.

## One-time setup (~20 min)

**1. Supabase — schema**
- Open your project: `vfefipwxeqefdtspzowk`.
- SQL Editor → paste `supabase/schema.sql` → Run. Creates the table,
  indexes, RLS policies (scoped to `authenticated`), and a couple of demo
  rows so the app isn't blank on first load.

**2. Supabase — staff login**
- Authentication → Users → Add user.
- Email: `staff@ricksproshop.local` (must match `STAFF_EMAIL` in
  `frontend/supabase-config.js` — already set to this by default).
- Password: pick a real one, 6+ characters (Supabase's minimum) — this
  is also the 6-digit passcode staff will type into the app, so digits
  only if you want it to work cleanly on the numeric keypad.
- Toggle "Auto Confirm User" on (should be the default for users created
  this way) — the app only ever calls sign-in, never self-serve sign-up,
  so an unconfirmed account would just fail to log in.

**3. Shopify**
- Rick's store already has a "Rental App" installed with the right
  scopes (`read_orders`, `read_customers`, `read_products`) — reuse it.
- Settings → Apps and sales channels → Develop apps → Rental App → API
  credentials → reveal the Admin API access token → copy it straight
  into Netlify (next step), not into a chat or a text file.
- Rentals are identified by **product**, not a tag — any line item whose
  title/SKU contains `rental` is treated as one. See the comment block
  at the top of `shopify-sync.js` for the full logic.
- **This only ever reads from Shopify** — it never fulfills, edits, or
  creates anything in Shopify, and nothing about the live store or
  checkout is touched by running a sync. Only rental products are ever
  imported; nothing retail. The app also never creates orders back in
  Shopify — a walk-in created in-app only ever writes to Supabase.

**4. Netlify**
- Import this repo (or drag-and-drop the folder into a new Netlify site).
- Site configuration → Environment variables, add (see `.env.example`):
  - `SUPABASE_URL`
  - `SUPABASE_ANON_KEY` (the publishable key)
  - `STAFF_EMAIL` (same as step 2)
  - `STAFF_PASSWORD` (same password as step 2 — this one's a real secret)
  - `SHOPIFY_DOMAIN`
  - `SHOPIFY_ADMIN_TOKEN`
  - `SHOPIFY_RENTAL_KEYWORD` (optional, defaults to `rental`)
- Deploy.
- Open the app, enter the passcode from step 2, then use the topbar sync
  icon (or Settings → Shopify Sync) to pull in real orders for the first
  time.

**One operational note**: free-tier Supabase projects auto-pause after 7
days with no activity. For a seasonal ski shop, that could mean the
database is paused going into the season if nobody's opened the app —
worth a quick check (or a calendar reminder) before opening day if it's
been idle a while. Waking a paused project just takes opening it in the
Supabase dashboard.

## Real-time sync (optional, in addition to the manual button)

By default, rentals only pull in from Shopify when someone taps the sync
button. `netlify/functions/shopify-webhook.js` adds a real-time path —
Shopify pushes each new order to this function the moment it's placed,
instead of waiting for the next manual sync. Both use the exact same
mapping logic (`netlify/functions/_lib/shopify-mapping.js`) and both
upsert on `shopify_line_item_id`, so running one after the other never
creates duplicates — the manual button remains a useful backup even with
the webhook active.

**Setup:**
- Shopify Admin → Settings → Notifications → scroll to Webhooks → Create webhook
  - Event: `Order creation`
  - Format: `JSON`
  - URL: `https://ricksproshop.netlify.app/.netlify/functions/shopify-webhook`
    (the direct function URL — not the `/api/*` alias, one less layer for
    Shopify's retries to hit)
- Copy the signing secret Shopify shows after saving.
- Netlify → Environment variables → add `SHOPIFY_WEBHOOK_SECRET` with that value.
- Redeploy.

This adds one more thing worth knowing given you asked earlier about
limiting Netlify usage: **every** order placed at the store — rental or
not — triggers this function once, since Shopify doesn't know which
orders are rentals until the function itself checks. Filtering happens
after receipt, same as manual sync. For a small shop's order volume this
is very unlikely to matter on the free tier, but it's a real (small)
increase in invocation count from before, worth knowing rather than
assuming it's free.

The webhook fails closed if `SHOPIFY_WEBHOOK_SECRET` isn't set — it
returns an error rather than silently accepting unverified requests to
what is otherwise a publicly guessable URL. Until you've done the setup
above, the manual sync button is the only path — that's expected, not
broken.

## Known limitations / things to revisit

- **DIN calculator**: the math is internally consistent, but the
  "verified against RentMaxZ" claim from the original demo couldn't be
  confirmed, so that wording was removed from the UI. Worth checking
  against a current ISO 11088 chart before relying on it for real
  binding settings.
- **No return/end date is captured at checkout** — only a pickup date.
  Synced rentals default to `days: 1` unless the variant title looks
  like a multi-day promo (e.g. "2 for 3" is read as a 3-day rental — a
  best-effort guess, confirm this interpretation is actually right).
  Staff set the real return date in setup, same as a walk-in.
- **Shoe size units aren't consistent across products** — one real order
  reports Mondopoint/cm sizing (`23.5`), another reports US sizing (`8`).
  Both get stored as-is in the same field without guessing which scale
  is which — worth having staff sanity-check this at setup rather than
  trusting it blindly, since it feeds into fitting decisions.
- **BSL (boot sole length) isn't captured at checkout** — still a manual
  in-store measurement step.
- **Multi-item orders are grouped by name**: if one person rents two
  separate line items (e.g. a snowboard + a helmet), they're merged into
  one rental card. Grouping is by matching first+last name within the
  order — if a checkout property is left blank, grouping falls back to
  treating that line item as its own person.
- **Only tested against seven real orders** covering every current
  product type. Good coverage, but not exhaustive — worth a quick check
  after the first real sync that everything landed as expected.
- **Re-sync overwrites manual edits** on Shopify-sourced rentals (it
  upserts the full row by `shopify_line_item_id`). Fine for picking up
  status changes from Shopify, but if staff edit a synced rental's
  details in-app and then re-sync, those edits get overwritten. Flag if
  that's not the behavior you want.
- **PIN is now a real login, not just a UI gate** — see the section above.
  Still worth knowing it's one shared account, not per-staff.

## Local dev

```
npm install
npx netlify dev
```

## Seasonal rentals — four products, season-long lifecycle

Rick's now sells four seasonal rental products through the Seasonal
Rentals page: Adult Seasonal Ski, Adult Seasonal Snowboard, Kids
Seasonal Ski, Kids Seasonal Snowboard. These import into RPS as rentals
like any other Shopify order — same statuses, same DIN/equipment setup
workflow, same manual sync and webhook paths. Two new columns
(`is_seasonal`, `age_group`) plus `shopify_product_id`/`shopify_variant_id`
are the only schema additions; everything else is reused.

**Identification**: centralized in `netlify/functions/_lib/shopify-mapping.js`
(`isSeasonalRentalItem`, `getSeasonalRentalType`). SKU is the preferred
signal, configurable via `SHOPIFY_SEASONAL_SKU_MAP` — until real SKUs are
set there, detection falls back to product title, which is actually
unambiguous for the current 4-product catalog (each title names both age
group and equipment type directly, e.g. "Kids Seasonal Snowboard Rental").

**Customer sizing data**: seasonal checkout is assumed to use the same
Infinite Options property pattern already proven for short-term rentals
(age/height/weight/ability/shoe-size, suffixed per-product) — the
existing generic property-normalization logic (`normalizeProps`) already
extracts these with zero seasonal-specific code, *if* Infinite Options is
actually used the same way for seasonal checkout. **This is unverified
against a real seasonal order** — none was available to check against
when this was built. Same lesson as every other Shopify integration
point in this project: send one real seasonal order through once it
exists, and this gets confirmed or corrected quickly rather than assumed.

**Adult/kids consistency**: the Shopify product is always the
classification authority — customer-entered age is never used to
silently reclassify a rental. If a Kids-product rental has an entered
age of 16+, it's flagged in the rental's notes for staff to confirm at
setup, not auto-changed.

**No short-term due date**: seasonal rentals get `end_date: "End of
Season"` and `days/end_iso: null`, by design, not missing data.
`isOperational()` in `frontend/trekker.js` has an explicit seasonal
exception for this — without it, a seasonal rental would sync correctly
and then silently disappear from the main view, since the normal
operational check requires a real end date. Status-based overdue
(`setStatus(id,'overdue')`) was already fully manual before this
change — nothing anywhere auto-computes overdue from dates — so
seasonal rentals were never at risk of being auto-flagged overdue in the
first place.

**Lifecycle**: identical states to a regular rental — `setup` (Needs
Setup) → `out` (picked up) → `returned`, at season's end. No new status
values were needed.

**Staff workflow for an incoming seasonal order**: open the rental
(marked SEASONAL + age group in the card badge and detail view) → run
the existing DIN/equipment setup workflow exactly as for any rental,
confirming/overriding whatever sizing data came from Shopify → mark
Out when the customer picks up → mark Returned at season's end via the
existing return flow.

**Filtering**: a second filter toggle (All Types / Seasonal / Regular)
sits next to the existing status filter, so seasonal rentals are easy to
locate during a busy setup rush without disrupting the existing filter.

**Migration**: run `supabase/migration-add-seasonal.sql` once, in
addition to `schema.sql` and `migration-add-iso-dates.sql` if not
already run. Safe to re-run.

## Phones (iPhone + Android) and customer QR intake

**Phones**: the app is a web app — open `https://<your-site>.netlify.app` in Safari (iPhone)
or Chrome (Android), sign in, then Share → *Add to Home Screen* (iPhone) / ⋮ → *Install app*
(Android). No App Store / Play Store needed. `manifest.json` + icons make it launch full-screen.
(`sw.js` is intentionally *not* registered: a caching service worker risks staff running stale
code after a deploy, and the app needs live data anyway.)

**Customer QR intake** — print `rps-intake-qr.png` and post it at the counter / on tags.
- QR → `/intake` (a separate, public page, `frontend/intake.html`). It loads **none** of the staff
  app code and has **no database credentials**. It posts one constrained form to
  `/api/intake` (`netlify/functions/intake.js`), which validates every field, rate-limits, and
  inserts as the staff user. The endpoint never returns stored data and has no read path, so a
  customer cannot see — or look up — anyone else's information. After submitting they see only a
  thank-you screen (never the dashboard).
- Customers enter name/contact, optional online order #, ski/snowboard, adult/kid, seasonal or
  short-term, sizing, and **sign the waiver** (typed name + finger signature; a parent/guardian
  must sign for anyone under 18). A family can add another renter without retyping contact info.
- Staff see a 📥 badge in the top bar. Each submission offers **Apply to #order** (when the order
  number matches a Shopify rental), **Create rental** (opens the New form pre-filled), **Waiver**
  (view the signed copy) and **Dismiss**. Customer-entered text is HTML-escaped before display.
- **No rental can be marked Out without a signed waiver** (setup → Out, "Mark Out", and status
  changes). If it's unsigned, the in-app waiver screen opens so staff can collect it at the counter.
- Run `supabase/migration-add-customer-intake.sql`. `anon` has **no** policies on the new table.
- The waiver text is the app's existing wording, version `RPS-2026-1` (`intake.js` + `intake.html`
  must match; bump both when the wording changes). **Have Rick's / his insurer or lawyer review the
  wording** — it currently says equipment "has been fitted" and the DIN was explained, which isn't
  yet true when a customer signs on their phone before the in-store fitting.

**Shopify re-sync no longer overwrites staff work.** Previously every manual sync / webhook retry
rewrote the whole rental row (resetting status to Needs Setup and blanking DIN, boot length,
measurements, notes and waiver). `netlify/functions/_lib/persist.js` now inserts new orders and, for
existing ones, only refreshes Shopify-owned fields (delivery flag/address, seasonal flag, product IDs)
and can only *set* the waiver flag, never clear it. Note: manual sync still reads only the 100 most
recent Shopify orders.

## DIN calculator — built from Rick's LOOK 2024/25 chart

`frontend/trekker.js` (`DIN_TABLE`, `dinLookup`, `calcDIN`) is transcribed cell-for-cell from the shop's
LOOK *Binding Adjustment Chart 2024/25* (16 skier codes A–P × 8 boot-sole-length columns). It replaces the
original demo calculator, which ignored height, used 6 invented columns, applied a ×0.85/×1.15 multiplier and
converted lb→kg (bumping skiers at the top of each weight band up a row). Against the LOOK chart the old
calculator was **lower in ~80% of combinations, by 1.6–2.2 DIN on average (up to 5.5)**.

How a setting is chosen: weight (lb, as printed) → code; from code H up, height (ft/in, as printed) also gives a
code and the **lower** of the two is used → Type I stays on that code, **Type II moves one row down, Type III two**
(skiers under 48 lb: maximum one row, per the card's footnote) → age ≤ 9 or ≥ 50 moves one row **up** → boot sole
length picks the column. Blank cells on the printed chart return **no value** ("No chart value … set manually")
instead of an invented number. The setup screen shows the skier code so staff can check it against the card.

**Please verify**: the photographed card shows the table but not its printed Type/age rules. The Type shift above
follows Marker's published chart, six independent calculators, and the card's own layout (rows N/O/P exist only
as Type II/III shifts below the heaviest weight code; the "max one row under 48 lb" footnote only makes sense
if Types can move more than one row). Confirm with Rick's technician using the worked examples in
`tests/din.test.js` section 6. Existing rentals keep the DIN that was saved when they were fitted.

## Tests

`npm install && npm test` — 391 checks, no extra tooling: `tests/din.test.js` (every chart cell, band edges, type/age
rules, hand-worked skiers, cross-check vs. an ISO-based chart), `tests/flows.test.js` (Shopify sync + webhook, delivery,
all four seasonal products, family/mixed orders, walk-ins, waiver gate, overdue, returns, filters, re-sync safety),
`tests/intake.test.js` (QR endpoint security + staff inbox). They run the real app/function code against fakes; they
do not touch Shopify or Supabase.

## Shopify link — what syncs, and how

- **New orders**: the *Order creation* webhook → `netlify/functions/shopify-webhook.js` (HMAC-verified).
- **Cancellations, refunds, edits**: add a second webhook, *Order update* (JSON) → the same URL. Updates only ever
  modify rentals the app already has (they can never re-import an old order). A cancelled / fully refunded / voided
  order is **flagged** (red CANCELLED badge); if the gear hadn't gone out it leaves the Needs Setup queue, if it is
  already Out it stays visible so staff can chase it. Status, DIN and measurements are never changed automatically.
- **🔄 Sync** reads **every page** of the last 60 days (250 orders/page, up to 12 pages) and skips orders that were
  cancelled before they were ever imported. **Settings → Import older orders** asks for 12 months; Shopify only serves
  the last 60 days unless the app token has the `read_all_orders` permission, and the app says so if that's the case.
- Saving is bulk and non-destructive (`netlify/functions/_lib/persist.js`): ~3 database calls per 150 orders; re-syncing
  never resets staff work.
- Still one-way: nothing is written back to Shopify, and payment totals / inventory are not stored.
- Run `supabase/migration-add-shopify-cancel.sql`.

## Seasonal sizing — how customer-entered data is read

`netlify/functions/_lib/shopify-mapping.js` (`parseSizing`) turns checkout answers into trusted numbers and says so in the
rental's notes whenever it converted, rejected or assumed something (⚠ = please check, ℹ = FYI):
weight (lb; "68 kg" is converted; 20–500 only), height (ft + in, "5'10\"", "178 cm", "5.5", total inches; 2–7 ft),
age (1–99), shoe size (number kept, unit text like "US 8" kept in notes), ability (mapped onto the setup screen's
choices and the DIN Type; unrecognised wording → Type I **and flagged**). Field names are matched forgivingly
(suffixes, labels, underscores, a few synonyms); anything unrecognised is copied into the notes (max 4), nothing is
silently dropped. Date of birth is never stored; fields starting with "_" are ignored; markup characters are stripped
from every customer-typed text field. A seasonal rental lists what is "still needed from customer".

Several renters: two seasonal packages under the same name (Jr/Sr, twins) are never merged; a seasonal line item with
quantity 2+ becomes that many rentals ("1 of 2", "2 of 2") flagged as sharing one set of sizing.
The DIN screen asks for height (instead of guessing from weight) from 92 lb up, as the chart requires.

**Still a hypothesis until a real seasonal order is seen**: the field names and value formats. The tests prove the importer
copes with a wide range of them, not that Shopify sends any particular one.

## Finding the customer intake page

The customer page is **`/intake.html`** (also reachable at `/intake`). The QR code points at the `.html` address because it
works even if the `/intake` shortcut isn't deployed. Staff reach it from inside the app two ways: **📥 → Show QR for customers**
and **Settings → Customer intake page (QR)** — both show the QR on screen (to scan from a tablet/phone), copy the link, or
open the page. `frontend/intake-qr.png` is that QR; if the shop ever uses a different web address, regenerate it.
`tests/deploy.test.js` fails if any file the page needs is missing, if the routing is wrong, or if the QR doesn't decode.

**Quick live check**: `/intake.html` shows the customer form; `/api/intake` shows `{"error":"Method not allowed"}` (the
function is deployed). If either shows the staff login or a 404, files are missing from the deployed repo.
