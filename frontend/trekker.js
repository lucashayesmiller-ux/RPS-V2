/* RPS Rentals — Rick's Pro Shop · Static Demo
   ISO 11088 DIN calculator verified against RentMaxZ reference app */
"use strict";

/* ═══════════════════════════════════════════════════
   DIN CALCULATOR — transcribed cell-for-cell from Rick's own LOOK
   "2024/25 Binding Adjustment Chart" (photo supplied by the shop).
   Replaces the original demo table, which was not the vendor chart:
   it ignored height, used 6 boot-length columns instead of LOOK's 8,
   and converted lb→kg so people at the top of each weight band were
   bumped up a row.

   Rows A–P are skier codes. A–M come from weight (lb) and, from H up,
   height. N, O, P are only reachable through the skier-type shift.
   Columns: boot sole length ≤230 | 231-250 | 251-270 | 271-290 |
            291-310 | 311-330 | 331-350 | ≥351 mm.
   null = a blank cell on the printed chart (no recommended value).
═══════════════════════════════════════════════════ */
const DIN_CODES = "ABCDEFGHIJKLMNOP";
const DIN_TABLE = [
  /* A */ [0.75, 0.75, 0.75, null, null, null, null, null],
  /* B */ [1,    0.75, 0.75, 0.75, null, null, null, null],
  /* C */ [1.5,  1.25, 1.25, 1,    null, null, null, null],
  /* D */ [2,    1.75, 1.5,  1.5,  1.25, null, null, null],
  /* E */ [2.5,  2.25, 2,    1.75, 1.5,  1.5,  null, null],
  /* F */ [3,    2.75, 2.5,  2.25, 2,    1.75, 1.75, null],
  /* G */ [null, 3.5,  3,    2.75, 2.5,  2.25, 2,    null],
  /* H */ [null, null, 3.5,  3,    3,    2.75, 2.5,  null],
  /* I */ [null, null, 4.5,  4,    3.5,  3.5,  3,    null],
  /* J */ [null, null, 5.5,  5,    4.5,  4,    3.5,  3],
  /* K */ [null, null, 6.5,  6,    5.5,  5,    4.5,  4],
  /* L */ [null, null, 7.5,  7,    6.5,  6,    5.5,  5],
  /* M */ [null, null, null, 8.5,  8,    7,    6.5,  6],
  /* N */ [null, null, null, 10,   9.5,  8.5,  8,    7.5],
  /* O */ [null, null, null, 11.5, 11,   10,   9.5,  9],
  /* P */ [null, null, null, null, null, 12,   11,   10.5]
];
// Upper bound (lb) of weight codes A–L as printed on the chart; 210+ lb = M.
const DIN_WEIGHT_MAX_LB = [29, 38, 47, 56, 66, 78, 91, 107, 125, 147, 174, 209];
// Height only counts from code H up (the chart has no height column for A–G).
// Upper bound (total inches) of codes H–L: 4'10", 5'1", 5'5", 5'10", 6'4"; taller = M.
const DIN_HEIGHT_MAX_IN = [58, 61, 65, 70, 76];
const DIN_HEIGHT_FIRST_ROW = 7; // H
const DIN_BSL_MAX_MM = [230, 250, 270, 290, 310, 330, 350]; // ≥351 = last column

// Skier type: the explicit Type chosen in setup wins; ability is only a fallback.
function dinTypeNumber(skierType, experience) {
  var t = String(skierType || "").toLowerCase().trim(), e = String(experience || "").toLowerCase();
  if (t) {
    if (/\biii\b/.test(t)) return 3;
    if (/\bii\b/.test(t)) return 2;
    if (/\bi\b/.test(t)) return 1;
  }
  if (/advanc|expert/.test(e)) return 3;
  if (/interm/.test(e)) return 2;
  return 1;
}

// Full result: { din, code, reason } — reason is "missing" (inputs incomplete), "height" (heavy enough that the chart needs it) or
// "blank" (the printed chart has no value for that code / boot length).
function dinLookup(weightLb, heightFt, heightIn, bslMm, age, experience, skierType) {
  var w = Math.round(Number(weightLb)), bsl = Math.round(Number(bslMm)), a = Number(age);
  if (!(w > 0) || !(bsl > 0) || !(a > 0)) return { din: null, code: null, reason: "missing" };

  var row = DIN_WEIGHT_MAX_LB.length; // 210+ lb → M
  for (var i = 0; i < DIN_WEIGHT_MAX_LB.length; i++) { if (w <= DIN_WEIGHT_MAX_LB[i]) { row = i; break; } }

  // Weight AND height each give a code; the chart says use the lower (more conservative) one.
  var ft = parseInt(heightFt, 10) || 0, inch = parseInt(heightIn, 10) || 0;
  // From code H up (92 lb and over) the chart needs height too. Without it we'd be guessing from weight alone,
  // which can land a short, heavy skier several rows too high — so ask instead of showing a number.
  if (row >= DIN_HEIGHT_FIRST_ROW) {
    if (!(ft > 0)) return { din: null, code: null, reason: "height" };
    var totalIn = ft * 12 + inch, hRow = DIN_HEIGHT_FIRST_ROW + DIN_HEIGHT_MAX_IN.length; // taller than 6'4" → M
    for (var j = 0; j < DIN_HEIGHT_MAX_IN.length; j++) { if (totalIn <= DIN_HEIGHT_MAX_IN[j]) { hRow = DIN_HEIGHT_FIRST_ROW + j; break; } }
    row = Math.min(row, hRow);
  }

  // Skier type shifts DOWN the chart (higher release value): Type I stays, II +1 row, III +2.
  // Chart footnote: skiers under 48 lb — maximum increase is one row.
  var shift = dinTypeNumber(skierType, experience) - 1;
  if (w < 48) shift = Math.min(shift, 1);
  // Age 9 or under, or 50 and over: one row UP the chart (lower release value).
  if (a <= 9 || a >= 50) shift -= 1;
  row = Math.max(0, Math.min(DIN_TABLE.length - 1, row + shift));

  var col = DIN_BSL_MAX_MM.length; // ≥351
  for (var k = 0; k < DIN_BSL_MAX_MM.length; k++) { if (bsl <= DIN_BSL_MAX_MM[k]) { col = k; break; } }

  var val = DIN_TABLE[row][col];
  var code = DIN_CODES.charAt(row);
  return val === null ? { din: null, code: code, reason: "blank" } : { din: val, code: code, reason: null };
}
function calcDIN(weightLbs, heightFt, heightIn, bslMm, age, experience, skierType) {
  return dinLookup(weightLbs, heightFt, heightIn, bslMm, age, experience, skierType).din;
}
// Badge HTML for the setup screens — shows the skier code so staff can eyeball it against the card,
// and says so plainly when the chart has no value instead of pretending measurements are missing.
function dinBadgeHTML(w, hft, hin, bsl, age, exp, skt) {
  var r = dinLookup(w, hft, hin, bsl, age, exp, skt);
  if (r.din !== null) return '<span class="din-badge' + (r.din >= 5 ? " warn" : "") + '">' + r.din + '</span> <span style="font-size:.72rem;color:#6b7280;">code ' + r.code + '</span>';
  if (r.reason === "height") return '<span style="color:#9ca3af">Enter height (the chart needs it from 92 lb up)</span>';
  if (r.reason === "blank") return '<span style="color:#c92a2a;font-size:.85rem;">No chart value (code ' + r.code + ' at this boot length) — set manually</span>';
  return '<span style="color:#9ca3af">Enter measurements</span>';
}


function experienceFromSkierType(skierType) {
  var t = String(skierType || "").toLowerCase();
  if (t.indexOf("type iii") !== -1) return "Advanced";
  if (t.indexOf("type ii") !== -1) return "Intermediate";
  return "Beginner";
}
function recommendedLength(weightLbs, heightFt, heightIn, experience, rentalType) {
  if (!heightFt) return null;
  var cm=(parseInt(heightFt||0)*30.48)+(parseInt(heightIn||0)*2.54);
  var isSnow=(rentalType||"").toLowerCase().includes("snowboard");
  if (isSnow){var base=Math.round(cm*0.88/5)*5;return base+"–"+(base+5)+"cm";}
  var e=(experience||"").toLowerCase();
  var offset=e.includes("inter")?-5:(e.includes("adv")||e.includes("expert"))?0:-10;
  var len=Math.round((cm+offset)/5)*5;
  return len+"–"+(len+5)+"cm";
}

