/**
 * demo-school.mjs — adds Little Stars Preschool to the running local emulator
 * Usage, while npm run dev:local is running:
 *   npm run demo:school    add (or refresh) the school
 *   npm run demo:check     check that neither demo school can read the other's records
 * Real credentials are blanked, as in dev-local.mjs, so it cannot reach production.
 */
import { spawnSync } from "child_process";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const { status } = spawnSync(process.execPath, [process.argv[2] === "check" ? "scripts/checkSchoolSeparation.js" : "scripts/seedDemoSchool.js"], {
  cwd: join(ROOT, "yellowdot-backend"), stdio: "inherit",
  env: {
    ...process.env,
    GCLOUD_PROJECT: "demo-kueboxs", FIREBASE_PROJECT_ID: "demo-kueboxs", APP_ENV: "development", SCHOOL_ID: "demo-school",
    FIRESTORE_EMULATOR_HOST: "127.0.0.1:8080", FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:9099",
    GOOGLE_APPLICATION_CREDENTIALS: "", FIREBASE_SERVICE_ACCOUNT: "",
  },
});
process.exit(status ?? 1);
