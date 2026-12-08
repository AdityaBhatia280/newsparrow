// The answer coach (Answers page) and the extension's application helper.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { connectExtension, startHarness } from "../support/harness.mjs";

let h;
before(async () => {
  h = await startHarness();
});
after(() => h.close());

const confirm = () => ({ requestId: crypto.randomUUID(), confirmed: true });

test("the answer coach asks first, then drafts; it needs confirmation and a publik plan", async () => {
  const c = await h.client("coach@example.test").ready(h.provider);
  assert.equal((await c.post("/api/answers/coach", { question: "Tell us about yourself", messages: [] })).status, 400, "no confirmation, no AI call");
  const first = await c.post("/api/answers/coach", { question: "Tell us about yourself", messages: [], ...confirm() });
  assert.equal(first.status, 200, first.text);
  assert.equal(first.body.draft, null);
  assert.match(first.body.reply, /moment/);
  const msgs = [
    { role: "assistant", content: first.body.reply },
    { role: "user", content: "Building our robot the night before regionals." },
    { role: "assistant", content: "What happened?" },
    { role: "user", content: "We rewired the arm and placed third." },
  ];
  const second = await c.post("/api/answers/coach", { question: "Tell us about yourself", messages: msgs, ...confirm() });
  assert.equal(second.body.draft, "Fixture draft for Tell us about yourself.");

  h.provider.setPlan("none");
  try {
    const locked = await c.post("/api/answers/coach", { question: "Tell us about yourself", messages: [], ...confirm() });
    assert.equal(locked.status, 403);
    assert.equal(locked.body.code, "needs_plan");
  } finally {
    h.provider.setPlan("plan");
  }
});

test("the extension's helper drafts only for questions on the page and cites only saved answers", async () => {
  const c = await h.client("helper@example.test").ready(h.provider);
  const saved = await c.post("/api/answers", { category: "activity", title: "Robotics", body: "I captain my school's robotics team." });
  const ext = await connectExtension(h, c);
  const bank = await ext.request("GET", "/api/answers");
  assert.equal(bank.status, 200, "the extension can read the answer bank to insert answers");
  assert.equal(bank.body.items[0].id, saved.body.id);
  assert.equal((await ext.request("POST", "/api/answers", { title: "x" })).status, 401, "but it can't change it");

  const r = await ext.request("POST", "/api/extension/assist", {
    url: "https://apply.example.org/rsi",
    title: "Apply",
    pageText: "Research Science Institute application. Essays are due January 15.",
    questions: [{ index: 0, prompt: "Why do you want to do research?", limit: "250 words" }],
    focus: 0,
    messages: [{ role: "user", content: "Help me answer this one" }],
    ...confirm(),
  });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.body.drafts.map((d) => d.index), [0], "a draft for a question that isn't on the page is dropped");
  assert.deepEqual(r.body.drafts[0].usedAnswerIds, [saved.body.id], "unknown answer ids are dropped");
  assert.equal((await c.post("/api/extension/assist", { url: "https://x.example", messages: [{ role: "user", content: "hi" }], ...confirm() })).status, 200, "the signed-in site can use it too");
});

test("Fill this page: the extension gets the student's basics, and AI drafts only for the questions asked to be filled", async () => {
  const c = await h.client("fill@example.test").ready(h.provider);
  await c.patch("/api/profile", { firstName: "Maya", grade: 11, region: "TX" });
  await c.post("/api/answers", { category: "challenge", title: "Hard semester", body: "I rebuilt my study plan after a rough semester." });
  const ext = await connectExtension(h, c);
  const basics = await ext.request("GET", "/api/extension/fill-profile");
  assert.equal(basics.status, 200, basics.text);
  assert.equal(basics.body.firstName, "Maya");
  assert.equal(basics.body.email, "fill@example.test");
  assert.equal(basics.body.grade, 11);
  assert.equal(basics.body.state, "Texas");
  assert.equal(basics.body.stateCode, "TX");
  const now = new Date();
  assert.equal(basics.body.gradYear, (now.getUTCMonth() >= 7 ? now.getUTCFullYear() + 1 : now.getUTCFullYear()) + 1, "an 11th grader graduates after next June");
  assert.equal((await h.client("nobody@example.test").get("/api/extension/fill-profile")).status, 401, "not without signing in");

  const r = await ext.request("POST", "/api/extension/assist", {
    url: "https://apply.example.org/rsi",
    title: "Apply",
    pageText: "Application.",
    questions: [
      { index: 0, prompt: "Why research?" },
      { index: 1, prompt: "Tell us about a challenge." },
      { index: 2, prompt: "Anything else?" },
    ],
    fill: [1, 2, 7],
    messages: [{ role: "user", content: "Fill this page for review." }],
    ...confirm(),
  });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.body.drafts.map((d) => d.index), [1, 2], "only the empty questions the student asked to fill, and only ones on the page");
});
