// Records the landing page's videos from Sparrow's own demo (/app?demo=1) and the extension's own capture code on a
// made-up program page (scripts/videos/example-program.html), in headless Chrome, and encodes them with
// ffmpeg-static into sparrow/public/videos/*.mp4. Nothing leaves this computer: the demo answers every request in the
// browser. Run after `npm run build`:  node scripts/record-videos.mjs
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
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
// The hero: the extension's real capture code (swarm.js and content.js) on a made-up program page. A stand-in for the
// extension's background answers the save and the acceptance-rate lookup with what that page itself says.
const EXT = path.join(ROOT, "extension");
const CHROME_STUB = String.raw`(() => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const capture = { id: "6f1c2a4e-8b3d-4c7a-9e21-5d0b7c3a9f10", title: "Example Summer Research Program in Marine Biology", deadline: "2027-02-20", steps: [1, 2, 3, 4], questions: [1, 2], acceptance: { status: "unknown", lookups: true } };
  Object.defineProperty(window, "chrome", { configurable: true, value: {
    runtime: {
      getManifest: () => ({ version: "1.3.0" }),
      onMessage: { addListener() {} },
      async sendMessage(m) {
        if (m?.type === "sparrow:capture") return wait(3400).then(() => ({ ok: true, apiOrigin: "https://www.sparrow.college", data: { created: true, ai: { status: "done" }, capture } }));
        // "Last summer we selected 36 students from 1,140 applicants."
        if (m?.type === "sparrow:rate") return wait(2600).then(() => ({ ok: true, data: { acceptance: { status: "found", percent: 3.2, text: "About 3%" } } }));
        return { ok: false };
      },
    },
    storage: { local: { get: async (d) => d }, onChanged: { addListener() {} } },
  } });
})();`;
const pageHtml = fs
  .readFileSync(path.join(ROOT, "scripts", "videos", "example-program.html"), "utf8")
  .replace("</body>", () => `<script>${CHROME_STUB}</script><script>${fs.readFileSync(path.join(EXT, "swarm.js"), "utf8")}</script><script>${fs.readFileSync(path.join(EXT, "content.js"), "utf8")}</script></body>`);
const pageServer = http.createServer((_, res) => (res.writeHead(200, { "content-type": "text/html; charset=utf-8" }), res.end(pageHtml)));
await new Promise((r) => pageServer.listen(0, "127.0.0.1", r));
const pageOrigin = `http://127.0.0.1:${pageServer.address().port}`;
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

// Screencast frames, each held for as long as it stayed on screen, encoded at a steady 30 fps.
async function record(name, scene) {
  const dir = fs.mkdtempSync(path.join(tmp, name + "-"));
  const frames = [];
  const onFrame = (m) => {
    if (m.method !== "Page.screencastFrame" || m.sessionId !== sessionId) return;
    const file = path.join(dir, `f${String(frames.length).padStart(5, "0")}.jpg`);
    fs.writeFileSync(file, Buffer.from(m.params.data, "base64"));
    // Timed by when each frame arrived: headless Chrome sometimes stops sending frames for a still-changing page, and
    // real time keeps the video as long as the scene.
    frames.push({ file, t: performance.now() / 1000 });
    S("Page.screencastFrameAck", { sessionId: m.params.sessionId }).catch(() => {});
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
  const last = path.join(dir, "last.jpg");
  fs.writeFileSync(last, Buffer.from((await S("Page.captureScreenshot", { format: "jpeg", quality: 92 })).data, "base64"));
  frames.push({ file: last, t: performance.now() / 1000 });
  const list = frames
    .map((f, i) => `file '${f.file.replace(/\\/g, "/")}'\nduration ${Math.max(0.01, (frames[i + 1]?.t ?? f.t + 1.2) - f.t).toFixed(3)}`)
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

  await S("Page.navigate", { url: pageOrigin + "/" });
  await wait(`document.readyState === "complete" && !!window.__sparrowSwarm && !!window.__sparrowCapture`);
  await record("hero", async () => {
    await sleep(1300);
    // Backslash twice, the way a student presses it (the keys are drawn on the page, since a video can't show a keyboard).
    await ev(`document.getElementById("keys").classList.add("on")`);
    await sleep(500);
    // Both taps run inside the page, so they land within the extension's 400 ms double-tap window.
    await ev(`new Promise((done) => {
      const keys = document.querySelectorAll("#keys kbd");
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
    await ev(`document.getElementById("keys").classList.remove("on")`);
    // The swarm reads the page while the card saves it; then the deadline, steps and questions, then the rate.
    await wait(`!!document.getElementById("sparrow-capture-root")`);
    await sleep(9200);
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
  pageServer.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
process.exit(0);
