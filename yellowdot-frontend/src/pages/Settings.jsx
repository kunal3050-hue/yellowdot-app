/**
 * Settings.jsx — Yellow Dot full settings module
 * ───────────────────────────────────────────────
 * Sections: School Profile · Academic Year · Fee Settings ·
 * Attendance Rules · User Management · Role Permissions ·
 * Branding · Notifications · Parent App · Payment ·
 * Gate Config · About
 *
 * Staged Releases and Release & Build moved to the Platform Console
 * (/platform/releases, /platform/build): they describe the whole platform,
 * not one school.
 *
 * Developer role has unrestricted access to every section.
 * Admin/Center Admin can access all except Role Permissions.
 */

import { useState, useEffect, useCallback, useRef } from "react";
import { useAuth } from "../contexts/AuthContext";
import { useToast, Switch } from "../components/ui";
import settingsService, { DEFAULT_SETTINGS } from "../services/settingsService";
import staffService from "../services/staffService";
import { Link } from "react-router-dom";
import QRManagement from "./QRManagement";
import {
  ROLE_LABELS,
  isBypassRole,
} from "../config/permissions";
import { APP_ENV, APP_VERSION, PLATFORM_NAME, currentEnvMeta } from "../config/environment";
import { FLAGS } from "../config/featureFlags";
import InstallAppButton from "../components/InstallAppButton";
import languageService from "../services/languageService";

// ══════════════════════════════════════════════════════════════════
// ICONS  (lucide-react — KUE BOXS Design System v2)
// ══════════════════════════════════════════════════════════════════

import {
  Building, Calendar, CreditCard, Clock, Camera, Users, Shield, Palette,
  Bell, Smartphone, Wallet, Settings as SettingsIcon, Plus, Trash, Check,
  Info, Mail, Save, UserPlus, AlertTriangle, QrCode, GitBranch, Rocket, Languages,
} from "lucide-react";
import directImageUrl from "../utils/directImageUrl";

const IC = { w: 16, h: 16, sw: 1.75 };

const LUCIDE_ICONS = {
  Building, Calendar, CreditCard, Clock, Camera, Users, Shield, Palette,
  Bell, Smartphone, Wallet, Settings: SettingsIcon, Plus, Trash, Check,
  Info, Mail, Save, UserPlus, AlertTriangle, QrCode, GitBranch, Rocket, Languages,
};

const Icons = Object.fromEntries(
  Object.entries(LUCIDE_ICONS).map(([name, LucideIcon]) => [
    name,
    () => <LucideIcon width={IC.w} height={IC.h} strokeWidth={IC.sw} />,
  ])
);

// ══════════════════════════════════════════════════════════════════
// SECTIONS CONFIG
// ══════════════════════════════════════════════════════════════════

const SECTIONS = [
  { id: "school",        label: "School Profile",   icon: "Building",   desc: "Basic info, contact details, logo" },
  { id: "academic",      label: "Academic Year",    icon: "Calendar",   desc: "Year label, dates, and terms" },
  { id: "attendance",    label: "Attendance Rules", icon: "Clock",      desc: "Check-in windows and thresholds" },
  { id: "users",         label: "User Management",  icon: "Users",      desc: "Staff accounts and roles" },
  { id: "permissions",   label: "Role Permissions", icon: "Shield",     desc: "Access control matrix" },
  { id: "branding",      label: "Branding",         icon: "Palette",    desc: "Logo, colors, report styles" },
  { id: "notifications", label: "Notifications",    icon: "Bell",       desc: "Alerts and delivery channels" },
  { id: "parent",        label: "Parent App",       icon: "Smartphone", desc: "What parents can see and do" },
  { id: "languages",     label: "Languages",        icon: "Languages",  desc: "Languages families and staff can choose" },
  { id: "gate_config",  label: "Gate Configuration", icon: "QrCode",      desc: "QR codes for gate entry and check-in" },
  { id: "about",        label: "About",              icon: "Info",        desc: "App version and install options" },
];

// ══════════════════════════════════════════════════════════════════
// PARSE HELPERS  (sheets sends everything as strings)
// ══════════════════════════════════════════════════════════════════

const toBool = (v) => v === true || v === "true";
const toNum  = (v, def = 0) => { const n = Number(v); return isNaN(n) ? def : n; };
const toArr  = (v) => (typeof v === "string" && v ? v.split(",") : Array.isArray(v) ? v : []);
const toJSON = (v, def = []) => { try { return JSON.parse(v); } catch { return def; } };
const fromArr= (arr) => arr.join(",");

// ══════════════════════════════════════════════════════════════════
// SHARED SUB-COMPONENTS
// ══════════════════════════════════════════════════════════════════

/** Animated toggle switch */
/* The switch itself now lives in components/ui/Switch.jsx — same markup,
   same classes, one implementation for the whole app. */
const Toggle = Switch;

/** Single toggle row with label + optional subtitle */
function ToggleRow({ label, sub, checked, onChange, disabled }) {
  return (
    <div className="yd-toggle-row">
      <div className="yd-toggle-info">
        <div className="yd-toggle-label">{label}</div>
        {sub && <div className="yd-toggle-sub">{sub}</div>}
      </div>
      <Toggle checked={checked} onChange={onChange} disabled={disabled} />
    </div>
  );
}

