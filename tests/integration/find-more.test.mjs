import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startHarness } from "../support/harness.mjs";
import { setCatalog } from "../../server/catalog/index.mjs";

let h, a, b;
const day = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

const ITEMS = [
  { id: "national-coding-challenge", name: "National Coding Challenge", org: "Fixture Foundation", url: "https://www.example.org/coding", type: "competition", interests: ["computing"], grades: [9, 10, 11, 12], format: "virtual", cost: "free", blurb: "A free online coding contest.", deadline: { date: day(30), quote: `Entries close ${day(30)}`, from: "https://www.example.org/coding" }, checked: day(0) },
  { id: "texas-science-fair", name: "Texas Regional Science Fair", org: "Fixture Fairs", url: "https://www.example.org/tx-fair", type: "competition", interests: ["biology", "engineering"], states: ["TX"], format: "in_person", checked: day(0) },
  { id: "ohio-science-fair", name: "Ohio Regional Science Fair", org: "Fixture Fairs", url: "https://www.example.org/oh-fair", type: "competition", interests: ["biology"], states: ["OH"], format: "in_person", checked: day(0) },
  { id: "future-leaders-scholarship", name: "Future Leaders Scholarship", org: "Fixture Fund", url: "https://www.example.org/scholarship", type: "scholarship", interests: [], grades: [12], cost: "free", checked: day(0) },
  { id: "summer-bio-lab", name: "Summer Biology Research Lab", org: "Fixture University", url: "https://www.example.org/bio", type: "research", interests: ["biology", "medicine"], grades: [10, 11], format: "in_person", cost: "paid", deadline: { date: day(-20), quote: "Apply by last month", from: "https://www.example.org/bio" }, checked: day(0) },
];

before(async () => {
  h = await startHarness();
  setCatalog({ builtAt: "2026-12-01T00:00:00Z", items: ITEMS });
  a = await h.client("find-a@example.test").ready(h.provider);
  b = await h.client("find-b@example.test").ready(h.provider);
  await a.patch("/api/profile", { firstName: "Lee", grade: 11, region: "TX", interests: ["computing", "biology"], goals: ["competitions"], onboarded: true });
  await b.patch("/api/profile", { firstName: "Bo", grade: 12, region: "OH", interests: ["biology"], onboarded: true });
});
after(() => {
  setCatalog(null);
  return h.close();
});

test("Find more: matched to the student, other states hidden unless asked, with filters and search", async () => {
  const r = await a.get("/api/catalog");
  assert.equal(r.status, 200, r.text);
  const names = r.body.items.map((i) => i.name);
  assert.ok(names.includes("Texas Regional Science Fair"), "their state's entries");
  assert.ok(!names.includes("Ohio Regional Science Fair"), "not other states' entries");
  assert.deepEqual(names.slice(0, 2).sort(), ["National Coding Challenge", "Texas Regional Science Fair"], "best matches first");
  assert.ok(r.body.items[0].match.reasons.length > 0);
  assert.ok(r.body.items.find((i) => i.id === "texas-science-fair").match.reasons.includes("For students in Texas"));
  assert.equal(r.body.home.code, "TX");
  assert.equal(r.body.size, ITEMS.length);
  const coding = r.body.items.find((i) => i.id === "national-coding-challenge");
  assert.equal(coding.deadline.quote, `Entries close ${day(30)}`);
  assert.equal(coding.site, "example.org");
  assert.equal(coding.saved, null);

  const all = await a.get("/api/catalog?where=all");
  assert.ok(all.body.items.some((i) => i.name === "Ohio Regional Science Fair"));
  assert.equal(all.body.items.find((i) => i.name === "Ohio Regional Science Fair").match.label, "Other state");
  const ohio = await a.get("/api/catalog?where=OH");
  assert.deepEqual(ohio.body.items.map((i) => i.name), ["Ohio Regional Science Fair"]);
  assert.deepEqual((await a.get("/api/catalog?type=scholarship")).body.items.map((i) => i.id), ["future-leaders-scholarship"]);
  assert.ok((await a.get("/api/catalog?type=scholarship")).body.typeCounts.competition >= 2, "counts for every type");
  assert.deepEqual((await a.get("/api/catalog?q=coding")).body.items.map((i) => i.id), ["national-coding-challenge"]);
  assert.deepEqual((await a.get("/api/catalog?soon=1")).body.items.map((i) => i.id), ["national-coding-challenge"], "only upcoming deadlines");
  assert.ok((await a.get("/api/catalog?cost=free")).body.items.every((i) => i.cost === "free" || i.cost === "stipend"));
  assert.equal((await a.get("/api/catalog?limit=1&offset=1")).body.items.length, 1);
  assert.equal((await a.get("/api/catalog?type=nonsense")).body.total, (await a.get("/api/catalog")).body.total, "unknown filters are ignored");
});

