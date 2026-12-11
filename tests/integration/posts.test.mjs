import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startHarness } from "../support/harness.mjs";
import { cleanPostsText, splitParts } from "../../sparrow/src/lib/posts.js";

let h;
before(async () => {
  h = await startHarness();
});
after(() => h.close());

const confirm = () => ({ requestId: crypto.randomUUID(), confirmed: true });

const POSTS = [
  "Jordan Example",
  "• 2nd",
  "Teacher at Fixture High",
  "3d •",
  "Applications for the Garcia Summer Program are open until March 1. Apply here (https://lnkd.in/abc123)",
  "Like",
  "Comment",
  "Repost",
  "Send",
  "Fixture Science Fair is taking entries now! Details (https://www.example.org/fair) or email jordan@example.org",
  "12 comments",
  "Coding Camp was so much fun this summer",
].join("\n");

test("copied posts: LinkedIn's buttons go, parts are cut between lines", () => {
  const text = cleanPostsText(POSTS + "\nComment\nComment\nPriya likes this\n1,204 reactions");
  assert.doesNotMatch(text, /^(Like|Comment|Repost|Send|• 2nd|3d •|12 comments)$/m);
  assert.doesNotMatch(text, /likes this|reactions/);
  assert.match(text, /Garcia Summer Program/);
  const parts = splitParts(Array.from({ length: 400 }, (_, i) => `Line ${i} about a program with enough words to count`).join("\n"), 2000);
  assert.ok(parts.length > 5 && parts.every((p) => p.length <= 2000));
  assert.ok(parts.every((p) => p.split("\n").every((l) => /^Line \d+ about/.test(l))), "no line is cut in half");
});

test("from posts: AI lists the opportunities, links must be in the posts, nothing is saved yet", async () => {
  const c = await h.client("posts@example.test").ready(h.provider);
  assert.equal((await c.post("/api/captures/posts", { text: POSTS })).status, 400, "needs confirmation");
  const r = await c.post("/api/captures/posts", { text: POSTS, ...confirm() });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.body.items.map((i) => i.name), ["Garcia Summer Program", "Fixture Science Fair", "Coding Camp"], "an invented program is dropped, and a repeat too");
  const [garcia, fair, camp] = r.body.items;
  assert.equal(garcia.url, "https://lnkd.in/abc123", "a short link in the post is kept, to be opened later");
  assert.equal(garcia.quote, "Applications for the Garcia Summer Program are open until March 1.");
  assert.equal(fair.url, "https://www.example.org/fair");
  assert.equal(camp.url, null, "a link to someone's profile is not the program's page");
  assert.equal(garcia.existingId, null);
  assert.deepEqual([garcia.level, fair.level, camp.level], ["high_school", "college", null], "who the post says it is for; an unknown level is dropped");
  const sent = h.provider.calls.filter((x) => x.type === "chat").find((x) => x.user.postsText);
  assert.ok(!sent.user.postsText.includes("jordan@example.org"), "emails never reach AI");
  assert.equal((await c.get("/api/captures")).body.items.length, 0, "the student reviews before anything is saved");
});

