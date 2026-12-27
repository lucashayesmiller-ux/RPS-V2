const { createClient } = require("@supabase/supabase-js");
const { toRow } = require("./_lib/mapping");
const { mapOrderToRentals } = require("./_lib/shopify-mapping");
const { saveRentals } = require("./_lib/persist");

const SHOPIFY_API_VERSION = "2024-10";

/* ═══════════════════════════════════════════════════════════════════════
   Netlify Function — manual/backup sync (pull-based). Fetches recent
   orders from Shopify and upserts any rental line items into Supabase.
   See netlify/functions/shopify-webhook.js for the real-time push-based
   counterpart — both share the exact same mapping logic from
   ./_lib/shopify-mapping.js, on purpose, so they can never drift apart.

   This function uses the SAME publishable key and the SAME shared staff
   login as the frontend, not a Supabase service-role key. RLS is scoped
   to `authenticated` (see supabase/schema.sql), so this function signs
   in as the shared staff account before writing — same access boundary
   as everyone else, no bypass.

   This function is READ-ONLY against Shopify — it only ever calls
   orders.json with GET. It never fulfills, edits, cancels, or creates
   anything in Shopify.
═══════════════════════════════════════════════════════════════════════ */

// Shopify returns at most 250 orders per page and links to the next page in a Link header.
// Shopify only serves the last 60 days of orders unless the app token has the read_all_orders
// permission, so 60 days is the default window; the "import older orders" action asks for more.
const DEFAULT_DAYS = 60, MAX_DAYS = 365, MAX_PAGES = 12; // 12 × 250 = 3,000 orders — bounded so the function can't outlive Netlify's time limit

function nextPageUrl(resp) {
  const h = resp.headers && typeof resp.headers.get === "function" ? resp.headers.get("link") : null;
  if (!h) return null;
  const part = h.split(",").map((s) => s.trim()).find((s) => /rel="?next"?/.test(s));
  const m = part && part.match(/<([^>]+)>/);
  return m ? m[1] : null;
}

async function fetchShopifyOrders(domain, token, days) {
  const since = new Date(Date.now() - days * 86400000).toISOString();
  let url = `https://${domain}/admin/api/${SHOPIFY_API_VERSION}/orders.json?status=any&limit=250&created_at_min=${encodeURIComponent(since)}`;
  const orders = []; let pages = 0, truncated = false;
  while (url) {
    if (pages >= MAX_PAGES) { truncated = true; break; }
    const resp = await fetch(url, { headers: { "X-Shopify-Access-Token": token, "Content-Type": "application/json" } });
    if (!resp.ok) {
      const text = await resp.text().catch(() => "");
      throw new Error(`Shopify API error ${resp.status}: ${text.slice(0, 300)}`);
    }
    const data = await resp.json();
    (data.orders || []).forEach((o) => orders.push(o));
    pages++; url = nextPageUrl(resp);
  }
  return { orders, pages, truncated };
}

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") {
    return { statusCode: 405, headers: { Allow: "POST" }, body: JSON.stringify({ error: "Method not allowed" }) };
  }

  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_ANON_KEY;
  const staffEmail = process.env.STAFF_EMAIL;
  const staffPassword = process.env.STAFF_PASSWORD;
  const domain = process.env.SHOPIFY_DOMAIN;
  const token = process.env.SHOPIFY_ADMIN_TOKEN;
  const keyword = (process.env.SHOPIFY_RENTAL_KEYWORD || "rental").toLowerCase();
  const deliveryKeyword = (process.env.SHOPIFY_DELIVERY_KEYWORD || "delivery").toLowerCase();

  if (!supabaseUrl || !supabaseKey) {
    return { statusCode: 503, body: JSON.stringify({ error: "Supabase isn't configured yet (missing SUPABASE_URL / SUPABASE_ANON_KEY)." }) };
  }
  if (!staffEmail || !staffPassword) {
    return { statusCode: 503, body: JSON.stringify({ error: "Staff login isn't configured yet (missing STAFF_EMAIL / STAFF_PASSWORD) — RLS now requires an authenticated session to write." }) };
  }
  if (!domain || !token) {
    return { statusCode: 503, body: JSON.stringify({ error: "Shopify isn't configured yet (missing SHOPIFY_DOMAIN / SHOPIFY_ADMIN_TOKEN)." }) };
  }

  // Verify the caller's staff session before allowing Shopify sync.
  const authHeader = event.headers && (
    event.headers.authorization || event.headers.Authorization
  );

  const tokenMatch = authHeader && authHeader.match(/^Bearer\s+(.+)$/i);

  if (!tokenMatch) {
    return {
      statusCode: 401,
      body: JSON.stringify({ error: "Staff login required." })
    };
  }

  const authClient = createClient(supabaseUrl, supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });

  const { data: userData, error: userError } =
    await authClient.auth.getUser(tokenMatch[1]);

  if (
    userError ||
    !userData.user ||
    !userData.user.email ||
    userData.user.email.toLowerCase() !== staffEmail.toLowerCase()
  ) {
    return {
      statusCode: 401,
      body: JSON.stringify({ error: "Invalid or unauthorized staff session." })
    };
  }

  // Keep the existing server-side staff login for database operations.
  const supabase = createClient(supabaseUrl, supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });

  const { error: authError } = await supabase.auth.signInWithPassword({
    email: staffEmail,
    password: staffPassword
  });
  if (authError) {
    return { statusCode: 502, body: JSON.stringify({ error: "Sync couldn't log in to Supabase: " + authError.message }) };
  }

  try {
    let days = DEFAULT_DAYS;
    try { const req = JSON.parse(event.body || "{}"); if (Number(req.days) > 0) days = Math.min(MAX_DAYS, Math.floor(Number(req.days))); } catch (e) { /* no body = default window */ }
    const { orders, pages, truncated } = await fetchShopifyOrders(domain, token, days);
    const mapped = orders.flatMap((o) => mapOrderToRentals(o, keyword, deliveryKeyword));
    const res = await saveRentals(supabase, mapped.map(toRow));
    const oldest = orders.reduce((m, o) => (o.created_at && (!m || o.created_at < m) ? o.created_at : m), null);
    // If more than 60 days was requested but nothing older than ~60 days came back, Shopify is almost
    // certainly withholding it (token lacks read_all_orders) — say so instead of looking like "no orders".
    const limitedTo60Days = days > 60 && !!oldest && (Date.now() - Date.parse(oldest)) < 62 * 86400000;
    return { statusCode: 200, body: JSON.stringify({ synced: res.added + res.updated + res.unchanged, added: res.added, updated: res.updated, skippedCancelled: res.skipped,
      checked: orders.length, pages, truncated, days, oldestOrderAt: oldest, limitedTo60Days, matchedKeyword: keyword, errors: res.errors }) };
  } catch (err) {
    return { statusCode: 500, body: JSON.stringify({ error: err.message }) };
  }
};
