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

import { Fragment, cloneElement, isValidElement, useCallback, useEffect, useId, useRef, useState } from "react";
import { useAuth } from "../contexts/AuthContext";
import { useToast, Switch, Button } from "../components/ui";
import settingsService, { DEFAULT_SETTINGS } from "../services/settingsService";
import { changedKeys, normaliseSection, validateSection } from "./settingsForm";
import staffService from "../services/staffService";
import { Link, useSearchParams } from "react-router-dom";
import QRManagement from "./QRManagement";
import {
  ROLE_LABELS,
  isBypassRole,
} from "../config/permissions";
import { APP_VERSION, PLATFORM_NAME, currentEnvMeta } from "../config/environment";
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

const SECTION_GROUPS = [
  { label: "School",        ids: ["school", "branding", "academic", "attendance"] },
  { label: "Access",        ids: ["users", "permissions", "gate_config"] },
  { label: "Communication", ids: ["notifications", "parent", "languages"] },
  { label: "App",           ids: ["about"] },
];

// ══════════════════════════════════════════════════════════════════
// PARSE HELPERS  (sheets sends everything as strings)
// ══════════════════════════════════════════════════════════════════

const toBool = (v) => v === true || v === "true";
const toNum  = (v, def = 0) => { const n = Number(v); return isNaN(n) ? def : n; };
const toArr  = (v) => (typeof v === "string" && v ? v.split(",") : Array.isArray(v) ? v : []);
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
      <Toggle checked={checked} onChange={onChange} disabled={disabled} label={label} />
    </div>
  );
}