/** Labelled text/select/textarea input */
function Field({ label, hint, children, span2 }) {
  return (
    <div className={`yd-stg-field${span2 ? " yd-stg-span2" : ""}`}>
      <label className="yd-stg-label">{label}</label>
      {children}
      {hint && <span className="yd-stg-hint">{hint}</span>}
    </div>
  );
}

/** Section wrapper card */
function Card({ title, icon, children }) {
  const I = icon ? Icons[icon] : null;
  return (
    <div className="yd-stg-card">
      {title && (
        <div className="yd-stg-card-hd">
          {I && <span className="yd-stg-card-hd-icon"><I /></span>}
          {title}
        </div>
      )}
      {children}
    </div>
  );
}

/** Section page header with save button */
function SectionHeader({ title, desc, dirty, saving, onSave, children }) {
  return (
    <div className="yd-stg-sec-hd">
      <div className="yd-stg-sec-info">
        <div className="yd-stg-sec-title">{title}</div>
        <div className="yd-stg-sec-desc">{desc}</div>
      </div>
      <div className="yd-stg-sec-actions">
        {children}
        {dirty && !saving && (
          <span className="yd-stg-dirty">● Unsaved</span>
        )}
        {onSave && (
          <button
            className="btn btn-primary btn-sm"
            onClick={onSave}
            disabled={saving}
          >
            {saving ? "Saving…" : "Save Changes"}
          </button>
        )}
      </div>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════════
// SECTION 1 — SCHOOL PROFILE
// ══════════════════════════════════════════════════════════════════

function SchoolSection({ data, onSave, saving }) {
  const [d, setD] = useState(() => ({ ...DEFAULT_SETTINGS.school, ...data }));
  const dirty = JSON.stringify(d) !== JSON.stringify({ ...DEFAULT_SETTINGS.school, ...data });
  const set = (k) => (e) => setD((p) => ({ ...p, [k]: e.target.value }));

  return (
    <>
      <SectionHeader
        title="School Profile"
        desc="Public-facing information about your school — shown on invoices and reports."
        dirty={dirty}
        saving={saving}
        onSave={() => onSave("school", d)}
      />

      <Card title="Identity" icon="Building">
        <div className="yd-stg-grid">
          <Field label="School Name" span2>
            <input className="yd-input" value={d.name} onChange={set("name")} placeholder="e.g. Sunshine Preschool" />
          </Field>
          <Field label="Tagline / Motto">
            <input className="yd-input" value={d.tagline} onChange={set("tagline")} placeholder="Where Little Minds Grow" />
          </Field>
          <Field label="Established Year">
            <input className="yd-input" type="number" value={d.establishedYear} onChange={set("establishedYear")} placeholder="2010" min="1900" max="2030" />
          </Field>
          <Field label="Principal Name">
            <input className="yd-input" value={d.principalName} onChange={set("principalName")} placeholder="Dr. Anita Sharma" />
          </Field>
          <Field label="Affiliation / Reg. Number">
            <input className="yd-input" value={d.affiliationNumber} onChange={set("affiliationNumber")} placeholder="CBSE / State Board number" />
          </Field>
          <Field label="Address" span2>
            <textarea
              className="yd-input"
              value={d.address}
              onChange={set("address")}
              rows={3}
              placeholder="123 MG Road, Bengaluru, Karnataka 560001"
              style={{ resize: "vertical" }}
            />
          </Field>
        </div>
      </Card>

      <Card title="Contact" icon="Mail">
        <div className="yd-stg-grid">
          <Field label="Phone">
            <input className="yd-input" type="tel" value={d.phone} onChange={set("phone")} placeholder="+91 98765 43210" />
          </Field>
          <Field label="Email">
            <input className="yd-input" type="email" value={d.email} onChange={set("email")} placeholder="admin@yellowdot.school" />
          </Field>
          <Field label="Website" span2>
            <input className="yd-input" type="url" value={d.website} onChange={set("website")} placeholder="https://yellowdot.school" />
          </Field>
        </div>
      </Card>

      <Card title="Logo" icon="Palette">
        <Field label="Logo URL" hint="A direct link to the image file. A Drive or Dropbox share link is converted for you.">
          <input className="yd-input" type="url" value={d.logoUrl} onChange={set("logoUrl")} placeholder="https://cdn.example.com/logo.png" />
        </Field>
        <LogoPreview url={d.logoUrl} fallbackLetter={(d.name || "S").charAt(0)} />
      </Card>
    </>
  );
}

// ══════════════════════════════════════════════════════════════════
// SECTION 2 — ACADEMIC YEAR
// ══════════════════════════════════════════════════════════════════

function AcademicSection({ data, onSave, saving }) {
  const [d, setD] = useState(() => ({ ...DEFAULT_SETTINGS.academic, ...data }));
  const dirty = JSON.stringify(d) !== JSON.stringify({ ...DEFAULT_SETTINGS.academic, ...data });
  const set = (k) => (e) => setD((p) => ({ ...p, [k]: e.target.value }));
  const terms = toNum(d.termCount, 2);

  return (
    <>
      <SectionHeader
        title="Academic Year"
        desc="Define the current year, its dates, and how it is divided into terms."
        dirty={dirty}
        saving={saving}
        onSave={() => onSave("academic", d)}
      />

      <Card title="Year" icon="Calendar">
        <div className="yd-stg-grid">
          <Field label="Year Label" hint='e.g. "2024-25"'>
            <input className="yd-input" value={d.yearLabel} onChange={set("yearLabel")} placeholder="2024-25" />
          </Field>
          <Field label="Number of Terms">
            <select className="yd-input" value={d.termCount} onChange={set("termCount")}>
              <option value="1">1 Term</option>
              <option value="2">2 Terms</option>
              <option value="3">3 Terms</option>
            </select>
          </Field>
          <Field label="Year Start Date">
            <input className="yd-input" type="date" value={d.startDate} onChange={set("startDate")} />
          </Field>
          <Field label="Year End Date">
            <input className="yd-input" type="date" value={d.endDate} onChange={set("endDate")} />
          </Field>
        </div>
      </Card>

      <Card title="Term Dates" icon="Calendar">
        <div className="yd-stg-grid">
          {[1, 2, 3].filter((t) => t <= terms).map((t) => (
            <div key={t} className="yd-stg-span2 yd-stg-grid" style={{ gridTemplateColumns: "auto 1fr 1fr", alignItems: "center", gap: 12 }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: "var(--yd-text-muted)", whiteSpace: "nowrap", paddingTop: 20 }}>Term {t}</span>
              <Field label={`Term ${t} Start`}>
                <input className="yd-input" type="date" value={d[`term${t}Start`]} onChange={set(`term${t}Start`)} />
              </Field>
              <Field label={`Term ${t} End`}>
                <input className="yd-input" type="date" value={d[`term${t}End`]} onChange={set(`term${t}End`)} />
              </Field>
            </div>
          ))}
        </div>
      </Card>
    </>
  );
}

// ══════════════════════════════════════════════════════════════════
// SECTION 3 — FEE SETTINGS
// ══════════════════════════════════════════════════════════════════

const PAYMENT_OPTIONS = [
  { id: "cash",          label: "Cash" },
  { id: "upi",           label: "UPI" },
  { id: "bank_transfer", label: "Bank Transfer" },
  { id: "cheque",        label: "Cheque" },
  { id: "card",          label: "Card" },
];



// ══════════════════════════════════════════════════════════════════
// SECTION 4 — ATTENDANCE RULES
// ══════════════════════════════════════════════════════════════════

const DAYS = [
  { id: "mon", label: "Mo" },
  { id: "tue", label: "Tu" },
  { id: "wed", label: "We" },
  { id: "thu", label: "Th" },
  { id: "fri", label: "Fr" },
  { id: "sat", label: "Sa" },
  { id: "sun", label: "Su" },
];

function AttendanceSection({ data, onSave, saving }) {
  const [d, setD] = useState(() => ({ ...DEFAULT_SETTINGS.attendance, ...data }));
  const dirty = JSON.stringify(d) !== JSON.stringify({ ...DEFAULT_SETTINGS.attendance, ...data });
  const set = (k) => (e) => setD((p) => ({ ...p, [k]: e.target.value }));

  const workingDays = toArr(d.workingDays);
  const toggleDay = (id) => {
    const next = workingDays.includes(id) ? workingDays.filter((x) => x !== id) : [...workingDays, id];
    setD((p) => ({ ...p, workingDays: fromArr(next) }));
  };

  const pct = toNum(d.minAttendancePercent, 75);

  return (
    <>
      <SectionHeader
        title="Attendance Rules"
        desc="Define working days, check-in windows, late thresholds, and minimum attendance."
        dirty={dirty}
        saving={saving}
        onSave={() => onSave("attendance", d)}
      />

      <Card title="Working Days" icon="Calendar">
        <label className="yd-stg-label" style={{ display: "block", marginBottom: 10 }}>Select school working days</label>
        <div className="yd-days-row">
          {DAYS.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              className={`yd-day-pill${workingDays.includes(id) ? " on" : ""}`}
              onClick={() => toggleDay(id)}
            >
              {label}
            </button>
          ))}
        </div>
      </Card>

      <Card title="Check-In Windows" icon="Clock">
        <div className="yd-stg-grid">
          <Field label="Check-In Opens" hint="QR scanner and manual mark enabled from this time">
            <input className="yd-input" type="time" value={d.checkinOpens} onChange={set("checkinOpens")} />
          </Field>
          <Field label="Late Arrival After" hint="Students arriving after this time are marked Late">
            <input className="yd-input" type="time" value={d.lateAfter} onChange={set("lateAfter")} />
          </Field>
          <Field label="Absent After" hint="No check-in after this time counts as Absent">
            <input className="yd-input" type="time" value={d.absentAfter} onChange={set("absentAfter")} />
          </Field>
          <Field label="Early Leave Before" hint="Check-out before this time is flagged as Early Leave">
            <input className="yd-input" type="time" value={d.earlyLeaveBefore} onChange={set("earlyLeaveBefore")} />
          </Field>
        </div>
      </Card>

      <Card title="Attendance Threshold" icon="Check">
        <Field label="Minimum Attendance %" hint="Students below this level get a low-attendance alert">
          <div className="yd-stg-range-row" style={{ marginTop: 6 }}>
            <input
              className="yd-stg-range"
              type="range"
              min="50"
              max="100"
              step="5"
              value={pct}
              onChange={(e) => setD((p) => ({ ...p, minAttendancePercent: e.target.value }))}
            />
            <span className="yd-stg-range-val">{pct}%</span>
          </div>
        </Field>
      </Card>
    </>
  );
}

