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
  return `<style>
    html, body { margin: 0; }
    .tile { width: ${width}px; height: ${height}px; box-sizing: border-box; display: flex; align-items: center; gap: ${22 * s}px;
      padding: 0 ${34 * s}px; overflow: hidden; color: #fff; font-family: Geist, system-ui, sans-serif;
      background: radial-gradient(60% 90% at 20% 110%, rgba(91, 140, 255, 0.55), transparent 70%),
        radial-gradient(50% 80% at 90% 100%, rgba(56, 189, 248, 0.35), transparent 70%), linear-gradient(160deg, #0a1433, #0f1d4a 55%, #142a66); }
    .mark { width: ${72 * s}px; height: ${72 * s}px; flex: none; }
    .name { font-size: ${40 * s}px; font-weight: 600; letter-spacing: -0.04em; line-height: 1; }
    .line { margin-top: ${10 * s}px; font-size: ${17 * s}px; line-height: 1.25; color: rgba(242, 240, 234, 0.85); }
    .keys { margin-top: ${14 * s}px; display: flex; gap: ${8 * s}px; }
    .keys span { font: 600 ${13 * s}px "Geist Mono", monospace; padding: ${4 * s}px ${9 * s}px; border-radius: ${7 * s}px;
      background: #fff; color: #13214d; border-bottom: ${3 * s}px solid #cbd5f5; }
  </style>
  <div class="tile">${MARK}<div><div class="name">Sparrow</div><div class="line">Save any opportunity<br>in one keystroke</div>
  <div class="keys"><span>Ctrl</span><span>Ctrl</span></div></div></div>`;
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

  // Screenshots of the demo.
  await size(1280, 800);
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

  // Promo tiles, drawn on a Sparrow page so the self-hosted fonts load.
  for (const [w, h, scale, name] of [[440, 280, 1, "store-promo-small-440x280.jpg"], [1400, 560, 2.3, "store-promo-marquee-1400x560.jpg"]]) {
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
