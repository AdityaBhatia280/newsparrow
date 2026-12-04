import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { aiCapture, capturePage, connectExtension, startHarness } from "../support/harness.mjs";

let h;
before(async () => {
  h = await startHarness();
});
after(() => h.close());

const chats = () => h.provider.calls.filter((x) => x.type === "chat");
const lastChat = () => chats().at(-1);
const confirm = () => ({ requestId: crypto.randomUUID(), confirmed: true });

test("the extension connects with a token, captures with it, and the token can't do anything else", async () => {
  const c = await h.client("ext@example.test").ready(h.provider);
  const ext = await connectExtension(h, c);
  assert.match(ext.token, /^spx_/);
  const [row] = await h.db.query("select token_hash from extension_tokens where id = $1", [ext.id]);
  assert.ok(!row.token_hash.includes(ext.token), "only a hash of the token is stored");
  const me = await ext.request("GET", "/api/extension/me");
  assert.equal(me.status, 200, me.text);
  const saved = await ext.request("POST", "/api/captures", capturePage());
  assert.equal(saved.status, 200, saved.text);
  assert.equal(saved.body.capture.source, "extension");
  assert.equal(saved.body.ai.status, "skipped", "AI is off until the person turns it on");
  assert.equal(saved.body.capture.url, "https://www.example.org/summer-research/apply", "tracking parameters and the fragment are dropped");
  assert.deepEqual(saved.body.capture.questions.map((q) => q.prompt), ["Describe a project you are proud of."], "contact fields are not questions");
  assert.equal(saved.body.capture.questions[0].limit, "300 words");
  // The token only works on routes meant for the extension.
  assert.equal((await ext.request("GET", "/api/captures")).status, 401);
  assert.equal((await ext.request("DELETE", "/api/account", { confirm: "DELETE" })).status, 401);
  assert.equal((await ext.request("POST", "/api/extension/connect", {})).status, 401);
  // A bad token is refused, and revoking ends the good one.
  const bad = await fetch(h.origin + "/api/extension/me", { headers: { authorization: "Bearer spx_" + "x".repeat(43) } });
  assert.equal(bad.status, 401);
  assert.equal((await c.get("/api/extension/connections")).body.connections.length, 1);
  assert.equal((await c.del(`/api/extension/connections/${ext.id}`)).status, 200);
  const after = await ext.request("POST", "/api/captures", capturePage());
  assert.equal(after.status, 401);
  assert.equal(after.body.code, "extension_signed_out");
});

test("signing out everywhere disconnects the extension too", async () => {
  const c = await h.client("ext-signout@example.test").ready(h.provider);
  const ext = await connectExtension(h, c);
  assert.equal((await ext.request("GET", "/api/extension/me")).status, 200);
  await c.post("/api/account/sign-out-everywhere");
  assert.equal((await ext.request("GET", "/api/extension/me")).status, 401);
});

test("the extension's token still needs Sign in with publik", async () => {
  const c = await h.client("ext-gate@example.test").signIn();
  // Not claimed yet: the website can't mint a token, and the gate holds.
  assert.equal((await c.post("/api/extension/connect", {})).status, 428);
});

test("AI reads the page: the deadline needs a quote, invented questions are dropped, contact details never reach AI", async () => {
  const c = await h.client("reader@example.test").ready(h.provider);
  const r = await aiCapture(c, { text: capturePage().text + "\nTest key pk_live_abcdefghijklmnop should vanish." });
  assert.equal(r.status, 200, r.text);
  const cap = r.body.capture;
  assert.equal(r.body.ai.status, "done");
  assert.equal(cap.title, "Fixture Summer Research Program");
  assert.equal(cap.deadline, "2027-03-15");
  assert.equal(cap.deadlineQuote, "Applications are due March 15, 2027.");
  assert.deepEqual(cap.requirements, ["Transcript", "One teacher recommendation"]);
  assert.deepEqual(cap.steps.map((s) => s.title), ["Read the eligibility rules", "Ask a teacher for a recommendation", "Write the essay", "Submit the application"]);
  assert.equal(cap.steps.at(-1).due, "2027-03-15", "the last step is due on the deadline");
  const prompts = cap.questions.map((q) => q.prompt);
  assert.ok(prompts.includes("Describe a project you are proud of."));
  assert.ok(!prompts.some((p) => /invented/.test(p)), "a question that isn't on the page is dropped");
  assert.ok(!prompts.includes("Why do you want to do research with us?"), "not on the page either");
  const sent = lastChat();
  assert.equal(sent.model, "publik-balanced");
  assert.ok(!sent.user.pageText.includes("admissions@example.org") && !sent.user.pageText.includes("555"), "contact details are removed");
  assert.ok(!sent.user.pageText.includes("pk_live_"), "key-shaped text is removed");
  assert.ok(!JSON.stringify(sent.user).includes("reader@example.test"), "never the person's email");
  assert.deepEqual(sent.user.formFields, ["Describe a project you are proud of."]);
});

