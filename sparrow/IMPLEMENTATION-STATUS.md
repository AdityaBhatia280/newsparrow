# Implementation status (Nov 29, 2026)

Sparrow was refocused on one job: **capture an opportunity, plan it, and answer its questions**. The work is on the `sparrow-capture` branch and is not deployed yet.

## Built

- **Chrome extension** (`extension/`, Manifest V3): Double-tap backslash (or a shortcut chosen in the menu), Alt+Shift+S or the toolbar button; reads the page only when capturing; on-page sparrow and result card; popup with status, "Save this page" and the shortcut picker. Connects through "Connect this browser" on Sparrow's site (window.postMessage, same origin only). Packaged as `sparrow-extension.zip` by the build.
- **Server**:
  - Captures (extension, pasted link with SSRF-safe fetch, re-read).
  - AI page reading: the deadline must be quoted from the page; questions must appear on the page or in its form; contact details and key-like text are removed first.
  - Checklist, questions, drafts from the answer bank (unknown IDs dropped), answer bank, and a calendar `.ics`.
  - Extension tokens: hashed at rest, revocable, and ended by "sign out everywhere".
- **From LinkedIn posts**: paste a copy of the Reactions page; links kept from the clipboard's HTML, LinkedIn's buttons and counts dropped, read in ~15k-character parts (one confirmed AI request each), reviewed, then added one at a time (`/api/captures/posts`, `/api/captures/posts/add`; short links resolved by `server/short-links.mjs`; migration 007 adds source `post` and the post's name and link for duplicate checks).
- **Acceptance rates**: published rates looked up per saved program (publik search, then a short publik-fast read only if needed), each with its quote and source; shared when from the program's own site; "Not published" otherwise. Extension 1.3.0 shows the rate in its card and adds the capture swarm.
- **Website**: landing page in the "Paper" style, sign-in and the publik gate, three-step onboarding (about you, AI reading, extension), Opportunities, the opportunity page, Answers, Find more, Activities, the launch dashboard, the extension page, Settings, 404, and updated Privacy, Terms and Support.
- **Domain**: `https://www.sparrow.college` is the main address; `newsparrow.vercel.app` redirects there.
- **Removed**: the opportunity catalog, Explore and Discover, the advisor, the resume import, the activities builder, contributions, rewards and the reviewer tools. Migration `002_capture.sql` drops their tables.

## Verified

- `npm run build` passes: app.js about 136 KB, extension zip about 22 KB.
- `npm run test:integration`: 40 tests pass. They cover:
  - Extension tokens: scope, revocation and sign-out-everywhere.
  - Reading a page: deadline quote checks, invented questions dropped, redaction.
  - Re-capture merging, and a 402 while reading still saves the page.
  - Link capture, and drafts that use only the answer bank.
  - 402/429/502/503 with no retry, and rate limits.
  - Cross-user negative tests, export and delete cascades.
  - The earlier auth, gate, telemetry and SSRF suites.
- `npm test`: 14 browser checks pass. The full journey runs from the landing page to account deletion, every route at 1440 to 320 px, with no console errors.
- `npm run test:extension`: the real extension loads in Chrome, connects through Sparrow's page, and a double backslash captures a page with its form questions (contact fields skipped). Typing capitals doesn't trigger it.

## Before launch (owner)

1. Vercel environment: set `SPARROW_AUTH_ORIGIN=https://www.sparrow.college`.
2. Google OAuth client: add `https://www.sparrow.college/api/auth` to the authorized redirect URIs.
3. Run `npm run db:migrate` against production. This drops the retired tables.
4. Push and merge to `main`. publik holds the listing until two things are true:
   - its scan finds `/api/v1/installs`, `/api/v1/telemetry`, `app_opened` and `APP_SLUG` in the public repository's code;
   - the live site shows Sign in with publik right after sign-in.

   Update the listing's web address to `https://www.sparrow.college/` on publik.
5. Optional: publish the extension on the Chrome Web Store. It needs a developer account ($5 one-time), the zip, screenshots and a privacy note matching the Privacy Policy. Until then, students install it unpacked from the zip.

## Known limits

- Chrome doesn't let extensions run on its own pages, the Web Store or its PDF viewer; students paste the link there instead.
- Question detection reads labels from the page's form. Unusual application portals may need questions added by hand.
- Rate limits for non-AI requests are per server instance. AI limits and idempotency are durable in the database.
