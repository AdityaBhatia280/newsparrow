// Test-only stand-in for the publik API. Imported by tests, never by the application or its bundle.
// It never pretends to be production: every key, URL and answer is marked as a fixture.
import http from "node:http";
import { randomBytes } from "node:crypto";

export async function startMockPublik() {
  const installs = new Map(); // key -> { installId, claimed, plan }
  const minted = new Set();
  const calls = [];
  const state = { chatMode: "ok", claimNew: false, planKind: "plan", searchMode: "ok" };

  function answerFor(system, user) {
    if (system.includes("a high school student saved because it may be an opportunity")) {
      const text = user.pageText || "";
      const due = text.split(/\n/).find((l) => /due|deadline/i.test(l)) || "";
      return {
        title: "Fixture Summer Research Program",
        organization: "Fixture Institute",
        kind: "research",
        summary: "A fixture research program for high school students.",
        eligibility: "Grades 10-11",
        cost: "Free",
        location: "Online",
        deadline: due ? { date: "2027-03-15", quote: due.trim() } : { date: "2027-01-01", quote: "words that are not on the page anywhere" },
        requirements: ["Transcript", "One teacher recommendation"],
        steps: ["Read the eligibility rules", { title: "Ask a teacher for a recommendation" }, "Write the essay", "Submit the application"],
        questions: [
          ...(user.formFields || []).map((prompt) => ({ prompt, limit: null })),
          { prompt: "Why do you want to do research with us?", limit: "250 words" },
          { prompt: "This question was invented and is not on the page anywhere.", limit: null },
        ],
      };
    }
    if (system.includes("draft answers to application questions")) {
      const ids = (user.savedAnswers || []).map((a) => a.id);
      return {
        drafts: [
          ...(user.questions || []).map((q) => ({ questionId: q.questionId, text: "Fixture draft for: " + q.prompt, usedAnswerIds: [ids[0], "00000000-0000-4000-8000-000000000000"] })),
          { questionId: "00000000-0000-4000-8000-000000000001", text: "For a question that doesn't exist.", usedAnswerIds: [] },
        ],
      };
    }
    if (system.includes("frames taken in order from a short social-media video")) {
      return { names: [{ name: "MIT PRIMES", organization: "MIT" }, { name: "x", organization: null }] };
    }
    if (system.includes("words of a short social-media video")) {
      const t = user.videoText || "";
      return {
        programs: [
          { name: "Research Science Institute", organization: "Center for Excellence in Education", quote: t.includes("RSI") ? "RSI (Research Science Institute)" : null },
          { name: "MIT PRIMES", organization: null, quote: null },
          { name: "Invented Program Nobody Mentioned", organization: null, quote: "this is not in the caption" },
          { name: "Garcia Summer Program", organization: null, quote: null },
        ],
      };
    }
    if (system.includes("social-media posts that a student copied")) {
      // Finds the fixture programs the posts name, plus one invented program and one invented link.
      const t = user.postsText || "";
      const link = (re) => (t.match(re) || [])[0] || null;
      const out = [];
      if (/Garcia Summer Program/.test(t)) out.push({ name: "Garcia Summer Program", organization: "Stony Brook University", url: link(/https:\/\/lnkd\.in\/[A-Za-z0-9]+/), quote: "Applications for the Garcia Summer Program are open until March 1.", level: "high_school" });
      if (/Fixture Science Fair/.test(t)) out.push({ name: "Fixture Science Fair", organization: null, url: link(/https:\/\/www\.example\.org\/fair[^\s)]*/), quote: "Fixture Science Fair is taking entries", level: "college" });
      if (/Coding Camp/.test(t)) out.push({ name: "Coding Camp", organization: null, url: "https://www.linkedin.com/in/someone", quote: null, level: "kindergarten" });
      out.push({ name: "Invented Fellowship Nobody Posted", organization: null, url: "https://invented.example/apply", quote: "this is not in the posts" });
      if (/Fixture Science Fair/.test(t)) out.push({ name: "Fixture Science Fair", organization: null, url: "https://made-up.example/fair", quote: null });
      return { opportunities: out };
    }
    if (system.includes("Find the program's own published acceptance rate")) {
      // Picks the first sentence about being chosen and works out its rate; "made-up" mode answers a number that isn't there.
      const hit = (user.sentences || []).find((s) => /chose|selected|welcomed|admit/i.test(s.text));
      if (!hit) return { found: false, page: null, quote: null, percent: null };
      const nums = (hit.text.match(/\d[\d,]*/g) || []).map((n) => Number(n.replace(/,/g, ""))).filter((n) => n < 2010 || n > 2039);
      const percent = state.rateMode === "made-up" ? 42 : nums.length >= 2 ? Math.round((Math.min(...nums) / Math.max(...nums)) * 1000) / 10 : null;
      return { found: percent !== null, page: hit.page, quote: hit.text, percent };
    }
    if (system.includes("the opportunity's own official page")) {
      const ops = user.opportunities || [];
      return {
        picks: ops.map((o, i) => ({ index: o.index, url: i === 0 ? o.results[0]?.url ?? null : i === 1 ? "https://invented.example/apply" : null })),
      };
    }
    if (system.includes("You are Sparrow's answer coach")) {
      const turns = (user.conversation || []).filter((m) => m.role === "user").length;
      return turns < 2 ? { reply: "What's one moment you still think about?", draft: null } : { reply: "Here's a draft.", draft: `Fixture draft for ${user.question}.` };
    }
    if (system.includes("You are Sparrow's application helper")) {
      const ids = (user.savedAnswers || []).map((a) => a.id);
      return {
        reply: "Here are drafts.",
        drafts: [
          ...(user.questions || []).map((q) => ({ index: q.index, text: "Fixture answer for: " + q.prompt, usedAnswerIds: [ids[0], "00000000-0000-4000-8000-000000000000"] })),
          { index: 99, text: "For a question that isn't on the page.", usedAnswerIds: [] },
        ],
      };
    }
    if (system.includes("You are Sparrow's assistant")) {
      const said = (user.conversation || []).filter((m) => m.role === "user").map((m) => m.content).join(" ");
      if (/find/i.test(said) && !user.searchResults && !(user.linkedPages || []).some((p) => p.text)) return { reply: "Let me look.", search: "fixture research programs", opportunities: [], answers: [] };
      const latest = (user.conversation || []).at(-1)?.content || "";
      // A long pasted list: every "Fixture Program N" it names (more than the old cap of 25), with one bad item mixed in.
      if (/Fixture Program 1\b/.test(latest)) {
        const names = [...latest.matchAll(/Fixture Program \d+/g)].map((m) => ({ name: m[0], organization: null }));
        return { reply: `I found ${names.length} programs.`, named: [...names, { name: 42 }], opportunities: [], answers: [] };
      }
      // Research the student pasted later about programs they already saved.
      if (/^Research:/.test(latest)) {
        const saved = user.savedOpportunities || [];
        return {
          reply: "Here is where that goes.",
          updates: [
            ...saved.filter((s) => latest.includes(s.title)).map((s) => ({ id: s.id, name: s.title })),
            { id: "00000000-0000-4000-8000-000000000000", name: "Made-up Program" },
          ],
          named: [],
          opportunities: [],
          answers: [],
        };
      }
      const urls = [...(user.searchResults || []).map((r) => r.url), ...(user.linkedPages || []).flatMap((p) => (p.text || "").match(/https:\/\/[^\s,]+/g) || []), ...(said.match(/https?:\/\/[^\s)]+[^\s).,]/g) || [])];
      return {
        reply: "Here is what I found.",
        search: null,
        opportunities: [...urls.map((url) => ({ url, title: "Fixture", why: "fits" })), { url: "https://invented.example/program", title: "Made up", why: "x" }],
        answers: [
          { category: "activity", title: "Robotics captain", body: "I captain my robotics team.", quote: "I captain my school's robotics team" },
          { category: "activity", title: "Invented", body: "I won gold.", quote: "words the student never wrote" },
        ],
        named: /Pixel Forge/.test(said)
          ? [
              { name: "Pixel Forge Mega Jam", organization: "Pixel Forge", quote: "Open to anyone interested in making games." },
              { name: "Cosmo Hacks", organization: "Made-up Org", quote: "a sentence the student never wrote" },
              { name: "Pixel Forge Mega Jam", organization: null, quote: null },
              { name: "Invented Olympiad", organization: null, quote: null },
            ]
          : [],
      };
    }
    if (system.includes("turn a high school student's resume")) {
      const t = user.resumeText || "";
      const line = t.split("\n").find((l) => /robotics/i.test(l)) || "";
      return {
        answers: [
          { category: "activity", title: "Robotics Club captain", body: "I led our robotics club's build team.", quote: line.trim() },
          { category: "activity", title: "Invented Olympiad gold", body: "I won a gold medal.", quote: "this sentence is not in the resume" },
        ],
      };
    }
    return { error: "unknown fixture prompt" };
  }

  const server = http.createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const data = raw ? JSON.parse(raw) : {};
    const key = String(req.headers.authorization || "").replace(/^Bearer /, "");
    const json = (status, value, headers = {}) => {
      res.writeHead(status, { "content-type": "application/json", ...headers });
      res.end(JSON.stringify(value));
    };
    if (req.url === "/api/v1/installs") {
      calls.push({ type: "install", data });
      if (data.app_token !== "pat_fixture_only" || data.os !== "web") return json(400, { error: { type: "invalid_request", message: "Fixture install refused." } });
      if (minted.has(data.install_id)) return json(200, { install_id: data.install_id });
      minted.add(data.install_id);
      const k = "pk_fixture_" + randomBytes(12).toString("hex");
      installs.set(k, { installId: data.install_id, claimed: state.claimNew, plan: state.planKind });
      return json(201, { key: k, install_id: data.install_id, base_url: origin + "/api/v1", claim_url: "https://publikhq.com/fixture-claim" });
    }
    const person = installs.get(key);
    if (!person) return json(401, { error: { type: "invalid_api_key", message: "Invalid fixture credential." } });
    if (req.url === "/api/v1/wallet") {
      return json(200, {
        claim_state: person.claimed ? "claimed" : "anonymous",
        claim_url: "https://publikhq.com/fixture-claim",
        plan: person.plan === "none" ? { kind: "none", label: null } : { kind: "plan", label: "Fixture plan" },
        balance_micros: person.plan === "none" ? 0 : 100,
        remaining_percent: 84,
        prepaid_remaining_percent: null,
        ai_providers: ["Fixture provider"],
        top_up_url: "https://publikhq.com/wallet",
      });
    }
    if (req.url === "/api/v1/telemetry") {
      calls.push({ type: "telemetry", installId: person.installId, data });
      return json(200, { ok: true });
    }
    if (req.url === "/api/v1/search") {
      calls.push({ type: "search", installId: person.installId, data });
      if (state.searchMode === "402") return json(402, { error: { type: "insufficient_credit", message: "Fixture search allowance used up.", top_up_url: "https://publikhq.com/wallet" } });
      return json(200, {
        results: [
          { url: "https://www.example.org/fixture-program", title: "Fixture <b>Program</b>", snippet: "A fixture result for tests.", site: "example.org" },
          { url: "https://usaco.org/", title: "USACO", snippet: "Catalog match fixture.", site: "usaco.org" },
          { url: "javascript:alert(1)", title: "Bad", snippet: "Rejected", site: "x" },
        ],
      }, { "x-publik-request-id": "fixture-search" });
    }
    if (req.url === "/api/v1/chat/completions") {
      const system = data.messages?.[0]?.content || "";
      let user = {};
      try {
        user = JSON.parse(data.messages?.[1]?.content || "{}");
      } catch {}
      calls.push({ type: "chat", installId: person.installId, key, model: data.model, system, user, content: data.messages?.[1]?.content });
      const headers = { "x-publik-request-id": "fixture-request" };
      if (state.chatMode === "402") return json(402, { error: { type: "insufficient_credit", message: "Fixture allowance used up.", top_up_url: "https://publikhq.com/wallet" } }, headers);
      if (state.chatMode === "429") return json(429, { error: { type: "rate_limit_exceeded", message: "Fixture is busy." } }, { ...headers, "retry-after": "7" });
      if (state.chatMode === "network") return res.destroy();
      const content = state.chatMode === "invalid" ? "not json at all" : JSON.stringify(answerFor(system, user));
      return json(200, { choices: [{ message: { content } }] }, headers);
    }
    json(404, { error: { message: "Fixture route unavailable." } });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const origin = "http://127.0.0.1:" + server.address().port;
  process.env.PUBLIK_ORIGIN = origin;
  process.env.PUBLIK_APP_TOKEN = "pat_fixture_only";
  return {
    origin,
    state,
    calls,
    installs,
    claimAll() {
      for (const p of installs.values()) p.claimed = true;
    },
    setPlan(kind) {
      state.planKind = kind;
      for (const p of installs.values()) p.plan = kind;
    },
    close: () => new Promise((r) => server.close(r)),
  };
}
