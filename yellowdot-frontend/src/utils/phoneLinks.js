/** phoneLinks.js — call and WhatsApp links for a phone number as typed. */

export function telLink(phone) {
  const n = String(phone || "").replace(/[^\d+]/g, "");
  return n ? `tel:${n}` : "";
}

/** A WhatsApp chat link for an Indian mobile number, or "" when it is not one. */
export function whatsappLink(phone, text = "") {
  let d = String(phone || "").replace(/\D/g, "");
  if (d.length === 10) d = `91${d}`;
  else if (d.length === 11 && d.startsWith("0")) d = `91${d.slice(1)}`;
  if (d.length < 11 || d.length > 13) return "";
  return `https://wa.me/${d}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
}
