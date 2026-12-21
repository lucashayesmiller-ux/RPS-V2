/* ═══════════════════════════════════════════════════════════════════════
   PUBLIC customer intake endpoint (QR code → /intake page).

   The public page has NO database credentials and this function never
   returns stored data — it only accepts one constrained submission and
   answers {ok:true}. Customers cannot read, list, or look up anything.
   Inserts run as the shared staff user (same pattern as shopify-sync),
   and every field is validated here as well as by CHECK constraints in
   migration-add-customer-intake.sql.
═══════════════════════════════════════════════════════════════════════ */
const crypto = require("crypto");
const { createClient } = require("@supabase/supabase-js");

// Bump when the waiver wording in frontend/intake.html changes — a stale
// cached page submitting old wording is rejected instead of silently saved.
const WAIVER_VERSION = "RPS-2026-1";
const MAX_BODY = 120000;           // bytes — signature PNG is the bulk of it
const MAX_SIG = 90000;             // chars in the data URL
const RATE_LIMIT = 40;             // submissions per IP-hash per 10 min (shop wifi is one IP)

const NAME_RE = /^[\p{L}][\p{L} .'’-]{0,39}$/u;
const EMAIL_RE = /^[^\s@<>"]{1,64}@[^\s@<>"]{1,63}\.[^\s@<>"]{2,}$/;
const SIG_RE = /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/;

function bad(field, message) {
  return { statusCode: 400, headers: { "Cache-Control": "no-store" }, body: JSON.stringify({ error: message, field }) };
}
const intIn = (v, lo, hi) => { const n = Number(v); return Number.isInteger(n) && n >= lo && n <= hi ? n : null; };
const numIn = (v, lo, hi) => { const n = Number(v); return Number.isFinite(n) && n >= lo && n <= hi ? n : null; };
const clean = (s, max) => String(s == null ? "" : s).replace(/[\u0000-\u001f<>`]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

// Validates and normalizes a submission. Returns { row } or { error, field }.
function validate(p) {
  if (!p || typeof p !== "object") return { error: "Invalid request.", field: null };
  const first = clean(p.first_name, 40), last = clean(p.last_name, 40);
  if (!NAME_RE.test(first)) return { error: "Please enter a valid first name.", field: "first_name" };
  if (!NAME_RE.test(last)) return { error: "Please enter a valid last name.", field: "last_name" };

  let phone = clean(p.phone, 25), email = clean(p.email, 100);
  if (phone && (!/^[0-9 +().-]{7,25}$/.test(phone) || phone.replace(/\D/g, "").length < 7)) return { error: "Please enter a valid phone number.", field: "phone" };
  if (email && !EMAIL_RE.test(email)) return { error: "Please enter a valid email address.", field: "email" };
  if (!phone && !email) return { error: "Please give us a phone number or email.", field: "phone" };

  let order = clean(p.order_number, 12);
  if (order) { if (!/^#?\d{3,8}$/.test(order)) return { error: "Order numbers look like #12345.", field: "order_number" }; order = "#" + order.replace("#", ""); }

  if (!["ski", "snowboard"].includes(p.rental_kind)) return { error: "Choose ski or snowboard.", field: "rental_kind" };
  if (!["adult", "kids"].includes(p.age_group)) return { error: "Choose adult or kids.", field: "age_group" };

  const age = intIn(p.age, 1, 99);               if (age === null) return { error: "Please enter the renter's age.", field: "age" };
  const ft = intIn(p.height_ft, 2, 7);           if (ft === null) return { error: "Please enter height (feet).", field: "height_ft" };
  const inch = intIn(p.height_in, 0, 11);        if (inch === null) return { error: "Please enter height (inches).", field: "height_in" };
  const weight = numIn(p.weight, 20, 500);       if (weight === null) return { error: "Please enter weight in pounds.", field: "weight" };
  const shoe = numIn(p.shoe_size, 1, 20);        if (shoe === null) return { error: "Please enter a shoe size.", field: "shoe_size" };
  if (!["Beginner", "Intermediate", "Advanced"].includes(p.ability)) return { error: "Please choose an ability level.", field: "ability" };
  let stance = null;
  if (p.rental_kind === "snowboard" && p.stance) { if (!["regular", "goofy", "unsure"].includes(p.stance)) return { error: "Invalid stance.", field: "stance" }; stance = p.stance; }

  // Waiver — all of it is required, and minors must be signed for by a guardian.
  if (p.waiver_version !== WAIVER_VERSION) return { error: "This page is out of date — please refresh and try again.", field: "waiver" };
  if (p.waiver_agree !== true) return { error: "Please agree to the waiver.", field: "waiver_agree" };
  if (p.consent !== true) return { error: "Please accept the privacy notice.", field: "consent" };
  const signer = clean(p.signer_name, 40);
  if (!NAME_RE.test(signer)) return { error: "Please type your full name to sign.", field: "signer_name" };
  const minor = age < 18 || p.age_group === "kids";
  const role = p.signer_role === "guardian" ? "guardian" : "renter";
  if (minor && role !== "guardian") return { error: "A parent or guardian must sign for a renter under 18.", field: "signer_role" };
  const sig = String(p.signature || "");
  if (sig.length < 500 || sig.length > MAX_SIG || !SIG_RE.test(sig) || !sig.startsWith("data:image/png;base64,iVBORw0KGgo")) return { error: "Please draw your signature.", field: "signature" };

  return { row: {
    first_name: first, last_name: last, phone: phone || null, email: email || null, order_number: order || null,
    rental_kind: p.rental_kind, age_group: p.age_group, is_seasonal: p.is_seasonal === true,
    age, height_ft: ft, height_in: inch, weight, shoe_size: shoe, ability: p.ability, stance,
    notes: clean(p.notes, 300) || null,
    waiver_version: WAIVER_VERSION, waiver_signed_name: signer, waiver_signer_role: role,
    waiver_signed_at: new Date().toISOString(), waiver_signature: sig
  } };
}

let cached = null; // reuse the staff session across warm invocations — avoids Supabase sign-in rate limits during a rush
async function getClient() {
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_ANON_KEY;
  const email = process.env.STAFF_EMAIL, password = process.env.STAFF_PASSWORD;
  if (!url || !key || !email || !password) return null;
  if (cached && cached.exp > Date.now() + 60000) return cached.client;
  const client = createClient(url, key, { auth: { persistSession: false } });
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error) return null;
  cached = { client, exp: ((data && data.session && data.session.expires_at) || 0) * 1000 };
  return client;
}

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") return { statusCode: 405, headers: { Allow: "POST" }, body: JSON.stringify({ error: "Method not allowed" }) };
  const ctype = String((event.headers && (event.headers["content-type"] || event.headers["Content-Type"])) || "");
  if (!ctype.toLowerCase().startsWith("application/json")) return bad(null, "Invalid request.");
  const raw = event.body || "";
  if (raw.length > MAX_BODY) return { statusCode: 413, body: JSON.stringify({ error: "Request too large." }) };

  let payload;
  try { payload = JSON.parse(raw); } catch (e) { return bad(null, "Invalid request."); }

  // Honeypot — real people never fill the hidden "website" field. Pretend success, store nothing.
  if (payload && payload.website) return { statusCode: 200, body: JSON.stringify({ ok: true }) };

  const v = validate(payload);
  if (v.error) return bad(v.field, v.error);

  const client = await getClient();
  if (!client) { console.error("intake: backend not configured / staff login failed"); return { statusCode: 503, body: JSON.stringify({ error: "Please see staff at the counter — we couldn't save this right now." }) }; }

  const ip = (event.headers && (event.headers["x-nf-client-connection-ip"] || event.headers["client-ip"] || event.headers["x-forwarded-for"])) || "unknown";
  const ipHash = crypto.createHash("sha256").update(String(ip).split(",")[0].trim() + "|" + (process.env.SUPABASE_URL || "")).digest("hex").slice(0, 32);

  try {
    const since = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    const { count } = await client.from("customer_intake").select("id", { count: "exact", head: true }).eq("ip_hash", ipHash).gte("created_at", since);
    if ((count || 0) >= RATE_LIMIT) return { statusCode: 429, body: JSON.stringify({ error: "Too many submissions — please see staff at the counter." }) };

    const { error } = await client.from("customer_intake").insert({ ...v.row, ip_hash: ipHash });
    if (error) { console.error("intake insert failed:", error.message); return { statusCode: 500, body: JSON.stringify({ error: "We couldn't save that — please see staff at the counter." }) }; }
    return { statusCode: 200, headers: { "Cache-Control": "no-store" }, body: JSON.stringify({ ok: true }) };
  } catch (err) {
    console.error("intake error:", err.message);
    return { statusCode: 500, body: JSON.stringify({ error: "We couldn't save that — please see staff at the counter." }) };
  }
};
exports._validate = validate; exports.WAIVER_VERSION = WAIVER_VERSION;
