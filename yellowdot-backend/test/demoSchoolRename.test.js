/** The Little Stars demo school is a renamed copy: nothing may point back at the original. */
const test   = require("node:test");
const assert = require("node:assert");
const { renamer } = require("../scripts/lib/demoSchoolRename");

const rename = renamer(["enq-001", "cf-photo", "stu-002", "demo-teacher", "cf-photo__stu-002"]);

test("every id is renamed the same way wherever it appears", () => {
  assert.equal(rename("enq-001"), "ls-enq-001");
  assert.equal(rename("asha.k@mail.example.com"), "asha.k@littlestars.demo");
  assert.equal(rename("cf-photo__stu-002"), "ls-cf-photo__star-002");
  assert.equal(rename("chk__2026-12-30__demo-teacher"), "chk__2026-12-30__ls-teacher");
  assert.deepEqual(rename({ schoolId: "demo-school", by: "demo-teacher", links: ["enq-001"], marks: { "stu-002": true } }),
    { schoolId: "little-stars", by: "ls-teacher", links: ["ls-enq-001"], marks: { "star-002": true } });
});

test("mobile numbers become ones that cannot ring anyone", () => {
  for (const n of ["9876543210", "+91 98765 43210", "+919876543210"]) assert.match(rename(n), /^10000\d{5}$/, n);
  assert.equal(rename("2026-12-29"), "2026-12-29");
});

test("dates, numbers and timestamps are left alone", () => {
  const when = new Date();
  assert.deepEqual(rename({ when, n: 4500, off: null }), { when, n: 4500, off: null });
});
