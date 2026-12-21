# BSEMS — Design System (Phase 4)

All three portals share this design system, so they look and behave the same. A live reference with fictional data is at **`/styleguide.html`**. The page is hidden from search engines and reads or writes nothing in the database.

## 1. Principles

- **Calm and functional.** The colours are flat, with 4 px corners (6 px for dialogs), 1 px borders and no gradients. Shadows appear only on overlays (dialogs, menus, toasts). The only motion is short opacity/position transitions, and they are switched off when the user prefers reduced motion.
- **Dense for staff, generous for pupils.** Staff portals use 14 px body text and 36 px controls. The student portal (`data-portal="student"`) uses 17 px text and 44 px touch targets.
- **Accessible by default.** The target is WCAG 2.1 AA: every colour pair is contrast-tested, there are visible focus indicators, everything works from the keyboard, and screen readers get proper labels and live announcements.
- **Safe by construction.** All content is built with the `h()` helper (`js/core/dom.js`), which only creates text nodes. `innerHTML` is refused, so user-entered text can't inject markup.

## 2. Tokens (`assets/css/tokens.css`)

| Group | Values |
|---|---|
| Brand | Primary `#013328` (sidebar, primary buttons, focus), white `#FFFFFF` |
| Text | `#15201C` main, `#4B5955` muted, `#5F6C68` subtle |
| Status | success `#17653A`, warning `#7C5200`, error `#B0241D`, info `#1D5487`, each with a light background and a border |
| Type | Inter (self-hosted variable font, Latin + Latin Extended, so Ghanaian letters such as Ɛ ɛ Ɔ ɔ display correctly), Arial fallback; 12 / 13 / 14 / 16 / 20 / 24 / 30 px scale |
| Spacing | 4 px base: 4, 8, 12, 16, 24, 32, 48 |
| Layout | sidebar 240 px / rail 64 px, top bar 56 px, content max 1440 px |

**Contrast** (`tests/unit/contrast.test.js`). All 29 text/background pairs are at least 4.5:1, and many are above 10:1. Form-control borders are at least 3:1 (WCAG 1.4.11).

## 3. Layout

| Width | Navigation |
|---|---|
| ≥ 1024 px | Full sidebar. The top-bar button collapses it to an icon rail, and the choice is remembered on that device. |
| 768–1023 px | Icon rail by default. Clicking a group icon expands the sidebar with that group open. |
| < 768 px | Off-canvas drawer. While it's open, focus moves into it and the page behind is `inert`. Escape or tapping the backdrop closes it and returns focus to the menu button. |

Navigation is grouped, as the requirements ask. For example, **Users** expands to Students, Teachers and Account approvals. Groups use `aria-expanded` and `aria-controls`. The current page has `aria-current="page"`, and its group opens automatically. A **Skip to main content** link is the first thing in the tab order.

## 4. Components (`js/components/`)

| Component | File | Notes |
|---|---|---|
| App shell | `app-shell.js` | Skip link, grouped sidebar, top bar, user menu (disclosure; Escape closes), `setActive()`, `setTitle()` |
| Buttons | CSS `.btn` | primary / secondary / ghost / danger, sm / lg, icon-only (requires `aria-label`), busy state (`aria-busy`) |
| Form fields | `form.js` | Visible labels, required marker, hint and error linked with `aria-describedby`, `aria-invalid`, show/hide password; `createForm()` validates on submit, shows a linked error summary and focuses the first invalid field |
| Validators | `core/validate.js` | required, email, length, password policy (8+ characters with a letter and a number), match, range, phone |
| Data table | `data-table.js` | Sortable headers (`aria-sort`, focus kept after sorting), row headers, loading skeleton, empty and error states, horizontally scrollable region on small screens |
| Search and filters | `toolbar.js` | Labelled search (debounced 300 ms) and filter selects, `role="search"` |
| Pagination | `pagination.js` | Previous/next to match Firestore cursor queries; "Showing 1–10 of 47" announced politely; rows-per-page |
| Dialogs | `dialog.js` | Native `<dialog>`: focus trap, Escape, focus returns to the opener. `confirmDialog()` puts initial focus on **Cancel** for destructive actions |
| Toasts | `toast.js` | Success/info/warning disappear after 5 s (`role="status"`); errors stay until dismissed (`role="alert"`) |
| States | `states.js` | Loading, empty (with next action), error (with retry), inline alerts, status badges with one consistent colour mapping |
| Stat card | `stat-card.js` | Dashboard figures; can link to the related list |
| Icons | `assets/icons/sprite.svg` | 57 original line icons, decorative by default (`aria-hidden`) |
| Print | `print.css` | Navigation and controls hidden, table borders added, for "Save as PDF" reports |

**Charts** (SVG, with a text alternative) will be added in Phase 6, together with the dashboards that use them.

## 5. Verification (Phase 4)

| Check | How | Result |
|---|---|---|
| Responsive layout | Playwright at 360, 768 and 1280 px: no horizontal overflow, correct navigation mode | Passed |
| Keyboard operation | Skip link, group toggles (Enter/Space), sidebar collapse, mobile drawer and Escape, table sorting, form errors, dialogs, user menu | Passed |
| Automated accessibility | axe-core: style guide at three sizes, drawer open, dialog open, form errors shown, student sizing; home and 404 pages; **no serious or critical violations** | Passed |
| axe sanity check | A deliberately unlabelled input and nameless button were injected: axe reported `label` and `button-name` | Confirms the check is effective |
| Colour contrast | Unit tests over the tokens | Passed |
| Content Security Policy | Console checked for errors and CSP violations under the production policy | Clean |

Automated checks can't catch everything. A manual screen-reader pass (NVDA/VoiceOver) and checks on real phones are planned for Phase 11.