/** Labelled text/select/textarea input */
function Field({ label, hint, error, required, children, span2 }) {
  const id     = useId();
  const noteId = `${id}-note`;
  // Only real form controls take the label; a composed child (the range row)
  // names its own input.
  const isControl = isValidElement(children) && ["input", "select", "textarea"].includes(children.type);
  const control = isControl
    ? cloneElement(children, {
        id,
        "aria-invalid":     error ? true : undefined,
        "aria-required":    required || undefined,
        "aria-describedby": error || hint ? noteId : undefined,
        className: `${children.props.className || ""}${error ? " error" : ""}`,
      })
    : children;

  return (
    <div className={`yd-stg-field${span2 ? " yd-stg-span2" : ""}`}>
      <label className="yd-stg-label" htmlFor={isControl ? id : undefined}>
        {label}{required && <span className="yd-stg-req" aria-hidden="true"> *</span>}
      </label>
      {control}
      {(error || hint) && (
        <span id={noteId} className={error ? "yd-stg-error" : "yd-stg-hint"}>{error || hint}</span>
      )}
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

/** Section page header. Saving lives in SaveBar, which stays in view. */
function SectionHeader({ title, desc, children }) {
  return (
    <div className="yd-stg-sec-hd">
      <div className="yd-stg-sec-info">
        <h2 className="yd-stg-sec-title">{title}</h2>
        <p className="yd-stg-sec-desc">{desc}</p>
      </div>
      {children && <div className="yd-stg-sec-actions">{children}</div>}
    </div>
  );
}

/** Appears once something has changed, and stays in view while scrolling. */
function SaveBar({ saving, invalid = false, onSave, onDiscard }) {
  return (
    <div className="yd-stg-savebar" role="region" aria-label="Unsaved changes">
      <span className="yd-stg-savebar-text" role="status">
        {invalid ? "Fix the highlighted fields to save" : "Unsaved changes"}
      </span>
      <Button variant="outline" size="sm" onClick={onDiscard} disabled={saving}>Discard</Button>
      <Button variant="primary" size="sm" onClick={onSave} loading={saving}>Save changes</Button>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════════
// SECTION 1 — SCHOOL PROFILE
// ══════════════════════════════════════════════════════════════════

/**
 * The top of an invoice, as the details on this page will print it.
 *
 * Same precedence as getLetterhead() in the backend's billingService: the
 * Branding tab's report header and logo win over the ones here. Saying so
 * matters, because otherwise a school edits its name and the invoice does not
 * change.
 */
function LetterheadPreview({ school, branding }) {
  const [failedSrc, setFailedSrc] = useState("");
  const header  = (branding.reportHeader || "").trim();
  const name    = header || (school.name || "").trim();
  const logo    = directImageUrl((branding.logoUrl || "").trim() || school.logoUrl);
  const lines   = [school.address, school.phone, school.email, school.website].map(v => (v || "").trim()).filter(Boolean);
  const nameOverridden = header && header !== (school.name || "").trim();
  const logoOverridden = (branding.logoUrl || "").trim() && branding.logoUrl.trim() !== (school.logoUrl || "").trim();

  return (
    <aside className="yd-stg-preview" aria-label="Invoice preview">
      <div className="yd-stg-preview-title">On your invoices</div>
      <div className="yd-stg-paper">
        <div className="yd-stg-paper-hd">
          {logo && failedSrc !== logo
            ? <img src={logo} alt="" onError={() => setFailedSrc(logo)} />
            : <span className="yd-stg-logo-placeholder">{(name || "S").charAt(0).toUpperCase()}</span>}
          <strong>{name || "Your school name"}</strong>
        </div>
        {lines.map((line, i) => <p key={i}>{line}</p>)}
        <div className="yd-stg-paper-lines" aria-hidden="true"><span /><span /><span /></div>
      </div>
      {(nameOverridden || logoOverridden) && (
        <p className="yd-stg-hint">
          The {nameOverridden && logoOverridden ? "name and logo come" : nameOverridden ? "name comes" : "logo comes"} from{" "}
          <Link to="/settings?section=branding">Branding</Link>, which is used ahead of this page.
        </p>
      )}
      <p className="yd-stg-hint">Tagline, principal, year and registration number are kept on file and not printed.</p>
    </aside>
  );
}

function SchoolSection({ d, setD, errors, branding }) {
  const set = (k) => (e) => setD((p) => ({ ...p, [k]: e.target.value }));

  return (
    <>
      <SectionHeader
        title="School Profile"
        desc="Your school's name, contact details and logo, as families see them on invoices and receipts."
      />

      <div className="yd-stg-split">
      <div>
      <Card title="Identity" icon="Building">
        <div className="yd-stg-grid">
          <Field label="School Name" span2 required error={errors.name}>
            <input className="yd-input" value={d.name} onChange={set("name")} placeholder="e.g. Sunshine Preschool" />
          </Field>
          <Field label="Tagline / Motto">
            <input className="yd-input" value={d.tagline} onChange={set("tagline")} placeholder="e.g. Where Little Minds Grow" />
          </Field>
          <Field label="Established Year" error={errors.establishedYear}>
            <input className="yd-input" inputMode="numeric" maxLength={4} value={d.establishedYear} onChange={set("establishedYear")} placeholder="e.g. 2016" />
          </Field>
          <Field label="Principal Name">
            <input className="yd-input" value={d.principalName} onChange={set("principalName")} placeholder="e.g. Anita Sharma" />
          </Field>
          <Field label="Affiliation / Reg. Number">
            <input className="yd-input" value={d.affiliationNumber} onChange={set("affiliationNumber")} placeholder="If your school has one" />
          </Field>
          <Field label="Address" span2>
            <textarea
              className="yd-input"
              value={d.address}
              onChange={set("address")}
              rows={3}
              placeholder="Building, street, area, city and PIN code"
              style={{ resize: "vertical" }}
            />
          </Field>
        </div>
      </Card>

      <Card title="Contact" icon="Mail">
        <div className="yd-stg-grid">
          <Field label="Phone" error={errors.phone}>
            <input className="yd-input" type="tel" autoComplete="off" value={d.phone} onChange={set("phone")} placeholder="+91 98765 43210" />
          </Field>
          <Field label="Email" error={errors.email}>
            <input className="yd-input" type="email" autoComplete="off" value={d.email} onChange={set("email")} placeholder="hello@yourschool.com" />
          </Field>
          <Field label="Website" span2 error={errors.website}>
            <input className="yd-input" type="url" value={d.website} onChange={set("website")} placeholder="www.yourschool.com" />
          </Field>
        </div>
      </Card>

      <Card title="Logo" icon="Palette">
        <Field label="Logo URL" error={errors.logoUrl} hint="Paste a link to the image. Google Drive and Dropbox share links work too.">
          <input className="yd-input" type="url" value={d.logoUrl} onChange={set("logoUrl")} placeholder="https://cdn.example.com/logo.png" />
        </Field>
        <LogoPreview url={d.logoUrl} fallbackLetter={(d.name || "S").charAt(0)} />
      </Card>
      </div>
      <LetterheadPreview school={d} branding={branding} />
      </div>
    </>
  );
}

// ══════════════════════════════════════════════════════════════════
// SECTION 2 — ACADEMIC YEAR
// ══════════════════════════════════════════════════════════════════

function AcademicSection({ d, setD, errors }) {
  const set = (k) => (e) => setD((p) => ({ ...p, [k]: e.target.value }));
  const terms = toNum(d.termCount, 2);

  return (
    <>
      <SectionHeader
        title="Academic Year"
        desc="Define the current year, its dates, and how it is divided into terms."
      />

      <Card title="Year" icon="Calendar">
        <div className="yd-stg-grid">
          <Field label="Year Label" hint="As you write it, e.g. 2026-27">
            <input className="yd-input" value={d.yearLabel} onChange={set("yearLabel")} placeholder="2026-27" />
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
          <Field label="Year End Date" error={errors.endDate}>
            <input className="yd-input" type="date" value={d.endDate} onChange={set("endDate")} />
          </Field>
        </div>
      </Card>

      <Card title="Term Dates" icon="Calendar">
        <div className="yd-stg-grid">
          {[1, 2, 3].filter((t) => t <= terms).map((t) => (
            <div key={t} className="yd-stg-span2 yd-stg-grid">
              <Field label={`Term ${t} Start`}>
                <input className="yd-input" type="date" value={d[`term${t}Start`]} onChange={set(`term${t}Start`)} />
              </Field>
              <Field label={`Term ${t} End`} error={errors[`term${t}End`]}>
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
// SECTION 4 — ATTENDANCE RULES
// ══════════════════════════════════════════════════════════════════

const DAYS = [
  { id: "mon", label: "Mo", name: "Monday" },
  { id: "tue", label: "Tu", name: "Tuesday" },
  { id: "wed", label: "We", name: "Wednesday" },
  { id: "thu", label: "Th", name: "Thursday" },
  { id: "fri", label: "Fr", name: "Friday" },
  { id: "sat", label: "Sa", name: "Saturday" },
  { id: "sun", label: "Su", name: "Sunday" },
];

function AttendanceSection({ d, setD }) {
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
      />

      <Card title="Working Days" icon="Calendar">
        <label className="yd-stg-label" style={{ display: "block", marginBottom: 10 }}>Select school working days</label>
        <div className="yd-days-row">
          {DAYS.map(({ id, label, name }) => (
            <button
              key={id}
              type="button"
              aria-label={name}
              aria-pressed={workingDays.includes(id)}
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
              aria-label="Minimum attendance percent"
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
  const [failed, setFailed]   = useState(false);

  useEffect(() => {
    Promise.all([
      // The endpoint answers { success, users } — the old screen treated that
      // object as the list, so it always showed "No staff users found".
      settingsService.getUsers().then(r => r?.users || []).catch(() => { setFailed(true); return []; }),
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
            {failed ? "Could not load staff logins. Check your connection and reload." : "No staff logins found."}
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
      <SectionHeader title="Role Permissions" desc="What each role can open.">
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

function BrandingSection({ d, setD }) {
  const set = (k) => (e) => setD((p) => ({ ...p, [k]: e.target.value }));

  return (
    <>
      <SectionHeader
        title="Branding"
        desc="Customize your logo, accent color, and report styles."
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
              aria-label={label}
              aria-pressed={d.accentColor === hex}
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

function NotifSection({ d, setD }) {
  const key = (event, ch) => `${event}${ch}`;
  const toggle = (k) => (v) => setD((p) => ({ ...p, [k]: String(v) }));

  return (
    <>
      <SectionHeader
        title="Notification Settings"
        desc="Choose which events trigger notifications and through which channels."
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
            <Fragment key={ev.id}>
              <div className="yd-notif-event">
                <div>
                  <div style={{ fontWeight: 500, color: "var(--yd-text)" }}>{ev.label}</div>
                  <div style={{ fontSize: 11, color: "var(--yd-text-muted)", marginTop: 1 }}>{ev.sub}</div>
                </div>
              </div>
              {CHANNELS.map((ch) => (
                <div key={ev.id + ch.id} className="yd-notif-cell">
                  <Toggle
                    label={`${ev.label} by ${ch.label}`}
                    checked={toBool(d[key(ev.id, ch.id)])}
                    onChange={toggle(key(ev.id, ch.id))}
                  />
                </div>
              ))}
            </Fragment>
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

function ParentSection({ d, setD }) {
  const toggle = (k) => (v) => setD((p) => ({ ...p, [k]: String(v) }));

  return (
    <>
      <SectionHeader
        title="Parent App Controls"
        desc="Manage what parents can see and do through the parent portal."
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

function LanguagesSection({ role, onDirty }) {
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
  useEffect(() => { onDirty(dirty); }, [dirty, onDirty]);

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
          {dirty && <SaveBar saving={saving} onSave={save} onDiscard={() => setDraft(saved)} />}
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

// PUT /api/settings/:section accepts these roles (plus the bypass roles) and
// refuses everyone else, so the form is read-only for everyone else.
const SETTINGS_EDITORS = ["admin"];

const FORM_SECTIONS = {
  school:        SchoolSection,
  academic:      AcademicSection,
  attendance:    AttendanceSection,
  branding:      BrandingSection,
  notifications: NotifSection,
  parent:        ParentSection,
};

export default function Settings() {
  const { role, devRole, isDeveloper } = useAuth();
  const { show: toast } = useToast();
  const [params, setParams] = useSearchParams();

  const effectiveRole = devRole || role;
  const canEdit = isBypassRole(effectiveRole) || SETTINGS_EDITORS.includes(effectiveRole);

  // The section is in the address, so a refresh or a shared link keeps it.
  const wanted   = params.get("section");
  const activeId = SECTIONS.some((sec) => sec.id === wanted) ? wanted : "school";

  const [settings,  setSettings]  = useState(null);   // null = loading
  const [loadError, setLoadError] = useState(false);
  const [drafts,    setDrafts]    = useState({});     // section -> edited values, kept across sections
  const [checked,   setChecked]   = useState({});     // sections whose errors are showing
  const [saving,    setSaving]    = useState(false);
  const [langDirty, setLangDirty] = useState(false);
  const [langOpened, setLangOpened] = useState(activeId === "languages");
  const paneRef = useRef(null);
  const navRef  = useRef(null);

  // A failed load must not fall back to defaults here: they would look like
  // the school's own details, and saving would write them over the real ones.
  const fetchSettings = useCallback(() => {
    settingsService.load().then(setSettings).catch(() => setLoadError(true));
  }, []);
  useEffect(() => { fetchSettings(); }, [fetchSettings]);

  const baseOf  = (id) => ({ ...DEFAULT_SETTINGS[id], ...settings?.[id] });
  const isDirty = (id) => id === "languages"
    ? langDirty
    : Boolean(drafts[id]) && changedKeys(baseOf(id), drafts[id]).length > 0;
  const anyDirty = SECTIONS.some((sec) => isDirty(sec.id));

  useEffect(() => {
    if (!anyDirty) return;
    const warn = (e) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [anyDirty]);

  // On a phone the sections are a sideways strip: keep the open one in view,
  // and start each section at its top.
  useEffect(() => {
    const list = navRef.current;
    const btn  = list?.querySelector("[aria-current]");
    if (btn) list.scrollLeft = btn.offsetLeft - (list.clientWidth - btn.offsetWidth) / 2;
    const scroller = paneRef.current?.closest(".yd-scroll-area");
    if (scroller) scroller.scrollTop = 0;
  }, [activeId]);

  const openSection = (id) => {
    if (id === "languages") setLangOpened(true);
    setParams(id === "school" ? {} : { section: id }, { replace: true });
  };

  const discard = (id) => {
    setDrafts((prev) => ({ ...prev, [id]: undefined }));
    setChecked((prev) => ({ ...prev, [id]: false }));
  };

  const save = async (id) => {
    const data = normaliseSection(id, drafts[id]);
    if (Object.keys(validateSection(id, data)).length > 0) {
      setChecked((prev) => ({ ...prev, [id]: true }));
      requestAnimationFrame(() => paneRef.current?.querySelector("[aria-invalid]")?.focus());
      return;
    }
    setSaving(true);
    try {
      await settingsService.save(id, data);
      setSettings((prev) => ({ ...prev, [id]: data }));
      discard(id);
      toast("Settings saved", "success");
    } catch (err) {
      toast(err.response?.data?.error || "Could not save. Check your connection and try again.", "error");
    }
    setSaving(false);
  };

  const renderForm = () => {
    if (loadError) {
      return (
        <div className="yd-stg-card yd-stg-load-error" role="alert">
          <p>Could not load your settings. Check your connection and try again.</p>
          <Button variant="primary" size="sm" onClick={() => { setLoadError(false); fetchSettings(); }}>Try again</Button>
        </div>
      );
    }
    if (!settings) return <SettingsSkeleton />;

    const Section = FORM_SECTIONS[activeId];
    const d = drafts[activeId] ?? baseOf(activeId);
    const setD = (update) => setDrafts((prev) => ({
      ...prev, [activeId]: update(prev[activeId] ?? baseOf(activeId)),
    }));
    const errors = checked[activeId] ? validateSection(activeId, normaliseSection(activeId, d)) : {};
    return (
      <>
        {!canEdit && (
          <div className="yd-stg-info-banner">
            <Icons.Info />
            <span>You can view these settings. Only a school admin can change them.</span>
          </div>
        )}
        <fieldset className="yd-stg-fieldset" disabled={!canEdit || saving}>
          <Section
            d={d}
            setD={setD}
            errors={errors}
            branding={drafts.branding ?? baseOf("branding")}
          />
        </fieldset>
        {isDirty(activeId) && (
          <SaveBar
            saving={saving}
            invalid={Object.keys(errors).length > 0}
            onSave={() => save(activeId)}
            onDiscard={() => discard(activeId)}
          />
        )}
      </>
    );
  };

  return (
    <div className="yd-stg-shell">

      {/* ── Section list ─────────────────────────────────────────── */}
      <nav className="yd-stg-nav" aria-label="Settings sections">
        <div className="yd-stg-nav-hd">
          <h1 className="yd-stg-nav-title">Settings</h1>
          {isDeveloper && (
            <span
              className="yd-stg-env"
              style={{ background: currentEnvMeta.bg, color: currentEnvMeta.color, borderColor: currentEnvMeta.border }}
            >
              {currentEnvMeta.label}
            </span>
          )}
        </div>

        <div className="yd-stg-nav-list" ref={navRef}>
          {SECTION_GROUPS.map((group) => (
            <div key={group.label} className="yd-stg-nav-group">
              <div className="yd-stg-nav-group-label">{group.label}</div>
              {group.ids.map((id) => {
                const sec = SECTIONS.find((x) => x.id === id);
                const I = Icons[sec.icon];
                return (
                  <button
                    key={id}
                    type="button"
                    className={`yd-stg-nav-btn${activeId === id ? " active" : ""}`}
                    aria-current={activeId === id ? "page" : undefined}
                    onClick={() => openSection(id)}
                  >
                    <span className="yd-stg-nav-icon"><I /></span>
                    {sec.label}
                    {isDirty(id) && <span className="yd-stg-nav-dot" role="img" aria-label="Unsaved changes" />}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </nav>

      {/* ── Section content ──────────────────────────────────────── */}
      <div className="yd-stg-content" ref={paneRef}>
        {FORM_SECTIONS[activeId] && renderForm()}
        {activeId === "users"       && <UsersSection />}
        {activeId === "permissions" && <PermissionsSection />}
        {activeId === "gate_config" && <GateConfigSection />}
        {activeId === "about"       && <AboutSection />}
        {/* Holds its own draft, so it stays mounted once opened. */}
        {(langOpened || activeId === "languages") && (
          <div hidden={activeId !== "languages"}>
            <LanguagesSection role={effectiveRole} onDirty={setLangDirty} />
          </div>
        )}
      </div>

    </div>
  );
}