// ══════════════════════════════════════════════════════════════════
// SECTION 6 — USER MANAGEMENT  (read-only; people are managed on Employees)
// ══════════════════════════════════════════════════════════════════
//
// This used to be a second place to invite people and change roles. It wrote
// only to logins (users/*): an invite made a profile with no employee record
// (and no sign-in account), and a role changed here never reached the
// employee, so the two drifted. Employees is now the one place a person, their
// login and their role are managed; this list stays as an overview of who can
// sign in, with a way to the employee behind each login.

function UserRow({ user, staffId }) {
  const initials = (user.name || user.email || "?")
    .split(" ").map((w) => w[0]).filter(Boolean).slice(0, 2).join("").toUpperCase();

  return (
    <tr>
      <td>
        <div className="yd-usr-name-cell">
          {user.photoUrl
            ? <img src={user.photoUrl} style={{ width: 28, height: 28, borderRadius: 7, objectFit: "cover" }} alt="" onError={(e) => { e.target.style.display = "none"; }} />
            : <span className="yd-usr-avatar">{initials}</span>
          }
          <div>
            <div className="yd-usr-name">{user.name || "—"}</div>
            <div className="yd-usr-email">{user.email}</div>
          </div>
        </div>
      </td>
      <td style={{ fontSize: 13 }}>{ROLE_LABELS[user.role] || user.role || "—"}</td>
      <td>
        <span className={`yd-usr-status ${user.status === "inactive" ? "inactive" : "active"}`}>
          {user.status === "inactive" ? "Inactive" : "Active"}
        </span>
      </td>
      <td>
        {staffId
          ? <Link className="yd-usr-action-btn" to={`/staff/employees/${encodeURIComponent(staffId)}`}>Open employee</Link>
          : <span style={{ fontSize: 12, color: "var(--yd-text-muted)" }}>No employee linked</span>}
      </td>
    </tr>
  );
}

