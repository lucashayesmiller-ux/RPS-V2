// Shopify ↔ app link: paged/windowed sync, cancellations & refunds, webhook topics, speed.
const path = require("path"), crypto = require("crypto");
const { t, group, summary, loadApp, installMockSupabase, ROOT } = require("./helpers");
const state = { rentals: [], intake: [], ipCount: 0 };
installMockSupabase(state);
const sync = require(path.join(ROOT, "netlify/functions/shopify-sync.js"));
const syncRequest = (event = {}) => sync.handler({ ...event, headers: { ...(event.headers || {}), authorization: "Bearer test-staff-token" } });
const webhook = require(path.join(ROOT, "netlify/functions/shopify-webhook.js"));
const { mapOrderToRentals } = require(path.join(ROOT, "netlify/functions/_lib/shopify-mapping.js"));

let n = 5000;
const DAY = 86400000, iso = (daysAgo) => new Date(Date.now() - daysAgo * DAY).toISOString();
const rentalOrder = (o = {}, title = "Adult Seasonal Ski Rental") => { const id = n++; return { id, name: "#" + id, created_at: iso(3), note: "", email: "c@x.com", customer: { first_name: "P", last_name: "C", orders_count: 1 }, shipping_lines: [{ title: "Local Pickup" }], shipping_address: null,
  line_items: [{ id: id * 10, title, sku: "S" + id, variant_title: "Default Title", properties: [{ name: "first-name-X", value: "F" + id }, { name: "last-name-X", value: "L" }] }], ...o }; };
const retail = () => ({ id: n++, name: "#r", created_at: iso(1), line_items: [{ id: n++, title: "Wax", sku: "w", variant_title: "x", properties: [] }], customer: {} });
const reset = () => { state.rentals.length = 0; Object.assign(state.calls, { select: 0, upsert: 0, update: 0 }); };
const resp = (orders, next) => ({ ok: true, json: async () => ({ orders }), headers: { get: (h) => (h.toLowerCase() === "link" && next ? `<${next}>; rel="next"` : null) }, text: async () => "" });
const sign = (b) => crypto.createHmac("sha256", "whsec_test").update(b, "utf8").digest("base64");
const hook = (o, topic) => { const b = JSON.stringify(o); const h = { "x-shopify-hmac-sha256": sign(b) }; if (topic) h["x-shopify-topic"] = topic; return webhook.handler({ httpMethod: "POST", body: b, headers: h }); };
const body = (r) => JSON.parse(r.body);

