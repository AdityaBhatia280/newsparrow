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
