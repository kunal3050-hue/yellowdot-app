// ─────────────────────────────────────────────────────────────────────────────
// Announcements — quick updates, live feed, parent-app posts
// ─────────────────────────────────────────────────────────────────────────────

import { useState, useEffect, useCallback, useRef } from "react";
import communicationService from "../services/communicationService";
import { usePermissions } from "../platform/permissions/usePermissions";
import academicsService from "../services/academicsService";
import { useIsMobile } from "../hooks/useIsMobile";
import PhoneRecords from "../staffMobile/screens/PhoneRecords";
import { useTranslation } from "react-i18next";
import { formatDate } from "../i18n/format";

const ANN_TYPES = ["General", "Emergency", "Celebration", "Reminder", "Activity Update", "Achievement"];

const TYPE_STYLE = {
  "General":         "bg-[#f8f0d4] text-[#8b7228] border-[#e8daa0]",
  "Emergency":       "bg-[#fee8e2] text-[#7a2018] border-[#e0a898]",
  "Celebration":     "bg-[#f5e8b8] text-[#7a5e18] border-[#e8d49a]",
  "Reminder":        "bg-[#faf5e4] text-[#9a8248] border-[#ece0b4]",
  "Activity Update": "bg-[#f8f0d4] text-[#7a5e18] border-[#e8daa0]",
  "Achievement":     "bg-[#f5e8b8] text-[#8b7228] border-[#e8d49a]",
};

const TYPE_EMOJI = {
  "General":         "📢",
  "Emergency":       "🚨",
  "Celebration":     "🎉",
  "Reminder":        "⏰",
  "Activity Update": "🌟",
  "Achievement":     "🏆",
};

function timeAgo(isoStr) {
  if (!isoStr) return "";
  const diff = Date.now() - new Date(isoStr).getTime();
  if (diff < 60_000)    return "Just now";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000)return `${Math.floor(diff / 3_600_000)}h ago`;
  const d = new Date(isoStr);
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

// ── ClassBadges ───────────────────────────────────────────────────────────────

function ClassBadges({ ann, classMap }) {
  if (ann.appliesTo === "selected") {
    const ids = ann.classIds || [];
    if (ids.length === 0) return null;
    return (
      <>
        {ids.slice(0, 3).map(id => (
          <span key={id}
            className="inline-flex items-center px-2 py-0.5 rounded-lg bg-[#edf4ff] text-[#2563b8] text-[10px] font-semibold border border-[#bfdbfe]">
            {classMap[id] || id}
          </span>
        ))}
        {ids.length > 3 && (
          <span className="inline-flex items-center px-2 py-0.5 rounded-lg bg-[#F1F1F1] text-[#6b7280] text-[10px] font-semibold border border-[#e5e7eb]">
            +{ids.length - 3} more
          </span>
        )}
      </>
    );
  }
  return (
    <span className="inline-flex items-center px-2 py-0.5 rounded-lg bg-[#f0fdf4] text-[#15803d] text-[10px] font-semibold border border-[#bbf7d0]">
      All Classes
    </span>
  );
}

// ── ClassMultiSelect ──────────────────────────────────────────────────────────

