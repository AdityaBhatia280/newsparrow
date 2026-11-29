// The sign-in-free demo (/app?demo=1). Answers the app's API calls in the browser with sample data, so anyone can look
// around the real screens. Nothing is sent to Sparrow's server and nothing is saved beyond this tab.
import colleges from "./demo-colleges.json";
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
    strengths: [], onboardingStep: 3, onboarded: true, tourDone: true, settings: { aiCapture: false, publikSkipped: true },
  },
  answers: [
    { id: uuid(), category: "about", title: "Tell us about yourself", body: "I'm a junior in Austin who likes building things that help people. I run our school's robotics outreach, where we teach middle schoolers to code, and on weekends I tinker with a weather station I built for our community garden.", updatedAt: now() },
    { id: uuid(), category: "why", title: "Why are you interested in this field?", body: "It started when our garden's tomatoes kept dying and I wanted to know why. I wired a few sensors to a Raspberry Pi and learned that data can explain things you can't see. Since then I've wanted to understand how real scientists collect and test data.", updatedAt: now() },
    { id: uuid(), category: "challenge", title: "Describe a challenge you faced", body: "Two weeks before our robotics competition, our drivetrain failed. I organized the team into two shifts, we rebuilt it from spare parts, and we finished fourth. I learned to make a plan out loud so everyone knows their part.", updatedAt: now() },
  ],
  captures: [],
  shortlist: new Map(),
};

function capture({ title, organization, site, kind, deadline, quote, status, summary, eligibility, cost, location, requirements, steps, questions }) {
  return {
    id: uuid(), url: `https://${site}/apply`, site, title, organization, kind, summary, eligibility, cost, location,
    deadline, deadlineQuote: quote, requirements, status, note: "", aiStatus: "done", source: "extension",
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
    title: "Summer Science Research Program", organization: "Example University", site: "example.edu", kind: "research",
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
const collegeCard = (c) => ({ ...c, shortlist: state.shortlist.get(c.id) ?? null });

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
      publik: { state: "sign_in", claimUrl: null }, publikSkipped: true,
      profile: { onboarded: true, onboardingStep: 3, tourDone: true, firstName: state.profile.firstName, grade: state.profile.grade, settings: state.profile.settings },
    };
  if (p === "/api/auth") return leaveDemo("/"), {};
  if (p === "/api/ping" || p === "/api/publik/skip" || p === "/api/publik/usage") return { ok: true, skipped: true };
  if (p === "/api/wallet") return { reachable: false, providers: [], hasPlan: false, topUpUrl: null, usingOwnKey: false, ownKeyHint: null, usageEnabled: true };
  if (p === "/api/profile") {
    if (method === "PATCH") {
      const { settings, ...rest } = body;
      Object.assign(state.profile, rest, { settings: { ...state.profile.settings, ...(settings || {}), publikSkipped: true } });
    }
    return state.profile;
  }
  if (p === "/api/extension/connections") return { connections: [] };
  if (p.startsWith("/api/extension")) fail(400, "Create a free account to connect the extension. The demo can't save captures.");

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
  if (seg[1] === "captures" && id) {
    const c = findCapture(id);
    const sub = seg[3];
    if (!sub && method === "GET") return c;
    if (!sub && method === "PATCH") {
      Object.assign(c, body, { updatedAt: now() });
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

  // Colleges
  if (p === "/api/colleges") {
    const q = (url.searchParams.get("q") || "").toLowerCase();
    const st = url.searchParams.get("state");
    const items = colleges.items.filter((c) => (!q || c.name.toLowerCase().includes(q)) && (!st || c.state === st)).map(collegeCard);
    return { items, total: items.length, nextOffset: null, source: colleges.source };
  }
  if (seg[1] === "colleges" && id) {
    const c = colleges.items.find((x) => String(x.id) === id) || fail(404, "That college isn't in the demo.");
    return { ...collegeCard(c), source: colleges.source };
  }
  if (p === "/api/shortlist") return { items: colleges.items.filter((c) => state.shortlist.has(c.id)).map(collegeCard) };
  if (seg[1] === "shortlist" && id) {
    const c = colleges.items.find((x) => String(x.id) === id) || fail(404, "That college isn't in the demo.");
    if (method === "DELETE") return state.shortlist.delete(c.id), { deleted: true };
    state.shortlist.set(c.id, { tag: body.tag || "considering", note: body.note ?? "" });
    return { ...collegeCard(c), source: colleges.source };
  }

  void route;
  fail(400, NOT_HERE);
}
