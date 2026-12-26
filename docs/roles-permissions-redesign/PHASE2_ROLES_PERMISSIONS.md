# Phase 2.6 — Roles & Permissions

**Status:** Built and verified locally. Not deployed.
**Date:** 2026-12-09
**Process:** [KUE_BOXS_DESIGN_SYSTEM.md §20](../../KUE_BOXS_DESIGN_SYSTEM.md) · anatomy per [KUE_BOXS_LAYOUT_STANDARD.md](../../KUE_BOXS_LAYOUT_STANDARD.md)
**Scope rule honoured:** no business logic, API contract, permission or backend behaviour changed. Every endpoint the page called before, it calls now, with the same payloads.

---

## 1. Before / after

### Before

One 2,270-line file, `src/pages/RolesPermissions.jsx`, carrying its own design system:

- A private palette declared at the top of the file — `const T = { bg: "#F8F7F2", surface: "#FCFBF7", gold: "#f59e0b", … }` — warm ivory and amber against the rest of the app's white, navy and `#F4C400` yellow. The page read as a different product.
- A `PAGE_CSS` string injected through `<style>{PAGE_CSS}</style>` at render, holding `.yd-seg` / `.yd-module-row` rules nothing else used.
- **No dark mode.** Every colour was a literal, so the `.dark` block in `tokens.css` had nothing to act on.
- The role switcher was a custom dropdown in the middle of the header: you could not see how many roles existed, and comparing two roles meant opening a menu each time.
- Six hand-rolled overlays (sidebar preview, clone, new role panel, and the rest), each with its own backdrop, blur, animation, and close button — none of them focus-trapped.
- Blank states were ad-hoc divs; `window.confirm` handled archive and delete.
- A floating "glass island" save bar that covered the bottom row of the permission matrix.

The user's own words on the production page: *"This UI is very old and not at all up to the mark."*

### After

A folder module, `src/pages/RolesPermissions/`, ~1,450 lines across eight focused files plus a ~500-line stylesheet:

| File | What it holds |
|---|---|
| `index.jsx` | page shell, role list, KPIs, tab state, save/dirty handling, toasts |
| `RoleRail.jsx` | the persistent left rail of roles, searchable, System vs Custom |
| `PermissionMatrix.jsx` | the 95-permission grid: categories, module rows, action chips |
| `RoleInspector.jsx` | right rail — counts, pages visible/hidden, sidebar preview |
| `AdvancedPanel.jsx` | identity, landing page, centre/class access, financial controls |
| `ActivityPanel.jsx` | the audit trail |
| `NewRoleDrawer.jsx` | create: blank, from template, or copied from a role |
| `dialogs.jsx` | sidebar preview, duplicate, and a real confirm dialog |
| `rolesPermissions.css` | every page-specific rule, tokens only — no literal colours |

Structural changes, all presentation:

- **`PageShell` + `PageHeader` + `KpiRow`** — breadcrumbs, title, subtitle, New Role as `primaryAction`, refresh; four KPIs across the whole collection (roles, custom roles, staff assigned, permissions granted out of the total).
- **The dropdown became a rail.** Every role is visible at once with its permission count and staff count, grouped System / Custom, searchable.
- **Module rows read as rows** — name, the catalogue's own one-line description, then the action chips — instead of a dense strip of unlabelled toggles.
- **Canonical components throughout**: `Tabs`, `Card`, `Button`, `Input`, `Select`, `Badge`, `EmptyState`, `Skeleton`, `Modal`, `Drawer`.
- **The save bar is sticky in the content column**, not floating over the matrix.
- **`window.confirm` is gone.** Archive and delete use a `Modal` that says what will happen ("…it will fail if any staff member is still assigned to it").
- **Dark mode comes from the tokens**, not from a second set of colours.

![After — desktop, light](after-desktop-light.jpg)
![After — desktop, dark](after-desktop-dark.jpg)
![After — mobile, light](after-mobile-light.jpg)
![After — the New Role drawer](after-new-role-drawer.jpg)

---

## 2. Screenshots

Captured on the local stack (emulators + API + Vite), signed in as the seeded super admin:

| View | File |
|---|---|
| Desktop 1440×900, light | `after-desktop-light.jpg` |
| Desktop 1440×900, dark (`.dark` on `<html>`) | `after-desktop-dark.jpg` |
| Mobile 375×812, light | `after-mobile-light.jpg` |
| New Role drawer, step 2 | `after-new-role-drawer.jpg` |

No "before" capture is stored here: production still serves the old page behind Google sign-in, and the only before image is the one the user supplied in the conversation that started this work.

---

## 3. Accessibility review

| Check | Result |
|---|---|
| Keyboard | Every control is a real `<button>`, `<input>` or `<select>`. The category "Grant all" affordance is reachable and responds to Enter and Space. Tab order follows the visual order: rail → tabs → row actions → matrix → inspector. |
| Focus | `:focus-visible` rings on rail items, chips, category headers, templates and swatches; the app's global ring covers the canonical components. No `outline: none` anywhere in the page. |
| State for assistive tech | Action chips carry `aria-pressed`; the rail marks the open role with `aria-current`; category headers carry `aria-expanded`; the rail is a `<nav aria-label="Roles">` and the inspector an `<aside aria-label="Role summary">`. |
| Names | Chips used to be announced as "Create family_management"; they now read "Create — Family Management". Decorative dots, icons and emoji are `aria-hidden`. |
| Contrast | Every line of text moved from `--yd-text-muted` (#94A3B8 on white, 2.6:1 — under AA) to `--yd-text-soft` (#64748B, 4.8:1), and the same in dark. `--yd-text-muted` is left only on borders and on the deliberately dimmed "No access" rows, each of which sits beside an undimmed label. |
| Granted chips in dark | A granted chip is dark ink (`--yd-navy`) on the pale yellow fill. `--yd-text` and `--yd-black` both flip to white in dark mode while the fill does not, which would have made them unreadable. |
| Touch targets | Chips and "All" toggles are 28px on a fine pointer and 36px under `@media (pointer: coarse)`; rail items gain padding on touch. |
| Motion | `@media (prefers-reduced-motion: reduce)` disables the page's transitions; the canonical overlays already honour it. |

---

## 4. Performance

| Measure | Before | After |
|---|---|---|
| Route chunk (JS) | — | 44.34 kB / 12.33 kB gzip |
| Route chunk (CSS) | 0 (injected at runtime as a JS string) | 10.51 kB / 1.97 kB gzip |
| Lint errors (repo total) | 258 (budget) | **242** — 16 fewer |
| New dependencies | — | **none** |

The page's CSS is now a real stylesheet that Vite extracts, hashes and caches, instead of a string shipped inside the JS bundle and inserted into the DOM on every mount. The matrix memoises its filtered catalogue; the inspector derives its counts from the live editor state, so no extra fetch happens while editing.

---

## 5. Regression verification

Run against the local stack (Firestore + Auth emulators on `demo-kueboxs`, API on :5050, Vite on :5176), signed in as `super@demo.local`:

| Behaviour | Result |
|---|---|
| Role list loads, roles selectable | ✅ 6 seeded roles, rail and KPIs agree |
| Permission toggle + dependency rule | ✅ granting Create implies View |
| Dirty state → Save | ✅ `PUT` through `roleService.updatePermissions`; KPI moved 179→180/570; toast shown |
| Discard | ✅ returns to the stored permissions |
| Per-module "All" / per-category "Grant all" | ✅ |
| Permission filter box | ✅ matches label, description and category; filtered `EmptyState` when nothing matches |
| Advanced: landing page, colour, name | ✅ system roles correctly read-only |
| Advanced: centre and class access | ✅ real class names from `academicsService.getClasses()`, incl. "Abacus" |
| Advanced: financial controls | ✅ live `GET /api/roles/:roleId/capabilities`; Accountant may collect and invoice, not reverse, credit-note or change discounts |
| Activity | ✅ empty state on a fresh emulator; after a save, one `PERMISSIONS_UPDATED` entry with actor and time |
| Create role (template → details → create) | ✅ "Front Desk Lead" created, auto-selected, counts updated |
| Duplicate | ✅ dialog pre-fills "(copy)", copies the on-screen permissions |
| Sidebar preview | ✅ matches the sidebar's own rule (no `routeKey` ⇒ always visible, dev-only groups excluded) |
| Archive / Delete | ✅ confirm dialog, then the role leaves the rail and selection falls back |
| Backend suite | ✅ 684/684 passing |
| Production build | ✅ clean |

---

## 6. Two things found on the way, and what was done

1. **A shared Input bug, fixed.** `styles/mobile.css` set `.yd-input { padding: 10px 12px }` inside its media block, which overrode `.yd-input-has-left { padding-left: 36px }`. Every `Input` with a `leftIcon` in the app drew its icon on top of its own placeholder at mobile widths. Fixed at a specificity that block cannot undo — one rule, applies app-wide.

2. **A design-system dark-mode bug, not fixed here.** `.btn-primary` uses `color: var(--yd-black)`, and `--yd-black` flips to `#FFFFFF` in the `.dark` block while the yellow fill stays `#F4C400`. Every primary button in the app is white-on-yellow in dark mode. The fix is one line in `styles/components.css` (`color: var(--yd-navy)`), but it touches every page, so it belongs to a design-system pass rather than to this module's redesign.

Still open, unchanged by this work: the `SYSTEM — READ ONLY` framing on system roles sits beside an editable landing-page select and editable permission chips. That is a product decision about what a system role may change, not a visual one.

---

## 7. Follow-up — the access switch and the pending-change treatment

Shipped after the first production review ("make it more modern, like a toggle on
and off"). Two changes, one behavioural question settled first.

### Why a switch here and not everywhere

42 of the catalogue's 98 permissions are `view`, and `applyPermissionDependencies`
already treats `view` as the master of its module: granting any verb grants view,
revoking view revokes every verb. That rule used to fire invisibly. The row now
leads with a switch bound to `view` in its own column, so "can this role open this
page?" is a control you can read straight down the page, and the rule it obeys is
on screen instead of behind it.

The verbs stay chips. They are a multi-select, not a power switch, and five
switches in a row would read as five independent systems. A granted chip now
carries a tick as well as a fill, so state is not colour-only, and it is tinted by
its own risk — a granted **Delete** is red-bordered, a granted **View** is not.
A module whose only action is view is now just the switch.

### Why the pending-change treatment came with it

A switch implies the change has happened. On a page with a Save button it has not.
So the page says what is pending, in four places:

| Where | What it says |
|---|---|
| Changed row | yellow left accent, tinted background, `CHANGED` pill |
| Category header | `N changed` — a collapsed category cannot hide an edit |
| Save bar | `N permissions changed, not saved yet.` (was: "You have unsaved permission changes.") |
| Role rail | `Unsaved` on the role being edited |

The draft moved from `RoleWorkspace` up to the page for this, keyed by role id
(`{ roleId, permissions }`), so a draft for another role simply does not apply.
That is what resets the editor when you switch roles — no effect, no extra state.

### The switch is now one component

`components/ui/Switch.jsx`. The markup already existed as CSS-only `.yd-switch`
used by a local `Toggle` in `Settings.jsx`; rather than write a second one, the
rules moved to `styles/components.css` (plus a `:focus-visible` ring on the track
and a reduced-motion block) and `Settings.jsx` now does `const Toggle = Switch;`,
so no call site there changed and the app has one switch implementation.

### Verified

| Check | Result |
|---|---|
| Grant access, revoke access | ✅ switch, row accent, header count, save bar count, rail badge all agree |
| Dependency made visible | ✅ revoking Students access cleared its granted **Delete**; KPI 12 → 10/98, pages visible 12 → 11 |
| Risk on a granted verb | ✅ `✓ Delete` red-tinted beside yellow `Create`/`Edit` |
| Discard | ✅ every pending marker clears, counts return |
| Save | ✅ 274 → 275/588, bar and markers clear |
| Dark mode | ✅ `CHANGED` and `Unsaved` are navy-on-yellow, not the flipped `--yd-black` |
| Mobile 375px | ✅ switch stays on the name's line (grid, not wrapping flex); save-bar text takes its own line above the buttons |
| Settings page | ✅ renders through the shared `Switch`, no console errors |
| Build / lint budget | ✅ clean / 242 of 258 errors |

Screenshots: `switch-light-pending.jpg`, `switch-dark-pending.jpg`,
`switch-mobile-pending.jpg`.

No backend file changed in this follow-up.