function ClassMultiSelect({ classes, selectedIds, onChange }) {
  const { t } = useTranslation("staff");
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    function onClickOutside(e) {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    }
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, []);

  const toggle = (id) => {
    onChange(
      selectedIds.includes(id)
        ? selectedIds.filter(x => x !== id)
        : [...selectedIds, id]
    );
  };

  const label = selectedIds.length === 0
    ? t("form.selectClasses")
    : selectedIds.length === 1
      ? (classes.find(c => c.id === selectedIds[0])?.name || selectedIds[0])
      : t("form.classesSelected", { count: selectedIds.length });

  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen(o => !o)}
        className={`w-full flex items-center justify-between px-4 py-2.5 rounded-xl border text-sm transition-all
          ${open ? "ring-2 ring-[#f4c430]/35 border-[#c9a830]/60" : "border-[#F1F1F1]"}
          bg-white text-left`}>
        <span className={selectedIds.length === 0 ? "text-[#c4b090]" : "text-[#2a1c06] font-medium"}>
          {label}
        </span>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#c4b090" strokeWidth="2.5" strokeLinecap="round"
          className={`flex-shrink-0 transition-transform ${open ? "rotate-180" : ""}`}>
          <polyline points="6 9 12 15 18 9"/>
        </svg>
      </button>

      {open && (
        <div className="absolute z-20 top-full left-0 right-0 mt-1.5 bg-white border border-[#F1F1F1] rounded-2xl shadow-xl overflow-hidden"
          style={{ boxShadow: "0 8px 32px rgba(0,0,0,0.10)" }}>
          <div className="max-h-48 overflow-y-auto py-1.5">
            {classes.length === 0 ? (
              <div className="px-4 py-3 text-[#a3957e] text-sm text-center">{t("form.noClasses")}</div>
            ) : classes.map(cls => {
              const checked = selectedIds.includes(cls.id);
              return (
                <button key={cls.id} type="button" onClick={() => toggle(cls.id)}
                  className={`w-full flex items-center gap-3 px-4 py-2.5 text-sm transition-colors text-left
                    ${checked ? "bg-[#fffdf0]" : "hover:bg-[#faf8f0]"}`}>
                  <div className={`w-4 h-4 rounded-md border flex items-center justify-center flex-shrink-0 transition-all
                    ${checked ? "bg-[#f4c430] border-[#c9a830]" : "border-[#d4c8b0]"}`}>
                    {checked && (
                      <svg width="9" height="9" viewBox="0 0 10 8" fill="none">
                        <path d="M1 4l3 3 5-6" stroke="#5a4010" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
                      </svg>
                    )}
                  </div>
                  <span className={checked ? "text-[#2a1c06] font-semibold" : "text-[#5a4010]"}>{cls.name}</span>
                  {cls.ageGroup && (
                    <span className="text-[#a3957e] text-[11px] ml-auto">{cls.ageGroup}</span>
                  )}
                </button>
              );
            })}
          </div>
          {selectedIds.length > 0 && (
            <div className="px-4 py-2 border-t border-[#F1F1F1]">
              <button type="button" onClick={() => onChange([])}
                className="text-[11px] font-semibold text-[#a3957e] hover:text-[#7a5e18] transition-colors">
                Clear selection
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ── QuickComposer — "What would you like to share?" ──────────────────────────

function QuickComposer({ onOpen }) {
  return (
    <div className="max-w-2xl mb-6">
      <div
        onClick={onOpen}
        className="flex items-center gap-3 p-4 rounded-3xl border border-[#F1F1F1] bg-white
                   hover:border-[#e0d4a0] hover:shadow-[0_6px_22px_rgba(212,170,31,0.10)] hover:bg-white
                   transition-all duration-[200ms] cursor-pointer group"
      >
        <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-amber-600 to-stone-700
                        flex items-center justify-center flex-shrink-0
                        group-hover:scale-105 transition-transform duration-[200ms]">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 11l19-9-9 19-2-8-8-2z"/>
          </svg>
        </div>
        <div className="flex-1 px-4 py-2.5 rounded-xl bg-[#faf6ea] border border-[#F1F1F1] text-sm text-[#c4b090] select-none
                        group-hover:bg-[#fff9ee] group-hover:border-[#e0d4a0] transition-all">
          What would you like to share today?
        </div>
        <div className="flex-shrink-0 px-4 py-2 rounded-xl text-[#5a4010] text-xs font-semibold select-none"
          style={{ background: "linear-gradient(160deg,#f9dc5a 0%,#f0c930 100%)", boxShadow: "0 2px 8px rgba(212,170,31,0.25)" }}>
          Post
        </div>
      </div>
    </div>
  );
}

// ── AnnouncementCard ──────────────────────────────────────────────────────────

function AnnouncementCard({ ann, onEdit, onDelete, classMap, canWrite }) {
  const typeStyle = TYPE_STYLE[ann.type] || TYPE_STYLE["General"];
  const emoji     = TYPE_EMOJI[ann.type] || "📢";

  return (
    <div className="group p-5 sm:p-6 rounded-3xl border border-[#F1F1F1] bg-white hover:border-[#e0d4a0] hover:shadow-[0_8px_30px_rgba(212,170,31,0.11)] hover:-translate-y-1 transition-all duration-[200ms]">
      {/* Top row */}
      <div className="flex items-start gap-3">
        <div className="flex-shrink-0 w-11 h-11 rounded-2xl flex items-center justify-center text-xl select-none"
          style={{ background: "linear-gradient(160deg,#fdf8e8 0%,#f5e4a8 100%)", boxShadow: "0 2px 8px rgba(212,170,31,0.18)" }}>
          {emoji}
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <span className={`inline-flex items-center px-2 py-0.5 rounded-lg border text-[10px] font-semibold ${typeStyle}`}>
                {ann.type}
              </span>
              <ClassBadges ann={ann} classMap={classMap} />
            </div>
            <span className="text-[10px] text-[#c4b090] font-normal flex-shrink-0">{timeAgo(ann.createdAt)}</span>
          </div>
          <h3 className="mt-1.5 text-[#2a1c06] font-bold text-base leading-snug">{ann.title}</h3>
        </div>
      </div>

      {/* Body */}
      {ann.body && (
        <p className="mt-3 text-[#8b7d65] text-sm leading-relaxed line-clamp-3">{ann.body}</p>
      )}

      {/* Footer */}
      <div className="mt-3 pt-3 border-t border-[#f0ebe0] flex items-center justify-between">
        <div className="flex items-center gap-4">
          {ann.seenCount > 0 && (
            <div className="flex items-center gap-1.5 text-[#a3957e] text-xs">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>
              </svg>
              {ann.seenCount} seen
            </div>
          )}
          {ann.commentsEnabled && (
            <div className="flex items-center gap-1 text-[#a3957e] text-xs">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z"/>
              </svg>
              Comments on
            </div>
          )}
        </div>

        {canWrite && (
        <div className="flex items-center gap-1.5 opacity-0 group-hover:opacity-100 transition-opacity">
          <button onClick={() => onEdit(ann)} title="Edit"
            className="w-8 h-8 flex items-center justify-center rounded-xl bg-[#f8f0d4] hover:bg-[#f0e4a0] text-[#8b7228] transition-all">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/>
              <path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/>
            </svg>
          </button>
          <button onClick={() => onDelete(ann.id)} title="Delete"
            className="w-8 h-8 flex items-center justify-center rounded-xl hover:bg-[#fee8e2] text-[#d4c8b0] hover:text-[#c0402a] transition-all">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/>
              <path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4h6v2"/>
            </svg>
          </button>
        </div>
        )}
      </div>
    </div>
  );
}

// ── Modal ─────────────────────────────────────────────────────────────────────

const EMPTY = {
  title: "", body: "", type: "General", commentsEnabled: false,
  appliesTo: "all", classIds: [],
};

function AnnouncementModal({ initial, onSave, onClose }) {
  const { t } = useTranslation("staff");
  const [form, setForm] = useState(initial ? {
    ...EMPTY, ...initial,
    appliesTo: initial.appliesTo || "all",
    classIds:  initial.classIds  || [],
  } : EMPTY);
  const [saving,  setSaving]  = useState(false);
  const [classes, setClasses] = useState([]);
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  useEffect(() => {
    academicsService.getClasses()
      .then(setClasses)
      .catch(() => setClasses([]));
  }, []);

  const handleSave = async () => {
    if (!form.title.trim()) return;
    setSaving(true);
    const payload = {
      ...form,
      classIds: form.appliesTo === "all" ? [] : form.classIds,
    };
    try { await onSave(payload); }
    catch (e) { alert(e?.response?.data?.error || t("form.notSaved")); }
    finally { setSaving(false); }
  };

  const canSave = form.title.trim() && !(form.appliesTo === "selected" && form.classIds.length === 0);

  return (
    <div className="yd-sheet-modal fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: "rgba(31,26,23,0.52)", backdropFilter: "blur(6px)" }}
      onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="w-full max-w-lg max-h-[92vh] bg-white rounded-3xl shadow-2xl overflow-hidden flex flex-col"
        onClick={e => e.stopPropagation()}>
        {/* Header */}
        <div className="px-7 pt-6 pb-5 border-b border-[#F1F1F1] flex-shrink-0"
          style={{ background: "linear-gradient(160deg,#fff7d6 0%,#f8ebbf 50%,#f5e4a8 100%)" }}>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[#9a7a18] text-[10px] font-semibold tracking-[0.18em] mb-1">{t("ann.eyebrow")}</p>
              <h2 className="text-[#3a2a08] font-bold text-lg">{initial ? t("ann.edit") : t("ann.new")}</h2>
            </div>
            <button onClick={onClose} disabled={saving}
              className="w-8 h-8 flex items-center justify-center rounded-xl bg-[#f0d880]/40 hover:bg-[#f0d880]/80 text-[#8b6a18] transition-all">
              <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
                <path d="M10 3L3 10M3 3L10 10" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/>
              </svg>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="px-7 py-5 space-y-4 bg-white flex-1 min-h-0 overflow-y-auto">
          {/* Type selector */}
          <div>
            <label className="block text-[11px] font-semibold text-[#8b7228] uppercase tracking-wide mb-2">{t("ann.type")}</label>
            <div className="flex flex-wrap gap-2">
              {ANN_TYPES.map(ty => (
                <button key={ty} type="button" onClick={() => set("type", ty)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold transition-all ${
                    form.type === ty
                      ? "bg-[#f9dc5a]/40 border-[#d4b830] text-[#5a4010]"
                      : "bg-white border-[#F1F1F1] text-[#a3957e] hover:border-[#d4c8a0]"
                  }`}>
                  <span>{TYPE_EMOJI[ty]}</span>{t(`ann.types.${ty}`)}
                </button>
              ))}
            </div>
          </div>

          {/* Title */}
          <div>
            <label className="block text-[11px] font-semibold text-[#8b7228] uppercase tracking-wide mb-1.5">{t("ann.title")}</label>
            <input value={form.title} onChange={e => set("title", e.target.value)}
              placeholder={t("ann.titlePh")}
              className="w-full px-4 py-2.5 rounded-xl border border-[#F1F1F1] bg-white text-sm text-[#2a1c06] outline-none focus:ring-2 focus:ring-[#f4c430]/35 focus:border-[#c9a830]/60 transition-all placeholder-[#c4b090]"/>
          </div>

          {/* Message */}
          <div>
            <label className="block text-[11px] font-semibold text-[#8b7228] uppercase tracking-wide mb-1.5">{t("ann.message")}</label>
            <textarea value={form.body} onChange={e => set("body", e.target.value)}
              rows={4} placeholder={t("ann.messagePh")}
              className="w-full px-4 py-2.5 rounded-xl border border-[#F1F1F1] bg-white text-sm text-[#2a1c06] outline-none focus:ring-2 focus:ring-[#f4c430]/35 focus:border-[#c9a830]/60 transition-all resize-none placeholder-[#c4b090]"/>
          </div>

          {/* Affected Classes */}
          <div>
            <label className="block text-[11px] font-semibold text-[#8b7228] uppercase tracking-wide mb-2">
              {t("ann.classes")}
            </label>
            <div className="flex gap-3 mb-3">
              {[
                { value: "all",      label: t("form.allClasses") },
                { value: "selected", label: t("form.selectedClasses") },
              ].map(({ value, label }) => (
                <button key={value} type="button"
                  onClick={() => set("appliesTo", value)}
                  className={`flex items-center gap-2 px-4 py-2 rounded-xl border text-sm font-semibold transition-all flex-1 justify-center
                    ${form.appliesTo === value
                      ? "bg-[#f9dc5a]/30 border-[#d4b830] text-[#5a4010]"
                      : "bg-white border-[#F1F1F1] text-[#a3957e] hover:border-[#d4c8a0]"
                    }`}>
                  <div className={`w-4 h-4 rounded-full border-2 flex items-center justify-center flex-shrink-0 transition-all
                    ${form.appliesTo === value ? "border-[#c9a830]" : "border-[#d4c8b0]"}`}>
                    {form.appliesTo === value && (
                      <div className="w-2 h-2 rounded-full bg-[#c9a830]" />
                    )}
                  </div>
                  {label}
                </button>
              ))}
            </div>
            {form.appliesTo === "selected" && (
              <ClassMultiSelect
                classes={classes}
                selectedIds={form.classIds}
                onChange={ids => set("classIds", ids)}
              />
            )}
          </div>

          {/* Comments toggle */}
          <button type="button" onClick={() => set("commentsEnabled", !form.commentsEnabled)}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-xl border text-xs font-semibold transition-all ${
              form.commentsEnabled
                ? "bg-[#f9dc5a]/30 border-[#d4b830] text-[#5a4010]"
                : "bg-white border-[#F1F1F1] text-[#a3957e] hover:border-[#d4c8a0]"
            }`}>
            <div className={`w-4 h-4 rounded-md border flex items-center justify-center transition-all ${
              form.commentsEnabled ? "bg-[#f4c430] border-[#c9a830]" : "border-[#d4c8b0]"
            }`}>
              {form.commentsEnabled && (
                <svg width="9" height="9" viewBox="0 0 10 8" fill="none">
                  <path d="M1 4l3 3 5-6" stroke="#5a4010" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
              )}
            </div>
            {t("ann.comments")}
          </button>
        </div>

        {/* Footer */}
        <div className="px-7 py-4 border-t border-[#F1F1F1] flex gap-3 bg-white flex-shrink-0">
          <button onClick={onClose} disabled={saving}
            className="flex-1 py-2.5 rounded-2xl border border-[#F1F1F1] text-sm font-bold text-[#6f624f] hover:bg-[#faf6ea] transition-all disabled:opacity-50">
            {t("form.cancel")}
          </button>
          <button onClick={handleSave} disabled={saving || !canSave}
            className="flex-[2] py-2.5 rounded-xl text-sm font-semibold text-[#5a4010] disabled:opacity-50 disabled:cursor-not-allowed transition-all active:scale-[0.98]"
            style={{ background: "linear-gradient(160deg,#f9dc5a 0%,#f0c930 100%)", boxShadow: "0 4px 14px rgba(212,170,31,0.28)" }}>
            {saving ? t("ann.posting") : initial ? t("form.saveChanges") : t("ann.post")}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Empty state ───────────────────────────────────────────────────────────────

function EmptyState({ onAdd, canWrite }) {
  return (
    <div className="flex flex-col items-center justify-center py-24 text-center">
      <div className="w-20 h-20 rounded-3xl flex items-center justify-center mb-5"
        style={{ background: "linear-gradient(160deg,#fff7d6 0%,#f5e4a8 100%)", boxShadow: "0 4px 16px rgba(212,170,31,0.15)" }}>
        <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#c79b12" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 11l19-9-9 19-2-8-8-2z"/>
        </svg>
      </div>
      <p className="text-lg font-bold text-[#2a1c06]">No announcements yet</p>
      <p className="text-[#a3957e] text-sm mt-1.5 max-w-[240px] mx-auto leading-relaxed">
        {canWrite
          ? "Post quick updates, celebrations, and live news to the parent feed."
          : "Updates, celebrations and news appear here once they are posted."}
      </p>
      {canWrite && (
        <button onClick={onAdd}
          className="mt-5 px-6 py-2.5 rounded-xl text-[#5a4010] font-semibold text-sm transition-all active:scale-95"
          style={{ background: "linear-gradient(160deg,#f9dc5a 0%,#f0c930 100%)", boxShadow: "0 4px 14px rgba(212,170,31,0.28)" }}>
          Post First Announcement
        </button>
      )}
    </div>
  );
}

// ── Main ──────────────────────────────────────────────────────────────────────

/** "5m ago" for the phone list, in the reader's language. */
function phoneAgo(t, iso) {
  if (!iso) return "";
  const diff = Date.now() - new Date(iso).getTime();
  if (diff < 60_000) return t("common:time.justNow");
  if (diff < 3_600_000) return t("common:time.minutesAgo", { count: Math.floor(diff / 60_000) });
  if (diff < 86_400_000) return t("common:time.hoursAgo", { count: Math.floor(diff / 3_600_000) });
  return formatDate(iso, { day: "numeric", month: "short", year: "numeric" });
}

export default function Announcements() {
  const isMobile = useIsMobile();
  const { t } = useTranslation("staff");
  const { can } = usePermissions();
  // See Notices.jsx for why this is notifications.create and not
  // announcements.create: no live role document carries an announcements key.
  const canWrite = can("notifications.create");

  const [announcements, setAnnouncements] = useState([]);
  const [loading,       setLoading]       = useState(true);
  const [failed,        setFailed]        = useState(false);
  const [typeFilter,    setTypeFilter]    = useState("All");
  const [modal,         setModal]         = useState(null);
  const [search,        setSearch]        = useState("");
  const [classMap,      setClassMap]      = useState({});

  const load = useCallback(async () => {
    setLoading(true);
    try { setAnnouncements(await communicationService.getAnnouncements()); setFailed(false); }
    catch { setAnnouncements([]); setFailed(true); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    academicsService.getClasses()
      .then(list => {
        const map = {};
        list.forEach(c => { map[c.id] = c.name; });
        setClassMap(map);
      })
      .catch(() => {});
  }, []);

  const handleSave = async (form) => {
    if (modal.mode === "edit") {
      const updated = await communicationService.updateAnnouncement(modal.data.id, form);
      setAnnouncements(prev => prev.map(a => a.id === updated.id ? updated : a));
    } else {
      const created = await communicationService.createAnnouncement(form);
      setAnnouncements(prev => [created, ...prev]);
    }
    setModal(null);
  };

  const handleDelete = async (id) => {
    if (!window.confirm(t("ann.deleteConfirm"))) return;
    try {
      await communicationService.deleteAnnouncement(id);
      setAnnouncements(prev => prev.filter(a => a.id !== id));
    } catch (e) { alert(e?.response?.data?.error || t("ann.deleteFailed")); }
  };

  const filtered = announcements
    .filter(a => typeFilter === "All" || a.type === typeFilter)
    .filter(a => !search || a.title.toLowerCase().includes(search.toLowerCase()) || (a.body || "").toLowerCase().includes(search.toLowerCase()));

  return (
    <div className="min-w-0">
      {isMobile ? (
        <PhoneRecords
          loading={loading} error={failed && t("ann.loadFailed")} onRetry={load}
          records={filtered.map(a => ({
            id: a.id, title: a.title, text: a.body,
            meta: `${TYPE_EMOJI[a.type] || "📢"} ${[a.type && t(`ann.types.${a.type}`, { defaultValue: a.type }), phoneAgo(t, a.createdAt)].filter(Boolean).join(" · ")}`,
            sections: [[t("ann.classesHead"), a.appliesTo === "selected" ? (a.classIds || []).map(id => classMap[id] || id).join(", ") : t("ann.allClassesText")], [t("ann.commentsHead"), a.commentsEnabled ? t("ann.canComment") : ""]],
          }))}
          empty={announcements.length === 0 ? t("ann.none") : t("ann.noMatch")}
          chips={["All", ...ANN_TYPES].map(ty => ({ key: ty, label: ty === "All" ? t("ann.all") : t(`ann.types.${ty}`) }))} chip={typeFilter} onChip={setTypeFilter}
          search={search} onSearch={setSearch} searchHint={t("ann.search")}
          addLabel={t("ann.newShort")} onAdd={canWrite ? () => setModal({ mode: "add", data: null }) : null}
          actionsFor={id => canWrite ? [
            { label: t("form.edit"), onClick: () => setModal({ mode: "edit", data: announcements.find(x => x.id === id) }) },
            { label: t("form.delete"), danger: true, onClick: () => handleDelete(id) },
          ] : []}
        />
      ) : (
      <div className="min-w-0">

        {/* Header */}
        <div className="flex-shrink-0 bg-white/95 backdrop-blur-2xl border-b border-[#F1F1F1] shadow-[0_1px_12px_rgba(180,140,0,0.07)] z-20">
          <div className="px-6 md:px-10 py-3 md:py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="yd-page-heading">
              <p className="text-[#9a7a18] text-[10px] font-semibold tracking-[0.18em] mb-0.5">COMMUNICATIONS</p>
              <h1 className="text-3xl md:text-4xl font-black text-[#2a1c06] tracking-tight leading-none">Announcements</h1>
              <p className="text-[#a3957e] text-sm mt-0.5 font-normal">Quick updates & live parent feed</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <svg className="absolute left-3 top-1/2 -translate-y-1/2 text-[#c4b090]" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
                </svg>
                <input value={search} onChange={e => setSearch(e.target.value)}
                  placeholder="Search…"
                  className="pl-9 pr-4 py-2 rounded-xl border border-[#F1F1F1] bg-white text-sm text-[#2a1c06] outline-none focus:ring-2 focus:ring-[#f4c430]/35 w-40 placeholder-[#c4b090]"/>
              </div>
              {canWrite && (
              <button onClick={() => setModal({ mode: "add", data: null })}
                className="flex items-center gap-2 px-4 py-2 rounded-xl text-[#5a4010] text-sm font-semibold transition-all active:scale-95"
                style={{ background: "linear-gradient(160deg,#f9dc5a 0%,#f0c930 100%)", boxShadow: "0 3px 10px rgba(212,170,31,0.28)" }}>
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                Post
              </button>
              )}
            </div>
          </div>

          {/* Type filter pills */}
          <div className="px-6 md:px-10 pb-3 flex items-center gap-2 overflow-x-auto" style={{ scrollbarWidth: "none" }}>
            {["All", ...ANN_TYPES].map(t => (
              <button key={t} onClick={() => setTypeFilter(t)}
                className={`flex-shrink-0 flex items-center gap-1 px-3 py-1 rounded-xl text-xs font-semibold transition-all ${
                  typeFilter === t ? "bg-[#f9dc5a] text-[#5a4010] shadow-sm" : "bg-[#f8f0d4] text-[#8b7228] hover:bg-[#f0e4a0]"
                }`}>
                {t !== "All" && <span className="text-[11px]">{TYPE_EMOJI[t]}</span>}
                {t}
              </button>
            ))}
          </div>
        </div>

        {/* Feed */}
        <div className="flex-1 overflow-auto px-6 md:px-10 py-5">
          {canWrite && <QuickComposer onOpen={() => setModal({ mode: "add", data: null })} />}
          {loading ? (
            <div className="space-y-3 animate-pulse max-w-2xl">
              {[0,1,2].map(i => (
                <div key={i} className="p-5 rounded-3xl bg-white border border-[#F1F1F1] flex gap-3">
                  <div className="w-11 h-11 rounded-2xl bg-[#F1F1F1] flex-shrink-0"/>
                  <div className="flex-1 space-y-2 pt-1">
                    <div className="h-3 bg-[#F1F1F1] rounded-full w-16"/>
                    <div className="h-4 bg-[#F1F1F1] rounded-full w-56"/>
                    <div className="h-3 bg-[#F1F1F1] rounded-full w-full"/>
                  </div>
                </div>
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <EmptyState canWrite={canWrite} onAdd={() => setModal({ mode: "add", data: null })} />
          ) : (
            <div className="max-w-2xl space-y-3">
              {filtered.map(a => (
                <AnnouncementCard key={a.id} ann={a} classMap={classMap} canWrite={canWrite}
                  onEdit={a => setModal({ mode: "edit", data: a })}
                  onDelete={handleDelete}
                />
              ))}
            </div>
          )}
          <div className="h-6" />
        </div>
      </div>
      )}

      {modal && (
        <AnnouncementModal
          initial={modal.data}
          onSave={handleSave}
          onClose={() => setModal(null)}
        />
      )}
    </div>
  );
}
