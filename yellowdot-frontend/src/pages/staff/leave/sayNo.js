import leaveService from "../../../services/leaveService";
import { firstName } from "../overview/overviewFormat";

/** Ask why, then turn the request down. Resolves false when the question was closed instead. */
export async function sayNo(request) {
  const why = window.prompt(`Say no to ${firstName(request.displayName)}’s leave? You can add a reason; they will see it.`, "");
  if (why === null) return false;
  await leaveService.reject(request.requestId, why.trim());
  return true;
}
