# BSEMS — Quality Assurance Report (Phase 11)

This report records the integration and QA work of Phase 11:
- what was tested, how and with what result;
- what was fixed;
- what could **not** be tested in this environment.

Every result below comes from a run whose full output is saved in [`docs/qa/`](qa/). Nothing is reported as passing unless it was run.

- **Run date:** see [`qa/run-date.txt`](qa/run-date.txt).
- **Environment:** Linux container, Node.js, Chromium (Playwright), Firebase Auth and Firestore emulators (project `demo-bsems`), fictional seed data only.
- **Not tested here:** the real Firebase project and Netlify. They are not connected yet; see Phases 12 and 13.

---

## 1. Regression results

| Suite | Command | Result | Saved output |
|---|---|---|---|
| Unit (pure logic) | `npm run test:unit` | **96 / 96 passed** | [`qa/unit.txt`](qa/unit.txt) |
| Security Rules | `npm run test:rules` | **80 / 80 passed** | [`qa/rules.txt`](qa/rules.txt) |
| End-to-end (Chromium, real rules, Auth + Firestore emulators) | `npm run test:e2e` | **110 / 110 passed** (about 4.5 minutes) | [`qa/e2e.txt`](qa/e2e.txt) |
| Secret scan | `npm run check:secrets` | **Passed** (164 committable files) | [`qa/secrets.txt`](qa/secrets.txt) |
| Page weight | `npm run qa:weight` | **Passed** (every first load under the guard) | [`qa/page-weight.txt`](qa/page-weight.txt) |
| Lighthouse (sign-in, register, forgot-password pages) | see §4 | Scores below | [`qa/lighthouse.txt`](qa/lighthouse.txt) |

**Final re-run after the full regression.** One spacing class on the usage page changed, and the report and docs were written. The Phase 11 end-to-end file was run again (**5 / 5 passed**), and so was the secret scan (**passed**, 169 files including the new docs). The saved logs are from the full run.

The only network message in the logs is the Firebase CLI trying to reach `firebase-public.firebaseio.com` for an update check. This sandbox blocks that host, and the check has no effect on the tests.

### New tests in Phase 11

**Unit tests (3 new + 1 extended):**
- the free-tier usage estimate;
- the Firebase console link;
- "an examination the administrator closed early counts as ended".

**End-to-end tests (5 new):**
1. **Whole-life journey through the UI.** Every step is done by clicking, as a real user would; no data is planted:
   1. the teacher writes a multiple-choice and a theory question;
   2. builds an examination from them and submits it;
   3. the administrator approves it and opens it now;
   4. the pupil sits it and hands in;
   5. the administrator closes it early;
   6. the teacher starts marking, runs automatic marking, marks the theory answer by hand (2.5 marks, with a comment) and submits;
   7. the administrator approves and publishes;
   8. the pupil opens the result from the dashboard and sees 4.5 / 5 and the comment.

   The test also checks the stored result (auto 2 + manual 2.5 = 4.5, 90 %, final) and that the audit log holds every step.
2. **Crawl of every page in the administrator menu**, at 1280 px and 360 px.
3. **The same crawl for the teacher menu.**
4. **The same crawl for the pupil menu.**

   Each crawl checks every page for:
   - a heading;
   - no "not found" or error page;
   - nothing left loading;
   - no console errors;
   - no sideways scrolling;
   - no serious axe accessibility violations (desktop for all roles, and phone for pupils, who use phones most).
5. **Free-tier usage page:**
   - the allowances are shown;
   - the estimate updates as you type and warns for a very large sitting;
   - "Count documents" agrees with the database.

---

## 2. Fixes and additions made in Phase 11

| # | Found by | Problem | Fix |
|---|---|---|---|
| 1 | Review against the plan | The **free-tier usage panel** (PROJECT_PLAN §8) had not been built. | New page **Settings → Free-tier usage** (shown below this table). |
| 2 | Integration review | Marking treated an examination as finished only when its time window passed. If the administrator **closed it early**, the teacher could not auto-mark absent pupils or submit until the original end time. | New `windowEnded()` in `core/marking.js`, used by the submit checklist, automatic marking and the submissions page. It counts closed or archived exams as ended. Covered by a unit test and by the journey test, which closes early. |
| 3 | Lighthouse | Firebase's `getAuth()` loads Google's pop-up sign-in helper from `apis.google.com`. BSEMS never uses it (email and password only), and the CSP blocks it, so every page logged a console error. | Auth is now set up with `initializeAuth` and no pop-up helper. The same three storage options as before are used, so "Keep me signed in on this device" works as before. Best-practices score went from 93 to **100**, and the console is clean. |
| 4 | Lighthouse | No early connection to the Firebase SDK host. | `<link rel="preconnect" href="https://www.gstatic.com" crossorigin>` on every page that loads the SDK. LCP on the sign-in page went from 4.1 s to **3.6 s** (simulated slow 4G). |
| 5 | Review | A System configuration hint still said "built in Phase 9". | Replaced with useful guidance about the autosave interval. |

