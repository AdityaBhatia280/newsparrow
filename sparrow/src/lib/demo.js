// The sign-in-free demo (/app?demo=1). Answers the app's API calls in the browser with sample data, so anyone can look
// around the real screens. Nothing is sent to Sparrow's server and nothing is saved beyond this tab.
import { ApiError, uuid } from "./api.js";

const DEMO_KEY = "sparrow.demo";
export const isDemo = () => {
  try {
    return sessionStorage.getItem(DEMO_KEY) === "1";
  } catch {
    return false;
  }
};
export function enterDemo() {
  try {
    sessionStorage.setItem(DEMO_KEY, "1");
  } catch {}
}
export function leaveDemo(to = "/app") {
  try {
    sessionStorage.removeItem(DEMO_KEY);
  } catch {}
  location.assign(to);
}

const day = (offset) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const now = () => new Date().toISOString();
const fail = (status, error) => {
  throw new ApiError(status, { error });
};
const NOT_HERE = "That isn't part of the demo. Create a free account to use it.";

// ---------- sample data ----------
const state = {
  profile: {
    firstName: "Maya", grade: 11, region: "TX", persona: null, interests: ["computing", "engineering"], customInterest: null,
    goals: [], weeklyHours: null, budget: null, format: null, studyLocation: null, experience: null, skills: [], summary: null,
    strengths: [], onboardingStep: 3, onboarded: true, tourDone: true, settings: { aiCapture: false },
  },
  answers: [
    { id: uuid(), category: "about", title: "Tell us about yourself", body: "I'm a junior in Austin who likes building things that help people. I run our school's robotics outreach, where we teach middle schoolers to code, and on weekends I tinker with a weather station I built for our community garden.", updatedAt: now() },
    { id: uuid(), category: "why", title: "Why are you interested in this field?", body: "It started when our garden's tomatoes kept dying and I wanted to know why. I wired a few sensors to a Raspberry Pi and learned that data can explain things you can't see. Since then I've wanted to understand how real scientists collect and test data.", updatedAt: now() },
    { id: uuid(), category: "challenge", title: "Describe a challenge you faced", body: "Two weeks before our robotics competition, our drivetrain failed. I organized the team into two shifts, we rebuilt it from spare parts, and we finished fourth. I learned to make a plan out loud so everyone knows their part.", updatedAt: now() },
  ],
  captures: [],
  activities: [],
  honors: [],
};

// Find more in the demo: sample entries only (the real list needs an account).
const CATALOG = [
  ["example-robotics-challenge", "Example Robotics Challenge", "Example Robotics League", "competition", ["engineering", "computing"], 24, "A season-long team robotics competition for high school students."],
  ["example-coding-fellowship", "Example Summer Coding Fellowship", "Example Tech Foundation", "program", ["computing"], 40, "Six weeks of free coding classes and a final project, online."],
  ["example-stem-scholarship", "Example STEM Scholarship", "Example Community Fund", "scholarship", ["engineering", "math"], 61, "A scholarship for seniors planning to study science or engineering."],
  ["example-lab-internship", "Example Lab Internship", "Example Science Center", "internship", ["biology"], null, "A paid summer internship in a research lab for rising seniors."],
].map(([id, name, org, type, interests, due, blurb]) => ({
  id, name, org, type, interests, blurb, url: "https://example.org/" + id, site: "example.org", format: type === "program" ? "virtual" : null,
  cost: type === "internship" ? "stipend" : "free", states: [], tags: [], grades: [], checked: day(-3), accepted: 0, saved: null,
  deadline: due ? { date: day(due), quote: null, from: null } : null,
  match: { label: "Great match", score: 80, reasons: ["Matches your interest in computer science and engineering"] },
}));