function UsersSection() {
  const [users, setUsers]     = useState([]);
  const [staffByUid, setStaffByUid] = useState({});
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      // The endpoint answers { success, users } — the old screen treated that
      // object as the list, so it always showed "No staff users found".
      settingsService.getUsers().then(r => r?.users || []).catch(() => []),
      staffService.getAll().then(r => r?.staff || r || []).catch(() => []),
    ]).then(([u, staff]) => {
      setUsers((u || []).filter(x => x.role !== "parent"));
      const map = {};
      for (const s of Array.isArray(staff) ? staff : []) if (s.linkedUserId) map[s.linkedUserId] = s.staffId;
      setStaffByUid(map);
    }).finally(() => setLoading(false));
  }, []);

  return (
    <>
      <SectionHeader
        title="User Management"
        desc="Everyone who can sign in to the staff app."
        dirty={false}
        saving={false}
      >
        <Link className="btn btn-primary btn-sm" to="/staff/employees">Manage on Employees</Link>
      </SectionHeader>

      <div style={{ fontSize: 13, color: "var(--yd-text-soft)", background: "var(--yd-bg-sunken)", border: "1px solid var(--yd-border)", borderRadius: 10, padding: "10px 14px", marginBottom: 14 }}>
        To add someone, change their role, or turn off their sign-in, open them on <Link to="/staff/employees">Employees</Link>.
        What each role can open is set on <Link to="/roles-permissions">Roles &amp; Permissions</Link>.
      </div>

      <Card>
        {loading ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {[1, 2, 3].map((i) => <div key={i} className="yd-stg-skeleton" style={{ height: 48 }} />)}
          </div>
        ) : users.length === 0 ? (
          <div style={{ textAlign: "center", padding: "32px 16px", color: "var(--yd-text-muted)", fontSize: 13 }}>
            No staff logins found.
          </div>
        ) : (
          <div className="yd-usr-table-wrap">
            <table className="yd-usr-table">
              <thead>
                <tr>
                  <th>Name / Email</th>
                  <th>Role</th>
                  <th>Status</th>
                  <th>Employee</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u, i) => (
                  <UserRow key={u.userId || u.id || i} user={u} staffId={staffByUid[u.userId || u.id]} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}

// ══════════════════════════════════════════════════════════════════
// SECTION 7 — ROLE PERMISSIONS  (pointer to the real editor)
// ══════════════════════════════════════════════════════════════════
//
// This was a second permission matrix, seeded from the static
// ROLE_PERMISSIONS and saved to the settings document — which nothing on the
// backend reads. Edits here looked saved and changed nobody's access. The
// matrix that authorization actually uses is on Roles & Permissions.

function PermissionsSection() {
  return (
    <>
      <SectionHeader title="Role Permissions" desc="What each role can open." dirty={false} saving={false}>
        <Link className="btn btn-primary btn-sm" to="/roles-permissions">Open Roles &amp; Permissions</Link>
      </SectionHeader>
      <Card>
        <div style={{ fontSize: 13, color: "var(--yd-text-soft)", lineHeight: 1.6 }}>
          Role access is edited on <Link to="/roles-permissions">Roles &amp; Permissions</Link>, the one place
          the app reads it from. Give a person a role on their page under <Link to="/staff/employees">Employees</Link>.
        </div>
      </Card>
    </>
  );
}

// ══════════════════════════════════════════════════════════════════
// SECTION 8 — BRANDING
// ══════════════════════════════════════════════════════════════════

const ACCENT_COLORS = [
  { hex: "#F4C400", label: "Default Yellow" },
  { hex: "#F97316", label: "Warm Orange" },
  { hex: "#22C55E", label: "Success Green" },
  { hex: "#3B82F6", label: "Blue" },
  { hex: "#8B5CF6", label: "Purple" },
  { hex: "#EC4899", label: "Pink" },
  { hex: "#1E1E1E", label: "Charcoal" },
];

function BrandingSection({ data, onSave, saving }) {
  const [d, setD] = useState(() => ({ ...DEFAULT_SETTINGS.branding, ...data }));
  const dirty = JSON.stringify(d) !== JSON.stringify({ ...DEFAULT_SETTINGS.branding, ...data });
  const set = (k) => (e) => setD((p) => ({ ...p, [k]: e.target.value }));

  return (
    <>
      <SectionHeader
        title="Branding"
        desc="Customize your logo, accent color, and report styles."
        dirty={dirty}
        saving={saving}
        onSave={() => onSave("branding", d)}
      />

      <Card title="Logo & Favicon" icon="Palette">
        <div className="yd-stg-grid">
          <Field label="Logo URL" hint="A direct link to the image file; share links are converted">
            <input className="yd-input" type="url" value={d.logoUrl} onChange={set("logoUrl")} placeholder="https://cdn.example.com/logo.png" />
          </Field>
          <Field label="Favicon URL" hint="Browser tab icon">
            <input className="yd-input" type="url" value={d.faviconUrl} onChange={set("faviconUrl")} placeholder="https://cdn.example.com/favicon.ico" />
          </Field>
        </div>
        <LogoPreview url={d.logoUrl} />
      </Card>

      <Card title="Accent Color" icon="Palette">
        <div className="yd-stg-info-banner" style={{ marginBottom: 14 }}>
          <Icons.Info />
          <span>Accent color is applied to buttons, highlights, and report headings. Full theme customization will be in a future update.</span>
        </div>
        <label className="yd-stg-label" style={{ display: "block", marginBottom: 10 }}>Choose accent color</label>
        <div className="yd-color-swatch">
          {ACCENT_COLORS.map(({ hex, label }) => (
            <button
              key={hex}
              type="button"
              className={`yd-color-chip${d.accentColor === hex ? " selected" : ""}`}
              style={{ background: hex }}
              title={label}
              onClick={() => setD((p) => ({ ...p, accentColor: hex }))}
            />
          ))}
        </div>
      </Card>

      <Card title="Report Text" icon="Settings">
        <div className="yd-stg-grid yd-stg-grid-1">
          <Field label="Report Header" hint="Appears at the top of PDF reports and invoices">
            <input className="yd-input" value={d.reportHeader} onChange={set("reportHeader")} placeholder="e.g. Sunshine Preschool" />
          </Field>
          <Field label="School Motto" hint="Displayed below header on formal documents">
            <input className="yd-input" value={d.motto} onChange={set("motto")} placeholder="Where Little Minds Grow" />
          </Field>
          <Field label="Report Footer" hint="Appears at the bottom of each invoice">
            <textarea
              className="yd-input"
              value={d.reportFooter}
              onChange={set("reportFooter")}
              rows={2}
              style={{ resize: "vertical" }}
              placeholder="Thank you for trusting us with your child's education."
            />
          </Field>
        </div>
      </Card>
    </>
  );
}

// ══════════════════════════════════════════════════════════════════
// SECTION 9 — NOTIFICATIONS
// ══════════════════════════════════════════════════════════════════

const NOTIF_EVENTS = [
  { id: "attendance",    label: "Attendance Marked",       sub: "When a student is checked in or out" },
  { id: "pickup",        label: "Pickup Notification",     sub: "When a student is picked up" },
  { id: "lowAttendance", label: "Low Attendance Alert",    sub: `When attendance drops below threshold` },
];

const CHANNELS = [
  { id: "Email",     label: "Email" },
  { id: "Whatsapp",  label: "WhatsApp" },
  { id: "Sms",       label: "SMS" },
];

function NotifSection({ data, onSave, saving }) {
  const [d, setD] = useState(() => ({ ...DEFAULT_SETTINGS.notifications, ...data }));
  const dirty = JSON.stringify(d) !== JSON.stringify({ ...DEFAULT_SETTINGS.notifications, ...data });
  const key = (event, ch) => `${event}${ch}`;
  const toggle = (k) => (v) => setD((p) => ({ ...p, [k]: String(v) }));

  return (
    <>
      <SectionHeader
        title="Notification Settings"
        desc="Choose which events trigger notifications and through which channels."
        dirty={dirty}
        saving={saving}
        onSave={() => onSave("notifications", d)}
      />

      <div className="yd-stg-info-banner">
        <Icons.Info />
        <span>Channel delivery requires backend configuration of SMS/WhatsApp provider. Email uses the configured SMTP server.</span>
      </div>

      <Card>
        <div className="yd-notif-matrix">
          {/* Header row */}
          <div className="yd-notif-matrix-hd" style={{ textAlign: "left" }}>Event</div>
          {CHANNELS.map((ch) => (
            <div key={ch.id} className="yd-notif-matrix-hd">{ch.label}</div>
          ))}

          {/* Event rows */}
          {NOTIF_EVENTS.map((ev) => (
            <>
              <div key={ev.id + "_label"} className="yd-notif-event">
                <div>
                  <div style={{ fontWeight: 500, color: "var(--yd-text)" }}>{ev.label}</div>
                  <div style={{ fontSize: 11, color: "var(--yd-text-muted)", marginTop: 1 }}>{ev.sub}</div>
                </div>
              </div>
              {CHANNELS.map((ch) => (
                <div key={ev.id + ch.id} className="yd-notif-cell">
                  <Toggle
                    checked={toBool(d[key(ev.id, ch.id)])}
                    onChange={toggle(key(ev.id, ch.id))}
                  />
                </div>
              ))}
            </>
          ))}
        </div>
      </Card>
    </>
  );
}

// ══════════════════════════════════════════════════════════════════
// SECTION 10 — PARENT APP CONTROLS
// ══════════════════════════════════════════════════════════════════

const PARENT_TOGGLES = [
  { key: "showAttendance",     label: "Attendance History",    sub: "Parents can view their child's daily attendance record" },
  { key: "showFoodMenu",       label: "Food Menu",             sub: "Display today's and weekly food menu" },
  { key: "showNapLog",         label: "Nap Log",               sub: "Show nap times and durations for the day" },
  { key: "showSiblingInfo",    label: "Sibling Information",   sub: "Show enrolled siblings on the parent portal" },
  { key: "allowCheckinSelfie", label: "Check-In Selfie",       sub: "Require parent selfie photo during check-in" },
  { key: "showPickupHistory",  label: "Pickup History",        sub: "Show pickup log with timestamps and authorizer" },
  { key: "parentNotifications","label": "Push Notifications",  sub: "Enable real-time push notifications for parents" },
];

function ParentSection({ data, onSave, saving }) {
  const [d, setD] = useState(() => ({ ...DEFAULT_SETTINGS.parent, ...data }));
  const dirty = JSON.stringify(d) !== JSON.stringify({ ...DEFAULT_SETTINGS.parent, ...data });
  const toggle = (k) => (v) => setD((p) => ({ ...p, [k]: String(v) }));

  return (
    <>
      <SectionHeader
        title="Parent App Controls"
        desc="Manage what parents can see and do through the parent portal."
        dirty={dirty}
        saving={saving}
        onSave={() => onSave("parent", d)}
      />

      <Card title="Visibility & Permissions" icon="Smartphone">
        {PARENT_TOGGLES.map(({ key: k, label, sub }) => (
          <ToggleRow
            key={k}
            label={label}
            sub={sub}
            checked={toBool(d[k])}
            onChange={toggle(k)}
          />
        ))}
      </Card>
    </>
  );
}


// ══════════════════════════════════════════════════════════════════
// SECTION — LANGUAGES  (module 62)
// ══════════════════════════════════════════════════════════════════
//
// Which languages this school offers, and the one people see before they
// choose. Stored per school by /api/languages/school, not in the shared
// settings sections. English is always offered. Each person then picks their
// own from their profile; a school that offers only English shows no picker.

const LANGUAGE_MANAGERS = ["admin", "center_admin", "center_owner"];

function LanguagesSection({ role }) {
  const { show: toast } = useToast();
  const canEdit = isBypassRole(role) || LANGUAGE_MANAGERS.includes(role);
  const [all,     setAll]     = useState(null);   // [{ code, name, nativeName }]
  const [saved,   setSaved]   = useState(null);   // { enabled, default }
  const [draft,   setDraft]   = useState(null);
  const [error,   setError]   = useState("");
  const [saving,  setSaving]  = useState(false);

  useEffect(() => {
    if (!canEdit) return;
    languageService.getSchool()
      .then(({ languages, school }) => { setAll(languages); setSaved(school); setDraft(school); })
      .catch(() => setError("Could not load the school's languages. Check your connection and reload."));
  }, [canEdit]);

  const dirty = !!draft && JSON.stringify(draft) !== JSON.stringify(saved);

  function toggle(code, on) {
    setDraft(d => {
      const enabled = on ? [...d.enabled, code] : d.enabled.filter(c => c !== code);
      return { enabled, default: enabled.includes(d.default) ? d.default : "en" };
    });
  }

  async function save() {
    setSaving(true);
    try {
      const { school } = await languageService.saveSchool(draft);
      setSaved(school); setDraft(school);
      toast("Languages saved", "success");
    } catch (err) {
      toast(err.response?.data?.error || "Could not save the languages. Please try again.", "error");
    }
    setSaving(false);
  }

  return (
    <>
      <SectionHeader
        title="Languages"
        desc="Choose the languages parents and staff can use the app in. Each person picks their own from their profile."
        dirty={dirty}
        saving={saving}
        onSave={canEdit && draft ? save : undefined}
      />

      {!canEdit ? (
        <Card title="Offered languages" icon="Languages">
          <p className="yd-stg-hint" style={{ margin: 0 }}>Only a school admin can change which languages are offered.</p>
        </Card>
      ) : error ? (
        <Card title="Offered languages" icon="Languages">
          <p className="yd-stg-hint" role="alert" style={{ margin: 0 }}>{error}</p>
        </Card>
      ) : !draft ? (
        <SettingsSkeleton />
      ) : (
        <>
          <Card title="Offered languages" icon="Languages">
            {all.map(l => (
              <ToggleRow
                key={l.code}
                label={l.code === "en" ? "English" : `${l.nativeName} · ${l.name}`}
                sub={l.code === "en" ? "Always offered" : undefined}
                checked={draft.enabled.includes(l.code)}
                disabled={l.code === "en"}
                onChange={on => toggle(l.code, on)}
              />
            ))}
          </Card>

          <Card title="Default language" icon="Smartphone">
            <Field label="Shown to people who have not chosen one" hint="Anyone can still switch to another offered language from their profile.">
              <select
                className="yd-input"
                value={draft.default}
                onChange={e => setDraft(d => ({ ...d, default: e.target.value }))}
              >
                {draft.enabled.map(code => {
                  const l = all.find(x => x.code === code);
                  return <option key={code} value={code}>{l ? (code === "en" ? l.name : `${l.nativeName} · ${l.name}`) : code}</option>;
                })}
              </select>
            </Field>
            <p className="yd-stg-hint" style={{ margin: "8px 0 0" }}>
              Translation is rolling out screen by screen. Screens not yet translated stay in English.
            </p>
          </Card>
        </>
      )}
    </>
  );
}

// ══════════════════════════════════════════════════════════════════
// SECTION 12 — GATE CONFIGURATION
// ══════════════════════════════════════════════════════════════════

function GateConfigSection() {
  return (
    <>
      <SectionHeader
        title="Gate Configuration"
        desc="Generate and manage QR codes for your school gates."
      />
      <QRManagement embedded />
    </>
  );
}

// ══════════════════════════════════════════════════════════════════
// SECTION — ABOUT  (all roles)
// ══════════════════════════════════════════════════════════════════

function AboutSection() {
  return (
    <>
      <SectionHeader
        title="About"
        desc={`Version info and install options for ${PLATFORM_NAME}.`}
      />

      <Card title={PLATFORM_NAME} icon="Info">
        <div style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 18 }}>
          <img
            src="/icons/pwa-192x192.png"
            alt=""
            style={{ width: 56, height: 56, borderRadius: 14, boxShadow: "var(--yd-shadow-sm)" }}
          />
          <div>
            <div style={{ fontSize: 15, fontWeight: 700, color: "var(--yd-charcoal)" }}>
              {PLATFORM_NAME}
            </div>
            <div style={{ fontSize: 12, color: "var(--yd-text-muted)" }}>
              Version {APP_VERSION}
            </div>
          </div>
        </div>

        <InstallAppButton variant="card" showInstalledStatus />
      </Card>
    </>
  );
}

