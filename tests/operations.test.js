// Staff workflow safeguards and phone-extension payment tracking.
const { t, group, summary, loadApp } = require("./helpers");
const { run, mk, spy } = loadApp();

group("1. Mandatory waiver before equipment release");
run('rentals=[{id:1,name:"Walk-In",status:"setup",waiver:false,isOverdue:false}]');
run("markSetupDone(1)");
t("Mark Out is blocked without a waiver", run("rentals[0].status") === "setup");
t("blocked release opens waiver flow", spy.waiver.includes(1));
run("setStatus(1,'out')");
t("status menu cannot bypass waiver", run("rentals[0].status") === "setup");
run("rentals[0].waiver=true; markSetupDone(1)");
t("signed waiver allows release", run("rentals[0].status") === "out");

group("2. Phone-in extension payment tracking");
run('rentals=[{id:2,name:"Alex",status:"out",isSeasonal:false,startISO:"2026-12-30",endISO:"2026-12-31",endDate:"Dec 31",days:1,phone:"705-555-0101",isShopify:false,waiver:true}]');
t("valid extension changes return date", run("applyRentalExtension(2,'2027-01-02')") === true && run("rentals[0].endISO") === "2027-01-02");
t("phone extension is flagged payment required", run("rentals[0].extensionPaymentRequired") === true);
t("extension updates duration", run("rentals[0].days") === 3);
t("extension payment clears only after staff records payment", run("recordExtensionPayment(2)") === true && run("rentals[0].extensionPaymentRequired") === false);
t("payment timestamp is stored", !!run("rentals[0].extensionPaymentPaidAt"));
t("invalid/non-later extension is rejected", run("applyRentalExtension(2,'2027-01-02')") === false);

group("3. Walk-in phone and Shopify separation");
run('rentals=[{id:3,name:"Walk-In",status:"setup",phone:"705-555-0199",isShopify:false,order:null,waiver:false}]');
t("walk-in phone persists without Shopify identity", run("clientToRow(rentals[0]).phone") === "705-555-0199" && run("clientToRow(rentals[0]).is_shopify") === false && run("clientToRow(rentals[0]).shopify_order_id") === null);

group("4. Ski / snowboard setup selection");
run('rentals=[{id:4,name:"Boarder",package:"Adult Ski Package",rentalType:"Ski",equipment:getDefaultEquipment("Adult Ski Package"),weight:140,heightFt:5,heightIn:6,bsl:280,age:25,shoe:8,skierType:"Type II (Intermediate)",experience:"Intermediate"}]');
mk("su-wt").value="140"; mk("su-hft").value="5"; mk("su-hin").value="6"; mk("su-bsl").value="280"; mk("su-age").value="25"; mk("su-shoe").value="8"; mk("su-type").value="Type II (Intermediate)"; mk("su-rt").value="Snowboard";
run("applySetup(rentals[0])");
t("selecting Snowboard updates rental type and package", run("rentals[0].rentalType") === "Snowboard" && /Snowboard/.test(run("rentals[0].package")));
t("default ski equipment changes to snowboard equipment", run("rentals[0].equipment.some(x=>/Snowboard/.test(x))") === true);

group("5. Order number on setup screen");
run('rentals=[{id:5,name:"Shopify Customer",package:"Adult Ski Package",order:"#12345",isShopify:true,status:"setup",rentalType:"Ski",equipment:[],weight:150,heightFt:5,heightIn:8,bsl:300,age:30,experience:"Intermediate",skierType:"Type II (Intermediate)"}]');
run("renderSetupView(rentals[0])");
t("setup header displays Shopify order number", mk("view-setup").innerHTML.includes("Order #12345"));

process.exit(summary("Outstanding app workflows") ? 0 : 1);
