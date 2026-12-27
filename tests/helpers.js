// Shared test harness — no test framework needed, only Node.
const fs = require("fs"), vm = require("vm"), path = require("path");
const ROOT = path.join(__dirname, "..");
let passed = 0, failed = 0;
function t(name, cond, detail) { if (cond) { passed++; console.log("  PASS  " + name); } else { failed++; console.log("  FAIL  " + name + (detail ? "  → " + detail : "")); } }
function group(name) { console.log("\n" + name); }
function summary(label) { console.log(`\n${label}: ${passed} passed, ${failed} failed`); return failed === 0; }

// Loads the real frontend/trekker.js into a sandbox with a fake DOM + fake Supabase client.
function loadApp() {
  const els = {}, inserts = [], updates = [];
  const mk = (id) => els[id] || (els[id] = { id, innerHTML: "", value: "", style: {}, checked: false, textContent: "", classList: { add() {}, remove() {}, toggle() {} }, addEventListener() {}, querySelector() { return null; } });
  const thenable = { then: () => ({ catch: () => {} }) };
  const ctx = {
    console, Date, Array, Object, String, Number, parseInt, parseFloat, Math, JSON, RegExp, setTimeout: () => {}, setInterval: () => 1,
    document: { addEventListener() {}, getElementById: mk, querySelector: () => null, querySelectorAll: () => [] },
    location: { origin: "https://ricksproshop.netlify.app" },
    window: { supabase: { createClient: () => ({}) } }, navigator: {}, localStorage: { getItem() {}, setItem() {} },
    fetch: () => Promise.resolve({ json: () => ({}) }), STAFF_EMAIL: "x",
    sb: { from: () => ({ insert: (r) => { inserts.push(r); return thenable; }, update: (u) => ({ eq: (c, v) => { updates.push({ u, c, v }); return thenable; } }) }) }
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, "frontend/trekker.js"), "utf8"), ctx);
  const noop = () => {};
  const spy = { toasts: [], waiver: [] };
  ctx.showToast = (m) => spy.toasts.push(m); ctx.openWaiverModal = (id) => spy.waiver.push(id);
  ["closeModal", "openModal", "persistRental", "openSetupWorkflow", "renderRentalsView", "showView"].forEach((n) => { ctx[n] = noop; });
  return { ctx, run: (s) => vm.runInContext(s, ctx), els, inserts, updates, spy, mk };
}

// In-memory fake Supabase used by the Netlify function tests.
function installMockSupabase(state) {
  state.calls = state.calls || { select: 0, upsert: 0, update: 0 };
  const mock = {
    auth: { signInWithPassword: async () => ({ data: { session: { expires_at: Math.floor(Date.now() / 1000) + 3600 } }, error: null }), getUser: async (token) => token === "test-staff-token" ? ({ data: { user: { email: "s@x" } }, error: null }) : ({ data: { user: null }, error: { message: "Invalid test token" } }) },
    from(tbl) {
      if (tbl === "customer_intake") return {
        select: () => ({ eq: () => ({ gte: async () => ({ count: state.ipCount || 0 }) }) }),
        insert: async (r) => { state.intake.push(r); return { error: null }; } };
      return {
        select: () => ({
          in: async (col, vals) => { state.calls.select++; return { data: state.rentals.filter((r) => vals.includes(r[col])).map((r) => ({ ...r })), error: null }; },
          eq: (c, v) => ({ maybeSingle: async () => ({ data: state.rentals.find((r) => r[c] === v) || null, error: null }) })
        }),
        upsert: async (rows, o) => { state.calls.upsert++; (Array.isArray(rows) ? rows : [rows]).forEach((row) => { const i = state.rentals.findIndex((r) => r[o.onConflict] === row[o.onConflict]); if (i < 0) state.rentals.push({ ...row }); else if (!o.ignoreDuplicates) state.rentals[i] = { ...state.rentals[i], ...row }; }); return { error: null }; },
        update: (patch) => ({ eq: async (c, v) => { state.calls.update++; const i = state.rentals.findIndex((r) => r[c] === v); if (i >= 0) state.rentals[i] = { ...state.rentals[i], ...patch }; return { error: null }; } })
      };
    }
  };
  const p = require.resolve("@supabase/supabase-js", { paths: [ROOT] });
  require.cache[p] = { id: p, filename: p, loaded: true, exports: { createClient: () => mock } };
  Object.assign(process.env, { SUPABASE_URL: "https://x.supabase.co", SUPABASE_ANON_KEY: "k", STAFF_EMAIL: "s@x", STAFF_PASSWORD: "p", SHOPIFY_DOMAIN: "d.myshopify.com", SHOPIFY_ADMIN_TOKEN: "t", SHOPIFY_WEBHOOK_SECRET: "whsec_test" });
}
module.exports = { t, group, summary, loadApp, installMockSupabase, ROOT };
