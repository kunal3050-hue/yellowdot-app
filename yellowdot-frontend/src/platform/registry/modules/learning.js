/**
 * learning.js — Module Registry: academics and the child's developmental record
 * PLATFORM ARCHITECTURE §5
 *
 * Academics is deliberately FIVE modules, not one, because each screen carries
 * its own routeKey in permissions.js and its own row in the Roles UI. Collapsing
 * them into one entry would silently widen access.
 */
import { defineModule } from "../defineModule.js";
import { sectionMatchPaths } from "../../../config/pageSections.js";

export const academicsClassesModule = defineModule({
  id: "academics_classes",
  label: "Classes",
  icon: "BookOpen",
  category: "academics",
  capability: "classes_batches.view",
  actions: ["view"],
  keywords: ["class", "classes", "section", "academic structure"],
  // C4, Care experience review (2026-07-31): removed by explicit decision,
  // same reasoning as studentsModule in people.js — a browse/reference
  // screen, not a work-queue destination. Stays reachable via the sidebar.
  routes: [
    {
      path: "/academics/classes", routeKey: "academics-classes", label: "Classes", icon: "BookOpen",
      nav: [{ category: "academics", order: 10, matchPaths: sectionMatchPaths("classes") }],
      grid: { section: "academics", label: "Classes", icon: "BookOpen",
              description: "Set up class sections and academic structure." },
    },
  ],
});

export const academicsBatchesModule = defineModule({
  id: "academics_batches",
  label: "Batches",
  icon: "Layers",
  category: "academics",
  capability: "classes_batches.view",
  actions: ["view"],
  keywords: ["batch", "batches", "timing", "group"],
  routes: [
    {
      path: "/academics/batches", routeKey: "academics-batches", label: "Batches", icon: "Layers",
      // A tab of Classes — config/pageSections.js.
      grid: { section: "academics", label: "Batches", icon: "Layers",
              description: "Organise batch timings and groupings." },
    },
  ],
});

export const academicsTeacherAllocationModule = defineModule({
  id: "academics_teacher_allocation",
  label: "Teacher Allocation",
  icon: "Briefcase",
  category: "academics",
  capability: "academic_allocation.view",
  actions: ["view"],
  keywords: ["teacher", "allocation", "assign teacher", "class teacher"],
  routes: [
    {
      path: "/academics/teacher-allocation", routeKey: "academics-teacher-allocation",
      label: "Teacher Allocation", icon: "Briefcase",
      // A tab of Classes — config/pageSections.js.
      grid: { section: "academics", label: "Teacher Allocation", icon: "GraduationCap",
              description: "Assign teachers to the classes they lead." },
    },
  ],
});

export const academicsClassroomAllocationModule = defineModule({
  id: "academics_classroom_allocation",
  label: "Classroom Allocation",
  icon: "Grid",
  category: "academics",
  capability: "academic_allocation.view",
  actions: ["view"],
  keywords: ["classroom", "room", "allocation", "space"],
  routes: [
    {
      path: "/academics/classroom-allocation", routeKey: "academics-classroom-allocation",
      label: "Classroom Allocation", icon: "Grid",
      // A tab of Classes — config/pageSections.js.
      grid: { section: "academics", label: "Classroom Allocation", icon: "School",
              description: "Assign physical rooms to classes and batches." },
    },
  ],
});

export const academicsStudentAllocationModule = defineModule({
  id: "academics_student_allocation",
  label: "Student Enrollment",
  icon: "UserCheck",
  category: "academics",
  capability: "student_enrollment.view",
  actions: ["view"],
  keywords: ["enrollment", "enrolment", "student allocation", "placement"],
  routes: [
    {
      path: "/academics/student-allocation", routeKey: "academics-student-allocation",
      label: "Student Enrollment", icon: "UserCheck",
      // A tab of Classes — config/pageSections.js.
      grid: { section: "admissions", label: "Student Allocation", icon: "ListChecks",
              description: "Place admitted students into their class and batch." },
    },
  ],
});

