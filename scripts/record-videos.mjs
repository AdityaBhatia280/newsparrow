// Records the landing page's videos from Sparrow's own demo (/app?demo=1) and the extension's own capture code on a
// real, public program page (see the hero below), in headless Chrome, and encodes them with ffmpeg-static into
// sparrow/public/videos/*.mp4. The only thing fetched from the web is that one page, as a visitor would load it (its
// optional cookies declined); Sparrow's side runs in the demo, which answers every request in the browser.
// Run after `npm run build`:  node scripts/record-videos.mjs
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ffmpeg from "ffmpeg-static";
import { createServer } from "../server/local.mjs";

const ROOT = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const OUT = path.join(ROOT, "sparrow", "public", "videos");
const W = 1280, H = 800;
const browser = [process.env.CHROME_PATH, "C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe", "/usr/bin/google-chrome"].find((p) => p && fs.existsSync(p));
if (!browser) throw new Error("Chrome unavailable; set CHROME_PATH.");
if (!fs.existsSync(path.join(ROOT, "sparrow", "dist", "app.js"))) throw new Error("Run npm run build first.");
fs.mkdirSync(OUT, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const server = createServer({});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const origin = `http://127.0.0.1:${server.address().port}`;
// The hero: the extension's real capture code (swarm.js and content.js) on a real, public program page, Stanford Summer
// Session's application page (Sparrow isn't affiliated with Stanford; the landing page says so under the video). A
// stand-in for the extension's background answers the save with only what that page says: its essay questions and
// steps, and no deadline (Stanford lists dates on a separate page). Then the video opens that program in Sparrow's demo.
// The page is live, so if Stanford changes it, check SAVED below against it before recording again.
const EXT = path.join(ROOT, "extension");
const PROGRAM_URL = "https://summer.stanford.edu/applying/application-process";
const ESSAY = "300–400 words";
const SAVED = {
  id: "6f1c2a4e-8b3d-4c7a-9e21-5d0b7c3a9f10",
  url: PROGRAM_URL,
  source: "extension",
  title: "Stanford Summer Session: High School Application",
  organization: "Stanford University",
  site: "summer.stanford.edu",
  kind: "program",
  deadline: null,
  quote: null,
  status: "saved",
  summary: "Stanford courses for a summer quarter. High school applicants send transcripts, one essay and, if needed, proof of English proficiency.",
  eligibility: null,
  cost: null,
  location: null,
  requirements: ["High school transcripts and school profile", "One essay (300–400 words)", "English proficiency scores, if needed"],
  steps: [
    ["Register and create your account", false],
    ["Choose residential or commuter", false],
    ["Add parent or guardian information", false],
    ["Upload your transcripts and school profile", false],
    ["Write one 300–400 word essay", false],
    ["Review and submit the application", false],
  ],
  questions: [
    ["Reflect on a time when you questioned or challenged a belief or idea. What prompted your thinking? What was the outcome?", ESSAY],
    ["Discuss an accomplishment, event, or realization that sparked a period of personal growth and a new understanding of yourself or others.", ESSAY],
    ["Describe a topic, idea, or concept you find so engaging that it makes you lose all track of time. Why does it captivate you?", ESSAY],
    ["Share an essay on any topic of your choice that helps us know a little bit more about you.", ESSAY],
  ],
};
const CHROME_STUB = `(() => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  // The overlay is opened here (an extension keeps it closed) only so the recording can point at the card's button.
  const attach = Element.prototype.attachShadow;
  Element.prototype.attachShadow = function (init) {
    return attach.call(this, { ...init, mode: "open" });
  };
  const capture = ${JSON.stringify({ id: SAVED.id, title: SAVED.title, deadline: null, steps: SAVED.steps, questions: SAVED.questions, acceptance: { status: "unknown", lookups: false } })};
  Object.defineProperty(window, "chrome", { configurable: true, value: {
    runtime: {
      getManifest: () => ({ version: "1.3.0" }),
      onMessage: { addListener() {} },
      async sendMessage(m) {
        if (m?.type === "sparrow:capture") return wait(3400).then(() => ({ ok: true, apiOrigin: "https://www.sparrow.college", data: { created: true, ai: { status: "done" }, capture } }));
        return { ok: false };
      },
    },
    storage: { local: { get: async (d) => d }, onChanged: { addListener() {} } },
  } });
})();`;
// The keys being pressed, drawn on the page (a video can't show a keyboard), and a pixel that changes every frame so
// headless Chrome never stops sending frames.
const KEYS = String.raw`(() => {
  const s = document.createElement("style");
  s.textContent = '#rec-keys{position:fixed;left:50%;top:22px;transform:translate(-50%,-10px);opacity:0;transition:opacity .25s,transform .25s;display:flex;gap:10px;align-items:center;padding:10px 16px;border-radius:14px;background:rgba(10,20,40,.86);color:#fff;font:600 14px system-ui,sans-serif;z-index:2147483646;box-shadow:0 10px 30px rgba(0,0,0,.3)} #rec-keys.on{opacity:1;transform:translate(-50%,0)} #rec-keys kbd{display:inline-grid;place-items:center;min-width:34px;height:34px;padding:0 8px;border-radius:8px;background:#fff;color:#0b1d5c;font:700 18px ui-monospace,monospace;box-shadow:0 3px 0 #9fb0d0;transition:transform .08s,box-shadow .08s} #rec-keys kbd.down{transform:translateY(3px);box-shadow:0 0 0 #9fb0d0} #rec-tick{position:fixed;left:0;bottom:0;width:1px;height:1px;z-index:2147483646;background:#fff;animation:rec-tick .2s steps(2) infinite} @keyframes rec-tick{50%{background:#fefefe}}';
  document.head.append(s);
  const k = document.createElement("div");
  k.id = "rec-keys";
  k.innerHTML = "<kbd>\\</kbd><kbd>\\</kbd><span>Save to Sparrow</span>";
  const t = document.createElement("div");
  t.id = "rec-tick";
  document.body.append(k, t);
})()`;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sparrow-rec-"));
const child = spawn(browser, ["--headless=new", `--user-data-dir=${path.join(tmp, "profile")}`, "--remote-debugging-port=0", "--no-first-run", "--hide-scrollbars", "--force-device-scale-factor=1", "about:blank"], { stdio: "ignore", windowsHide: true });

let port;
for (let i = 0; i < 100 && !port; i++) {
  await sleep(100);
  try {
    port = parseInt(fs.readFileSync(path.join(tmp, "profile", "DevToolsActivePort"), "utf8"));
  } catch {}
}
const version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
const ws = new WebSocket(version.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let seq = 0;
const pending = new Map();
const listeners = new Set();
ws.addEventListener("message", (e) => {
  const m = JSON.parse(e.data);
  if (m.id) pending.get(m.id)?.(m), pending.delete(m.id);
  else for (const l of listeners) l(m);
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
const wait = async (expr, tries = 100) => {
  for (let i = 0; i < tries; i++) {
    if (await ev(expr).catch(() => false)) return;
    await sleep(100);
  }
  const screen = await ev("document.body.innerText.slice(0, 900)").catch(() => "");
  throw new Error(`Timed out: ${expr}\n--- screen ---\n${screen}`);
};
await S("Page.enable");
await S("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 1, mobile: false });

// A visible cursor (headless Chrome draws none), the demo banner hidden, and helpers to move, click and type.
const STAGE = String.raw`(() => {
  if (window.__stage) return;
  window.__stage = true;
  const s = document.createElement("style");
  s.textContent = '.demo-bar{display:none!important} #rec-cursor{position:fixed;left:0;top:0;z-index:2147483647;width:22px;height:22px;pointer-events:none;transition:transform .7s cubic-bezier(.3,.7,.2,1);transform:translate(640px,520px)} #rec-cursor svg{width:22px;height:22px;filter:drop-shadow(0 2px 3px rgba(0,0,0,.45))} .rec-ripple{position:fixed;z-index:2147483646;width:34px;height:34px;margin:-17px 0 0 -17px;border-radius:50%;border:2px solid #fff;pointer-events:none;animation:rec-r .5s ease-out forwards} @keyframes rec-r{from{transform:scale(.3);opacity:1}to{transform:scale(1.4);opacity:0}}';
  document.head.append(s);
  const c = document.createElement("div");
  c.id = "rec-cursor";
  c.innerHTML = '<svg viewBox="0 0 24 24"><path d="M4 2l16 10-7 1.5L9.5 21z" fill="#fff" stroke="#0b1d5c" stroke-width="1.5" stroke-linejoin="round"/></svg>';
  document.body.append(c);
})()`;
const stage = () => ev(STAGE);
const pointAt = async (selector, text) => {
  const pos = await ev(`(() => {
    const els = [...document.querySelectorAll(${JSON.stringify(selector)})];
    const el = ${text ? `els.find((e) => e.textContent.includes(${JSON.stringify(text)}))` : "els[0]"};
    if (!el) return null;
    el.scrollIntoView({ block: "nearest", behavior: "smooth" });
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.left + Math.min(r.width / 2, 120)), y: Math.round(r.top + r.height / 2) };
  })()`);
  if (!pos) throw new Error("Not found: " + selector + " " + (text || ""));
  await sleep(250);
  await ev(`document.getElementById("rec-cursor").style.transform = "translate(${pos.x}px, ${pos.y}px)"`);
  await sleep(800);
  return pos;
};
const click = async (selector, text) => {
  const pos = await pointAt(selector, text);
  await ev(`(() => { const r = document.createElement("div"); r.className = "rec-ripple"; r.style.left = "${pos.x}px"; r.style.top = "${pos.y}px"; document.body.append(r); setTimeout(() => r.remove(), 600); })()`);
  await ev(`(() => {
    const els = [...document.querySelectorAll(${JSON.stringify(selector)})];
    const el = ${text ? `els.find((e) => e.textContent.includes(${JSON.stringify(text)}))` : "els[0]"};
    el.focus?.(); el.click();
  })()`);
  await sleep(500);
};
const type = async (selector, value, delay = 55) => {
  for (let i = 1; i <= value.length; i++) {
    await ev(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); e.focus(); const proto = e instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, "value").set.call(e, ${JSON.stringify(value)}.slice(0, ${i})); e.dispatchEvent(new Event("input", { bubbles: true })); })()`);
    await sleep(delay);
  }
};
const scrollTo = async (y, ms = 1200) => {
  await ev(`window.scrollTo({ top: ${y}, behavior: "smooth" })`);
  await sleep(ms);
};
const open = async (pathname) => {
  await S("Page.navigate", { url: origin + pathname });
  await wait(`document.readyState === "complete" && !!document.querySelector("#main h1")`);
  await stage();
  await sleep(700);
};

// The scene being recorded. Frames are timed by when they arrived, minus any stretch cut out of the video, and play
// back at the speed set with pace() when they arrived.
let rec = null;
const clock = () => performance.now() / 1000 - rec.skipped;
const pace = (speed) => (rec.speed = speed);
const shot = async () => {
  const file = path.join(rec.dir, `s${String(rec.frames.length).padStart(5, "0")}.jpg`);
  fs.writeFileSync(file, Buffer.from((await S("Page.captureScreenshot", { format: "jpeg", quality: 92 })).data, "base64"));
  rec.frames.push({ file, t: clock(), speed: rec.speed });
};
// Only the scenes named on the command line (npm run videos -- hero), or all of them.
const ONLY = process.argv.slice(2);
// Leaves out of the video whatever happens in fn (a page loading), and picks up on a still of the screen after it.
const cut = async (fn) => {
  const start = performance.now() / 1000;
  rec.skipping = true;
  await fn();
  rec.skipped += performance.now() / 1000 - start;
  await shot();
  rec.skipping = false;
};

// Screencast frames, each held for as long as it stayed on screen, encoded at a steady 30 fps.
async function record(name, scene) {
  if (ONLY.length && !ONLY.includes(name)) return;
  const dir = fs.mkdtempSync(path.join(tmp, name + "-"));
  rec = { dir, frames: [], skipped: 0, skipping: false, speed: 1 };
  const { frames } = rec;
  const onFrame = (m) => {
    if (m.method !== "Page.screencastFrame" || m.sessionId !== sessionId) return;
    S("Page.screencastFrameAck", { sessionId: m.params.sessionId }).catch(() => {});
    if (rec.skipping) return;
    const file = path.join(dir, `f${String(frames.length).padStart(5, "0")}.jpg`);
    fs.writeFileSync(file, Buffer.from(m.params.data, "base64"));
    // Timed by when each frame arrived: headless Chrome sometimes stops sending frames for a still-changing page, and
    // real time keeps the video as long as the scene.
    frames.push({ file, t: clock(), speed: rec.speed });
  };
  listeners.add(onFrame);
  await S("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: W, maxHeight: H, everyNthFrame: 1 });
  await sleep(300);
  await scene();
  await sleep(600);
  await S("Page.stopScreencast");
  listeners.delete(onFrame);
  if (frames.length < 2) throw new Error("No frames for " + name);
  // The last moment, taken directly, so the video always ends on what the page really shows.
  await shot();
  rec = null;
  const list = frames
    .map((f, i) => `file '${f.file.replace(/\\/g, "/")}'\nduration ${Math.max(0.01, ((frames[i + 1]?.t ?? f.t + 1.2) - f.t) / f.speed).toFixed(3)}`)
    .join("\n");
  const listFile = path.join(dir, "frames.txt");
  fs.writeFileSync(listFile, list + `\nfile '${frames.at(-1).file.replace(/\\/g, "/")}'\n`);
  const out = path.join(OUT, name + ".mp4");
  execFileSync(ffmpeg, ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", listFile, "-vf", `fps=30,scale=${W}:${H}:flags=lanczos,format=yuv420p`, "-c:v", "libx264", "-preset", "slow", "-crf", "26", "-movflags", "+faststart", "-an", out]);
  console.log(`${name}.mp4  ${(fs.statSync(out).size / 1024 / 1024).toFixed(2)} MB  ${frames.length} frames`);
}

try {
  // Start the demo once, so every scene opens on the dashboard with sample opportunities.
  await S("Page.navigate", { url: origin + "/app?demo=1" });
  await wait(`!!document.querySelector(".opp-row")`, 200);

  // The captured program, ready in the demo when the video opens it in Sparrow.
  await S("Page.addScriptToEvaluateOnNewDocument", { source: `window.__sparrowDemoSeed = ${JSON.stringify({ captures: [SAVED] })};` });
  // An extension's scripts aren't bound by a page's Content Security Policy; neither are these stand-ins for them.
  await S("Page.setBypassCSP", { enabled: true });
  await S("Page.navigate", { url: PROGRAM_URL });
  await wait(`document.readyState === "complete" && !!document.querySelector("h1")`, 200);
  await sleep(1500);
  // Decline the site's optional cookies, as a visitor would.
  await ev(`(document.getElementById("CybotCookiebotDialogBodyButtonDecline") || [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Deny"))?.click()`);
  await sleep(900);
  await ev(CHROME_STUB);
  await ev(fs.readFileSync(path.join(EXT, "swarm.js"), "utf8"));
  await ev(fs.readFileSync(path.join(EXT, "content.js"), "utf8"));
  await ev(KEYS);
  await ev("scrollTo(0, 0)");
  await stage();
  await sleep(600);
  const essayTop = () => ev(`(() => { const b = [...document.querySelectorAll("button")].find((x) => x.textContent.trim().startsWith("High school and gap year essay")); return Math.round(b.getBoundingClientRect().top + scrollY); })()`);
  // Pace: getting around plays fast; the capture itself (backslash twice, the swarm, the saved card) and the finished
  // draft play near real time, so they're easy to follow.
  await record("hero", async () => {
    pace(2.2);
    await sleep(1500);
    // Down to the essay, which the student opens.
    await scrollTo((await essayTop()) - 260, 1700);
    await click("button", "High school and gap year essay");
    // A mouse click leaves no focus ring; the recorder's scripted click would.
    await ev(`document.activeElement?.blur()`);
    await sleep(300);
    await scrollTo((await essayTop()) - 70, 1000);
    await ev(`document.getElementById("rec-cursor").style.transform = "translate(1040px, 300px)"`);
    await sleep(700);
    pace(1.5);
    // Backslash twice. Both taps run inside the page, so they land within the extension's 400 ms double-tap window.
    await ev(`document.getElementById("rec-keys").classList.add("on")`);
    await sleep(500);
    await ev(`new Promise((done) => {
      const keys = document.querySelectorAll("#rec-keys kbd");
      const tap = (i, then) => {
        keys[i].classList.add("down");
        dispatchEvent(new KeyboardEvent("keydown", { key: "\\\\", code: "Backslash", bubbles: true }));
        setTimeout(() => {
          dispatchEvent(new KeyboardEvent("keyup", { key: "\\\\", code: "Backslash", bubbles: true }));
          keys[i].classList.remove("down");
          setTimeout(then, 130);
        }, 90);
      };
      tap(0, () => tap(1, done));
    })`);
    await sleep(700);
    await ev(`document.getElementById("rec-keys").classList.remove("on")`);
    // The swarm reads the page while the card saves it.
    await wait(`!!document.getElementById("sparrow-capture-root")`);
    await sleep(5200);
    // "Open in Sparrow" on the card.
    const btn = await ev(`(() => { const r = document.getElementById("sparrow-capture-root").shadowRoot.querySelector(".card a.btn").getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`);
    await ev(`document.getElementById("rec-cursor").style.transform = "translate(${btn.x}px, ${btn.y}px)"`);
    await sleep(900);
    await ev(`(() => { const r = document.createElement("div"); r.className = "rec-ripple"; r.style.left = "${btn.x}px"; r.style.top = "${btn.y}px"; document.body.append(r); })()`);
    await sleep(350);
    // The program in Sparrow: its four essay questions and its checklist, then a draft from the student's own answers.
    // The app loading in between is cut, as if the tab opened at once.
    await cut(async () => {
      await S("Page.navigate", { url: `${origin}/app/o/${SAVED.id}` });
      await wait(`!!document.querySelector(".question")`, 150);
      await stage();
      await ev(`(() => { const c = document.getElementById("rec-cursor"); c.style.transition = "none"; c.style.transform = "translate(${btn.x}px, ${btn.y}px)"; c.offsetWidth; c.style.transition = ""; })()`);
      await sleep(300);
    });
    pace(2.3);
    await sleep(1700);
    await scrollTo((await ev(`document.querySelector(".question").getBoundingClientRect().top + scrollY - 200`)), 1200);
    await sleep(300);
    // The fourth prompt, which the student's "Tell us about yourself" answer fits.
    const Q = 3;
    await pointAt(".question__prompt", "know a little bit more about you");
    await sleep(400);
    await ev(`document.querySelectorAll(".question")[${Q}].scrollIntoView({ block: "center", behavior: "smooth" })`);
    await sleep(700);
    const draftBtn = `[...document.querySelectorAll(".question")[${Q}].querySelectorAll("button")].find((b) => /Draft/.test(b.textContent))`;
    const pos = await ev(`(() => { const r = (${draftBtn}).getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`);
    await ev(`document.getElementById("rec-cursor").style.transform = "translate(${pos.x}px, ${pos.y}px)"`);
    await sleep(800);
    await ev(`(${draftBtn}).click()`);
    await wait(`!!document.querySelector("dialog[open] .consent input")`);
    await sleep(700);
    await click("dialog[open] .consent input");
    await sleep(300);
    await click("dialog[open] button", "Draft it");
    await wait(`!document.querySelector("dialog[open]") && !!document.querySelectorAll(".question")[${Q}].querySelector("textarea")?.value`);
    pace(1.25);
    await sleep(600);
    const text = await ev(`(() => { const r = document.querySelectorAll(".question")[${Q}].querySelector("textarea").getBoundingClientRect(); return { x: Math.round(r.left + 140), y: Math.round(r.top + 40) }; })()`);
    await ev(`document.getElementById("rec-cursor").style.transform = "translate(${text.x}px, ${text.y}px)"`);
    await sleep(1300);
  });

  // The app loads before recording starts, so the video opens on the page, not the loading screen.
  await open("/app");
  await record("capture", async () => {
    await click(".add-row button", "From LinkedIn posts");
    await wait(`!!document.querySelector("dialog[open] #posts-text")`);
    await stage();
    await sleep(700);
    await click("dialog[open] .link-btn", "Use sample posts");
    await sleep(1300);
    await click("dialog[open] button", "Find opportunities");
    await wait(`document.body.innerText.includes("opportunities found")`);
    await sleep(1800);
    await click("dialog[open] button", "Add 3 opportunities");
    await wait(`document.body.innerText.includes("3 opportunities added")`);
    await sleep(1400);
    await click("dialog[open] button", "Done");
    await wait(`!document.querySelector("dialog[open]")`);
    await sleep(600);
    // The three new programs in the list.
    await scrollTo(await ev(`document.querySelector(".opp-list").getBoundingClientRect().top + scrollY - 150`), 1400);
    await pointAt(".opp-row", "Example Ocean Science Camp");
    await sleep(1400);
  });

  // The app loads before recording starts, so the video opens on the page, not the loading screen.
  await open("/app");
  await record("plan", async () => {
    await click(".opp-row a.stretched", "Summer Science Research Program");
    await wait(`!!document.querySelector(".step")`);
    await stage();
    await sleep(500);
    const top = await ev(`document.querySelector(".step").getBoundingClientRect().top + scrollY - 220`);
    await scrollTo(top);
    const steps = await ev(`document.querySelectorAll(".step").length`);
    for (let i = 0; i < Math.min(2, steps); i++) {
      await pointAt(".step");
      await ev(`document.querySelectorAll(".step input[type=checkbox], .step__check input")[${i}]?.click()`);
      await sleep(700);
    }
    await click(".step-add input");
    await type(".step-add input", "Ask Ms. Lee for a recommendation", 45);
    await ev(`(() => { const e = document.querySelector(".step-add input"); e.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); e.form?.requestSubmit?.(); })()`);
    await sleep(1000);
    await scrollTo(0, 900);
    await pointAt(".deadline-card button, .deadline-card a", "Calendar");
    await sleep(700);
    // The program's published acceptance rate, with the sentence it came from.
    await scrollTo(await ev(`document.querySelector(".rate-card").getBoundingClientRect().top + scrollY - 260`), 1200);
    await pointAt(".rate-card .rate-card__value");
    await sleep(1800);
  });

  // The app loads before recording starts, so the video opens on the page, not the loading screen.
  await open("/app/answers");
  await record("answers", async () => {
    await sleep(500);
    await click(".starter");
    await wait(`!!document.querySelector("dialog[open] textarea")`);
    await sleep(500);
    await type(
      "dialog[open] textarea",
      "Last summer I built a small weather station with my robotics club. Seeing real data from something we made got me hooked on engineering.",
      22,
    );
    await sleep(400);
    await click("dialog[open] .btn--primary", "Save");
    await sleep(1400);
  });
} finally {
  child.kill();
  ws.close();
  server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
process.exit(0);
