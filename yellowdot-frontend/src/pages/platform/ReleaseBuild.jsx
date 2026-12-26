/**
 * ReleaseBuild.jsx — Platform Console · Release & Build
 *
 * Environment identity, build metadata, feature flags and release history.
 * This used to be a developer-only tab in the school's Settings. It describes
 * the whole platform, not one school, so it lives in the Platform Console now,
 * behind PlatformRoute + canViewReleases (developer, super_admin).
 */
import { useState, useEffect } from "react";
import { GitBranch, Shield, Bell } from "lucide-react";
import { APP_NAME, APP_VERSION, currentEnvMeta } from "../../config/environment";
import { FLAG_GROUPS } from "../../config/featureFlags";
import { RELEASE_NOTES, CHANGE_TYPE_META } from "../../config/releaseNotes";

const ICONS = { GitBranch, Shield, Bell };

/** Same card the Settings sections use (styles/settings.css is global). */
function Card({ title, icon, children }) {
  const I = ICONS[icon];
  return (
    <div className="yd-stg-card">
      <div className="yd-stg-card-hd">
        {I && <span className="yd-stg-card-hd-icon"><I width={16} height={16} strokeWidth={1.75} /></span>}
        {title}
      </div>
      {children}
    </div>
  );
}

function SectionHeader({ title, desc }) {
  return (
    <div className="yd-stg-sec-hd">
      <div className="yd-stg-sec-info">
        <div className="yd-stg-sec-title">{title}</div>
        <div className="yd-stg-sec-desc">{desc}</div>
      </div>
    </div>
  );
}

