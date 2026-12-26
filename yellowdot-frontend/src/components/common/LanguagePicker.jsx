/**
 * LanguagePicker.jsx — choose my own app language (module 62).
 *
 * One card with a dropdown of the languages the person's school offers. Shown only when
 * the school offers more than English, so nothing appears for a school until
 * an admin turns a language on (Settings → Languages).
 *
 * Each language is written in its own script ("हिन्दी (Hindi)") so a
 * person who cannot read the current language can still find theirs.
 *
 * Used by the parent profile and the staff phone profile; both themes share
 * the token names used here, so the caller passes its own.
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown } from "lucide-react";
import { useAuth } from "../../contexts/AuthContext";
import { languageInfo } from "../../i18n/languages";

export default function LanguagePicker({ theme, style }) {
  const { colors, spacing, radius, shadows, typography } = theme;
  const { t } = useTranslation();
  const { language, setLanguage } = useAuth();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const offered = language?.school?.enabled || [];
  if (offered.length < 2) return null;
  const current = language.effective;

  async function choose(code) {
    if (code === current || busy) return;
    setBusy(code); setError("");
    try { await setLanguage(code); }
    catch { setError(t("language.saveFailed")); }
    finally { setBusy(""); }
  }

  return (
    <section
      aria-labelledby="language-picker-title"
      style={{
        background: colors.surface.card, borderRadius: radius.card,
        boxShadow: shadows.card, padding: `${spacing.md}px ${spacing.lg}px`,
        ...style,
      }}
    >
      <h2 id="language-picker-title" style={{ ...typography.title, color: colors.text.primary, margin: 0 }}>
        {t("language.title")}
      </h2>
      <p style={{ ...typography.caption, color: colors.text.muted, margin: `2px 0 ${spacing.sm}px` }}>
        {t("language.subtitle")}
      </p>

      <div style={{ position: "relative", marginTop: spacing.xs }}>
        <select
          aria-labelledby="language-picker-title"
          value={current}
          onChange={e => choose(e.target.value)}
          disabled={!!busy}
          style={{
            width: "100%", minHeight: 48, appearance: "none", WebkitAppearance: "none",
            padding: `0 ${spacing.xl + 8}px 0 ${spacing.md}px`,
            border: `1.5px solid ${colors.surface.border}`, borderRadius: radius.lg,
            background: colors.surface.card, color: colors.text.primary,
            ...typography.body, fontWeight: typography.weight.semibold,
            cursor: busy ? "default" : "pointer", opacity: busy ? 0.6 : 1,
          }}
        >
          {offered.map(code => {
            const info = languageInfo(code);
            // Own script first, so a person who cannot read the current
            // language can still find theirs; English name after it.
            const label = info.nativeName === info.name ? info.name : `${info.nativeName} (${info.name})`;
            return <option key={code} value={code} lang={code}>{label}</option>;
          })}
        </select>
        <ChevronDown
          size={18} strokeWidth={2.2} color={colors.text.muted} aria-hidden="true"
          style={{ position: "absolute", right: spacing.md, top: "50%", transform: "translateY(-50%)", pointerEvents: "none" }}
        />
      </div>
      {busy && (
        <div role="status" style={{ ...typography.meta, color: colors.text.muted, paddingTop: spacing.xs }}>
          {t("language.saving")}
        </div>
      )}

      {error && (
        <div role="alert" style={{ ...typography.caption, color: colors.dangerStrong, paddingTop: spacing.sm }}>
          {error}
        </div>
      )}
      {current !== "en" && !error && (
        <p style={{ ...typography.meta, color: colors.text.faint, margin: `${spacing.sm}px 0 0` }}>
          {t("language.partial")}
        </p>
      )}
    </section>
  );
}
