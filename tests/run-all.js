// Runs every suite in a fresh process and prints one verdict:  npm test
const { spawnSync } = require("child_process"), path = require("path");
let ok = true;
["din.test.js", "flows.test.js", "intake.test.js", "shopify-sync.test.js", "seasonal-sizing.test.js", "operations.test.js", "deploy.test.js"].forEach((f) => {
  const r = spawnSync(process.execPath, [path.join(__dirname, f)], { encoding: "utf8" });
  const lines = (r.stdout || "").trim().split("\n"); const last = lines[lines.length - 1];
  const fails = lines.filter((l) => /FAIL/.test(l));
  console.log((r.status === 0 ? "✓ " : "✗ ") + last); fails.forEach((l) => console.log("    " + l.trim()));
  if (r.status !== 0) { ok = false; if (r.stderr) console.log(r.stderr.split("\n").slice(0, 5).join("\n")); }
});
console.log(ok ? "\nALL TESTS PASSED" : "\nTESTS FAILED"); process.exit(ok ? 0 : 1);
