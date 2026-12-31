/**
 * usePlans — the subscription packages, for the operator console.
 * Null while loading, and if they could not be loaded; pages work without
 * them, showing a package's stored id instead of its name.
 */
import { useEffect, useState } from "react";
import { tenantService } from "../services/tenantService";

export function usePlans() {
  const [catalog, setCatalog] = useState(null);
  useEffect(() => {
    let on = true;
    tenantService.plans().then(c => on && setCatalog(c)).catch(() => {});
    return () => { on = false; };
  }, []);
  return catalog;
}