/**
 * My Classes — a teacher's own classes and batches with hours, room and the
 * children in each, from Teacher Allocation. A staff-phone destination (Care
 * card); it also opens on a computer. Rides the "academics-classes" page key
 * and classes_batches.view, which teachers already hold, so it needs no new
 * grant; it is not in the sidebar.
 */
export const myClassesModule = defineModule({
  id: "my_classes",
  label: "My Classes",
  icon: "Users",
  category: "academics",
  capability: "classes_batches.view",
  actions: ["view"],
  keywords: ["my classes", "my class", "my batch", "my children", "class list", "roster"],
  surfaces: { care: { order: 200, roles: { teacher: 10 } } },
  routes: [
    { path: "/my-classes", routeKey: "academics-classes", label: "My Classes", icon: "Users" },
  ],
});

/**
 * Child Journey. Three rbacConfig permission modules (observations,
 * journey_media, artwork) all map to the single "child-journey" routeKey;
 * `observations.view` is the baseline gate for reaching the module at all.
 */
export const childJourneyModule = defineModule({
  id: "child_journey",
  label: "Child Journey",
  icon: "BookOpen",
  category: "child_journey",
  capability: "observations.view",
  featureFlag: "CHILD_JOURNEY",
  actions: ["view", "create", "edit", "delete"],
  keywords: ["journey", "milestone", "observation", "artwork", "memories", "portfolio", "photo", "photos", "video", "videos"],
  surfaces: { care: { order: 30, roles: { teacher: 30 } } },
  routes: [
    {
      path: "/child-journey", routeKey: "child-journey", label: "Child Journey", icon: "BookOpen",
      nav: [{ category: "people", order: 20, matchPaths: ["/child-journey/"] }],
      grid: { section: "students", label: "Child Journey", icon: "Sparkles",
              description: "Milestones, artwork and memories for every child." },
    },
    { path: "/child-journey/observe",   routeKey: "child-journey", capability: "observations.create" },
    { path: "/child-journey/artwork",   routeKey: "child-journey", capability: "artwork.create" },
    { path: "/child-journey/media",     routeKey: "child-journey", capability: "observations.create" },
    { path: "/child-journey/milestone", routeKey: "child-journey", capability: "observations.create" },
  ],
});

/**
 * Certificates. Two routes behind ONE routeKey: reaching the module at all is
 * `certificates.view`, and the admin-tier gate on issuing is the capability
 * `certificates.create`, which /certificates/issue declares and which the
 * backend enforces independently with authorize(). Splitting the issue screen
 * onto its own routeKey would have put the admin gate in the sidebar instead
 * of on the action, and a teacher would lose the register with it.
 */
export const certificatesModule = defineModule({
  id: "certificates",
  label: "Certificates",
  icon: "Award",
  category: "child_journey",
  capability: "certificates.view",
  actions: ["view", "create", "edit", "delete"],
  keywords: ["certificate", "certificates", "graduation", "award", "achievement",
             "participation", "attendance award", "print", "diploma"],
  routes: [
    {
      path: "/certificates", routeKey: "certificates", label: "Certificates", icon: "Award",
      nav: [{ category: "people", order: 30, matchPaths: ["/certificates/"] }],
      grid: { section: "students", label: "Certificates", icon: "Award",
              description: "Issue, reprint and track certificates for every child." },
    },
    { path: "/certificates/issue", routeKey: "certificates", capability: "certificates.create" },
  ],
});

/**
 * Lesson Plans & Curriculum — week, month and year plans, the activity
 * library by age and learning area, ticking activities done, and sharing the
 * week with parents. Teachers plan; the year plan is admin-tier.
 */
