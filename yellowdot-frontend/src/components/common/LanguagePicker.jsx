/**
 * LanguagePicker.jsx — choose my own app language (module 62).
 *
 * One card listing the languages the person's school offers. Shown only when
 * the school offers more than English, so nothing appears for a school until
 * an admin turns a language on (Settings → Languages).
 *
 * Each language is written in its own script ("हिन्दी", not "Hindi") so a
 * person who cannot read the current language can still find theirs.
 *
 * Used by the parent profile and the staff phone profile; both themes share
 * the token names used here, so the caller passes its own.
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Check } from "lucide-react";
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

      <div role="radiogroup" aria-labelledby="language-picker-title">
        {offered.map(code => {
          const info = languageInfo(code);
          const on = code === current;
          return (
            <button
              key={code} type="button" role="radio" aria-checked={on} lang={code}
              onClick={() => choose(code)} disabled={!!busy}
              style={{
                display: "flex", alignItems: "center", gap: spacing.sm, width: "100%", minHeight: 48,
                background: "none", border: "none", borderTop: `1px solid ${colors.surface.border}`,
                padding: 0, cursor: "pointer", textAlign: "left",
                opacity: busy && busy !== code ? 0.5 : 1,
              }}
            >
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{
                  ...typography.body, color: colors.text.primary,
                  fontWeight: on ? typography.weight.bold : typography.weight.medium,
                }}>
                  {info.nativeName}
                </span>
                {info.nativeName !== info.name && (
                  <span lang="en" style={{ ...typography.meta, color: colors.text.faint, marginLeft: spacing.sm }}>
                    {info.name}
                  </span>
                )}
              </span>
              {busy === code
                ? <span style={{ ...typography.meta, color: colors.text.muted }}>{t("language.saving")}</span>
                : on && <Check size={18} strokeWidth={2.4} color={colors.yellow700} aria-hidden="true" />}
            </button>
          );
        })}
      </div>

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
