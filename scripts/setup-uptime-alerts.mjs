/**
 * setup-uptime-alerts.mjs — an email when KUE BOXS is down
 * ─────────────────────────────────────────────────────────────────────
 *   node scripts/setup-uptime-alerts.mjs --email you@example.com            shows what it would do
 *   node scripts/setup-uptime-alerts.mjs --email you@example.com --confirm  does it
 *
 * A server that is down cannot report it, so Google Cloud Monitoring asks from
 * outside, every minute from three regions, and emails when two of them get no
 * good answer for two minutes. It emails again when things are back.
 *
 *   KUE BOXS server and database   https://api.kueboxs.com/api/health
 *   KUE BOXS app                   https://app.kueboxs.com/
 *   KUE BOXS live cameras          https://stream.kueboxs.com/
 *   + a warning when a site's security certificate has under 10 days left
 *
 * Release the backend first: /api/health must exist, or it alerts at once.
 *
 * Needs `gcloud auth login` with an owner of the project. Safe to run again:
 * everything is found by name and brought up to date, never doubled. Three
 * checks use about 390,000 of the project's 1,000,000 free runs a month.
 */
import { execSync } from "child_process";

const args = process.argv.slice(2);
const option = (name, fallback) => { const i = args.indexOf(`--${name}`); return i < 0 ? fallback : args[i + 1]; };
const email   = option("email");
const project = option("project", "yellowdot-app");
const confirm = args.includes("--confirm");
if (!/^\S+@\S+\.\S+$/.test(email || "")) {
  console.error("Say who to email: --email you@example.com");
  process.exit(1);
}

const REGIONS = ["ASIA_PACIFIC", "EUROPE", "USA_VIRGINIA"];
const CHECKS = [
  { name: "KUE BOXS server and database", host: "api.kueboxs.com", path: "/api/health", content: '"status":"ok"' },
  { name: "KUE BOXS app",                 host: "app.kueboxs.com", path: "/",           content: 'id="root"' },
  // The media server answers 404 at its front page. When it is stopped, Caddy answers 502.
  { name: "KUE BOXS live cameras",        host: "stream.kueboxs.com", path: "/",        statuses: [{ statusClass: "STATUS_CLASS_4XX" }] },
];

const token = execSync("gcloud auth print-access-token", { encoding: "utf8" }).trim();
const ROOT = "https://monitoring.googleapis.com/v3/";

async function call(method, path, body) {
  const res = await fetch(ROOT + path, {
    method,
    headers: { authorization: `Bearer ${token}`, "x-goog-user-project": project, "content-type": "application/json" },
    body: body && JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`${method} ${path}: ${data.error?.message || res.status}`);
  return data;
}

/** Creates `body`, or updates the one that already has its displayName. */
async function put(kind, existing, body, mask) {
  const old = existing.find(x => x.displayName === body.displayName);
  console.log(`${confirm ? "" : "would "}${old ? "update" : "create"}: ${body.displayName}`);
  if (!confirm) return old || { name: `(new ${kind})` };
  return old
    ? call("PATCH", `${old.name}?updateMask=${mask}`, { ...body, name: old.name })
    : call("POST", `projects/${project}/${kind}`, body);
}

async function main() {
  const base = `projects/${project}`;
  const [channels, checks, policies] = await Promise.all([
    call("GET", `${base}/notificationChannels?pageSize=100`).then(r => r.notificationChannels || []),
    call("GET", `${base}/uptimeCheckConfigs?pageSize=100`).then(r => r.uptimeCheckConfigs || []),
    call("GET", `${base}/alertPolicies?pageSize=100`).then(r => r.alertPolicies || []),
  ]);
  console.log(`Project ${project}, alerts to ${email}\n`);

  const channel = await put("notificationChannels", channels,
    { type: "email", displayName: "KUE BOXS downtime alerts", labels: { email_address: email }, enabled: true }, "labels,enabled");

  const made = [];
  for (const c of CHECKS) {
    const check = await put("uptimeCheckConfigs", checks, {
      displayName: c.name,
      monitoredResource: { type: "uptime_url", labels: { project_id: project, host: c.host } },
      httpCheck: {
        path: c.path, port: 443, useSsl: true, validateSsl: true, requestMethod: "GET",
        ...(c.statuses ? { acceptedResponseStatusCodes: c.statuses } : {}),
      },
      ...(c.content ? { contentMatchers: [{ content: c.content, matcher: "CONTAINS_STRING" }] } : {}),
      period: "60s", timeout: "10s", selectedRegions: REGIONS,
    }, "httpCheck,contentMatchers,timeout,selectedRegions");
    const id = check.name.split("/").pop();
    made.push(id);

    await put("alertPolicies", policies, {
      displayName: `${c.name}: down`,
      combiner: "OR", enabled: true, notificationChannels: [channel.name],
      documentation: { mimeType: "text/markdown", content: `https://${c.host}${c.path} is not answering properly. Problems and past downtime: https://app.kueboxs.com/platform/health` },
      conditions: [{
        displayName: "No good answer for two minutes",
        conditionThreshold: {
          filter: `metric.type="monitoring.googleapis.com/uptime_check/check_passed" AND metric.label.check_id="${id}" AND resource.type="uptime_url"`,
          aggregations: [{ alignmentPeriod: "1200s", perSeriesAligner: "ALIGN_NEXT_OLDER", crossSeriesReducer: "REDUCE_COUNT_FALSE", groupByFields: ["resource.label.*"] }],
          comparison: "COMPARISON_GT", thresholdValue: 1, duration: "120s", trigger: { count: 1 },
        },
      }],
      alertStrategy: { autoClose: "1800s" },
    }, "notificationChannels,conditions,documentation,enabled,alertStrategy");
  }

  await put("alertPolicies", policies, {
    displayName: "KUE BOXS security certificate: expiring",
    combiner: "OR", enabled: true, notificationChannels: [channel.name],
    documentation: { mimeType: "text/markdown", content: "A security certificate is not renewing itself. When it runs out, browsers will refuse to open the site." },
    conditions: [{
      displayName: "Under 10 days left",
      conditionThreshold: {
        filter: `metric.type="monitoring.googleapis.com/uptime_check/time_until_ssl_cert_expires" AND resource.type="uptime_url" AND (${made.map(id => `metric.label.check_id="${id}"`).join(" OR ")})`,
        aggregations: [{ alignmentPeriod: "1200s", perSeriesAligner: "ALIGN_NEXT_OLDER", crossSeriesReducer: "REDUCE_MEAN", groupByFields: ["resource.label.*"] }],
        comparison: "COMPARISON_LT", thresholdValue: 10, duration: "600s", trigger: { count: 1 },
      },
    }],
  }, "notificationChannels,conditions,documentation,enabled");

  console.log(confirm ? "\nDone. Results show within five minutes in Google Cloud > Monitoring > Uptime checks." : "\nNothing was changed. Add --confirm to do it.");
}

main().catch(err => { console.error(err.message); process.exit(1); });
