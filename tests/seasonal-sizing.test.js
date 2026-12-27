// Seasonal sizing: hypothetical customer data in every shape we could plausibly receive.
// NOTE: no real seasonal order has been seen yet, so property NAMES and value formats are hypotheses —
// these tests prove the importer copes with a wide range of them, not that Shopify sends any of them.
const path = require("path");
const { t, group, summary, loadApp, installMockSupabase, ROOT } = require("./helpers");
const state = { rentals: [], intake: [], ipCount: 0 };
installMockSupabase(state);
const { mapOrderToRentals } = require(path.join(ROOT, "netlify/functions/_lib/shopify-mapping.js"));
const { saveRentals } = require(path.join(ROOT, "netlify/functions/_lib/persist.js"));
const { toRow } = require(path.join(ROOT, "netlify/functions/_lib/mapping.js"));
const app = loadApp(), run = app.run;

let nid = 900000;
const T = { AS: "Adult Seasonal Ski Rental", AB: "Adult Seasonal Snowboard Rental", KS: "Kids Seasonal Ski Rental", KB: "Kids Seasonal Snowboard Rental" };
const SUF = { AS: "ASSR", AB: "ASBR", KS: "KSSR", KB: "KSBR" };
const std = (suf, o) => { const m = { fn: "first-name", ln: "last-name", age: "age", wt: "weight", hft: "height-ft", hin: "height-in", shoe: "shoe-size", ab: "ability", stance: "stance" }; return Object.entries(o).filter(([, v]) => v !== undefined).map(([k, v]) => ({ name: `${m[k]}-${suf}`, value: v })); };
const item = (title, properties, extra = {}) => ({ id: nid++, title, sku: "SKU" + nid, variant_title: "Default Title", product_id: 1, variant_id: 2, properties, ...extra });
const ord = (lines, o = {}) => ({ id: nid++, name: "#" + nid, created_at: "2026-11-05T10:00:00-05:00", note: "", email: "buyer@example.com", customer: { first_name: "Buyer", last_name: "Person", orders_count: 1 }, shipping_lines: [{ title: "Local Pickup" }], line_items: lines, ...o });
const one = (title, properties, extra) => mapOrderToRentals(ord([item(title, properties, extra)]), "rental")[0];
const person = (key, o, extra) => one(T[key], std(SUF[key], { fn: "Pat", ln: "Tester", ...o }), extra);
const din = (r, bsl) => run(`dinLookup(${r.weight},${r.heightFt},${r.heightIn},${bsl},${r.age},${JSON.stringify(r.experience)},${JSON.stringify(r.skierType)})`);
const has = (r, re) => re.test(r.notes || "");