/* ═══════════════════════════════════════════════════
   FALLBACK DEMO DATA — only used if Supabase can't be reached
   (e.g. config not set up yet). Once Supabase is configured,
   live data takes over.
═══════════════════════════════════════════════════ */
var RENTALS=[
  {id:1,name:"Maksim Samilyak",firstName:"Maksim",lastName:"Samilyak",package:"Adult Ski Package",status:"setup",order:"#1042",isShopify:true,startDate:"Dec 20",endDate:"Dec 22",days:2,phone:"(705) 555-0144",email:"maksim@email.com",waiver:false,isMinor:false,isReturning:false,isOverdue:false,din:3.75,weight:212,heightFt:5,heightIn:6,shoe:9,bsl:315,age:25,experience:"Beginner",skierType:"Type I (Beginner/Cautious)",rentalType:"Ski",equipment:["Adult Ski Pair — 165cm","Adult Ski Boots — 27.5","Adult Ski Helmet — M","Adult Ski Poles — 120cm"],notes:""},
  {id:2,name:"Claire Thompson",firstName:"Claire",lastName:"Thompson",package:"Performance Snowboard Package",status:"out",order:"#1048",isShopify:true,startDate:"Dec 20",endDate:"Dec 23",days:3,phone:"(416) 555-0132",email:"claire@email.com",waiver:true,isMinor:false,isReturning:true,isOverdue:false,din:null,weight:135,heightFt:5,heightIn:5,shoe:7.5,bsl:285,age:28,experience:"Intermediate",skierType:"Type II (Intermediate)",rentalType:"Snowboard",equipment:["Adult Snowboard + Bindings — 152cm","Snowboard Boots — 24.5","Adult Helmet — S"],notes:""},
  {id:3,name:"Daniel Wu",firstName:"Daniel",lastName:"Wu",package:"Junior Ski Package",status:"overdue",order:null,isShopify:false,startDate:"Dec 18",endDate:"Dec 19",days:1,phone:"(519) 555-0192",email:"",waiver:true,isMinor:true,isReturning:false,isOverdue:true,din:1.25,weight:72,heightFt:4,heightIn:6,shoe:4,bsl:240,age:9,experience:"Beginner",skierType:"Type I (Beginner/Cautious)",rentalType:"Ski",equipment:["Youth Ski Pair — 130cm","Youth Ski Boots — 22.5","Youth Helmet — XS","Youth Poles — 95cm"],notes:"Guardian: Wei Wu (Parent)"},
  {id:4,name:"Sofia Bennett",firstName:"Sofia",lastName:"Bennett",package:"Adult Ski Package",status:"returned",order:"#1039",isShopify:true,startDate:"Dec 17",endDate:"Dec 19",days:2,phone:"(289) 555-0186",email:"sofia@email.com",waiver:true,isMinor:false,isReturning:false,isOverdue:false,din:2.5,weight:128,heightFt:5,heightIn:4,shoe:7,bsl:275,age:32,experience:"Intermediate",skierType:"Type II (Intermediate)",rentalType:"Ski",equipment:["Adult Ski Pair — 158cm","Adult Ski Boots — 25.5","Adult Helmet — S","Adult Poles — 110cm"],notes:""},
  {id:5,name:"John Smith",firstName:"John",lastName:"Smith",package:"High Performance Ski Package",status:"out",order:"#1051",isShopify:true,startDate:"Dec 21",endDate:"Dec 24",days:3,phone:"(647) 555-0201",email:"john@email.com",waiver:true,isMinor:false,isReturning:false,isOverdue:false,din:4.5,weight:190,heightFt:6,heightIn:1,shoe:11,bsl:332,age:38,experience:"Advanced",skierType:"Type III (Advanced/Aggressive)",rentalType:"Ski",equipment:["HP Ski Pair — 175cm","Adult Ski Boots — 29.5","Adult Helmet — L","Adult Poles — 130cm"],notes:""},
  {id:6,name:"Sarah Lee",firstName:"Sarah",lastName:"Lee",package:"Youth Snowboard Package",status:"setup",order:"#1053",isShopify:true,startDate:"Dec 21",endDate:"Dec 22",days:1,phone:"(905) 555-0177",email:"sarah@email.com",waiver:false,isMinor:true,isReturning:false,isOverdue:false,din:null,weight:95,heightFt:4,heightIn:11,shoe:5,bsl:250,age:14,experience:"Beginner",skierType:"Type I (Beginner/Cautious)",rentalType:"Snowboard",equipment:["Youth Snowboard + Bindings — 138cm","Youth Boots — 22.0","Youth Helmet — XS"],notes:"Guardian: Karen Lee (Parent)"},
  {id:7,name:"Michael Brown",firstName:"Michael",lastName:"Brown",package:"Adult Ski Package",status:"out",order:null,isShopify:false,startDate:"Dec 20",endDate:"Dec 21",days:1,phone:"(416) 555-0388",email:"",waiver:true,isMinor:false,isReturning:false,isOverdue:false,din:3.25,weight:175,heightFt:5,heightIn:10,shoe:10,bsl:318,age:33,experience:"Intermediate",skierType:"Type II (Intermediate)",rentalType:"Ski",equipment:["Adult Ski Pair — 168cm","Adult Ski Boots — 28.0","Adult Helmet — M","Adult Poles — 120cm"],notes:""},
  {id:8,name:"Emma Johnson",firstName:"Emma",lastName:"Johnson",package:"Snowboard Package",status:"returned",order:"#1044",isShopify:true,startDate:"Dec 19",endDate:"Dec 20",days:1,phone:"(226) 555-0145",email:"emma@email.com",waiver:true,isMinor:false,isReturning:false,isOverdue:false,din:null,weight:142,heightFt:5,heightIn:6,shoe:7,bsl:280,age:27,experience:"Intermediate",skierType:"Type II (Intermediate)",rentalType:"Snowboard",equipment:["Adult Snowboard + Bindings — 148cm","Snowboard Boots — 25.0","Adult Helmet — S"],notes:""},
  {id:9,name:"David Chen",firstName:"David",lastName:"Chen",package:"Adult Ski Package",status:"setup",order:"#1055",isShopify:true,startDate:"Dec 21",endDate:"Dec 23",days:2,phone:"(514) 555-0211",email:"david@email.com",waiver:false,isMinor:false,isReturning:false,isOverdue:false,din:3.5,weight:168,heightFt:5,heightIn:9,shoe:9.5,bsl:310,age:31,experience:"Intermediate",skierType:"Type II (Intermediate)",rentalType:"Ski",equipment:["Adult Ski Pair — 165cm","Adult Ski Boots — 27.5","Adult Helmet — M","Adult Poles — 120cm"],notes:""}
];

/* ═══════════════════════════════════════════════════
   STATE
═══════════════════════════════════════════════════ */
var rentals=[];
var selectedId=null,currentView="rentals",searchQuery="",filterStatus="all",filterSeasonal="all",filterDate="all",dateSort="asc",customDateStart="",customDateEnd="",pin="";
var intakeItems=[],pendingIntakeId=null,intakeTimer=null;

/* ═══════════════════════════════════════════════════
   DATA LAYER — talks to Supabase directly (publishable
   key + RLS, see supabase/schema.sql — no backend API
   for reads/writes, only Shopify sync runs server-side).
   Falls back to local demo data if Supabase isn't
   reachable yet, so the app is never blank.
═══════════════════════════════════════════════════ */
function rowToClient(row){
  return {
    id: row.id, firstName: row.first_name, lastName: row.last_name, name: row.name,
    package: row.package, status: row.status, order: row.order_number, isShopify: row.is_shopify,
    shopifyOrderId: row.shopify_order_id, shopifyLineItemId: row.shopify_line_item_id,
    startDate: row.start_date, endDate: row.end_date, startISO: row.start_iso||null, endISO: row.end_iso||null, days: row.days,
    isSeasonal: !!row.is_seasonal, ageGroup: row.age_group||null,
    shopifyProductId: row.shopify_product_id||null, shopifyVariantId: row.shopify_variant_id||null,
    isDelivery: !!row.is_delivery, deliveryAddress: row.delivery_address||null,
    shopifyCancelledAt: row.shopify_cancelled_at||null, shopifyCancelNote: row.shopify_cancel_note||null,
    waiverIntakeId: row.waiver_intake_id||null, waiverSignedAt: row.waiver_signed_at||null, waiverSignedName: row.waiver_signed_name||null,
    extensionPaymentRequired: !!row.extension_payment_required, extensionPaymentNote: row.extension_payment_note||null, extensionPaymentPaidAt: row.extension_payment_paid_at||null,
    phone: row.phone, email: row.email, waiver: row.waiver, isMinor: row.is_minor,
    isReturning: row.is_returning, isOverdue: row.is_overdue, din: row.din, weight: row.weight,
    heightFt: row.height_ft, heightIn: row.height_in, shoe: row.shoe, bsl: row.bsl, age: row.age,
    experience: row.experience, skierType: row.skier_type, rentalType: row.rental_type,
    equipment: row.equipment||[], notes: row.notes||""
  };
}
function clientToRow(r){
  return {
    id: r.id,
    first_name: r.firstName||null, last_name: r.lastName||null, name: r.name||null,
    package: r.package||null, status: r.status||"setup", order_number: r.order||null,
    is_shopify: !!r.isShopify,
    shopify_order_id: r.shopifyOrderId?String(r.shopifyOrderId):null,
    shopify_line_item_id: r.shopifyLineItemId?String(r.shopifyLineItemId):null,
    start_date: r.startDate||null, end_date: r.endDate||null, start_iso: r.startISO||null, end_iso: r.endISO||null,
    // r.days||1 would silently turn an intentional seasonal `null` back
    // into 1 — explicit null check preserves it instead (mirrors the same
    // fix in netlify/functions/_lib/mapping.js).
    days: r.days===null ? null : (r.days||1),
    is_seasonal: !!r.isSeasonal, age_group: r.ageGroup||null,
    shopify_product_id: r.shopifyProductId||null, shopify_variant_id: r.shopifyVariantId||null,
    is_delivery: !!r.isDelivery, delivery_address: r.deliveryAddress||null,
    shopify_cancelled_at: r.shopifyCancelledAt||null, shopify_cancel_note: r.shopifyCancelNote||null,
    waiver_intake_id: r.waiverIntakeId||null, waiver_signed_at: r.waiverSignedAt||null, waiver_signed_name: r.waiverSignedName||null,
    extension_payment_required: !!r.extensionPaymentRequired, extension_payment_note: r.extensionPaymentNote||null, extension_payment_paid_at: r.extensionPaymentPaidAt||null,
    phone: r.phone||null, email: r.email||null, waiver: !!r.waiver, is_minor: !!r.isMinor,
    is_returning: !!r.isReturning, is_overdue: !!r.isOverdue,
    din: (r.din===undefined||r.din==="")?null:r.din,
    weight: (r.weight===undefined||r.weight==="")?null:r.weight,
    height_ft: (r.heightFt===undefined||r.heightFt==="")?null:r.heightFt,
    height_in: (r.heightIn===undefined||r.heightIn==="")?null:r.heightIn,
    shoe: (r.shoe===undefined||r.shoe==="")?null:r.shoe,
    bsl: (r.bsl===undefined||r.bsl==="")?null:r.bsl,
    age: (r.age===undefined||r.age==="")?null:r.age,
    experience: r.experience||null, skier_type: r.skierType||null, rental_type: r.rentalType||null,
    equipment: Array.isArray(r.equipment)?r.equipment:[], notes: r.notes||""
  };
}
async function loadRentals(){
  try{
    var res=await sb.from("rentals").select("*").order("id",{ascending:false});
    if(res.error)throw res.error;
    rentals=(res.data||[]).map(rowToClient);
    loadIntake();if(!intakeTimer)intakeTimer=setInterval(loadIntake,45000);
  }catch(err){
    rentals=JSON.parse(JSON.stringify(RENTALS));
    showToast("Using demo data — check Supabase config","");
  }
}
function persistRental(r){
  var row=clientToRow(r);
  delete row.id;
  sb.from("rentals").update(row).eq("id",r.id)
    .then(function(res){if(res.error)console.error("persistRental failed:",res.error.message);})
    .catch(function(){/* optimistic UI already updated; retry not critical for a shop-floor tool */});
}
function syncShopify(days){
  showToast(days>60?"Importing older Shopify orders…":"Syncing Shopify orders…","");

  sb.auth.getSession().then(function(sessionRes){
    var session = sessionRes.data && sessionRes.data.session;

    if(!session || !session.access_token){
      showToast("Please log in again before syncing Shopify.","error");
      return;
    }

    return fetch("/api/shopify-sync",{
      method:"POST",
      headers:{
        "Content-Type":"application/json",
        "Authorization":"Bearer "+session.access_token
      },
      body:JSON.stringify(days?{days:days}:{})
    })
    .then(function(r){return r.json();})
    .then(function(data){
      if(data.error){showToast(data.error,"error");return;}

      var msg="Synced "+data.synced+" rental order"+(data.synced!==1?"s":"")+(data.added?" ("+data.added+" new)":"");
      if(data.skippedCancelled)msg+=" · "+data.skippedCancelled+" cancelled/refunded skipped";

      var warn=false;
      if(data.truncated){msg+=" · more orders exist than one sync reads — run it again";warn=true;}
      if(data.limitedTo60Days){msg="Shopify only returned the last 60 days. Add the read_all_orders permission to the Shopify app token to import older orders.";warn=true;}

      showToast(msg,warn?"error":"success");
      return loadRentals().then(function(){
        if(currentView==="rentals")renderRentalsView();
      });
    })
    .catch(function(){
      showToast("Shopify sync failed","error");
    });
  }).catch(function(){
    showToast("Couldn't verify your staff login. Please log in again.","error");
  });
}

/* ═══════════════════════════════════════════════════
   INIT
═══════════════════════════════════════════════════ */
document.addEventListener("DOMContentLoaded",function(){
  renderPinScreen();
  renderApp();
  bindGlobalEvents();
  // If a Supabase session already exists (staff logged in earlier and
  // didn't lock the app), skip straight past the passcode screen instead
  // of forcing a login on every page load.
  sb.auth.getSession().then(function(res){
    if(res.data&&res.data.session)unlockApp();
  });
});

