/**
 * settingsForm.js — what the Settings page checks and tidies before saving.
 * Pure functions, so they can be tested without the page.
 */

const str = (v) => String(v ?? "").trim();

/** Keys whose value differs from what is saved. */
export function changedKeys(saved, draft) {
  return Object.keys(draft).filter((k) => String(saved[k] ?? "") !== String(draft[k] ?? ""));
}

/** Trim text, and give a bare "www.school.com" the https:// a link needs. */
export function normaliseSection(section, data) {
  const out = Object.fromEntries(
    Object.entries(data).map(([k, v]) => [k, typeof v === "string" ? v.trim() : v]),
  );
  if (section === "school" && out.website && !/^[a-z][a-z\d+.-]*:/i.test(out.website)) {
    out.website = `https://${out.website}`;
  }
  return out;
}

function isWebUrl(value) {
  try {
    const u = new URL(value);
    return /^https?:$/.test(u.protocol) && u.hostname.includes(".");
  } catch {
    return false;
  }
}

/** Field name -> message, for the fields that need fixing. Blank is fine unless required. */
export function validateSection(section, d) {
  const errors = {};

  if (section === "school") {
    if (!str(d.name)) errors.name = "Enter your school's name.";

    const thisYear = new Date().getFullYear();
    const year = str(d.establishedYear);
    if (year && !(/^\d{4}$/.test(year) && Number(year) >= 1800 && Number(year) <= thisYear)) {
      errors.establishedYear = `Enter a year between 1800 and ${thisYear}.`;
    }

    // A school may list two numbers: "98200 00000 / 022 2770 0000".
    const phones = str(d.phone).split(/[,/;]/).map(str).filter(Boolean);
    if (phones.some((p) => !/^\+?[\d\s().-]+$/.test(p) || !/^\d{7,15}$/.test(p.replace(/\D/g, "")))) {
      errors.phone = "Enter a valid phone number.";
    }

    if (str(d.email) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(str(d.email))) {
      errors.email = "Enter a valid email address.";
    }
    if (str(d.website) && !isWebUrl(str(d.website))) {
      errors.website = "Enter a web address, like www.yourschool.com.";
    }
    if (str(d.logoUrl) && !isWebUrl(str(d.logoUrl))) {
      errors.logoUrl = "Paste the full link, starting with https://.";
    }
  }

  if (section === "academic") {
    if (d.startDate && d.endDate && d.endDate <= d.startDate) {
      errors.endDate = "The year must end after it starts.";
    }
    for (let t = 1; t <= Number(d.termCount || 0); t++) {
      const start = d[`term${t}Start`], end = d[`term${t}End`];
      if (start && end && end <= start) errors[`term${t}End`] = "The term must end after it starts.";
    }
  }

  return errors;
}
