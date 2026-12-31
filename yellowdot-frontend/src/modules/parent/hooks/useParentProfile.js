/**
 * useParentProfile — fetch the authenticated parent's profile + children.
 * Returns { parent, children, views, loading, error, reload }. `views` says
 * which optional records the school shares: { attendance, foodMenu, naps }.
 */

import { useCallback, useEffect, useState } from "react";
import parentService from "../services/parentService";

export default function useParentProfile() {
  const [parent,   setParent]   = useState(null);
  const [children, setChildren] = useState([]);
  const [views,    setViews]    = useState(null);
  const [loading,  setLoading]  = useState(true);
  const [error,    setError]    = useState(null);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await parentService.getParentProfile();
      setParent(data.parent || null);
      setChildren(data.children || []);
      setViews(data.views || null);
    } catch (e) {
      setError(e?.response?.data?.error || e.message || "Failed to load profile.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { reload(); }, [reload]);

  return { parent, children, views, loading, error, reload };
}