/* ═══════════════════════════════════════════════════
   PIN SCREEN
═══════════════════════════════════════════════════ */
function renderPinScreen(){
  var s=document.getElementById("pin-screen");
  s.innerHTML='<div class="pin-logo-wrap"><div class="pin-logo-icon">RPS</div><div class="pin-logo-text"><h1>RPS Rentals</h1><span>Rick\'s Pro Shop · Blue Mountain</span></div></div>'+
  '<p class="pin-subtitle">Enter your staff passcode to continue</p>'+
  '<div class="pin-dots" id="pin-dots">'+[0,1,2,3,4,5].map(function(i){return'<div class="pin-dot" id="d'+i+'"></div>';}).join('')+'</div>'+
  '<div class="pin-error" id="pin-error"></div>'+
  '<div class="pin-pad">'+[1,2,3,4,5,6,7,8,9].map(function(n){return'<button class="pkey" onclick="pinKey(\''+n+'\')">'+n+'</button>';}).join('')+
  '<button class="pkey zero" onclick="pinKey(\'0\')">0</button><button class="pkey del" onclick="pinDel()">⌫</button></div>';
}
function pinKey(k){
  if(pin.length>=6)return;
  pin+=k;updDots();
  if(pin.length===6)setTimeout(attemptLogin,100);
}
function pinDel(){pin=pin.slice(0,-1);updDots();}
function updDots(){for(var i=0;i<6;i++){var d=document.getElementById("d"+i);if(d){d.classList.toggle("filled",i<pin.length);d.classList.remove("error");}}}
function showPinError(msg){
  for(var i=0;i<6;i++){var d=document.getElementById("d"+i);if(d)d.classList.add("error");}
  var e=document.getElementById("pin-error");if(e)e.textContent=msg||"Incorrect passcode — try again";
  setTimeout(function(){pin="";updDots();var e=document.getElementById("pin-error");if(e)e.textContent="";for(var i=0;i<6;i++){var d=document.getElementById("d"+i);if(d)d.classList.remove("error");}},1000);
}
function attemptLogin(){
  sb.auth.signInWithPassword({email:STAFF_EMAIL,password:pin}).then(function(res){
    if(res.error)showPinError();else unlockApp();
  }).catch(function(){showPinError("Couldn't reach Supabase — check connection");});
}
function unlockApp(){
  document.getElementById("pin-screen").style.display="none";
  document.getElementById("app").classList.add("visible");
  loadRentals().then(renderRentalsView);
}
function lockApp(){
  pin="";
  sb.auth.signOut();
  document.getElementById("pin-screen").style.display="flex";
  document.getElementById("app").classList.remove("visible");
  renderPinScreen();
}

/* ═══════════════════════════════════════════════════
   APP SHELL
═══════════════════════════════════════════════════ */
function renderApp(){
  document.getElementById("app").innerHTML=
  '<div class="topbar">'+
    '<div class="topbar-logo">RPS</div>'+
    '<div style="flex:1"><span class="topbar-name">RPS Rentals</span><span class="topbar-sub">Rick\'s Pro Shop · Blue Mountain</span></div>'+
    '<button class="intake-badge" id="intake-badge" onclick="openIntakeInbox()">📥 <span id="intake-count">0</span></button>'+
    '<button class="topbar-btn" onclick="syncShopify()"><svg viewBox="0 0 24 24"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg></button>'+
    '<button class="topbar-btn" onclick="lockApp()"><svg viewBox="0 0 24 24"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg></button>'+
  '</div>'+
  '<div id="view-rentals" class="view"></div>'+
  '<div id="view-profile" class="view" style="display:none"></div>'+
  '<div id="view-setup"   class="view" style="display:none"></div>'+
  '<div id="view-settings"class="view" style="display:none"></div>'+
  '<nav class="bottom-nav">'+
    '<button class="nav-btn active" id="nav-rentals" onclick="showView(\'rentals\')"><svg viewBox="0 0 24 24"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>Rentals</button>'+
    '<button class="nav-btn" id="nav-search" onclick="focusSearch()"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>Search</button>'+
    '<button class="nav-btn" id="nav-new" onclick="openNewRentalModal()"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="16"/><line x1="8" y1="12" x2="16" y2="12"/></svg>New</button>'+
    '<button class="nav-btn" id="nav-settings" onclick="showView(\'settings\')"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>Settings</button>'+
  '</nav>'+
  '<div class="modal-overlay" id="modal-intake"><div class="modal-sheet"><div class="modal-handle"></div><div class="modal-title">Customer Intake</div><div class="modal-body" id="intake-list"></div><div class="modal-footer"><button class="btn-primary" onclick="openIntakeQR()">Show QR for customers</button><button class="btn-ghost" onclick="closeModal(\'modal-intake\')">Close</button></div></div></div>'+
  '<div class="modal-overlay" id="modal-waiverview"><div class="modal-sheet"><div class="modal-handle"></div><div class="modal-title">Signed Waiver</div><div class="modal-body" id="waiverview-body"></div><div class="modal-footer"><button class="btn-ghost" onclick="closeModal(\'modal-waiverview\')">Close</button></div></div></div>'+
  '<div class="modal-overlay" id="modal-intakeqr"><div class="modal-sheet"><div class="modal-handle"></div><div class="modal-title">Customer intake page</div><div class="modal-body" style="text-align:center;"><img src="/intake-qr.png" alt="QR code for the customer intake page" style="width:230px;height:230px;max-width:100%;"/><p style="font-size:.82rem;margin:10px 0 2px;">Customers scan this to enter their sizing and sign the waiver.</p><p style="font-size:.72rem;color:#6b7280;margin:0 0 8px;">They only ever see that one page — never anyone else\'s information.</p><p id="intakeqr-url" style="font-size:.75rem;word-break:break-all;"></p></div><div class="modal-footer"><button class="btn-ghost" onclick="copyIntakeLink()">Copy link</button><button class="btn-primary" onclick="window.open(intakePageUrl(),\'_blank\')">Open page</button><button class="btn-ghost" onclick="closeModal(\'modal-intakeqr\')">Close</button></div></div></div>'+
  modalHTML()+
  '<div class="toast" id="toast"></div>';
  setTimeout(function(){var el=document.getElementById("new-start");if(el)el.value=new Date().toISOString().split("T")[0];},0);
}

function modalHTML(){
  return '<div class="modal-overlay" id="modal-new">'+
    '<div class="modal-sheet"><div class="modal-handle"></div><div class="modal-title">New Walk-In Rental</div>'+
    '<div class="modal-body">'+
      '<div class="form-row"><div class="form-group"><label class="form-label">First Name</label><input class="form-input" id="new-fn" placeholder="First name"/></div>'+
      '<div class="form-group"><label class="form-label">Last Name</label><input class="form-input" id="new-ln" placeholder="Last name"/></div></div>'+
      '<div class="form-group"><label class="form-label">Package</label><select class="form-select" id="new-pkg" onchange="onPkgChange(this.value)">'+
        '<optgroup label="SKI PACKAGES"><option>Adult Ski Package</option><option>High Performance Ski Package</option><option>Youth Ski Package</option><option>Kids Ski Package</option></optgroup>'+
        '<optgroup label="SNOWBOARD PACKAGES"><option>Adult Snowboard Package</option><option>Performance Snowboard Package</option><option>Youth Snowboard Package</option></optgroup>'+
        '<optgroup label="SINGLES"><option>Ski Rental</option><option>Snowboard Rental</option><option>Snowboard Boots</option><option>Ski Poles</option><option>Ski Helmet</option></optgroup>'+
        '<optgroup label="SEASONAL"><option>Adult Seasonal Ski</option><option>Adult Seasonal Snowboard</option><option>Kids Seasonal Ski</option><option>Kids Seasonal Snowboard</option></optgroup>'+
      '</select></div>'+
      '<div class="form-row"><div class="form-group"><label class="form-label">Start Date</label><input class="form-input" id="new-start" type="date"/></div>'+
      '<div class="form-group" id="new-days-group"><label class="form-label">Days</label><select class="form-select" id="new-days"><option value="1">1 day</option><option value="3">2 for 3</option><option value="4">3 for 4</option><option value="5">4 for 5</option></select></div></div>'+
      '<div class="form-group"><label class="form-label">Phone</label><input class="form-input" id="new-phone" placeholder="(000) 000-0000"/></div>'+
    '</div>'+
    '<div class="modal-footer"><button class="btn-ghost" onclick="closeModal(\'modal-new\')">Cancel</button><button class="btn-primary" onclick="createRental()">Create &amp; Setup →</button></div>'+
    '</div></div>'+
  '<div class="modal-overlay" id="modal-status">'+
    '<div class="modal-sheet"><div class="modal-handle"></div><div class="modal-title" id="status-modal-title">Update Status</div>'+
    '<div class="modal-body"><div style="display:flex;flex-direction:column;gap:10px;" id="status-options"></div></div>'+
    '<div class="modal-footer"><button class="btn-ghost" onclick="closeModal(\'modal-status\')">Cancel</button></div></div></div>'+
  '<div class="modal-overlay" id="modal-waiver">'+
    '<div class="modal-sheet"><div class="modal-handle"></div><div class="modal-title">Sign Liability Waiver</div>'+
    '<div class="modal-body">'+
      '<div style="background:#f8f9fa;border-radius:8px;padding:12px;font-size:.78rem;color:#374151;line-height:1.6;max-height:180px;overflow-y:auto;margin-bottom:14px;">'+
        '<strong>RENTAL AGREEMENT AND RELEASE OF LIABILITY</strong><br>Rick\'s Pro Shop — Blue Mountain, Ontario<br><br>'+
        'I acknowledge that skiing and snowboarding involve inherent risks including falls, collisions, and equipment failure.<br><br>'+
        'I confirm equipment has been fitted to my satisfaction and I have been informed of my DIN binding release setting.<br><br>'+
        'I release Rick\'s Pro Shop from all claims arising from use of rental equipment.'+
      '</div>'+
      '<div id="waiver-minor-section" style="display:none;background:#fff3cd;border-radius:8px;padding:10px;margin-bottom:12px;font-size:.78rem;">'+
        '⚠️ <strong>Minor renter</strong> — guardian signature required.'+
        '<div class="form-group" style="margin-top:10px;margin-bottom:0;"><label class="form-label">Guardian Name</label><input class="form-input" id="waiver-guardian" placeholder="Parent / guardian full name"/></div>'+
      '</div>'+
      '<label style="display:flex;align-items:flex-start;gap:10px;font-size:.82rem;cursor:pointer;line-height:1.5;">'+
        '<input type="checkbox" id="waiver-confirm" style="margin-top:3px;width:16px;height:16px;flex-shrink:0;accent-color:#2f9e44;"/>'+
        '<span>I confirm the renter has read and agreed to the above.</span>'+
      '</label>'+
    '</div>'+
    '<div class="modal-footer"><button class="btn-ghost" onclick="closeModal(\'modal-waiver\')">Cancel</button><button class="btn-primary" style="background:#2f9e44;" onclick="confirmWaiver()">Confirm Signed</button></div>'+
    '</div></div>';
}

