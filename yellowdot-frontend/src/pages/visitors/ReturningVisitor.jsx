/**
 * ReturningVisitor.jsx — who has come before with the phone number just
 * typed, so the desk can fill in their details with one tap. Asks nothing of
 * the desk: with no match, or if the search fails, it shows nothing.
 */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { History } from "lucide-react";
import visitorService from "../../services/visitorService";
import { formatDay } from "../../staffMobile/components/phoneFood";
import { typeName } from "../../staffMobile/visitorWords";

const FULL_NUMBER = 10;

/** `name` is what the form says now: a person already filled in is not offered again. */
export default function ReturningVisitor({ phone, name, onUse }) {
  const { t } = useTranslation("staff");
  const [found, setFound] = useState({ digits: "", people: [] });
  const digits = phone.replace(/\D/g, "");

  useEffect(() => {
    if (digits.length < FULL_NUMBER) return undefined;
    let current = true;
    const timer = setTimeout(() => {
      visitorService.find(digits).then(people => { if (current) setFound({ digits, people }); }).catch(() => {});
    }, 300);
    return () => { current = false; clearTimeout(timer); };
  }, [digits]);

  const same = p => p.name.toLowerCase() === name.trim().toLowerCase();
  const people = found.digits === digits ? found.people.filter(p => p.here || !same(p)) : [];
  if (!people.length) return null;
  return (
    <ul className="vz-known vz-wide" role="status">
      {people.map(p => (
        <li key={p.name}>
          <History size={17} aria-hidden="true" />
          <span>
            <b>{p.name}</b>
            <span>{p.company || typeName(t, p.visitorType)}</span>
            <span className={p.here ? "vz-known-here" : undefined}>
              {p.here ? t("visitorForm.hereAlready")
                : p.lastDay ? t("visitorForm.lastHere", { day: formatDay(p.lastDay, { day: "numeric", month: "short", year: "numeric" }) })
                : t("visitorForm.bookedBefore")}
            </span>
          </span>
          {!p.here && <button type="button" onClick={() => onUse(p)} aria-label={`${t("visitorForm.useDetails")}: ${p.name}`}>{t("visitorForm.useDetails")}</button>}
        </li>
      ))}
    </ul>
  );
}