function capture({ title, organization, site, kind, deadline, quote, status, summary, eligibility, cost, location, requirements, steps, questions, acceptance }) {
  return {
    id: uuid(), url: `https://${site}/apply`, site, title, organization, kind, summary, eligibility, cost, location,
    deadline, deadlineQuote: quote, requirements, status, note: "", aiStatus: "done", source: "extension",
    result: null, resultAt: null, catalogId: null, pageChangedAt: null, recommenders: [], share: null, pageChange: null,
    acceptance: acceptance || { status: "unknown", lookups: false, looking: false, stale: false, reportedAccepted: 0 },
    createdAt: now(), updatedAt: now(),
    steps: steps.map(([t, done, due], i) => ({ id: uuid(), title: t, due: due ?? null, done, position: i })),
    questions: questions.map(([prompt, limit, draft, status, answerIndex], i) => ({
      id: uuid(), prompt, limit, draft: draft || "", status: status || (draft ? "draft" : "todo"),
      answerId: answerIndex !== undefined ? state.answers[answerIndex].id : null,
      answerTitle: answerIndex !== undefined ? state.answers[answerIndex].title : null, position: i,
    })),
  };
}
state.captures.push(
  capture({
    title: "Summer Science Research Program",
    acceptance: { status: "found", percent: 4, text: "About 4%", detail: "40 of 1,000 applicants", year: 2026, quote: "Last summer we welcomed 40 students from about 1,000 applicants.", sourceUrl: "https://example.edu/apply", checkedAt: now(), shared: true, stale: false, looking: false, lookups: true, reportedAccepted: 0 }, organization: "Example University", site: "example.edu", kind: "research",
    deadline: day(19), quote: "Applications are due " + new Date(day(19) + "T12:00").toLocaleDateString("en-US", { month: "long", day: "numeric" }) + ".",
    status: "working", summary: "Six weeks in a university lab with a mentor, for rising juniors and seniors.", eligibility: "Grades 10–11",
    cost: "Free, with a stipend", location: "On campus", requirements: ["Transcript", "One teacher recommendation"],
    steps: [["Read the eligibility rules", true], ["Ask a teacher for a recommendation", false], ["Write the 250-word essay", false], ["Submit the application", false, day(19)]],
    questions: [
      ["Why do you want to do research this summer?", "250 words", state.answers[1].body, "draft", 1],
      ["Describe a time you solved a problem as part of a team.", "200 words"],
    ],
  }),
  capture({
    title: "Young Writers Essay Contest", organization: "Example Arts Foundation", site: "example.org", kind: "competition",
    deadline: day(5), quote: "Entries close " + new Date(day(5) + "T12:00").toLocaleDateString("en-US", { month: "long", day: "numeric" }) + ".",
    status: "saved", summary: "An essay contest for high school students on the theme of community.", eligibility: "Grades 9–12",
    cost: "Free", location: "Online", requirements: ["One essay up to 800 words"],
    steps: [["Pick a story from your community", false], ["Write a first draft", false], ["Submit the essay", false, day(5)]],
    questions: [["Write about a place in your community that matters to you.", "800 words"]],
  }),
  capture({
    title: "Community Leaders Scholarship", organization: "Example Community Fund", site: "example.net", kind: "scholarship",
    deadline: null, quote: null, status: "submitted", summary: "A scholarship for students who lead service projects.",
    eligibility: "Seniors", cost: null, location: null, requirements: ["Resume", "Two short answers"],
    steps: [["Gather your resume", true], ["Answer both questions", true], ["Submit", true]],
    questions: [["Tell us about yourself.", "150 words", state.answers[0].body, "ready", 0]],
  }),
);

// Recording only: scripts/record-videos.mjs adds the page it just captured, so the landing video can open it here.
for (const seed of globalThis.__sparrowDemoSeed?.captures || []) {
  const { id, url, source, ...fields } = seed;
  state.captures.unshift(Object.assign(capture(fields), { id, url, source }));
}