/* ═══════════════════════════════════════════════════
   VIEW ROUTING
═══════════════════════════════════════════════════ */
function showView(view){
  currentView=view;
  ["rentals","profile","setup","settings"].forEach(function(v){
    var el=document.getElementById("view-"+v);if(el)el.style.display=v===view?"flex":"none";
  });
  ["rentals","search","new","settings"].forEach(function(v){
    var b=document.getElementById("nav-"+v);if(b)b.classList.remove("active");
  });
  if(view==="rentals"||view==="profile"||view==="setup"){
    var b=document.getElementById("nav-rentals");if(b)b.classList.add("active");
    if(view==="rentals")renderRentalsView();
  }
  if(view==="settings"){var b=document.getElementById("nav-settings");if(b)b.classList.add("active");renderSettingsView();}
}
function focusSearch(){showView("rentals");setTimeout(function(){var s=document.getElementById("search-input");if(s)s.focus();},100);}

/* ═══════════════════════════════════════════════════
   RENTALS VIEW
═══════════════════════════════════════════════════ */
function renderRentalsView(){
  var c=document.getElementById("view-rentals");if(!c)return;
  var today=new Date(),todayStr=today.toLocaleDateString("en-CA",{month:"long",day:"numeric",year:"numeric"}),s=computeStats();
  c.innerHTML=
    '<div class="datebar"><div class="date-indicator"></div><span class="date-label">Today: '+todayStr+'</span>'+
    '<button class="filter-btn" onclick="setDateFilter(\'today\')">'+(filterDate==="today"?"Today ✓":"Today")+'</button>'+
'<button class="filter-btn" onclick="setDateFilter(\'tomorrow\')">'+(filterDate==="tomorrow"?"Tomorrow ✓":"Tomorrow")+'</button>'+
'<button class="filter-btn" onclick="setDateFilter(\'week\')">'+(filterDate==="week"?"This Week ✓":"This Week")+'</button>'+
'<button class="filter-btn" onclick="setDateFilter(\'all\')">'+(filterDate==="all"?"All Dates ✓":"All Dates")+'</button>'+
'<button class="filter-btn" onclick="setDateFilter(\'custom\')">'+(filterDate==="custom"?"Custom ✓":"Custom")+'</button>'+
    (filterDate==="custom"?
      '<span style="display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap;">'+
      '<input type="date" class="filter-btn" id="custom-date-start" aria-label="Start date" value="'+customDateStart+'" style="border-radius:8px;"/>'+
      '<span style="font-size:.78rem;color:#6b7280;">to</span>'+
      '<input type="date" class="filter-btn" id="custom-date-end" aria-label="End date" value="'+customDateEnd+'" style="border-radius:8px;"/>'+
      '<button class="filter-btn" onclick="applyCustomDateFilter()">Apply</button>'+
      '<button class="filter-btn" onclick="clearCustomDateFilter()">Clear</button>'+
      '</span>'
      :'')+
'<button class="filter-btn" onclick="toggleDateSort()">Pickup '+(dateSort==="asc"?"↑":"↓")+'</button>'+
'<button class="filter-btn" onclick="cycleFilter()">'+(filterStatus==="all"?"All ▾":filterStatus==="active"?"Active ▾":"Returned ▾")+'</button>'+
    '<button class="filter-btn" onclick="cycleSeasonalFilter()">'+(filterSeasonal==="all"?"All Types ▾":filterSeasonal==="seasonal"?"Seasonal ▾":"Regular ▾")+'</button>'+
    '<button class="new-btn" onclick="openNewRentalModal()"><svg viewBox="0 0 24 24"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>New</button></div>'+
    '<div class="stats-bar">'+
      '<div class="stat-cell"><div class="stat-n">'+s.out+'</div><div class="stat-l">Out</div></div>'+
      '<div class="stat-cell"><div class="stat-n">'+s.total+'</div><div class="stat-l">Total</div></div>'+
      '<div class="stat-cell"><div class="stat-n">'+s.setup+'</div><div class="stat-l">Setup</div></div>'+
      '<div class="stat-cell"><div class="stat-n'+(s.overdue>0?" red":"")+'">'+s.overdue+'</div><div class="stat-l">Overdue</div></div>'+
      '<div class="stat-cell"><div class="stat-n'+(s.returned>0?" green":"")+'">'+s.returned+'</div><div class="stat-l">Done</div></div>'+
    '</div>'+
    '<div class="search-wrap"><input class="search-box" id="search-input" placeholder="Search name, order #..." value="'+searchQuery+'" oninput="onSearch(this.value)"/></div>'+
    '<div class="rental-scroll" id="rental-list">'+renderRentalList()+'</div>';
}

function renderRentalList(){
  var filtered=getFilteredRentals();
  if(!filtered.length)return'<div class="empty-state"><div class="empty-state-icon">🎿</div><p>No rentals found.<br>Tap <strong>+ New</strong> to add a walk-in.</p></div>';
  var g={setup:filtered.filter(function(r){return r.status==="setup";}),overdue:filtered.filter(function(r){return r.status==="overdue";}),out:filtered.filter(function(r){return r.status==="out";}),returned:filtered.filter(function(r){return r.status==="returned";})};
  var html="";
  if(g.setup.length){html+='<div class="section-head">⚙ Needs Setup <span class="section-count">'+g.setup.length+'</span></div>';g.setup.forEach(function(r){html+=renderCard(r);});}
  var outAll=g.overdue.concat(g.out).sort(compareRentalPickup);
  if(outAll.length){html+='<div class="section-head">🎿 Out <span class="section-count">'+outAll.length+'</span></div>';outAll.forEach(function(r){html+=renderCard(r);});}
  if(g.returned.length){html+='<div class="section-head">✓ Returned <span class="section-count">'+g.returned.length+'</span></div>';g.returned.forEach(function(r){html+=renderCard(r);});}
  return html;
}

function renderCard(r){
  var sel=r.id===selectedId?" selected":"";
  var sb=r.status==="setup"?'<span class="badge badge-setup">Needs Setup</span>':
         r.status==="out"?'<span class="badge badge-out">Out</span>':
         r.status==="overdue"?'<span class="badge badge-overdue">OVERDUE</span>':
         '<span class="badge badge-returned">Returned</span>';
  var pb='<span class="badge badge-pickup"><svg viewBox="0 0 24 24"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>Pickup</span>';
  var qb=r.isSeasonal?'<span class="badge" style="background:#1864ab;color:#fff;">SEASONAL'+(r.ageGroup?" · "+r.ageGroup.toUpperCase():"")+'</span>':"";
  var db=r.isDelivery?'<span class="badge" style="background:#e8590c;color:#fff;">🚚 DELIVERY</span>':"";
  var xb=r.shopifyCancelledAt?'<span class="badge" style="background:#c92a2a;color:#fff;">CANCELLED</span>':"";
  var epb=r.extensionPaymentRequired?'<span class="badge" style="background:#c92a2a;color:#fff;">⚠ EXTENSION PAYMENT REQUIRED</span>':"";
  var wb=r.waiver?'<span class="badge badge-waiver"><svg viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>Waiver</span>':'<span class="badge badge-nowaiver"><svg viewBox="0 0 24 24"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/></svg>No Waiver</span>';
  var rb=r.isReturning?'<span class="badge badge-returning"><svg viewBox="0 0 24 24"><polyline points="9 14 4 9 9 4"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/></svg>Returning</span>':"";
  var mb=r.isMinor?'<span class="badge badge-minor">👤 Minor</span>':"";
  var ot=r.isShopify?'<span class="rcard-order shopify">🛍 '+r.order+'</span>':'<span class="rcard-order walkin">Walk-In</span>';
  var ct="";
  if(r.phone)ct+='<div class="rcard-info-row"><svg viewBox="0 0 24 24"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07A19.5 19.5 0 0 1 4.69 12 19.79 19.79 0 0 1 1.62 3.37 2 2 0 0 1 3.6 1h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L7.91 8.1a16 16 0 0 0 6 6l1.06-.95a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z"/></svg><a href="tel:'+r.phone+'">'+r.phone+'</a></div>';
  if(r.email)ct+='<div class="rcard-info-row"><svg viewBox="0 0 24 24"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg><a href="mailto:'+r.email+'">'+r.email+'</a></div>';
  if(r.isShopify&&r.order)ct+='<div class="rcard-info-row"><svg viewBox="0 0 24 24" fill="none" stroke="#1971c2" stroke-width="2"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><line x1="3" y1="6" x2="21" y2="6"/><path d="M16 10a4 4 0 0 1-8 0"/></svg><span class="shopify-link" onclick="showToast(\'Shopify '+r.order+'\',\'\')">Shopify '+r.order+'</span></div>';
  var pa=r.status==="returned"?'<button class="act-btn act-full" onclick="openProfile('+r.id+')">View Schedule</button>':
    '<button class="act-btn act-setup" onclick="openSetupWorkflow('+r.id+')"><svg viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>Setup</button>'+
    '<button class="act-btn act-date" onclick="openProfile('+r.id+')"><svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>Date</button>'+
    '<button class="act-btn act-return" onclick="markReturned('+r.id+')"><svg viewBox="0 0 24 24"><polyline points="9 14 4 9 9 4"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/></svg>Return</button>';
  var sa=r.status!=="returned"?
    '<div class="rcard-actions-2">'+
      '<button class="act-btn act-secondary" onclick="openWaiverModal('+r.id+')">'+(r.waiver?'📋 Waiver ✓':'📋 Sign Waiver')+'</button>'+
      '<button class="act-btn act-secondary" onclick="showToast(\'Renter added\',\'success\')">👤 Add Renter</button>'+
      '<button class="act-btn act-secondary" onclick="showToast(\'Incident logged\',\'success\')">⚠ Incident</button>'+
    '</div>':"";
  return'<div class="rcard'+sel+'" id="rcard-'+r.id+'" onclick="selectRental('+r.id+')">'+
    '<div class="rcard-top"><div><div class="rcard-name">'+r.name+'</div><div class="rcard-pkg">'+r.package+'</div></div>'+ot+'</div>'+
    '<div class="rcard-badges">'+xb+epb+qb+db+sb+pb+rb+wb+mb+'</div>'+
    '<div class="rcard-info"><div class="rcard-info-row"><svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>'+r.startDate+' → '+r.endDate+(r.isSeasonal?'':' · '+r.days+' day'+(r.days!==1?'s':''))+'</div>'+ct+'</div>'+
    '<div class="rcard-actions">'+pa+'</div>'+sa+'</div>';
}

/* ═══════════════════════════════════════════════════
   SETUP WORKFLOW — with live DIN calculation
═══════════════════════════════════════════════════ */
function openSetupWorkflow(id){
  selectedId=id;
  var r=rentals.find(function(x){return x.id===id;});if(!r)return;
  renderSetupView(r);showView("setup");
}

