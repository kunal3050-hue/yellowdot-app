/**
 * PhoneMyClasses.jsx — My Classes as a phone screen: the teacher's classes
 * and batches (from Teacher Allocation), each with its hours, room and the
 * children in it. Display only; pages/academics/MyClasses.jsx owns the data.
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Avatar, Chip, Empty, GhostList, PhoneTools, Problem } from "../components/PhoneUI";
import { fmt12 } from "../../pages/academics/allocationFormat";

export default function PhoneMyClasses({ classes, loading, error, onRetry, onOpenChild }) {
  const { t } = useTranslation("staff");
  const [pick, setPick] = useState(0);
  const cur = classes[Math.min(pick, classes.length - 1)];
  const label = c => (c.batchName ? `${c.className} · ${c.batchName}` : c.className);

  if (loading) return <div className="pu"><GhostList /></div>;
  if (error) return <div className="pu"><Problem text={error} onRetry={onRetry} /></div>;
  if (!classes.length) {
    return (
      <div className="pu">
        <Empty>
          <p>{t("myClasses.none")}</p>
          <p>{t("myClasses.askAdmin")}</p>
        </Empty>
      </div>
    );
  }

  return (
    <div className="pu">
      {classes.length > 1 && (
        <PhoneTools>
          {classes.map((c, i) => (
            <Chip key={c.id} label={label(c)} count={c.children.length} active={c === cur} onClick={() => setPick(i)} />
          ))}
        </PhoneTools>
      )}

      <div className="pu-body" style={{ paddingBottom: 0 }}>
        <b style={{ fontSize: 17 }}>{label(cur)}</b>
        <div className="pu-meta" style={{ marginTop: 4 }}>
          {[
            t(cur.classRole === "assistant" ? "myClasses.assistant" : "myClasses.lead"),
            cur.startTime && cur.endTime ? `${fmt12(cur.startTime)} – ${fmt12(cur.endTime)}` : "",
            cur.roomName ? t("myClasses.room", { room: cur.roomName }) : "",
          ].filter(Boolean).join(" · ")}
        </div>
        <div className="pu-meta" style={{ marginTop: 2 }}>
          {t(cur.batchId ? "myClasses.inBatch" : "myClasses.inClass", { count: cur.children.length })}
        </div>
      </div>

      {cur.children.length === 0 ? (
        <Empty><p>{t("myClasses.noChildren")}</p></Empty>
      ) : (
        <ul className="pu-list">
          {cur.children.map(k => (
            <li key={k.id} className="pu-row">
              <button className="pu-open" onClick={() => onOpenChild(k.id)}>
                <Avatar name={k.name} photo={k.photo} />
                <span className="pu-info">
                  <span className="pu-name">{k.name}</span>
                  {!cur.batchId && k.batchName && <span className="pu-meta">{k.batchName}</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
