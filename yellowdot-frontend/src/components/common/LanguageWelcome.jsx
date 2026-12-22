/**
 * LanguageWelcome.jsx — "Choose your language" on first open (module 62).
 *
 * Shown once, as a sheet over the app, when the person's school offers more
 * than English and they have never picked a language. The title is written in
 * every offered language, and each choice in its own script, because the
 * person may not read the language the app happens to be in.
 *
 * Asked once only: a choice is saved on the server (languagePreferences/{uid}),
 * so the sheet does not come back on this or any other phone. "Later" saves
 * the language the app is already in, for the same reason; if that save fails
 * (offline), it is hidden on this device instead. The profile's Language card
 * changes it any time.
 */
import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import { useAuth } from "../../contexts/AuthContext";
import { ensureFont } from "../../i18n";
import { languageInfo, shouldAskLanguage, deferLanguagePrompt } from "../../i18n/languages";

/** `onLater` lets the host move on (the alerts card waits for this sheet). */
export default function LanguageWelcome({ theme, onLater }) {
  const { colors, spacing, radius, shadows, typography } = theme;
  const { language, setLanguage } = useAuth();
  const [hidden, setHidden] = useState(false);
  const [busy, setBusy] = useState("");
  const [failed, setFailed] = useState(false);

  const show = !hidden && shouldAskLanguage(language);
  const offered = show ? language.school.enabled : [];

  // Every script on the sheet needs its font before it is shown.
  useEffect(() => { offered.forEach(code => ensureFont(languageInfo(code).font)); }, [offered.join()]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!show) return null;
  const current = language.effective;

  async function choose(code) {
    if (busy) return;
    setBusy(code); setFailed(false);
    try { await setLanguage(code); }          // saves `preferred`, so the sheet closes for good
    catch { setFailed(true); setBusy(""); }
  }

  async function later() {
    if (busy) return;
    setBusy("later"); setFailed(false);
    try { await setLanguage(current); }       // keeps the current language, and the sheet never returns
    catch { deferLanguagePrompt(); setHidden(true); }
    finally { setBusy(""); onLater?.(); }
  }

  const titles = offered.map(code => ({ code, text: languageInfo(code).choose }));
  const [first, ...rest] = [...titles.filter(x => x.code === current), ...titles.filter(x => x.code !== current)];

  return (
    <div style={{
      position: "fixed", inset: 0, zIndex: 1100, background: colors.surface.scrim,
      display: "flex", alignItems: "flex-end", justifyContent: "center",
    }}>
      <div role="dialog" aria-modal="true" aria-labelledby="language-welcome-title" style={{
        width: "100%", maxWidth: 480, background: colors.surface.card,
        borderRadius: `${radius.card}px ${radius.card}px 0 0`, boxShadow: shadows.card,
        padding: `${spacing.xl}px ${spacing.lg}px calc(${spacing.lg}px + env(safe-area-inset-bottom))`,
      }}>
        <h2 id="language-welcome-title" lang={first.code} style={{ ...typography.h2, color: colors.text.primary, margin: 0 }}>
          {first.text}
        </h2>
        <p style={{ ...typography.caption, color: colors.text.muted, margin: `${spacing.xs}px 0 ${spacing.lg}px`, lineHeight: 1.6 }}>
          {rest.map((x, i) => (
            <span key={x.code} lang={x.code}>{i > 0 ? " · " : ""}{x.text}</span>
          ))}
        </p>

        <div role="radiogroup" aria-labelledby="language-welcome-title" style={{ display: "grid", gap: spacing.sm }}>
          {offered.map(code => {
            const info = languageInfo(code);
            const on = busy && busy !== "later" ? busy === code : code === current;
            return (
              <button
                key={code} type="button" role="radio" aria-checked={on} lang={code}
                onClick={() => choose(code)} disabled={!!busy}
                style={{
                  display: "flex", alignItems: "center", gap: spacing.sm, width: "100%", minHeight: 56,
                  padding: `0 ${spacing.lg}px`, borderRadius: radius.lg, cursor: "pointer", textAlign: "left",
                  border: `1.5px solid ${on ? colors.yellow500 : colors.surface.border}`,
                  background: on ? colors.yellow100 : colors.surface.card,
                  opacity: busy && busy !== code ? 0.5 : 1,
                }}
              >
                <span style={{ flex: 1, ...typography.title, color: colors.text.primary }}>{info.nativeName}</span>
                {info.nativeName !== info.name && (
                  <span lang="en" style={{ ...typography.meta, color: colors.text.faint }}>{info.name}</span>
                )}
                {on && <Check size={18} strokeWidth={2.5} color={colors.yellow700} aria-hidden="true" />}
              </button>
            );
          })}
        </div>

        {failed && (
          <p role="alert" lang="en" style={{ ...typography.caption, color: colors.dangerStrong, margin: `${spacing.md}px 0 0` }}>
            Could not save. Check your connection and try again.
          </p>
        )}

        <div style={{ textAlign: "center", marginTop: spacing.md }}>
          <button type="button" onClick={later} disabled={!!busy} style={{
            background: "none", border: "none", cursor: "pointer", minHeight: 44,
            ...typography.caption, color: colors.text.muted, fontWeight: typography.weight.semibold,
          }}>
            {/* Readable whatever the person reads: the word is the same idea in each. */}
            Later · बाद में · नंतर · પછી
          </button>
        </div>
      </div>
    </div>
  );
}