function renderSetupView(r){
  var c=document.getElementById("view-setup");if(!c)return;
  var isSnow=(r.rentalType||"").toLowerCase().includes("snowboard")||(r.package||"").toLowerCase().includes("snowboard");
  var din=calcDIN(r.weight,r.heightFt,r.heightIn,r.bsl,r.age,r.experience,r.skierType);
  var rec=recommendedLength(r.weight,r.heightFt,r.heightIn,r.experience,isSnow?"snowboard":"ski");
  var dinDisp=dinBadgeHTML(r.weight,r.heightFt,r.heightIn,r.bsl,r.age,r.experience,r.skierType);
  var eqHtml=r.equipment.map(function(e,i){
    var parts=e.split("—");var n=parts[0]?parts[0].trim():"";var d=parts[1]?parts[1].trim():"";
    return'<div class="equip-item"><div class="equip-item-icon">'+getEquipIcon(e)+'</div><div class="equip-item-body">'+
      '<input class="form-input equip-name-input" id="eq-n-'+i+'" value="'+n+'" placeholder="Equipment type"/>'+
      '<input class="form-input equip-detail-input" id="eq-d-'+i+'" value="'+d+'" placeholder="Size / barcode"/>'+
    '</div><button class="equip-remove-btn" onclick="removeEquipRow('+i+')" title="Remove">×</button></div>';
  }).join("");
  c.innerHTML=
    '<div class="setup-header">'+
      '<button class="detail-back" onclick="showView(\'rentals\')"><svg viewBox="0 0 24 24"><polyline points="15 18 9 12 15 6"/></svg></button>'+
      '<div style="flex:1"><div class="detail-title">Equipment Setup</div><span class="detail-sub">'+r.name+' · '+r.package+' · '+(r.order?("Order "+r.order):"Walk-In")+(r.rentalType?" · "+r.rentalType:"")+'</span></div>'+
      '<span class="setup-status-badge">'+r.status+'</span>'+
    '</div>'+
    '<div class="setup-body">'+
      '<div class="setup-section">'+
        '<div class="setup-section-title">📏 Renter Measurements</div>'+
        '<div class="setup-form-grid">'+
          '<div class="form-group"><label class="form-label">Height</label><div style="display:flex;gap:6px;">'+
            '<input class="form-input" id="su-hft" type="number" placeholder="ft" min="3" max="7" value="'+(r.heightFt||"")+'" style="width:68px;flex-shrink:0;" oninput="liveCalc()"/>'+
            '<input class="form-input" id="su-hin" type="number" placeholder="in" min="0" max="11" value="'+(r.heightIn||"")+'" style="width:68px;flex-shrink:0;" oninput="liveCalc()"/>'+
          '</div></div>'+
          '<div class="form-group"><label class="form-label">Weight (lbs)</label><input class="form-input" id="su-wt" type="number" placeholder="lbs" value="'+(r.weight||"")+'" oninput="liveCalc()"/></div>'+
          '<div class="form-group"><label class="form-label">Age</label><input class="form-input" id="su-age" type="number" placeholder="age" value="'+(r.age||"")+'" oninput="liveCalc()"/></div>'+
          '<div class="form-group"><label class="form-label">Shoe Size (US)</label><input class="form-input" id="su-shoe" type="number" placeholder="e.g. 9" step="0.5" value="'+(r.shoe||"")+'"/></div>'+
          '<div class="form-group"><label class="form-label">BSL (mm)</label><input class="form-input" id="su-bsl" type="number" placeholder="e.g. 310" value="'+(r.bsl||"")+'" oninput="liveCalc()"/></div>'+
          '<div class="form-group"><label class="form-label">Skier Type</label>'+
            '<select class="form-select" id="su-type" onchange="liveCalc()">'+
              ['Type I (Beginner/Cautious)','Type II (Intermediate)','Type III (Advanced/Aggressive)'].map(function(x){return'<option'+(x===r.skierType?' selected':'')+'>'+x+'</option>';}).join('')+
            '</select>'+
          '</div>'+
          '<div class="form-group"><label class="form-label">Rental Type</label>'+
            '<select class="form-select" id="su-rt" onchange="liveCalc()">'+
              '<option'+(isSnow?'':' selected')+'>Ski</option><option'+(isSnow?' selected':'')+'>Snowboard</option>'+
            '</select>'+
          '</div>'+
        '</div>'+
      '</div>'+
      '<div class="setup-section setup-din-section">'+
        '<div class="setup-section-title">⚡ DIN Setting (ISO 11088 reference chart)</div>'+
        '<div class="din-result-row">'+
          '<div><div style="font-size:.75rem;color:#6b7280;margin-bottom:4px;">Calculated DIN</div><div id="din-disp" style="font-size:1.5rem;font-weight:800;">'+dinDisp+'</div></div>'+
          '<div id="rec-disp" style="text-align:right;"><div style="font-size:.75rem;color:#6b7280;margin-bottom:4px;">Recommended Length</div><div style="font-weight:700;color:#374151;">'+(rec||'—')+'</div></div>'+
        '</div>'+
      '</div>'+
      '<div class="setup-section">'+
        '<div class="setup-section-title">🎿 Equipment Assignment</div>'+
        '<div id="equip-list">'+eqHtml+'</div>'+
        '<button class="add-equip-btn" onclick="addEquipRow()">+ Add Equipment</button>'+
      '</div>'+
      '<div class="setup-actions">'+
        '<button class="btn-primary setup-save-btn" onclick="saveSetup('+r.id+')" style="background:#2f9e44;">✓ Save &amp; Mark Out</button>'+
        '<button class="btn-primary setup-save-btn" onclick="saveSetupOnly('+r.id+')" style="background:#1971c2;">Save — Keep in Setup</button>'+
        '<button class="btn-ghost setup-save-btn" onclick="showView(\'rentals\')">Cancel</button>'+
      '</div>'+
    '</div>';
}

function getEquipIcon(n){
  var s=(n||"").toLowerCase();
  if(s.includes("snowboard")&&!s.includes("boot"))return"🏂";
  if((s.includes("ski")&&!s.includes("boot")&&!s.includes("pole")&&!s.includes("helmet")))return"🎿";
  if(s.includes("boot"))return"👢";if(s.includes("helmet"))return"⛑️";if(s.includes("pole"))return"🪄";
  return"📦";
}

function liveCalc(){
  var w=parseFloat(document.getElementById("su-wt")&&document.getElementById("su-wt").value||0);
  var hft=parseInt(document.getElementById("su-hft")&&document.getElementById("su-hft").value||0);
  var hin=parseInt(document.getElementById("su-hin")&&document.getElementById("su-hin").value||0);
  var bsl=parseFloat(document.getElementById("su-bsl")&&document.getElementById("su-bsl").value||0);
  var age=parseInt(document.getElementById("su-age")&&document.getElementById("su-age").value||0);
  var skt=(document.getElementById("su-type")&&document.getElementById("su-type").value)||"Type II (Intermediate)";
  var exp=experienceFromSkierType(skt);
  var rt=(document.getElementById("su-rt")&&document.getElementById("su-rt").value)||"Ski";
  var isSnow=rt.toLowerCase().includes("snowboard");
  var dinEl=document.getElementById("din-disp"),recEl=document.getElementById("rec-disp");
  if(isSnow){
    if(dinEl)dinEl.innerHTML='<span style="color:#9ca3af;font-size:.9rem">Not applicable for snowboard</span>';
  } else {
    var din=calcDIN(w,hft,hin,bsl,age,exp,skt);
    if(dinEl)dinEl.innerHTML=dinBadgeHTML(w,hft,hin,bsl,age,exp,skt);
  }
  if(recEl){
    var rec=recommendedLength(w,hft,hin,exp,isSnow?"snowboard":"ski");
    recEl.innerHTML='<div style="font-size:.75rem;color:#6b7280;margin-bottom:4px;">Recommended Length</div><div style="font-weight:700;color:#374151;">'+(rec||"—")+'</div>';
  }
}

function addEquipRow(){
  var list=document.getElementById("equip-list");if(!list)return;
  var i=list.querySelectorAll(".equip-item").length;
  var div=document.createElement("div");div.className="equip-item";
  div.innerHTML='<div class="equip-item-icon">📦</div><div class="equip-item-body">'+
    '<input class="form-input equip-name-input" id="eq-n-'+i+'" placeholder="Equipment type"/>'+
    '<input class="form-input equip-detail-input" id="eq-d-'+i+'" placeholder="Size / barcode"/>'+
  '</div><button class="equip-remove-btn" onclick="this.closest(\'.equip-item\').remove()" title="Remove">×</button>';
  list.appendChild(div);
}
function removeEquipRow(i){
  var items=document.querySelectorAll("#equip-list .equip-item");
  if(items.length<=1){showToast("At least one item required","error");return;}
  if(items[i])items[i].remove();
}
function collectEquip(){
  var eq=[];
  document.querySelectorAll("#equip-list .equip-item").forEach(function(item){
    var n=(item.querySelector(".equip-name-input")||{}).value||"";
    var d=(item.querySelector(".equip-detail-input")||{}).value||"";
    if(n.trim())eq.push(n.trim()+(d.trim()?" — "+d.trim():""));
  });
  return eq;
}
function applySetup(r){
  r.weight=parseFloat((document.getElementById("su-wt")||{}).value)||r.weight;
  r.heightFt=parseInt((document.getElementById("su-hft")||{}).value)||r.heightFt;
  r.heightIn=parseInt((document.getElementById("su-hin")||{}).value)>=0?parseInt(document.getElementById("su-hin").value):r.heightIn;
  r.bsl=parseFloat((document.getElementById("su-bsl")||{}).value)||r.bsl;
  r.age=parseInt((document.getElementById("su-age")||{}).value)||r.age;
  r.shoe=parseFloat((document.getElementById("su-shoe")||{}).value)||r.shoe;
  r.skierType=(document.getElementById("su-type")||{}).value||r.skierType;
  r.experience=experienceFromSkierType(r.skierType);
  var oldType=r.rentalType||((r.package||"").toLowerCase().includes("snowboard")?"Snowboard":"Ski");
  var oldPackage=r.package||"";
  var newType=(document.getElementById("su-rt")||{}).value||oldType;
  var isSnow=newType.toLowerCase().includes("snowboard");
  if(oldType!==newType){
    var oldDefaults=getDefaultEquipment(oldPackage);
    var currentDefaults=Array.isArray(r.equipment)?r.equipment:[];
    var equipmentUntouched=oldDefaults.length===currentDefaults.length&&oldDefaults.every(function(x,i){return x===currentDefaults[i];});
    if(equipmentUntouched){
      var newPackage=oldPackage.replace(/snowboard|ski/ig,isSnow?"Snowboard":"Ski");
      r.equipment=getDefaultEquipment(newPackage);
    }
    r.package=oldPackage.replace(/snowboard|ski/ig,isSnow?"Snowboard":"Ski");
  }
  r.rentalType=newType;
  r.din=isSnow?null:calcDIN(r.weight,r.heightFt,r.heightIn,r.bsl,r.age,r.experience,r.skierType);
  var eq=collectEquip();if(eq.length)r.equipment=eq;
}
function saveSetup(id){
  var r=rentals.find(function(x){return x.id===id;});if(!r)return;
  if(!r.waiver){showToast("Signed waiver required before releasing equipment","error");openWaiverModal(id);return;}
  applySetup(r);r.status="out";persistRental(r);
  showToast(r.name+" — setup saved, rental Out ✓","success");showView("rentals");
}
function saveSetupOnly(id){
  var r=rentals.find(function(x){return x.id===id;});if(!r)return;
  applySetup(r);persistRental(r);showToast("Setup saved — rental stays in Setup","success");showView("rentals");
}

