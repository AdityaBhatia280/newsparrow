import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startHarness } from "../support/harness.mjs";

let h;
before(async () => {
  h = await startHarness();
});
after(() => h.close());

const confirm = () => ({ requestId: crypto.randomUUID(), confirmed: true });
const say = (content, extra = {}) => ({ messages: [{ role: "user", content }], ...extra, ...confirm() });

test("Ask Sparrow needs confirmation, and only suggests links it was given and answers that quote the student", async () => {
  const c = await h.client("chat@example.test").ready(h.provider);
  assert.equal((await c.post("/api/assistant", { messages: [{ role: "user", content: "hi" }] })).status, 400, "no confirmation, no AI call");

  h.pages.set("https://www.example.org/fixture-program", { ok: true, title: "Fixture Program", description: "", text: "A long enough fixture page about a summer research program for students. ".repeat(3) });
  const r = await c.post("/api/assistant", say("Look at https://www.example.org/fixture-program. Also remember: I captain my school's robotics team."));
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.body.opportunities.map((o) => o.url), ["https://www.example.org/fixture-program"], "the invented link is dropped");
  assert.deepEqual(r.body.answers.map((a) => a.title), ["Robotics captain"], "the answer without the student's words is dropped");
  assert.equal(r.body.pages[0].ok, true);
  const sent = h.provider.calls.filter((x) => x.type === "chat").at(-1).user;
  assert.match(sent.linkedPages[0].text, /summer research/);
});

test("Ask Sparrow searches once when asked to find opportunities, and suggests results", async () => {
  const c = await h.client("finder@example.test").ready(h.provider);
  const before = h.provider.calls.filter((x) => x.type === "search").length;
  const r = await c.post("/api/assistant", say("Can you find research programs for me?"));
  assert.equal(r.status, 200, r.text);
  assert.equal(h.provider.calls.filter((x) => x.type === "search").length, before + 1);
  assert.equal(r.body.searched, "fixture research programs");
  assert.ok(r.body.opportunities.some((o) => o.url === "https://www.example.org/fixture-program"));
  assert.ok(r.body.opportunities.every((o) => !o.url.startsWith("javascript:") && !o.url.includes("invented")));
});

test("Google Sheets links are read as CSV; LinkedIn is explained, not fetched", async () => {
  const { sheetCsvUrl } = await import("../../server/routes/assistant.mjs"); // after the harness sets publik up
  assert.equal(sheetCsvUrl("https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/edit#gid=42"), "https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/export?format=csv&gid=42");
  assert.equal(sheetCsvUrl("https://example.org/sheet"), null);
  h.texts.set("https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/export?format=csv", "name,link\nFixture,https://www.example.org/fixture-program\n");
  const c = await h.client("sheet@example.test").ready(h.provider);
  const r = await c.post("/api/assistant", say("Here: https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/edit and https://www.linkedin.com/feed/"));
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.pages[0].kind, "spreadsheet");
  assert.equal(r.body.pages[0].ok, true);
  assert.equal(r.body.pages[1].ok, false);
  assert.match(r.body.pages[1].note, /LinkedIn/);
  assert.ok(r.body.opportunities.some((o) => o.url === "https://www.example.org/fixture-program"), "links inside the sheet can be suggested");
});

test("Ask Sparrow lists opportunities pasted without links, by name only from the student's words, and Add saves one", async () => {
  const c = await h.client("pasted@example.test").ready(h.provider);
  const pasted = "Add these. Pixel Forge Mega Jam: Open to anyone interested in making games. Due 2026-12-08. Cosmo Hacks: two divisions.";
  const r = await c.post("/api/assistant", say(pasted));
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.body.named.map((n) => n.name), ["Pixel Forge Mega Jam", "Cosmo Hacks"], "duplicates and names the student never wrote are dropped");
  assert.equal(r.body.named[0].quote, "Open to anyone interested in making games.");
  assert.equal(r.body.named[1].quote, "Cosmo Hacks: two divisions.", "a quote that isn't the student's words is replaced by the sentence they wrote");
  assert.equal(r.body.named[1].organization, null, "an organization the student didn't write is dropped");
  assert.equal(r.body.named[0].saved, false);

  const add = await c.post("/api/captures/posts/add", { name: "Pixel Forge Mega Jam", organization: "Pixel Forge", quote: r.body.named[0].quote, read: false, from: "chat", ...confirm() });
  assert.equal(add.status, 200, add.text);
  assert.equal(add.body.found, "search", "the official site is found by name");
  const detail = (await c.get(`/api/captures/${add.body.item.id}`)).body;
  assert.match(detail.note, /^From what you pasted in Ask Sparrow: “Open to anyone interested in making games\.”/);
  assert.notEqual(detail.deadline, "2026-12-08", "a pasted date never becomes the deadline");

  const again = await c.post("/api/assistant", say(pasted));
  assert.equal(again.body.named.find((n) => n.name === "Pixel Forge Mega Jam").saved, true, "already saved ones say so");
});

