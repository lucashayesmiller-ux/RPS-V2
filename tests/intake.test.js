// QR customer intake: public endpoint security + staff inbox behaviour.
const path = require("path");
const { t, group, summary, loadApp, installMockSupabase, ROOT } = require("./helpers");
const state = { rentals: [], intake: [], ipCount: 0 };
installMockSupabase(state);
const fn = require(path.join(ROOT, "netlify/functions/intake.js"));
const sig = "data:image/png;base64,iVBORw0KGgo" + "A".repeat(700);
const good = { first_name: "Maya", last_name: "Chen", phone: "705-555-0101", email: "", order_number: "12345", rental_kind: "ski", age_group: "adult", is_seasonal: true,
  age: "34", height_ft: "5", height_in: "6", weight: "145", shoe_size: "8.5", ability: "Intermediate", stance: "", notes: "",
  waiver_version: fn.WAIVER_VERSION, waiver_agree: true, consent: true, signer_role: "renter", signer_name: "Maya Chen", signature: sig, website: "" };
const call = (o, h = {}) => fn.handler({ httpMethod: "POST", headers: { "content-type": "application/json", "x-nf-client-connection-ip": "1.2.3.4", ...h }, body: JSON.stringify({ ...good, ...o }) });

(async () => {
  group("1. Public endpoint — accepts good data");
  let r = await call({}); t("valid adult submission accepted", r.statusCode === 200 && state.intake.length === 1);
  t("response never echoes stored data", r.body === '{"ok":true}');
  t("order number normalized to #12345", state.intake[0].order_number === "#12345");
  t("server stamps the waiver time and version", !!state.intake[0].waiver_signed_at && state.intake[0].waiver_version === fn.WAIVER_VERSION);
  t("raw IP is never stored (salted hash only)", !JSON.stringify(state.intake[0]).includes("1.2.3.4") && state.intake[0].ip_hash.length === 32);
  r = await call({ age_group: "kids", age: "11", signer_role: "guardian", signer_name: "Pat Chen" }); t("child signed for by a guardian accepted", r.statusCode === 200 && state.intake[state.intake.length - 1].waiver_signer_role === "guardian");

  group("2. Public endpoint — rejects bad or hostile input");
  const n0 = state.intake.length;
  r = await call({ website: "spam.com" }); t("bot filling the hidden field: silent 200, nothing stored", r.statusCode === 200 && state.intake.length === n0);
  r = await call({ first_name: "<img src=x onerror=alert(1)>" }); t("script in a name field rejected", r.statusCode === 400);
  r = await call({ notes: "<script>alert(1)</script> hi" }); t("angle brackets stripped from free text", r.statusCode === 200 && !state.intake[state.intake.length - 1].notes.includes("<"));
  r = await call({ age_group: "kids", signer_role: "renter" }); t("kid 'signed' by the renter rejected", r.statusCode === 400);
  r = await call({ age: "12", age_group: "adult", signer_role: "renter" }); t("anyone under 18 signing for themselves rejected", r.statusCode === 400);
  r = await call({ waiver_version: "old" }); t("stale/cached waiver version rejected", r.statusCode === 400);
  r = await call({ waiver_agree: false }); t("waiver not agreed rejected", r.statusCode === 400);
  r = await call({ consent: false }); t("privacy notice not accepted rejected", r.statusCode === 400);
  r = await call({ signature: "data:image/png;base64,AAAA" }); t("blank/tiny signature rejected", r.statusCode === 400);
  r = await call({ signature: "data:image/svg+xml;base64," + "A".repeat(800) }); t("non-PNG signature rejected", r.statusCode === 400);
  r = await call({ rental_kind: "bike" }); t("unknown rental type rejected", r.statusCode === 400);
  r = await call({ weight: "9999" }); t("out-of-range weight rejected", r.statusCode === 400);
  r = await call({ phone: "", email: "" }); t("no contact method rejected", r.statusCode === 400);
  r = await fn.handler({ httpMethod: "POST", headers: { "content-type": "text/plain" }, body: "{}" }); t("non-JSON request rejected", r.statusCode === 400);
  r = await fn.handler({ httpMethod: "GET", headers: {} }); t("GET refused (405) — there is no way to read anything back", r.statusCode === 405);
  r = await fn.handler({ httpMethod: "POST", headers: { "content-type": "application/json" }, body: "x".repeat(130000) }); t("oversized request rejected (413)", r.statusCode === 413);
  state.ipCount = 40; r = await call({}); t("rate limit: 40 per 10 min per IP → 429", r.statusCode === 429); state.ipCount = 0;

  group("3. Staff inbox");
  const { run, updates, inserts, mk, spy } = loadApp();
  run('intakeItems=[{id:5,created_at:"2026-11-20T10:00:00Z",first_name:"<img src=x onerror=alert(1)>",last_name:"<script>x</script>",phone:"1",email:"",order_number:"#123",rental_kind:"ski",age_group:"adult",is_seasonal:true,age:30,height_ft:5,height_in:7,weight:150,shoe_size:8,ability:"Beginner",stance:"",notes:"<b onmouseover=1>hi</b>",waiver_signed_name:"x",waiver_signer_role:"renter",waiver_signed_at:"2026-11-20T10:00:00Z"}]'); run("renderIntakeList()");
  t("customer-typed text is HTML-escaped on screen", !/<img|<script|<b /i.test(mk("intake-list").innerHTML) && mk("intake-list").innerHTML.includes("&lt;img"));
  run('rentals=[{id:9,order:"#12345",status:"setup",name:"S",waiver:false}]');
  t("matches a submission to the Shopify rental by order number", run('matchRentalForIntake({order_number:"12345"})').id === 9 && run('matchRentalForIntake({order_number:"999"})') === null);
  run('intakeItems=[{id:7,first_name:"Maya",last_name:"Chen",phone:"555",email:"",order_number:"#12345",rental_kind:"ski",age_group:"adult",is_seasonal:true,age:34,height_ft:5,height_in:6,weight:145,shoe_size:8.5,ability:"Intermediate",stance:null,notes:null,waiver_signed_name:"Maya Chen",waiver_signer_role:"renter",waiver_signed_at:"2026-11-20T10:00:00Z"}]');
  run("applyIntakeToRental(7,9)");
  t("'Apply' copies sizing + the signed waiver onto the existing rental", run("rentals[0].weight") === 145 && run("rentals[0].waiver") === true && run("rentals[0].waiverIntakeId") === 7 && /Type II/.test(run("rentals[0].skierType")));
  t("'Apply' marks the submission handled", updates.some((x) => x.u.status === "handled" && x.v === 7) && run("intakeItems.length") === 0);
  run('rentals=[];intakeItems=[{id:8,first_name:"Leo",last_name:"Park",phone:"1",email:"",order_number:null,rental_kind:"snowboard",age_group:"kids",is_seasonal:true,age:11,height_ft:4,height_in:9,weight:90,shoe_size:5,ability:"Beginner",stance:"goofy",notes:null,waiver_signed_name:"Pat Park",waiver_signer_role:"guardian",waiver_signed_at:"2026-11-20T10:00:00Z"}]');
  t("package is chosen from the submission (Kids Seasonal Snowboard)", run("intakePackage(intakeItems[0])") === "Kids Seasonal Snowboard");
  run("openNewFromIntake(8)"); [["new-fn", "Leo"], ["new-ln", "Park"], ["new-pkg", "Kids Seasonal Snowboard"], ["new-days", "1"], ["new-start", run("todayISO()")]].forEach(([k, v]) => { mk(k).value = v; });
  run("createRental()"); const row = inserts[inserts.length - 1];
  t("'Create rental' carries sizing, waiver link and minor flag", row.weight === 90 && row.waiver === true && row.waiver_intake_id === 8 && row.is_seasonal === true && row.is_minor === true);
  run("pendingIntakeId=8"); run("openNewRentalModal()"); t("the normal New button never inherits a pending submission", run("pendingIntakeId") === null);
  process.exit(summary("Customer intake") ? 0 : 1);
})().catch((e) => { console.error("TEST CRASH:", e); process.exit(2); });
