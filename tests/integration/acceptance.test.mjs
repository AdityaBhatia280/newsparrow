import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { startHarness } from "../support/harness.mjs";

let h, a, b, c;
const page = (url, text) => h.pages.set(url, { ok: true, url, title: "Fixture page", description: "", text });
const ask = (client, id, extra = {}) => client.post(`/api/captures/${id}/rate`, { requestId: randomUUID(), confirmed: true, ...extra });
const save = async (client, url, title, text = "A program for high school students. Apply online by the deadline on this page.") =>
  (await client.post("/api/captures", { url, title, text, questions: [] })).body.capture;
const searches = () => h.provider.calls.filter((x) => x.type === "search").length;
const rateReads = () => h.provider.calls.filter((x) => x.type === "chat" && x.system.includes("published acceptance rate")).length;

before(async () => {
  h = await startHarness();
  a = await h.client("rate-a@example.test").ready(h.provider);
  b = await h.client("rate-b@example.test").ready(h.provider);
  c = await h.client("rate-c@example.test").ready(h.provider);
});
after(() => h.close());

test("a published rate from the program's own site: needs the switch, then is found once and shared", async () => {
  const url = "https://www.example.org/rate-program";
  page(url, "Fixture Rate Program for high school students. Each year we select 40 students from over 2,000 applicants. Apply by March 1.");
  const mine = await save(a, url, "Fixture Rate Program");
  assert.equal(mine.acceptance.status, "unknown");
  assert.equal(mine.acceptance.lookups, false);

  const off = await ask(a, mine.id);
  assert.equal(off.status, 409);
  assert.equal(off.body.code, "rate_lookups_off", "nothing is looked up until the student turns lookups on");
  assert.equal(searches(), 0);

  await a.patch("/api/profile", { settings: { rateLookups: true } });
  const r = await ask(a, mine.id);
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.acceptance.status, "found");
  assert.equal(r.body.acceptance.text, "Under 2%", "over 2,000 applicants means under the ratio");
  assert.equal(r.body.acceptance.detail, "40 of over 2,000 applicants");
  assert.match(r.body.acceptance.quote, /select 40 students from over 2,000 applicants/);
  assert.equal(r.body.acceptance.sourceUrl, url);
  assert.equal(r.body.acceptance.shared, true);
  assert.equal(searches(), 1);
  assert.equal(rateReads(), 0, "the plain reading found it, so no AI read");

  // Another student who saves the same program sees it right away, free, even with lookups off.
  const theirs = await save(b, url + "?utm_source=friend", "Fixture Rate Program");
  assert.equal(theirs.acceptance.status, "found");
  assert.equal(theirs.acceptance.percent, 2);
  assert.equal(theirs.acceptance.lookups, false);
  await b.patch("/api/profile", { settings: { rateLookups: true } });
  assert.equal((await ask(b, theirs.id)).body.acceptance.status, "found");
  assert.equal(searches(), 1, "no second search for a program already looked up");

  // Someone else's saved program can't be looked up.
  assert.equal((await ask(b, mine.id)).status, 404);
});

test("a rate from another site: read by AI, checked against the page, kept for that student only", async () => {
  await c.patch("/api/profile", { settings: { rateLookups: true } });
  const url = "https://www.other-fixture.org/lab";
  page(url, "Zephyr Robotics Lab welcomes curious students. Sessions run all summer long in our workshop.");
  page("https://usaco.org/", "Programs we love. The Zephyr Robotics Lab chose 30 students from a pool of 1,500 hopefuls this year. Another program chose 10 of 900.");
  const mine = await save(c, url, "Zephyr Robotics Lab");
  const r = await ask(c, mine.id);
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.acceptance.status, "found");
  assert.equal(r.body.acceptance.percent, 2);
  assert.equal(r.body.acceptance.sourceUrl, "https://usaco.org/");
  assert.equal(r.body.acceptance.shared, false, "a rate from another site isn't shared with other students");
  assert.equal(rateReads(), 1);
  assert.equal((await h.db.query("select count(*)::int as n from acceptance_rates where program_key = 'other-fixture.org/lab'"))[0].n, 0);
});

test("a number AI made up is rejected, and 'not published' is said plainly", async () => {
  const url = "https://www.third-fixture.org/camp";
  page(url, "Zephyr Writing Camp. A summer of stories for high school writers, taught by working authors.");
  page("https://usaco.org/", "The Zephyr Writing Camp chose 30 students from a pool of 1,500 hopefuls this year.");
  const mine = await save(c, url, "Zephyr Writing Camp");
  h.provider.state.rateMode = "made-up";
  try {
    const r = await ask(c, mine.id);
    assert.equal(r.status, 200, r.text);
    assert.equal(r.body.acceptance.status, "not_published", "42% isn't in the sentence, so it isn't shown");
    assert.equal(r.body.acceptance.percent, undefined);
  } finally {
    h.provider.state.rateMode = undefined;
  }
  const [row] = await h.db.query("select status from acceptance_rates where program_key = 'third-fixture.org/camp'");
  assert.equal(row.status, "not_published", "shared, since the program's own page was read");
});

test("out of allowance: the provider's message and one link, and the lookup can run again later", async () => {
  const url = "https://www.example.org/allowance-program";
  page(url, "Allowance Fixture Program. Students meet weekly online.");
  const mine = await save(c, url, "Allowance Fixture Program");
  h.provider.state.searchMode = "402";
  try {
    const r = await ask(c, mine.id);
    assert.equal(r.status, 402);
    assert.equal(r.body.topUpUrl, "https://publikhq.com/wallet");
  } finally {
    h.provider.state.searchMode = "ok";
  }
  const [row] = await h.db.query("select rate_looking_at from captures where id = $1", [mine.id]);
  assert.equal(row.rate_looking_at, null, "the claim is released");
  assert.equal((await ask(c, mine.id)).body.acceptance.status, "not_published");
});

test("a rate stated on the captured page itself is read for free and kept for that student", async () => {
  const before = h.provider.calls.length;
  const mine = await save(a, "https://www.example.org/free-read", "Free Read Program", "Free Read Program. Only 5% of applicants are accepted. Apply by May 1.");
  assert.equal(mine.acceptance.status, "found");
  assert.equal(mine.acceptance.text, "5%");
  assert.equal(mine.acceptance.shared, false);
  assert.equal(h.provider.calls.filter((x) => x.type !== "telemetry").length, h.provider.calls.slice(0, before).filter((x) => x.type !== "telemetry").length, "no AI or search");
  assert.equal((await h.db.query("select count(*)::int as n from acceptance_rates where program_key = 'example.org/free-read'"))[0].n, 0);
});

test("how many Sparrow students got in shows only from three up", async () => {
  const url = "https://www.example.org/reported";
  const ids = [];
  for (const client of [a, b, c]) ids.push((await save(client, url, "Reported Program")).id);
  await a.patch(`/api/captures/${ids[0]}`, { result: "accepted" });
  await b.patch(`/api/captures/${ids[1]}`, { result: "accepted" });
  assert.equal((await a.get(`/api/captures/${ids[0]}`)).body.acceptance.reportedAccepted, 0, "two isn't enough");
  await c.patch(`/api/captures/${ids[2]}`, { result: "accepted" });
  assert.equal((await a.get(`/api/captures/${ids[0]}`)).body.acceptance.reportedAccepted, 3);
});
