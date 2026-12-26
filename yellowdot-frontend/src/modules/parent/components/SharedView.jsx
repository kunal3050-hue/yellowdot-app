/**
 * SharedView — shows a page only while the school shares that record.
 *
 * Settings > Parent App can switch off attendance, the food menu and the nap
 * log. The server refuses the data either way; this sends a family that opens
 * an old link or alert to Home instead of an error.
 */

import { Navigate } from "react-router-dom";
import { useActiveChild } from "../contexts/ActiveChildContext";

export default function SharedView({ view, children }) {
  const { loading, views } = useActiveChild();
  if (loading) return null;
  if (views?.[view] === false) return <Navigate to="/parent-home" replace />;
  return children;
}
