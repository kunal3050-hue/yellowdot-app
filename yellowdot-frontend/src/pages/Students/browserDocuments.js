/**
 * browserDocuments.js — papers stranded in this browser
 *
 * Until December 2026 the Documents tab kept files only in the browser they
 * were added from (localStorage, yd_docs_{studentId}). Photos were kept as a
 * small copy; for PDF and Word files only the name was kept, never the file.
 * This finds what is left here and moves what can be moved.
 */
import { staffDocuments } from "../../services/studentDocumentService";

const PREFIX = "yd_docs_";
const KNOWN = ["Birth Certificate", "Aadhaar Card", "Passport Photo", "Medical Record", "Transfer Certificate", "Other"];

const read = key => {
  try { const v = JSON.parse(localStorage.getItem(key) || "[]"); return Array.isArray(v) ? v : []; }
  catch { return []; }
};

/** [{ studentId, doc }] for every child with something left in this browser. */
export function strandedDocuments() {
  try {
    return Object.keys(localStorage)
      .filter(k => k.startsWith(PREFIX))
      .flatMap(k => read(k).map(doc => ({ studentId: k.slice(PREFIX.length), doc })));
  } catch { return []; }            // storage blocked
}

export function forget({ studentId, doc }) {
  const left = read(PREFIX + studentId).filter(d => d.id !== doc.id);
  if (left.length) localStorage.setItem(PREFIX + studentId, JSON.stringify(left));
  else localStorage.removeItem(PREFIX + studentId);
}

/** Moves every photo that still has a picture. A copy is dropped only once the server has it. */
export async function moveStranded(items) {
  let moved = 0, failed = 0;
  for (const item of items.filter(i => i.doc.dataUrl)) {
    try {
      const blob = await (await fetch(item.doc.dataUrl)).blob();
      await staffDocuments.upload(item.studentId, blob, KNOWN.includes(item.doc.type) ? item.doc.type : "Other", item.doc.name);
      forget(item);
      moved++;
    } catch { failed++; }
  }
  return { moved, failed };
}
