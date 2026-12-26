/**
 * PhoneRecords.jsx — a list of dated records (notices, announcements, events,
 * holidays, meetings, journey entries) as a phone screen: a row per record,
 * the whole record in a sheet. Display only; the page that renders it owns the
 * data, the actions and the entry form, and passes `onAdd` and `actionsFor`
 * only for what the signed-in person may do.
 *
 * record: { id, title, meta, text?, note?: {tone, text}, group?, media?, sections? }
 *   lead      { top, main } a small date block, { dot } a colour, or { name, photo? } an avatar
 *   sections  [[heading, text]] shown in the sheet; empty texts are skipped
 */
import { Fragment, useState } from "react";
import { ChevronRight, Plus } from "lucide-react";
import { MobileBarActions } from "../components/MobileBar";
import { Avatar, BarButton, Chip, Empty, GhostList, PhoneTools, Problem, Sheet, useSearch } from "../components/PhoneUI";

function Lead({ lead }) {
  if (!lead) return null;
  if (lead.name) return <Avatar name={lead.name} photo={lead.photo} />;
  if (lead.dot) return <span className="pu-dot" style={{ background: lead.dot }} aria-hidden="true" />;
  return <span className="pu-date" aria-hidden="true"><small>{lead.top}</small>{lead.main}</span>;
}

function Detail({ record, actions, onClose }) {
  const { title, meta, text, note, media, sections = [] } = record;
  return (
    <Sheet title={title} onClose={onClose}>
      <div className="pu-body">
        <p className="pu-soft">{meta}</p>
        {note && <p className={`pu-note pu-note--${note.tone}`}>{note.text}</p>}
        {media && (media.kind === "video"
          ? <video className="pu-media" src={media.url} controls playsInline />
          : <img className="pu-media" src={media.url} alt="" />)}
        {text && <p className="pu-text-block">{text}</p>}
        {sections.filter(([, body]) => body).map(([heading, body]) => (
          <div key={heading}><h3>{heading}</h3><p>{body}</p></div>
        ))}
      </div>
      {actions.map((a, i) => (
        <button
          key={a.label} disabled={a.disabled}
          className={`pu-item${i === 0 ? " pu-item--refresh" : ""}${a.danger ? " pu-item--danger" : ""}`}
          onClick={() => { onClose(); a.onClick(); }}
        >
          {a.label}
        </button>
      ))}
    </Sheet>
  );
}

/** A dropdown among the chips. `any` is the value that means "no filter". */
function Filter({ label, value, onChange, options, any }) {
  return (
    <select className={`pu-chip pu-chip--class${any !== undefined && value !== any ? " pu-chip--set" : ""}`} aria-label={label} value={value} onChange={e => onChange(e.target.value)}>
      {options.map(o => <option key={o.value} value={o.value} disabled={o.disabled}>{o.label}</option>)}
    </select>
  );
}

export default function PhoneRecords({
  loading, error, onRetry, records, empty,
  chips = [], chip, onChip, filters = [], search, onSearch, searchHint,
  addLabel, onAdd, addChoices, actionsFor = () => [], children,
}) {
  const searchBox = useSearch(search || "", onSearch, searchHint);
  const [openId, setOpenId] = useState(null);
  const [choosing, setChoosing] = useState(false);
  const open = openId && records.find(r => r.id === openId);
  const add = addChoices ? () => setChoosing(true) : onAdd;

  return (
    <div className="pu">
      <MobileBarActions>
        {onSearch && searchBox.button}
        {add && <BarButton icon={Plus} label={addLabel} onClick={add} />}
      </MobileBarActions>

      <PhoneTools search={onSearch && searchBox.field}>
        {chips.map(c => <Chip key={c.key} label={c.label} count={loading ? null : c.count} active={chip === c.key} onClick={() => onChip(c.key)} />)}
        {filters.map(f => <Filter key={f.label} {...f} />)}
      </PhoneTools>

      {loading ? <GhostList /> : error ? <Problem text={error} onRetry={onRetry} /> : children || (records.length === 0 ? (
        <Empty>
          <p>{empty}</p>
          {add && <button className="pu-act pu-act--out" onClick={add}>{addLabel}</button>}
        </Empty>
      ) : (
        <ul className="pu-list">
          {records.map((r, i) => (
            <Fragment key={r.id}>
              {r.group && r.group !== records[i - 1]?.group && <li className="pu-group">{r.group}</li>}
              <li className="pu-row">
                <button className="pu-open" onClick={() => setOpenId(r.id)}>
                  <Lead lead={r.lead} />
                  <span className="pu-info">
                    <span className="pu-name">{r.title}</span>
                    <span className="pu-meta">{r.meta}</span>
                    {r.text && <span className="pu-meta">{r.text}</span>}
                    {r.note && <span className={`pu-note pu-note--${r.note.tone}`}>{r.note.text}</span>}
                  </span>
                  {r.media?.thumb ? <img className="pu-thumb" src={r.media.thumb} alt="" loading="lazy" /> : <ChevronRight size={18} className="pu-chev" aria-hidden="true" />}
                </button>
              </li>
            </Fragment>
          ))}
        </ul>
      ))}

      {open && <Detail record={open} actions={actionsFor(open.id)} onClose={() => setOpenId(null)} />}
      {choosing && (
        <Sheet title={addLabel} onClose={() => setChoosing(false)}>
          {addChoices.map(c => <button key={c.label} className="pu-item" onClick={() => { setChoosing(false); c.onClick(); }}>{c.label}</button>)}
        </Sheet>
      )}
    </div>
  );
}
