# publik integration

**Identity**

| | |
|---|---|
| Listing | **Sparrow** |
| Slug | `newsparrow` |
| Repository | `AdityaBhatia280/newsparrow` (public) |
| Hosted URL | https://www.sparrow.college/ |
| Listing URL | https://publikhq.com/newsparrow |
| `publik.json` | `outputType: "hosted_web"` |

## Order of screens

1. Public pages: landing, privacy, terms, support. No sign-in.
2. `/app`: Sparrow sign-in, with Google (direct OpenID Connect, PKCE), with a 13+/Terms consent.
3. **Sign in with publik**, before any app page. `GET /api/session` calls `ensureUser(userId)`.
   - Until the person is `claimed`, the app shows the gate. It behaves like the module's `gatePage()`: the button calls `Publik.signIn({ embedUrl })` from `https://publikhq.com/embed.js`, which shows publik's sign-in in a frame over the page (no new tab). When the frame closes, the gate asks `/api/publik/status` and continues once it says `claimed`. Without the frame, the claim link opens in the same tab with `return_to`. Unreachable shows Retry.
   - Every app API route answers `428 publik_sign_in` until then, so the gate can't be bypassed from the browser.
4. Onboarding (about you, AI reading, the extension), then the workspace.

The Chrome extension never signs in to publik itself. It uses a Sparrow token, and the server applies the same gate: its requests answer 428 until the person has signed in with publik.

## Modules

| File | Role |
|---|---|
| `server/publik/publik.server.mjs` | publik's official hosted-web module (https://publikhq.com/sdk/publik.server.ts.md), TypeScript types removed, logic unchanged. Holds `APP_SLUG = "newsparrow"` and `APP_VERSION`. |
| `server/publik/store.mjs` | `useStore()` backed by Postgres (`publik_users`: one row per user ID, the module record as JSON). The `pk_` key is AES-256-GCM encrypted with `SPARROW_DATA_KEY`. |
| `server/publik/wallet.mjs` | A fresh, money-free wallet read for consent and usage screens: `remaining_percent`, `prepaid_remaining_percent`, `ai_providers`, `hasPlan`, `top_up_url`. |
| `server/ai/client.mjs` | The only path to `POST /chat/completions` (see below). Prompts and output checks for captures and drafts live in `server/ai/capture.mjs`. |

**AI call pipeline** (`server/ai/client.mjs`):
- `resolveProvider(userId, ownKey)` picks the key: the person's encrypted own `pk_` key if they set one, otherwise their publik key.
- Rate limits are 6 per minute and 60 per day per person, stored in the database.
- `provider_requests` provides idempotency: the same `requestId` answers 409.
- 402 returns the provider message plus exactly one `top_up_url`; 429 passes on `Retry-After`.
- A network failure is recorded as "unknown" and never retried.
- Output is validated with Zod.

Telemetry:
- `trackActive` runs on every app request; `/api/ping` is a content-free heartbeat while a tab is visible.
- The Settings switch calls `setUsage`.
- `app_opened` and `active_session` come only from the module.

## What is sent to AI

| Feature | Tier | When | Sent |
|---|---|---|---|
| Reading a captured page | balanced | On capture, only if the student turned on "Read captured pages with AI" (Settings, or onboarding, where the providers from `ai_providers` are named) | The page address and title, its visible text with emails, phones, links, addresses and key-like strings removed, and the labels of its form questions |
| Drafting answers | balanced | When the student clicks Draft and ticks the consent line in that dialog | The questions, the opportunity's name, organization and summary, grade and interests, and the student's saved answers |

Never sent: names, emails, account IDs, notes, other people's data, or keys. Model output is checked:
- A deadline is kept only when its quote appears in the page text.
- Questions are kept only when they appear in the page text or its form.
- Drafts may only reference real question and answer IDs; anything else is dropped.
- A failed reading never loses the capture. A 402 shows publik's message and its one link.

## Verification

`npm run test:integration` checks:
- the gate (428 before claim);
- per-person installs and encrypted keys;
- no credentials in responses;
- `app_opened` → `active_session`, and the usage opt-out;
- own key usage;
- that the founder key is never used;
- 402/429/502/503 handling without retries;
- idempotency and rate limits;
- evidence and ID filtering, and redaction.

All of this runs against a local fake publik. `npm test` drives the same flow in a browser.

**Still to confirm in production:**
- After the first deploy, open the live URL, sign in, and confirm the next page is **Sign in with publik**.
- Make one deliberate real AI request (capture a page with AI reading on).
- Update the listing's web address on publik to https://www.sparrow.college/.
