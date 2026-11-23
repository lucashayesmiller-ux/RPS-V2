// Shared Shopify order → rental mapping, used by BOTH shopify-sync.js
// (manual/polling sync) and shopify-webhook.js (real-time push). Kept in
// exactly one place on purpose — this logic was built and validated
// against seven real orders across every current product (see git
// history / README for specifics: typo'd property suffixes, a compact
// date format, multi-item orders for one person, "2 for 3" pricing).
// A second copy of this logic WILL drift and silently reintroduce bugs
// that were already found and fixed — that's exactly what happened with
// an earlier draft of the webhook, which is why this file exists.

"use strict";

const KNOWN_BASE_KEYS = [
  "first-name", "last-name", "gender", "age", "ability", "shoe-size",
  "shoe-size-type", "height-ft", "height-in", "weight", "pickup-date",
  "tod-pickup", "return-agreement", "liab-agree", "birthday",
  "helmet-size", "foot-width", "stance"
];

function isRentalLineItem(li, keyword) {
  const t = ((li.title || "") + " " + (li.sku || "")).toLowerCase();
  return t.includes(keyword);
}

// Visibility only — not a full delivery-management system (no driver
// capacity, no zone blocking). shipping_lines[].title is a real, stable
// Shopify field (how Local Delivery vs Local Pickup is recorded at
// checkout), but the exact text Rick's checkout produces isn't verified
// against a real delivery order yet — adjust SHOPIFY_DELIVERY_KEYWORD if
// it turns out to say something other than "delivery".
function isDeliveryOrder(order, deliveryKeyword) {
  const lines = order.shipping_lines || [];
  return lines.some((l) => (l.title || "").toLowerCase().includes(deliveryKeyword));
}

function formatAddress(addr) {
  if (!addr) return null;
  return [addr.address1, addr.address2, addr.city, addr.province, addr.zip]
    .filter(Boolean).join(", ");
}

/* ═══════════════════════════════════════════════════════════════════════
   SEASONAL RENTALS — Adult/Kids Seasonal Rental products (Ski/Snowboard
   variants). Centralized here, not duplicated elsewhere.

   Primary signal is SKU — stable even if a title gets edited later in
   Shopify Admin. Title is only a fallback, per the explicit instruction
   not to rely on title alone. Configurable via env var so the real SKU
   list can be corrected without a code change if it turns out incomplete
   once real Kids-variant orders exist — same pattern as
   SHOPIFY_RENTAL_KEYWORD elsewhere in this file.
═══════════════════════════════════════════════════════════════════════ */
// Seasonal catalog changed from "2 products with Ski/Snowboard variants"
// to "4 separate products" (Adult Seasonal Ski, Adult Seasonal Snowboard,
// Kids Seasonal Ski, Kids Seasonal Snowboard) partway through this
// project — this SKU map reflects the CURRENT 4-product structure. Real
// SKUs for these four products weren't available when this was written
// (no confirmed order to check against, per "do not guess" — title-based
// detection below is the real working mechanism right now, SKU matching
// is the preferred override once real SKUs exist). Configure via
// SHOPIFY_SEASONAL_SKU_MAP as "SKU:adult:ski,SKU:kids:snowboard,..." to
// correct this centrally without touching code.
function getSeasonalSkuMap() {
  const raw = process.env.SHOPIFY_SEASONAL_SKU_MAP || "";
  const map = {};
  raw.split(",").forEach((entry) => {
    const [sku, ageGroup, equipmentType] = entry.split(":").map((s) => (s || "").trim());
    if (sku && ageGroup && equipmentType) {
      map[sku.toUpperCase()] = { ageGroup: ageGroup.toLowerCase(), equipmentType: equipmentType.toLowerCase() === "snowboard" ? "Snowboard" : "Ski" };
    }
  });
  return map;
}

function isSeasonalRentalItem(lineItem) {
  const sku = (lineItem.sku || "").toUpperCase();
  if (getSeasonalSkuMap()[sku]) return true;
  // Fallback — title alone is actually unambiguous for the current
  // 4-product catalog (each product's title names both age group and
  // equipment type directly), unlike the earlier 2-product/variant
  // structure where title alone wasn't enough. Still a fallback, not the
  // preferred signal, per "prefer stable SKUs over titles" — becomes
  // secondary again the moment real SKUs are configured above.
  const title = (lineItem.title || "").toLowerCase();
  return title.includes("seasonal") && title.includes("rental");
}

