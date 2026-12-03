# Bloom Promo & SKU Diff Manager

Internal web app for Bloom Pharmacy's online store team. It turns the monthly
promo Excel sheets from management into a tracked, versioned list of offers:

- **Upload every version** of a month's sheet (V.5, V.6, V.7 …). The app compares it with the previous version and shows **Added / Modified / Cancelled / Expired & dropped / Unchanged** offers, field by field.
- **Done on Shopify** checkbox on every offer. The state carries over to newer versions automatically.
- **⚠️ MODIFIED AFTER SHOPIFY SETUP — ACTION REQUIRED** when a version changes the dates, mechanic, discount, channel or scope of an offer you already set up, or cancels it, with the exact old → new values.
- **Offers by brand**, with every wave on a month timeline, overlap warnings and quick filters (Active today, Starting tomorrow, Ending soon, Needs Shopify action, Changed after setup, Date range).
- **Outlook-style calendar** (Month, Week, Agenda) with channel colours, ✓ / ○ / ⚠️ indicators and a details panel.
- **SKU lists** (Included / Excluded) linked to offers, list version diff, and **Shopify collection reconciliation** with ADD / REMOVE lists, copy buttons and CSV export.
- **Monthly execution report** with Excel export and print-to-PDF.
- **Email reminders** per offer (1 day before start, start day, end day, or custom), sent as one daily digest.
- **Username + password login** (Supabase Auth). All data is protected by Row Level Security.

Stack: React 18 + Vite + TypeScript + Tailwind CSS, SheetJS, FullCalendar,
TanStack Query, Supabase (Postgres, Auth, Storage, Edge Functions, pg_cron),
Resend for email, GitHub Pages for hosting.

---

## Contents

