/** SettingsTab.jsx — what goes out, a test message, and who is left out. */
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Button, Input, Switch, useToast } from "../../components/ui";
import parentMessageService, { messageError } from "../../services/parentMessageService";
import { ErrorLine } from "../reportCenter/reportKit";
import { card, muted, num } from "../reportCenter/reportUtils";
import { statusOf, fmtTime } from "./messageMeta";

const box = { ...card, padding: "16px 18px", marginBottom: 16 };
const h2 = { margin: 0, fontSize: 15, fontWeight: 650, color: "var(--yd-charcoal)" };
const line = { display: "flex", alignItems: "center", gap: 16, padding: "12px 0", borderTop: "1px solid var(--yd-border)" };

export default function SettingsTab({ meta, onChanged }) {
  const { show: toast } = useToast();
  const { canEdit, groups, connection } = meta;
  const [settings, setSettings] = useState(meta.settings);
  const [saving, setSaving] = useState(false);

  async function save(patch) {
    const before = settings;
    setSettings({ ...settings, ...patch, groups: { ...settings.groups, ...patch.groups } });
    setSaving(true);
    try { setSettings(await parentMessageService.save(patch)); onChanged(); }
    catch (e) { setSettings(before); toast(messageError(e, "Could not save."), "error"); }
    finally { setSaving(false); }
  }

  return (
    <div style={{ maxWidth: 820 }}>
      {!canEdit && <p style={{ ...muted, marginTop: 0 }}>You can see these settings. Only the owner or an admin can change them.</p>}
      <section style={box}>
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <div style={{ flex: 1 }}>
            <h2 style={h2}>Message parents on WhatsApp and SMS</h2>
            <p style={{ ...muted, margin: "4px 0 0" }}>Goes to both parents&rsquo; numbers on the student record, even if they never signed in to the app. Every message is charged.</p>
          </div>
          <Switch label="Message parents on WhatsApp and SMS" checked={settings.enabled} disabled={!canEdit || saving} onChange={enabled => save({ enabled })} />
        </div>
        <div style={{ marginTop: 14 }}>
          {groups.map(g => (
            <div key={g.id} style={{ ...line, opacity: settings.enabled ? 1 : 0.55 }}>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 14, fontWeight: 600, color: "var(--yd-charcoal)" }}>{g.label}</div>
                <div style={muted}>{g.description}</div>
              </div>
              <Switch label={g.label} checked={settings.groups[g.id]} disabled={!canEdit || saving || !settings.enabled} onChange={on => save({ groups: { [g.id]: on } })} />
            </div>
          ))}
        </div>
      </section>

      <Connection connection={connection} canEdit={canEdit} />
      <MissingNumbers />
      <Stops canEdit={canEdit} />
    </div>
  );
}

function Connection({ connection: c, canEdit }) {
  const { show: toast } = useToast();
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);

  async function send(e) {
    e.preventDefault();
    setBusy(true); setResult(null);
    try { setResult(await parentMessageService.test(phone)); }
    catch (err) { toast(messageError(err, "Could not send the test."), "error"); }
    finally { setBusy(false); }
  }

  return (
    <section style={box}>
      <h2 style={h2}>Connection</h2>
      {c.reason && <p style={{ ...muted, margin: "4px 0 0" }}>{c.reason}</p>}
      <ul style={{ listStyle: "none", padding: 0, margin: "10px 0 0", fontSize: 13, display: "grid", gap: 6 }}>
        <Item on={c.whatsapp} yes="WhatsApp number connected" no="WhatsApp number not connected yet" />
        <Item on={c.smsTemplates.length > 0} yes={`SMS connected (${num(c.smsTemplates.length)} messages registered)`} no="SMS not connected yet" />
        <Item on={c.reports} yes="Delivery reports connected" no="Delivery reports not connected, so SMS will not follow a WhatsApp that fails later" />
      </ul>
      {canEdit && (
        <form onSubmit={send} style={{ ...line, marginTop: 14, paddingBottom: 0, alignItems: "flex-end", gap: 10 }}>
          <Input label="Send a test to your own number" type="tel" value={phone} onChange={e => setPhone(e.target.value)} placeholder="98765 43210" />
          <Button type="submit" variant="outline" disabled={busy || !phone.trim()}>{busy ? "Sending…" : "Send test"}</Button>
        </form>
      )}
      {result && <p role="status" style={{ ...muted, margin: "10px 0 0" }}>{statusOf(result.status).label}. {result.reason}</p>}
    </section>
  );
}

