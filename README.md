# Sparrow

Save any opportunity in one keystroke. Double-tap backslash on a program, competition or scholarship page, and Sparrow saves it, finds the deadline, the steps and every application question, and drafts answers from the student's own words.

- Live site: https://www.sparrow.college/
- publik listing: https://publikhq.com/newsparrow

## What's in it

- **Chrome extension** (`extension/`). Double-tap backslash (or a shortcut chosen in its menu), press Alt+Shift+S, or click the toolbar icon. It reads the page you're on (address, title, visible text and the questions in its forms) only when you capture. While it saves, a swarm of small cursor agents reads the title, dates, eligibility, cost and questions and carries them into the card in the corner (only a picture over the page; skip with Esc or a click, or turn it off in the toolbar menu). It signs in with a token the website gives it ("Connect this browser"); only a hash of the token is stored, and it ends when disconnected or when the person signs out everywhere.
- **Opportunities.** Everything saved, by deadline. Paste a link to save without the extension. Each opportunity has its deadline (with the quote from the page), a checklist, the application's questions, details, notes, "Add to Google Calendar" and an `.ics` export of every deadline.
- **Questions and drafts.** Each question gets a draft box with word or character counts, Copy and Ready. "Draft" writes from the answer bank only; where the student's material doesn't cover something, it leaves a [bracketed] note instead of inventing. Sparrow never submits anything. In the extension's application helper, the student presses Insert to put a chosen answer into one box, or "Fill this page for review" to fill the page's empty boxes (name, email, grade and state from their profile; questions from saved answers and AI drafts). Filled boxes get a dashed outline and an Undo; Fill never overwrites their text, ticks boxes, uploads, pays or submits.
- **Answer bank.** The questions applications keep asking (about you, why this field, a challenge, leadership…). Answer once; any finished answer can be saved back to the bank.
- **From LinkedIn posts.** The student copies their LinkedIn Reactions page (Ctrl+A, Ctrl+C) and pastes it. The copy's HTML keeps each link, so Sparrow's AI lists the opportunities in the posts a part at a time; the student ticks the ones to add (up to 50 at once, already-saved ones marked). Each is added from its link (a short link such as lnkd.in is opened once to see where it leads), or its official site is found by name with publik search; then its page is read like a pasted link. What the post said is kept as a note, never as a fact. Sparrow never opens LinkedIn itself.
- **Acceptance rates.** With "Look up acceptance rates" on (Settings, or one tap on a program's page), Sparrow searches the web for the rate a program publishes and shows it with the sentence it came from, its source and how selective that is; otherwise "Not published". Rates found on a program's own site are shared, so the next student gets them free. Never a personal chance. The extension's card shows the rate as it arrives.
- **Find more** ("Need more to apply to? Look here."). About 1,300 programs, competitions, scholarships, awards, research programs and internships, each checked against its official page by `npm run catalog:build`. Matched to the student's grade, state and interests; one tap saves it with a starter checklist. Students can suggest programs; admins review them.
- **Results and activities.** "Did you hear back?" on each opportunity (Got in, Waitlisted, Not this time, Withdrew). Programs students get into can be added to a Common App-style activities and honors list (same character limits, first 10/5 marked). Results are counted only in aggregate, and only shown for groups of 3 or more.
- **Recommenders.** Who's writing each letter, its status and due date, and a ready-to-send ask the student sends from their own email. Sparrow never contacts recommenders.
- **Reminders and calendar.** Daily deadline reminders and a Sunday summary by email (Resend; one-click unsubscribe), in the student's time zone. A private calendar link (`/api/cal/<id>.<sig>.ics`) keeps Google, Apple or Outlook Calendar in sync with every deadline, step and letter.
- **Page changes.** Saved official pages are re-read about weekly; when their dates change, the opportunity shows what changed.
- **Send to a friend.** A share link (`/s/<token>`) shows only the program's public facts and lets a friend save it to their own list.
- **Launch dashboard** (`/app/admin`, for `SPARROW_ADMIN_EMAILS`): sign-ups, the setup funnel, activity, saves, results, Find more, AI and email health. Counts only.
- **Sign-in.** Google, directly (OpenID Connect with PKCE, state and nonce), then the required **Sign in with publik** before any app page. AI runs on each student's own publik account and only if they turn on "Read captured pages with AI".
- **Settings.** AI reading, own publik key, usage counting, profile, connected browsers, export, sign out everywhere, delete account.

Design: [DESIGN.md](DESIGN.md). publik notes: [sparrow/PUBLIK-INTEGRATION.md](sparrow/PUBLIK-INTEGRATION.md). Status: [sparrow/IMPLEMENTATION-STATUS.md](sparrow/IMPLEMENTATION-STATUS.md).

## Architecture

| Path | What |
|---|---|
| `extension/` | The Chrome extension (Manifest V3): `content.js` (the double-backslash shortcut, page reading, the card in the corner, and the connect bridge on Sparrow's own site), `swarm.js` (the capture animation), `background.js` (token and API calls), `popup.*` |
| `sparrow/src/` | Preact 11 + signals SPA (JSX), bundled by esbuild into `sparrow/dist/` |
| `sparrow/public/` | Static pages (landing, legal, 404, app shell), fonts and images |
| `api/index.ts` | The single Vercel function. `vercel.json` rewrites every `/api/*` path to it |
| `server/` | The API (`app.mjs` route table): Google sign-in, extension tokens, the publik module and Postgres store, the AI pipeline (`ai/client.mjs`, `ai/capture.mjs`), safe fetch, calendar |
| `shared/` | Taxonomy, answer-bank prompts and text helpers used by both browser and server |
| `db/migrations/` | Postgres schema (RLS on, no REST access) |
| `server/catalog/catalog.json` | Find more, as built by `scripts/catalog/build.mjs` from the lists in `scripts/catalog/sources/` |
| `server/reminders.mjs`, `server/page-checks.mjs`, `server/email/` | The daily email job, the weekly page re-check, and the Resend sender and templates |
| `tests/` | Unit and integration tests (PGlite, fake publik, fake Google), the browser smoke test, and the real-extension test |

`npm run build` also zips `extension/` into `sparrow/dist/sparrow-extension.zip`, which the site offers for download until the Chrome Web Store version is published.

## Run it locally

Requires Node 22.

```sh
npm ci
cp .env.example .env      # then fill in the values
npm run db:migrate
npm run dev               # build, then serve on http://127.0.0.1:4173
```

For local development, set `SPARROW_AUTH_ORIGIN=http://127.0.0.1:4173`. To try the extension locally, load `extension/` unpacked in Chrome (it talks to `127.0.0.1:4173` as well as the live site), then use "Connect this browser" on `/app/extension`.

Google sign-in (Google Cloud console → APIs & Services):
- OAuth consent screen: External, app name Sparrow, scopes `openid`, `email`, `profile`. Publish it to "In production" so anyone can sign in.
- Credentials → OAuth client ID → Web application. Authorized redirect URIs: `https://www.sparrow.college/api/auth` and `http://127.0.0.1:4173/api/auth`.
- Put the client ID and secret in `SPARROW_GOOGLE_CLIENT_ID` and `SPARROW_GOOGLE_CLIENT_SECRET`.

Database: a Neon Postgres database (Vercel → Storage → Neon). Use its **pooled** connection string as `DATABASE_URL`.

## Tests

```sh
npm run build
npm run test:integration   # unit and integration tests against in-process PGlite and test fakes
npm test                   # browser smoke test through the whole journey (Chrome or Edge; set CHROME_PATH if needed)
npm run test:extension     # loads the real extension in Chrome and captures a page with a double backslash (needs port 4173 free)
npm run test:firefox       # the same with the Firefox package in headless Firefox (skips if Firefox is not installed)
```

No test touches a real service or makes a billable call. Set `SPARROW_SHOTS=<folder>` to save screenshots from the smoke test.

## Deploy (Vercel)

1. `vercel.json` sets the build (`npm run build`), the output (`sparrow/dist`), the rewrites, the security headers and the redirect from `newsparrow.vercel.app` to `www.sparrow.college`.
2. Add every variable from `.env.example` in Vercel. `SPARROW_AUTH_ORIGIN` must be `https://www.sparrow.college`. `SPARROW_SUPPORT_EMAIL` is read at build time.
3. Run `npm run db:migrate` against the production `DATABASE_URL`.
4. Email and scheduled jobs: create a [Resend](https://resend.com) account, verify the sending domain, and set `RESEND_API_KEY` and `SPARROW_EMAIL_FROM`. Set `CRON_SECRET` (16+ random characters); Vercel sends it to the two daily jobs in `vercel.json` (`/api/cron/page-checks` at 11:00 UTC, `/api/cron/reminders` at 14:00 UTC). Without `RESEND_API_KEY` the reminder job skips sending.
5. Push to `main`. Then sign in on the live site and confirm the first page after sign-in is **Sign in with publik**.

## Data upkeep

| Command | What it does |
|---|---|
| `npm run catalog:build` | Rebuilds Find more from `scripts/catalog/sources/` (curated `.txt` lists and official-directory `.json` files). Every page is fetched with an honest link-check agent; only pages that answer and name the program are kept, with their own description and a deadline only when quoted from the page. Sites that refuse automated checks are never worked around: well-known curated entries are kept marked unchecked, others are dropped. Pages drawn with JavaScript are read in headless Chrome. Writes `server/catalog/catalog.json` and `scripts/catalog/report.md`; checks are cached for two weeks (`--fresh` to ignore). |
| `node scripts/render-og.mjs` | Re-renders the social preview image |

## License

Sparrow's original software, including the web app, server, and browser extension, is licensed under the [GNU Affero General Public License, version 3 only](LICENSE) (`AGPL-3.0-only`).

Rights in the Sparrow name, bird logo, and original brand artwork are reserved. The software license does not grant permission to use Sparrow's branding.

Third-party materials remain under their respective terms. This includes the [publik hosted-web reference module](server/publik/publik.server.mjs), the [bundled fonts and their license notices](sparrow/public/fonts/), and dependencies. Find more's descriptions are short quotes from each program's own official page, credited there. The Sparrow license grants rights only to material Sparrow's copyright holders have the authority to license.
