// ─────────────────────────────────────────────────────────────────────────────
// Child Journey — staff. Phone: PhoneRecords list (below). Desktop:
// ChildJourneyDesktop.jsx (redesign approved 2026-12-31).
// ─────────────────────────────────────────────────────────────────────────────

import { useState, useEffect, useCallback, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { getEntries, deleteEntry } from "../services/journeyService";
import { getStudents } from "../services/studentService";
import { currentAcademicYear } from "../utils/academicYear";
import { useIsMobile } from "../hooks/useIsMobile";
import PhoneRecords from "../staffMobile/screens/PhoneRecords";
import ChildJourneyDesktop from "./ChildJourneyDesktop";
import { useTranslation } from "react-i18next";
import { formatDate } from "../i18n/format";
import { labelFor } from "../i18n/values";

// ── Category system ───────────────────────────────────────────────────────────
const CATEGORIES = [
  { key: "all",          label: "All",           emoji: null  },
  { key: "memories",     label: "Memories",      emoji: "📸" },
  { key: "observations", label: "Observations",  emoji: "📝" },
  { key: "artwork",      label: "Artwork",        emoji: "🎨" },
  { key: "milestones",   label: "Milestones",    emoji: "⭐" },
];

const CATEGORY_KINDS = {
  all:          null,
  memories:     ["photo", "video", "event-highlight"],
  observations: ["observation"],
  artwork:      ["artwork"],
  milestones:   ["milestone", "achievement"],
};

// ── Kind-level metadata for entry badge labels ────────────────────────────────
const KIND_META = {
  observation:      { emoji: "📝", label: "Observation",     bg: "#EEF2FF", border: "#C7D2FE", text: "#3730A3" },
  photo:            { emoji: "📸", label: "Photo",           bg: "#FFF7ED", border: "#FED7AA", text: "#9A3412" },
  video:            { emoji: "🎬", label: "Video",           bg: "#FEF3C7", border: "#FDE68A", text: "#78350F" },
  artwork:          { emoji: "🎨", label: "Artwork",         bg: "#FDF4FF", border: "#E9D5FF", text: "#6B21A8" },
  milestone:        { emoji: "⭐", label: "Milestone",       bg: "#FFFBEB", border: "#FDE68A", text: "#92400E" },
  achievement:      { emoji: "🏆", label: "Achievement",     bg: "#FFFBEB", border: "#FDE68A", text: "#92400E" },
  "event-highlight":{ emoji: "🎉", label: "Special Moment",  bg: "#F0FDF4", border: "#BBF7D0", text: "#14532D" },
};

const DOMAIN_LABELS = {
  social: "Social", emotional: "Emotional", communication: "Communication",
  creativity: "Creativity", leadership: "Leadership", confidence: "Confidence",
  fine_motor: "Fine Motor", gross_motor: "Gross Motor",
};

const ARTWORK_LABELS = {
  drawing: "Drawing", worksheet: "Worksheet", craft: "Craft",
  project: "Project", coloring: "Coloring",
};

// ── Main component ────────────────────────────────────────────────────────────
function ChildJourneyPhone() {
  const navigate = useNavigate();
  const { t } = useTranslation("staff");

  const [allEntries,    setAllEntries]    = useState([]);
  const [students,      setStudents]      = useState([]);
  const [studentsFailed, setStudentsFailed] = useState(false);
  const [loading,       setLoading]       = useState(true);
  const [error,         setError]         = useState(null);
  const [filterStudent, setFilterStudent] = useState("");
  const [filterYear,    setFilterYear]    = useState(currentAcademicYear());
  const [category,      setCategory]      = useState("all");

  useEffect(() => {
    getStudents().then(setStudents).catch(() => setStudentsFailed(true));
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { entries: list } = await getEntries({
        studentId:    filterStudent || undefined,
        academicYear: filterYear    || undefined,
        limit:        500,
      });
      setAllEntries(list || []);
    } catch (e) {
      setError(e.response?.data?.error || e.message);
    } finally {
      setLoading(false);
    }
  }, [filterStudent, filterYear]);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  // ── Stats from all loaded entries ─────────────────────────────────────────
  const stats = useMemo(() => {
    const s = { memories: 0, observations: 0, artwork: 0, milestones: 0 };
    for (const e of allEntries) {
      if (["photo", "video", "event-highlight"].includes(e.kind)) s.memories++;
      else if (e.kind === "observation")                           s.observations++;
      else if (e.kind === "artwork")                               s.artwork++;
      else if (["milestone", "achievement"].includes(e.kind))     s.milestones++;
    }
    return s;
  }, [allEntries]);

  // ── Filtered entries for display ──────────────────────────────────────────
  const entries = useMemo(() => {
    const kinds = CATEGORY_KINDS[category];
    return kinds ? allEntries.filter(e => kinds.includes(e.kind)) : allEntries;
  }, [allEntries, category]);

  const photoOf = entry => students.find(s => s.Student_ID === entry.studentId)?.Profile_Image;

  async function handleDelete(id) {
    try {
      await deleteEntry(id);
      setAllEntries(prev => prev.filter(e => e.id !== id));
    } catch (e) {
      alert(e.response?.data?.error || "Could not delete entry.");
    }
  }

  return (
      <div className="min-w-0">
        <PhoneRecords
          loading={loading} error={error} onRetry={load}
          records={entries.map(e => {
            const kind = KIND_META[e.kind] || KIND_META.observation;
            return {
              id: e.id, title: e.studentName || t("journey.student"),
              lead: { name: e.studentName || t("journey.student"), photo: photoOf(e) },
              meta: [
                t(`journey.kinds.${KIND_META[e.kind] ? e.kind : "observation"}`, { defaultValue: kind.label }),
                e.domain ? labelFor("domain", e.domain, DOMAIN_LABELS[e.domain]) : e.artworkCategory ? labelFor("artwork", e.artworkCategory, ARTWORK_LABELS[e.artworkCategory]) : "",
                e.date ? formatDate(`${e.date}T00:00:00`, { weekday: "short", day: "numeric", month: "short" }) : "",
              ].filter(Boolean).join(" · "),
              text: e.observationText || e.milestoneTitle || e.artworkTitle || e.caption,
              media: e.mediaUrl && { kind: e.kind, url: e.mediaUrl, thumb: e.kind === "video" ? e.thumbnailUrl : e.thumbnailUrl || e.mediaUrl },
              sections: [
                [t("journey.level"), e.level ? t("journey.levelOf", { level: e.level }) : ""],
                [t("journey.caption"), (e.observationText || e.milestoneTitle || e.artworkTitle) ? e.caption : ""],
              ],
            };
          })}
          empty={allEntries.length === 0 ? t("journey.none") : t("journey.noneKind")}
          chips={CATEGORIES.map(c => ({ key: c.key, label: t(`parent:journey.cat.${c.key}`, { defaultValue: c.label }), count: c.key === "all" ? allEntries.length : stats[c.key] }))}
          chip={category} onChip={setCategory}
          filters={[
            { label: t("journey.student"), value: filterStudent, onChange: setFilterStudent, any: "", options: [
              { value: "", label: t("journey.allStudents") },
              ...students.map(s => ({ value: s.studentId, label: s.studentName || s.studentId })),
              ...(studentsFailed ? [{ value: "failed", label: t("journey.studentsFailed"), disabled: true }] : []),
            ] },
            { label: t("journey.year"), value: filterYear, onChange: setFilterYear, options: ["2024-25", "2025-26", "2026-27", "2027-28"].map(y => ({ value: y, label: y })) },
          ]}
          addLabel={t("journey.add")}
          addChoices={[
            { label: t("journey.media"), onClick: () => navigate("/child-journey/media") },
            { label: t("journey.observation"), onClick: () => navigate("/child-journey/observe") },
            { label: t("journey.artwork"), onClick: () => navigate("/child-journey/artwork") },
            { label: t("journey.milestone"), onClick: () => navigate("/child-journey/milestone") },
          ]}
          actionsFor={id => [{ label: t("form.delete"), danger: true, onClick: () => window.confirm(t("journey.deleteConfirm")) && handleDelete(id) }]}
        />
      </div>
  );
}

// Desktop got its own screen (redesign approved 2026-12-31); the phone keeps
// PhoneRecords above.
export default function ChildJourney() {
  const isMobile = useIsMobile();
  return isMobile ? <ChildJourneyPhone /> : <ChildJourneyDesktop />;
}
