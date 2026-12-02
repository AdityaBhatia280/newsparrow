// node scripts/store-screenshots.mjs — Chrome Web Store images in release/ (run after npm run build):
// 1280×800 screenshots of the sign-in-free demo, plus the 440×280 small and 1400×560 marquee promo tiles.
// All JPEG, because the store refuses images with transparency.
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "../server/local.mjs";

const ROOT = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const OUT = path.join(ROOT, "release");
fs.mkdirSync(OUT, { recursive: true });
const browser = [process.env.CHROME_PATH, "C:/Program Files/Google/Chrome/Application/chrome.exe", "/usr/bin/google-chrome", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find(
  (x) => x && fs.existsSync(x),
);
if (!browser) throw new Error("Chrome unavailable; set CHROME_PATH.");

const MARK = `<svg viewBox="0 0 64 64" class="mark"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1f6bff"/><stop offset=".6" stop-color="#2b7fff"/><stop offset="1" stop-color="#8fe1ff"/></linearGradient></defs><rect width="64" height="64" rx="18" fill="url(#g)"/><path d="M10 22 31 31 52 13 41 37 24 48 28 35Z" fill="#fff"/><path d="M31 31 41 37 52 13Z" fill="#fff" opacity=".55"/></svg>`;

/** A promo tile: Sparrow's navy panel with the mark, the name, the line and the keys. `s` scales it. */
function tileHtml(width, height, s) {
  const grain =
    "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='220' height='220'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 1.4 -.2'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E";
  return `<style>
    @font-face { font-family: "Inter Tight"; src: url("/fonts/inter-tight-variable.woff2") format("woff2"); font-weight: 100 900; }
    @font-face { font-family: "Plus Jakarta Sans"; src: url("/fonts/plus-jakarta-sans-variable.woff2") format("woff2"); font-weight: 200 800; }
    @font-face { font-family: "Geist Mono"; src: url("/fonts/geist-mono-variable.woff2") format("woff2"); font-weight: 100 900; }
    html, body { margin: 0; }
    .tile { position: relative; width: ${width}px; height: ${height}px; box-sizing: border-box; display: flex; flex-direction: column; justify-content: center;
      padding: 0 ${36 * s}px; overflow: hidden; color: #fff; font-family: "Plus Jakarta Sans", system-ui, sans-serif;
      background: radial-gradient(26% 70% at 22% -10%, rgba(176,160,255,.4), transparent 70%), radial-gradient(45% 55% at 100% 105%, rgba(156,195,238,.55), transparent 70%),
        linear-gradient(180deg, #08205f 0%, #0d32a0 45%, #1f57d8 100%); }
    .tile::after { content: ""; position: absolute; inset: 0; opacity: .22; mix-blend-mode: overlay; background-image: url("${grain}"); }
    .brand { display: flex; align-items: center; gap: ${10 * s}px; font: 700 ${17 * s}px "Plus Jakarta Sans"; letter-spacing: -.01em; }
    .mark { width: ${26 * s}px; height: ${26 * s}px; }
    h1 { margin: ${12 * s}px 0 0; font: 800 ${38 * s}px/1 "Inter Tight", sans-serif; letter-spacing: -.045em; text-shadow: 0 0 ${22 * s}px rgba(255,255,255,.3); }
    .hl { display: inline-block; margin-top: ${6 * s}px; padding: 0 ${8 * s}px ${4 * s}px; background: #fff; color: #1f45b8; text-shadow: none; }
    .keys { margin-top: ${16 * s}px; display: flex; align-items: center; gap: ${7 * s}px; font-size: ${13 * s}px; color: rgba(232,240,255,.88); }
    .keys span { font: 600 ${14 * s}px "Geist Mono", monospace; padding: ${3 * s}px ${9 * s}px; border-radius: ${7 * s}px; background: #fff; color: #1a3aa3; border-bottom: ${3 * s}px solid #b9ccf5; }
    .flight { position: absolute; right: 0; top: 0; width: ${230 * s}px; height: 100%; }
  </style>
  <div class="tile">
    <svg class="flight" viewBox="0 0 230 280" preserveAspectRatio="xMaxYMid meet" aria-hidden="true">
      <path d="M-20 260 C 80 250 150 210 175 150 S 190 80 172 70" fill="none" stroke="rgba(255,255,255,.75)" stroke-width="3.2" stroke-linecap="round" stroke-dasharray="0 12"/>
      <g transform="translate(150 22) scale(1.25)" style="filter: drop-shadow(0 0 10px rgba(255,255,255,.7))"><path d="M10 22 31 31 52 13 41 37 24 48 28 35Z" fill="#fff"/><path d="M31 31 41 37 52 13Z" fill="#fff" opacity=".6"/></g>
    </svg>
    <div class="brand">${MARK}Sparrow</div>
    <h1>Find it once.<br><span class="hl">Sparrow keeps it.</span></h1>
    <div class="keys"><span>\\</span><span>\\</span> double-tap to save any opportunity</div>
  </div>`;
}

const server = createServer({ db: null });
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const origin = `http://127.0.0.1:${server.address().port}`;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "sparrow-shots-"));
const child = spawn(browser, ["--headless=new", `--user-data-dir=${profile}`, "--remote-debugging-port=0", "--hide-scrollbars", "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  let port;
  for (let i = 0; i < 100 && !port; i++) {
    await sleep(100);
    try {
      port = parseInt(fs.readFileSync(path.join(profile, "DevToolsActivePort"), "utf8"));
    } catch {}
  }
  const v = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  const ws = new WebSocket(v.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r, { once: true }));
  let seq = 0;
  const pending = new Map();
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    if (m.id) pending.get(m.id)?.(m.result), pending.delete(m.id);
  });
  const send = (method, params = {}, sessionId) => new Promise((r) => (pending.set(++seq, r), ws.send(JSON.stringify({ id: seq, method, params, sessionId }))));
  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  const S = (m, p) => send(m, p, sessionId);
  const ev = async (expression) => (await S("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result?.value;
  const until = async (expr) => {
    for (let i = 0; i < 100 && !(await ev(expr)); i++) await sleep(100);
  };
  const shot = async (name) => {
    await sleep(700);
    const { data } = await S("Page.captureScreenshot", { format: "jpeg", quality: 92 });
    fs.writeFileSync(path.join(OUT, name), Buffer.from(data, "base64"));
    console.log("wrote release/" + name);
  };
  const size = (width, height) => S("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });

  // Screenshots: the landing page, then the demo.
  await size(1280, 800);
  await S("Page.navigate", { url: origin + "/" });
  await until(`!!document.querySelector("#hero-title")`);
  await sleep(2600); // the hero's entrance and the sparrow's flight
  await shot("store-0-landing.jpg");
  await S("Page.navigate", { url: origin + "/app?demo=1" });
  await until(`document.querySelectorAll(".opp-row").length > 0`);
  await ev(`document.querySelector(".demo-bar")?.remove()`);
  await shot("store-1-opportunities.jpg");
  await ev(`document.querySelector(".opp-row a").click()`);
  await until(`document.querySelectorAll(".question").length > 0`);
  await ev(`document.querySelector(".demo-bar")?.remove()`);
  await shot("store-2-opportunity.jpg");
  await ev(`history.pushState(null, "", "/app/answers"); dispatchEvent(new PopStateEvent("popstate"))`);
  await until(`document.querySelectorAll(".answer").length > 0`);
  await ev(`document.querySelector(".demo-bar")?.remove()`);
  await shot("store-3-answers.jpg");
  // Light mode, on an opportunity.
  await ev(`history.pushState(null, "", "/app"); dispatchEvent(new PopStateEvent("popstate"))`);
  await until(`document.querySelectorAll(".opp-row").length > 0`);
  await ev(`document.querySelector(".topbar .theme-toggle").click()`);
  await ev(`document.querySelector(".opp-row a").click()`);
  await until(`document.querySelectorAll(".question").length > 0`);
  await ev(`document.querySelector(".demo-bar")?.remove()`);
  await shot("store-4-light-mode.jpg");

  // Promo tiles, drawn on a Sparrow page so the self-hosted fonts load.
  for (const [w, h, scale, name] of [[440, 280, 1, "store-promo-small-440x280.jpg"], [1400, 560, 1.9, "store-promo-marquee-1400x560.jpg"]]) {
    await size(w, h);
    await S("Page.navigate", { url: origin + "/privacy" });
    await sleep(500);
    await ev(`document.documentElement.innerHTML = ${JSON.stringify(tileHtml(w, h, scale))}; document.fonts.ready.then(() => true)`);
    await shot(name);
  }
  ws.close();
} finally {
  server.close();
  try {
    if (process.platform === "win32") execFileSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    else child.kill();
  } catch {}
}