// Ski vs snowboard: checks variant_title too, not just title — a holdover
// safety net from when equipment type lived in the variant rather than
// the product title. Harmless and still correct now that the 4-product
// catalog puts it in the title directly; costs nothing to keep checking
// both in case a future seasonal product reintroduces variants.
function isSnowboardLineItem(lineItem) {
  const t = ((lineItem.title || "") + " " + (lineItem.variant_title || "")).toLowerCase();
  return t.includes("snowboard");
}

function getSeasonalRentalType(lineItem) {
  const sku = (lineItem.sku || "").toUpperCase();
  const mapped = getSeasonalSkuMap()[sku];
  const title = (lineItem.title || "").toLowerCase();
  return {
    seasonal: isSeasonalRentalItem(lineItem),
    // SKU map wins when configured; title fallback otherwise — never
    // inferred from customer-provided age, per the explicit instruction
    // that the Shopify product is the sole classification authority.
    ageGroup: mapped ? mapped.ageGroup : (title.includes("kids") ? "kids" : "adult"),
    equipmentType: mapped ? mapped.equipmentType : (isSnowboardLineItem(lineItem) ? "Snowboard" : "Ski"),
    packageType: lineItem.variant_title || null,
    shopifyProductId: lineItem.product_id ? String(lineItem.product_id) : null,
    shopifyVariantId: lineItem.variant_id ? String(lineItem.variant_id) : null
  };
}

// Strips a trailing "-xxxx" suffix token and checks the result against
// KNOWN_BASE_KEYS — robust to suffix typos (e.g. real data had
// "liab-agree-SRSR" where every sibling property used "-SRSP").
function normalizeKey(rawName) {
  const key = (rawName || "").toLowerCase().replace(/_copy$/, "");
  if (KNOWN_BASE_KEYS.includes(key)) return key;
  const stripped = key.replace(/-[a-z0-9]+$/, "");
  if (KNOWN_BASE_KEYS.includes(stripped)) return stripped;
  return key;
}

function normalizeProps(properties) {
  const out = {};
  (properties || []).forEach((p) => { out[normalizeKey(p.name)] = p.value; });
  return out;
}

function numOrNull(v) {
  if (v === undefined || v === null || v === "") return null;
  const n = parseFloat(v);
  return isNaN(n) ? null : n;
}

// Handles both "2026-03-19" and the compact "20260318" format seen in
// one real order. Always returns a UTC-noon Date to avoid timezone rollback.
function parseFlexibleDate(raw) {
  if (!raw) return null;
  const s = String(raw).trim();
  let m = /^(\d{4})(\d{2})(\d{2})$/.exec(s);
  if (m) return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d;
}

// Returns YYYY-MM-DD string (UTC) for reliable date comparisons.
function toISODate(raw) {
  const dt = parseFlexibleDate(raw);
  if (!dt) return null;
  const yr  = dt.getUTCFullYear();
  const mo  = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const day = String(dt.getUTCDate()).padStart(2, "0");
  return `${yr}-${mo}-${day}`;
}

// Returns display string "Apr 7" for the UI.
function fmtDate(raw) {
  const dt = parseFlexibleDate(raw);
  if (!dt) return raw || null;
  return dt.toLocaleDateString("en-CA", { timeZone: "UTC", month: "short", day: "numeric" });
}

// Add N calendar days to a YYYY-MM-DD string, returns YYYY-MM-DD.
function addDays(isoDate, n) {
  if (!isoDate) return null;
  const [yr, mo, dy] = isoDate.split("-").map(Number);
  const d = new Date(Date.UTC(yr, mo - 1, dy + n));
  return [
    d.getUTCFullYear(),
    String(d.getUTCMonth() + 1).padStart(2, "0"),
    String(d.getUTCDate()).padStart(2, "0"),
  ].join("-");
}