// ══════════════════════════════════════════════════════════════════
// LOADING SKELETON
// ══════════════════════════════════════════════════════════════════

function SettingsSkeleton() {
  return (
    <div>
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: 24, paddingBottom: 18, borderBottom: "1px solid var(--yd-border-light)" }}>
        <div>
          <div className="yd-stg-skeleton" style={{ height: 22, width: 180, marginBottom: 8 }} />
          <div className="yd-stg-skeleton" style={{ height: 14, width: 280 }} />
        </div>
        <div className="yd-stg-skeleton" style={{ height: 32, width: 110 }} />
      </div>
      {[1, 2].map((i) => (
        <div key={i} className="yd-stg-card" style={{ marginBottom: 14 }}>
          <div className="yd-stg-skeleton" style={{ height: 16, width: 120, marginBottom: 16 }} />
          <div className="yd-stg-grid">
            {[1, 2, 3, 4].map((j) => (
              <div key={j}>
                <div className="yd-stg-skeleton" style={{ height: 10, width: 80, marginBottom: 6 }} />
                <div className="yd-stg-skeleton" style={{ height: 36 }} />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

// ══════════════════════════════════════════════════════════════════
// MAIN SETTINGS PAGE
// ══════════════════════════════════════════════════════════════════

/**
 * The logo preview.
 *
 * It used to hide the <img> on error and leave the caption behind, so a URL
 * that serves a web page instead of an image - which is what every Google
 * Drive "Share" link does - looked indistinguishable from no logo at all. A
 * school filled this in correctly by its own lights and the logo was missing
 * from every printed receipt, with nothing on screen to say why.
 *
 * Now it previews the normalised URL that will actually be used, and says so
 * when the image will not load.
 */
function LogoPreview({ url, fallbackLetter = "S" }) {
  // Which URL failed, rather than a boolean plus an effect to reset it: this
  // re-arms by itself the moment the field changes, and costs no render.
  const [failedSrc, setFailedSrc] = useState("");
  const src = directImageUrl(url);
  const failed = Boolean(src) && failedSrc === src;

  if (!url) {
    return (
      <div className="yd-stg-logo-preview">
        <div className="yd-stg-logo-placeholder">{fallbackLetter}</div>
        <span className="yd-stg-logo-label">No logo set - a placeholder mark is used instead.</span>
      </div>
    );
  }

  return (
    <div className="yd-stg-logo-preview" style={{ marginTop: 12 }}>
      {failed
        ? <div className="yd-stg-logo-placeholder">!</div>
        : <img src={src} alt="Logo" className="yd-stg-logo-img" onError={() => setFailedSrc(src)} />}
      <span className="yd-stg-logo-label">
        {failed
          ? "That link does not load as an image, so documents fall back to a placeholder. Drive and Dropbox share links are converted automatically; anything else has to be a direct link to the image file itself."
          : src !== url
            ? "Logo preview - the share link is converted to a direct image link for invoices and reports."
            : "Logo preview - will be used on invoices and report headers."}
      </span>
    </div>
  );
}

export default function Settings() {
  const { role, devRole, isDeveloper, canDo } = useAuth();
  const { show: toast } = useToast();

  const effectiveRole = devRole || role;
  // Allow edit if bypass role OR if the role matrix grants settings.edit
  const isFullAccess  = isBypassRole(effectiveRole) || isDeveloper || canDo("settings", "edit");

  const [activeId,  setActiveId]  = useState("school");
  const [settings,  setSettings]  = useState(null);   // null = loading
  const [saving,    setSaving]    = useState(false);

  // Load all settings on mount
  useEffect(() => {
    settingsService.getAll().then(setSettings);
  }, []);

  // Save a single section
  const handleSave = useCallback(async (section, data) => {
    setSaving(true);
    try {
      await settingsService.save(section, data);
      setSettings((prev) => ({ ...prev, [section]: data }));
      toast("Settings saved successfully", "success");
    } catch (err) {
      toast(err.message || "Failed to save — check backend connectivity", "error");
    }
    setSaving(false);
  }, [toast]);

  // Render the active section component
  const renderSection = () => {
    if (!settings) return <SettingsSkeleton />;
    const props = { data: settings[activeId] || {}, onSave: handleSave, saving, isBypass: isFullAccess };
    switch (activeId) {
      case "school":        return <SchoolSection      {...props} />;
      case "academic":      return <AcademicSection    {...props} />;
      case "attendance":    return <AttendanceSection  {...props} />;
      case "users":         return <UsersSection       isBypass={isFullAccess} />;
      case "permissions":   return <PermissionsSection isBypass={isFullAccess} />;
      case "branding":      return <BrandingSection    {...props} />;
      case "notifications": return <NotifSection       {...props} />;
      case "parent":        return <ParentSection      {...props} />;
      case "languages":     return <LanguagesSection   role={effectiveRole} />;
      case "gate_config":   return <GateConfigSection />;
      case "about":         return <AboutSection />;
      default:              return null;
    }
  };

  return (
    <div className="yd-stg-shell">

      {/* ── Left sidebar nav ─────────────────────────────────────── */}
      <nav className="yd-stg-nav">
        <div className="yd-stg-nav-hd">
          <div className="yd-stg-nav-title">Settings</div>
          <div className="yd-stg-nav-sub" style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            System configuration
            {isDeveloper && (
              <span style={{
                fontSize: 9, padding: "1px 6px", borderRadius: 10, fontWeight: 700,
                textTransform: "uppercase", letterSpacing: "0.05em",
                background: currentEnvMeta.bg, color: currentEnvMeta.color,
                border: `1px solid ${currentEnvMeta.border}`,
              }}>
                {currentEnvMeta.label}
              </span>
            )}
          </div>
        </div>

        <div className="yd-stg-nav-list">
          {SECTIONS.filter((sec) => !sec.developerOnly || isDeveloper).map((sec, idx) => {
            const I = Icons[sec.icon];
            // Separator before User Management group
            const needsSep = idx === 5;
            return (
              <div key={sec.id} style={{ display: "contents" }}>
                {needsSep && <div className="yd-stg-nav-sep" />}
                <button
                  className={`yd-stg-nav-btn${activeId === sec.id ? " active" : ""}`}
                  onClick={() => setActiveId(sec.id)}
                >
                  <span className="yd-stg-nav-icon">{I && <I />}</span>
                  {sec.label}
                </button>
              </div>
            );
          })}
        </div>
      </nav>

      {/* ── Right content pane ───────────────────────────────────── */}
      <div className="yd-stg-content">
        <div className="yd-stg-inner">
          {renderSection()}
        </div>
      </div>

    </div>
  );
}
