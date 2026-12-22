# BSEMS — Deployment Guide (Phase 12)

This guide puts BSEMS online using only free plans:
- **Firebase Spark**: sign-in and database;
- **Netlify Free**: the website, at `https://<your-site-name>.netlify.app`;
- **GitHub Free**: the code.

No billing account, card or paid plan is needed at any step. If any screen asks for one, stop: you are on the wrong option.

A few steps need your own Google, GitHub and Netlify sign-ins, so only you can do them. They are marked **You**. Steps marked **Claude** are done in this repository.

| # | Step | Who | Takes |
|---|---|---|---|
| 1 | Create the Firebase project, turn on email sign-in, create the database | You | 10 min |
| 2 | Register the web app and send Claude its config (public values) | You → Claude | 5 min |
| 3 | Check and commit the config; merge the pull request into `main` | Claude, then you | 5 min |
| 4 | Deploy the Security Rules and indexes from Google Cloud Shell | You | 10 min |
| 5 | Create the Netlify site from GitHub | You | 5 min |
| 6 | Allow the Netlify domain in Firebase; set the email link address | You | 5 min |
| 7 | Create the first administrator | You | 5 min |
| 8 | Verify the live site (`npm run verify:deploy`) and record the results | Claude | 5 min |

---

## 1. Firebase project (You)

1. Go to <https://console.firebase.google.com> and choose **Create a project**.
2. Name it, for example `bsems-<your-school>`. The project ID shown under the name is permanent.
3. **Turn Google Analytics off.** BSEMS does not use it.
4. When the project is ready, check the plan badge says **Spark (no-cost)**. Do not upgrade.
5. **Build → Authentication → Get started → Sign-in method → Email/Password → Enable** (the first switch only; leave "Email link" off) **→ Save**.
6. **Build → Firestore Database → Create database.**
   - Choose a location near Ghana, for example `europe-west1 (Belgium)`. **The location cannot be changed later.**
   - Choose **Start in production mode**. Everything is locked until step 4 deploys the real rules.

## 2. Web app config (You → Claude)

1. Open **Project settings** (the gear icon), then **General → Your apps** and click the web icon `</>`.
2. Give the app a nickname, such as `BSEMS web`.
   - **Do not tick Firebase Hosting.** Netlify hosts the site.
3. Firebase shows a `firebaseConfig` block. Send Claude these four values in the chat:
   - `apiKey`
   - `authDomain`
   - `projectId`
   - `appId`

These four values are **public by design**: every visitor's browser downloads them, and the Security Rules protect the data. They are not passwords.

**Never send Claude** any of these, now or later:
- a **service-account key** (a JSON file);
- a **CI token**;
- a password.

## 3. Config and `main` (Claude, then You)

**Claude:**
1. Puts the values in `public/js/config/firebase-config.js`.
2. Runs `npm run check:config`, which checks their shape.
3. Runs the full test suites, then commits.

