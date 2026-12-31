// Child Journey feed items, shared by the desktop and phone screens.
// journeyEntries holds one entry per child per file; a photo/video upload
// tagged to several children shares a mediaBatchId and shows as ONE item.

export const KIND_TAB = {
  photo: "memories", video: "memories", "event-highlight": "memories",
  observation: "observations", artwork: "artwork", milestone: "milestones", achievement: "milestones",
};

export function buildItems(entries) {
  const batches = new Map();
  const items = [];
  for (const e of entries) {
    if (e.mediaBatchId && (e.kind === "photo" || e.kind === "video")) {
      let b = batches.get(e.mediaBatchId);
      if (!b) {
        b = { type: "batch", id: e.mediaBatchId, tab: "memories", date: e.date, createdAt: e.createdAt,
              caption: e.caption, visibility: e.visibility, entries: [], files: [], studentIds: [] };
        batches.set(e.mediaBatchId, b);
        items.push(b);
      }
      b.entries.push(e);
      if (!b.files.some(f => f.mediaUrl === e.mediaUrl)) {
        b.files.push({ kind: e.kind, mediaUrl: e.mediaUrl, thumbnailUrl: e.thumbnailUrl, durationSec: e.durationSec });
      }
      if (!b.studentIds.includes(e.studentId)) b.studentIds.push(e.studentId);
    } else {
      items.push({ type: "entry", id: e.id, tab: KIND_TAB[e.kind] || "observations", date: e.date,
                   createdAt: e.createdAt, entry: e, studentIds: [e.studentId] });
    }
  }
  items.sort((a, b) => (b.date || "").localeCompare(a.date || "") || (b.createdAt || "").localeCompare(a.createdAt || ""));
  return items;
}

export function mediaOf(item) {
  if (item.type === "batch") return item.files;
  const e = item.entry;
  return e.mediaUrl ? [{ kind: e.kind === "video" ? "video" : "photo", mediaUrl: e.mediaUrl, thumbnailUrl: e.thumbnailUrl }] : [];
}