**What the Free-tier usage page shows:**
- the Spark allowances (50,000 reads, 20,000 writes and 20,000 deletes a day; 1 GiB stored);
- what happens when an allowance runs out (requests are refused until midnight Pacific time, 08:00 in Ghana, and nothing is charged);
- a link to the real figures in the Firebase console (a web page cannot read them);
- a **cautious estimate of one examination's reads and writes**, from the number of pupils, its length, the number of questions and the monitoring pages open;
- **document counts** per collection and the stored size of pictures, using one aggregation query each;
- tips for keeping usage low.

**Other additions:**
- `npm run qa:weight` with `tests/perf/page-weight.test.js`, for repeatable page-weight measurement;
- the saved logs in `docs/qa/`;
- this report.

The rules and indexes did **not** change in Phase 11.

---

## 3. Free-tier fit (estimate)

The estimate uses `estimateExamUsage()` in `public/js/core/usage.js` (unit-tested), with the default 15-second autosave:

| Sitting | Writes (of 20,000/day) | Reads (of 50,000/day) | Fits in one day? |
|---|---|---|---|
| 40 pupils, 30 min, 30 questions, 1 monitor | 6,130 (30.7 %) | 6,100 (12.2 %) | Yes |
| 300 pupils, 90 min, 40 questions, 1 monitor | over the limit | — | No: the page suggests splitting over two days or a longer autosave interval |

The estimate is deliberately cautious. It assumes a save every interval for the whole sitting, but the exam room only saves when an answer has changed, so real use is usually lower. The real daily figures are in the Firebase console, which is linked from the page once a real project is connected.

---

## 4. Performance

### Page weight

Measured by `npm run qa:weight`: a fresh load with the cache disabled, gzip sizes as Netlify and the CDN serve them.

| Page | Requests | Our files (KiB) | Firebase SDK (KiB) | Total compressed (KiB) |
|---|---|---|---|---|
| Sign-in | 28 | 78.2 | 251.4 | **329.6** |
| Administrator dashboard | 71 | 170.7 | 251.4 | **422.1** |
| Teacher dashboard | 65 | 158.8 | 251.4 | **410.1** |
| Teacher question bank | 66 | 160.6 | 251.4 | **411.9** |
| Pupil dashboard | 48 | 116.4 | 251.4 | **367.7** |
| Pupil results | 48 | 116.4 | 251.4 | **367.7** |

- The Firebase SDK is about 60 % of every first load. It is fetched once from Google's CDN and then cached for a year.
- Our own files include the 48 KiB Inter font.
- The test fails if any first load grows past **600 KiB**. That figure is a regression guard chosen in this phase, not an approved requirement.

### Lighthouse 12.8.2

Mobile preset: simulated slow 4G and 4× CPU slowdown.

| Page | Performance | Accessibility | Best practices | FCP | LCP | TBT | CLS |
|---|---|---|---|---|---|---|---|
| Sign-in | 89 | 100 | 100 | 1.6 s | 3.6 s | 10 ms | 0.019 |
| Register | 90 | 100 | 100 | 1.5 s | 3.6 s | 10 ms | 0.018 |
| Forgot password | 91 | 100 | 100 | 1.6 s | 3.3 s | 0 ms | 0.011 |

Before the fixes in §2, the sign-in page scored 86 / 100 / 93 with a 4.1 s LCP.

**How it was run:**
- Lighthouse was installed in a temporary folder and is not a project dependency.
- Our files were served through the project's own server, with the production `_headers`, behind a gzip proxy.
- The Firebase SDK was served gzipped from `node_modules`. It is byte-identical to the CDN copy, but `www.gstatic.com` is blocked in this sandbox.
- The signed-in portal pages were not run through Lighthouse, because it cannot sign in. They are covered by the page-weight test and the axe crawl.