/* ═══════════════════════════════════════════════════
   PROFILE VIEW
═══════════════════════════════════════════════════ */
function openProfile(id){
  selectedId=id;var r=rentals.find(function(x){return x.id===id;});if(!r)return;
  var c=document.getElementById("view-profile");if(!c)return;
  var dh=r.din?'<span class="din-badge'+(r.din>=5?" warn":"")+'">'+r.din+'</span>':'<span style="color:#9ca3af;font-style:italic">N/A</span>';
  var hd=r.heightFt?r.heightFt+"'"+(r.heightIn||0)+'"':"—";
  c.innerHTML=
    '<div class="detail-header"><button class="detail-back" onclick="showView(\'rentals\')"><svg viewBox="0 0 24 24"><polyline points="15 18 9 12 15 6"/></svg></button>'+
    '<div style="flex:1"><div class="detail-title">'+r.name+'</div><span class="detail-sub">'+r.package+' · '+(r.order||"Walk-In")+'</span></div>'+
    '<button class="topbar-btn" onclick="openStatusModal('+r.id+')"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/></svg></button></div>'+
    '<div class="detail-body">'+
      '<div class="detail-section"><div class="detail-section-title">Rental Info</div>'+
        row("Status",r.status.charAt(0).toUpperCase()+r.status.slice(1))+row("Dates",r.startDate+" → "+r.endDate)+
        (r.isSeasonal?row("Type",'<span style="color:#1864ab;font-weight:600;">SEASONAL'+(r.ageGroup?" ("+r.ageGroup+")":"")+'</span>'):row("Duration",r.days+" day"+(r.days!==1?"s":"")))+
        row("Pickup","Anytime 8:00am–9:30pm")+
        (r.isDelivery?row("Delivery Address",r.deliveryAddress||'<span style="color:#e03131;">Not captured — check Shopify order directly</span>'):"")+
        (r.shopifyCancelledAt?row("Shopify order",'<span style="color:#c92a2a;font-weight:600;">'+esc(r.shopifyCancelNote||"Cancelled")+(r.status==="out"?" — gear is still out, confirm it comes back":"")+'</span>'):"")+
        row("Waiver",'<span style="color:'+(r.waiver?"#2f9e44":"#e03131")+'">'+(r.waiver?"✓ Signed":"Not signed")+'</span>'+(r.waiverIntakeId?' · <a href="#" onclick="viewWaiver('+r.waiverIntakeId+');return false;">View signed copy</a>':''))+
        (r.extensionPaymentRequired?row("Extension Payment",'<span style="color:#c92a2a;font-weight:700;">PAYMENT REQUIRED</span>'+(r.extensionPaymentNote?' · '+esc(r.extensionPaymentNote):'')):(r.extensionPaymentPaidAt?row("Extension Payment",'<span style="color:#2f9e44;font-weight:700;">Paid</span>'):""))+
        (r.isMinor?row("Guardian",r.notes||"Not recorded"):"")+
      '</div>'+
      '<div class="detail-section"><div class="detail-section-title">Measurements</div>'+
        row("Weight",r.weight?r.weight+" lbs":"—")+row("Height",hd)+row("Shoe",r.shoe?"US "+r.shoe:"—")+row("BSL",r.bsl?r.bsl+" mm":"—")+
        row("Experience",r.experience||"—")+row("Skier Type",r.skierType||"—")+row("DIN Setting",dh)+
      '</div>'+
      '<div class="detail-section"><div class="detail-section-title">Equipment</div>'+
        r.equipment.map(function(e){return'<div class="detail-row"><span class="detail-row-label" style="flex:1">'+e+'</span><span style="color:#2f9e44;font-size:.8rem">✓</span></div>';}).join('')+
      '</div>'+
      '<div style="padding:12px;display:flex;flex-direction:column;gap:8px;">'+
        (r.status!=="returned"?
          '<button class="btn-primary" onclick="openSetupWorkflow('+r.id+')" style="background:#1971c2;">⚙ Setup Equipment</button>'+
          (r.status==="out"&&!r.isSeasonal?'<button class="btn-primary" onclick="extendRental('+r.id+')" style="background:#e8590c;">📞 Record Phone Extension</button>':"")+
          (r.extensionPaymentRequired?'<button class="btn-primary" onclick="markExtensionPaid('+r.id+')" style="background:#2f9e44;">✓ Mark Extension Paid</button>':"")+
          '<button class="btn-primary" onclick="markSetupDone('+r.id+')" style="background:#2f9e44;">✓ Mark Out</button>'+
          '<button class="btn-primary" onclick="openWaiverModal('+r.id+')" style="background:'+(r.waiver?"#9ca3af":"#6b7280")+'">'+(r.waiver?"✓ Waiver Signed":"📋 Sign Waiver")+'</button>'+
          '<button class="btn-primary" onclick="markReturned('+r.id+')" style="background:#6b7280;">↩ Mark Returned</button>':
          '<div style="text-align:center;padding:16px;color:#2f9e44;font-weight:700;">✓ Rental Complete</div>'
        )+
      '</div>'+
    '</div>';
  showView("profile");
}
function row(l,v){return'<div class="detail-row"><span class="detail-row-label">'+l+'</span><span class="detail-row-val">'+v+'</span></div>';}

/* ═══════════════════════════════════════════════════
   SETTINGS VIEW
═══════════════════════════════════════════════════ */
function renderSettingsView(){
  var c=document.getElementById("view-settings");if(!c)return;
  c.innerHTML='<div class="detail-header"><div class="topbar-logo">RPS</div><div style="flex:1;margin-left:8px;"><div class="detail-title">Settings</div><span class="detail-sub">Rick\'s Pro Shop · Blue Mountain</span></div></div>'+
  '<div class="settings-body">'+
    '<div class="settings-section">'+
      '<div class="settings-row"><span class="settings-row-label">Staff PIN</span><span class="settings-row-val">Protected</span></div>'+
      '<div class="settings-row" onclick="syncShopify()"><span class="settings-row-label">Shopify Sync</span><span class="settings-row-val">Last 60 days ›</span></div>'+
      '<div class="settings-row" onclick="syncShopify(365)"><span class="settings-row-label">Import older orders</span><span class="settings-row-val">Last 12 months ›</span></div>'+
      '<div class="settings-row" onclick="openIntakeQR()"><span class="settings-row-label">Customer intake page (QR)</span><span class="settings-row-val">Show ›</span></div>'+
      '<div class="settings-row" onclick="showToast(\'Export coming soon\',\'\')"><span class="settings-row-label">Backup Database</span><span class="settings-row-val">Download ›</span></div>'+
    '</div>'+
    '<div class="settings-section">'+
      '<div class="settings-row"><span class="settings-row-label">Pickup Window</span><span class="settings-row-val">8:00am – 9:30pm</span></div>'+
      '<div class="settings-row"><span class="settings-row-label">Location</span><span class="settings-row-val">Blue Mountain, ON</span></div>'+
      '<div class="settings-row"><span class="settings-row-label">DIN Standard</span><span class="settings-row-val">LOOK 2024/25 chart</span></div>'+
      '<div class="settings-row"><span class="settings-row-label">Version</span><span class="settings-row-val">v2.2 · Live</span></div>'+
    '</div>'+
    '<p style="text-align:center;font-size:.72rem;color:#9ca3af;padding:16px;">Rentals are stored in Supabase. Tap Shopify Sync to pull in new orders.</p>'+
  '</div>';
}

/* Phone-in extensions are deliberately flagged unpaid until staff confirms payment. */
function applyRentalExtension(id,newEndISO){
  var r=rentals.find(function(x){return x.id===id;});if(!r)return false;
  if(r.isSeasonal){showToast("Seasonal rentals do not use return-date extensions","error");return false;}
  if(!/^\d{4}-\d{2}-\d{2}$/.test(String(newEndISO||""))){showToast("Enter the new return date as YYYY-MM-DD","error");return false;}
  var next=new Date(newEndISO+"T00:00:00");
  if(isNaN(next.getTime())||next.toISOString().slice(0,10)!==newEndISO){showToast("That return date is invalid","error");return false;}
  if(r.endISO&&newEndISO<=r.endISO){showToast("New return date must be after the current return date","error");return false;}
  r.endISO=newEndISO;
  r.endDate=next.toLocaleDateString("en-CA",{month:"short",day:"numeric"});
  if(r.startISO){var start=new Date(r.startISO+"T00:00:00");r.days=Math.max(1,Math.round((next-start)/86400000));}
  r.extensionPaymentRequired=true;
  r.extensionPaymentPaidAt=null;
  r.extensionPaymentNote="Phone extension — payment outstanding";
  persistRental(r);
  showToast("Return date extended — PAYMENT REQUIRED","error");
  renderRentalsView();
  if(currentView==="profile")openProfile(id);
  return true;
}
function extendRental(id){
  var r=rentals.find(function(x){return x.id===id;});if(!r)return;
  var proposed=typeof prompt==="function"?prompt("Enter the new return date (YYYY-MM-DD):",r.endISO||""):"";
  if(proposed===null||proposed==="")return;
  applyRentalExtension(id,String(proposed).trim());
}
function recordExtensionPayment(id){
  var r=rentals.find(function(x){return x.id===id;});if(!r||!r.extensionPaymentRequired)return false;
  r.extensionPaymentRequired=false;
  r.extensionPaymentPaidAt=new Date().toISOString();
  r.extensionPaymentNote="Paid";
  persistRental(r);
  showToast("Extension payment recorded ✓","success");
  renderRentalsView();
  if(currentView==="profile")openProfile(id);
  return true;
}
function markExtensionPaid(id){
  if(typeof confirm==="function"&&!confirm("Confirm payment has been received for this rental extension?"))return;
  recordExtensionPayment(id);
}

/* ═══════════════════════════════════════════════════
   RENTAL ACTIONS
═══════════════════════════════════════════════════ */
function selectRental(id){selectedId=id;var l=document.getElementById("rental-list");if(l)l.innerHTML=renderRentalList();}
function markSetupDone(id){var r=rentals.find(function(x){return x.id===id;});if(!r)return;if(!r.waiver){showToast("Signed waiver required before releasing equipment","error");openWaiverModal(id);return;}r.status="out";persistRental(r);showToast("Rental marked Out ✓","success");showView("rentals");}
function markReturned(id){
  var r=rentals.find(function(x){return x.id===id;});if(!r)return;
  if(r.status==="returned"){showToast("Already returned","");return;}
  r.status="returned";r.isOverdue=false;persistRental(r);showToast(r.name+" — returned ✓","success");
  selectedId=null;renderRentalsView();showView("rentals");
}
function openStatusModal(id){
  var r=rentals.find(function(x){return x.id===id;});if(!r)return;
  var t=document.getElementById("status-modal-title"),o=document.getElementById("status-options");if(!t||!o)return;
  t.textContent="Update: "+r.name;
  o.innerHTML='<button class="btn-primary" style="background:#f59f00;" onclick="setStatus('+id+',\'setup\')">⚙ Needs Setup</button>'+
    '<button class="btn-primary" style="background:#3b5bdb;" onclick="setStatus('+id+',\'out\')">🎿 Mark Out</button>'+
    '<button class="btn-primary" style="background:#c92a2a;" onclick="setStatus('+id+',\'overdue\')">🔴 Mark Overdue</button>'+
    '<button class="btn-primary" style="background:#2f9e44;" onclick="setStatus('+id+',\'returned\')">✓ Mark Returned</button>';
  openModal("modal-status");
}
function setStatus(id,status){
  var r=rentals.find(function(x){return x.id===id;});if(!r)return;
  if(status==="out"&&!r.waiver){showToast("Signed waiver required before releasing equipment","error");closeModal("modal-status");openWaiverModal(id);return;}
  r.status=status;r.isOverdue=status==="overdue";persistRental(r);
  closeModal("modal-status");showToast("Status → "+status,"success");
  if(currentView==="profile")openProfile(id);else renderRentalsView();
}