**You:** merge [pull request #1](https://github.com/hannah9794/online-examination-system/pull/1) into `main`:
1. Click **Ready for review** if it is still a draft.
2. Click **Merge pull request**.

Netlify will deploy from `main`. From then on, `main` changes only when you merge an approved phase.

## 4. Security Rules and indexes (You, in Google Cloud Shell)

There are 20 indexes, so they are deployed with the Firebase command-line tool rather than typed in by hand. Google Cloud Shell runs it in your browser, free, with nothing to install.

1. Open <https://shell.cloud.google.com> while signed in with the same Google account as Firebase, and accept the terms.
2. Paste these lines one at a time, pressing Enter after each. Replace `YOUR-PROJECT-ID` with the `projectId` from step 2:

   ```bash
   git clone --depth 1 https://github.com/hannah9794/online-examination-system.git
   ```
   ```bash
   cd online-examination-system
   ```
   ```bash
   npx -y firebase-tools@16.0.1 login --no-localhost
   ```
   The login command prints a link. Open it, sign in, copy the code shown and paste it back into Cloud Shell.
   ```bash
   npx -y firebase-tools@16.0.1 deploy --only firestore:rules,firestore:indexes --project YOUR-PROJECT-ID
   ```
3. It should end with `Deploy complete!`.
4. In the Firebase console, check:
   - **Firestore → Rules** shows the BSEMS rules, starting with `rules_version = '2';`;
   - **Firestore → Indexes** lists the composite indexes. They may show "Building" for a few minutes.

**Deploy the rules again** every time a later phase says they changed: repeat step 2 with `git pull` instead of `git clone`.

## 5. Netlify site (You)

1. Sign up or sign in at <https://app.netlify.com> with **GitHub**. The free plan is enough.
2. **Add new site → Import an existing project → GitHub**, then authorise Netlify for **this repository only**.
3. Choose `online-examination-system`, then fill in:
   - **Branch to deploy:** `main`;
   - **Build command:** leave **empty**;
   - **Publish directory:** `public`.

   These match `netlify.toml`.
4. Click **Deploy**.
5. **Site configuration → Change site name**: choose a name, for example `bsems-<your-school>`. The site is then at `https://bsems-<your-school>.netlify.app`.

HTTPS is automatic on `*.netlify.app`. Nothing else needs to be set: the security headers are in `public/_headers` and the redirects in `public/_redirects`.

## 6. Connect Firebase to the Netlify domain (You)

1. **Firebase → Authentication → Settings → Authorized domains → Add domain**, then enter `bsems-<your-school>.netlify.app`, without `https://`.
2. **Firebase → Authentication → Templates.** Open **Password reset**, click the pencil icon, then **Customise action URL**. Enter:

   `https://bsems-<your-school>.netlify.app/auth-action.html`

   This applies to all templates. Password-reset and verification emails will then open BSEMS's own page, which follows the school's design and security policy.
3. **Optional extra protection.** In **Google Cloud console → APIs & Services → Credentials**, open the "Browser key" Firebase created. Under **Application restrictions**, choose **Websites** and add:
   - `https://bsems-<your-school>.netlify.app/*`
   - `https://YOUR-PROJECT-ID.firebaseapp.com/*`

   This is free, and stops other websites from using the key. The Security Rules already protect the data either way.

## 7. First administrator (You)

There is deliberately no "first user becomes admin" route.

1. On the live site, choose **Request an account** and register with your own email.
2. Click the link in the verification email.
3. **Firebase → Firestore → `users` → your document:** set `role` to `admin` and `status` to `active`. Only project members can do this, because the console bypasses the rules.
4. Sign in on the live site. The **first-run setup** asks for the school's details and creates the system settings.
5. Every later teacher and administrator is approved inside BSEMS. Pupils are created by an administrator.

Use **fictional** pupils and teachers for the demonstration (see Phase 13). Do not enter real pupils' records.

## 8. Verify the live site (Claude)

Send Claude the site address. This sandbox can reach only approved hosts, so Claude will ask you to allow that one address (an approval prompt). Claude then runs:

```bash
npm run verify:deploy -- https://bsems-<your-school>.netlify.app
```

It needs no account or password. It checks:
- HTTPS and every security header exactly as written in `public/_headers`;
- caching;
- the `/login` redirect and the 404 page;
- that `_headers` and `_redirects` are not served;
- the public config on the site;
- that every public page loads with **no console errors and no CSP violations**;
- that each portal sends a signed-out visitor to sign in;
- that **Firebase Auth answers from the live domain**. It tries to sign in with a made-up account under the reserved `.invalid` domain and expects "incorrect".

The output is saved in `docs/qa/deploy-verify.txt`.

**Signing in with your real account** (step 7) is the last acceptance check, and only you can do it: Claude never asks for your password.

---

## Free-plan limits to keep in mind

- **Firestore (Spark):**
  - 50,000 reads, 20,000 writes and 20,000 deletes per day;
  - 1 GiB stored.

  **Admin → Settings → Free-tier usage** estimates an examination's share of these limits and links to the live figures.
- **Netlify Free:** a monthly bandwidth and build allowance. BSEMS has no build step, and its pages are small (see `docs/QA_REPORT.md`), so a school demonstration stays far inside it.
- If a daily Firestore limit is reached, requests are refused until the reset at midnight Pacific time (08:00 in Ghana). **Nothing is charged** on Spark.

## Updating the live site later

- Merge an approved pull request into `main`, and Netlify redeploys within a minute or two.
- CSS, JavaScript and HTML are revalidated on every visit, so users get the new version straight away.
- Fonts and images are cached for a week; their files do not change.
- If a phase changes `firestore.rules` or `firestore.indexes.json`, repeat step 4.