test("adding from posts: short links are opened, a missing link is searched, the post stays a note", async () => {
  const c = await h.client("posts-add@example.test").ready(h.provider);
  h.links.set("https://lnkd.in/abc123", "https://www.example.org/garcia?utm_source=linkedin");
  h.pages.set("https://www.example.org/garcia", {
    ok: true,
    url: "https://www.example.org/garcia",
    title: "Garcia Summer Program",
    description: "",
    text: "The Garcia Summer Program is a research program for high school students.\nApplications are due March 1, 2027.\nStudents work in a lab for seven weeks.",
  });
  // The student hasn't turned on automatic AI reading; ticking "read each page" on this screen is the say-so.
  const garcia = await c.post("/api/captures/posts/add", {
    name: "Garcia Summer Program",
    organization: "Stony Brook University",
    url: "https://lnkd.in/abc123",
    quote: "Applications for the Garcia Summer Program are open until March 1.",
    read: true,
    ...confirm(),
  });
  assert.equal(garcia.status, 200, garcia.text);
  assert.equal(garcia.body.added, true);
  assert.equal(garcia.body.item.url, "https://www.example.org/garcia", "the short link's destination, without tracking");
  assert.equal(garcia.body.ai.status, "done");
  const detail = (await c.get(`/api/captures/${garcia.body.item.id}`)).body;
  assert.equal(detail.source, "post");
  assert.equal(detail.deadline, "2027-03-15", "the deadline comes from the page, with its quote");
  assert.equal(detail.deadlineQuote, "Applications are due March 1, 2027.");
  assert.match(detail.note, /^From a post: “Applications for the Garcia Summer Program are open until March 1\.”/);

  // A link that doesn't open is still saved, without reading.
  const fair = await c.post("/api/captures/posts/add", { name: "Fixture Science Fair", url: "https://www.example.org/fair", read: true, ...confirm() });
  assert.equal(fair.status, 200, fair.text);
  assert.equal(fair.body.ai.status, "skipped");
  assert.equal(fair.body.found, "post");

  // No link: publik search, then a pick among the real results.
  const camp = await c.post("/api/captures/posts/add", { name: "Coding Camp", url: null, read: false, ...confirm() });
  assert.equal(camp.status, 200, camp.text);
  assert.equal(camp.body.found, "search");
  assert.equal(camp.body.item.url, "https://www.example.org/fixture-program");
  assert.match((await c.get(`/api/captures/${camp.body.item.id}`)).body.note, /found the official site by searching/);

  // A LinkedIn link is never saved as the program's page; a short link that won't open falls back to search.
  const profile = await c.post("/api/captures/posts/add", { name: "Profile Program", url: "https://www.linkedin.com/in/someone", read: false, ...confirm() });
  assert.equal(profile.body.found, "search");
  const broken = await c.post("/api/captures/posts/add", { name: "Broken Link Program", url: "https://lnkd.in/nowhere", read: false, ...confirm() });
  assert.equal(broken.body.found, "search");

  // Pasting the same posts again marks what's already in the list.
  const again = await c.post("/api/captures/posts", { text: POSTS, ...confirm() });
  assert.equal(again.body.items.find((i) => i.name === "Garcia Summer Program").existingId, garcia.body.item.id);
  assert.equal(again.body.items.find((i) => i.name === "Fixture Science Fair").existingId, fair.body.item.id);

  // Out of allowance: the provider's message and one link, and nothing half-saved.
  const before = (await c.get("/api/captures")).body.items.length;
  h.provider.state.searchMode = "402";
  try {
    const out = await c.post("/api/captures/posts/add", { name: "Another Program", url: null, read: false, ...confirm() });
    assert.equal(out.status, 402);
    assert.equal(out.body.error?.top_up_url ?? out.body.topUpUrl ?? out.body.error?.topUpUrl, "https://publikhq.com/wallet");
  } finally {
    h.provider.state.searchMode = "ok";
  }
  assert.equal((await c.get("/api/captures")).body.items.length, before);
});

test("short links: a redirect gives the address; LinkedIn's leaving page names it; nothing else is guessed", async () => {
  const { createLinkResolver, externalLinkIn } = await import("../../server/short-links.mjs");
  const pages = {
    "https://bit.ly/x": { ok: true, url: "https://www.example.org/program", text: "<html>Program</html>" },
    "https://lnkd.in/y": {
      ok: true,
      url: "https://lnkd.in/y",
      text: '<a href="https://www.linkedin.com/feed">Home</a><a href="https://www.w3.org/x">x</a><a data-tracking-control-name="external_url_click" href="https://www.example.org/apply?a=1&amp;b=2">https://www.example.org/apply</a>',
    },
    "https://lnkd.in/z": { ok: true, url: "https://lnkd.in/z", text: "<p>Nothing here</p>" },
  };
  const resolve = createLinkResolver(async (url) => pages[url] || { ok: false, reason: "no" });
  assert.deepEqual(await resolve("https://bit.ly/x"), { ok: true, url: "https://www.example.org/program" });
  assert.deepEqual(await resolve("https://lnkd.in/y"), { ok: true, url: "https://www.example.org/apply?a=1&b=2" });
  assert.equal((await resolve("https://lnkd.in/z")).ok, false);
  assert.equal((await resolve("https://lnkd.in/missing")).ok, false);
  assert.equal(externalLinkIn('<a href="javascript:alert(1)">x</a><a href="https://www.instagram.com/p/1">y</a>'), null);
});
