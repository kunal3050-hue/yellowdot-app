import { useAuth } from "../contexts/AuthContext";
import { isBypassRole } from "../config/permissions";

/** True when the signed-in user may open routeKey (bypass roles always may). */
export default function useCanRoute(routeKey) {
  const { can, role, devRole } = useAuth();
  return isBypassRole(devRole || role) || can(routeKey);
}
