/**
 * schoolName.js — what a school is called on anything it sends or prints
 *
 * The name in the school's own Settings, else the one it was registered with.
 * "" when neither exists: print no name rather than another school's.
 */
const settingsSvc = require("./settingsService");
const tenantSvc   = require("./tenantService");

async function schoolNameOf(schoolId) {
  if (!schoolId) return "";
  const [all, tenant] = await Promise.all([
    settingsSvc.getAllSettings(schoolId).catch(() => ({})),
    tenantSvc.getById(schoolId).catch(() => null),
  ]);
  return [all?.school?.name, all?.branding?.reportHeader, tenant?.schoolName]
    .map(v => String(v || "").trim()).find(Boolean) || "";
}

module.exports = { schoolNameOf };
