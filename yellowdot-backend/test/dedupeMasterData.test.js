const test   = require("node:test");
const assert = require("node:assert");
const { planDedupe } = require("../scripts/lib/dedupeMasterData");

test("keeps the referenced copy and moves everything off the duplicates", () => {
  const departments = [
    { id: "d1", name: "Academics", createdAt: "2026-01-01" },
    { id: "d2", name: "academics ", createdAt: "2026-01-01" },
    { id: "d3", name: "Accounts" },
  ];
  const designations = [
    { id: "g1", name: "Teacher", departmentName: "Academics", departmentId: "d2" },
    { id: "g2", name: "Teacher", departmentName: "Academics", departmentId: "d1" },
    { id: "g3", name: "Accountant", departmentName: "Accounts", departmentId: "d3" },
  ];
  const staff = [{ id: "s1", departmentId: "d2", designationId: "g2" }, { id: "s2", departmentId: "", designationId: "" }];
  const p = planDedupe({ departments, designations, staff });
  assert.deepEqual(p.deptMerge, { d1: "d2" }, "d2 is referenced by s1 and g1");
  assert.deepEqual(p.desigMerge, { g1: "g2" }, "g2 is referenced by s1");
  assert.deepEqual(p.designationMoves, [{ id: "g2", departmentId: "d2" }], "kept Teacher pointed at the retired d1");
  assert.deepEqual(p.staffMoves, [], "s1 already points at both keepers");
});

test("a kept designation pointing at a retired department is moved", () => {
  const p = planDedupe({
    departments: [{ id: "a", name: "X", createdAt: "1" }, { id: "b", name: "X", createdAt: "2" }],
    designations: [{ id: "g", name: "T", departmentName: "X", departmentId: "b" }],
    staff: [{ id: "s", departmentId: "b", designationId: "g" }],
  });
  assert.deepEqual(p.deptMerge, { a: "b" });
  const p2 = planDedupe({
    departments: [{ id: "a", name: "X", createdAt: "1" }, { id: "b", name: "X", createdAt: "2" }],
    designations: [{ id: "g", name: "T", departmentName: "X", departmentId: "b" }, { id: "h", name: "U", departmentName: "X", departmentId: "a" }],
    staff: [],
  });
  assert.deepEqual(p2.deptMerge, { b: "a" }, "tie on references: oldest wins");
  assert.deepEqual(p2.designationMoves, [{ id: "g", departmentId: "a" }]);
});

test("already-merged rows are ignored and single copies untouched", () => {
  const p = planDedupe({
    departments: [{ id: "a", name: "X" }, { id: "b", name: "X", mergedInto: "a" }],
    designations: [], staff: [],
  });
  assert.deepEqual(p.deptMerge, {});
});