/* ═══════════════════════════════════════════════════
   NEW RENTAL
═══════════════════════════════════════════════════ */
function openNewRentalModal(){pendingIntakeId=null;openModal("modal-new");}
function createRental(){
  var fn=(document.getElementById("new-fn")||{}).value||"";
  var ln=(document.getElementById("new-ln")||{}).value||"";
  var pkg=(document.getElementById("new-pkg")||{}).value||"Adult Ski Package";
  var phone=(document.getElementById("new-phone")||{}).value||"";
  var si=(document.getElementById("new-start")||{}).value||"";
  var dv=parseInt((document.getElementById("new-days")||{}).value||1);
  var name=(fn+" "+ln).trim()||"New Renter";
  var ss="Today",se="Tomorrow";
  if(si){var s=new Date(si+"T00:00:00"),e=new Date(s);e.setDate(e.getDate()+dv);
    ss=s.toLocaleDateString("en-CA",{month:"short",day:"numeric"});
    se=e.toLocaleDateString("en-CA",{month:"short",day:"numeric"});}
  var isSnow=pkg.toLowerCase().includes("snowboard");
  var seasonal=pkg.toLowerCase().includes("seasonal");
  // The operational list filters on startISO/endISO, so a walk-in saved without them
  // vanishes on the next refresh. Seasonal rentals deliberately have no end date.
  var isoOf=function(d){return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");};
  var sISO=si||todayISO(),eISO=null;
  if(!seasonal){var ed=new Date(sISO+"T00:00:00");ed.setDate(ed.getDate()+dv);eISO=isoOf(ed);}
  var nr={id:Date.now(),name:name,firstName:fn,lastName:ln,package:pkg,status:"setup",order:null,isShopify:false,startDate:ss,endDate:seasonal?"End of Season":se,startISO:sISO,endISO:eISO,days:seasonal?null:dv,isSeasonal:seasonal,ageGroup:seasonal?(pkg.toLowerCase().includes("kids")?"kids":"adult"):null,phone:phone,email:"",waiver:false,isMinor:false,isReturning:false,isOverdue:false,din:null,weight:null,heightFt:null,heightIn:null,shoe:null,bsl:null,age:null,experience:"Beginner",skierType:"Type I (Beginner/Cautious)",rentalType:isSnow?"Snowboard":"Ski",equipment:getDefaultEquipment(pkg),notes:seasonal?"Seasonal rental — customer keeps equipment for the season, no short-term return date.":""};
  var pendingIt=pendingIntakeId?intakeItems.find(function(x){return x.id===pendingIntakeId;}):null;
  if(pendingIt){mergeIntake(nr,pendingIt);}
  rentals.unshift(nr);
  if(pendingIt){markIntakeHandled(pendingIt.id);pendingIntakeId=null;}
  sb.from("rentals").insert(clientToRow(nr))
    .then(function(res){if(res.error)console.error("create rental failed:",res.error.message);})
    .catch(function(){});
  closeModal("modal-new");
  ["new-fn","new-ln","new-phone"].forEach(function(i){var el=document.getElementById(i);if(el)el.value="";});
  showToast(name+" — created","success");
  openSetupWorkflow(nr.id);
}
function onPkgChange(v){var g=document.getElementById("new-days-group");if(g)g.style.display=String(v).toLowerCase().indexOf("seasonal")>-1?"none":"";}
function getDefaultEquipment(pkg){
  if(String(pkg).toLowerCase().indexOf("seasonal")>-1){
    var sp=String(pkg).toLowerCase(),sk=sp.indexOf("kids")>-1?"Kids":"Adult";
    return sp.indexOf("snowboard")>-1?[sk+" Snowboard + Bindings",sk+" Snowboard Boots"]:[sk+" Ski Pair",sk+" Ski Boots",sk+" Poles"];
  }
  var p=pkg.toLowerCase();
  if(p.includes("adult ski")||p.includes("high perf")||p.includes("performance ski"))return["Adult Ski Pair","Adult Ski Boots","Adult Helmet","Adult Poles"];
  if(p.includes("youth ski")||p.includes("junior ski")||p.includes("kids ski"))return["Youth Ski Pair","Youth Ski Boots","Youth Helmet","Youth Poles"];
  if(p.includes("snowboard"))return["Snowboard + Bindings","Snowboard Boots","Helmet"];
  if(p.includes("poles"))return["Adult Ski Poles"];if(p.includes("helmet"))return["Adult Ski Helmet"];
  if(p.includes("boot"))return["Snowboard Boots"];
  return["Adult Ski Pair","Adult Ski Boots","Adult Helmet","Adult Poles"];
}

/* ═══════════════════════════════════════════════════
   WAIVER
═══════════════════════════════════════════════════ */
function openWaiverModal(id){
  var r=rentals.find(function(x){return x.id===id;});if(!r)return;
  if(r.waiver){showToast("Waiver already signed","");return;}
  selectedId=id;
  var ms=document.getElementById("waiver-minor-section");if(ms)ms.style.display=r.isMinor?"block":"none";
  var cb=document.getElementById("waiver-confirm");if(cb)cb.checked=false;
  openModal("modal-waiver");
}
function confirmWaiver(){
  var cb=document.getElementById("waiver-confirm");
  if(!cb||!cb.checked){showToast("Please confirm the customer has agreed","error");return;}
  var r=rentals.find(function(x){return x.id===selectedId;});
  if(r){
    if(r.isMinor){var g=(document.getElementById("waiver-guardian")||{}).value||"";if(!g.trim()){showToast("Guardian name required","error");return;}r.notes="Guardian: "+g;}
    r.waiver=true;persistRental(r);
  }
  closeModal("modal-waiver");showToast("Waiver confirmed ✓","success");
  if(currentView==="profile"&&r)openProfile(r.id);else renderRentalsView();
}

/* ═══════════════════════════════════════════════════
   SEARCH & FILTER
═══════════════════════════════════════════════════ */
function onSearch(v){searchQuery=v.toLowerCase();var l=document.getElementById("rental-list");if(l)l.innerHTML=renderRentalList();}
function cycleFilter(){var c={all:"active",active:"returned",returned:"all"};filterStatus=c[filterStatus]||"all";renderRentalsView();}
function cycleSeasonalFilter(){var c={all:"seasonal",seasonal:"regular",regular:"all"};filterSeasonal=c[filterSeasonal]||"all";renderRentalsView();}
function getFilteredRentals(){
  var today=todayISO();
  var r=rentals.filter(function(x){return x.status==="returned"||isOperational(x,today);});

  if(searchQuery)r=r.filter(function(x){
    return (x.name||"").toLowerCase().includes(searchQuery)||
      (x.order||"").toLowerCase().includes(searchQuery)||
      (x.package||"").toLowerCase().includes(searchQuery);
  });

  if(filterStatus==="active")r=r.filter(function(x){return x.status!=="returned";});
  else if(filterStatus==="returned")r=r.filter(function(x){return x.status==="returned";});

  if(filterSeasonal==="seasonal")r=r.filter(function(x){return x.isSeasonal;});
  else if(filterSeasonal==="regular")r=r.filter(function(x){return !x.isSeasonal;});

  var d=new Date();
  var tomorrow=new Date(d);
  tomorrow.setDate(tomorrow.getDate()+1);
  var toISO=function(x){
    return x.getFullYear()+"-"+String(x.getMonth()+1).padStart(2,"0")+"-"+String(x.getDate()).padStart(2,"0");
  };

  if(filterDate==="today"){
    r=r.filter(function(x){return x.startISO===today;});
  }else if(filterDate==="tomorrow"){
    r=r.filter(function(x){return x.startISO===toISO(tomorrow);});
  }else if(filterDate==="week"){
    var monday=new Date(d);
    monday.setDate(monday.getDate()-((monday.getDay()+6)%7));
    var sunday=new Date(monday);
    sunday.setDate(sunday.getDate()+6);
    var start=toISO(monday),end=toISO(sunday);
    r=r.filter(function(x){return x.startISO&&x.startISO>=start&&x.startISO<=end;});
  }else if(filterDate==="custom"&&customDateStart&&customDateEnd){
    r=r.filter(function(x){
      return x.startISO&&x.startISO>=customDateStart&&x.startISO<=customDateEnd;
    });
  }

  r.sort(compareRentalPickup);
  return r;
}
function setDateFilter(value){filterDate=value;renderRentalsView();}
function applyCustomDateFilter(){
  var start=document.getElementById("custom-date-start");
  var end=document.getElementById("custom-date-end");
  var startValue=start?start.value:"";
  var endValue=end?end.value:"";
  if(!startValue||!endValue){
    alert("Please choose both a start date and an end date.");
    return;
  }
  if(startValue>endValue){
    alert("The start date must be on or before the end date.");
    return;
  }
  customDateStart=startValue;
  customDateEnd=endValue;
  filterDate="custom";
  renderRentalsView();
}
function clearCustomDateFilter(){
  customDateStart="";
  customDateEnd="";
  filterDate="all";
  renderRentalsView();
}
function toggleDateSort(){dateSort=dateSort==="asc"?"desc":"asc";renderRentalsView();}
function compareRentalPickup(a,b){
  if(!a.startISO&&!b.startISO)return 0;
  if(!a.startISO)return 1;
  if(!b.startISO)return -1;
  var result=a.startISO.localeCompare(b.startISO);
  return dateSort==="asc"?result:-result;
}
function todayISO(){var d=new Date();return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");}
function isOperational(r,today){
  // Seasonal rentals have no end date by design (customer keeps the
  // equipment all season) — endISO is deliberately null for these, not
  // missing data. Without this exception, a seasonal rental would sync
  // correctly but then silently disappear from the operational view,
  // since the check below requires a real endISO for everything else.
  if(r.shopifyCancelledAt&&r.status==="setup")return false; // cancelled/refunded before any gear went out
  if(r.isSeasonal)return r.status!=="returned";
  // A rental is operational (visible in the active queue) only when it has
  // valid ISO dates AND has not already ended. Missing end date = NOT operational.
  if(!r.startISO||!r.endISO)return false;
  return r.endISO>=today;  // includes today and future
}
function computeStats(){
  var today=todayISO();
  var operational=rentals.filter(function(r){return r.status==="returned"||isOperational(r,today);});
  return{
    total:operational.length,
    out:operational.filter(function(r){return r.status==="out"||r.status==="overdue";}).length,
    setup:operational.filter(function(r){return r.status==="setup"&&isOperational(r,today);}).length,
    overdue:operational.filter(function(r){return r.status==="overdue";}).length,
    returned:operational.filter(function(r){return r.status==="returned";}).length
  };
}

/* ═══════════════════════════════════════════════════
   MODALS & EVENTS
═══════════════════════════════════════════════════ */
function openModal(id){var el=document.getElementById(id);if(el)el.classList.add("open");}
function closeModal(id){var el=document.getElementById(id);if(el)el.classList.remove("open");}
function bindGlobalEvents(){
  document.addEventListener("click",function(e){
    ["modal-new","modal-status","modal-waiver"].forEach(function(id){var el=document.getElementById(id);if(el&&e.target===el)closeModal(id);});
  });
}

/* ═══════════════════════════════════════════════════
   TOAST
═══════════════════════════════════════════════════ */
var toastTimer=null;
function showToast(msg,type){
  var el=document.getElementById("toast");if(!el)return;
  el.textContent=msg;el.className="toast show"+(type?" "+type:"");
  if(toastTimer)clearTimeout(toastTimer);
  toastTimer=setTimeout(function(){el.classList.remove("show");},2600);
}


/* ═══════════════════════════════════════════════════
   CUSTOMER INTAKE (QR page → staff inbox)
   Customers submit on the separate public /intake page,
   which has no database access. Everything they typed is
   untrusted text — it is HTML-escaped before display.
═══════════════════════════════════════════════════ */
function esc(s){return String(s==null?"":s).replace(/[&<>"']/g,function(ch){return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch];});}
// The signature image column is deliberately NOT listed — it's only fetched on demand in viewWaiver().
var INTAKE_COLS="id,created_at,status,first_name,last_name,phone,email,order_number,rental_kind,age_group,is_seasonal,age,height_ft,height_in,weight,shoe_size,ability,stance,notes,waiver_signed_name,waiver_signer_role,waiver_signed_at";
async function loadIntake(){
  try{
    var res=await sb.from("customer_intake").select(INTAKE_COLS).eq("status","new").order("id",{ascending:false}).limit(100);
    if(!res.error)intakeItems=res.data||[];
  }catch(e){}
  renderIntakeBadge();
}
function renderIntakeBadge(){
  var n=intakeItems.length,b=document.getElementById("intake-badge"),k=document.getElementById("intake-count");
  if(k)k.textContent=n;if(b)b.classList.toggle("has-new",n>0);
}
function openIntakeInbox(){renderIntakeList();openModal("modal-intake");loadIntake().then(renderIntakeList);}
function normOrder(s){return String(s||"").replace(/^#/,"").trim();}
function matchRentalForIntake(it){
  if(!it.order_number)return null;var n=normOrder(it.order_number);
  return rentals.find(function(r){return r.status!=="returned"&&normOrder(r.order)===n;})||null;
}
function intakePackage(it){
  var kind=it.rental_kind==="snowboard"?"Snowboard":"Ski",kids=it.age_group==="kids";
  if(it.is_seasonal)return (kids?"Kids":"Adult")+" Seasonal "+kind;
  if(kids)return kind==="Ski"?"Kids Ski Package":"Youth Snowboard Package";
  return "Adult "+kind+" Package";
}
function abilityToSkierTypeClient(a){return a==="Advanced"?"Type III (Advanced/Aggressive)":a==="Intermediate"?"Type II (Intermediate)":"Type I (Beginner/Cautious)";}
function mergeIntake(nr,it){
  nr.firstName=it.first_name;nr.lastName=it.last_name;nr.name=(it.first_name+" "+it.last_name).trim();
  if(!nr.phone&&it.phone)nr.phone=it.phone;if(!nr.email&&it.email)nr.email=it.email;
  nr.age=it.age;nr.heightFt=it.height_ft;nr.heightIn=it.height_in;nr.weight=it.weight;nr.shoe=it.shoe_size;
  nr.experience=it.ability;nr.skierType=abilityToSkierTypeClient(it.ability);nr.isMinor=it.age<18;
  nr.waiver=true;nr.waiverIntakeId=it.id;nr.waiverSignedAt=it.waiver_signed_at;nr.waiverSignedName=it.waiver_signed_name;
  var bits=["Self-entered by customer via QR"];if(it.stance)bits.push("stance: "+it.stance);if(it.notes)bits.push(it.notes);
  nr.notes=((nr.notes?nr.notes+" · ":"")+bits.join(" · ")).slice(0,500);
}
function renderIntakeList(){
  var el=document.getElementById("intake-list");if(!el)return;
  if(!intakeItems.length){el.innerHTML='<p style="text-align:center;color:#6b7280;padding:20px 0;">No new customer submissions yet. Customers send their info by scanning the QR code — tap “Show QR for customers” below.</p>';return;}
  el.innerHTML=intakeItems.map(function(it){
    var match=matchRentalForIntake(it),when=new Date(it.created_at).toLocaleTimeString("en-CA",{hour:"numeric",minute:"2-digit"});
    var tags='<span class="badge" style="background:#e5e7eb;color:#111;">'+esc(it.age_group==="kids"?"KIDS":"ADULT")+' · '+esc(it.rental_kind.toUpperCase())+'</span>'+
      (it.is_seasonal?' <span class="badge" style="background:#1864ab;color:#fff;">SEASONAL</span>':'')+
      ' <span class="badge" style="background:#d3f9d8;color:#2f9e44;">✓ Waiver signed'+(it.waiver_signer_role==="guardian"?' (guardian)':'')+'</span>';
    var size=esc(it.age)+' yrs · '+esc(it.height_ft)+"'"+esc(it.height_in)+'" · '+esc(it.weight)+' lb · shoe '+esc(it.shoe_size)+' · '+esc(it.ability)+(it.stance?' · '+esc(it.stance):'');
    return '<div class="intake-card"><div style="display:flex;justify-content:space-between;gap:8px;"><strong>'+esc(it.first_name)+' '+esc(it.last_name)+'</strong><span style="color:#6b7280;font-size:.75rem;">'+esc(when)+'</span></div>'+
      '<div style="margin:6px 0;">'+tags+'</div><div style="font-size:.82rem;">'+size+'</div>'+
      '<div style="font-size:.78rem;color:#6b7280;margin-top:4px;">'+esc(it.phone||it.email||"")+(it.order_number?' · Order '+esc(it.order_number):'')+'</div>'+
      (it.notes?'<div style="font-size:.78rem;margin-top:4px;">“'+esc(it.notes)+'”</div>':'')+
      '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:10px;">'+
        (match?'<button class="btn-primary" style="flex:1;" onclick="applyIntakeToRental('+it.id+','+match.id+')">Apply to '+esc(match.order||"rental")+'</button>':'')+
        '<button class="'+(match?'btn-ghost':'btn-primary')+'" style="flex:1;" onclick="openNewFromIntake('+it.id+')">Create rental</button>'+
        '<button class="btn-ghost" onclick="viewWaiver('+it.id+')">Waiver</button>'+
        '<button class="btn-ghost" onclick="markIntakeHandled('+it.id+')">Dismiss</button></div></div>';
  }).join("");
}
function markIntakeHandled(id){
  intakeItems=intakeItems.filter(function(x){return x.id!==id;});renderIntakeBadge();renderIntakeList();
  sb.from("customer_intake").update({status:"handled"}).eq("id",id).then(function(res){if(res.error)console.error("intake update failed:",res.error.message);});
}
function openNewFromIntake(id){
  var it=intakeItems.find(function(x){return x.id===id;});if(!it)return;
  closeModal("modal-intake");openModal("modal-new");pendingIntakeId=id;
  var set=function(i,v){var e=document.getElementById(i);if(e)e.value=v;};
  set("new-fn",it.first_name);set("new-ln",it.last_name);set("new-phone",it.phone||"");
  var pkg=intakePackage(it);set("new-pkg",pkg);onPkgChange(pkg);
}
function applyIntakeToRental(iid,rid){
  var it=intakeItems.find(function(x){return x.id===iid;}),r=rentals.find(function(x){return x.id===rid;});if(!it||!r)return;
  mergeIntake(r,it);r.firstName=r.firstName||it.first_name;
  persistRental(r);markIntakeHandled(iid);closeModal("modal-intake");
  showToast("Customer info and signed waiver added to "+(r.name||"rental"),"success");
  renderRentalsView();openSetupWorkflow(r.id);
}
async function viewWaiver(id){
  var body=document.getElementById("waiverview-body");if(!body)return;
  body.innerHTML='<p style="text-align:center;color:#6b7280;">Loading…</p>';openModal("modal-waiverview");
  var res=await sb.from("customer_intake").select("waiver_signature,waiver_signed_name,waiver_signer_role,waiver_signed_at,waiver_version,first_name,last_name").eq("id",id).single();
  if(res.error||!res.data){body.innerHTML='<p style="color:#c92a2a;">Couldn\'t load the signed waiver.</p>';return;}
  var d=res.data,okSig=/^data:image\/png;base64,[A-Za-z0-9+\/]+={0,2}$/.test(d.waiver_signature||"");
  body.innerHTML='<div style="font-size:.85rem;line-height:1.7;"><strong>Renter:</strong> '+esc(d.first_name)+' '+esc(d.last_name)+'<br><strong>Signed by:</strong> '+esc(d.waiver_signed_name)+' ('+esc(d.waiver_signer_role)+')<br><strong>When:</strong> '+esc(new Date(d.waiver_signed_at).toLocaleString("en-CA"))+'<br><strong>Waiver version:</strong> '+esc(d.waiver_version)+'</div>'+
    (okSig?'<img alt="Signature" src="'+d.waiver_signature+'" style="width:100%;max-width:320px;border:1px solid #ddd;border-radius:8px;margin-top:10px;background:#fff;">':'<p style="color:#c92a2a;">No valid signature image on file.</p>');
}

/* Nothing leaves the shop without a signed waiver. Wraps every path that marks a rental Out;
   staff can still collect the signature in-app via the existing waiver screen. */
function needWaiver(r){showToast("Waiver must be signed before this goes out","error");openWaiverModal(r.id);}
(function(){
  var rentalById=function(id){return rentals.find(function(x){return x.id===id;});};
  var _saveSetup=saveSetup;saveSetup=function(id){var r=rentalById(id);if(r&&!r.waiver){needWaiver(r);return;}return _saveSetup(id);};
  var _markSetupDone=markSetupDone;markSetupDone=function(id){var r=rentalById(id);if(r&&!r.waiver){needWaiver(r);return;}return _markSetupDone(id);};
  var _setStatus=setStatus;setStatus=function(id,status){var r=rentalById(id);if(status==="out"&&r&&!r.waiver){closeModal("modal-status");needWaiver(r);return;}return _setStatus(id,status);};
})();

/* Customer intake page: staff can show the QR on a tablet/phone, copy the link, or open the page. */
function intakePageUrl(){return location.origin+"/intake.html";}
function openIntakeQR(){var u=document.getElementById("intakeqr-url");if(u)u.textContent=intakePageUrl();closeModal("modal-intake");openModal("modal-intakeqr");}
function copyIntakeLink(){var u=intakePageUrl();if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(u).then(function(){showToast("Link copied","success");}).catch(function(){showToast(u,"");});}else{showToast(u,"");}}
