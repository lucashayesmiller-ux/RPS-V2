// "Is everything the customer screen needs actually in the deployment?" + can staff reach it?
const fs = require("fs"), path = require("path"), { spawnSync } = require("child_process");
const { t, group, summary, loadApp, ROOT } = require("./helpers");
const exists = (f) => fs.existsSync(path.join(ROOT, f));
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

group("1. Files the deployment must contain (check these paths exist in GitHub too)");
["frontend/index.html", "frontend/trekker.js", "frontend/intake.html", "frontend/intake-qr.png", "frontend/manifest.json", "frontend/icon-192.png", "frontend/apple-touch-icon.png",
 "netlify/functions/intake.js", "netlify/functions/shopify-sync.js", "netlify/functions/shopify-webhook.js", "netlify/functions/_lib/persist.js", "netlify/functions/_lib/shopify-mapping.js", "netlify/functions/_lib/mapping.js",
 "netlify.toml", "supabase/migration-add-customer-intake.sql", "supabase/migration-add-shopify-cancel.sql", "package.json"].forEach((f) => t(f, exists(f)));

group("2. Routing");
const toml = read("netlify.toml");
const i = toml.indexOf('from = "/intake"'), s = toml.indexOf('from = "/*"');
t("/intake is routed to intake.html", i > -1 && /to = "\/intake\.html"/.test(toml.slice(i, i + 80)));
t("…and that rule comes BEFORE the catch-all that would otherwise show the staff app", i > -1 && s > -1 && i < s);
t("API calls reach the Netlify functions", /from = "\/api\/\*"/.test(toml) && /\.netlify\/functions/.test(toml));
t("the customer page is locked down (no framing, no caching, no indexing)", /X-Frame-Options = "DENY"/.test(toml) && /no-store/.test(toml) && /noindex/.test(toml));
t("the public page loads none of the staff code", !/trekker\.js|supabase/i.test(read("frontend/intake.html")));
t("the public page only talks to /api/intake", /fetch\("\/api\/intake"/.test(read("frontend/intake.html")) && !/https?:\/\/[a-z0-9.-]+\.supabase/i.test(read("frontend/intake.html")));

group("3. QR codes really point at the customer page");
const decode = (f) => { const r = spawnSync("python3", ["-c", `import cv2,sys;img=cv2.imread(${JSON.stringify(path.join(ROOT, f))});d=cv2.QRCodeDetector();v,_,_=d.detectAndDecode(img);print(v)`], { encoding: "utf8" }); return (r.stdout || "").trim(); };
const probe = spawnSync("python3", ["-c", "import cv2"]);
if (probe.status === 0) t("in-app QR decodes to https://ricksproshop.netlify.app/intake.html", decode("frontend/intake-qr.png") === "https://ricksproshop.netlify.app/intake.html", decode("frontend/intake-qr.png"));
else console.log("  SKIP  QR decode check (needs python opencv: pip install opencv-python-headless)");

group("4. Staff can reach the customer page from inside the app");
const app = loadApp(), run = app.run;
run("renderApp()");
const shell = app.mk("app").innerHTML;
t("the app shell includes the QR window", /id="modal-intakeqr"/.test(shell) && /intake-qr\.png/.test(shell));
t("the 📥 inbox has a 'Show QR for customers' button", /Show QR for customers/.test(shell));
run("renderSettingsView()"); t("Settings has a 'Customer intake page (QR)' row", /Customer intake page \(QR\)/.test(app.mk("view-settings").innerHTML));
run("intakeItems=[]"); run("renderIntakeList()"); t("an empty inbox explains how customers send info", /scanning the QR code/.test(app.mk("intake-list").innerHTML));
t("the link points at /intake.html on whatever address the app runs on", run("intakePageUrl()") === "https://ricksproshop.netlify.app/intake.html");
run("openIntakeQR()"); t("opening it fills in the address under the QR", app.mk("intakeqr-url").textContent === "https://ricksproshop.netlify.app/intake.html");
process.exit(summary("Deployment & access") ? 0 : 1);