test("without a publik plan, Ask Sparrow refuses before any AI call", async () => {
  const c = await h.client("noplan@example.test").ready(h.provider);
  h.provider.setPlan("none");
  try {
    const before = h.provider.calls.filter((x) => x.type === "chat").length;
    const r = await c.post("/api/assistant", say("Hello"));
    assert.equal(r.status, 403);
    assert.equal(r.body.code, "needs_plan");
    assert.equal(h.provider.calls.filter((x) => x.type === "chat").length, before, "no AI call was made");
  } finally {
    h.provider.setPlan("plan");
  }
});

test("Ask Sparrow lists more than 25 pasted opportunities, with each one's own words, and one bad item loses nothing", async () => {
  const c = await h.client("biglist@example.test").ready(h.provider);
  const lines = Array.from({ length: 40 }, (_, i) => `${i + 1}. Fixture Program ${i + 1}: deadline in week ${i + 1}.`);
  const r = await c.post("/api/assistant", say(`Add all of these:\n${lines.join("\n")}`));
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.named.length, 40);
  assert.equal(r.body.named[11].name, "Fixture Program 12");
  assert.equal(r.body.named[11].quote, "12. Fixture Program 12: deadline in week 12.", "the student's own line, not the AI's words");
});

test("research pasted later goes to the right saved opportunity's notes, in the student's words", async () => {
  const c = await h.client("research@example.test").ready(h.provider);
  const add = async (name) => (await c.post("/api/captures/posts/add", { name, read: false, from: "chat", ...confirm() })).body.item.id;
  const first = await add("Fixture Alpha Camp");
  await c.patch(`/api/captures/${first}`, { title: "Fixture Alpha Camp" });
  const research = [
    "Research: here's what I found.",
    "",
    "## Fixture Alpha Camp",
    "- Deadline: March 3",
    "- Open to grades 10-11, free.",
    "",
    "## Something Else",
    "- Not saved yet.",
  ].join("\n");
  const r = await c.post("/api/assistant", say(research));
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.updates.length, 1, "a made-up id is dropped");
  assert.equal(r.body.updates[0].id, first);
  assert.equal(r.body.updates[0].text, "## Fixture Alpha Camp\n- Deadline: March 3\n- Open to grades 10-11, free.", "its section only, up to the next heading");

  const note = await c.post(`/api/captures/${first}/note`, { text: r.body.updates[0].text });
  assert.equal(note.status, 200, note.text);
  assert.equal(note.body.added, true);
  const detail = (await c.get(`/api/captures/${first}`)).body;
  assert.match(detail.note, /From what you pasted in Ask Sparrow: “## Fixture Alpha Camp\n- Deadline: March 3/);
  assert.notEqual(detail.deadline, "2027-03-03", "a pasted date stays a note");
  assert.equal((await c.post(`/api/captures/${first}/note`, { text: r.body.updates[0].text })).body.added, false, "the same words aren't added twice");
  const again = await c.post("/api/assistant", say(research));
  assert.equal(again.body.updates[0].applied, true);
  const other = await h.client("someone-else@example.test").ready(h.provider);
  assert.equal((await other.post(`/api/captures/${first}/note`, { text: "hi" })).status, 404, "only the student's own opportunities");
});

test("Add checks Sparrow's per-minute AI limit before it starts, and says how long to wait", async () => {
  const { LIMIT_PER_MINUTE } = await import("../../server/ai/client.mjs");
  const { uuidFor } = await import("../support/harness.mjs");
  const c = await h.client("budget@example.test").ready(h.provider);
  const id = uuidFor("budget@example.test");
  for (let i = 0; i < LIMIT_PER_MINUTE - 1; i++)
    await h.db.query("insert into provider_requests (user_id, request_id, kind, created_at) values ($1, $2, 'test', now())", [id, crypto.randomUUID()]);
  const searches = h.provider.calls.filter((x) => x.type === "search").length;
  const r = await c.post("/api/captures/posts/add", { name: "Fixture Beta Camp", read: false, from: "chat", ...confirm() });
  assert.equal(r.status, 429, r.text);
  assert.equal(r.body.code, "ai_minute_limit");
  assert.ok(Number(r.body.retryAfter) >= 1 && Number(r.body.retryAfter) <= 60);
  assert.equal(h.provider.calls.filter((x) => x.type === "search").length, searches, "nothing was sent to publik");
});
