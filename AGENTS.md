## publik API

- Base URL: https://publikhq.com/api/v1 (OpenAI Chat Completions, Responses, Anthropic Messages, search).
- Models: publik-fast, publik-balanced, publik-smart only; never a vendor model name.
- Sign-in order: Sparrow's own sign-in (Google, directly: `server/auth/google.mjs`), then **Sign in with publik** before the first app page. There is no skip. `server/publik/publik.server.mjs` is publik's official hosted-web module (types stripped; keep `APP_SLUG = "newsparrow"`, `/api/v1/installs`, `/api/v1/telemetry` and `app_opened` in code). Every app API route enforces the gate with 428 `publik_sign_in`.
- Per-user publik records live in Postgres (`publik_users`) through `server/publik/store.mjs`. The `pk_` key is encrypted with `SPARROW_DATA_KEY` and never reaches a browser, log or response. Never use a shared filesystem credential or a founder `PUBLIK_API_KEY` for visitors.
- Telemetry: the module's `trackActive` runs on app requests (app_opened, then active_session every 30 minutes). The usage switch calls `setUsage`. Do not add a second telemetry SDK.
- Server-only secrets: `PUBLIK_APP_TOKEN`, `PUBLIK_INSTALL_SECRET`, `SPARROW_SESSION_SECRET`, `SPARROW_DATA_KEY`, `DATABASE_URL`, `SPARROW_GOOGLE_CLIENT_SECRET`, `RESEND_API_KEY`, `CRON_SECRET`. Never print, log, expose to the frontend, or commit them.
- Every AI call goes through `server/ai/client.mjs`:
  - Zod input with `confirmed: true` and a `requestId`.
  - Per-user DB rate limits.
  - `provider_requests` idempotency.
  - Validated output, with unknown record IDs and unquoted evidence dropped.
  - No automatic retries.
- 402: show `error.message` and the one `top_up_url` only. Preserve drafts.
- Show provider usage as `remaining_percent` or `prepaid_remaining_percent`, never money. Sparrow reward points are separate and have no cash value.
- Docs: https://publikhq.com/llms.txt, https://publikhq.com/developers, https://publikhq.com/sdk/publik.server.ts.md.

## Working on Sparrow

- Brand: "Sky" (see DESIGN.md): grainy night-to-royal-blue sky, liquid-glass panels, white highlight boxes with navy-to-blue gradient text, soft white glow; Inter Tight headlines, Plus Jakarta Sans body. "Paper", "Sky Glass" and orange are retired.
- Product: capture an opportunity (Chrome extension in `extension/`, or a pasted link), plan it, answer its questions from the student's answer bank. Sparrow never submits applications, clicks a page's buttons, ticks checkboxes (certifications, agreements), uploads files, pays, or fills boxes on its own. The extension's application helper puts text into form boxes only when the student presses Insert (one box) or "Fill this page for review" (the page's empty text boxes and the name/email/grade/state dropdowns, from their profile, saved answers and AI drafts). Fill never overwrites what the student typed, never fills someone else's details (a parent's or teacher's), marks each box it filled with Undo, and stops so the student reviews and submits. The extension reads a page only when the student captures it or opens the helper on it.
- Extension tokens (`spx_`) are secrets too: stored only as a SHA-256 hash, accepted only on routes marked `token: true`, never logged.
- Layout: the frontend is in `sparrow/src` (Preact + esbuild). `sparrow/dist` is build output and is not committed.
- Facts: never invent opportunity details. A deadline read by AI is kept only with a quote from the page; questions must appear on the page or in its form; drafts use only the student's saved answers.
- Find more (`server/catalog/catalog.json`) is built only by `npm run catalog:build` from `scripts/catalog/sources/`. Add entries there (real programs, official URLs), never by editing the JSON. The build uses an honest link-check user agent and never works around a site that refuses automated requests (no spoofed browsers, no retrying 401/403/429 in Chrome); headless Chrome only reads pages that answered but draw their text with JavaScript. Descriptions are the page's own; a deadline is kept only with the sentence it came from. Directory scrapes keep program names and links only, never contact names or phone numbers.
- Email (Resend, `server/email/`) and the daily jobs (`/api/cron/*`, `CRON_SECRET`) never retry automatically; each email is claimed in `email_log` first so it goes out at most once. Every email has one-click unsubscribe. The calendar link is a signed, rotatable token; treat it like a password.
- Acceptance rates (`server/rates.mjs`, `shared/acceptance.mjs`): only a rate a program or a page about it publishes, kept with its sentence and source link; the number is always recomputed from that sentence, never taken from AI. A rate from another site must name the program and stays on that student's program; only rates from the program's own site go into the shared `acceptance_rates` table. Lookups run only with the student's `rateLookups` setting. Never estimate a student's personal chances.
- From posts (`sparrow/src/screens/posts.jsx`, `/api/captures/posts*`): the student copies and pastes; Sparrow never logs in to, crawls or reads LinkedIn, and the extension doesn't scrape it. A link from the posts is kept only if it's in the pasted text; LinkedIn profile, hashtag and post links are never saved as a program's page. Nothing is saved until the student ticks it, and what a post said stays a note, never a deadline or fact.
- The extension's capture animation (`extension/swarm.js`) only draws over the page: it never clicks, moves or changes the page, never delays the save, labels what agents are doing (not what they "found"), skips on Esc, click or scroll, and is off under reduced motion or the popup's switch.
- Results students report are shown only as counts, and only for groups of 3 or more. Share links (`/s/<token>`) expose a program's public facts only, never notes, answers, checklists or status. Sparrow never contacts recommenders; it only drafts a `mailto:` the student sends.
- The launch dashboard (`/api/admin/*`) is for `SPARROW_ADMIN_EMAILS` and shows aggregates only; never add per-student data to it.
- Before deploying, run `npm run build`, `npm run test:integration`, `npm test` and `npm run test:extension`. Tests use PGlite and local fakes only; never make billable test calls without the user's existing authorization.