test("an entry's page, saving it to the list (once), and suggesting a program", async () => {
  const detail = await a.get("/api/catalog/national-coding-challenge");
  assert.equal(detail.status, 200);
  assert.equal(detail.body.name, "National Coding Challenge");
  assert.ok(Array.isArray(detail.body.similar));
  assert.equal((await a.get("/api/catalog/not-a-real-entry")).status, 404);

  const saved = await a.post("/api/catalog/national-coding-challenge/save", {});
  assert.equal(saved.status, 200, saved.text);
  assert.equal(saved.body.created, true);
  const c = saved.body.capture;
  assert.equal(c.title, "National Coding Challenge");
  assert.equal(c.organization, "Fixture Foundation");
  assert.equal(c.kind, "competition");
  assert.equal(c.source, "catalog");
  assert.equal(c.catalogId, "national-coding-challenge");
  assert.equal(c.deadline, day(30));
  assert.equal(c.deadlineQuote, `Entries close ${day(30)}`);
  assert.equal(c.steps.length, 2);
  assert.equal(c.steps[1].due, day(30), "the last step is due on the deadline");
  const again = await a.post("/api/catalog/national-coding-challenge/save", {});
  assert.equal(again.body.created, false);
  assert.equal(again.body.capture.id, c.id);
  assert.equal((await a.get("/api/catalog?q=coding")).body.items[0].saved, c.id, "shown as saved");
  assert.equal((await b.get("/api/catalog?q=coding")).body.items[0].saved, null, "saved is per person");

  // A passed deadline isn't copied onto the list as if it were upcoming.
  const old = await a.post("/api/catalog/summer-bio-lab/save", {});
  assert.equal(old.body.capture.deadline, null);

  assert.equal((await a.post("/api/catalog-suggestions", { url: "javascript:alert(1)" })).status, 400);
  const s = await a.post("/api/catalog-suggestions", { url: "https://www.example.org/new-program", name: "New Program", note: "My school runs it" });
  assert.equal(s.status, 200);
});

test("results: telling Sparrow what happened moves the status, and accepted programs start activities", async () => {
  const saved = await a.post("/api/catalog/texas-science-fair/save", {});
  const id = saved.body.capture.id;
  assert.equal((await a.patch(`/api/captures/${id}`, { result: "maybe" })).status, 400);
  const waitlisted = await a.patch(`/api/captures/${id}`, { result: "waitlisted" });
  assert.equal(waitlisted.body.result, "waitlisted");
  assert.equal(waitlisted.body.status, "submitted");
  const accepted = await a.patch(`/api/captures/${id}`, { result: "accepted" });
  assert.equal(accepted.body.status, "accepted");
  assert.ok(accepted.body.resultAt);
  const no = await a.patch(`/api/captures/${id}`, { result: "not_accepted" });
  assert.equal(no.body.status, "closed");
  const cleared = await a.patch(`/api/captures/${id}`, { result: null });
  assert.equal(cleared.body.result, null);
  assert.equal(cleared.body.resultAt, null);
  // Choosing "Accepted" as the status records the result too.
  const viaStatus = await a.patch(`/api/captures/${id}`, { status: "accepted" });
  assert.equal(viaStatus.body.result, "accepted");

  const act = await a.post(`/api/captures/${id}/activity`, {});
  assert.equal(act.status, 200, act.text);
  assert.equal(act.body.created, true);
  assert.equal(act.body.entry.kind, "honor", "a competition reads as an honor");
  assert.equal(act.body.entry.title, "Texas Regional Science Fair");
  assert.deepEqual(act.body.entry.grades, [11]);
  assert.equal(act.body.entry.captureId, id);
  assert.equal((await a.post(`/api/captures/${id}/activity`, {})).body.created, false, "only once per opportunity");
  assert.equal((await b.post(`/api/captures/${id}/activity`, {})).status, 404);
});