(async () => {
  group("1. Typical customers, all four products → import → DIN (staff add boot length in store)");
  [
    ["AS", { age: 35, wt: 150, hft: 5, hin: 7, shoe: 9, ab: "Intermediate" }, 295, 6.5, "L", "Ski"],
    ["AS", { age: 28, wt: 190, hft: 6, hin: 1, shoe: 11, ab: "Advanced" }, 315, 8.5, "N", "Ski"],
    ["AS", { age: 55, wt: 130, hft: 5, hin: 4, shoe: 7, ab: "Beginner" }, 285, 4, "I", "Ski"],
    ["KS", { age: 6, wt: 45, hft: 3, hin: 11, shoe: 12, ab: "Beginner" }, 220, 1, "B", "Ski"],
    ["KS", { age: 10, wt: 75, hft: 4, hin: 8, shoe: 3, ab: "Intermediate" }, 255, 3, "G", "Ski"],
    ["KS", { age: 14, wt: 105, hft: 5, hin: 1, shoe: 6, ab: "Advanced" }, 275, 5, "J", "Ski"],
    ["KS", { age: 5, wt: 40, hft: 3, hin: 6, shoe: 10, ab: "Advanced" }, 215, 1.5, "C", "Ski"]
  ].forEach(([k, o, bsl, want, code, kind]) => {
    const r = person(k, o), d = din(r, bsl);
    t(`${T[k]}: ${o.age}y ${o.wt} lb ${o.hft}'${o.hin}" ${o.ab} + ${bsl} mm boot → DIN ${want} (code ${code})`, r.isSeasonal && r.rentalType === kind && r.weight === o.wt && r.heightFt === o.hft && r.heightIn === o.hin && r.age === o.age && r.shoe === o.shoe && d.din === want && d.code === code, `${r.weight}/${r.heightFt}'${r.heightIn}/${r.age} → ${d.din} ${d.code}`);
  });
  let r = person("AB", { age: 30, wt: 165, hft: 5, hin: 9, shoe: 10, ab: "Intermediate", stance: "goofy" });
  t("Adult snowboard: Snowboard type, stance kept, sizing kept, status Needs Setup", r.rentalType === "Snowboard" && has(r, /Stance: goofy/) && r.weight === 165 && r.status === "setup" && r.ageGroup === "adult");
  r = person("KB", { age: 12, wt: 90, hft: 4, hin: 11, shoe: 5, ab: "Beginner", stance: "regular" });
  t("Kids snowboard: Kids + Snowboard + stance kept", r.ageGroup === "kids" && r.rentalType === "Snowboard" && has(r, /Stance: regular/));
  t("complete data → no 'still needed' flags and no warnings", !has(person("AS", { age: 35, wt: 150, hft: 5, hin: 7, shoe: 9, ab: "Intermediate" }), /Still needed|⚠/));

  group("2. Property NAME styles (same customer, differently named fields)");
  const base = { fn: "Name", ln: "Style", age: "35", wt: "150", hft: "5", hin: "7", shoe: "9", ab: "Intermediate" };
  const sameSizing = (x) => x.age === 35 && x.weight === 150 && x.heightFt === 5 && x.heightIn === 7 && x.shoe === 9 && x.experience === "Intermediate" && x.firstName === "Name";
  const styles = {
    "family suffix (-ASSR)": std("ASSR", base), "lower-case suffix (-assr)": std("assr", base), "typo'd suffix (-ASSRP)": std("ASSRP", base),
    "different product's suffix (-KSBR)": std("KSBR", base),
    "plain labels (Weight, Height (ft), Shoe Size…)": [["First name", "Name"], ["Last name", "Style"], ["Age", "35"], ["Weight", "150"], ["Height (ft)", "5"], ["Height (in)", "7"], ["Shoe Size", "9"], ["Ability", "Intermediate"]].map(([name, value]) => ({ name, value })),
    "underscores (height_ft)": [["first_name", "Name"], ["last_name", "Style"], ["age", "35"], ["weight", "150"], ["height_ft", "5"], ["height_in", "7"], ["shoe_size", "9"], ["ability", "Intermediate"]].map(([name, value]) => ({ name, value })),
    "synonyms (Boot size, Skill level, Your weight, Height (feet/inches))": [["First name", "Name"], ["Last name", "Style"], ["Age", "35"], ["Your weight", "150"], ["Height (feet)", "5"], ["Height (inches)", "7"], ["Boot size", "9"], ["Skill level", "Intermediate"]].map(([name, value]) => ({ name, value })),
    "weight with unit in the label (Weight (lbs))": [["First name", "Name"], ["Age", "35"], ["Weight (lbs)", "150"], ["Height (ft)", "5"], ["Height (in)", "7"], ["Shoe size", "9"], ["Ability", "Intermediate"]].map(([name, value]) => ({ name, value })),
    "'_copy' suffix on a field": [["first-name-ASSR", "Name"], ["age_copy", "35"], ["weight-ASSR", "150"], ["height-ft-ASSR", "5"], ["height-in-ASSR", "7"], ["shoe-size-ASSR", "9"], ["ability-ASSR", "Intermediate"]].map(([name, value]) => ({ name, value }))
  };
  Object.entries(styles).forEach(([label, props]) => { const x = one(T.AS, props); t(label + " → all sizing read correctly", sameSizing(x), JSON.stringify([x.age, x.weight, x.heightFt, x.heightIn, x.shoe, x.experience])); });
  r = one(T.AS, [{ name: "first-name-ASSR", value: "Una" }, { name: "Pole Length", value: "115 cm" }, { name: "Gender", value: "F" }, { name: "weight-ASSR", value: "140" }]);
  t("an unrecognised field is kept in the notes, not dropped", has(r, /Other info.*pole length: 115 cm/i));
  t("recognised-but-unused fields (gender) don't clutter the notes", !has(r, /gender/i));

  group("3. Weight formats");
  [["150", 150], ["150 lbs", 150], ["150lb", 150], ["150.5", 150.5], [" 150 ", 150], ["150,5", 150.5], ["about 150", 150], ["68 kg", 150], ["68kg", 150], ["68 KG", 150], ["20", 20], ["500", 500]]
    .forEach(([raw, want]) => t(`"${raw}" → ${want} lb`, person("AS", { age: 40, wt: raw }).weight === want));
  [["abc", /isn't a number/], ["0", /out of range/], ["-5", /out of range/], ["19", /out of range/], ["501", /out of range/], ["1500", /out of range/]]
    .forEach(([raw, re]) => { const x = person("AS", { age: 40, wt: raw }); t(`"${raw}" → rejected (not stored), flagged for staff, DIN can't use it`, x.weight === null && has(x, re) && din({ ...x, heightFt: 5, heightIn: 7 }, 295).reason === "missing"); });
  t("kg is converted and says so", has(person("AS", { age: 40, wt: "68 kg" }), /68 kg — converted to 150 lb/));
  t("a bare '68' for an adult is stored but flagged 'could be kg'", (() => { const x = person("AS", { age: 34, wt: "68" }); return x.weight === 68 && has(x, /could be kg/); })());
  t("a bare '68' for a child is normal (no flag)", !has(person("KS", { age: 8, wt: "68" }), /could be kg/));
  t("an adult-sized weight for a young child is flagged", has(person("KS", { age: 8, wt: "230" }), /high for age 8/));
  t("blank weight: no error, listed as still needed", (() => { const x = person("AS", { age: 40, wt: "" }); return x.weight === null && has(x, /Still needed.*weight/); })());

  group("4. Height formats");
  const hs = (props) => { const x = one(T.AS, [{ name: "first-name-ASSR", value: "H" }, ...props.map(([name, value]) => ({ name, value }))]); return [x.heightFt, x.heightIn]; };
  const eq = (a, b) => a[0] === b[0] && a[1] === b[1];
  [[[["height-ft-ASSR", "5"], ["height-in-ASSR", "10"]], [5, 10], "5 / 10"], [[["height-ft-ASSR", "5 ft"], ["height-in-ASSR", "10 in"]], [5, 10], "'5 ft' / '10 in'"],
   [[["height-ft-ASSR", "5'10\""]], [5, 10], "5'10\" in the feet field"], [[["Height", "5'10\""]], [5, 10], "Height: 5'10\""], [[["Height", "5'10"]], [5, 10], "Height: 5'10"],
   [[["Height", "5 ft 10 in"]], [5, 10], "Height: 5 ft 10 in"], [[["Height", "5ft10"]], [5, 10], "Height: 5ft10"], [[["Height", "178 cm"]], [5, 10], "Height: 178 cm"], [[["Height", "178cm"]], [5, 10], "Height: 178cm"],
   [[["Height", "178"]], [5, 10], "Height: 178 (bare number = cm)"], [[["Height", "5.10"]], [5, 10], "Height: 5.10 (feet.inches)"], [[["Height", "5.5"]], [5, 6], "Height: 5.5 (decimal feet)"],
   [[["Height", "6'"]], [6, 0], "Height: 6'"], [[["Height", "4'10\""]], [4, 10], "Height: 4'10\""], [[["height-in-ASSR", "70"]], [5, 10], "70 in the inches field (total inches)"],
   [[["height-ft-ASSR", "5"]], [5, 0], "feet only (inches assumed 0, flagged)"]]
    .forEach(([props, want, label]) => t(`${label} → ${want[0]}'${want[1]}"`, eq(hs(props), want), JSON.stringify(hs(props))));
  [[[["height-ft-ASSR", "9"], ["height-in-ASSR", "0"]], "9 ft"], [[["height-ft-ASSR", "1"], ["height-in-ASSR", "0"]], "1 ft"], [[["height-ft-ASSR", "70"]], "70 in the feet field"], [[["Height", "tall"]], "'tall'"], [[["Height", "5"]], "bare '5'"], [[["height-in-ASSR", "10"]], "inches with no feet"]]
    .forEach(([props, label]) => t(`${label} → rejected, never feeds the DIN`, hs(props)[0] === null && hs(props)[1] === null));
  t("inches of 12+ are rejected but feet are kept", (() => { const x = one(T.AS, [{ name: "height-ft-ASSR", value: "5" }, { name: "height-in-ASSR", value: "12" }]); return x.heightFt === 5 && x.heightIn === 0 && has(x, /out of range/); })());

  group("5. Age formats");
  [["34", 34], ["34 years", 34], [" 34 ", 34], ["34.7", 34], ["7", 7], ["99", 99], ["1", 1]].forEach(([raw, want]) => t(`"${raw}" → ${want}`, person("AS", { age: raw }).age === want));
  [["0"], ["150"], ["-3"], ["thirty"]].forEach(([raw]) => { const x = person("AS", { age: raw }); t(`"${raw}" → rejected and flagged`, x.age === null && has(x, /Age .* isn't valid/)); });
  t("blank age is listed as still needed, DIN waits for it", (() => { const x = person("AS", { age: "", wt: 150, hft: 5, hin: 7 }); return x.age === null && has(x, /Still needed.*age/) && din(x, 295).reason === "missing"; })());

  group("6. Shoe size formats (informational only — boot length is measured in store)");
  [["8", 8, false], ["8.5", 8.5, false], ["US 8", 8, true], ["Mondopoint 26.5", 26.5, true], ["EU 42", 42, true], ["26.5cm", 26.5, true]].forEach(([raw, want, flagged]) => { const x = person("AS", { shoe: raw }); t(`"${raw}" → ${want}${flagged ? " + original text kept in notes" : ""}`, x.shoe === want && has(x, /Shoe size as entered/) === flagged); });
  [["abc"], ["0"], ["55"]].forEach(([raw]) => { const x = person("AS", { shoe: raw }); t(`"${raw}" → not stored, flagged`, x.shoe === null && has(x, /Shoe size .* not usable/)); });

  group("7. Ability wording → setup-screen choice and DIN type");
  const ABIL = [["Beginner", "Beginner", 1], ["beginner", "Beginner", 1], ["BEGINNER", "Beginner", 1], ["Novice", "Novice", 1], ["Intermediate", "Intermediate", 2], ["Advanced", "Advanced", 3], ["Expert", "Expert", 3], ["Never skied", "Beginner", 1], ["First time", "Beginner", 1], ["1st time on snow", "Beginner", 1],
    ["Green runs", "Beginner", 1], ["Blue runs", "Intermediate", 2], ["Black diamond", "Advanced", 3], ["Aggressive", "Expert", 3], ["Type 1", "Beginner", 1], ["Type 2", "Intermediate", 2], ["Type 3", "Advanced", 3], ["Type I", "Beginner", 1], ["Type II", "Intermediate", 2], ["Type III", "Advanced", 3]];
  ABIL.forEach(([raw, exp, type]) => { const x = person("AS", { ab: raw }); t(`"${raw}" → ${exp}, Type ${"I".repeat(type)}`, x.experience === exp && x.skierType.startsWith("Type " + "I".repeat(type) + " ")); });
  t("blank ability → Beginner/Type I, flagged to confirm at setup", (() => { const x = person("AS", { ab: "" }); return x.experience === "Beginner" && has(x, /No ability entered/); })());
  t("unrecognised ability ('Banana') → Type I assumed AND flagged, never silent", (() => { const x = person("AS", { ab: "Banana" }); return x.skierType.startsWith("Type I ") && has(x, /"Banana" not recognised/); })());
  t("every ability the app can produce is an option on the setup screen", ABIL.every(([raw]) => ["Beginner", "Novice", "Intermediate", "Advanced", "Expert"].includes(person("AS", { ab: raw }).experience)));
  t("QR intake and Shopify give the same skier Type for the same ability", ["Beginner", "Intermediate", "Advanced"].every((a) => run(`abilityToSkierTypeClient("${a}")`) === person("AS", { ab: a }).skierType));

  group("8. Missing and empty fields (customer skipped questions)");
  const FULL = { age: 35, wt: 150, hft: 5, hin: 7, shoe: 9, ab: "Intermediate" };
  [["age", { age: undefined }], ["weight", { wt: undefined }], ["height", { hft: undefined, hin: undefined }], ["shoe size", { shoe: undefined }], ["ability", { ab: undefined }]].forEach(([label, drop]) => {
    const x = person("AS", { ...FULL, ...drop }); t(`no ${label} → still imports as Needs Setup, nothing invented`, x.status === "setup" && x.isSeasonal);
  });
  t("adult whose height is missing: DIN waits for height instead of guessing from weight", (() => { const x = person("AS", { ...FULL, hft: undefined, hin: undefined }); return din(x, 295).reason === "height" && has(x, /Still needed.*height/); })());
  t("child whose height is missing: DIN still works (chart doesn't use height under 92 lb)", din(person("KS", { age: 8, wt: 55, hft: undefined, hin: undefined, ab: "Beginner" }), 240).din !== null);
  t("missing age/weight/height → each named in 'Still needed', DIN says it can't compute yet", (() => { const x = person("AS", { age: undefined, wt: undefined, hft: undefined, hin: undefined, shoe: 9, ab: "Advanced" }); return has(x, /Still needed from customer: weight, height, age/) && din(x, 295).reason === "missing"; })());
  t("empty strings and whitespace behave like missing", (() => { const x = person("AS", { age: "  ", wt: "", hft: " ", hin: "", shoe: "", ab: "  " }); return x.age === null && x.weight === null && x.heightFt === null && x.shoe === null && has(x, /Still needed/); })());
  t("no properties at all → imports with the buyer's name, everything pending", (() => { const x = mapOrderToRentals(ord([item(T.AS, [])]), "rental")[0]; return x.name === "Buyer Person" && x.weight === null && x.status === "setup" && has(x, /Still needed from customer: weight, height, age/); })());
  t("properties missing entirely (null / undefined) doesn't crash", mapOrderToRentals(ord([item(T.AS, null), item(T.KS, undefined)]), "rental").length === 2);
  t("staff completing the missing fields in store → DIN computes", (() => { const x = person("AS", { age: undefined, wt: undefined, ab: "Intermediate" }); return din({ ...x, weight: 150, heightFt: 5, heightIn: 7, age: 35 }, 295).din === 6.5; })());

  group("9. Adult / Kids product vs entered age (product always wins, staff are warned)");
  [["KS", 17, true], ["KS", 16, true], ["KS", 15, false], ["KS", 5, false], ["AS", 15, true], ["AS", 12, true], ["AS", 16, false], ["AS", 40, false]].forEach(([k, age, flag]) => { const x = person(k, { age }); t(`${T[k]} with age ${age} → ${flag ? "flagged for review" : "no flag"}; stays ${k[0] === "K" ? "Kids" : "Adult"}`, has(x, /Review: purchased as/) === flag && x.ageGroup === (k[0] === "K" ? "kids" : "adult")); });
  t("age missing → no false mismatch warning", !has(person("KS", { age: undefined }), /Review: purchased as/));

  group("10. Several renters in one order");
  const fam = mapOrderToRentals(ord([item(T.AS, std("S1", { fn: "Dana", ln: "Brooks", age: 41, wt: 160, hft: 5, hin: 6, ab: "Intermediate" })), item(T.AB, std("S2", { fn: "Sam", ln: "Brooks", age: 43, wt: 195, hft: 6, hin: 0, ab: "Advanced", stance: "regular" })),
    item(T.KS, std("S3", { fn: "Remy", ln: "Brooks", age: 10, wt: 75, hft: 4, hin: 8, ab: "Beginner" })), item(T.KB, std("S4", { fn: "Kit", ln: "Brooks", age: 13, wt: 100, hft: 5, hin: 0, ab: "Intermediate", stance: "goofy" }))]), "rental");
  t("family of four → four separate rentals", fam.length === 4);
  t("each keeps ONLY their own sizing (no cross-contamination)", fam.every((x) => ({ Dana: 160, Sam: 195, Remy: 75, Kit: 100 }[x.firstName] === x.weight)));
  t("each is the right product type", fam.find((x) => x.firstName === "Sam").rentalType === "Snowboard" && fam.find((x) => x.firstName === "Remy").ageGroup === "kids" && fam.find((x) => x.firstName === "Dana").ageGroup === "adult");
  t("all four have distinct ids (so they save as four rows)", new Set(fam.map((x) => x.shopifyLineItemId)).size === 4);
  const jr = mapOrderToRentals(ord([item(T.AS, std("J1", { fn: "Alex", ln: "Kim", age: 45, wt: 190, hft: 5, hin: 11, ab: "Advanced" })), item(T.AS, std("J2", { fn: "Alex", ln: "Kim", age: 17, wt: 140, hft: 5, hin: 8, ab: "Intermediate" }))]), "rental");
  t("Jr and Sr with the SAME name → two rentals, not merged into one", jr.length === 2 && new Set(jr.map((x) => x.weight)).size === 2);
  const twins = mapOrderToRentals(ord([item(T.KS, std("T1", { fn: "Sam", ln: "Lee", age: 8, wt: 55 })), item(T.KS, std("T2", { fn: "Sam", ln: "Lee", age: 8, wt: 55 }))]), "rental");
  t("identical twins with identical data → still two rentals", twins.length === 2 && twins[0].shopifyLineItemId !== twins[1].shopifyLineItemId);
  const q2 = mapOrderToRentals(ord([item(T.AS, std("Q", { fn: "Pat", ln: "Quantity", age: 35, wt: 150, hft: 5, hin: 7, ab: "Intermediate" }), { quantity: 2 })]), "rental");
  t("quantity 2 on one product → two rentals (both were paid for)", q2.length === 2 && q2[0].package.endsWith("(1 of 2)") && q2[1].package.endsWith("(2 of 2)"));
  t("…each flagged that only one set of sizing was provided", q2.every((x) => has(x, /quantity 2.*only one set of sizing/)));
  t("…with distinct, stable ids (re-importing gives the same ids)", q2[0].shopifyLineItemId !== q2[1].shopifyLineItemId && JSON.stringify(mapOrderToRentals(ord([item(T.AS, [], { id: 777, quantity: 2 })]), "rental").map((x) => x.shopifyLineItemId)) === JSON.stringify(mapOrderToRentals(ord([item(T.AS, [], { id: 777, quantity: 2 })]), "rental").map((x) => x.shopifyLineItemId)));
  t("quantity 3 → three rentals", mapOrderToRentals(ord([item(T.KS, [], { quantity: 3 })]), "rental").length === 3);
  const qid = 880000; state.rentals.length = 0; const q2rows = mapOrderToRentals(ord([item(T.AS, std("Q", { fn: "Pat", ln: "Q" }), { id: qid, quantity: 2 })]), "rental").map(toRow);
  await saveRentals(require(path.join(ROOT, "node_modules/@supabase/supabase-js")).createClient(), q2rows); await saveRentals(require(path.join(ROOT, "node_modules/@supabase/supabase-js")).createClient(), q2rows);
  t("saved twice → exactly two rows in the database (no duplicates)", state.rentals.length === 2);
  t("quantity 2 of an ordinary (non-seasonal) rental is left exactly as before", mapOrderToRentals(ord([{ id: nid++, title: "Ski Helmet Rental", sku: "h", variant_title: "x", quantity: 2, properties: std("HELM", { fn: "A", ln: "B" }) }]), "rental").length === 1);
  const withHelmet = mapOrderToRentals(ord([item(T.AS, std("A", { fn: "Mel", ln: "F", age: 30, wt: 140 })), item("Ski Helmet Rental", [...std("H", { fn: "Mel", ln: "F" }), { name: "helmet-size-H", value: "M" }])]), "rental");
  t("seasonal + helmet for the same person → one rental with both items", withHelmet.length === 1 && withHelmet[0].equipment.length === 2 && has(withHelmet[0], /helmet size M/));
  t("seasonal + helmet for a different person → two rentals", mapOrderToRentals(ord([item(T.AS, std("A", { fn: "Mel", ln: "F" })), item("Ski Helmet Rental", std("H", { fn: "Zed", ln: "G" }))]), "rental").length === 2);
  t("mixed order (seasonal + short-term + retail) → only the two rentals", mapOrderToRentals(ord([item(T.AS, std("A", { fn: "A", ln: "A" })), item("Adult Ski Rental Package", std("ASRP", { fn: "B", ln: "B" })), { id: nid++, title: "Goggles", sku: "g", variant_title: "x", properties: [] }]), "rental").length === 2);

  group("11. Odd, hostile and privacy-sensitive data");
  const allStrings = (x) => Object.values(x).filter((v) => typeof v === "string");
  const evil = one(T.AS, [{ name: "first-name-ASSR", value: "<img src=x onerror=alert(1)>" }, { name: "last-name-ASSR", value: "<script>x</script>" }, { name: "ability-ASSR", value: "<b>Advanced</b>" }, { name: "Pole Length", value: "<svg onload=1>" }, { name: "weight-ASSR", value: "150" }], { }); evil.deliveryAddress = null;
  t("markup characters never survive in any text field of the rental", allStrings(evil).every((s) => !/[<>`]/.test(s)), JSON.stringify(allStrings(evil).filter((s) => /[<>`]/.test(s))));
  const ordNote = mapOrderToRentals(ord([item(T.AS, std("A", { fn: "A", ln: "B" }))], { note: "<script>steal()</script> call me", email: "x<y>@z.com" }), "rental")[0];
  t("order note and email are cleaned too", !/[<>]/.test(ordNote.notes + ordNote.email));
  const dd = one(T.AS, [...std("D", { fn: "Priv", ln: "Acy", age: 35 }), { name: "Birthday-D", value: "1990-05-05" }, { name: "DOB", value: "05/05/1990" }, { name: "date_of_birth", value: "1990" }]);
  t("date of birth is never stored or copied into notes", !JSON.stringify(dd).includes("1990"));
  t("fields starting with _ (hidden/system) are ignored", !has(one(T.AS, [...std("D", { fn: "H", ln: "I" }), { name: "_internal_id", value: "abc123" }]), /abc123/));
  const many = one(T.AS, [...std("D", { fn: "M", ln: "N" }), ...["Alpha", "Bravo", "Charlie", "Delta", "Echo", "Foxtrot"].map((n) => ({ name: n, value: "v" + n }))]);
  t("at most four unrecognised fields are echoed into the notes", (many.notes.match(/vAlpha|vBravo|vCharlie|vDelta|vEcho|vFoxtrot/g) || []).length === 4);
  t("a very long value is truncated, notes stay under 700 chars", (() => { const x = one(T.AS, [...std("D", { fn: "L", ln: "V" }), { name: "Comments", value: "x".repeat(5000) }, { name: "Other", value: "y".repeat(5000) }]); return x.notes.length <= 700 && !x.notes.includes("x".repeat(100)); })());
  t("accented and hyphenated names survive intact", (() => { const x = person("AS", { fn: "Élodie", ln: "Tremblay-O'Brien" }); return x.firstName === "Élodie" && x.lastName === "Tremblay-O'Brien"; })());
  t("numeric (non-string) values work", (() => { const x = one(T.AS, [{ name: "first-name-ASSR", value: "N" }, { name: "age-ASSR", value: 35 }, { name: "weight-ASSR", value: 150 }, { name: "height-ft-ASSR", value: 5 }, { name: "height-in-ASSR", value: 7 }]); return x.age === 35 && x.weight === 150 && x.heightFt === 5; })());
  t("duplicate field names don't crash (last one wins)", one(T.AS, [{ name: "age-ASSR", value: "30" }, { name: "age-ASSR", value: "31" }]).age === 31);
  t("a property with no name or no value doesn't crash", mapOrderToRentals(ord([item(T.AS, [{ value: "x" }, { name: "age-ASSR" }, null, { name: "", value: "" }])]), "rental").length === 1);

  group("12. Chart band edges through the online-form path");
  [[147, "J"], [148, "K"], [174, "K"], [175, "L"], [209, "L"], [210, "M"]].forEach(([w, code]) => { const x = person("AS", { age: 30, wt: String(w), hft: 6, hin: 6, ab: "Beginner" }); t(`online weight "${w}" lands in code ${code}`, din(x, 300).code === code); });
  [[49, 5.5], [50, 4.5]].forEach(([age, want]) => { const x = person("AS", { age, wt: 130, hft: 5, hin: 3, ab: "Intermediate" }); t(`online age ${age} → DIN ${want} (age 50+ steps down a row)`, din(x, 300).din === want); });
  t("height typed in cm gives the same DIN as the same height in ft/in", din(person("AS", { age: 30, wt: 150, ab: "Beginner" }, {}), 295).reason === "height" && din(one(T.AS, [...std("C", { fn: "C", ln: "M", age: 30, wt: 150, ab: "Beginner" }), { name: "Height", value: "170 cm" }]), 295).din === din(person("AS", { age: 30, wt: 150, hft: 5, hin: 7, ab: "Beginner" }), 295).din);
  t("a 68 kg adult typed as '68 kg' gets the 150 lb DIN, not the 68 lb one", din(one(T.AS, std("K", { fn: "K", ln: "G", age: 40, wt: "68 kg", hft: 5, hin: 7, ab: "Intermediate" })), 295).din === din(person("AS", { age: 40, wt: 150, hft: 5, hin: 7, ab: "Intermediate" }), 295).din);
  process.exit(summary("Seasonal sizing") ? 0 : 1);
})().catch((e) => { console.error("TEST CRASH:", e); process.exit(2); });
