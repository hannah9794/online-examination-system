# BSEMS — Deployment Guide (Phase 12)

This guide puts BSEMS online using only free plans:
- **Firebase Spark**: sign-in and database;
- **Netlify Free**: the website;
- **GitHub Free**: the code.

**No card or billing is needed at any step.** If a screen asks for payment, stop and tell Claude.

## How to read this guide

Every step has the same four parts:

- **Where:** the website or page to open.
- **Do:** one action per line, using the exact words on the screen, **in bold**.
- **You should see:** what the screen shows when the step worked.
- **If it looks different:** what to do instead. When in doubt, send Claude a screenshot.

Steps marked **You** need your own Google, GitHub or Netlify sign-in. Steps marked **Claude** are done in this repository.

## Progress

| Part | What | Who | Status |
|---|---|---|---|
| A | Create the Firebase project | You | Done |
| B | Turn on email sign-in | You | Done |
| C | Create the database | You | Done |
| D | Send Claude the four config values | You | Done |
| — | Put the values in the code, check and test them | Claude | Done |
| E | Merge the pull request into `main` | You | Done |
| F | Deploy the security rules and indexes | You | Done (rules live; 20 indexes enabled) |
| G | Create the Netlify website | You | Done: https://bsems-demo.netlify.app (made public) |
| H | Connect Firebase to the website address | You | Done: authorised domain added. The custom email action URL would not save ("An error occurred updating action URL"), so emails use Firebase's standard page for now. This is cosmetic; retry later. |
| I | Create the first administrator (you) | You | **Next** (paused by the owner) |
| J | Check the live website | Claude | |

---

## Part E — Merge the pull request (You, about 2 minutes)

**Where:** <https://github.com/hannah9794/online-examination-system/pull/1>, signed in to GitHub as the owner.

**Do:**
1. At the top, check the label under the title says **Open** (green).
2. Click the **Conversation** tab (the first tab, under the title).
3. Scroll to the **very bottom** of the page.
4. Find the box that says **This branch has no conflicts with the base branch**.
5. Click the green **Merge pull request** button.
6. A text box opens with a second green button. Click **Confirm merge**.

**You should see:**
- the label at the top changes to **Merged** (purple);
- the page says **Pull request successfully merged and closed**.

**If it looks different:**
- **No Merge button:** check, at the top right, that you are signed in as the repository owner.
- **A Delete branch button appears:** do **not** click it. Claude still needs the branch.
- **Anything else:** send Claude a screenshot of the bottom of the page.

---

## Part F — Deploy the security rules and indexes (You, about 10 minutes)

The rules decide who may read and write what. Until this part is done, the database refuses everything, which is safe but unusable. This part runs in **Google Cloud Shell**: a free command window inside your browser, with nothing to install.

**Where:** <https://shell.cloud.google.com>, signed in with the **same Google account** you used for Firebase.

**Do:**
1. If a box about terms of service appears, tick to agree and click **Start Cloud Shell** (or **Continue**).
2. Wait until you see a black or dark area with a line ending in `$`. This is where you paste commands.
3. Copy the **first** command below, click in the dark area, paste it (**Ctrl+V**, or right-click then **Paste**) and press **Enter**:
   ```bash
   git clone --depth 1 https://github.com/hannah9794/online-examination-system.git
   ```
   **You should see:** a few lines ending in `done.`
4. Paste the **second** command and press **Enter**:
   ```bash
   cd online-examination-system
   ```
   **You should see:** the line before `$` now ends in `online-examination-system`.
5. Paste the **third** command and press **Enter**:
   ```bash
   npx -y firebase-tools@16.0.1 login --no-localhost
   ```
   1. If it asks **Allow Firebase to collect CLI usage information?**, type `n` and press **Enter**.
   2. It shows a long link. Click it, or copy it into a new browser tab.
   3. Choose your Google account and click **Allow**.
   4. The page shows a **code**, a long line of letters and numbers. Click **Copy**.
   5. Go back to Cloud Shell, paste the code after **Enter authorization code:**, and press **Enter**.

   **You should see:** `Success! Logged in as ...` with your email.
6. Paste the **fourth** command and press **Enter**:
   ```bash
   npx -y firebase-tools@16.0.1 deploy --only firestore:rules,firestore:indexes --project bsems-demo
   ```
   **You should see:** after a minute or two, `Deploy complete!`.

**Check it worked:**
1. Open <https://console.firebase.google.com>, then project **bsems-demo**, then **Firestore**.
2. Click the **Rules** tab. The first line should be `rules_version = '2';`, followed by many BSEMS rules.
3. Click the **Indexes** tab. You should see a list of about 20 indexes. Some may say **Building** for a few minutes, which is normal.

**If it looks different:**
- **An error with red text:** copy the red lines (or take a screenshot) and send them to Claude.
- **`Error: Failed to authenticate`:** repeat step 5.
- **Cloud Shell asks you to choose a project:** ignore it. The commands above name the project themselves.

---

## Part G — Create the Netlify website (You, about 5 minutes)

**Where:** <https://app.netlify.com>

**Do:**
1. Click **Sign up** (or **Log in**), then choose **GitHub**.
2. If GitHub asks **Authorize Netlify**, click **Authorize Netlify**.
3. If Netlify asks questions about you or your team, answer anything and choose the **Free** plan if asked. **Never enter card details.**
4. Click **Add new site** (or **Add new project**), then **Import an existing project**.
5. Click **GitHub**.
6. If GitHub asks where to install Netlify:
   1. choose your account;
   2. choose **Only select repositories**;
   3. pick **online-examination-system**;
   4. click **Install** (or **Save**).
