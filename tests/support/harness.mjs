// Starts Sparrow against in-process PGlite, a fake Google sign-in and the fake publik API. No external services.
import { createHash, randomBytes } from "node:crypto";
import http from "node:http";
import { userIdFor } from "../../server/auth/google.mjs";
import { startMockPublik } from "./mock-publik.mjs";

/** The Sparrow user ID the fake Google account for this email signs in as. */
export const uuidFor = (email) => userIdFor("fixture-" + email);

export const GOOGLE_CLIENT_ID = "fixture-client.apps.googleusercontent.com";
const b64 = (v) => Buffer.from(JSON.stringify(v)).toString("base64url");

/**
 * Fake Google: an authorize page that signs in at once (as login_hint, or student@example.test) and redirects back,
 * and a token endpoint that answers an ID token for that code.
 */
export async function startFakeGoogle() {
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, "http://x");
    const back = new URL(u.searchParams.get("redirect_uri"));
    back.search = new URLSearchParams({ code: b64({ email: u.searchParams.get("login_hint") || "student@example.test", nonce: u.searchParams.get("nonce") }), state: u.searchParams.get("state") || "" });
    res.writeHead(302, { Location: back.href }).end();
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const authorizeUrl = "http://127.0.0.1:" + server.address().port + "/authorize";
  return { authorizeUrl, close: () => new Promise((r) => server.close(r)) };
}

export async function fakeGoogleToken(url, options = {}) {
  const form = new URLSearchParams(options.body);
  if (form.get("client_secret") !== "fixture-secret" || !form.get("code_verifier")) return Response.json({ error: "invalid_client" }, { status: 401 });
  let grant;
  try {
    grant = JSON.parse(Buffer.from(form.get("code"), "base64url").toString("utf8"));
  } catch {
    return Response.json({ error: "invalid_grant" }, { status: 400 });
  }
  const claims = {
    iss: "https://accounts.google.com", aud: GOOGLE_CLIENT_ID, sub: "fixture-" + grant.email, email: grant.email,
    email_verified: true, given_name: grant.email.split("@")[0], nonce: grant.nonce, exp: Math.floor(Date.now() / 1000) + 3600,
  };
  return Response.json({ id_token: [b64({ alg: "RS256" }), b64(claims), "sig"].join(".") });
}

export class Client {
  constructor(origin, email) {
    this.origin = origin;
    this.email = email;
    this.jar = new Map();
  }
  cookieHeader() {
    return [...this.jar].map(([k, v]) => `${k}=${v}`).join("; ");
  }
  absorb(response) {
    for (const line of response.headers.getSetCookie()) {
      const [pair, ...attrs] = line.split(";");
      const i = pair.indexOf("=");
      const name = pair.slice(0, i).trim(), value = pair.slice(i + 1).trim();
      if (!value || attrs.some((a) => /max-age=0/i.test(a))) this.jar.delete(name);
      else this.jar.set(name, value);
    }
  }
  async request(method, path, body, headers = {}) {
    const response = await fetch(this.origin + path, {
      method,
      redirect: "manual",
      headers: {
        cookie: this.cookieHeader(),
        ...(method !== "GET" ? { origin: this.origin, "content-type": "application/json" } : {}),
        ...headers,
      },
      body: method !== "GET" && method !== "HEAD" ? JSON.stringify(body ?? {}) : undefined,
    });
    this.absorb(response);
    const text = await response.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {}
    return { status: response.status, body: json, text, headers: response.headers };
  }
  get(path, headers) { return this.request("GET", path, undefined, headers); }
  post(path, body, headers) { return this.request("POST", path, body, headers); }
  patch(path, body) { return this.request("PATCH", path, body); }
  put(path, body) { return this.request("PUT", path, body); }
  del(path, body) { return this.request("DELETE", path, body); }
  /** Continue with Google, following the fake Google page back to /api/auth. */
  async startGoogle(headers) {
    return this.post("/api/auth", { action: "google", consent: true }, headers);
  }
  async signIn() {
    const start = await this.startGoogle();
    if (start.status !== 200) throw new Error("sign-in failed: " + start.text);
    const authorize = new URL(start.body.url);
    authorize.searchParams.set("login_hint", this.email);
    const google = await fetch(authorize, { redirect: "manual" });
    const back = new URL(google.headers.get("location"));
    const done = await this.get(back.pathname + back.search);
    if (done.headers.get("location") !== "/app") throw new Error("Google sign-in failed: " + done.headers.get("location"));
    return this;
  }
  /** Signs in, passes the publik gate and returns the client. */
  async ready(provider) {
    await this.signIn();
    await this.get("/api/session");
    provider.claimAll();
    const s = await this.get("/api/session");
    if (s.body?.publik?.state !== "claimed") throw new Error("publik gate did not pass: " + s.text);
    return this;
  }
}

