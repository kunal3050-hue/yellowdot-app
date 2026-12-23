/**
 * ReelIdeas.jsx — "Ideas for you" on the Make tab
 * ─────────────────────────────────────────────────────────────────────
 * Ready-made reels from the school's own Child Journey photos: this week,
 * this month, each recent event or festival. One tap fills the maker with
 * the photos, a title, a description and a matching look.
 *
 * Only photos where every child tagged has a parent who said yes to social
 * media are offered (the backend decides). Coming festivals and events are
 * named so staff remember to take photos on the day.
 */
import { useEffect, useState } from "react";
import { Sparkles, ShieldCheck, CalendarDays, Loader2, ImageIcon, Info } from "lucide-react";
import { Button } from "../../components/ui";
import { suggestions } from "../../services/reelService";

const card = {
  background: "linear-gradient(135deg, var(--yd-yellow-pale, #FFF8DB), var(--yd-surface, #fff))",
  border: "1px solid var(--yd-border)",
  borderRadius: "var(--yd-radius-card, 14px)",
  padding: 20,
};
const muted = { color: "var(--yd-text-muted)", fontSize: 13, margin: 0 };

const fmtDay = iso => {
  if (!iso) return "";
  const d = new Date(`${iso}T00:00:00`);
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short" });
};
const daysUntil = iso => Math.round((new Date(`${iso}T00:00:00`) - new Date(new Date().toDateString())) / 86400000);

export default function ReelIdeas({ onUse, usingId }) {
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    suggestions()
      .then(d => { if (alive) setData(d); })
      .catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, []);

  if (failed) return null;
  if (!data) {
    return (
      <section style={card} aria-busy="true">
        <p style={{ ...muted, display: "flex", gap: 8, alignItems: "center" }}><Loader2 size={14} className="animate-spin" aria-hidden /> Looking for reel ideas in Child Journey…</p>
      </section>
    );
  }

  const { consent, suggestions: ideas = [], upcoming = [] } = data;

  return (
    <section style={card} aria-labelledby="reel-ideas">
      <h2 id="reel-ideas" style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 16, fontWeight: 700, color: "var(--yd-charcoal)", margin: "0 0 4px" }}>
        <Sparkles size={18} aria-hidden style={{ color: "var(--yd-yellow-dark, #E0A800)" }} /> Ideas for you
      </h2>

      {!consent.formFound ? (
        <div style={{ display: "flex", gap: 8, alignItems: "flex-start", marginTop: 8 }}>
          <Info size={16} aria-hidden style={{ flexShrink: 0, marginTop: 2, color: "var(--yd-text-muted)" }} />
          <p style={muted}>
            Reels can be made straight from Child Journey photos once parents agree. Send the <strong>Photo and video consent</strong> form
            from Consent Forms. Only children whose parents say yes to social media will be used.
          </p>
        </div>
      ) : (
        <p style={{ ...muted, display: "flex", gap: 6, alignItems: "center", marginTop: 4 }}>
          <ShieldCheck size={14} aria-hidden style={{ color: "var(--yd-success)" }} />
          From Child Journey, only photos where every child has social media consent ({consent.clearedChildren} {consent.clearedChildren === 1 ? "child" : "children"}).
        </p>
      )}

      {ideas.length > 0 && (
        <div style={{ marginTop: 14, display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: 10 }}>
          {ideas.map(s => {
            const photos = s.items.filter(i => i.kind === "photo").length;
            const videos = s.items.length - photos;
            const busy = usingId === s.id;
            return (
              <div key={s.id} style={{ background: "var(--yd-surface, #fff)", border: "1px solid var(--yd-border)", borderRadius: 12, padding: 12, display: "flex", flexDirection: "column", gap: 6 }}>
                <strong style={{ fontSize: 14, color: "var(--yd-text)" }}>{s.title}</strong>
                <span style={{ ...muted, fontSize: 12, display: "flex", gap: 5, alignItems: "center" }}>
                  <ImageIcon size={12} aria-hidden />
                  {photos ? `${photos} photo${photos === 1 ? "" : "s"}` : ""}{photos && videos ? ", " : ""}{videos ? `${videos} video${videos === 1 ? "" : "s"}` : ""}
                  {" · "}{s.from === s.to ? fmtDay(s.from) : `${fmtDay(s.from)} – ${fmtDay(s.to)}`}
                </span>
                {s.held > 0 && (
                  <span style={{ ...muted, fontSize: 12 }}>{s.held} left out: a child in {s.held === 1 ? "it" : "them"} has no social media consent.</span>
                )}
                <Button size="sm" variant="primary" disabled={!!usingId} onClick={() => onUse(s)} leftIcon={busy ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}>
                  {busy ? "Loading…" : "Use these"}
                </Button>
              </div>
            );
          })}
        </div>
      )}

      {consent.formFound && !ideas.length && (
        <p style={{ ...muted, marginTop: 10 }}>
          No ideas yet. Photos and videos added to Child Journey (of children with social media consent) will turn into ideas here.
        </p>
      )}

      {upcoming.length > 0 && (
        <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 4 }}>
          {upcoming.map(u => {
            const n = daysUntil(u.date);
            return (
              <p key={`${u.title}${u.date}`} style={{ ...muted, display: "flex", gap: 6, alignItems: "center" }}>
                <CalendarDays size={14} aria-hidden />
                <span><strong style={{ color: "var(--yd-text)" }}>{u.title}</strong> {n <= 1 ? (n === 1 ? "is tomorrow" : "is today") : `in ${n} days`}: take photos and short videos on the day for a reel.</span>
              </p>
            );
          })}
        </div>
      )}
    </section>
  );
}