function Item({ on, yes, no }) {
  return (
    <li style={{ display: "flex", alignItems: "center", gap: 8, color: "var(--yd-charcoal)" }}>
      <span aria-hidden style={{ width: 8, height: 8, borderRadius: "50%", flexShrink: 0, background: on ? "var(--yd-success)" : "var(--yd-warning)" }} />
      {on ? yes : no}
    </li>
  );
}

function MissingNumbers() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [all, setAll] = useState(false);
  const load = useCallback(async () => {
    setError("");
    try { setData(await parentMessageService.missing()); }
    catch (e) { setError(messageError(e, "Could not check the numbers.")); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);
  const list = data?.missing || [];

  return (
    <section style={box}>
      <h2 style={h2}>Children with no parent number</h2>
      <ErrorLine error={error} onRetry={load} />
      {data && (
        <p style={{ ...muted, margin: "4px 0 0" }}>
          {list.length ? `${num(list.length)} of ${num(data.children)} children have no usable mobile number, so their parents cannot be messaged. Add one on the ` : "Every child has at least one parent number."}
          {list.length > 0 && <><Link to="/students">student&rsquo;s record</Link>.</>}
        </p>
      )}
      {list.length > 0 && (
        <ul style={{ margin: "10px 0 0", paddingLeft: 18, fontSize: 13, color: "var(--yd-charcoal)" }}>
          {(all ? list : list.slice(0, 8)).map(s => <li key={s.studentId}>{s.studentName}{s.className ? `, ${s.className}` : ""}</li>)}
        </ul>
      )}
      {list.length > 8 && !all && <Button size="sm" variant="ghost" onClick={() => setAll(true)}>Show all {num(list.length)}</Button>}
    </section>
  );
}

function Stops({ canEdit }) {
  const { show: toast } = useToast();
  const [stops, setStops] = useState(null);
  const [error, setError] = useState("");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setError("");
    try { setStops(await parentMessageService.stops()); }
    catch (e) { setError(messageError(e, "Could not load the numbers.")); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  async function run(fn) {
    setBusy(true);
    try { await fn(); await load(); return true; }
    catch (e) { toast(messageError(e, "Could not save."), "error"); return false; }
    finally { setBusy(false); }
  }

  return (
    <section style={box}>
      <h2 style={h2}>Do not message</h2>
      <p style={{ ...muted, margin: "4px 0 0" }}>These numbers get no WhatsApp or SMS from your school. A parent can also reply STOP on WhatsApp.</p>
      <ErrorLine error={error} onRetry={load} />
      {(stops || []).map(s => (
        <div key={s.phone} style={{ ...line, marginTop: 10, paddingBottom: 0 }}>
          <span style={{ flex: 1, fontSize: 13, color: "var(--yd-charcoal)" }}>+{s.phone} <span style={muted}>since {fmtTime(s.at)}{s.by ? `, added by ${s.by}` : ""}</span></span>
          {canEdit && <Button size="sm" variant="ghost" disabled={busy} aria-label={`Message +${s.phone} again`} onClick={() => run(() => parentMessageService.removeStop(s.phone))}>Remove</Button>}
        </div>
      ))}
      {canEdit && (
        <form style={{ display: "flex", gap: 10, alignItems: "flex-end", marginTop: 14 }}
          onSubmit={async e => { e.preventDefault(); if (await run(() => parentMessageService.addStop(phone))) setPhone(""); }}>
          <Input label="Mobile number" id="stop-number" type="tel" value={phone} onChange={e => setPhone(e.target.value)} placeholder="98765 43210" />
          <Button type="submit" variant="outline" disabled={busy || !phone.trim()}>Add</Button>
        </form>
      )}
    </section>
  );
}
