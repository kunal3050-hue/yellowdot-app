/** SectionHead — a tab's own line and buttons, placed in the shared heading (see sectionFrame.js). */
import { createPortal } from "react-dom";
import { useSection } from "./sectionFrame";

export default function SectionHead({ sub, children }) {
  const section = useSection();
  if (!section) return <div className="yd-section-head"><span className="yd-section-sub">{sub}</span><div className="yd-section-actions">{children}</div></div>;
  return (
    <>
      {section.sub && createPortal(sub, section.sub)}
      {section.actions && createPortal(children, section.actions)}
    </>
  );
}
