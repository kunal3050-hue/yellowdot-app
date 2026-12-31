/**
 * FamilyProfile.jsx — one family on its own page (desktop only).
 * The list at /families shows the same family beside the list; this page
 * keeps /families/:familyId links working.
 *
 * URL: /families/:familyId
 */
import { useNavigate, useParams } from "react-router-dom";
import { PageShell, PageHeader } from "../../components/ui";
import { useIsMobile } from "../../hooks/useIsMobile";
import { UseAComputer } from "./familyKit";
import FamilyDetail from "./FamilyDetail";

export default function FamilyProfile() {
  const isPhone = useIsMobile();
  const { familyId } = useParams();
  const navigate = useNavigate();
  if (isPhone) return <UseAComputer />;
  return (
    <PageShell header={<PageHeader title="Family" onBack={() => navigate("/families")} backLabel="Families" />}>
      <FamilyDetail familyId={familyId} onDeleted={() => navigate("/families")} />
    </PageShell>
  );
}