test("a deadline without a real quote from the page is not kept", async () => {
  const c = await h.client("noquote@example.test").ready(h.provider);
  const r = await aiCapture(c, { url: "https://example.org/no-date", text: "A fixture program page that never states when applications close.\nIt runs every summer for students." });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.capture.deadline, null);
  assert.equal(r.body.capture.deadlineQuote, null);
});

test("capturing the same page again refreshes it instead of duplicating", async () => {
  const c = await h.client("again@example.test").ready(h.provider);
  const first = await c.post("/api/captures", capturePage());
  const second = await c.post("/api/captures", capturePage({ questions: [{ prompt: "Describe a project you are proud of." }, { prompt: "What do you hope to learn this summer?" }] }));
  assert.equal(first.body.created, true);
  assert.equal(second.body.created, false);
  assert.equal(second.body.capture.id, first.body.capture.id);
  assert.equal(second.body.capture.questions.length, 2, "new questions are added, existing ones kept once");
  assert.equal((await c.get("/api/captures")).body.items.length, 1);
});

test("402 while reading: the page is still saved, with the provider's message and one link", async () => {
  const c = await h.client("broke@example.test").ready(h.provider);
  h.provider.state.chatMode = "402";
  try {
    const r = await aiCapture(c);
    assert.equal(r.status, 200, "the capture itself succeeds");
    assert.equal(r.body.ai.status, "failed");
    assert.equal(r.body.ai.error.status, 402);
    assert.equal(r.body.ai.error.message, "Fixture allowance used up.");
    assert.equal(r.body.ai.error.topUpUrl, "https://publikhq.com/wallet");
    assert.equal(r.body.capture.aiStatus, "failed");
    assert.equal(r.body.capture.questions.length, 1, "form questions are kept");
  } finally {
    h.provider.state.chatMode = "ok";
  }
});

test("pasting a link reads the page safely; an unreachable link is still saved", async () => {
  const c = await h.client("link@example.test").ready(h.provider);
  h.pages.set("https://example.org/fixture-link", {
    ok: true,
    url: "https://example.org/fixture-link",
    title: "Fixture link page",
    description: "",
    text: "Fixture link page for an essay contest.\nEntries are due March 15, 2027.\nOpen to grades 9-12.",
  });
  await c.patch("/api/profile", { settings: { aiCapture: true } });
  const r = await c.post("/api/captures/link", { url: "https://example.org/fixture-link", useAi: true, ...confirm() });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.capture.source, "link");
  assert.equal(r.body.capture.deadline, "2027-03-15");
  const missing = await c.post("/api/captures/link", { url: "https://example.org/not-there" });
  assert.equal(missing.status, 200);
  assert.equal(missing.body.ai.status, "skipped");
  assert.match(missing.body.ai.reason, /couldn't reach/);
  assert.equal((await c.post("/api/captures/link", { url: "javascript:alert(1)" })).status, 400);
});

test("capture saves a cleaned private link without keeping or sending page contents", async () => {
  const c = await h.client("private-link@example.test").ready(h.provider);
  await c.patch("/api/profile", { settings: { aiCapture: true } });
  const clean = "https://example.org/application?id=27";
  const url = clean + "&access_token=fixture-private-value#section";
  const before = chats().length;
  const options = { useAi: true, ...confirm() };
  const pasted = await c.post("/api/captures/link", { url, ...options });
  const captured = await c.post("/api/captures", {
    ...capturePage({ url, title: "Private student portal" }), useAi: true, ...confirm(),
  });
  for (const response of [pasted, captured]) {
    assert.equal(response.status, 200, response.text);
    assert.equal(response.body.capture.url, clean);
    assert.equal(response.body.capture.questions.length, 0);
    assert.match(response.body.ai.reason, /private access parameter/);
  }
  assert.equal(captured.body.capture.id, pasted.body.capture.id);
  const [record] = await h.db.query("select url, title from captures where id = $1", [pasted.body.capture.id]);
  assert.deepEqual(record, { url: clean, title: "example.org" });
  assert.equal(chats().length, before);
});

