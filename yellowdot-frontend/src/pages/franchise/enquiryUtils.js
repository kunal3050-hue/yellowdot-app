/** enquiryUtils.js — wording shared by the franchise enquiry pages. */
export const STAGES = [
  { id: "enquiry",   label: "Enquiry",   tone: "info" },
  { id: "meeting",   label: "Meeting",   tone: "info" },
  { id: "agreement", label: "Agreement", tone: "warn" },
  { id: "opening",   label: "Opening",   tone: "warn" },
  { id: "live",      label: "Live",      tone: "success" },
];
export const STAGE = Object.fromEntries(STAGES.map(s => [s.id, s]));

export const SOURCES = [
  { value: "website", label: "Website" }, { value: "referral", label: "Someone referred them" }, { value: "social", label: "Social media" },
  { value: "event", label: "Event or expo" }, { value: "walk_in", label: "Walked in" }, { value: "phone", label: "Phoned" }, { value: "other", label: "Other" },
];
export const REASONS = [
  { value: "no_reply", label: "Stopped replying" }, { value: "budget", label: "Budget did not fit" }, { value: "location", label: "Location did not work" },
  { value: "not_suitable", label: "Not the right partner" }, { value: "chose_other", label: "Chose another brand" }, { value: "other", label: "Other" },
];
export const labelOf = (list, v) => list.find(x => x.value === v)?.label || "";
export const contactText = e => [e.phone, e.email].filter(Boolean).join(" · ");
