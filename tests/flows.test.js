// End-to-end rental use cases: Shopify import (sync + webhook), walk-ins, seasonal, waivers, returns.
const path = require("path"), crypto = require("crypto");
const { t, group, summary, loadApp, installMockSupabase, ROOT } = require("./helpers");
const state = { rentals: [], intake: [], ipCount: 0 };
installMockSupabase(state);
const sync = require(path.join(ROOT, "netlify/functions/shopify-sync.js"));
const syncRequest = (event = {}) => sync.handler({ ...event, headers: { ...(event.headers || {}), authorization: "Bearer test-staff-token" } });
const webhook = require(path.join(ROOT, "netlify/functions/shopify-webhook.js"));
const { mapOrderToRentals } = require(path.join(ROOT, "netlify/functions/_lib/shopify-mapping.js"));

let nextId = 1000;
const props = (suf, o) => Object.entries(o).map(([k, v]) => ({ name: `${k}-${suf}`, value: String(v) }));
function line(title, sku, suf, person, extra = {}, variant = "Default Title") {
  return { id: nextId++, title, sku, variant_title: variant, product_id: 70, variant_id: 80, properties: props(suf, { "first-name": person[0], "last-name": person[1], ...extra }) };
}
function order(lines, o = {}) {
  return { id: nextId++, name: "#" + (20000 + nextId), created_at: "2026-11-05T10:00:00-05:00", note: "", email: "c@example.com",
    customer: { first_name: "Pat", last_name: "Customer", orders_count: 1 }, shipping_lines: [{ title: "Local Pickup" }], shipping_address: null, line_items: lines, ...o };
}
const retailLine = () => ({ id: nextId++, title: "Wax", sku: "w", variant_title: "x", properties: [] });
const reset = () => { state.rentals.length = 0; };
const runSync = async (orders) => { global.fetch = async () => ({ ok: true, json: async () => ({ orders }) }); return syncRequest({ httpMethod: "POST" }); };
const sign = (body) => crypto.createHmac("sha256", "whsec_test").update(body, "utf8").digest("base64");
const hook = (o) => { const b = JSON.stringify(o); return webhook.handler({ httpMethod: "POST", body: b, headers: { "x-shopify-hmac-sha256": sign(b) } }); };