test("drafts come only from the answer bank: unknown questions and answers are dropped, filled answers are kept", async () => {
  const c = await h.client("drafter@example.test").ready(h.provider);
  const first = (await aiCapture(c)).body.capture;
  await c.post(`/api/captures/${first.id}/questions`, { prompt: "What do you hope to learn this summer?", limit: "150 words" });
  const cap = (await c.get(`/api/captures/${first.id}`)).body;
  assert.equal(cap.questions.length, 2);
  const empty = await c.post(`/api/captures/${cap.id}/draft`, confirm());
  assert.equal(empty.status, 400);
  assert.match(empty.body.error, /answer bank/);
  const a = await c.post("/api/answers", { category: "activity", title: "A project I'm proud of", body: "This summer I built a weather station. Contact: fixture@example.test." });
  const unrelated = await c.post("/api/answers", { category: "activity", title: "Instrument practice", body: "I play piano." });
  const mine = cap.questions[0];
  await c.patch(`/api/questions/${mine.id}`, { draft: "My own words." });
  const r = await c.post(`/api/captures/${cap.id}/draft`, confirm());
  assert.equal(r.status, 200, r.text);
  const sent = lastChat();
  assert.deepEqual(sent.user.questions.map((q) => q.questionId), cap.questions.slice(1).map((q) => q.id), "questions with text are left alone");
  assert.equal(sent.user.savedAnswers[0].id, a.body.id);
  assert.ok(!sent.user.savedAnswers.some((answer) => answer.id === unrelated.body.id));
  assert.ok(!JSON.stringify(sent.user).includes("fixture@example.test"));
  assert.ok(!JSON.stringify(sent.user).includes("drafter@example.test"));
  const byId = Object.fromEntries(r.body.questions.map((q) => [q.id, q]));
  assert.equal(byId[mine.id].draft, "My own words.");
  for (const q of cap.questions.slice(1)) {
    assert.match(byId[q.id].draft, /^Fixture draft for:/);
    assert.equal(byId[q.id].status, "draft");
    assert.equal(byId[q.id].answerId, a.body.id, "only a real answer id is linked");
  }
  // One question on request, then the same request id again is refused.
  const one = confirm();
  assert.equal((await c.post(`/api/captures/${cap.id}/draft`, { ...one, questionIds: [mine.id] })).status, 200);
  const again = await c.post(`/api/captures/${cap.id}/draft`, { ...one, questionIds: [mine.id] });
  assert.equal(again.status, 409);
  assert.equal((await c.post(`/api/captures/${cap.id}/draft`, { questionIds: [mine.id] })).status, 400, "needs confirmation");
});

test("provider failures on drafts: 402 shows the message and one link, 429 waits, invalid output 502, network 503, never retried", async () => {
  const c = await h.client("failures@example.test").ready(h.provider);
  const cap = (await aiCapture(c)).body.capture;
  await c.post("/api/answers", { title: "Tell us about yourself", body: "I like building things." });
  const draft = () => c.post(`/api/captures/${cap.id}/draft`, confirm());
  try {
    h.provider.state.chatMode = "402";
    const paid = await draft();
    assert.equal(paid.status, 402);
    assert.equal(paid.body.error, "Fixture allowance used up.");
    assert.equal(paid.body.topUpUrl, "https://publikhq.com/wallet");
    h.provider.state.chatMode = "429";
    const busy = await draft();
    assert.equal(busy.status, 429);
    assert.equal(busy.body.retryAfter, "7");
    h.provider.state.chatMode = "invalid";
    assert.equal((await draft()).status, 502);
    h.provider.state.chatMode = "network";
    const before = chats().length;
    const lost = await draft();
    assert.equal(lost.status, 503);
    assert.match(lost.body.error, /check your publik usage/);
    assert.equal(chats().length, before + 1, "exactly one attempt");
    const rows = await h.db.query(
      "select status from provider_requests p join app_users u on u.id = p.user_id where u.email = $1 and p.kind = 'draft' order by p.created_at",
      [c.email],
    );
    assert.deepEqual(rows.map((r) => r.status), ["failed", "failed", "failed", "unknown"]);
  } finally {
    h.provider.state.chatMode = "ok";
  }
});

test("rate limits: a minute's worth of AI requests per person", async () => {
  // Loaded here, after the fake publik is set up (the publik module reads its settings when it loads).
  const { LIMIT_PER_MINUTE } = await import("../../server/ai/client.mjs");
  const c = await h.client("ratelimit@example.test").ready(h.provider);
  await c.patch("/api/profile", { settings: { aiCapture: true } });
  const results = [];
  const sendCapture = async (i) => {
    const r = await c.post("/api/captures", { ...capturePage({ url: `https://example.org/page-${i}` }), useAi: true, ...confirm() });
    return r.body.ai.status === "failed" ? r.body.ai.error.status : 200;
  };
  for (let i = 0; i < LIMIT_PER_MINUTE - 1; i++) results.push(await sendCapture(i));
  results.push(...await Promise.all([sendCapture(LIMIT_PER_MINUTE - 1), sendCapture(LIMIT_PER_MINUTE)]));
  assert.deepEqual(results.sort(), [...Array(LIMIT_PER_MINUTE).fill(200), 429]);
});