export const lessonPlansModule = defineModule({
  id: "lesson-plans",
  label: "Lesson Plans",
  icon: "NotebookPen",
  category: "academics",
  capability: "lesson_plans.view",
  actions: ["view", "create", "edit", "delete"],
  keywords: ["lesson", "lesson plan", "curriculum", "weekly plan", "activity", "activities", "theme", "syllabus", "planner", "learning area"],
  surfaces: { care: { order: 64, roles: { teacher: 20, admin: 64 } } },
  routes: [
    {
      path: "/lesson-plans", routeKey: "lesson-plans", label: "Lesson Plans", icon: "NotebookPen",
      nav: [{ category: "academics", order: 60 }],
      grid: { section: "academics", label: "Lesson Plans", icon: "NotebookPen",
              description: "Week, month and year plans, the activity library, and sharing with parents." },
    },
  ],
});

/**
 * Home activities — a few things a week for families to try at home,
 * suggested from the class's lesson plan. Teachers send them, with worksheets,
 * and see which families joined in; parents answer at /parent-home-activities.
 */
export const homeActivitiesModule = defineModule({
  id: "home-activities",
  label: "Home Activities",
  icon: "House",
  category: "academics",
  capability: "home_activities.view",
  actions: ["view", "create", "edit", "delete"],
  keywords: ["home activities", "home activity", "homework", "worksheet", "worksheets", "try at home", "parents", "activity", "holiday homework"],
  surfaces: { care: { order: 65, roles: { teacher: 21, admin: 65 } } },
  routes: [
    {
      path: "/home-activities", routeKey: "home-activities", label: "Home Activities", icon: "House",
      nav: [{ category: "academics", order: 60.5 }],
      grid: { section: "academics", label: "Home Activities", icon: "House",
              description: "Send families simple things to try at home that follow the week's lesson plan." },
    },
  ],
});

/**
 * Timetable — each class's repeating Monday–Saturday schedule and day changes
 * (holidays, special days), with the week's lesson plan activities by
 * learning area. Admins build it on a computer; teachers and parents read it
 * on their phones (parents through /parent-timetable).
 */
export const timetableModule = defineModule({
  id: "timetable",
  label: "Timetable",
  icon: "CalendarClock",
  category: "academics",
  capability: "timetable.view",
  actions: ["view", "create", "edit", "delete"],
  keywords: ["timetable", "time table", "schedule", "daily schedule", "routine", "class schedule", "periods", "day plan", "holiday"],
  surfaces: { care: { order: 63, roles: { teacher: 19, admin: 63 } } },
  routes: [
    {
      path: "/timetable", routeKey: "timetable", label: "Timetable", icon: "CalendarClock",
      nav: [{ category: "academics", order: 59 }],
      grid: { section: "academics", label: "Timetable", icon: "CalendarClock",
              description: "Each class's daily schedule and day changes, for teachers and parents." },
    },
  ],
});

/**
 * Assessments & Progress Reports — a skills checklist by age group and
 * learning area, ratings and remarks by term with moments from Child Journey,
 * principal review, and a progress report PDF for parents.
 */
export const assessmentsModule = defineModule({
  id: "assessments",
  label: "Assessments",
  icon: "ClipboardCheck",
  category: "academics",
  capability: "assessments.view",
  actions: ["view", "create", "edit", "delete"],
  keywords: ["assessment", "progress report", "report card", "skills", "checklist", "rating", "term", "remarks", "evaluation", "portfolio"],
  surfaces: { care: { order: 65, roles: { teacher: 21, admin: 65 } } },
  routes: [
    {
      path: "/assessments", routeKey: "assessments", label: "Assessments", icon: "ClipboardCheck",
      nav: [{ category: "academics", order: 61 }],
      grid: { section: "academics", label: "Assessments", icon: "ClipboardCheck",
              description: "Skills ratings by term, teacher remarks, review, and progress report PDFs for parents." },
    },
  ],
});

export default [
  academicsClassesModule, academicsBatchesModule, academicsTeacherAllocationModule,
  academicsClassroomAllocationModule, academicsStudentAllocationModule, myClassesModule, childJourneyModule,
  certificatesModule, lessonPlansModule, homeActivitiesModule, timetableModule, assessmentsModule,
];
