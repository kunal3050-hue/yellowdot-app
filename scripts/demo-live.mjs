/**
 * demo-live.mjs — Little Stars Preschool on the live system, for showing prospects
 *   npm run demo:live                      say what a refresh would do
 *   npm run demo:live -- --confirm         put it there, or refresh it to today's dates
 *   npm run demo:live password             set the private password (typed, never shown)
 *   npm run demo:live remove -- --confirm  take it away completely
 * Refreshing needs `npm run dev:local` running: the school is made here, then
 * copied. Every change is made by loadDemoSchool.js on the server; see its rules.
 */
import { spawnSync } from "child_process";
import { mkdtempSync, openSync, closeSync, rmSync } from "fs";
import { tmpdir } from "os";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SERVER = "yd-vps", CONTAINER = "yd-backend";
const args = process.argv.slice(2);
const action = args.find(a => !a.startsWith("--")) || "load";
const confirm = args.includes("--confirm") ? " --confirm" : "";
if (!["load", "remove", "password"].includes(action)) { console.error(`Unknown action "${action}".`); process.exit(1); }

const must = r => { if (r.status !== 0) process.exit(r.status ?? 1); };
const onServer = (flags, stdin, tty) => spawnSync("ssh", [...(tty ? ["-t"] : ["-o", "BatchMode=yes"]), SERVER,
  `docker exec ${flags} -w /app ${CONTAINER} node scripts/loadDemoSchool.js ${action}${confirm}`], { stdio: [stdin, "inherit", "inherit"] });

if (action === "password") must(onServer("-it", "inherit", true));
else if (action === "remove") must(onServer("-i", "ignore"));
else {
  const dir = mkdtempSync(join(tmpdir(), "little-stars-")), file = join(dir, "school.json");
  try {
    must(spawnSync(process.execPath, [join(ROOT, "scripts/demo-school.mjs"), "export", file], { stdio: "inherit" }));
    const fd = openSync(file, "r");
    const sent = onServer("-i", fd);
    closeSync(fd);
    process.exitCode = sent.status ?? 1;
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