test("checklist, questions, status and the answer bank round-trip", async () => {
  const c = await h.client("planner@example.test").ready(h.provider);
  const cap = (await aiCapture(c)).body.capture;
  const step = await c.post(`/api/captures/${cap.id}/steps`, { title: "Email Ms. Lee", due: "2027-03-01" });
  assert.equal(step.status, 200);
  assert.equal((await c.patch(`/api/steps/${step.body.id}`, { done: true })).body.done, true);
  const q = await c.post(`/api/captures/${cap.id}/questions`, { prompt: "What do you hope to learn?", limit: "150 words" });
  const written = await c.patch(`/api/questions/${q.body.id}`, { draft: "How real research works." });
  assert.equal(written.body.status, "draft");
  assert.equal((await c.patch(`/api/questions/${q.body.id}`, { status: "ready" })).body.status, "ready");
  const banked = await c.post(`/api/questions/${q.body.id}/to-bank`, {});
  assert.equal(banked.status, 200);
  const answers = (await c.get("/api/answers")).body.items;
  assert.equal(answers[0].title, "What do you hope to learn?");
  assert.equal(answers[0].uses, 1);
  const moved = await c.patch(`/api/captures/${cap.id}`, { status: "submitted", deadline: "2027-04-01" });
  assert.equal(moved.body.status, "submitted");
  assert.equal(moved.body.deadline, "2027-04-01");
  assert.equal(moved.body.deadlineQuote, null, "a hand-set date has no page quote");
  const list = (await c.get("/api/captures")).body.items[0];
  assert.equal(list.questions.ready, 1);
  assert.equal(list.steps.left, cap.steps.length);
  const ics = await c.get("/api/calendar.ics");
  assert.match(ics.text, /BEGIN:VCALENDAR/);
  assert.match(ics.text, /DTSTART;VALUE=DATE:20270401/);
  assert.match(ics.text, /SUMMARY:Deadline: Fixture Summer Research Program/);
  assert.equal((await c.del(`/api/captures/${cap.id}`)).status, 200);
  assert.equal((await c.get("/api/answers")).body.items.length, 1, "banked answers outlive the opportunity");
});

test("everything is private to its owner", async () => {
  const a = await h.client("owner-a@example.test").ready(h.provider);
  const b = await h.client("owner-b@example.test").ready(h.provider);
  const cap = (await a.post("/api/captures", capturePage())).body.capture;
  const ans = (await a.post("/api/answers", { title: "Mine", body: "Private." })).body;
  const ext = await connectExtension(h, a);
  assert.equal((await b.get(`/api/captures/${cap.id}`)).status, 404);
  assert.equal((await b.patch(`/api/captures/${cap.id}`, { status: "closed" })).status, 404);
  assert.equal((await b.del(`/api/captures/${cap.id}`)).status, 404);
  assert.equal((await b.post(`/api/captures/${cap.id}/steps`, { title: "x" })).status, 404);
  assert.equal((await b.patch(`/api/steps/${cap.steps[0]?.id ?? crypto.randomUUID()}`, { done: true })).status, 404);
  assert.equal((await b.patch(`/api/questions/${cap.questions[0].id}`, { draft: "hijack" })).status, 404);
  assert.equal((await b.post(`/api/questions/${cap.questions[0].id}/to-bank`, {})).status, 404);
  assert.equal((await b.post(`/api/captures/${cap.id}/draft`, confirm())).status, 404);
  assert.equal((await b.patch(`/api/answers/${ans.id}`, { body: "hijack" })).status, 404);
  assert.equal((await b.del(`/api/answers/${ans.id}`)).status, 404);
  assert.equal((await b.del(`/api/extension/connections/${ext.id}`)).status, 404);
  assert.equal((await b.get("/api/captures")).body.items.length, 0);
  assert.equal((await b.get("/api/answers")).body.items.length, 0);
});

