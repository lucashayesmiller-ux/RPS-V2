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

// A cancelled order, or one that was fully refunded / had its payment voided, is no longer a live
// rental. We only RECORD this — staff still decide what to do if the gear is already out.
function cancellationInfo(order) {
  if (order.cancelled_at) return { at: order.cancelled_at, note: "Cancelled in Shopify" + (order.cancel_reason ? " (" + order.cancel_reason + ")" : "") };
  const fs = String(order.financial_status || "").toLowerCase();
  if (fs === "refunded") return { at: order.updated_at || new Date().toISOString(), note: "Fully refunded in Shopify" };
  if (fs === "voided") return { at: order.updated_at || new Date().toISOString(), note: "Payment voided in Shopify" };
  return null;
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

// Property names for the seasonal products haven't been seen on a real order, so key matching is
// deliberately forgiving: "Height (ft)" / "height_ft" / "height-ft-ASSR" all become "height-ft".
// Aliases below are unambiguous synonyms only. Anything still unrecognised is kept in the rental's
// notes (see otherInfo) rather than dropped, so no customer-entered data is silently lost.
const KEY_ALIASES = {
  "boot-size": "shoe-size", "shoe": "shoe-size", "shoe-sizes": "shoe-size", "boot": "shoe-size",
  "skill-level": "ability", "skill": "ability", "ability-level": "ability", "riding-ability": "ability",
  "skiing-ability": "ability", "snowboard-ability": "ability", "experience": "ability", "level": "ability", "skier-type": "ability",
  "your-weight": "weight", "weight-lb": "weight", "weight-lbs": "weight", "weight-kg": "weight", "body-weight": "weight",
  "height-feet": "height-ft", "height-ft-in": "height-ft", "feet": "height-ft", "height-inches": "height-in", "inches": "height-in",
  "riding-stance": "stance", "snowboard-stance": "stance", "first": "first-name", "last": "last-name", "firstname": "first-name", "lastname": "last-name"
};
function normalizeKey(rawName) {
  // Shopify's convention: line-item properties starting with "_" are hidden/system fields.
  if (/^\s*_/.test(String(rawName || ""))) return "_" + String(rawName).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const key = String(rawName || "").toLowerCase().replace(/_copy$/, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  if (KNOWN_BASE_KEYS.includes(key)) return key;
  if (KEY_ALIASES[key]) return KEY_ALIASES[key];
  const stripped = key.replace(/-[a-z0-9]+$/, "");   // drop a per-product suffix token such as -ASSR (tolerates typos)
  if (KNOWN_BASE_KEYS.includes(stripped)) return stripped;
  if (KEY_ALIASES[stripped]) return KEY_ALIASES[stripped];
  return key;
}

function normalizeProps(properties) {
  const out = {};
  (Array.isArray(properties) ? properties : []).forEach((p) => { if (p && typeof p === "object" && p.name !== undefined && p.name !== null && String(p.name) !== "") out[normalizeKey(p.name)] = p.value; });
  return out;
}

/* ───────────── customer-entered sizing: parsing + validation ─────────────
   Everything below turns free-text checkout answers into numbers staff can trust, and says
   so in the rental's notes whenever it had to convert, reject or assume something. */
const clean = (s) => String(s == null ? "" : s).replace(/[\u0000-\u001f<>`]/g, " ").replace(/\s+/g, " ").trim();
const short = (s, n) => clean(s).slice(0, n);
const blank = (v) => v === undefined || v === null || String(v).trim() === "";
function firstNumber(s) { const m = /-?\d+(?:[.,]\d+)?/.exec(String(s == null ? "" : s)); return m ? parseFloat(m[0].replace(",", ".")) : null; }
const fromInches = (t) => ({ ft: Math.floor(t / 12), inch: t % 12 });

function parseWeight(raw) {
  if (blank(raw)) return { value: null };
  const n = firstNumber(raw), s = String(raw).toLowerCase();
  if (n === null) return { value: null, flag: '⚠ Weight "' + short(raw, 20) + '" isn\'t a number — ask the customer' };
  const kg = /kg|kilo/.test(s), lb = kg ? Math.round(n * 2.20462) : n;
  if (!(lb >= 20 && lb <= 500)) return { value: null, flag: '⚠ Weight "' + short(raw, 20) + '" is out of range — re-weigh at setup' };
  return { value: Math.round(lb * 10) / 10, kgFrom: kg ? n : null, noUnit: !/lb|pound|kg|kilo/.test(s) };
}
function parseAge(raw) {
  if (blank(raw)) return { value: null };
  const n = firstNumber(raw);
  if (n === null || n < 1 || n > 99) return { value: null, flag: '⚠ Age "' + short(raw, 20) + '" isn\'t valid — ask the customer' };
  return { value: Math.floor(n) };
}
function parseCombinedHeight(raw) {
  const t = String(raw).toLowerCase().trim(); let m;
  if ((m = /(\d{2,3}(?:\.\d+)?)\s*cm/.exec(t))) return Object.assign(fromInches(Math.round(parseFloat(m[1]) / 2.54)), { note: "converted from cm" });
  if ((m = /(\d)\s*(?:'|’|ft|feet|foot)\s*(\d{1,2})?/.exec(t))) return { ft: +m[1], inch: m[2] ? +m[2] : 0 };
  if ((m = /^(\d{3})$/.exec(t)) && +m[1] >= 100 && +m[1] <= 230) return Object.assign(fromInches(Math.round(+m[1] / 2.54)), { note: "assumed cm" });
  if ((m = /^(\d)[.,](\d{1,2})$/.exec(t))) {
    if (m[2].length === 2 && +m[2] <= 11) return { ft: +m[1], inch: +m[2], note: "read as feet.inches" };
    return Object.assign(fromInches(Math.round(parseFloat(m[1] + "." + m[2]) * 12)), { note: "read as decimal feet" });
  }
  return null;
}
function parseHeight(props) {
  const f = props["height-ft"], i = props["height-in"], c = props["height"], flags = [];
  let ft = null, inch = null;
  if (!blank(c)) {
    const r = parseCombinedHeight(c);
    if (r) { ft = r.ft; inch = r.inch; if (r.note) flags.push('ℹ Height "' + short(c, 15) + '" ' + r.note); }
    else flags.push('⚠ Height "' + short(c, 20) + '" not understood — measure at setup');
  } else if (!blank(f) && /['’"]|cm/i.test(String(f))) {
    const r = parseCombinedHeight(f);
    if (r) { ft = r.ft; inch = r.inch; if (r.note) flags.push('ℹ Height "' + short(f, 15) + '" ' + r.note); }
    else flags.push('⚠ Height "' + short(f, 20) + '" not understood — measure at setup');
  } else {
    if (!blank(f)) ft = firstNumber(f);
    if (!blank(i)) inch = firstNumber(i);
    if (ft === null && inch !== null && inch >= 24 && inch <= 95) { const r = fromInches(Math.round(inch)); ft = r.ft; inch = r.inch; flags.push("ℹ Height entered as total inches — converted"); }
  }
  if (ft !== null) ft = Math.round(ft);
  if (ft !== null && (ft < 2 || ft > 7)) { flags.push("⚠ Height " + ft + " ft is out of range — measure at setup"); ft = null; inch = null; }
  if (inch !== null && (inch < 0 || inch > 11.99)) { flags.push("⚠ Height inches (" + short(inch, 6) + ") out of range — measure at setup"); inch = null; }
  if (ft === null) inch = null; // inches on their own are meaningless
  if (ft !== null && inch === null) { inch = 0; flags.push("ℹ Height inches not entered (assumed 0)"); }
  if (inch !== null) inch = Math.round(inch);
  return { ft, inch, flags };
}
function parseShoe(raw) {
  if (blank(raw)) return { value: null };
  const n = firstNumber(raw);
  if (n === null || n < 1 || n > 50) return { value: null, flag: '⚠ Shoe size "' + short(raw, 20) + '" not usable — measure at setup' };
  return { value: n, units: /[a-z]/i.test(String(raw)) ? short(raw, 20) : null };
}
// Maps whatever the customer wrote onto the setup screen's own choices, plus the Type used by the DIN chart.
function normalizeAbility(raw) {
  const s = String(raw == null ? "" : raw).toLowerCase().trim();
  if (!s) return { experience: "Beginner", type: 1, missing: true };
  let m;
  if ((m = /type\s*(iii|3)\b/.exec(s))) return { experience: "Advanced", type: 3 };
  if ((m = /type\s*(ii|2)\b/.exec(s))) return { experience: "Intermediate", type: 2 };
  if ((m = /type\s*(i|1)\b/.exec(s))) return { experience: "Beginner", type: 1 };
  if (/expert|racer|racing|aggress/.test(s)) return { experience: "Expert", type: 3 };
  if (/advanc|black|double/.test(s)) return { experience: "Advanced", type: 3 };
  if (/interm|blue|moderate|average|confident/.test(s)) return { experience: "Intermediate", type: 2 };
  if (/novice/.test(s)) return { experience: "Novice", type: 1 };
  if (/begin|first|never|1st|new|green|learn|beginn/.test(s)) return { experience: "Beginner", type: 1 };
  return { experience: "Beginner", type: 1, unrecognized: short(raw, 25) };
}
const TYPE_LABEL = { 1: "Type I (Beginner/Cautious)", 2: "Type II (Intermediate)", 3: "Type III (Advanced/Aggressive)" };

// Properties we neither use nor deliberately drop. Kept in the notes so nothing the customer typed is lost.
const HANDLED_KEYS = new Set(KNOWN_BASE_KEYS);
function otherInfo(props) {
  const out = [];
  Object.keys(props).forEach((k) => {
    if (HANDLED_KEYS.has(k) || k.charAt(0) === "_" || /birth|dob|card|cvv|password|ssn/.test(k)) return;
    const v = short(props[k], 80); if (!v) return;
    out.push(k.replace(/-[a-z0-9]{1,5}$/, "").replace(/-/g, " ") + ": " + v);
  });
  return out.slice(0, 4);
}
function parseSizing(props, seasonalInfo) {
  const flags = [], w = parseWeight(props["weight"]), a = parseAge(props["age"]), h = parseHeight(props), s = parseShoe(props["shoe-size"]), ab = normalizeAbility(props["ability"]);
  [w.flag, a.flag, s.flag].forEach((f) => { if (f) flags.push(f); }); h.flags.forEach((f) => flags.push(f));
  if (w.kgFrom !== null && w.kgFrom !== undefined) flags.push("ℹ Weight entered as " + w.kgFrom + " kg — converted to " + w.value + " lb");
  if (w.value !== null && a.value !== null) {
    if (w.noUnit && a.value >= 16 && w.value < 75) flags.push("⚠ Weight " + w.value + " (no unit) is low for age " + a.value + " — could be kg, re-weigh");
    if (a.value < 16 && w.value > 200) flags.push("⚠ Weight " + w.value + " is high for age " + a.value + " — re-weigh");
  }
  if (s.units) flags.push('ℹ Shoe size as entered: "' + s.units + '"');
  if (ab.unrecognized) flags.push('⚠ Ability "' + ab.unrecognized + '" not recognised — Type I assumed until fitted');
  if (seasonalInfo && seasonalInfo.seasonal) {
    if (ab.missing) flags.push("ℹ No ability entered — confirm skier type at setup");
    const need = []; if (w.value === null) need.push("weight"); if (h.ft === null) need.push("height"); if (a.value === null) need.push("age");
    if (need.length) flags.push("ℹ Still needed from customer: " + need.join(", "));
    if (a.value !== null && seasonalInfo.ageGroup === "kids" && a.value >= 16) flags.push("⚠ Review: purchased as Kids but entered age " + a.value + " — confirm with customer at setup.");
    if (a.value !== null && seasonalInfo.ageGroup === "adult" && a.value < 16) flags.push("⚠ Review: purchased as Adult but entered age " + a.value + " — confirm with customer at setup.");
  }
  return { weight: w.value, heightFt: h.ft, heightIn: h.inch, shoe: s.value, age: a.value, experience: ab.experience, skierType: TYPE_LABEL[ab.type], flags };
}

function numOrNull(v) {
  if (v === undefined || v === null || v === "") return null;
  const n = parseFloat(v);
  return isNaN(n) ? null : n;
}

// Handles both "2026-03-19" and the compact "20260318" format seen in
// one real order. Always returns a UTC-noon Date to avoid timezone rollback.
function parseFlexibleDate(raw, referenceDate) {
  if (!raw) return null;
  const s = String(raw).trim();

  // Full-year formats always retain their explicitly supplied year.
  let m = /^(\d{4})(\d{2})(\d{2})$/.exec(s);
  if (m) return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));

  m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));

  // Handle dates such as "Jan 5", "January 5" and "5 Jan".
  const monthFirst = /^([A-Za-z]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?$/i.exec(s);
  const dayFirst = /^(\d{1,2})\s+([A-Za-z]+)\.?$/i.exec(s);

  if (monthFirst || dayFirst) {
    const months = {
      jan:0, feb:1, mar:2, apr:3, may:4, jun:5,
      jul:6, aug:7, sep:8, oct:9, nov:10, dec:11
    };

    const monthName = monthFirst ? monthFirst[1] : dayFirst[2];
    const day = Number(monthFirst ? monthFirst[2] : dayFirst[1]);
    const month = months[monthName.slice(0, 3).toLowerCase()];

    if (month === undefined || day < 1 || day > 31) return null;

    // Use the Shopify order creation date as the year reference.
    const refString = String(referenceDate || "").trim();
    const refMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(refString);

    let refYear, refMonth, refDay;

    if (refMatch) {
      refYear = Number(refMatch[1]);
      refMonth = Number(refMatch[2]) - 1;
      refDay = Number(refMatch[3]);
    } else {
      const ref = refString ? new Date(refString) : new Date();
      if (isNaN(ref.getTime())) return null;
      refYear = ref.getUTCFullYear();
      refMonth = ref.getUTCMonth();
      refDay = ref.getUTCDate();
    }

    // A pickup earlier in the calendar year than the order date
    // is treated as the following year.
    let year = refYear;
    if (month < refMonth || (month === refMonth && day < refDay)) {
      year++;
    }

    // Also handle February 29 by finding the next valid leap year.
    for (let i = 0; i < 8; i++) {
      const candidate = new Date(Date.UTC(year + i, month, day));
      if (candidate.getUTCMonth() === month && candidate.getUTCDate() === day) {
        return candidate;
      }
    }
    return null;
  }

  // Other explicitly dated Shopify values retain their existing parsing.
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d;
}

// Returns YYYY-MM-DD string (UTC) for reliable date comparisons.
function toISODate(raw, referenceDate) {
  const dt = parseFlexibleDate(raw, referenceDate);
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
  return TYPE_LABEL[normalizeAbility(ability).type];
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
    const base  = (first + " " + last).trim().toLowerCase() || ("li-" + li.id);
    let key = base;
    // A seasonal package is one whole renter. Two of them under the same name (Jr/Sr, twins, a parent
    // who typed their own name for the child) are two renters — never merge them into one rental.
    if (isSeasonalRentalItem(li)) { let k = 1; while (groups[key] && groups[key].some((g) => isSeasonalRentalItem(g.lineItem))) { k++; key = base + "#" + k; } }
    if (!groups[key]) { groups[key] = []; order.push(key); }
    groups[key].push({ lineItem: li, props });
  });
  return order.map((key) => groups[key]);
}

// "Adult Seasonal Ski" × 2 on one line item has ONE set of sizing answers but two renters. Expand it to
// one rental per unit (ids derived from the line item id so re-syncs stay idempotent) and flag the copies.
function expandSeasonalQuantities(lines) {
  const out = [];
  lines.forEach((li) => {
    const q = Math.min(10, Math.max(1, parseInt(li.quantity, 10) || 1));
    if (q === 1 || !isSeasonalRentalItem(li)) { out.push(li); return; }
    for (let i = 1; i <= q; i++) out.push(i === 1 ? Object.assign({}, li, { _copyIndex: 1, _copyTotal: q }) : Object.assign({}, li, { id: li.id * 10 + i, _copyIndex: i, _copyTotal: q }));
  });
  return out;
}

function mapGroupToRental(order, group) {
  const primary  = group.find((g) => g.props["weight"] !== undefined) || group[0];
  const props    = primary.props;
  const customer = order.customer         || {};
  const shipping = order.shipping_address || {};
  const billing  = order.billing_address  || {};

  const firstName = short(props["first-name"] || customer.first_name || billing.first_name || "", 60);
  const lastName  = short(props["last-name"]  || customer.last_name  || billing.last_name  || "", 60);
  const name      = (firstName + " " + lastName).trim() || short(order.email, 100) || "Shopify Customer";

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
  if (order.note) noteParts.push(short(order.note, 200));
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
  }

  const sz = parseSizing(props, seasonalInfo);
  sz.flags.forEach((f) => noteParts.push(f));
  const stance = props["stance"] ? short(props["stance"], 20) : "";
  if (stance) noteParts.push("Stance: " + stance);
  if (props["foot-width"]) noteParts.push("Foot width: " + short(props["foot-width"], 20));
  const other = otherInfo(props); if (other.length) noteParts.push("Other info — " + other.join("; "));
  const copyTotal = primary.lineItem._copyTotal || 0, copyIdx = primary.lineItem._copyIndex || 0;
  if (copyTotal > 1) noteParts.push("⚠ Bought as quantity " + copyTotal + " (rental " + copyIdx + " of " + copyTotal + ") with only one set of sizing — get the other renter's details at setup");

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
  const startISO = toISODate(rawStart, order.created_at);
  const startDate = fmtDate(startISO);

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
    package: (seasonalInfo.seasonal && seasonalInfo.packageType && seasonalInfo.packageType !== "Default Title"
      ? (pkg + " — " + seasonalInfo.packageType) : pkg) + (copyTotal > 1 ? " (" + copyIdx + " of " + copyTotal + ")" : ""),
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
    phone:   short(customer.phone || shipping.phone || billing.phone || "", 30),
    email:   short(order.email || customer.email || "", 100),
    waiver:      waiverAgreed,
    isMinor:     false,
    isReturning: (customer.orders_count || 0) > 1,
    isOverdue:   false,
    din:      null,
    weight:   sz.weight,
    heightFt: sz.heightFt,
    heightIn: sz.heightIn,
    shoe:     sz.shoe,
    bsl:      null,
    age:      sz.age,
    experience: sz.experience,
    skierType:  sz.skierType,
    // SKU-map takes priority when configured (consistent with ageGroup's
    // own priority above); falls back to the title/variant check
    // otherwise. Non-seasonal rentals are unaffected — isSnow alone still
    // governs those exactly as before.
    rentalType: seasonalInfo.seasonal ? seasonalInfo.equipmentType : (isSnow ? "Snowboard" : "Ski"),
    equipment,
    notes: noteParts.join(" · ").slice(0, 700),
  };
}

function mapOrderToRentals(order, keyword, deliveryKeyword) {
  const rentalLines = expandSeasonalQuantities((order.line_items || []).filter((li) => isRentalLineItem(li, keyword)));
  const groups = groupLineItemsByPerson(rentalLines);
  const delivery = isDeliveryOrder(order, deliveryKeyword || "delivery");
  const deliveryAddress = delivery ? (short(formatAddress(order.shipping_address), 200) || null) : null;
  const cancel = cancellationInfo(order);
  return groups.map((g) => {
    const rental = mapGroupToRental(order, g);
    rental.isDelivery = delivery;
    rental.deliveryAddress = deliveryAddress;
    rental.shopifyCancelledAt = cancel ? cancel.at : null;
    rental.shopifyCancelNote = cancel ? cancel.note : null;
    return rental;
  });
}

module.exports = { mapOrderToRentals, isSeasonalRentalItem, getSeasonalRentalType, isDeliveryOrder };
