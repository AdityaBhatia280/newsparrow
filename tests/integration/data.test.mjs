import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startHarness, uuidFor } from "../support/harness.mjs";

let h, a, b;
before(async () => {
  h = await startHarness();
  a = await h.client("data-a@example.test").ready(h.provider);
  b = await h.client("data-b@example.test").ready(h.provider);
});
after(() => h.close());

test("profile: validated partial updates, array dedupe, settings merge and onboarding", async () => {
  assert.equal((await a.patch("/api/profile", { grade: 13 })).status, 400);
  assert.equal((await a.patch("/api/profile", { interests: ["computing", "not-real"] })).status, 400);
  assert.equal((await a.patch("/api/profile", { surprise: true })).status, 400);
  const p = await a.patch("/api/profile", {
    firstName: "Maya", grade: 11, region: "TX", interests: ["computing", "engineering", "computing"],
    goals: ["competitions", "research"], studyLocation: "home_state", onboardingStep: 2,
  });
  assert.equal(p.status, 200, p.text);
  assert.deepEqual(p.body.interests, ["computing", "engineering"]);
  assert.equal(p.body.onboardingStep, 2);
  assert.equal((await a.patch("/api/profile", { settings: { aiCapture: "yes" } })).status, 400);
  await a.patch("/api/profile", { settings: { aiCapture: true } });
  const done = await a.patch("/api/profile", { onboarded: true, settings: { effects: "off" } });
  assert.equal(done.body.onboarded, true);
  assert.deepEqual(done.body.settings, { aiCapture: true, effects: "off" }, "settings merge");
  assert.equal((await a.get("/api/session")).body.profile.onboarded, true);
  assert.equal((await b.get("/api/profile")).body.firstName, null, "profiles are per person");
});

test("export includes the person's data and no credentials", async () => {
  await a.post("/api/captures", { url: "https://example.org/export-test", title: "Export fixture", text: "", questions: [{ prompt: "Why do you want to join?" }] });
  await a.post("/api/answers", { title: "Tell us about yourself", body: "I build things." });
  await a.post("/api/extension/connect", { label: "Fixture Chrome" });
  const r = await a.get("/api/export");
  assert.equal(r.status, 200);
  assert.match(r.headers.get("content-disposition"), /sparrow-data\.json/);
  const data = JSON.parse(r.text);
  assert.equal(data.profile.first_name, "Maya");
  assert.equal(data.opportunities.length, 1);
  assert.equal(data.questions.length, 1);
  assert.equal(data.answerBank.length, 1);
  assert.ok(Array.isArray(data.activitiesList) && Array.isArray(data.recommenders) && Array.isArray(data.emailsSent));
  assert.ok(!("collegeShortlist" in data));
  assert.equal(data.connectedBrowsers[0].label, "Fixture Chrome");
  assert.ok(!r.text.includes("pk_") && !r.text.includes("key_enc") && !r.text.includes("token_hash") && !r.text.includes("spx_"));
  assert.ok(!r.text.includes("data-b@example.test"));
});

test("deleting the account removes everything it owns", async () => {
  const d = await h.client("data-delete@example.test").ready(h.provider);
  await d.post("/api/captures", { url: "https://example.org/delete-me", title: "Delete me", text: "", questions: [{ prompt: "A question to delete" }] });
  await d.post("/api/answers", { title: "Gone soon", body: "Bye." });
  await d.post("/api/extension/connect", {});
  const mine = (await d.get("/api/captures")).body.items[0];
  await d.post(`/api/captures/${mine.id}/recommenders`, { name: "Ms. Rivera" });
  await d.post(`/api/captures/${mine.id}/share`, {});
  await d.post("/api/activities", { kind: "activity", title: "Captain" });
  await d.post("/api/catalog-suggestions", { url: "https://example.org/program" });
  assert.equal((await d.del("/api/account", { confirm: "DELETE" })).status, 200);
  for (const table of ["captures", "capture_questions", "capture_steps", "answers", "extension_tokens", "profiles", "publik_users", "activities", "recommenders", "share_links", "email_log", "reminder_marks", "catalog_suggestions"]) {
    const [row] = await h.db.query(`select count(*)::int as n from ${table} where user_id = $1`, [uuidFor(d.email)]);
    assert.equal(row.n, 0, table);
  }
});
