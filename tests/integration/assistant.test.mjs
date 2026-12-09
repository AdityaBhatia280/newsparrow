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
  assert.equal(r.body.named[1].quote, null, "a quote that isn't the student's words is dropped");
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