export const CRON_SECRET = "fixture-cron-secret-0123456789abcdef";

export async function startHarness({ port = 0 } = {}) {
  const provider = await startMockPublik();
  Object.assign(process.env, {
    NODE_ENV: "test",
    SPARROW_SESSION_SECRET: randomBytes(48).toString("base64url"),
    SPARROW_DATA_KEY: randomBytes(32).toString("hex"),
    PUBLIK_INSTALL_SECRET: randomBytes(32).toString("hex"),
    SPARROW_ADMIN_EMAILS: "admin@example.test",
    CRON_SECRET,
  });
  delete process.env.SPARROW_AUTH_ORIGIN;
  // Tests run as if Sparrow has launched; the pre-launch test moves the date itself.
  process.env.SPARROW_LAUNCH_AT ??= "2020-01-01T00:00:00Z";
  const { PGlite } = await import("@electric-sql/pglite");
  const { createPgliteDriver, migrate } = await import("../../server/db/index.mjs");
  const db = createPgliteDriver(new PGlite());
  await migrate(db);
  // Emails go to this outbox instead of Resend; the clock can be moved for reminder tests.
  const outbox = [];
  const clock = { now: null };
  const pages = new Map();
  const videos = new Map();
  const links = new Map();
  const texts = new Map();
  const google = await startFakeGoogle();
  const { createServer } = await import("../../server/local.mjs");
  const server = createServer({
    db,
    auth: {
      configuration: (req) => ({
        origin: "http://" + req.headers.host,
        clientId: GOOGLE_CLIENT_ID,
        clientSecret: "fixture-secret",
        authorizeUrl: google.authorizeUrl,
        tokenUrl: "https://oauth2.fixture.invalid/token",
      }),
      request: fakeGoogleToken,
    },
    fetchPage: async (url) => pages.get(url) ?? { ok: false, reason: "Sparrow couldn't reach that page." },
    readVideo: async (url) => videos.get(url) ?? { ok: false, reason: "Sparrow couldn't read that video." },
    resolveLink: async (url) => (links.has(url) ? { ok: true, url: links.get(url) } : { ok: false, reason: "The short link didn't open." }),
    readText: async (url) => (texts.has(url) ? { ok: true, url, text: texts.get(url) } : { ok: false, reason: "Sparrow couldn't reach that page." }),
    sendEmails: async (emails) => emails.map((e) => (outbox.push(e), { id: "fixture-email-" + outbox.length })),
    now: () => (clock.now ? new Date(clock.now) : new Date()),
  });
  await new Promise((r) => server.listen(port, "127.0.0.1", r));
  const origin = "http://127.0.0.1:" + server.address().port;
  return {
    origin,
    db,
    provider,
    pages,
    videos,
    links,
    texts,
    outbox,
    clock,
    server,
    /** Calls a scheduled job the way Vercel Cron does. */
    cron: (path) => fetch(origin + path, { headers: { authorization: "Bearer " + CRON_SECRET } }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) })),
    client: (email) => new Client(origin, email),
    async close() {
      await new Promise((r) => server.close(r));
      await provider.close();
      await google.close();
      await db.end();
    },
  };
}

/** A page as the extension sends it: an opportunity with a deadline, contact details and a form. */
export function capturePage(overrides = {}) {
  return {
    url: "https://www.example.org/summer-research/apply?utm_source=newsletter#form",
    title: "Summer Research Program | Fixture Institute",
    text: [
      "Fixture Institute Summer Research Program",
      "High school students in grades 10 and 11 work with a mentor for six weeks.",
      "Applications are due March 15, 2027.",
      "Questions? Email admissions@example.org or call (555) 123-4567.",
      "Required: transcript and one teacher recommendation.",
    ].join("\n"),
    questions: [
      { prompt: "First name", limit: null },
      { prompt: "Email address", limit: null },
      { prompt: "Describe a project you are proud of.", limit: "300 words" },
    ],
    ...overrides,
  };
}

/** Turns on AI reading and captures a page with AI. */
export async function aiCapture(c, overrides = {}) {
  await c.patch("/api/profile", { settings: { aiCapture: true } });
  return c.post("/api/captures", { ...capturePage(overrides), useAi: true, requestId: crypto.randomUUID(), confirmed: true });
}

/** Connects an "extension" for this person and returns a client that sends only its bearer token. */
export async function connectExtension(h, c) {
  const r = await c.post("/api/extension/connect", { label: "Fixture Chrome" });
  if (r.status !== 200) throw new Error("connect failed: " + r.text);
  const token = r.body.token;
  return {
    token,
    id: r.body.connection.id,
    async request(method, path, body) {
      const response = await fetch(h.origin + path, {
        method,
        headers: { authorization: "Bearer " + token, "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await response.text();
      let json = null;
      try {
        json = JSON.parse(text);
      } catch {}
      return { status: response.status, body: json, text };
    },
  };
}
