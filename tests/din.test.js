// DIN calculator vs Rick's LOOK 2024/25 Binding Adjustment Chart.
const { t, group, summary, loadApp } = require("./helpers");
const { run } = loadApp();
const look = (w, hf, hi, bsl, age, type, exp) => run(`dinLookup(${w},${hf},${hi},${bsl},${age},${JSON.stringify(exp || "")},${JSON.stringify(type === undefined ? "Type I" : type)})`);
const TYPE = { 1: "Type I (Beginner/Cautious)", 2: "Type II (Intermediate)", 3: "Type III (Advanced/Aggressive)" };

group("1. Every cell matches the printed chart (typed independently from the photo)");
// '-' = blank on the card. Columns: ≤230 | 231-250 | 251-270 | 271-290 | 291-310 | 311-330 | 331-350 | ≥351
const PRINTED = `
A  .75 .75 .75 -   -   -   -    -
B  1   .75 .75 .75 -   -   -    -
C  1.5 1.25 1.25 1 -   -   -    -
D  2   1.75 1.5 1.5 1.25 -  -   -
E  2.5 2.25 2  1.75 1.5 1.5 -   -
F  3   2.75 2.5 2.25 2  1.75 1.75 -
G  -   3.5 3   2.75 2.5 2.25 2   -
H  -   -   3.5 3   3   2.75 2.5  -
I  -   -   4.5 4   3.5 3.5  3   -
J  -   -   5.5 5   4.5 4    3.5  3
K  -   -   6.5 6   5.5 5    4.5  4
L  -   -   7.5 7   6.5 6    5.5  5
M  -   -   -   8.5 8   7    6.5  6
N  -   -   -   10  9.5 8.5  8    7.5
O  -   -   -   11.5 11 10   9.5  9
P  -   -   -   -   -   12   11   10.5`.trim().split("\n").map((l) => l.trim().split(/\s+/));
let cellBad = [];
PRINTED.forEach((row, r) => { row.slice(1).forEach((cell, c) => { const got = run(`DIN_TABLE[${r}][${c}]`), want = cell === "-" ? null : Number(cell); if (got !== want) cellBad.push(`${row[0]}${c + 1}: ${got} vs ${want}`); }); });
t("all 16 rows × 8 columns identical to the card", cellBad.length === 0, cellBad.join("; "));

group("2. Weight bands (lb) → skier code, exactly as printed");
const W = [[15,"A"],[22,"A"],[29,"A"],[30,"B"],[38,"B"],[39,"C"],[47,"C"],[48,"D"],[56,"D"],[57,"E"],[66,"E"],[67,"F"],[78,"F"],[79,"G"],[91,"G"],[92,"H"],[107,"H"],[108,"I"],[125,"I"],[126,"J"],[147,"J"],[148,"K"],[174,"K"],[175,"L"],[209,"L"],[210,"M"],[300,"M"]];
W.forEach(([lb, code]) => t(`${lb} lb → ${code}`, look(lb, 6, 8, 280, 25, TYPE[1]).code === code, "got " + look(lb, 6, 8, 280, 25, TYPE[1]).code));
t("fractional weight rounds to nearest lb (38.4 → B, 38.6 → C)", look(38.4, 0, 0, 240, 25, TYPE[1]).code === "B" && look(38.6, 0, 0, 240, 25, TYPE[1]).code === "C");
t("old bug fixed: a 147 lb skier is J, not K (kg rounding used to bump them up)", look(147, 5, 5, 300, 25, TYPE[1]).code === "J");
t("old bug fixed: a 174 lb skier is K, not L", look(174, 5, 10, 300, 25, TYPE[1]).code === "K");