// Sample LinkedIn posts for "From LinkedIn posts" (all fictional), and what the demo finds in them.
export const DEMO_POSTS = [
  "Riley Example",
  "Marine biologist at Example Aquarium",
  "Our Example Ocean Science Camp is open to high schoolers this summer: two weeks of fieldwork on the coast, free for students. Apply here (https://lnkd.in/example-ocean)",
  "Jordan Example",
  "Excited to share that I'm starting a new role as a software engineer!",
  "Priya Example",
  "Know a junior who loves research? The Example Young Researchers Fellowship pairs students with a mentor for a year-long project. Details (https://example.org/young-researchers)",
  "Sam Example",
  "Registration for the Example Hackathon for Good is open for teams of 2–4 high school students, online and free.",
].join("\n");
const DEMO_POST_ITEMS = [
  { name: "Example Ocean Science Camp", organization: "Example Aquarium", url: "https://lnkd.in/example-ocean", page: "https://example.org/ocean-camp", site: "example.org", kind: "program", deadline: day(33), summary: "Two weeks of coastal fieldwork for high school students, free.", quote: "Our Example Ocean Science Camp is open to high schoolers this summer: two weeks of fieldwork on the coast, free for students." },
  { name: "Example Young Researchers Fellowship", organization: null, url: "https://example.org/young-researchers", page: "https://example.org/young-researchers", site: "example.org", kind: "research", deadline: day(52), summary: "A year-long research project with a mentor, for juniors.", quote: "The Example Young Researchers Fellowship pairs students with a mentor for a year-long project." },
  { name: "Example Hackathon for Good", organization: null, url: null, page: "https://example.org/hackathon-for-good", site: "example.org", kind: "competition", deadline: day(12), summary: "An online hackathon for teams of high school students.", quote: "Registration for the Example Hackathon for Good is open for teams of 2–4 high school students, online and free." },
].map((it) => ({ ...it, existingId: null }));

// ---------- helpers ----------
const findCapture = (id) => state.captures.find((c) => c.id === id) || fail(404, "That opportunity isn't in your list.");
const summary = (c) => ({
  ...c,
  questions: { total: c.questions.length, ready: c.questions.filter((q) => q.status === "ready").length, drafted: c.questions.filter((q) => q.status === "draft").length },
  steps: { total: c.steps.length, left: c.steps.filter((s) => !s.done).length, next: c.steps.find((s) => !s.done)?.title ?? null },
});
const ownerOf = (key, id) => {
  for (const c of state.captures) {
    const item = c[key].find((x) => x.id === id);
    if (item) return [c, item];
  }
  fail(404, "That's gone.");
};
const words = (s) => new Set(String(s).toLowerCase().match(/[a-z]{4,}/g) || []);
function bestAnswer(prompt) {
  const want = words(prompt);
  let best = null, score = -1;
  for (const a of state.answers.filter((x) => x.body.trim())) {
    const s = [...words(a.title + " " + a.body)].filter((w) => want.has(w)).length;
    if (s > score) (best = a), (score = s);
  }
  return best;
}

// ---------- the "API" ----------
/** Answers one request. Returns copies, as a real server would, so screens see every change. */
export async function demoApi(method, path, body = {}) {
  const result = await answer(method, path, body ?? {});
  return result === undefined ? result : JSON.parse(JSON.stringify(result));
}