7. In Netlify's list of repositories, click **online-examination-system**.
8. Fill in the settings:
   - **Branch to deploy:** `main`;
   - **Base directory:** leave empty;
   - **Build command:** leave **empty**;
   - **Publish directory:** `public`.
9. Click **Deploy** (it may say **Deploy online-examination-system**).
10. Wait about a minute until the status says **Published**.
11. Change the address:
    1. click **Site configuration** (or **Project configuration**);
    2. click **Change site name** (or **Change project name**);
    3. type `bsems-demo` and click **Save**. If that name is taken, try `bsems-demo-school`.

**You should see:** your address near the top, for example **https://bsems-demo.netlify.app**. Open it, and the BSEMS **Sign in** page should appear.

**Send Claude:** the exact address shown.

**If it looks different:**
- **The deploy says Failed:** send Claude a screenshot of the deploy log.
- **The page shows "Not configured yet":** tell Claude.
- **The page shows "Page not found":** check that the Publish directory in step 8 is `public`.

---

## Part H — Connect Firebase to the website address (You, about 5 minutes)

**Where:** <https://console.firebase.google.com>, then project **bsems-demo**.

In this part, `YOUR-ADDRESS` means your Netlify address **without** `https://`, for example `bsems-demo.netlify.app`.

**Do: allow the website address**
1. In the left menu, click **Authentication**.
2. Click the **Settings** tab.
3. Click **Authorized domains** on the left of that page.
4. Click **Add domain**.
5. Type `YOUR-ADDRESS`, for example `bsems-demo.netlify.app`, with no `https://` and no `/` at the end.
6. Click **Add**.

**You should see:** your address in the list, under `localhost` and `bsems-demo.firebaseapp.com`.

**Do: make password-reset and verification emails open BSEMS**
1. Still in **Authentication**, click the **Templates** tab.
2. Click **Password reset** on the left.
3. Click the **pencil icon ✎** at the top right of the template.
4. At the bottom, click **Customize action URL**.
5. Type `https://YOUR-ADDRESS/auth-action.html`, for example `https://bsems-demo.netlify.app/auth-action.html`.
6. Click **Save**.

**You should see:** the action URL shown under the template. It applies to all the email templates.

**If it looks different:** send Claude a screenshot.

---

## Part I — Create the first administrator (You, about 5 minutes)

There is deliberately no way for a website visitor to make themselves an administrator. You do it once, here in the Firebase console.

**Do: request an account on the live website**
1. Open your website, for example `https://bsems-demo.netlify.app`.
2. Click **Request an account**.
3. Fill in:
   - **Full name**;
   - **Email address:** your real email;
   - **I am a:** choose **Teacher**. You become the administrator in the next section;
   - **Password** and **Confirm password:** a new password.
4. Click **Request account**.

   **You should see:** **Request received**.
5. Open your email inbox and click the **verification link** from Firebase. Check the spam folder if you can't find it.

**Do: make yourself the administrator**
1. Open <https://console.firebase.google.com>, then **bsems-demo**, then **Firestore**, then the **Data** tab.
2. Click the **users** collection.
3. Click the one document in it. Its ID is a long code.
4. Find the field **role**, which shows `null`:
   1. click the **pencil icon ✎** beside it;
   2. change the **type** to **string** and the **value** to `admin`;
   3. click **Update**.
5. Find the field **status**, which shows `pending`:
   1. click the **pencil icon ✎**;
   2. change the value to `active`;
   3. click **Update**.
6. Go back to your website and **sign in** with your email and password.

**You should see:** a **first-run setup** page asking for the school's name and details. Fill it in and save. You are now in the **Administrator** portal.

**If it looks different:**
- **"Your account is awaiting approval":** check both fields in steps 4 and 5, sign out, and sign in again.
- **Anything else:** send Claude a screenshot.

Later teachers are approved inside BSEMS, and pupils are created by an administrator. For the demonstration, use **made-up** pupils and teachers, not real ones.

---

## Part J — Check the live website (Claude)

**You:** send Claude your website address, if you haven't already.

**Claude:**
1. **Asks permission to reach that one address.** This sandbox can only reach approved websites, so you will see an approval prompt. Click **Approve**.
2. **Runs the checker**, which needs no password:
   ```bash
   npm run verify:deploy -- https://bsems-demo.netlify.app
   ```
   It checks:
   - HTTPS and every security header;
   - that no page shows security-policy or console errors;
   - that the portals send signed-out visitors to sign in;
   - that Firebase sign-in answers from the live address.
3. **Saves the results** in `docs/qa/deploy-verify.txt`.

The last acceptance check is that **you** have signed in on the live website (Part I). Claude never asks for your password.

---

## Reference

**Free-plan limits:**
- **Firestore (Spark):**
  - 50,000 reads, 20,000 writes and 20,000 deletes a day;
  - 1 GiB stored.

  **Admin → Settings → Free-tier usage** estimates an examination's share of these limits. If a daily limit is reached, requests are refused until 08:00 Ghana time, and nothing is charged.
- **Netlify Free:** a monthly bandwidth allowance. BSEMS pages are small, so a school demonstration stays far inside it.

**Updating the website later:**
- Merge an approved pull request into `main` (Part E). Netlify updates the site within a minute or two.
- If Claude says a phase changed the security rules or indexes, repeat Part F. Use `git pull` in step 3 if the folder is already there, then continue from step 4.

**Optional extra protection:**
1. Open **Google Cloud console**, then **APIs & Services**, then **Credentials**.
2. Open **Browser key**.
3. Under **Application restrictions**, choose **Websites** and add:
   - `https://YOUR-ADDRESS/*`
   - `https://bsems-demo.firebaseapp.com/*`
4. Click **Save**.

This is free. Ask Claude before doing it, so it can re-check the website afterwards.