(async () => {
  group("A. Regular short-term rentals from Shopify");
  const ski = line("Adult Ski Rental Package", "adult-ski-rental-package", "ASRP", ["Alex", "Kim"], { age: 30, weight: 170, "height-ft": 5, "height-in": 10, ability: "Intermediate", "shoe-size": 9, "pickup-date": "2026-12-05", "liab-agree": "yes", "return-agreement": "yes" });
  let r = mapOrderToRentals(order([ski]), "rental")[0];
  t("imports as Needs Setup (never auto-Out)", r.status === "setup");
  t("1-day rental: start = end date, days = 1", r.days === 1 && r.startISO === "2026-12-05" && r.endISO === "2026-12-05");
  t("checkout sizing carried over (age/weight/height/shoe/ability)", r.age === 30 && r.weight === 170 && r.heightFt === 5 && r.heightIn === 10 && r.shoe === 9 && r.experience === "Intermediate");
  t("checkout waiver agreement carried over", r.waiver === true);
  t("not seasonal, not delivery", r.isSeasonal === false && r.isDelivery === false);
  r = mapOrderToRentals(order([line("Adult Ski Rental Package", "x", "ASRP", ["A", "B"], { "pickup-date": "2026-12-05" }, "2 for 3")]), "rental")[0];
  t("'2 for 3' promo = 3 days (ends two days after start)", r.days === 3 && r.endISO === "2026-12-07");
  const typo = line("Ski Rental (Single Pair)", "12264", "SRSP", ["Justine", "Lo"], { "pickup-date": "2026-04-06", "return-agreement": "yes" });
  typo.properties.push({ name: "liab-agree-SRSR", value: "yes" });
  t("waiver still read when Shopify's property suffix has a typo (SRSR vs SRSP)", mapOrderToRentals(order([typo]), "rental")[0].waiver === true);
  r = mapOrderToRentals(order([line("Snowboard Rental Package", "x", "SBRP", ["Phil", "Norman"], { "pickup-date": "20260403" })]), "rental")[0];
  t("compact 20260403 pickup date parsed; snowboard detected", r.startISO === "2026-04-03" && r.rentalType === "Snowboard");

  const yearlessNextYear = mapOrderToRentals(order([
    line("Adult Ski Rental Package", "x", "ASRP", ["A", "B"], { "pickup-date": "Jan 5" })
  ], { created_at: "2026-12-28T10:00:00-05:00" }), "rental")[0];
  t("yearless Jan 5 resolves to 2027 for a Dec 28, 2026 order",
    yearlessNextYear.startISO === "2027-01-05" && yearlessNextYear.endISO === "2027-01-05");

  const yearlessSameYear = mapOrderToRentals(order([
    line("Adult Ski Rental Package", "x", "ASRP", ["A", "B"], { "pickup-date": "January 5" })
  ], { created_at: "2026-01-02T10:00:00-05:00" }), "rental")[0];
  t("yearless January 5 stays in 2026 for a Jan 2 order",
    yearlessSameYear.startISO === "2026-01-05");

  const explicitPastYear = mapOrderToRentals(order([
    line("Adult Ski Rental Package", "x", "ASRP", ["A", "B"], { "pickup-date": "2025-12-30" })
  ], { created_at: "2026-12-28T10:00:00-05:00" }), "rental")[0];
  t("explicit 2025 pickup date is never changed to another year",
    explicitPastYear.startISO === "2025-12-30");

  const newYearRental = mapOrderToRentals(order([
    line("Adult Ski Rental Package", "x", "ASRP", ["A", "B"], { "pickup-date": "2026-12-31" }, "2 for 3")
  ]), "rental")[0];
  t("three-day rental starting Dec 31 ends Jan 2 in the following year",
    newYearRental.startISO === "2026-12-31" && newYearRental.endISO === "2027-01-02");


  group("B. Delivery orders");
  r = mapOrderToRentals(order([ski], { shipping_lines: [{ title: "Local Delivery" }], shipping_address: { address1: "12 Mountain Rd", address2: "Unit 4", city: "Collingwood", province: "ON", zip: "L9Y 1A1" } }), "rental")[0];
  t("flagged as delivery with the full address", r.isDelivery === true && r.deliveryAddress === "12 Mountain Rd, Unit 4, Collingwood, ON, L9Y 1A1");
  r = mapOrderToRentals(order([ski], { shipping_lines: [{ title: "Local Pickup" }], shipping_address: { address1: "999 Billing St" } }), "rental")[0];
  t("pickup order captures no address even if Shopify sends one", r.isDelivery === false && r.deliveryAddress === null);
  r = mapOrderToRentals(order([ski], { shipping_lines: [{ title: "Local Delivery" }], shipping_address: null }), "rental")[0];
  t("delivery order with no address doesn't crash", r.isDelivery === true && r.deliveryAddress === null);

  group("C. Seasonal rentals — all four products");
  const SEAS = [["Adult Seasonal Ski Rental", "adult", "Ski"], ["Adult Seasonal Snowboard Rental", "adult", "Snowboard"], ["Kids Seasonal Ski Rental", "kids", "Ski"], ["Kids Seasonal Snowboard Rental", "kids", "Snowboard"]];
  SEAS.forEach(([title, grp, kind]) => {
    const x = mapOrderToRentals(order([line(title, "SEASON-" + kind, "SX", ["Sam", "Rivers"], { age: grp === "kids" ? 11 : 35, weight: 120, "height-ft": 5, "height-in": 0, "shoe-size": 7, ability: "Beginner" })]), "rental")[0];
    t(`${title}: seasonal / ${grp} / ${kind} / Needs Setup / no due date`, x.isSeasonal && x.ageGroup === grp && x.rentalType === kind && x.status === "setup" && x.days === null && x.endISO === null && x.endDate === "End of Season");
    t(`${title}: customer's online sizing preserved`, x.age === (grp === "kids" ? 11 : 35) && x.weight === 120 && x.shoe === 7);
  });
  r = mapOrderToRentals(order([line("Kids Seasonal Ski Rental", "k", "SX", ["Casey", "D"], { age: 17, weight: 150 })]), "rental")[0];
  t("Kids product with age 17: stays Kids, flagged for staff review", r.ageGroup === "kids" && /Review/.test(r.notes));

  group("D. Multi-item, family and mixed orders");
  let rs = mapOrderToRentals(order([line("Adult Seasonal Ski Rental", "s1", "S1", ["Dana", "Brooks"], { age: 41 }), line("Kids Seasonal Snowboard Rental", "s2", "S2", ["Remy", "Brooks"], { age: 10 })]), "rental");
  t("parent + child in one order → two separate rentals", rs.length === 2 && rs.some((x) => x.ageGroup === "adult" && x.rentalType === "Ski") && rs.some((x) => x.ageGroup === "kids" && x.rentalType === "Snowboard"));
  rs = mapOrderToRentals(order([line("Ski Helmet Rental", "h", "HELM", ["Mel", "Fillion"], { "helmet-size": "M" }), line("Snowboard Rental", "b", "SNB", ["Mel", "Fillion"], { weight: 135 })]), "rental");
  t("one person renting a board + helmet → one merged rental", rs.length === 1 && rs[0].equipment.length === 2 && /helmet size M/.test(rs[0].notes));
  rs = mapOrderToRentals(order([line("Adult Seasonal Ski Rental", "s1", "S1", ["Dana", "B"]), retailLine()]), "rental");
  t("rental + retail item in one order → only the rental imported", rs.length === 1);
  t("retail-only order → nothing imported", mapOrderToRentals(order([retailLine()]), "rental").length === 0);

  group("E. Sync + webhook persistence (Supabase)");
  reset();
  const seasonalOrder = order([line("Adult Seasonal Ski Rental", "SEASON-ASR", "S1", ["Jess", "Moreau"], { age: 34, weight: 140 })], { shipping_lines: [{ title: "Local Delivery" }], shipping_address: { address1: "1 Main", city: "Collingwood" } });
  await runSync([seasonalOrder, order([retailLine()])]);
  t("manual sync stores 1 rental (retail order in the same batch ignored)", state.rentals.length === 1);
  await runSync([seasonalOrder]); t("running sync again → still 1 rental", state.rentals.length === 1);
  let res = await hook(seasonalOrder); t("webhook for the SAME order afterwards → still 1 rental", res.statusCode === 200 && state.rentals.length === 1);
  res = await hook(seasonalOrder); t("webhook retried by Shopify → still 1 rental", state.rentals.length === 1);
  Object.assign(state.rentals[0], { status: "out", din: 6.5, bsl: 305, weight: 141, waiver: true, notes: "fitted by Sam", equipment: ["Skis #44"] });
  await runSync([seasonalOrder]); await hook(seasonalOrder);
  const kept = state.rentals[0];
  t("re-sync / webhook retry does NOT reset status, DIN, boot length, weight, notes, equipment", kept.status === "out" && kept.din === 6.5 && kept.bsl === 305 && kept.weight === 141 && kept.notes === "fitted by Sam" && kept.equipment[0] === "Skis #44");
  t("re-sync does NOT un-sign the waiver", kept.waiver === true);
  seasonalOrder.shipping_address.address1 = "22 New St"; await runSync([seasonalOrder]);
  t("Shopify-owned data (delivery address) still refreshes", /22 New St/.test(state.rentals[0].delivery_address));
  reset();
  res = await webhook.handler({ httpMethod: "POST", body: JSON.stringify(seasonalOrder), headers: { "x-shopify-hmac-sha256": "AAAA" } });
  t("webhook with a forged signature is rejected and stores nothing", res.statusCode === 401 && state.rentals.length === 0);
  res = await hook(order([retailLine()]));
  t("webhook for a retail order is acknowledged and skipped", res.statusCode === 200 && state.rentals.length === 0);

  group("F. In-app behaviour (staff screens)");
  const app = loadApp(), { run, mk, inserts, spy } = app;
  const today = run("todayISO()");
  const set = (o) => Object.entries(o).forEach(([k, v]) => { mk(k).value = v; });
  set({ "new-fn": "Walk", "new-ln": "In", "new-pkg": "Adult Ski Package", "new-days": "3", "new-start": today, "new-phone": "555" });
  run("createRental()");
  let row = inserts[inserts.length - 1];
  t("walk-in daily rental saves ISO dates (so it is still listed after a refresh)", !!row.start_iso && !!row.end_iso && run(`isOperational(rowToClient(${JSON.stringify(row)}),"${today}")`) === true);
  set({ "new-fn": "Sea", "new-ln": "Sonal", "new-pkg": "Kids Seasonal Snowboard", "new-days": "1", "new-start": today });
  run("createRental()"); row = inserts[inserts.length - 1];
  t("walk-in seasonal: Kids / Snowboard / no due date", row.is_seasonal === true && row.age_group === "kids" && row.rental_type === "Snowboard" && row.days === null && row.end_iso === null && row.end_date === "End of Season");
  t("seasonal rental stays on the list all season (still visible in March)", run(`isOperational(rowToClient(${JSON.stringify(row)}),"2027-03-30")`) === true);
  t("a normal rental drops off the active list after its end date", run(`isOperational({startISO:"2026-12-01",endISO:"2026-12-03",status:"out"},"2026-12-10")`) === false);
  t("a rental with no dates is hidden rather than shown forever", run(`isOperational({startISO:null,endISO:null,status:"out"},"2026-12-10")`) === false);

  group("G. Waiver, Out, overdue and Return");
  run(`rentals=[{id:1,name:"Unsigned",waiver:false,status:"setup",isSeasonal:true},{id:2,name:"Signed",waiver:true,status:"setup",isSeasonal:true,order:"#1",equipment:["Skis #9"],din:6,startISO:"2026-11-20",endISO:null,days:null}]`);
  spy.waiver.length = 0; run("saveSetup(1)"); run("markSetupDone(1)"); run('setStatus(1,"out")');
  t("unsigned waiver blocks Out on all three paths (opens the waiver screen each time)", spy.waiver.length === 3);
  t("blocked rental stays Needs Setup", run("rentals[0].status") === "setup");
  spy.waiver.length = 0; run('setStatus(2,"out")');
  t("signed-waiver seasonal rental can go Out", spy.waiver.length === 0 && run("rentals[1].status") === "out");
  t("seasonal rental marked Out is NOT overdue", run("rentals[1].isOverdue") !== true);
  run("markReturned(2)");
  t("season-end return works and keeps order, equipment and DIN history", run("rentals[1].status") === "returned" && run("rentals[1].order") === "#1" && run("rentals[1].equipment[0]") === "Skis #9" && run("rentals[1].din") === 6);
  run('rentals=[{id:3,name:"Daily",waiver:true,status:"out",isSeasonal:false,startISO:"2026-12-01",endISO:"2026-12-03",days:3}]'); run('setStatus(3,"overdue")');
  t("regular rentals can still be marked overdue by staff", run("rentals[0].isOverdue") === true);

  group("H. Filters and search");
  run(`rentals=[{id:1,name:"D",package:"Adult Ski Package",waiver:true,status:"setup",isSeasonal:false,startISO:"${today}",endISO:"${today}"},{id:2,name:"S",package:"Adult Seasonal Ski",waiver:true,status:"setup",isSeasonal:true,startISO:"${today}",endISO:null}]`);
  run('filterSeasonal="all";searchQuery="";filterStatus="all"'); const all = run("getFilteredRentals().length");
  run('filterSeasonal="seasonal"'); const sOnly = run("getFilteredRentals().map(function(x){return x.name;}).join()");
  run('filterSeasonal="regular"'); const rOnly = run("getFilteredRentals().map(function(x){return x.name;}).join()");
  t("All / Seasonal / Regular filters split the list correctly", all === 2 && sOnly === "S" && rOnly === "D");
  run('filterSeasonal="all";searchQuery="seasonal"'); t("search finds seasonal rentals by package name", run("getFilteredRentals().length") === 1);

  process.exit(summary("Rental use cases") ? 0 : 1);
})().catch((e) => { console.error("TEST CRASH:", e); process.exit(2); });