export default function ReleaseBuild() {
  const [backendBuildInfo, setBackendBuildInfo] = useState(null);
  const [frontendBuildInfo, setFrontendBuildInfo] = useState(null);

  useEffect(() => {
    fetch(`${import.meta.env.VITE_API_URL}/api/version`)
      .then((r) => r.json())
      .then(setBackendBuildInfo)
      .catch(() => setBackendBuildInfo({ error: true }));

    // Generated at build time by scripts/genBuildInfo.cjs, served as a
    // static file at the frontend's own origin (dist root) — reports this
    // build's own commit/branch, not the backend's.
    fetch("/build-info.json")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then(setFrontendBuildInfo)
      .catch(() => setFrontendBuildInfo({ error: true }));
  }, []);

  // Use explicit scope groups so the display is correct regardless of env
  const enabledInAll = FLAG_GROUPS.production;
  const stagingOnly  = FLAG_GROUPS.staging;
  const disabled     = FLAG_GROUPS.planned;

  return (
    <>
      <SectionHeader
        title="Release & Build"
        desc="Environment identity, build metadata, feature flags, and release history."
      />

      {/* ── Environment Identity ──────────────────────────────────── */}
      <Card title="Environment" icon="GitBranch">
        <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <span style={{
            display: "inline-flex", alignItems: "center", gap: 6,
            padding: "4px 12px", borderRadius: 20,
            background: currentEnvMeta.bg,
            border: `1px solid ${currentEnvMeta.border}`,
            color: currentEnvMeta.color,
            fontWeight: 700, fontSize: 13, letterSpacing: "0.02em",
          }}>
            <span style={{ width: 8, height: 8, borderRadius: "50%", background: currentEnvMeta.color, display: "inline-block" }} />
            {currentEnvMeta.label.toUpperCase()}
          </span>
          <span style={{ color: "var(--yd-text-muted)", fontSize: 13 }}>
            {APP_NAME} · v{APP_VERSION}
          </span>
        </div>

        <div style={{ marginTop: 16, display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: 10 }}>
          {[
            { label: "App Name",    value: APP_NAME },
            { label: "Environment", value: currentEnvMeta.label },
            { label: "Frontend Version",   value: `v${APP_VERSION}` },
            frontendBuildInfo && !frontendBuildInfo.error && { label: "Frontend Commit",  value: frontendBuildInfo.commitShort || "—" },
            frontendBuildInfo && !frontendBuildInfo.error && { label: "Frontend Branch",  value: frontendBuildInfo.branch || "—" },
            frontendBuildInfo && !frontendBuildInfo.error && { label: "Frontend Built At", value: frontendBuildInfo.builtAt ? new Date(frontendBuildInfo.builtAt).toLocaleString() : "—" },
            backendBuildInfo && !backendBuildInfo.error && { label: "Backend Version", value: `v${backendBuildInfo.version}` },
            backendBuildInfo && !backendBuildInfo.error && { label: "Backend Commit",  value: backendBuildInfo.commitShort || "—" },
            backendBuildInfo && !backendBuildInfo.error && { label: "Backend Branch",  value: backendBuildInfo.branch || "—" },
            backendBuildInfo && !backendBuildInfo.error && { label: "Backend Built At", value: backendBuildInfo.buildTimestamp && backendBuildInfo.buildTimestamp !== "unknown" ? new Date(backendBuildInfo.buildTimestamp).toLocaleString() : "—" },
            backendBuildInfo && !backendBuildInfo.error && { label: "Server Uptime",   value: backendBuildInfo.uptime || "—" },
          ].filter(Boolean).map(({ label, value }) => (
            <div key={label} style={{ background: "var(--yd-surface)", borderRadius: 8, padding: "8px 12px" }}>
              <div style={{ fontSize: 10, color: "var(--yd-text-muted)", textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 3 }}>{label}</div>
              <div style={{ fontSize: 13, fontWeight: 600, color: "var(--yd-text)", fontFamily: "monospace" }}>{value}</div>
            </div>
          ))}
          {frontendBuildInfo?.error && (
            <div style={{ fontSize: 12, color: "var(--yd-text-muted)", gridColumn: "1 / -1" }}>Frontend build-info.json not found — this build predates the traceability change, or wasn't built via npm run build:production/staging.</div>
          )}
          {backendBuildInfo === null && (
            <div style={{ fontSize: 12, color: "var(--yd-text-muted)", gridColumn: "1 / -1" }}>Fetching backend build info…</div>
          )}
          {backendBuildInfo?.error && (
            <div style={{ fontSize: 12, color: "var(--yd-text-muted)", gridColumn: "1 / -1" }}>Backend unreachable — backend build info unavailable.</div>
          )}
        </div>
      </Card>

      {/* ── Feature Flags ─────────────────────────────────────────── */}
      <Card title="Feature Flags" icon="Shield">
        <div style={{ marginBottom: 8, fontSize: 12, color: "var(--yd-text-muted)" }}>
          Flags control which modules ship in each environment. Flip a flag in
          <code style={{ margin: "0 4px", fontSize: 11, background: "var(--yd-surface)", padding: "1px 5px", borderRadius: 4 }}>src/config/featureFlags.js</code>
          to promote a module from Yellow Dot (Development) → KUE BOXS Care (Production).
        </div>

        {[
          { group: "KUE BOXS Care (Production)", items: enabledInAll, color: "#059669", bg: "#ECFDF5" },
          { group: "Yellow Dot (Development) — pending promotion", items: stagingOnly,  color: "#D97706", bg: "#FFFBEB" },
          { group: "Coming soon — not yet built",          items: disabled,     color: "#9CA3AF", bg: "var(--yd-surface)" },
        ].map(({ group, items, color, bg }) => items.length > 0 && (
          <div key={group} style={{ marginBottom: 14 }}>
            <div style={{ fontSize: 11, fontWeight: 600, color, textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 6 }}>{group}</div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {items.map((flag) => (
                <span key={flag} style={{
                  fontSize: 11, padding: "2px 8px", borderRadius: 4,
                  background: bg, color, border: `1px solid ${color}30`,
                  fontFamily: "monospace", fontWeight: 500,
                }}>
                  {flag}
                </span>
              ))}
            </div>
          </div>
        ))}
      </Card>

      {/* ── Release Notes ─────────────────────────────────────────── */}
      <Card title="Release History" icon="Bell">
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {RELEASE_NOTES.map((rel) => (
            <div key={rel.version} style={{
              borderLeft: "3px solid",
              borderColor: rel.environment === "production" ? "#059669" : "#D97706",
              paddingLeft: 14,
            }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4, flexWrap: "wrap" }}>
                <span style={{ fontWeight: 700, fontSize: 14, color: "var(--yd-text)" }}>v{rel.version}</span>
                <span style={{
                  fontSize: 10, padding: "1px 7px", borderRadius: 10, fontWeight: 600, textTransform: "uppercase",
                  background: rel.environment === "production" ? "#ECFDF5" : "#FFFBEB",
                  color:      rel.environment === "production" ? "#059669" : "#D97706",
                }}>
                  {rel.environment}
                </span>
                <span style={{ fontSize: 12, color: "var(--yd-text-muted)" }}>{rel.date}</span>
                <span style={{ fontSize: 13, color: "var(--yd-text)", fontWeight: 500 }}>{rel.title}</span>
              </div>
              <ul style={{ margin: 0, paddingLeft: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 3 }}>
                {rel.changes.map((ch, i) => {
                  const meta = CHANGE_TYPE_META[ch.type] || CHANGE_TYPE_META.feature;
                  return (
                    <li key={i} style={{ display: "flex", alignItems: "baseline", gap: 7, fontSize: 12, color: "var(--yd-text-muted)" }}>
                      <span style={{
                        fontSize: 9, padding: "1px 5px", borderRadius: 3, fontWeight: 700,
                        textTransform: "uppercase", background: meta.color + "18", color: meta.color,
                        flexShrink: 0,
                      }}>
                        {meta.label}
                      </span>
                      {ch.text}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      </Card>
    </>
  );
}
