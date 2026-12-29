/**
 * MobileBar.jsx — the one-line title bar on every module in the staff phone
 * app: back, title, and whatever buttons the page supplies. A page that is one
 * of the dock's own tabs (Parents Chat) also gets the Profile button.
 */
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { ChevronLeft } from "lucide-react";
import { useMobileFrame } from "../mobileFrame";
import { useTranslation } from "react-i18next";
import { moduleName } from "../names";
import ProfileButton from "./ProfileButton";

export default function MobileBar({ title, titleId, slotRef, showProfile = false }) {
  const navigate = useNavigate();
  const { t } = useTranslation("common");
  useTranslation("staff");

  // React Router numbers the entries it pushes. Zero means this page was opened
  // directly (a link, a refresh after install), so there is nothing to go back to.
  function back() {
    if (window.history.state?.idx > 0) navigate(-1);
    else navigate("/staff-mobile?tab=care", { replace: true });
  }

  return (
    <header className="yd-mbar">
      <button type="button" className="yd-mbar-btn" onClick={back} aria-label={t("actions.back")}>
        <ChevronLeft size={24} strokeWidth={2.2} />
      </button>
      <h1 className="yd-mbar-title">{moduleName(titleId, title)}</h1>
      <div className="yd-mbar-actions" ref={slotRef} />
      {showProfile && <ProfileButton />}
    </header>
  );
}

/** A page's own buttons, shown in the bar. Renders nothing on a desktop. */
export function MobileBarActions({ children }) {
  const slot = useMobileFrame()?.actionsSlot;
  return slot ? createPortal(children, slot) : null;
}