(async () => {
  group("1. Reads every page, not just the latest 100");
  reset(); const urls = []; const pages = [[rentalOrder(), rentalOrder(), retail()], [rentalOrder(), retail()], [rentalOrder()]];
  global.fetch = async (u) => { urls.push(u); const i = urls.length - 1; return resp(pages[i], i < 2 ? `https://d.myshopify.com/admin/api/2024-10/orders.json?page_info=P${i + 2}&limit=250` : null); };
  let r = body(await syncRequest({ httpMethod: "POST", body: "{}" }));
  t("followed the Link header through all 3 pages", urls.length === 3 && r.pages === 3 && r.checked === 6);
  t("all 4 rental orders across the pages were saved (retail ignored)", state.rentals.length === 4 && r.added === 4);
  t("first request asks for 250/page within a ~60-day window", /limit=250/.test(urls[0]) && /created_at_min=/.test(urls[0]));
  const since = Date.parse(decodeURIComponent(urls[0].match(/created_at_min=([^&]+)/)[1]));
  t("default window is 60 days", Math.abs((Date.now() - since) / DAY - 60) < 0.1);
  t("page 2/3 use the exact URL Shopify supplied", /page_info=P2/.test(urls[1]) && /page_info=P3/.test(urls[2]));

  group("2. Window control");
  const askDays = async (bodyStr) => { let u; global.fetch = async (x) => { u = x; return resp([]); }; await syncRequest({ httpMethod: "POST", body: bodyStr }); return (Date.now() - Date.parse(decodeURIComponent(u.match(/created_at_min=([^&]+)/)[1]))) / DAY; };
  t("{days:365} asks for ~365 days", Math.abs(await askDays('{"days":365}') - 365) < 0.1);
  t("{days:9999} is capped at 365", Math.abs(await askDays('{"days":9999}') - 365) < 0.1);
  t("garbage / missing body falls back to 60 days", Math.abs(await askDays("not json") - 60) < 0.1 && Math.abs(await askDays(undefined) - 60) < 0.1);
  global.fetch = async () => resp([rentalOrder({ created_at: iso(5) })]); r = body(await syncRequest({ httpMethod: "POST", body: '{"days":365}' }));
  t("asked for 365 days but nothing older than 60 came back → warns the token may lack read_all_orders", r.limitedTo60Days === true);
  global.fetch = async () => resp([rentalOrder({ created_at: iso(5) }), rentalOrder({ created_at: iso(200) })]); r = body(await syncRequest({ httpMethod: "POST", body: '{"days":365}' }));
  t("older orders came back → no warning", r.limitedTo60Days === false);
  global.fetch = async (u) => resp([], "https://d.myshopify.com/next"); r = body(await syncRequest({ httpMethod: "POST", body: "{}" }));
  t("runaway paging is stopped at 12 pages and reported", r.pages === 12 && r.truncated === true);
  global.fetch = async () => ({ ok: false, status: 401, text: async () => "bad token", headers: { get: () => null } });
  const bad = await syncRequest({ httpMethod: "POST", body: "{}" }); t("a Shopify error is reported, not swallowed", bad.statusCode === 500 && /401/.test(bad.body));

  group("3. Cancelled / refunded orders");
  t("cancelled order is mapped with a note", (() => { const x = mapOrderToRentals(rentalOrder({ cancelled_at: iso(1), cancel_reason: "customer" }), "rental")[0]; return !!x.shopifyCancelledAt && /Cancelled.*customer/.test(x.shopifyCancelNote); })());
  t("fully refunded order counts as cancelled", /refunded/i.test(mapOrderToRentals(rentalOrder({ financial_status: "refunded" }), "rental")[0].shopifyCancelNote));
  t("voided payment counts as cancelled", /voided/i.test(mapOrderToRentals(rentalOrder({ financial_status: "voided" }), "rental")[0].shopifyCancelNote));
  t("partially refunded / paid orders are NOT cancelled", mapOrderToRentals(rentalOrder({ financial_status: "partially_refunded" }), "rental")[0].shopifyCancelledAt === null && mapOrderToRentals(rentalOrder({ financial_status: "paid" }), "rental")[0].shopifyCancelledAt === null);
  reset(); const dead = rentalOrder({ cancelled_at: iso(1) });
  global.fetch = async () => resp([dead, rentalOrder()]); r = body(await syncRequest({ httpMethod: "POST", body: "{}" }));
  t("a cancelled order that was never imported is skipped (not added as a live rental)", state.rentals.length === 1 && r.skippedCancelled === 1);
  reset(); const live = rentalOrder(); global.fetch = async () => resp([live]); await syncRequest({ httpMethod: "POST", body: "{}" });
  state.rentals[0].status = "out"; state.rentals[0].din = 6.5;
  global.fetch = async () => resp([{ ...live, cancelled_at: iso(0), cancel_reason: "customer" }]); await syncRequest({ httpMethod: "POST", body: "{}" });
  t("an imported rental is flagged when Shopify later cancels it", !!state.rentals[0].shopify_cancelled_at && /Cancelled/.test(state.rentals[0].shopify_cancel_note));
  t("…without touching status or DIN (staff decide what happens to gear already out)", state.rentals[0].status === "out" && state.rentals[0].din === 6.5);
  global.fetch = async () => resp([live]); await syncRequest({ httpMethod: "POST", body: "{}" });
  t("a later sync can't silently clear the cancellation", !!state.rentals[0].shopify_cancelled_at);

  group("4. Webhook topics (orders/create vs orders/updated vs orders/cancelled)");
  reset(); const o1 = rentalOrder(); let w = body(await hook(o1, "orders/create"));
  t("orders/create imports a new rental", w.added === 1 && state.rentals.length === 1);
  reset(); w = body(await hook(rentalOrder(), "orders/updated"));
  t("orders/updated for an order we don't have imports nothing (can't resurrect old orders)", w.added === 0 && state.rentals.length === 0);
  reset(); w = body(await hook(rentalOrder({ cancelled_at: iso(0) }), "orders/cancelled")); t("orders/cancelled for an unknown order imports nothing", state.rentals.length === 0);
  reset(); await hook(o1, "orders/create"); state.rentals[0].status = "out";
  w = body(await hook({ ...o1, cancelled_at: iso(0), cancel_reason: "inventory" }, "orders/cancelled"));
  t("orders/cancelled flags the existing rental, keeps status", w.updated === 1 && !!state.rentals[0].shopify_cancelled_at && state.rentals[0].status === "out");
  reset(); await hook(o1, "orders/create"); await hook({ ...o1, financial_status: "refunded" }, "orders/updated");
  t("orders/updated with a full refund flags the rental", /refunded/i.test(state.rentals[0].shopify_cancel_note));
  reset(); w = body(await hook(o1)); t("no topic header behaves like orders/create (backward compatible)", w.added === 1);
  const f = await webhook.handler({ httpMethod: "POST", body: JSON.stringify(o1), headers: { "x-shopify-hmac-sha256": "AAAA", "x-shopify-topic": "orders/updated" } });
  t("forged signature still rejected for every topic", f.statusCode === 401);

  group("5. Speed (stays inside Netlify's function time limit)");
  reset(); const big = Array.from({ length: 150 }, () => rentalOrder());
  global.fetch = async () => resp(big); r = body(await syncRequest({ httpMethod: "POST", body: "{}" }));
  t("150 new rentals → 2 existence checks + 1 bulk insert (not 150 round-trips)", state.rentals.length === 150 && state.calls.select === 2 && state.calls.upsert === 1 && state.calls.update === 0, JSON.stringify(state.calls));
  Object.assign(state.calls, { select: 0, upsert: 0, update: 0 }); r = body(await syncRequest({ httpMethod: "POST", body: "{}" }));
  t("re-running the same 150 → no writes at all", state.calls.upsert === 0 && state.calls.update === 0 && r.updated === 0 && r.synced === 150, JSON.stringify(state.calls));

  group("6. Staff screens");
  const app = loadApp(), run = app.run, today = run("todayISO()");
  const cli = (extra) => JSON.stringify(Object.assign({ id: 1, name: "X", package: "Adult Seasonal Ski", waiver: true, status: "setup", isSeasonal: true, startISO: today, endISO: null, shopifyCancelledAt: "2026-12-01T00:00:00Z", shopifyCancelNote: "Cancelled in Shopify" }, extra));
  t("cancelled order that never went out disappears from the Needs Setup queue", run(`isOperational(${cli()},"${today}")`) === false);
  t("cancelled order whose gear is already Out stays visible so staff can chase it", run(`isOperational(${cli({ status: "out" })},"${today}")`) === true);
  t("an ordinary seasonal rental is unaffected", run(`isOperational(${cli({ shopifyCancelledAt: null })},"${today}")`) === true);
  const row = { id: 9, shopify_cancelled_at: "2026-12-01T00:00:00Z", shopify_cancel_note: "Fully refunded in Shopify", status: "out", start_iso: today, end_iso: today };
  const cr = run(`rowToClient(${JSON.stringify(row)})`);
  t("cancellation survives the database ↔ screen round trip", cr.shopifyCancelledAt === row.shopify_cancelled_at && run(`clientToRow(rowToClient(${JSON.stringify(row)}))`).shopify_cancel_note === "Fully refunded in Shopify");
  t("Settings offers 'Import older orders'", /Import older orders/.test((run("renderSettingsView()"), app.mk("view-settings").innerHTML)) && /LOOK 2024\/25/.test(app.mk("view-settings").innerHTML));
  process.exit(summary("Shopify link") ? 0 : 1);
})().catch((e) => { console.error("TEST CRASH:", e); process.exit(2); });