test("activities list: Common App limits, ordering, and privacy", async () => {
  assert.equal((await a.post("/api/activities", { kind: "activity", title: "x".repeat(51) })).status, 400, "50-character position");
  assert.equal((await a.post("/api/activities", { kind: "activity", description: "x".repeat(151) })).status, 400, "150-character description");
  assert.equal((await a.post("/api/activities", { kind: "activity", category: "Not a category" })).status, 400);
  const one = await a.post("/api/activities", {
    kind: "activity", category: "Robotics", title: "Team captain", organization: "Robotics Club", description: "Led 20 students to state.",
    grades: [10, 11], timing: "school", hoursPerWeek: 6, weeksPerYear: 30,
  });
  assert.equal(one.status, 200, one.text);
  const two = await a.post("/api/activities", { kind: "activity", title: "Tutor", organization: "Library" });
  const patched = await a.patch(`/api/activities/${two.body.id}`, { hoursPerWeek: 3, grades: [11, 10, 11] });
  assert.deepEqual(patched.body.grades, [10, 11]);
  const list = await a.get("/api/activities");
  assert.deepEqual(list.body.activities.map((x) => x.title), ["Team captain", "Tutor"]);
  assert.equal(list.body.honors.length, 1);
  const order = await a.post("/api/activities/order", { kind: "activity", ids: [two.body.id, one.body.id] });
  assert.deepEqual(order.body.activities.map((x) => x.title), ["Tutor", "Team captain"]);
  assert.equal((await a.post("/api/activities/order", { kind: "activity", ids: [two.body.id] })).status, 409, "every id or none");
  assert.equal((await b.get("/api/activities")).body.activities.length, 0);
  assert.equal((await b.patch(`/api/activities/${one.body.id}`, { title: "Hijack" })).status, 404);
  assert.equal((await b.del(`/api/activities/${one.body.id}`)).status, 404);
  assert.equal((await a.del(`/api/activities/${two.body.id}`)).status, 200);
});

test("recommenders: tracked per opportunity, dated when asked, and private", async () => {
  const id = (await a.post("/api/catalog/future-leaders-scholarship/save", {})).body.capture.id;
  assert.equal((await a.post(`/api/captures/${id}/recommenders`, { name: "" })).status, 400);
  assert.equal((await a.post(`/api/captures/${id}/recommenders`, { name: "Dr. Shah", email: "not-an-email" })).status, 400);
  const r = await a.post(`/api/captures/${id}/recommenders`, { name: "Dr. Shah", role: "teacher", email: "shah@school.example", due: day(20) });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.status, "to_ask");
  const asked = await a.patch(`/api/recommenders/${r.body.id}`, { status: "asked" });
  assert.equal(asked.body.status, "asked");
  assert.match(asked.body.askedOn, /^\d{4}-\d{2}-\d{2}$/);
  const detail = (await a.get(`/api/captures/${id}`)).body;
  assert.equal(detail.recommenders.length, 1);
  assert.equal(detail.recommenders[0].email, "shah@school.example");
  assert.equal((await b.patch(`/api/recommenders/${r.body.id}`, { status: "submitted" })).status, 404);
  assert.equal((await b.post(`/api/captures/${id}/recommenders`, { name: "Sneaky" })).status, 404);
  assert.equal((await a.del(`/api/recommenders/${r.body.id}`)).status, 200);
});

