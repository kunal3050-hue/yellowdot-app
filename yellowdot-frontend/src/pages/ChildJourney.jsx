// Child Journey — staff. Phone: ChildJourneyPhone.jsx; desktop:
// ChildJourneyDesktop.jsx (both redesigned 2026-12-31).

import { useIsMobile } from "../hooks/useIsMobile";
import ChildJourneyPhone from "./ChildJourneyPhone";
import ChildJourneyDesktop from "./ChildJourneyDesktop";

export default function ChildJourney() {
  const isMobile = useIsMobile();
  return isMobile ? <ChildJourneyPhone /> : <ChildJourneyDesktop />;
}