// "2 for 3" promo pricing is read as "3 total calendar days".
// A 1-day rental starts and ends on the same date (endDate = startDate + 0).
// A 3-day rental Dec 1 ends Dec 3 (endDate = startDate + 2).
function parseDaysFromVariant(lineItem) {
  const vt = (lineItem.variant_title || "").toLowerCase();
  let m = /(\d+)\s*for\s*(\d+)/.exec(vt);
  if (m) return Math.max(1, parseInt(m[2], 10));
  m = /(\d+)\s*day/.exec(vt);
  if (m) return Math.max(1, parseInt(m[1], 10));
  return 1;
}

function abilityToSkierType(ability) {
  if (/advanc|expert/i.test(ability)) return "Type III (Advanced/Aggressive)";
  if (/interm/i.test(ability)) return "Type II (Intermediate)";
  return "Type I (Beginner/Cautious)";
}

// Groups an order's rental line items by (first + last name) so one
// person renting multiple items (e.g. a snowboard + a helmet as separate
// line items) becomes one rental record, not two disconnected ones.
function groupLineItemsByPerson(rentalLines) {
  const order = [];
  const groups = {};
  rentalLines.forEach((li) => {
    const props = normalizeProps(li.properties || []);
    const first = props["first-name"] || "";
    const last  = props["last-name"]  || "";
    const key   = (first + " " + last).trim().toLowerCase() || ("li-" + li.id);
    if (!groups[key]) { groups[key] = []; order.push(key); }
    groups[key].push({ lineItem: li, props });
  });
  return order.map((key) => groups[key]);
}