group("3. Height bands (ft/in) → code (heavy skier so height decides)");
const H = [[4,10,"H"],[4,11,"I"],[5,1,"I"],[5,2,"J"],[5,5,"J"],[5,6,"K"],[5,10,"K"],[5,11,"L"],[6,4,"L"],[6,5,"M"],[6,9,"M"]];
H.forEach(([f, i, code]) => t(`215 lb at ${f}'${i}" → ${code}`, look(215, f, i, 300, 25, TYPE[1]).code === code, "got " + look(215, f, i, 300, 25, TYPE[1]).code));
t("lower of weight/height code wins (200 lb but 5'2\" → J)", look(200, 5, 2, 300, 25, TYPE[1]).code === "J");
t("height never raises the code (100 lb, 6'0\" stays H)", look(100, 6, 0, 290, 25, TYPE[1]).code === "H");
t("height ignored below code H (60 lb child, 5'10\" → E)", look(60, 5, 10, 240, 25, TYPE[1]).code === "E");

group("4. Boot sole length columns");
[[270,5.5],[271,5],[290,5],[291,4.5],[310,4.5],[311,4],[330,4],[331,3.5],[350,3.5],[351,3]].forEach(([mm, v]) => t(`J skier, BSL ${mm} mm → ${v}`, look(130, 5, 3, mm, 25, TYPE[1]).din === v, "got " + look(130, 5, 3, mm, 25, TYPE[1]).din));
t("blank cell reports 'blank', not a made-up number (K skier, 240 mm boot)", (() => { const r = look(160, 5, 8, 240, 25, TYPE[1]); return r.din === null && r.reason === "blank" && r.code === "K"; })());

group("5. Skier type, age and light-skier rules");
t("Type I stays on the code (J, 300 mm → 4.5)", look(130, 5, 3, 300, 25, TYPE[1]).din === 4.5);
t("Type II moves one row (→ K 5.5)", look(130, 5, 3, 300, 25, TYPE[2]).din === 5.5);
t("Type III moves two rows (→ L 6.5)", look(130, 5, 3, 300, 25, TYPE[3]).din === 6.5);
t("explicit Type wins over ability (Type I + 'Advanced')", look(130, 5, 3, 300, 25, TYPE[1], "Advanced").din === 4.5);
t("with no Type chosen, ability decides (Intermediate → II)", look(130, 5, 3, 300, 25, "", "Intermediate").din === 5.5);
t("age 50+ moves one row up the chart", look(130, 5, 3, 300, 50, TYPE[2]).din === 4.5 && look(130, 5, 3, 300, 49, TYPE[2]).din === 5.5);
t("age 9 and under moves one row up; age 10 does not", look(60, 0, 0, 240, 9, TYPE[1]).code === "D" && look(60, 0, 0, 240, 10, TYPE[1]).code === "E");
t("type + age stack (II and age 55 → net 0)", look(130, 5, 5, 295, 55, TYPE[2]).din === 4.5);
t("under 48 lb: type increase capped at one row (40 lb Type III = Type II)", look(40, 0, 0, 240, 25, TYPE[3]).din === look(40, 0, 0, 240, 25, TYPE[2]).din && look(40, 0, 0, 240, 25, TYPE[3]).code === "D");
t("48 lb and up is not capped (50 lb Type III → F)", look(50, 0, 0, 240, 25, TYPE[3]).code === "F");
t("cannot go above row A", look(22, 0, 0, 220, 8, TYPE[1]).code === "A");
t("N and O only reachable from the heaviest skiers (300 lb Type III → O 11; with age 55 → N 9.5)", look(300, 6, 6, 300, 30, TYPE[3]).din === 11 && look(300, 6, 6, 300, 55, TYPE[3]).din === 9.5);
t("adult with no height is NOT given a weight-only number (asks for height)", look(150, 0, 0, 300, 30, TYPE[2]).din === null && look(150, 0, 0, 300, 30, TYPE[2]).reason === "height" && look(91, 0, 0, 280, 30, TYPE[1]).din !== null);
t("children under 92 lb don't need height", look(60, 0, 0, 240, 8, TYPE[1]).din === 1.75);
t("badge tells staff to enter height", /Enter height/.test(run('dinBadgeHTML(150,0,0,300,30,"Intermediate","Type II (Intermediate)")')));
t("missing inputs are reported as 'missing'", look(0, 5, 5, 300, 30, TYPE[1]).reason === "missing" && look(150, 5, 5, 0, 30, TYPE[1]).reason === "missing");