test("from a video: named programs are found, invented ones dropped, and only real official results saved", async () => {
  const c = await h.client("video@example.test").ready(h.provider);
  h.videos.set("https://www.youtube.com/watch?v=fixture0001", {
    ok: true,
    platform: "youtube",
    url: "https://www.youtube.com/watch?v=fixture0001",
    title: "Top research programs for high schoolers",
    author: "Fixture Channel",
    text: "1. RSI (Research Science Institute)\n2. MIT PRIMES\n3. Garcia Summer Program\nEmail me at creator@example.org",
  });
  const r = await c.post("/api/captures/video", { url: "https://www.youtube.com/watch?v=fixture0001", ...confirm() });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.found, 3, "the invented program isn't in the caption, so it's dropped");
  assert.equal(r.body.added.length, 1);
  assert.equal(r.body.added[0].title, "Research Science Institute");
  assert.equal(r.body.added[0].url, "https://www.example.org/fixture-program", "a real search result");
  assert.deepEqual(r.body.skipped.map((s) => s.name), ["MIT PRIMES", "Garcia Summer Program"], "an address that wasn't a search result is never saved");
  const sent = h.provider.calls.filter((x) => x.type === "chat").find((x) => x.user.videoText);
  assert.ok(!sent.user.videoText.includes("creator@example.org"), "contact details are removed before AI");
  const [row] = await h.db.query("select source, note, organization from captures where id = $1", [r.body.added[0].id]);
  assert.equal(row.source, "video");
  assert.match(row.note, /Found in a video: https:\/\/www\.youtube\.com\/watch\?v=fixture0001/);
  assert.equal(row.organization, "Center for Excellence in Education");
  // A video Sparrow can't read asks for the caption instead, and a pasted caption works on its own.
  const unreadable = await c.post("/api/captures/video", { url: "https://www.tiktok.com/@x/video/1", ...confirm() });
  assert.equal(unreadable.status, 422);
  assert.equal(unreadable.body.code, "video_unreadable");
  const pasted = await c.post("/api/captures/video", { text: "My picks: RSI (Research Science Institute), MIT PRIMES", ...confirm() });
  assert.equal(pasted.status, 200, pasted.text);
  assert.equal(pasted.body.added[0].created, false, "already in the list, so not duplicated");
  assert.equal((await c.post("/api/captures/video", { url: "https://www.youtube.com/watch?v=fixture0001" })).status, 400, "needs confirmation");
});

test("a resume becomes answer-bank entries, only from what it says", async () => {
  const c = await h.client("resume@example.test").ready(h.provider);
  const text = "Jordan Lee | jordan@example.org | (555) 222-3333\nRobotics Club Captain, 2024-2026: led the build team\nMath tutor at the library";
  const r = await c.post("/api/answers/from-resume", { text, requestId: crypto.randomUUID(), confirmed: true });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.body.added.map((a) => a.title), ["Robotics Club captain"], "an entry whose quote isn't in the resume is dropped");
  const sent = h.provider.calls.filter((x) => x.type === "chat").at(-1);
  assert.ok(!sent.user.resumeText.includes("jordan@example.org") && !sent.user.resumeText.includes("555"), "contact details never reach AI");
  assert.equal((await c.get("/api/answers")).body.items.length, 1);
  assert.equal((await c.post("/api/answers/from-resume", { text: "too short", requestId: crypto.randomUUID(), confirmed: true })).status, 400);
});

test("from an uploaded video: frames go to AI as images, the names it reads are searched like any other", async () => {
  const c = await h.client("frames@example.test").ready(h.provider);
  const frame = "data:image/jpeg;base64," + Buffer.from("fixture frame").toString("base64");
  const bad = await c.post("/api/captures/video", { frames: ["data:text/html;base64,PGI+"], requestId: crypto.randomUUID(), confirmed: true });
  assert.equal(bad.status, 400, "only images are accepted as frames");
  const r = await c.post("/api/captures/video", { frames: [frame, frame, frame], requestId: crypto.randomUUID(), confirmed: true });
  assert.equal(r.status, 200, r.text);
  const sent = h.provider.calls.find((x) => x.type === "chat" && x.system.includes("frames taken in order"));
  assert.ok(Array.isArray(sent.content), "frames are sent as content parts");
  assert.equal(sent.content.filter((p) => p.type === "image_url").length, 3);
  assert.equal(sent.content.find((p) => p.type === "image_url").image_url.url, frame);
  const named = h.provider.calls.filter((x) => x.type === "chat" && x.system.includes("words of a short social-media video")).at(-1);
  assert.match(named.user.videoText, /On screen in the uploaded video: MIT PRIMES \(MIT\)/, "names read on screen join the words");
  assert.doesNotMatch(named.user.videoText, /; x\b/, "unreadable one-letter names are dropped");
  assert.ok(r.body.found >= 1);
});
