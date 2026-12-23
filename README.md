# XUP Faculty Substitution App

A timetable, faculty-availability and substitution-management tool for
Xavier University, Patna & SXCMT.

## Running it locally

    npm install
    npm run dev

## Where the data lives

All data is kept in **one Google Sheet**, so everyone who opens the app sees
the same timetable, absences and substitutions, and changes reach every open
copy within about a minute. The app talks to the Sheet through a small
Apps Script web app (`apps-script/Code.gs`).

- **Anyone with the link** can view.
- **Only admins** (listed on the Sheet's `Admins` tab) can make changes. They
  press **Coordinator** at the top right and sign in with their name and
  password. Every change is recorded on the `Log` tab with who made it.
- If two admins save at the same moment, neither change is lost: the second
  save is re-applied on top of the first.

### One-time setup

1. Create a new Google Sheet (e.g. "XU Faculty Substitution Database").
2. **Extensions → Apps Script**. Delete what's there, paste the whole of
   `apps-script/Code.gs`, and save.
3. Choose `setup` in the function dropdown and press **Run**. Approve the
   permissions. The Sheet now has its tabs, including `Admins`.
4. On the `Admins` tab, put each admin's name in column A and a password in
   column B. Change the sample password in row 2.
   **Do not share the Sheet itself** — the passwords are on it.
5. Back in Apps Script: **Deploy → New deployment → Web app**,
   *Execute as:* **Me**, *Who has access:* **Anyone** → **Deploy**.
   Copy the **Web app URL** (ends in `/exec`).
6. Paste that URL into `src/config.js`, then build and deploy as below.
7. Open the app, sign in as Coordinator, open **Data & Backup** and either
   bring over the data saved in your browser by the older version, or load
   the built-in odd-semester data.

If you later change `Code.gs`, use **Deploy → Manage deployments → Edit →
Version: New version** so the URL stays the same.

### Updating the Apps Script

When a new version of `apps-script/Code.gs` comes with the app (this version
adds the leave tabs), open the Sheet → **Extensions → Apps Script**, replace
everything with the new `Code.gs`, save, then **Deploy → Manage deployments →
Edit (pencil) → Version: New version → Deploy**. The URL stays the same, so
`src/config.js` doesn't change. Until this is done the app shows a red notice,
because leave entries would not be saved.

### Editing in the Sheet directly

You can fix things straight in the Sheet (a misspelt name, a room number).
Open copies of the app pick the change up on their next refresh. Keep the
header row as it is, and keep everything as plain text.

### Semesters

Each semester has its own class list, timetable and F&M / Activity roster.
Start a new one from **Data & Backup → Start a new semester**; switch between
them with the semester picker at the top. Absences and substitutions are
kept by date, so the **Monthly Report** works across semesters.

## Leave

Leave is recorded on the **Absences** tab: faculty, leave type (CL, TL, EL, or
"Other" for on-duty days that don't count), one day or a range, half day,
reason. The **Leave** tab shows, for the chosen leave year, how many days of
each type every faculty member has taken, their allowance, and what is left;
download it for Excel. Set the yearly allowance for each type (and the month
the leave year starts) at the bottom of the Leave tab; a faculty member with a
different entitlement gets their own figure from their row.

## Substitution report

Every substitution is registered when it is assigned, with the reason the
teacher was away (their leave type and reason). The **Substitution Report** tab
shows any month: extra classes per faculty member, and the full register of
who took which class, on whose behalf and why — downloadable for Excel.

## Bell schedules

UG classes run 9:00–2:50 (P1–P6). M.Com classes run 7:00–1:00, so M.Com P3 is
the same time as UG P1. The app compares classes by clock time, so a teacher
who has an M.Com class at 9:00 is never offered as a substitute for a UG class
at 9:00, and the Free-Faculty Finder lists all eight times of the day.

## Even Semester 2026

The Even Semester 2026 timetable (generated 21-12-2026) is built in. On an
existing Sheet, sign in as Coordinator and use **Data & Backup → Load Even
Semester 2026**; on an empty Sheet, **Load the built-in timetables** loads both
semesters. See `docs/even-2026-import-notes.md` for what was checked.

## Deploying to GitHub Pages (repository: XU-Faculty-Substitution-App)

1. On GitHub, create a new repository named **XU Faculty Substitution App**
   (GitHub turns the spaces into hyphens: `XU-Faculty-Substitution-App`).
   Leave it empty — no README.
2. Paste your Apps Script web app URL into `src/config.js`.
3. From this folder:
   ```
   git init
   git add -A
   git commit -m "XU Faculty Substitution App"
   git branch -M main
   git remote add origin https://github.com/SupriyaShree207/XU-Faculty-Substitution-App.git
   git push -u origin main
   npm install
   npm run deploy
   ```
4. Repository → Settings → Pages → Source = branch `gh-pages` / `(root)`.
5. Visit https://SupriyaShree207.github.io/XU-Faculty-Substitution-App/

The build uses a relative base path, so it works from any repository name.