test("send to a friend: a public page with only the page's facts, and saving it to another list", async () => {
  const id = (await a.post("/api/catalog/national-coding-challenge/save", {})).body.capture.id;
  await a.patch(`/api/captures/${id}`, { note: "MY PRIVATE NOTE", status: "working" });
  await a.post(`/api/captures/${id}/recommenders`, { name: "Secret Recommender" });
  await a.post(`/api/captures/${id}/questions`, { prompt: "Why do you love coding?" });
  const shared = await a.post(`/api/captures/${id}/share`, {});
  assert.equal(shared.status, 200);
  const url = shared.body.share.url;
  assert.match(url, /\/s\/[A-Za-z0-9_-]{16}$/);
  const token = url.split("/s/")[1];
  assert.equal((await a.post(`/api/captures/${id}/share`, {})).body.share.url, url, "one link per opportunity");

  const page = await fetch(`${h.origin}/s/${token}`);
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /<meta property="og:title" content="National Coding Challenge">/);
  assert.ok(html.includes("Save to my Sparrow") && html.includes("https://www.example.org/coding"));
  for (const secret of ["MY PRIVATE NOTE", "Secret Recommender", "find-a@example.test", "Lee", "working"]) assert.ok(!html.includes(secret), secret);
  const json = await fetch(`${h.origin}/api/share/${token}`).then((r) => r.json());
  assert.equal(json.title, "National Coding Challenge");
  assert.ok(!JSON.stringify(json).includes("MY PRIVATE NOTE"));

  const copy = await b.post(`/api/share/${token}/save`, {});
  assert.equal(copy.status, 200, copy.text);
  assert.equal(copy.body.capture.title, "National Coding Challenge");
  assert.equal(copy.body.capture.source, "shared");
  assert.equal(copy.body.capture.note, "");
  assert.equal(copy.body.capture.status, "saved");
  assert.equal(copy.body.capture.recommenders.length, 0);
  assert.deepEqual(copy.body.capture.questions.map((q) => q.prompt), ["Why do you love coding?"]);
  assert.equal(copy.body.capture.questions[0].draft, "");
  const stats = (await a.get(`/api/captures/${id}`)).body.share;
  assert.equal(stats.saves, 1);
  assert.ok(stats.opens >= 1);

  await a.del(`/api/captures/${id}/share`);
  assert.equal((await fetch(`${h.origin}/s/${token}`)).status, 404);
  assert.equal((await fetch(`${h.origin}/api/share/${token}`)).status, 404);
  assert.equal((await fetch(`${h.origin}/s/not-a-token`)).status, 404);
});

test("launch dashboard: admins only, counts without anyone's content", async () => {
  assert.equal((await a.get("/api/admin/stats")).status, 403);
  const admin = await h.client("admin@example.test").ready(h.provider);
  const r = await admin.get("/api/admin/stats");
  assert.equal(r.status, 200, r.text);
  assert.ok(r.body.users.total >= 3);
  assert.equal(r.body.daily.signups.length, 30);
  assert.ok(r.body.funnel.onboarded >= 2);
  assert.ok(r.body.captures.sources.some((s) => s.source === "catalog"));
  assert.equal(r.body.findMore.size, ITEMS.length);
  assert.ok(!r.text.includes("find-a@example.test") && !r.text.includes("MY PRIVATE NOTE"));
  const suggestions = await admin.get("/api/admin/suggestions");
  assert.equal(suggestions.body.items[0].url, "https://www.example.org/new-program");
  assert.ok(!("userId" in suggestions.body.items[0]));
  const reviewed = await admin.patch(`/api/admin/suggestions/${suggestions.body.items[0].id}`, { status: "added" });
  assert.equal(reviewed.body.status, "added");
  assert.equal((await a.get("/api/admin/suggestions")).status, 403);
});