**Audits below 0.9, and why they stay:**
- **LCP / render-blocking:** the page waits for the SDK (about 250 KiB) before it can tell whether the user is signed in. The five small CSS files block rendering. This is the cost of the approved no-build-step stack, and it is acceptable for a school demonstration. A bundler would help, but it is a new tool and needs approval.
- **Unminified / unused JavaScript:** there is no build step by design (approved stack: plain HTML, CSS and JS).
- **Back/forward cache:** this audit failed only because the local dev server sent `Cache-Control: no-store`. *Correction made in Phase 12:* Netlify does not send `no-store`, so the earlier claim that this was "on purpose" was wrong for the live site. Since Phase 12:
  - the dev server copies Netlify's caching;
  - every page reloads itself when the browser restores it from the back/forward cache, so the sign-in checks always run again (covered by the sign-out → Back test).

---

## 5. Cross-browser and device checks

**Automated here:** Chromium only. The Playwright package can drive Firefox and WebKit, but their browsers are not installed. Downloading them is not possible in this sandbox and was not attempted, as the plan states.

The code avoids features that need recent browsers beyond these baseline versions:
- ES modules;
- CSS custom properties;
- `:focus-visible`;
- `<dialog>`;
- IndexedDB.

(`structuredClone` and other very new APIs are not used.)

**Manual checklist for you.** Please run it on a real device after the Netlify deployment in Phase 12. Tick each cell, or note the problem.

| Check | Chrome (Android phone) | Safari (iPhone) | Firefox (desktop) | Edge or Chrome (desktop) |
|---|---|---|---|---|
| Sign in with an email, and with a pupil number | | | | |
| "Keep me signed in on this device" off: closing the browser signs you out | | | | |
| Sidebar opens and closes; no sideways scrolling | | | | |
| Teacher: add a question with a picture from the camera or gallery | | | | |
| Pupil: start an exam; the timer counts down | | | | |
| Pupil: turn on airplane mode, answer, turn it off; answers saved ("Saved" shows) | | | | |
| Pupil: reload during the exam; answers and time are kept | | | | |
| Pupil: hand in; the reference code is shown | | | | |
| Image zoom on a picture question | | | | |
| Results page and CSV download (teacher and admin) | | | | |
| Print a report, or save it as PDF (admin) | | | | |
| Text readable at 200 % zoom; keyboard-only use (desktop) | | | | |

---

## 6. Known issues and limits

These are stated honestly, so they can be discussed in the final documentation.

1. **Only tested against the emulators.** The real Firebase project and Netlify are not connected yet (Phases 12 and 13). Rules and indexes must be deployed by the owner, as listed in `docs/PROGRESS.md`.
2. **Chromium only** in automated tests. Firefox, Safari and real phones need the manual checklist above.
3. **Trust model on the free plan.** There are no Cloud Functions on Spark, so:
   - marking runs in the **teacher's** browser and is protected by the rules, administrator approval and the audit log;
   - an approved teacher could still enter wrong marks;
   - the rules check totals and ownership, but not each question's mark.

   Pupils' browsers never mark anything.
4. **"Submit for approval" requirements are checked in the browser**; the rules only enforce the order of status steps. The administrator can return an incomplete submission.
5. **A pupil's device clock** is not trusted. The deadline is enforced by the server (rules) with a 60-second grace. The timer on screen is corrected using the server's clock when the exam starts or resumes. If the connection drops later, the on-screen timer keeps that correction, and the server still decides the deadline.
6. **Free-tier usage figures** are an estimate. The browser cannot read Google's live counters, so the page links to the Firebase console instead.
7. **Lighthouse LCP is about 3.3–3.6 s** on simulated slow 4G, because the Firebase SDK must load first (see §4).
8. **Large classes:** automatic marking writes all results in one batch, which allows about 490 pupils per examination. That is well above a basic school class.
9. **Pictures are stored in Firestore**, re-encoded to 240 KiB or less, because Firebase Storage is not part of the free plan used here. Even at the maximum size, that is over 4,000 pictures within the 1 GiB limit.
10. **No email delivery testing.** Password-reset and verification emails are sent by Firebase Auth. In the emulator they appear in the emulator's console, not an inbox. Real delivery is checked in Phase 13.
