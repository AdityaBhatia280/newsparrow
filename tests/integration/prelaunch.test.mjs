// Before launch, only Sparrow's admins can sign in or use the app; everyone else gets the countdown.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startHarness } from "../support/harness.mjs";

let h;
before(async () => {
  process.env.SPARROW_LAUNCH_AT = "2099-01-01T00:00:00Z";
  h = await startHarness();
});
after(async () => {
  delete process.env.SPARROW_LAUNCH_AT;
  await h.close();
});

test("before launch: no account for visitors, the session carries the launch time, and admins still get in", async () => {
  const visitor = h.client("visitor@example.test");
  const session = await visitor.get("/api/session");
  assert.equal(session.body.authenticated, false);
  assert.equal(session.body.launchAt, Date.parse("2099-01-01T00:00:00Z"));
  await assert.rejects(visitor.signIn(), /prelaunch/, "Google sign-in ends on the countdown");
  const [{ n }] = await h.db.query("select count(*)::int as n from app_users where email = 'visitor@example.test'");
  assert.equal(n, 0, "no account is created before launch");

  const founder = await h.client("admin@example.test").signIn();
  const s = await founder.get("/api/session");
  assert.equal(s.body.authenticated, true, "admins can sign in before launch");
});

test("before launch: someone already signed in can't use the app", async () => {
  process.env.SPARROW_LAUNCH_AT = "2020-01-01T00:00:00Z";
  const early = await h.client("early@example.test").ready(h.provider);
  process.env.SPARROW_LAUNCH_AT = "2099-01-01T00:00:00Z";
  assert.equal((await early.get("/api/session")).body.authenticated, false);
  const list = await early.get("/api/captures");
  assert.equal(list.status, 403);
  assert.equal(list.body.code, "prelaunch");
});

test("no launch date set: coming soon with no countdown, and visitors still can't get in", async () => {
  process.env.SPARROW_LAUNCH_AT = "";
  try {
    const session = await h.client("someone@example.test").get("/api/session");
    assert.equal(session.body.authenticated, false);
    assert.equal(session.body.launchAt, null);
    assert.equal(session.body.prelaunch, true);
  } finally {
    process.env.SPARROW_LAUNCH_AT = "2099-01-01T00:00:00Z";
  }
});

test("the early-access link lets a tester sign in and use the app before launch; a wrong code does nothing", async () => {
  process.env.SPARROW_EARLY_ACCESS_CODE = "fixture-early-access-code-0123456789";
  try {
    const stranger = h.client("guesser@example.test");
    const wrong = await stranger.get("/api/early/not-the-right-code-at-all");
    assert.equal(wrong.status, 303);
    assert.equal(wrong.headers.get("location"), "/");
    assert.equal(stranger.jar.has("sparrow_early"), false);
    await assert.rejects(stranger.signIn(), /prelaunch/);

    const tester = h.client("tester@example.test");
    const link = await tester.get("/api/early/fixture-early-access-code-0123456789");
    assert.equal(link.headers.get("location"), "/app?early=1");
    assert.equal((await tester.get("/api/session")).body.prelaunch, false, "the tester sees sign-in, not coming soon");
    await tester.ready(h.provider);
    assert.equal((await tester.get("/api/captures")).status, 200, "the tester can use the app");

    // Early access sticks to the account, so the extension and other browsers work too.
    const elsewhere = h.client("tester@example.test");
    await elsewhere.signIn();
    assert.equal((await elsewhere.get("/api/session")).body.authenticated, true);
  } finally {
    delete process.env.SPARROW_EARLY_ACCESS_CODE;
  }
});
