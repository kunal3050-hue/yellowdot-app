/**
 * PhoneStudents.jsx — the student directory as a phone screen. Display only;
 * pages/Students owns the data and opens the profile. Editing and deleting are
 * on the profile itself.
 */
import { useState } from "react";
import { ChevronRight, UserPlus } from "lucide-react";
import { MobileBarActions } from "../components/MobileBar";
import { Avatar, BarButton, Chip, ClassSelect, Empty, GhostList, PhoneTools, Problem, classesOf, useSearch } from "../components/PhoneUI";

const statusOf = s => s.Status || "Active";

export default function PhoneStudents({ loading, failed, onRetry, students, onOpen, onAdd }) {
  const [search, setSearch] = useState("");
  const [cls, setCls] = useState("");
  const [status, setStatus] = useState("Active");
  const searchBox = useSearch(search, setSearch, "Name, ID, parent or phone");

  const q = search.trim().toLowerCase();
  const count = key => students.filter(s => statusOf(s) === key).length;
  const rows = students
    .filter(s => (status === "All" || statusOf(s) === status) && (!cls || s.Class === cls))
    .filter(s => !q || [s.Student_Name, s.Student_ID, s.Father_Name, s.Mother_Name, s.Father_WhatsApp, s.Mother_WhatsApp]
      .some(v => String(v || "").toLowerCase().includes(q)))
    .sort((a, b) => (a.Student_Name || "").localeCompare(b.Student_Name || ""));

  return (
    <div className="pu">
      <MobileBarActions>
        {searchBox.button}
        {onAdd && <BarButton icon={UserPlus} label="Add student" onClick={onAdd} />}
      </MobileBarActions>

      <PhoneTools search={searchBox.field}>
        <ClassSelect classes={classesOf(students)} value={cls} onChange={setCls} />
        {["Active", "Inactive", "Alumni"].map(k => (
          <Chip key={k} label={k} count={loading ? null : count(k)} active={status === k} onClick={() => setStatus(k)} />
        ))}
        <Chip label="All" count={loading ? null : students.length} active={status === "All"} onClick={() => setStatus("All")} />
      </PhoneTools>

      {loading && students.length === 0 ? <GhostList /> : failed ? (
        <Problem text="Could not load the students. Check your connection." onRetry={onRetry} />
      ) : rows.length === 0 ? (
        <Empty>No students match.</Empty>
      ) : (
        <ul className="pu-list">
          {rows.map(s => (
            <li key={s.Student_ID || s.id} className="pu-row">
              <button className="pu-open" onClick={() => onOpen(s.Student_ID || s.id)}>
                <Avatar name={s.Student_Name || ""} photo={s.Profile_Image} />
                <span className="pu-info">
                  <span className="pu-name">{s.Student_Name}</span>
                  <span className="pu-meta">{[s.Class, s.Father_Name || s.Mother_Name].filter(Boolean).join(" · ")}</span>
                </span>
                <ChevronRight size={18} className="pu-chev" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