async function answer(method, path, body) {
  await new Promise((r) => setTimeout(r, 80)); // a touch of realism
  const url = new URL(path, location.origin);
  const p = url.pathname.replace(/\/+$/, "");
  const seg = p.split("/").filter(Boolean); // ["api", ...]
  const route = `${method} /${seg.slice(0, 3).join("/")}`;
  const id = seg[2];

  if (p === "/api/session")
    return {
      authenticated: true, configured: true, demo: true,
      user: { name: state.profile.firstName, email: "demo@sparrow.college", isAdmin: false },
      publik: { state: "sign_in", claimUrl: null },
      profile: { onboarded: true, onboardingStep: 3, tourDone: true, firstName: state.profile.firstName, grade: state.profile.grade, settings: state.profile.settings },
    };
  if (p === "/api/auth") return leaveDemo("/"), {};
  if (p === "/api/ping" || p === "/api/publik/skip" || p === "/api/publik/usage") return { ok: true, skipped: true };
  if (p === "/api/wallet") return { reachable: false, providers: [], hasPlan: false, topUpUrl: null, usingOwnKey: false, ownKeyHint: null, usageEnabled: true };
  if (p === "/api/profile") {
    if (method === "PATCH") {
      const { settings, ...rest } = body;
      Object.assign(state.profile, rest, { settings: { ...state.profile.settings, ...(settings || {}) } });
    }
    return state.profile;
  }
  if (p === "/api/extension/connections") return { connections: [] };
  if (p.startsWith("/api/extension")) fail(400, "Create a free account to connect the extension. The demo can't save captures.");

  if (p === "/api/assistant" && method === "POST")
    return {
      reply: "This is the demo, so Ask Sparrow gives a sample answer. With a free account, Sparrow reads your messages, files, links and shared Google Sheets, finds opportunities, and suggests what to save.",
      opportunities: [],
      answers: [],
      pages: [],
      searched: null,
    };

  // Opportunities
  if (p === "/api/captures" && method === "GET") return { items: state.captures.map(summary) };
  if (p === "/api/captures/link" && method === "POST") {
    let u;
    try {
      u = new URL(body.url);
    } catch {
      fail(400, "That doesn't look like a web page address.");
    }
    const c = capture({
      title: u.hostname.replace(/^www\./, ""), organization: null, site: u.hostname.replace(/^www\./, ""), kind: "other", deadline: null,
      quote: null, status: "saved", summary: null, eligibility: null, cost: null, location: null, requirements: [], steps: [], questions: [],
    });
    c.url = u.href;
    c.aiStatus = "none";
    state.captures.unshift(c);
    return { created: true, ai: { status: "skipped", reason: "The demo doesn't read real pages." }, capture: c };
  }
  // From LinkedIn posts: the demo knows only its own sample posts (a real paste needs AI, so an account).
  if (p === "/api/captures/posts" && method === "POST") {
    if (!String(body.text || "").includes("Example Ocean Science Camp")) fail(400, "The demo can only read its sample posts. Create a free account to add your own.");
    const have = (name) => state.captures.find((c) => c.title === name)?.id ?? null;
    return { items: DEMO_POST_ITEMS.map((it) => ({ ...it, existingId: have(it.name) })) };
  }
  if (p === "/api/captures/posts/add" && method === "POST") {
    const it = DEMO_POST_ITEMS.find((x) => x.name === body.name) || fail(400, NOT_HERE);
    const existing = state.captures.find((c) => c.title === it.name);
    if (existing) return { added: true, created: false, found: "post", ai: { status: "skipped" }, item: { id: existing.id, title: existing.title, url: existing.url, site: existing.site, aiStatus: "done" } };
    const c = capture({
      title: it.name, organization: it.organization, site: it.site, kind: it.kind, deadline: it.deadline, quote: null, status: "saved",
      summary: it.summary, eligibility: null, cost: null, location: null, requirements: [], steps: [["Read the official page", false], ["Submit the application", false, it.deadline]], questions: [],
    });
    c.url = it.page;
    c.source = "post";
    c.note = `From a post: “${it.quote}”`;
    state.captures.unshift(c);
    return { added: true, created: true, found: "post", ai: { status: body.read ? "done" : "skipped" }, item: { id: c.id, title: c.title, url: c.url, site: c.site, aiStatus: "done" } };
  }
  if (seg[1] === "captures" && id) {
    const c = findCapture(id);
    const sub = seg[3];
    if (!sub && method === "GET") return c;
    if (!sub && method === "PATCH") {
      Object.assign(c, body, { updatedAt: now() });
      if ("result" in body && !("status" in body)) {
        c.resultAt = body.result ? now() : null;
        if (body.result === "accepted") c.status = "accepted";
        else if (body.result === "not_accepted" || body.result === "withdrew") c.status = "closed";
        else if (body.result === "waitlisted" && (c.status === "saved" || c.status === "working")) c.status = "submitted";
      }
      if ("deadline" in body) c.deadlineQuote = null;
      return c;
    }
    if (!sub && method === "DELETE") return (state.captures = state.captures.filter((x) => x !== c)), { deleted: true };
    if (sub === "read") fail(403, "The demo doesn't read real pages. Create a free account to try it.");
    if (sub === "steps") {
      const s = { id: uuid(), title: body.title, due: body.due ?? null, done: false, position: c.steps.length };
      c.steps.push(s);
      return s;
    }
    if (sub === "questions") {
      const q = { id: uuid(), prompt: body.prompt, limit: body.limit ?? null, draft: "", status: "todo", answerId: null, answerTitle: null, position: c.questions.length };
      c.questions.push(q);
      return q;
    }
    if (sub === "draft") {
      if (!state.answers.some((a) => a.body.trim())) fail(400, "Add a few answers to your answer bank first. Sparrow drafts only from your own words.");
      const targets = body.questionIds?.length ? c.questions.filter((q) => body.questionIds.includes(q.id)) : c.questions.filter((q) => !q.draft.trim());
      for (const q of targets) {
        const a = bestAnswer(q.prompt);
        Object.assign(q, { draft: a.body, status: "draft", answerId: a.id, answerTitle: a.title });
      }
      return c;
    }
  }
  if (seg[1] === "steps" && id) {
    const [c, s] = ownerOf("steps", id);
    if (method === "DELETE") return (c.steps = c.steps.filter((x) => x !== s)), { deleted: true };
    if ("done" in body) s.done = body.done;
    if ("title" in body) s.title = body.title;
    if ("due" in body) s.due = body.due;
    return s;
  }
  if (seg[1] === "questions" && id) {
    const [c, q] = ownerOf("questions", id);
    if (method === "DELETE") return (c.questions = c.questions.filter((x) => x !== q)), { deleted: true };
    if (seg[3] === "to-bank") {
      const a = { id: uuid(), category: "other", title: q.prompt.slice(0, 200), body: q.draft, updatedAt: now() };
      state.answers.unshift(a);
      Object.assign(q, { answerId: a.id, answerTitle: a.title });
      return { answer: { id: a.id, title: a.title } };
    }
    if ("draft" in body) {
      q.draft = body.draft;
      if (!("status" in body)) q.status = !body.draft ? "todo" : q.status === "todo" ? "draft" : q.status;
    }
    for (const k of ["prompt", "limit", "status"]) if (k in body) q[k] = body[k];
    return q;
  }

  // Answer bank
  if (p === "/api/answers" && method === "GET")
    return { items: state.answers.map((a) => ({ ...a, uses: state.captures.flatMap((c) => c.questions).filter((q) => q.answerId === a.id).length })) };
  if (p === "/api/answers" && method === "POST") {
    if (!body.title?.trim()) fail(400, "Give this answer a question or topic.");
    const a = { id: uuid(), category: body.category || "other", title: body.title, body: body.body || "", uses: 0, updatedAt: now() };
    state.answers.unshift(a);
    return a;
  }
  if (seg[1] === "answers" && id) {
    const a = state.answers.find((x) => x.id === id) || fail(404, "That answer is gone.");
    if (method === "DELETE") return (state.answers = state.answers.filter((x) => x !== a)), { deleted: true };
    return Object.assign(a, body, { updatedAt: now() });
  }

  // Results, recommenders, sharing and page changes on one opportunity
  if (seg[1] === "captures" && id && seg[3]) {
    const c = findCapture(id);
    const sub = seg[3];
    if (sub === "recommenders") {
      if (c.recommenders.length >= 6) fail(400, "Up to 6 recommenders per opportunity.");
      const r = { id: uuid(), name: body.name, role: body.role || "teacher", email: body.email || null, status: "to_ask", askedOn: null, due: body.due || null, note: "" };
      c.recommenders.push(r);
      return r;
    }
    if (sub === "seen-change") return (c.pageChange = null), (c.pageChangedAt = null), c;
    if (sub === "share") fail(400, "Sharing links need a free account. Create one to send this to a friend.");
    if (sub === "rate") fail(400, "Looking up acceptance rates needs a free account, since it searches the web for you.");
    if (sub === "activity") {
      const kind = ["award", "scholarship", "competition"].includes(c.kind) ? "honor" : "activity";
      const list = kind === "honor" ? state.honors : state.activities;
      const existing = list.find((a) => a.captureId === c.id);
      if (existing) return { entry: existing, created: false };
      const entry = { id: uuid(), kind, captureId: c.id, category: null, title: kind === "honor" ? c.title : "", organization: c.organization || c.title, description: "", grades: [state.profile.grade], timing: c.kind === "program" ? "break" : null, hoursPerWeek: null, weeksPerYear: null, levels: [], sort: list.length, updatedAt: now() };
      list.push(entry);
      return { entry, created: true };
    }
  }
  if (seg[1] === "recommenders" && id) {
    const [c, r] = ownerOf("recommenders", id);
    if (method === "DELETE") return (c.recommenders = c.recommenders.filter((x) => x !== r)), { deleted: true };
    Object.assign(r, body);
    if (body.status === "asked" && !r.askedOn) r.askedOn = day(0);
    return r;
  }

  // Activities
  const listOf = (kind) => (kind === "honor" ? state.honors : state.activities);
  if (p === "/api/activities" && method === "GET") return { activities: state.activities, honors: state.honors, max: { activity: 25, honor: 10 } };
  if (p === "/api/activities" && method === "POST") {
    const entry = { id: uuid(), captureId: null, category: null, title: "", organization: "", description: "", grades: [], timing: null, hoursPerWeek: null, weeksPerYear: null, levels: [], ...body, sort: listOf(body.kind).length, updatedAt: now() };
    listOf(body.kind).push(entry);
    return entry;
  }
  if (p === "/api/activities/order") {
    listOf(body.kind).sort((a, b) => body.ids.indexOf(a.id) - body.ids.indexOf(b.id));
    return { ok: true };
  }
  if (seg[1] === "activities" && id) {
    const kind = state.activities.some((a) => a.id === id) ? "activity" : "honor";
    const entry = listOf(kind).find((a) => a.id === id) || fail(404, "That's gone.");
    if (method === "DELETE") {
      if (kind === "honor") state.honors = state.honors.filter((a) => a !== entry);
      else state.activities = state.activities.filter((a) => a !== entry);
      return { deleted: true };
    }
    return Object.assign(entry, body, { updatedAt: now() });
  }

  // Find more (sample entries)
  if (p === "/api/catalog" && method === "GET") {
    const q = url.searchParams;
    const items = CATALOG.filter((e) => (!q.get("type") || e.type === q.get("type")) && (!q.get("q") || e.name.toLowerCase().includes(q.get("q").toLowerCase())));
    const typeCounts = CATALOG.reduce((m, e) => ((m[e.type] = (m[e.type] || 0) + 1), m), {});
    return { total: items.length, offset: 0, limit: 24, typeCounts, size: CATALOG.length, builtAt: now(), home: { code: "TX", name: "Texas" }, items };
  }
  if (seg[1] === "catalog" && id) {
    const e = CATALOG.find((x) => x.id === decodeURIComponent(id)) || fail(404, "That isn't in Find more.");
    if (seg[3] === "save") {
      if (!e.saved) {
        const c = capture({ title: e.name, organization: e.org, site: e.site, kind: e.type, deadline: e.deadline?.date ?? null, quote: null, status: "saved", summary: e.blurb, eligibility: null, cost: null, location: null, requirements: [], steps: [["Check eligibility and dates on the official page", false], ["Submit the application", false, e.deadline?.date ?? null]], questions: [] });
        c.url = e.url;
        c.source = "catalog";
        state.captures.unshift(c);
        e.saved = c.id;
        return { created: true, capture: c };
      }
      return { created: false, capture: findCapture(e.saved) };
    }
    return { ...e, similar: CATALOG.filter((x) => x !== e && x.type === e.type).slice(0, 4) };
  }
  if (p === "/api/catalog-suggestions") return { received: true };
  if (p === "/api/calendar-link") {
    if (method === "GET") return { url: null };
    fail(400, "Calendar sync needs a free account, so your deadlines have somewhere to live.");
  }

  void route;
  fail(400, NOT_HERE);
}
