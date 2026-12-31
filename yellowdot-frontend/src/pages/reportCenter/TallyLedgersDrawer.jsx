/**
 * TallyLedgersDrawer.jsx — the school's Tally ledger names
 * ─────────────────────────────────────────────────────────────────────
 * Every ledger the export can name, grouped, with the name to use in Tally.
 * Blank means the default. Also the Tally company name (checked by Tally on
 * import) and whether each child gets a ledger of their own.
 */
import { useEffect, useMemo, useState } from "react";
import { Drawer, Button, Input, Select, useToast } from "../../components/ui";
import reportCenterService, { reportError } from "../../services/reportCenterService";
import { muted } from "./reportUtils";
import { ErrorLine } from "./reportKit";

const PARTY_OPTIONS = [
  { value: "student", label: "One ledger per child (under Sundry Debtors)" },
  { value: "single",  label: "One Fee Receivable ledger for all children" },
];

export default function TallyLedgersDrawer({ onClose, onSaved }) {
  const { show: toast } = useToast();
  const [form, setForm] = useState(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let live = true;
    reportCenterService.tallySettings()
      .then(s => live && setForm({
        companyName: s.companyName, partyMode: s.partyMode, ledgers: s.ledgers,
        names: Object.fromEntries(s.ledgers.map(l => [l.key, l.name === l.defaultName ? "" : l.name])),
      }))
      .catch(async e => live && setError(await reportError(e, "Could not load the ledger names.")));
    return () => { live = false; };
  }, []);

  const sections = useMemo(() => {
    const m = new Map();
    for (const l of form?.ledgers || []) m.set(l.section, [...(m.get(l.section) || []), l]);
    return [...m.entries()];
  }, [form?.ledgers]);

  const set = patch => setForm(f => ({ ...f, ...patch }));

  async function save() {
    setSaving(true);
    try {
      await reportCenterService.saveTallySettings({ companyName: form.companyName, partyMode: form.partyMode, ledgers: form.names });
      toast("Ledger names saved", "success");
      onSaved?.();
    } catch (e) { toast(await reportError(e, "Could not save the ledger names."), "error"); }
    finally { setSaving(false); }
  }

  const footer = (
    <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
      <Button variant="ghost" onClick={onClose}>Cancel</Button>
      <Button variant="primary" onClick={save} disabled={!form || saving}>{saving ? "Saving…" : "Save"}</Button>
    </div>
  );

  return (
    <Drawer isOpen onClose={onClose} title="Tally ledger names" width={560} footer={footer}>
      <ErrorLine error={error} />
      {!form && !error && <p style={muted}>Loading…</p>}
      {form && (
        <div style={{ display: "grid", gap: 14 }}>
          <p style={{ ...muted, margin: 0 }}>
            Use the exact names of the ledgers in your Tally company. Leave a box empty to keep the default shown in it.
          </p>
          <Input label="Tally company name" placeholder="Optional — as it appears in Tally" value={form.companyName}
            maxLength={100} onChange={e => set({ companyName: e.target.value })} />
          <Select label="Children's ledgers" options={PARTY_OPTIONS} value={form.partyMode} onChange={e => set({ partyMode: e.target.value })} />

          {sections.map(([section, ledgers]) => (
            <fieldset key={section} style={{ border: "1px solid var(--yd-border)", borderRadius: 10, padding: "10px 12px 12px", margin: 0 }}>
              <legend style={{ fontSize: 13, fontWeight: 650, color: "var(--yd-charcoal)", padding: "0 4px" }}>{section}</legend>
              <div style={{ display: "grid", gap: 8 }}>
                {ledgers.map(l => (
                  <label key={l.key} style={{ display: "grid", gridTemplateColumns: "190px 1fr", gap: 10, alignItems: "center", fontSize: 13 }}>
                    <span style={{ color: "var(--yd-charcoal)" }}>
                      {l.label}
                      <span style={{ ...muted, display: "block", fontSize: 11 }}>{l.group}</span>
                    </span>
                    <input
                      className="yd-input" placeholder={l.defaultName} value={form.names[l.key] || ""} maxLength={100}
                      onChange={e => set({ names: { ...form.names, [l.key]: e.target.value } })}
                      aria-label={`Tally ledger for ${l.label}`}
                    />
                  </label>
                ))}
              </div>
            </fieldset>
          ))}
        </div>
      )}
    </Drawer>
  );
}