function mapGroupToRental(order, group) {
  const primary  = group.find((g) => g.props["weight"] !== undefined) || group[0];
  const props    = primary.props;
  const customer = order.customer         || {};
  const shipping = order.shipping_address || {};
  const billing  = order.billing_address  || {};

  const firstName = props["first-name"] || customer.first_name || billing.first_name || "";
  const lastName  = props["last-name"]  || customer.last_name  || billing.last_name  || "";
  const name      = (firstName + " " + lastName).trim() || order.email || "Shopify Customer";

  const pkg       = primary.lineItem.title || "Rental";
  const equipment = group.map((g) => g.lineItem.title || "Rental");
  // Checks both title AND variant_title now — seasonal products only put
  // "Snowboard" in the variant ("Ski Package" / "Snowboard Package"),
  // never in the product title itself. Existing short-term products say
  // it in the title directly too, so this stays correct for those — this
  // is strictly a fix, not a behavior change for non-seasonal rentals.
  const isSnow    = group.some((g) => isSnowboardLineItem(g.lineItem));

  const ability      = props["ability"] || "";
  const waiverAgreed = !!(props["liab-agree"] && props["return-agreement"]);

  const noteParts = [];
  if (order.note) noteParts.push(order.note);
  group.forEach((g) => {
    if (g.props["helmet-size"]) {
      noteParts.push((g.lineItem.title || "Item") + " — helmet size " + g.props["helmet-size"]);
    }
  });

  const seasonalInfo = getSeasonalRentalType(primary.lineItem);
  if (seasonalInfo.seasonal) {
    noteParts.push("Seasonal rental — customer keeps equipment for the season, no short-term return date.");
    // Shopify's product choice is the sole classification authority — age
    // is never used to silently reclassify adult vs kids. If it looks
    // inconsistent (kids product, age 16+), flag it for a staff look
    // instead of guessing which one is wrong.
    const customerAge = numOrNull(props["age"]);
    if (seasonalInfo.ageGroup === "kids" && customerAge !== null && customerAge >= 16) {
      noteParts.push("⚠ Review: purchased as Kids but entered age " + customerAge + " — confirm with customer at setup.");
    }
  }

  // ── Dates ───────────────────────────────────────────────────────────────
  // startISO: YYYY-MM-DD used for date comparisons (never null if we have any date)
  // startDate: "Apr 7" display string for the UI
  // days: from variant title ("2 for 3" → 3, "1 day" → 1, default 1)
  // endISO: startISO + (days - 1) — a 1-day rental ends on the same day it starts;
  //         a 3-day rental Dec 1 ends Dec 3.
  // endDate: "Apr 9" display string
  //
  // SEASONAL EXCEPTION: a seasonal rental has no short-term due date by
  // design — endISO/days are deliberately left null rather than computed.
  // frontend/trekker.js's isOperational() has a matching exception so a
  // null endISO here means "seasonal, stays visible all season" instead
  // of "missing data, hide from the operational view" — see that file's
  // comment for the other half of this. Without that frontend change,
  // a seasonal rental would sync correctly but then silently disappear
  // from the main view, since the existing isOperational() check requires
  // both startISO and endISO to be non-null.
  //
  // Both startISO and endISO are stored in Supabase (start_iso, end_iso columns).
  // The dashboard uses these ISO columns for all date comparisons — never the
  // display strings — so timezone bugs and null-end-date issues can't occur.

  const rawStart = props["pickup-date"] || order.created_at || null;
  const startISO = toISODate(rawStart);
  const startDate = fmtDate(rawStart);

  const days    = seasonalInfo.seasonal ? null : parseDaysFromVariant(primary.lineItem);
  const endISO  = (!seasonalInfo.seasonal && startISO) ? addDays(startISO, days - 1) : null;
  const endDate = seasonalInfo.seasonal ? "End of Season" : (endISO ? fmtDate(endISO) : null);

  return {
    id:               primary.lineItem.id,
    firstName,
    lastName,
    name,
    // The 4-product catalog means title alone is already unambiguous
    // ("Adult Seasonal Snowboard Rental") — only append a variant suffix
    // if there's a real one, not Shopify's "Default Title" placeholder
    // for single-variant products.
    package: seasonalInfo.seasonal && seasonalInfo.packageType && seasonalInfo.packageType !== "Default Title"
      ? (pkg + " — " + seasonalInfo.packageType) : pkg,
    status:           "setup",
    order:            order.name,
    isShopify:        true,
    shopifyOrderId:   String(order.id),
    shopifyLineItemId:String(primary.lineItem.id),
    startDate,   // display "Apr 7"
    endDate,     // display "Apr 9", or "End of Season" for seasonal rentals
    startISO,    // "2026-04-07" for comparisons
    endISO,      // "2026-04-09" for comparisons, or null for seasonal (handled explicitly, not a missing-data case)
    days,
    isSeasonal: seasonalInfo.seasonal,
    ageGroup:   seasonalInfo.seasonal ? seasonalInfo.ageGroup : null,
    shopifyProductId: seasonalInfo.shopifyProductId,
    shopifyVariantId: seasonalInfo.shopifyVariantId,
    phone:   customer.phone || shipping.phone || billing.phone || "",
    email:   order.email    || customer.email || "",
    waiver:      waiverAgreed,
    isMinor:     false,
    isReturning: (customer.orders_count || 0) > 1,
    isOverdue:   false,
    din:      null,
    weight:   numOrNull(props["weight"]),
    heightFt: numOrNull(props["height-ft"]),
    heightIn: numOrNull(props["height-in"]),
    shoe:     numOrNull(props["shoe-size"]),
    bsl:      null,
    age:      numOrNull(props["age"]),
    experience: ability || "Beginner",
    skierType:  abilityToSkierType(ability),
    // SKU-map takes priority when configured (consistent with ageGroup's
    // own priority above); falls back to the title/variant check
    // otherwise. Non-seasonal rentals are unaffected — isSnow alone still
    // governs those exactly as before.
    rentalType: seasonalInfo.seasonal ? seasonalInfo.equipmentType : (isSnow ? "Snowboard" : "Ski"),
    equipment,
    notes: noteParts.join(" · "),
  };
}

function mapOrderToRentals(order, keyword, deliveryKeyword) {
  const rentalLines = (order.line_items || []).filter((li) => isRentalLineItem(li, keyword));
  const groups = groupLineItemsByPerson(rentalLines);
  const delivery = isDeliveryOrder(order, deliveryKeyword || "delivery");
  const deliveryAddress = delivery ? formatAddress(order.shipping_address) : null;
  return groups.map((g) => {
    const rental = mapGroupToRental(order, g);
    rental.isDelivery = delivery;
    rental.deliveryAddress = deliveryAddress;
    return rental;
  });
}

module.exports = { mapOrderToRentals, isSeasonalRentalItem, getSeasonalRentalType, isDeliveryOrder };