1. [What you need](#1-what-you-need)
2. [Run it on your computer](#2-run-it-on-your-computer)
3. [Set up Supabase (database + login)](#3-set-up-supabase-database--login)
4. [Create your admin login](#4-create-your-admin-login)
5. [Connect the app to Supabase](#5-connect-the-app-to-supabase)
6. [Email reminders](#6-email-reminders)
7. [Deploy to GitHub Pages](#7-deploy-to-github-pages)
8. [Monthly workflow](#8-monthly-workflow)
9. [How the version matching works](#9-how-the-version-matching-works)
10. [Configuration](#10-configuration)
11. [Tests](#11-tests)
12. [Troubleshooting](#12-troubleshooting)
13. [Defaults chosen](#13-defaults-chosen)
14. [Project structure](#14-project-structure)

---

## 1. What you need

- **Node.js 20 or newer** (https://nodejs.org, LTS) and **Git**.
- A free **Supabase** account: https://supabase.com
- A free **GitHub** account (for hosting on GitHub Pages).
- A free **Resend** account for reminder emails: https://resend.com

## 2. Run it on your computer

Open a terminal in this folder (the one with `package.json`):

```bash
npm install          # first time only; creates package-lock.json (commit it)
cp .env.example .env.local
npm test             # runs the parser/diff tests against your sample sheets
npm run dev          # opens http://localhost:5173
```

`npm install` downloads SheetJS from the official SheetJS CDN (the copy on
the npm registry is outdated), so the machine needs normal internet access.

Fill `.env.local` after step 5. Until then the login page shows
"Supabase is not configured".

## 3. Set up Supabase (database + login)

1. In Supabase click **New project**. Pick a region close to Egypt (for example *Frankfurt, eu-central-1*). Save the database password somewhere safe; the app does not need it.
2. Open **SQL Editor → New query**. Paste and **Run** each file below, **in this order**, one at a time:
   1. `supabase/migrations/20261203000001_schema.sql` (tables and views)
   2. `supabase/migrations/20261203000002_security.sql` (Row Level Security + private file bucket)
   3. `supabase/migrations/20261203000003_functions.sql` (save-version, Done on Shopify and SKU functions)
   4. `supabase/migrations/20261203000004_delete.sql` (delete a month or the newest sheet version)

   Each should finish with "Success. No rows returned".
3. Go to **Authentication → Sign In / Providers** (called *Providers* in some versions):
   - keep **Email** enabled,
   - turn **off "Allow new users to sign up"** so nobody can create their own account,
   - you can leave "Confirm email" on; users you create yourself are confirmed in step 4.

> If you prefer the CLI: `npx supabase link --project-ref <ref>` then `npx supabase db push` applies the same four migrations.

## 4. Create your admin login

The login screen asks for a **username** and **password**. Supabase signs in by
email, so the app turns username `mohamed` into `mohamed@bloompharmacy.com`
(the domain comes from `VITE_USERNAME_DOMAIN`). No email is ever sent to that
address. Typing a full email address on the login screen also works.

1. **Authentication → Users → Add user → Create new user**.
2. Email: `<your username>@bloompharmacy.com`, for example `mohamed@bloompharmacy.com`.
3. Password: choose a strong one (12+ characters). **Type it only here**. It is never stored in the code or the repository.
4. Tick **Auto Confirm User** and click **Create user**.

Repeat for each colleague who needs access. Everyone signed in sees the same
data. A password can be changed later in the app under **Settings**.

## 5. Connect the app to Supabase

In Supabase open **Project Settings → API** (or **Data API / API Keys**) and copy:

- **Project URL**, e.g. `https://abcdxyzabcdxyz.supabase.co`
- the **anon public** key (newer projects call it the **publishable** key, `sb_publishable_…`; both work)

Put them in `.env.local`:

```ini
VITE_SUPABASE_URL=https://abcdxyzabcdxyz.supabase.co
VITE_SUPABASE_ANON_KEY=eyJhbGciOi...   # or sb_publishable_...
VITE_USERNAME_DOMAIN=bloompharmacy.com
```

These two values are public by design: without a signed-in user, Row Level
Security returns nothing. **Never** put the `service_role` / secret key in the app.

Restart `npm run dev` and sign in.

## 6. Email reminders

Reminders are sent once a day at **08:00 Cairo time** (09:00 during Egyptian
summer time) as **one digest email** listing every reminder due that day.

### 6.1 Resend

1. Create a Resend account and an **API key** (*API Keys → Create*).
2. To send to any address you must **verify a domain** you control (*Domains → Add domain*, then add the DNS records it shows, for example a subdomain like `promos.bloompharmacy.com`). Until a domain is verified, Resend only delivers to the email address you signed up with, using the sender `onboarding@resend.dev`. That is enough for testing.

### 6.2 Deploy the Edge Function

In this folder:

```bash
npx supabase login
npx supabase link --project-ref <your-project-ref>      # the ref is in your project URL
npx supabase secrets set RESEND_API_KEY=re_xxxxxxxx
npx supabase secrets set CRON_SECRET=$(openssl rand -hex 32)   # remember this value for 6.3
npx supabase secrets set REMINDER_FROM="Bloom Promo Manager <promos@your-verified-domain.com>"
npx supabase functions deploy send-reminders --no-verify-jwt
```

(On Windows without `openssl`, use any 64-character random string for `CRON_SECRET`.
Skip `REMINDER_FROM` until your domain is verified.)

`--no-verify-jwt` is intended: the function checks the cron secret or a signed-in user's token itself.

### 6.3 Schedule it

1. Supabase **Database → Extensions**: enable **pg_cron** and **pg_net** (the script below also tries).
2. Open `supabase/sql/reminders_cron.sql`, replace `<PROJECT-REF>` and `<CRON-SECRET>` (the same value as in 6.2), and run it in the **SQL Editor**. The secrets go into Supabase Vault, not into a table.

### 6.4 Turn it on in the app

1. **Settings → Email reminders**: enter recipient address(es) and **Save**. "App link used in emails" should be your GitHub Pages URL.
2. Click **Send test email**.
3. On any offer, open its details and **Add reminder**. Reminder dates follow date changes in newer sheet versions automatically, and reminders stop for cancelled offers.

Check runs with `select * from cron.job_run_details order by start_time desc limit 5;`.

> **Free plan note:** Supabase pauses free projects after about a week without
> activity, and a paused project sends no reminders. Opening the app at least
> weekly keeps it active; the Pro plan never pauses.

## 7. Deploy to GitHub Pages

The `.gitignore` already keeps every `.xlsx`, `.csv`, `.jpg` and `.env*` file
out of Git, so your promo sheets and keys are never pushed.

1. **Create a repository** on GitHub, e.g. `bloom-promo-manager`.
   - With a free GitHub account, GitHub Pages works only for **public** repositories. The code contains no secrets or business data, so public is safe.
   - If you want the repository **private**, you need GitHub Pro/Team for Pages, or host the same `dist/` on Cloudflare Pages / Netlify (free, private repos OK, build command `npm run build`, output `dist`, same 3 environment variables).
2. Push this folder:

   ```bash
   git init
   git add .
   git status          # check: no .xlsx / .jpg / .env.local in the list
   git commit -m "Bloom Promo & SKU Diff Manager"
   git branch -M main
   git remote add origin https://github.com/<you>/bloom-promo-manager.git
   git push -u origin main
   ```

3. On GitHub: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
4. **Settings → Secrets and variables → Actions → Secrets → New repository secret**, add:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY` (the anon/publishable key, never service_role)

   The username domain (`bloompharmacy.com`) is set directly in `deploy.yml`.
5. **Actions** tab → *Deploy to GitHub Pages* → **Run workflow** (it also runs on every push to `main`). It runs the tests, builds and publishes. Your app is at `https://<you>.github.io/bloom-promo-manager/`.
6. In Supabase **Authentication → URL Configuration**, set **Site URL** to that address.
7. In the app, **Settings → Email reminders → App link used in emails**: the same address.

The page is marked `noindex`, so search engines will not list it.

## 8. Monthly workflow

1. **Upload sheet** → drop the new Excel file. Month and version are read from the file name ("ALL NOVEMBER 2026 PROMOS - V.8.xlsx" → November 2026, V.8).
2. Check **Sheet issued on** (defaults to the file's saved date). Waves missing from the new sheet that ended before that date are **Expired & dropped**, not Cancelled. This is how management removes finished waves.
3. Review the tabs: Added, Modified (old → new), Cancelled, Expired & dropped, Rows to check (#VALUE!, missing dates, unknown branch …) and **Possible matches** (renamed brands or changed channels you confirm by hand).
4. **Save version**. The red banner warns you first if offers that are already done on Shopify are affected.
5. In **Offers** or **Calendar**, tick **Done on Shopify** as you set offers up.
6. When an alert appears, open the offer, update Shopify, then click **I've updated Shopify** (or **I switched it off on Shopify** for cancellations).
7. For brands with SKU conditions: **SKU lists → New list** → upload the INCLUDED / EXCLUDED file (every sheet becomes a list) → **Linked offers** to attach it → **Shopify reconciliation** to get the ADD / REMOVE plan.
8. End of month: **Monthly report → Export Excel** or **Print / PDF**.

## 9. How the version matching works

Every offer has a stable identity that lives across versions; each upload adds
a new *revision* of it. Nothing is overwritten or deleted.

1. Each row is normalised: spacing, brackets and `&` are cleaned, brand aliases applied, `APPLY MANUALY` = `APPLY MANUALLY`, and `0.25`, `25%` and `25% OFF` all become the same mechanic.
2. Rows are grouped by **brand + scope + channel** (scope is the bracket text, e.g. "EXCLUDING CURL DEFINE RANGE").
3. Inside a group (a brand can have several waves or tiers in a month), every old/new pair is scored: identical content 100, same dates 80, overlapping dates 40–70, +20 for the same mechanic. The best pairs above 40 are matched one-to-one. If one old and one new wave are left in a group and the old one is still running, they are matched as a moved wave.
4. Leftovers produce **suggestions** (≥ 85 % similar name, or same brand and dates with a different channel). You confirm them; nothing fuzzy is merged automatically.
5. Unmatched old offers are **Cancelled**, or **Expired & dropped** if they ended before the issue date.
6. **Done on Shopify** stores the exact revision you set up. After every upload the current revision is compared with that one (not just with the previous version), so the alert is correct even across several versions and disappears if a change is reverted.

Tested on your real sheets: V.5 → V.6 finds 3 added and Shaan / Starville changed from 1+50 % to 2+1; V.7 → V.8 finds 13 added and 16 finished waves expired, none cancelled; December V.1 → V.2 finds 23 added and no false changes.

## 10. Configuration

| What | Where |
|---|---|
| Branch value → channel group and whether it needs Shopify work | `src/config/channels.ts` |
| Brand spellings treated as the same brand | `src/config/brands.ts` |
| "Ending soon" window, match thresholds | `src/config/app.ts` |
| Reminder recipients, app link | in the app: **Settings** |

Current channel rules: **All branches**, **All branches + Instashop**, **Online only**, **Online + Instashop** (also "Online", "E-commerce", "Website") need Shopify work. **In-store only**, **Booth only** and any "<BRANCH NAME> ONLY" (e.g. "ALMAZA ONLY") do not; they still appear under the In-store filter. A value that matches nothing is flagged and kept in the Shopify queue so nothing is missed. After editing a config file, commit and push; GitHub Actions redeploys.

## 11. Tests

```bash
npm test
```

Unit tests cover the mechanic / channel / date parsing, the diff engine and the
SKU tools. The tests that use your real sheets run automatically when the
sample `.xlsx` files are in this folder (they are git-ignored, so on GitHub
those tests are skipped). Point to another folder with `SAMPLES_DIR=/path npm test`.

`tests/sql-e2e.test.ts` replays V.5 → V.8 through the real SQL functions against
a Postgres database with the migrations applied (`PG_TEST=1` plus the usual
`PGHOST` / `PGUSER` / `PGDATABASE` variables).

## 12. Troubleshooting

| Problem | Fix |
|---|---|
| "Supabase is not configured" | `.env.local` (local) or the GitHub repository variables (deployed) are missing. Rebuild after changing them. |
| "Wrong username or password" | Check the user exists in Supabase → Authentication → Users with the email `<username>@<VITE_USERNAME_DOMAIN>` and is confirmed. |
| Blank page on GitHub Pages | Settings → Pages → Source must be **GitHub Actions**; check the Actions run log. |
| "A newer version was uploaded for this month while you were reviewing" | Someone saved a version meanwhile. Reload and upload again so the comparison is fresh. |
| "This exact file was already uploaded" | Same file content as an earlier version; nothing to do. |
| Could not find the header row | The sheet needs a row with at least four of: DESCRIPTION, PROMOTION, Branch, FROM, TO, TERMS & CONDITIONS, NOTES. |
| Barcodes like `3.33788E+12` rejected | Excel turned them into scientific notation. Format the column as Number with 0 decimals (or Text) and export again. |
| No reminder emails | Settings → Send test email shows the exact error. Check `cron.job_run_details`, the function logs (Edge Functions → send-reminders → Logs), and that the project is not paused. |

## 13. Defaults chosen

- **Login:** username mapped to `<username>@bloompharmacy.com` inside Supabase Auth; public sign-up off; password set only in the Supabase dashboard.
- **Reminders:** one daily digest at 08:00 Cairo time via Resend; recipients set in Settings; test emails go to the Resend account address until a sender domain is verified.
- **Hosting:** GitHub Pages from a public repository (no secrets or data in the code), deployed by GitHub Actions on every push to `main`.
- **Shopify-relevant channels:** All branches and Online variants; in-store, booth and single-branch offers excluded from the Shopify queue.
- **Week starts on Saturday** in the calendar; all "today" logic uses Africa/Cairo.
- **Staff incentive rows** (`INCENTIVE: …`) are kept but never counted as Shopify work.
- **Original uploaded files** are stored in a private Supabase Storage bucket for audit.

## 14. Project structure

```
src/
  config/        channels.ts, brands.ts, app.ts  (business rules you can edit)
  domain/        parser.ts, mechanic.ts, channel.ts, diff.ts, sku.ts, reminders.ts (pure logic, unit tested)
  data/          api.ts (Supabase queries), payload.ts, types.ts
  components/    UI building blocks, offer drawer, calendar chip, SKU tools
  pages/         Dashboard, Offers, Calendar, Upload, Compare, SkuLists, Report, Settings, Login
supabase/
  migrations/    schema, security (RLS), functions
  functions/     send-reminders Edge Function
  sql/           reminders_cron.sql (run once, after deploying the function)
tests/           Vitest tests (use the sample sheets when present)
.github/workflows/deploy.yml   GitHub Pages build and deploy
```
