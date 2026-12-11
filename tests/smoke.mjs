// Browser smoke test: drives headless Chrome/Edge through Sparrow against in-process PGlite, fake sign-in and fake publik.
// No external services and no billable calls. Set SPARROW_SHOTS=<dir> to save screenshots for visual review.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startHarness } from "./support/harness.mjs";

const browser = [
  process.env.CHROME_PATH,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
].find((x) => x && fs.existsSync(x));
if (!browser) throw new Error("Chrome/Edge unavailable; set CHROME_PATH.");
if (!fs.existsSync(new URL("../sparrow/dist/app.js", import.meta.url))) throw new Error("Run npm run build first.");

const h = await startHarness();
const url = h.origin;
const shots = process.env.SPARROW_SHOTS ? path.resolve(process.env.SPARROW_SHOTS) : null;
if (shots) fs.mkdirSync(shots, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sparrow-smoke-"));

const child = spawn(
  browser,
  ["--headless=new", `--user-data-dir=${path.join(tmp, "profile")}`, "--remote-debugging-port=0", "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--enable-unsafe-swiftshader", "about:blank"],
  { stdio: "ignore", windowsHide: true },
);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const passed = [];
const guard = setTimeout(() => {
  console.error("Smoke test timed out");
  child.kill();
  process.exit(1);
}, 240_000);
let ws;
try {
  let port;
  for (let i = 0; i < 100 && !port; i++) {
    await sleep(100);
    try {
      port = parseInt(fs.readFileSync(path.join(tmp, "profile", "DevToolsActivePort"), "utf8"));
    } catch {}
  }
  assert.ok(port, "browser started");
  const version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((r, j) => {
    ws.addEventListener("open", r, { once: true });
    ws.addEventListener("error", j, { once: true });
  });
  let seq = 0;
  const pending = new Map(), errors = [], consoleErrors = [];
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    if (m.id) {
      pending.get(m.id)?.(m);
      pending.delete(m.id);
    }
    if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") consoleErrors.push(m.params.args.map((a) => a.value ?? a.description).join(" "));
  });
  const send = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, (m) => (m.error ? reject(new Error(method + ": " + m.error.message)) : resolve(m.result)));
      ws.send(JSON.stringify({ id, method, params, sessionId }));
    });
  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  const S = (m, p) => send(m, p, sessionId);
  const ev = async (expression) => {
    const r = await S("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result?.value;
  };
  await S("Page.enable");
  await S("Runtime.enable");
  await S("DOM.enable");
  const viewport = async (width, height = width < 600 ? 844 : 900) =>
    S("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 600 });
  await viewport(1440);
  const wait = async (expr, label = expr, tries = 120) => {
    for (let i = 0; i < tries; i++) {
      if (await ev(expr).catch(() => false)) return;
      await sleep(100);
    }
    const page = await ev(`location.pathname + location.search + "\\n" + document.body.innerText.slice(0, 700)`).catch(() => "?");
    throw new Error(`Timed out waiting for: ${label}\n--- page ---\n${page}\n--- errors ---\n${[...errors, ...consoleErrors].join("\n")}`);
  };
  const shot = async (name) => {
    if (!shots) return;
    await sleep(350);
    const { data } = await S("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
    fs.writeFileSync(path.join(shots, name + ".png"), Buffer.from(data, "base64"));
  };
  const q = JSON.stringify;
  const click = async (sel) => {
    await wait(`!!document.querySelector(${q(sel)})`, sel);
    await ev(`document.querySelector(${q(sel)}).click()`);
    await sleep(120);
  };
  const clickText = async (sel, text) => {
    const expr = `[...document.querySelectorAll(${q(sel)})].find((e) => e.textContent.trim().includes(${q(text)}) && !e.disabled)`;
    await wait(`!!(${expr})`, `${sel} "${text}"`);
    await ev(`(${expr}).click()`);
    await sleep(150);
  };
  const type = async (sel, value) => {
    await wait(`!!document.querySelector(${q(sel)})`, sel);
    await ev(`(() => { const e = document.querySelector(${q(sel)}); e.focus(); const proto = e instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : e instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, "value").set.call(e, ${q(value)}); e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); })()`);
    await sleep(80);
  };
  const go = async (p) => {
    await ev(`history.pushState(null, "", ${q(p)}); dispatchEvent(new PopStateEvent("popstate"))`);
    await sleep(250);
  };
  const text = () => ev("document.body.innerText");

  // ---------- landing ----------
  await S("Page.navigate", { url });
  await wait(`document.querySelector("#hero-title")?.textContent.includes("Sparrow keeps it")`, "landing hero");
  await shot("01-landing");
  // The sun on the site's top bar switches to light mode and back.
  await click("[data-theme-toggle]");
  assert.equal(await ev(`document.documentElement.dataset.theme`), "light", "the site's toggle turns on light mode");
  await sleep(200);
  await shot("01b-landing-light");
  await click("[data-theme-toggle]");
  assert.equal(await ev(`document.documentElement.dataset.theme`), "sky", "and back to dark blue");
  for (const [width, height] of [[320, 568], [768, 1024], [1024, 768], [1366, 768], [1896, 1022]]) {
    await viewport(width, height);
    assert.equal(await ev("innerWidth"), width, `landing fits the viewport at ${width}px`);
    const fits = await ev(`(() => {
      const selectors = [".site-nav__actions", "#hero-title .grad-text", ".hero__actions"];
      const countdown = document.querySelector(".countdown--hero");
      if (countdown?.offsetWidth) selectors.push(".countdown--hero");
      return selectors.every((selector) => {
        const { left, right } = document.querySelector(selector).getBoundingClientRect();
        return left >= -1 && right <= innerWidth + 1;
      });
    })()`);
    assert.ok(fits, `landing controls and headline fit at ${width}×${height}`);
    if (width >= 1024) {
      assert.ok(await ev(`document.querySelector("#capture").getBoundingClientRect().top < innerHeight`),
        `product preview starts within the first screen at ${width}×${height}`);
    }
  }
  await viewport(390);
  await sleep(300);
  await shot("01-landing-phone");
  assert.equal(await ev(`document.documentElement.scrollWidth > innerWidth + 1`), false, "landing has no horizontal overflow on a phone");
  await viewport(1440);
  await ev(`document.querySelector("#capture").scrollIntoView()`);
  await sleep(3400);
  await shot("02-landing-capture");
  await ev(`document.querySelector("#answers").scrollIntoView({ block: "center" })`);
  await shot("02b-landing-answers");
  await ev(`document.querySelector("#trust").scrollIntoView({ block: "center" })`);
  await shot("02c-landing-trust");
  assert.equal(await ev(`document.documentElement.scrollWidth > innerWidth + 1`), false, "landing has no horizontal overflow");
  for (const p of ["/privacy", "/terms", "/support"]) {
    const res = await fetch(url + p);
    assert.equal(res.status, 200, p);
    assert.match(await res.text(), /mailto:sparrowinq@gmail.com/, p + " shows the contact address");
  }
  const zip = await fetch(url + "/sparrow-extension.zip");
  assert.equal(zip.status, 200, "the extension downloads");
  const bytes = new Uint8Array(await zip.arrayBuffer());
  assert.equal(String.fromCharCode(bytes[0], bytes[1]), "PK", "it is a zip file");
  passed.push("Landing, legal pages and the extension download");

  // ---------- the demo: no sign-in, sample data, nothing sent to the server ----------
  const capturesBefore = (await h.db.query("select count(*)::int as n from captures"))[0].n;
  await S("Page.navigate", { url: url + "/app?demo=1" });
  await wait(`!!document.querySelector(".launch__mark")`, "opening animation (once per tab)");
  await shot("02d-launch");
  await wait(`document.querySelectorAll(".opp-row").length === 2 && !!document.querySelector(".demo-bar")`, "demo list (two active, one submitted)");
  assert.equal(await ev("location.search"), "", "the demo flag is removed from the address");
  await shot("02e-demo-list");
  await click(".opp-row a");
  await wait(`document.querySelectorAll(".question").length >= 1`, "demo opportunity");
  await clickText("button", "Draft 1 answer");
  await wait(`!!document.querySelector("dialog[open] .consent input")`, "demo draft sheet");
  await click("dialog[open] .consent input");
  await clickText("dialog[open] button", "Draft");
  await wait(`[...document.querySelectorAll(".question__draft")].every((t) => t.value.trim())`, "demo drafts filled from the answer bank");
  await shot("02f-demo-opportunity");
  await click('.tabs a[href="/app/answers"]');
  await wait(`document.querySelectorAll(".answer").length === 3`, "demo answers");
  await click('.tabs a[href="/app/ask"]');
  await wait(`!!document.querySelector("#assistant-input") && document.querySelectorAll(".assistant__starters .chip").length >= 3`, "Ask Sparrow");
  await shot("02g-ask-empty");
  await type("#assistant-input", "Find me research programs");
  await click(".composer .consent input");
  await click('.composer button[type="submit"]');
  await wait(`document.querySelectorAll(".bubble--user").length === 1 && document.querySelectorAll(".bubble--assistant:not(.bubble--busy)").length === 1`, "Ask Sparrow answers");
  assert.equal(await ev(`document.querySelector("#assistant-input").value`), "", "the composer clears after sending");
  await shot("02h-ask-chat");
  passed.push("Ask Sparrow: a chat page with files, talking and suggestions to save");
  assert.equal((await h.db.query("select count(*)::int as n from captures"))[0].n, capturesBefore, "the demo never writes to the server");
  await clickText(".demo-bar button", "Create your free account");
  await wait(`document.body.innerText.includes("Continue with Google")`, "leaving the demo goes to sign-in");
  passed.push("Demo: sample opportunities, drafts and answers without signing in, then out to sign-in");

  // ---------- sign-in ----------
  await S("Page.navigate", { url: url + "/app" });
  await wait(`document.body.innerText.includes("Continue with Google") && !document.querySelector(".launch")`, "sign-in screen after the sparrow flies off");
  await shot("03-sign-in");
  assert.equal(await ev(`!!document.querySelector("input[type=email]")`), false, "there is no email sign-in");
  await clickText("button", "Continue with Google");
  await wait(`document.querySelector("[role=alert]")?.textContent.includes("13 or older")`, "consent required");
  await click(".check input");
  await clickText("button", "Continue with Google");
  await wait(`document.querySelector("h1")?.textContent.includes("Sign in with publik")`, "publik gate");
  await shot("04-publik-gate");
  assert.equal(h.provider.installs.size, 1, "an install was minted for this person");
  passed.push("Google sign-in requires consent; the first page after sign-in is Sign in with publik");

  // ---------- publik gate ----------
  await wait(`!!document.querySelector('a[href*="fixture-claim"]')`, "claim link");
  assert.ok(!/skip/i.test(await text()), "there is no way past Sign in with publik");
  assert.match(await ev(`document.querySelector('a[href*="fixture-claim"]').href`), /return_to=/);
  await ev(`(() => { const a = document.querySelector('a[href*="fixture-claim"]'); a.addEventListener("click", (e) => e.preventDefault()); a.click(); })()`);
  h.provider.claimAll();
  await wait(`!!document.querySelector(".wizard")`, "onboarding after claim", 120);
  passed.push("Gate polls publik and continues once signed in");

  // ---------- onboarding ----------
  await type("input[autocomplete=given-name]", "");
  await clickText("button", "Continue");
  await wait(`document.querySelector("[role=alert]")?.textContent.includes("name")`, "name required");
  await type("input[autocomplete=given-name]", "Maya");
  await clickText(".chip", "Grade 11");
  await type("select.select", "TX");
  await clickText(".chip", "Computer science");
  // "Other" opens a box for an interest that isn't on the list.
  await clickText(".chip", "Other");
  await type('input[aria-label="Other interests"]', "Astronomy");
  await shot("05-onboarding-you");
  await clickText("button", "Continue");
  // Step 2: a resume is optional, and skipping is one click.
  await wait(`document.body.innerText.includes("Have a resume?")`, "resume step");
  assert.ok(await ev(`[...document.querySelectorAll("button")].some((b) => b.textContent.includes("Upload resume"))`), "the resume step offers an upload");
  await shot("05b-onboarding-resume");
  await clickText("button", "I don't have one yet");
  await wait(`document.body.innerText.includes("Read captured pages with AI")`, "AI step");
  assert.equal(await ev(`document.querySelector(".switch input").checked`), true, "AI reading is suggested on");
  await shot("06-onboarding-ai");
  await clickText("button", "Continue");
  await wait(`[...document.querySelectorAll("a")].some((a) => a.textContent.includes("Add to Chrome") && a.href.startsWith("https://chromewebstore.google.com/detail/"))`, "extension step links the Chrome Web Store");
  await shot("07-onboarding-extension");
  await clickText("button", "Start using Sparrow");
  await wait(`document.querySelector("#main h1")?.textContent.includes("saved")`, "opportunities");
  const [profile] = await h.db.query("select first_name, grade, region, custom_interest, settings, onboarded_at from profiles p join app_users u on u.id = p.user_id where u.email = 'student@example.test'");
  assert.equal(profile.first_name, "Maya");
  assert.equal(profile.custom_interest, "Astronomy", "the Other interest is saved");
  assert.equal(profile.grade, 11);
  assert.equal(profile.settings.aiCapture, true);
  assert.ok(profile.onboarded_at);
  passed.push("Three-step onboarding saves the profile and the AI choice");

  // ---------- the empty list, then a pasted link ----------
  await wait(`!!document.querySelector(".connect-banner") && !!document.querySelector(".empty")`, "empty state with the extension banner");
  await shot("08-empty");
  h.pages.set("https://www.example.org/young-makers", {
    ok: true,
    url: "https://www.example.org/young-makers",
    title: "Young Makers Fellowship",
    description: "",
    text: "The Young Makers Fellowship supports high school students who build hardware projects.\nApplications are due March 15, 2027.\nOpen to grades 9-12.",
  });
  await type("#add-link", "www.example.org/young-makers");
  await clickText(".add-link button", "Save");
  await wait(`location.pathname.startsWith("/app/o/") && !!document.querySelector(".deadline-card__date")`, "opportunity page", 150);
  assert.match(await text(), /Mar 15, 2027/);
  assert.match(await text(), /From the page/);
  await shot("09-opportunity");
  passed.push("Pasting a link saves and reads the page");

  // ---------- many at once, from copied LinkedIn posts ----------
  h.links.set("https://lnkd.in/garcia1", "https://www.example.org/garcia");
  h.pages.set("https://www.example.org/garcia", {
    ok: true,
    url: "https://www.example.org/garcia",
    title: "Garcia Summer Program",
    description: "",
    text: "The Garcia Summer Program is a research program for high school students.\nApplications are due March 1, 2027.\nStudents work in a lab for seven weeks.",
  });
  await go("/app");
  await clickText("button", "From LinkedIn posts");
  await wait(`!!document.querySelector("#posts-text")`, "posts sheet");
  // What a copy of LinkedIn's Reactions page carries: the real link behind each piece of text, plus buttons and labels.
  await ev(`(() => {
    const dt = new DataTransfer();
    dt.setData("text/html", '<div><span>Jordan Example</span><span>• 2nd</span><p>Applications for the Garcia Summer Program are open until March 1. Apply here <a href="https://lnkd.in/garcia1">lnkd.in/garcia1</a></p><button>Like</button><span>Comment</span><p>Fixture Science Fair is taking entries now! <a href="https://www.example.org/fair">Details</a> <a href="https://www.linkedin.com/feed/hashtag/science">#science</a></p><span>12 comments</span></div>');
    dt.setData("text/plain", "plain copy");
    document.querySelector("#posts-text").dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  })()`);
  await wait(`document.querySelector("#posts-text").value.includes("Details (https://www.example.org/fair)")`, "links kept from the copied HTML");
  const pastedPosts = await ev(`document.querySelector("#posts-text").value`);
  assert.match(pastedPosts, /Apply here\s+https:\/\/lnkd\.in\/garcia1/);
  assert.doesNotMatch(pastedPosts, /linkedin\.com\/feed\/hashtag/, "LinkedIn's own links are left out");
  assert.match(await text(), /2 links kept/);
  await shot("08b-posts-paste");
  await ev(`document.querySelector("dialog[open] .consent input[type=checkbox]").click()`);
  await clickText("dialog[open] button", "Find opportunities");
  await wait(`document.body.innerText.includes("2 opportunities found")`, "posts reviewed", 150);
  assert.match(await text(), /lnkd\.in/);
  assert.match(await text(), /for college students, the post says/);
  await shot("08c-posts-review");
  // One only for college students starts unticked; "Tick all new" adds it.
  await wait(`[...document.querySelectorAll("dialog[open] button")].some((b) => b.textContent.trim() === "Add 1 opportunity")`, "college-only post unticked");
  await clickText("dialog[open] button", "Tick all new");
  await clickText("dialog[open] button", "Add 2 opportunities");
  await wait(`document.body.innerText.includes("2 opportunities added") && [...document.querySelectorAll("dialog[open] button")].some((b) => b.textContent.trim() === "Done" && !b.disabled)`, "posts added", 200);
  await shot("08d-posts-added");
  await clickText("dialog[open] button", "Done");
  const fromPosts = await h.db.query("select url, note from captures where source = 'post' order by url");
  assert.deepEqual(fromPosts.map((r) => r.url), ["https://www.example.org/fair", "https://www.example.org/garcia"], "the short link was opened to its real page");
  assert.match(fromPosts[1].note, /^From a post: “Applications for the Garcia Summer Program/);
  passed.push("Copied LinkedIn posts: links kept, opportunities reviewed, then added");

  // ---------- connecting the extension ----------
  await go("/app/extension");
  await wait(`document.body.innerText.includes("Install the extension first")`, "extension not detected yet");
  // Stand in for the extension's content script: announce it, and accept the token by postMessage.
  await ev(`(() => {
    document.documentElement.dataset.sparrowExtension = "1.0.0";
    addEventListener("message", (e) => {
      if (e.data?.source === "sparrow-web" && e.data.type === "connect") {
        window.__sparrowToken = e.data.token;
        postMessage({ source: "sparrow-extension", type: "connected" }, location.origin);
      }
    });
  })()`);
  await clickText("button", "Connect this browser");
  await wait(`document.body.innerText.includes("Connected. Double-tap")`, "connected");
  await wait(`document.querySelectorAll(".conn-list li").length === 1`, "connection listed");
  await shot("10-extension");
  const token = await ev("window.__sparrowToken");
  assert.match(token, /^spx_/);
  const captured = await fetch(url + "/api/captures", {
    method: "POST",
    headers: { authorization: "Bearer " + token, "content-type": "application/json" },
    body: JSON.stringify({
      url: "https://www.example.org/summer-research/apply",
      title: "Summer Research Program",
      text: "Fixture Institute Summer Research Program\nApplications are due March 15, 2027.\nRequired: transcript.",
      questions: [{ prompt: "Email address" }, { prompt: "Describe a project you are proud of.", limit: "300 words" }],
      useAi: true,
      confirmed: true,
      requestId: crypto.randomUUID(),
    }),
  });
  assert.equal(captured.status, 200, "the extension's token captures");
  const capture = (await captured.json()).capture;
  passed.push("The extension connects by token and captures pages");

  // ---------- the "Save to Sparrow" bookmark (no extension) ----------
  await go("/app/extension");
  await wait(`!!document.querySelector(".bookmarklet")`, "bookmark button");
  const bookmark = await ev(`document.querySelector(".bookmarklet").getAttribute("href")`);
  assert.match(bookmark, /^javascript:/);
  // Run the bookmark on an application page (served by the test site), catching the window it opens.
  await S("Page.navigate", { url: url + "/privacy" });
  await wait(`document.readyState === "complete"`, "a page to save");
  const opened = await ev(`(() => {
    document.title = "Coastal Ecology Fellowship";
    document.body.insertAdjacentHTML("beforeend", '<form><label for="why">Why do you want to study the ocean? (250 words)</label><textarea id="why"></textarea></form>');
    let target = null;
    window.open = (u) => ((target = u), null);
    eval(decodeURIComponent(${JSON.stringify(bookmark.replace(/^javascript:/, ""))}));
    return target;
  })()`);
  assert.match(opened, /\/app\/clip#/, "the bookmark opens Sparrow's save window");
  await S("Page.navigate", { url: opened });
  await wait(`/saved to sparrow/i.test(document.body.innerText)`, "saved from the bookmark");
  await shot("10b-bookmark-saved");
  const [clipped] = await h.db.query("select id from captures where url = $1", [url + "/privacy"]);
  assert.ok(clipped, "the bookmark saved the page");
  const clipQuestions = await h.db.query("select prompt from capture_questions where capture_id = $1", [clipped.id]);
  assert.ok(clipQuestions.some((q) => q.prompt.startsWith("Why do you want to study the ocean?")), "with its form question");
  await go("/app");
  passed.push("The Save to Sparrow bookmark saves a page with its questions, without the extension");

  // ---------- answer bank ----------
  await click('.tabs a[href="/app/answers"]');
  await wait(`!!document.querySelector(".starter")`, "answer bank starters");
  await shot("11-answers-empty");
  await clickText(".starter", "Tell us about yourself");
  // A common question opens "Write with AI": a short interview, then a draft the student uses and edits.
  await wait(`!!document.querySelector("dialog[open] .coach__intro")`, "the answer coach");
  // The AI consent is remembered for this tab (the demo's Ask Sparrow already set it); make sure it is on.
  await ev(`(() => { const c = document.querySelector("dialog[open] .coach .consent input"); if (!c.checked) c.click(); })()`);
  await clickText("dialog[open] .coach button", "Start");
  await wait(`!!document.querySelector("dialog[open] .coach .bubble--assistant:not(.bubble--busy)")`, "the coach's first question");
  await type("#coach-input", "I build weather stations with my little brother.");
  await clickText("dialog[open] .coach button", "Send");
  await wait(`document.querySelectorAll("dialog[open] .coach .bubble--assistant:not(.bubble--busy)").length === 2`, "the coach's second question");
  await clickText("dialog[open] .coach button", "Draft it now");
  await wait(`!!document.querySelector("dialog[open] .coach__draft")`, "a draft from the coach");
  await shot("12a-answer-coach");
  await clickText("dialog[open] .coach__draft button", "Use this draft");
  await wait(`!!document.querySelector("dialog[open] #answer-body") && !document.querySelector("dialog[open] .field[hidden] #answer-body") && document.querySelector("#answer-body").value.startsWith("Fixture draft")`, "the draft lands in the answer to edit");
  await type("#answer-body", "I'm a junior who builds weather stations and teaches younger kids to code at our library.");
  await shot("12-answer-editor");
  await clickText("dialog[open] button", "Save");
  await wait(`document.querySelectorAll(".answer").length === 1`, "answer saved");
  await shot("13-answers");
  passed.push("Answer bank: a common question opens the AI coach, its draft lands in the answer, then it's edited and saved");

  // ---------- drafting, copying, the checklist ----------
  await go("/app");
  await wait(`document.querySelectorAll(".opp-row").length === 5`, "five opportunities (three, plus two from posts)");
  await shot("14-list");
  await clickText(".add-row button", "From a video");
  await wait(`!!document.querySelector("dialog[open] #video-url") && !!document.querySelector("dialog[open] #video-text")`, "video sheet with a box for names on screen");
  // Uploading a video: frames are taken in the browser (the recorded hero clip stands in for a TikTok).
  {
    const { root } = await S("DOM.getDocument", { depth: 1 });
    const { nodeId } = await S("DOM.querySelector", { nodeId: root.nodeId, selector: "dialog[open] #video-file" });
    await S("DOM.setFileInputFiles", { nodeId, files: [path.resolve("sparrow/public/videos/hero.mp4")] });
    await wait(`document.querySelectorAll("dialog[open] .video-frames img").length >= 4`, "frames taken from the uploaded video", 300);
    const total = await ev(`[...document.querySelectorAll("dialog[open] .video-frames img")].reduce((n, i) => n + i.src.length, 0)`);
    assert.ok(total < 3_300_000, "frames stay well under publik's 4.5 MB request limit");
  }
  await shot("14c-video-frames");
  await shot("14b-video-sheet");
  await S("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await wait(`!document.querySelector("dialog[open]")`, "video sheet closed");
  await go(`/app/o/${capture.id}`);
  await wait(`document.querySelectorAll(".question").length >= 1`, "questions");
  assert.ok(!(await text()).includes("Email address"), "contact fields are not questions");
  await clickText("button", "Draft");
  await wait(`!!document.querySelector("dialog[open] .consent input")`, "draft sheet");
  await shot("15-draft-sheet");
  await click("dialog[open] .consent input");
  await clickText("dialog[open] button", "Draft");
  await wait(`!document.querySelector("dialog[open]") && document.querySelector(".question__draft")?.value.startsWith("Fixture draft")`, "draft arrives", 150);
  await clickText(".question button", "Copy");
  await clickText(".question button", "Ready");
  await wait(`document.querySelector(".question")?.dataset.ready === "true"`, "marked ready");
  const stepsBefore = await ev(`document.querySelectorAll(".step").length`);
  await type("#new-step", "Ask Ms. Lee for a recommendation");
  await clickText(".step-add button", "Add");
  await wait(`document.querySelectorAll(".step").length === ${stepsBefore + 1}`, "step added");
  await click(".step__check input");
  await wait(`document.querySelector(".step")?.dataset.done === "true"`, "step done");
  await shot("16-opportunity-drafted");
  h.provider.state.chatMode = "402";
  await clickText(".question button", "Redraft");
  await click("dialog[open] .consent input");
  await clickText("dialog[open] button", "Draft");
  const paidNotice = `[...document.querySelectorAll("dialog[open] .notice")].find((n) => n.textContent.includes("Fixture allowance used up"))`;
  await wait(`!!(${paidNotice})`, "402 in the sheet");
  assert.equal(await ev(`(${paidNotice}).querySelectorAll("a").length`), 1, "402 shows exactly one link");
  await shot("16b-draft-402");
  h.provider.state.chatMode = "ok";
  await S("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await wait(`!document.querySelector("dialog[open]")`, "sheet closed with Escape");
  assert.match(await ev(`document.querySelector(".question__draft").value`), /^Fixture draft/, "the draft is kept after a 402");
  passed.push("Drafts from the answer bank, copy, ready, checklist; 402 shows one link and keeps the draft; Escape closes sheets");

  // ---------- Ask Sparrow: open with a publik plan, locked without one ----------
  await go("/app/ask");
  await wait(`!!document.querySelector("#assistant-input")`, "Ask Sparrow with a plan");
  // A pasted list without links: Add all finds, saves and reads each one, showing its progress, until every one opens.
  const idsBefore = new Set((await h.db.query("select id from captures")).map((r) => r.id));
  await type("#assistant-input", "Add these:\n1. Fixture Program 1: for juniors.\n2. Fixture Program 2: free.\n3. Fixture Program 3: online.");
  await ev(`(() => { const c = document.querySelector(".composer .consent input"); if (!c.checked) c.click(); })()`);
  await click('.composer button[type="submit"]');
  await clickText(".suggest .btn", "Add all (3)");
  await wait(`[...document.querySelectorAll(".suggest__item")].filter((i) => i.textContent.includes("Fixture Program")).every((i) => i.querySelector('a[href^="/app/o/"]'))`, "Add all saved every pasted program", 300);
  await shot("18b-ask-add-all");
  // Remove them again, so the later checks see the list they expect.
  for (const { id } of await h.db.query("select id from captures")) if (!idsBefore.has(id)) await h.db.query("delete from captures where id = $1", [id]);
  await ev(`sessionStorage.removeItem("sparrow.chat")`);
  passed.push("Ask Sparrow: Add all saves every opportunity pasted without a link");
  h.provider.setPlan("none");
  await go("/app/answers");
  await go("/app/ask");
  await wait(`!!document.querySelector(".assistant__locked") && !document.querySelector("#assistant-input")`, "Ask Sparrow locked without a plan");
  assert.ok(await ev(`!!document.querySelector('.assistant__locked a[href="/app/settings#ai"]')`), "the locked page offers the own-key path");
  await shot("19-ask-locked");
  h.provider.setPlan("plan");
  passed.push("Ask Sparrow is locked without a publik plan, with a way to get one");

  // ---------- settings ----------
  await go("/app/settings");
  await wait(`!!document.querySelector(".settings__grid")`, "settings");
  await shot("20-settings");
  passed.push("Settings render");

  // ---------- light mode: chosen in Settings, kept after a reload, back to dark blue from the account menu ----------
  assert.equal(await ev(`document.documentElement.dataset.theme`), "sky", "dark blue is the default");
  await clickText("#appearance .segmented button", "Light");
  assert.equal(await ev(`document.documentElement.dataset.theme`), "light", "light mode applies right away");
  assert.equal(await ev(`getComputedStyle(document.body).color`), "rgb(15, 36, 102)", "text turns navy in light mode");
  await shot("20b-settings-light");
  await S("Page.reload");
  await wait(`!!document.querySelector(".settings__grid")`, "settings after reload");
  assert.equal(await ev(`document.documentElement.dataset.theme`), "light", "light mode is remembered after a reload");
  await go("/app");
  await wait(`!!document.querySelector("#main h1")`, "list in light mode");
  await sleep(400);
  await shot("20c-list-light");
  await go(`/app/o/${capture.id}`);
  await wait(`!!document.querySelector(".deadline-card, .question")`, "opportunity in light mode");
  await sleep(400);
  await shot("20d-opportunity-light");
  await click(".avatar-btn");
  await clickText(".menu [role=menuitem]", "Dark blue mode");
  assert.equal(await ev(`document.documentElement.dataset.theme`), "sky", "the account menu switches back to dark blue");
  assert.equal(await ev(`(() => { try { return localStorage.getItem("sparrow.theme"); } catch { return "x"; } })()`), null, "dark blue clears the saved choice");
  // The sun next to the logo switches in one click, on every app page.
  await click(".topbar .theme-toggle");
  assert.equal(await ev(`document.documentElement.dataset.theme`), "light", "the top bar's toggle turns on light mode");
  await shot("20e-topbar-light");
  await click(".topbar .theme-toggle");
  assert.equal(await ev(`document.documentElement.dataset.theme`), "sky", "and back to dark blue");
  passed.push("Light mode: top-bar toggle, Settings and account menu; applied at once and kept after a reload");

  // ---------- Find more, results, activities, recommenders, sharing, calendar ----------
  await click('.tabs a[href="/app/find"]');
  await wait(`document.querySelectorAll(".find-card").length >= 6`, "Find more results");
  assert.match(await ev(`document.querySelector("#main h1").textContent`), /Need more to apply to\?/);
  await shot("23-find-more");
  const firstFind = await ev(`document.querySelector(".find-card__title a").getAttribute("href")`);
  await clickText(".tabs__item, .chip", "Scholarships");
  await wait(`location.search.includes("type=scholarship") && [...document.querySelectorAll(".find-card__kind")].every((e) => e.textContent === "Scholarship")`, "scholarships only");
  await go(firstFind);
  await wait(`!!document.querySelector(".detail-head h1") && !!document.querySelector(".deadline-card")`, "a Find more entry");
  await shot("24-find-entry");
  await clickText("button", "Save to my list");
  await wait(`location.pathname.startsWith("/app/o/")`, "saving opens it in the list");
  await wait(`document.querySelectorAll(".step").length >= 2`, "saved with a checklist");

  await go(`/app/o/${capture.id}`);
  await wait(`!!document.querySelector(".detail-head__actions select")`, "opportunity page");
  // Acceptance rate: off until the student turns lookups on, then looked up and shown (or "Not published").
  await wait(`!!document.querySelector(".rate-card")`, "acceptance rate card");
  await clickText(".rate-card button", "Look up acceptance rates");
  await wait(`/Not published|%/.test(document.querySelector(".rate-card .rate-card__value")?.textContent || "")`, "the acceptance rate was looked up");
  await ev(`document.querySelector(".rate-card").scrollIntoView({ block: "center" })`);
  await shot("24b-acceptance-rate");
  await type(".detail-head__actions select", "submitted");
  await wait(`!!document.querySelector(".outcome")`, "did you hear back");
  await clickText(".outcome .chip", "Got in");
  await wait(`document.querySelector(".detail-head__actions select").value === "accepted"`, "getting in marks it accepted");
  await clickText("button", "Add someone");
  await type(".rec-form input", "Ms. Rivera");
  await clickText(".rec-form ~ .row button, form button[type=submit]", "Save");
  await wait(`!!document.querySelector(".rec") && document.querySelector(".rec").textContent.includes("Ms. Rivera")`, "recommender added");
  assert.ok(await ev(`document.querySelector(".rec a[href^='mailto:']").getAttribute("href").includes("Recommendation")`), "a ready-to-send ask, sent by the student");
  await clickText("button", "Get a link");
  await wait(`!![...document.querySelectorAll("button")].find((b) => b.textContent.includes("Stop sharing"))`, "share link made");
  await shot("25-opportunity-extras");
  await clickText("button", "Add to my activities");
  await wait(`location.pathname === "/app/activities" && document.querySelectorAll(".activity").length === 1`, "added to activities");
  await shot("26-activities");

  await go("/app/settings#reminders");
  await clickText("#reminders button", "Get my calendar link");
  await wait(`!!document.querySelector('#reminders a[href^="https://calendar.google.com/calendar/render?cid=webcal://"]')`, "Google Calendar link");
  assert.match(await ev(`document.querySelector('#reminders a[href^="webcal://"]').getAttribute("href")`), /\/api\/cal\/[0-9a-f]{32}\.[A-Za-z0-9_-]+\.ics$/);
  await shot("27-reminders");
  await go("/app/admin");
  await wait(`document.body.textContent.includes("Admins only")`, "the dashboard is for admins only");
  passed.push("Find more, results, activities, recommenders, sharing and the calendar link");

  // ---------- every route at five widths ----------
  const routes = ["/app", `/app/o/${capture.id}`, "/app/answers", "/app/find", firstFind, "/app/activities", "/app/extension", "/app/settings", "/app/nope"];
  for (const width of [1440, 1024, 768, 390, 320]) {
    await viewport(width);
    for (const r of routes) {
      await go(r);
      await wait(`!!document.querySelector("#main h1") && !document.querySelector(".skeleton")`, `${r} at ${width}`);
      assert.equal(await ev(`document.documentElement.scrollWidth > innerWidth + 1`), false, `${r} overflows at ${width}px`);
    }
    if (width === 390) {
      await go("/app");
      await wait(`document.querySelectorAll(".opp-row").length === 5`);
      await shot("21-list-phone");
      await go(`/app/o/${capture.id}`);
      await wait(`!!document.querySelector(".question")`);
      await shot("22-opportunity-phone");
    }
  }
  await viewport(1440);
  passed.push("All routes at 1440, 1024, 768, 390 and 320 px without horizontal overflow");

  // ---------- reduced motion ----------
  await S("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await S("Page.reload");
  await wait(`!!document.querySelector(".topbar") && !!document.querySelector("#main h1")`, "reload with reduced motion");
  assert.equal(await ev(`getComputedStyle(document.querySelector("#main h1")).opacity`), "1");
  await S("Emulation.setEmulatedMedia", { features: [] });
  passed.push("Reduced motion keeps content visible");

  // ---------- delete account ----------
  await go("/app/settings");
  await clickText("button", "Delete account");
  await wait(`!!document.querySelector("dialog[open] input")`, "confirm text");
  await type("dialog[open] input", "DELETE");
  await clickText("dialog[open] button", "Delete everything");
  await wait(`location.pathname === "/"`, "back to landing after delete", 120);
  const [{ n }] = await h.db.query("select count(*)::int as n from app_users where email = 'student@example.test'");
  assert.equal(n, 0, "account deleted");
  passed.push("Account deletion removes the account and returns to the landing page");

  assert.deepEqual(errors, [], "no uncaught exceptions");
  assert.deepEqual(consoleErrors.filter((e) => !/Failed to load resource/.test(e)), [], "no console errors");
  passed.push("No uncaught browser exceptions or console errors");
  console.log(passed.map((x) => "PASS " + x).join("\n"));
  console.log(`\n${passed.length} browser smoke checks passed.${shots ? ` Screenshots: ${shots}` : ""}`);
} finally {
  clearTimeout(guard);
  ws?.close();
  await h.close().catch(() => {});
  try {
    if (process.platform === "win32") execFileSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    else child.kill();
  } catch {}
}
