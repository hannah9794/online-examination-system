# BSEMS — Basic School Examination Management System

An online examination system for basic schools in Ghana (Basic 1 to Basic 9), built as an academic project. Administrators, teachers and students each get their own portal for managing classes, setting and taking examinations, marking, and publishing results.

> **Status:** in development. Phases 1–11 (plan, project structure, database and security rules, design system, authentication, administrator, teacher and student portals, the examination engine, marking and results, and integration and QA) are complete in the emulator. The QA results are in [`docs/QA_REPORT.md`](docs/QA_REPORT.md). See [`docs/PROGRESS.md`](docs/PROGRESS.md) for what works today and what is still pending, and [`PROJECT_PLAN.md`](PROJECT_PLAN.md) for the approved architecture and roadmap.

## Technology

| Layer | Technology |
|---|---|
| Front end | HTML5, CSS3, vanilla JavaScript (ES modules, no framework, no build step) |
| Authentication | Firebase Authentication (email/password) |
| Database | Cloud Firestore, protected by Firestore Security Rules |
| Hosting | Netlify (free plan, `*.netlify.app` with HTTPS), deployed from GitHub |
| Plans | Firebase **Spark** (free), Netlify **Free**, GitHub **Free** — no paid services |

Development-only tools (never shipped to users): Firebase CLI and Emulator Suite, `@firebase/rules-unit-testing`, Playwright, Node's built-in test runner.

## Repository layout

```
public/                 Everything Netlify serves
  index.html            Sign-in page
  register.html, pending.html, forgot-password.html, auth-action.html, change-password.html   Account pages
  404.html
  admin/ teacher/ student/   Role portals (guarded; all three portals complete; student/exam.html is the exam room)
  assets/               CSS (design tokens and components), Inter font, SVG icon sprite
  styleguide.html       Hidden component reference (fictional data)
  js/config/            Public Firebase web configuration
  js/core/              Firebase initialisation, SDK wrappers, shared utilities
  js/pages/             Scripts for standalone pages
  js/components/        Shared UI: app shell, tables, forms, dialogs, toasts, states
  js/services/ portals/ exam/   Filled in later phases
  _headers _redirects   Netlify security headers and redirects
firestore.rules         Firestore Security Rules (see docs/DATA_MODEL.md)
firestore.indexes.json  Firestore composite indexes
firebase.json           Emulator and rules/index deployment settings
netlify.toml            Netlify settings (publish "public", no build command)
scripts/                Local dev server, emulator seed data (fictional), secret scanner
tests/                  unit/, rules/, e2e/ tests
docs/                   Progress log and academic documentation
```

## Running locally

### Prerequisites

- **Node.js 20 or newer**
- **Java 25 or newer** (required by the Firebase Emulator Suite)
- For end-to-end tests: Playwright with Chromium (`npm install --no-save playwright && npx playwright install chromium` if it is not already installed)

### Steps

1. Install the dev tools:

   ```bash
   npm install
   ```

2. In one terminal, start the local Auth and Firestore emulators. The emulator UI is at http://127.0.0.1:4000.

   ```bash
   npm run emulators
   ```

3. In a second terminal, serve the site:

   ```bash
   npm run serve
   ```

4. Optionally, load the fictional demonstration school into the emulators. Run this while the emulators are running:

   ```bash
   npm run seed
   ```

   It prints demo sign-ins. They exist **only in the local emulator** and use the password `Demo-pass-2026`. The seeded data includes an admin, three teachers, 18 students in Basic 4, 6 and 9, a pending account request, and a Basic 6 Mathematics test that is open for three hours from the moment of seeding.

5. Open http://127.0.0.1:5173/ and sign in, for example as `admin@demo.bsems.test`, `k.mensah@demo.bsems.test` (teacher) or the pupil username `BS-2026-0007`. Emails sent by the Auth emulator (verification, password reset) are not delivered: their links appear in the emulator log and in the Emulator UI at http://127.0.0.1:4000/auth. The component style guide is at http://127.0.0.1:5173/styleguide.html (see [`docs/DESIGN_SYSTEM.md`](docs/DESIGN_SYSTEM.md)).

When the site runs on `localhost` or `127.0.0.1`, it **always uses the emulators** (project `demo-bsems`). A local session can never read or change the real database.

### Tests

```bash
npm run test:unit
```

```bash
npm run test:rules
```

```bash
npm run test:e2e
```

```bash
npm run check:secrets
```

`test:unit` covers logic and configuration and needs no emulator. `test:rules` (Security Rules: 80 allow/deny cases) and `test:e2e` (browser tests) start the emulators automatically. `check:secrets` scans every file that could be committed for credentials. `qa:weight` measures each portal's first-load size (see `docs/QA_REPORT.md`).

## Connecting a real Firebase project

All of this is done once, by the project owner, in the [Firebase console](https://console.firebase.google.com/), on the free **Spark** plan. Do not upgrade the plan or add billing.

1. Create a project, and decline Google Analytics (it isn't needed).
2. **Build → Authentication → Get started → Email/Password → Enable.**
3. **Build → Firestore Database → Create database → production mode.** Choose the location carefully: it cannot be changed later.
4. **Project settings → Your apps → Web (`</>`) → Register app.** Don't enable Firebase Hosting; Netlify hosts the site.
5. Copy `apiKey`, `authDomain`, `projectId` and `appId` into `public/js/config/firebase-config.js`.

These web configuration values are **public identifiers, not secrets**. Every visitor's browser receives them, and the data is protected by the Security Rules. **Never** commit service-account keys, CLI tokens, passwords or `.env` files.

Deploying the Security Rules and indexes is done by the project owner. The demo seed script is for the emulators only and must never be pointed at the real project. Either:

- run this on your own computer, after `npx firebase-tools login` and copying `.firebaserc.example` to `.firebaserc` with your project ID:

  ```bash
  npx firebase-tools deploy --only firestore
  ```

- or paste `firestore.rules` into **Firestore → Rules** in the console.

## Security principles

- Every permission is enforced by Firestore Security Rules. Checks in the browser exist only to make the interface helpful.
- Students never receive answer keys before results are released, and no score is ever calculated in a student's browser.
- Examination deadlines use the server's clock (`request.time`), not the device clock.
- Strict Content Security Policy and other security headers (`public/_headers`).
- Only fictional data is used in development and testing.

## Deployment

### First administrator (real Firebase project)

There is deliberately no "first user becomes admin" route. To create the first administrator:

1. Request an account on the deployed site (it starts as `pending`).
2. In the Firebase console → Firestore → `users/<your uid>`, set `role` to `admin` and `status` to `active`. Only project members can do this; the console bypasses the rules.
3. Sign in again. The **first-run setup** wizard asks for the school details and creates the system settings. Every later administrator is approved inside the app.

For password-reset and verification emails to open BSEMS, set **Authentication → Templates → Customise action URL** to `https://<your-site>.netlify.app/auth-action.html`.

The site is deployed from the `main` branch through Netlify's GitHub integration: publish directory `public`, no build command. **Step-by-step instructions are in [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).** They cover the Firebase project, deploying the rules and indexes from Google Cloud Shell, the Netlify site, authorised domains, the email action URL and the first administrator. Before deploying, `npm run check:config` checks the Firebase web config. After deploying, `npm run verify:deploy -- https://<site>.netlify.app` checks the live site: headers, CSP, pages and Firebase Auth, with no account needed.