group("6. Hand-worked skiers (staff can check these against the paper card)");
[["170 lb, 5'10\", 300 mm, age 30, Type II", look(170, 5, 10, 300, 30, TYPE[2]), 6.5, "L"],
 ["140 lb, 5'4\", 285 mm, age 35, Type I", look(140, 5, 4, 285, 35, TYPE[1]), 5, "J"],
 ["95 lb, 4'9\", 265 mm, age 14, Type II", look(95, 4, 9, 265, 14, TYPE[2]), 4.5, "I"],
 ["210 lb, 6'1\", 315 mm, age 40, Type III", look(210, 6, 1, 315, 40, TYPE[3]), 8.5, "N"],
 ["60 lb, 4'2\", 240 mm, age 8, Type I", look(60, 4, 2, 240, 8, TYPE[1]), 1.75, "D"],
 ["130 lb, 5'5\", 295 mm, age 55, Type II", look(130, 5, 5, 295, 55, TYPE[2]), 4.5, "J"]
].forEach(([label, r, din, code]) => t(`${label} → ${din} (code ${code})`, r.din === din && r.code === code, `got ${r.din} / ${r.code}`));

group("7. Independent cross-check against the ISO 11088-based chart on dinchart.com");
const ISO = { A: [.75,.75], B: [1,1,.75], C: [1.5,1.25,1], D: [1.75,1.5,1.5,1.25], E: [2.25,2,1.75,1.5,1.5], F: [2.75,2.5,2.25,2,1.75,1.75], G: [3.5,3,2.75,2.5,2.25,2],
  H: [null,3.5,3,3,2.75,2.5], I: [null,4.5,4,3.5,3.5,3], J: [null,5.5,5,4.5,4,3.5], K: [null,6.5,6,5.5,5,4.5], L: [null,7.5,7,6.5,6,5.5], M: [null,null,8.5,8,7,6.5], N: [null,null,10,9.5,8.5,8], O: [null,null,11.5,11,10,9.5], P: [null,null,null,13,12,11.5] };
let both = 0, same = 0; const diffs = [];
Object.entries(ISO).forEach(([code, vals]) => { const r = "ABCDEFGHIJKLMNOP".indexOf(code); vals.forEach((v, i) => { const mine = run(`DIN_TABLE[${r}][${i + 1}]`); if (v !== null && mine !== null) { both++; if (v === mine) same++; else diffs.push(`${code}@col${i + 1}: LOOK ${mine} vs ISO-site ${v}`); } }); });
console.log(`        overlap: ${same}/${both} cells identical (${(100 * same / both).toFixed(0)}%); differences: ${diffs.join("; ") || "none"}`);
t("every code D–O agrees with the independent ISO chart", !diffs.some((d) => /^[D-O]@/.test(d)));
t("only the extreme small-child / top-of-table cells differ (≤ 5 cells)", diffs.length <= 5, diffs.join("; "));

group("8. Setup-screen badge");
t("shows the value and skier code for a normal skier", /6\.5/.test(run('dinBadgeHTML(170,5,10,300,30,"Intermediate","Type II (Intermediate)")')) && /code L/.test(run('dinBadgeHTML(170,5,10,300,30,"Intermediate","Type II (Intermediate)")')));
t("says 'No chart value' (not 'Enter measurements') for a blank cell", /No chart value/.test(run('dinBadgeHTML(160,5,8,240,30,"Beginner","Type I (Beginner/Cautious)")')));
t("asks for measurements when inputs are missing", /Enter measurements/.test(run('dinBadgeHTML(0,5,8,240,30,"Beginner","Type I")')));
process.exit(summary("DIN") ? 0 : 1);
