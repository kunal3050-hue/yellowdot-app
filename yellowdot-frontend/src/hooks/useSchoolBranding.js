/**
 * useSchoolBranding — the school's own name and logo, for anything printed
 * ─────────────────────────────────────────────────────────────────────────
 * A certificate is handed to a parent, so it must carry the SCHOOL's identity,
 * not the platform's. PLATFORM_NAME ("KUE BOXS Care") is the CRM this school
 * runs on; printing it where the school's name belongs is the software vendor
 * signing a child's award. It stays only as the last-resort fallback, so a
 * sheet is never headed by an empty string.
 *
 * Field order mirrors Topbar's existing read, with one deliberate difference:
 * Topbar prefers branding.reportHeader, which schools use for a longer letter-
 * head line. A certificate wants the plain school name, so school.name comes
 * first here and reportHeader is the fallback.
 *
 * settingsService.getAll() already falls back to DEFAULT_SETTINGS when the
 * backend is unreachable, so this cannot throw the page down; a failure just
 * leaves the fallback name in place.
 */

import { useEffect, useState } from "react";
import settingsService from "../services/settingsService";
import directImageUrl from "../utils/directImageUrl";
import { PLATFORM_NAME } from "../config/environment";

export default function useSchoolBranding() {
  const [branding, setBranding] = useState({ name: PLATFORM_NAME, logoUrl: "", loaded: false });

  useEffect(() => {
    let alive = true;
    settingsService.getAll()
      .then((s) => {
        if (!alive) return;
        setBranding({
          name: s?.school?.name || s?.branding?.reportHeader || PLATFORM_NAME,
          // A Google Drive "share" link serves a viewer page, not an image, and
          // renders as nothing at all. This is the same normalisation the other
          // printed documents apply — see utils/directImageUrl.
          logoUrl: directImageUrl(s?.branding?.logoUrl || s?.school?.logoUrl || ""),
          loaded: true,
        });
      })
      .catch(() => {
        if (alive) setBranding(b => ({ ...b, loaded: true }));
      });
    return () => { alive = false; };
  }, []);

  return branding;
}
