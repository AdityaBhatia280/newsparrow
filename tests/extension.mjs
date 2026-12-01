// End-to-end test of the real Chrome extension: loads extension/ into headless Chrome, presses Ctrl + Shift on an
// opportunity page, and checks the capture arrives in Sparrow (in-process PGlite, fake sign-in, fake publik).
// Needs port 4173 free (the extension only talks to Sparrow's own addresses). Run with: npm run test:extension
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startHarness } from "./support/harness.mjs";

const EXT = path.resolve(fileURLToPath(new URL("../extension/", import.meta.url)));
const browser = [process.env.CHROME_PATH, "C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "/usr/bin/google-chrome", "/usr/bin/chromium"].find(
  (x) => x && fs.existsSync(x),
);
if (!browser) throw new Error("Chrome/Edge unavailable; set CHROME_PATH.");

const h = await startHarness({ seedColleges: 0, port: 4173 });
// An opportunity page on another site, with an application form.
const page = http.createServer((req, res) => {
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  res.end(`<!doctype html><html><head><title>Young Inventors Challenge</title></head><body>
    <main><h1>Young Inventors Challenge</h1>
    <p>A national challenge for high school inventors. Teams of one to three students build a prototype that solves a local problem.</p>
    <p>Applications are due April 2, 2027.</p>
    <form>
      <label for="n">First name</label><input id="n" autocomplete="given-name">
      <label for="e">Email address</label><input id="e" type="email">
      <label for="q1">What problem does your invention solve? (200 words)</label><textarea id="q1"></textarea>
      <div><p>Tell us about your team.</p><textarea maxlength="1500"></textarea></div>
    </form></main></body></html>`);
});
await new Promise((r) => page.listen(0, "127.0.0.1", r));
const pageUrl = `http://127.0.0.1:${page.address().port}/challenge`;

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sparrow-ext-"));
const child = spawn(
  browser,
  [
    "--headless=new",
    `--user-data-dir=${path.join(tmp, "profile")}`,
    "--remote-debugging-port=0",
    "--no-first-run",
    "--no-default-browser-check",
    "--enable-unsafe-extension-debugging",
    "about:blank",
  ],
  { stdio: "ignore", windowsHide: true },
);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const guard = setTimeout(() => {
  console.error("Extension test timed out");
  child.kill();
  process.exit(1);
}, 120_000);
let ws;
try {
  // Sign in, pass the publik gate, turn AI reading on, and connect a browser.
  const c = await h.client("extension-e2e@example.test").ready(h.provider);
  await c.patch("/api/profile", { settings: { aiCapture: true } });
  const token = (await c.post("/api/extension/connect", { label: "E2E Chrome" })).body.token;
  assert.match(token, /^spx_/);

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
  await new Promise((r, j) => (ws.addEventListener("open", r, { once: true }), ws.addEventListener("error", j, { once: true })));
  let seq = 0;
  const pending = new Map();
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    if (m.id) pending.get(m.id)?.(m), pending.delete(m.id);
  });
  const send = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, (m) => (m.error ? reject(new Error(method + ": " + m.error.message)) : resolve(m.result)));
      ws.send(JSON.stringify({ id, method, params, sessionId }));
    });

  // Find the extension's worker; load it over CDP if the command-line switch is disabled in this Chrome.
  const worker = async () => (await send("Target.getTargets")).targetInfos.find((t) => t.type === "service_worker" && t.url.endsWith("/background.js"));
  let sw;
  {
    await send("Extensions.loadUnpacked", { path: EXT });
    for (let i = 0; i < 30 && !sw; i++) {
      sw = await worker();
      if (!sw) await sleep(200);
    }
  }
  assert.ok(sw, "the extension loaded");
  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  const S = (m, p) => send(m, p, sessionId);
  const ev = async (expression) => (await S("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result?.value;
  await S("Page.enable");
  await S("Runtime.enable");

  // On Sparrow's own site, the extension announces itself for "Connect this browser".
  await S("Page.navigate", { url: h.origin + "/privacy" });
  for (let i = 0; i < 50 && !(await ev("document.documentElement.dataset.sparrowExtension")); i++) await sleep(100);
  assert.equal(await ev("document.documentElement.dataset.sparrowExtension"), JSON.parse(fs.readFileSync(new URL("../extension/manifest.json", import.meta.url), "utf8")).version, "the bridge is present on Sparrow's site");

  // Connect exactly as the website's button does: the page posts the token, the extension confirms.
  const connected = await ev(
    "new Promise((resolve) => { addEventListener('message', (e) => e.data?.source === 'sparrow-extension' && e.data.type === 'connected' && resolve(true)); setTimeout(() => resolve(false), 4000); " +
      "postMessage({ source: 'sparrow-web', type: 'connect', token: " + JSON.stringify(token) + ", apiOrigin: location.origin }, location.origin); })",
  );
  assert.equal(connected, true, "the extension accepted the token from Sparrow's page");

  // On an opportunity page: Ctrl + Shift together (the default shortcut).
  await S("Page.navigate", { url: pageUrl });
  for (let i = 0; i < 50 && (await ev("document.readyState")) !== "complete"; i++) await sleep(100);
  await sleep(500);
  // CDP modifiers: 2 = Ctrl, 8 = Shift.
  const key = (type, name, code, vk, modifiers) => S("Input.dispatchKeyEvent", { type, key: name, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers });
  const ctrlShift = async (between = async () => {}) => {
    await key("keyDown", "Control", "ControlLeft", 17, 2);
    await key("keyDown", "Shift", "ShiftLeft", 16, 10);
    await between();
    await key("keyUp", "Shift", "ShiftLeft", 16, 2);
    await key("keyUp", "Control", "ControlLeft", 17, 0);
  };
  await ctrlShift();
  for (let i = 0; i < 50 && !(await ev("!!document.getElementById('sparrow-capture-root')")); i++) await sleep(100);
  assert.equal(await ev("!!document.getElementById('sparrow-capture-root')"), true, "the sparrow appears on the page");

  let row;
  // The page is saved first; AI fills in the details right after.
  for (let i = 0; i < 80 && row?.ai_status !== "done"; i++) {
    [row] = await h.db.query("select id, title, url, source, deadline::text as deadline, ai_status from captures where url = $1", [pageUrl]);
    if (row?.ai_status !== "done") await sleep(150);
  }
  assert.ok(row, "the capture reached Sparrow");
  assert.equal(row.source, "extension");
  assert.equal(row.ai_status, "done");
  const questions = (await h.db.query("select prompt, limit_text from capture_questions where capture_id = $1 order by position", [row.id])).map((q) => [q.prompt, q.limit_text]);
  assert.deepEqual(questions.slice(0, 2), [
    ["What problem does your invention solve? (200 words)", "200 words"],
    ["Tell us about your team.", "1500 characters"],
  ]);
  assert.ok(!questions.some(([p]) => /First name|Email/.test(p)), "contact fields are never questions");
  const sent = h.provider.calls.filter((x) => x.type === "chat").at(-1);
  assert.match(sent.user.pageText, /Applications are due April 2, 2027/, "the page's own text was read");

  // Shortcuts like Ctrl+Shift+T or Ctrl+C don't capture, and neither does Ctrl or Shift alone.
  const before = (await h.db.query("select count(*)::int as n from captures")).at(0).n;
  await ctrlShift(async () => {
    await key("keyDown", "T", "KeyT", 84, 10);
    await key("keyUp", "T", "KeyT", 84, 10);
  });
  await key("keyDown", "Control", "ControlLeft", 17, 2);
  await key("keyDown", "c", "KeyC", 67, 2);
  await key("keyUp", "c", "KeyC", 67, 2);
  await key("keyUp", "Control", "ControlLeft", 17, 0);
  await key("keyDown", "Shift", "ShiftLeft", 16, 8);
  await key("keyUp", "Shift", "ShiftLeft", 16, 0);
  await sleep(1500);
  assert.equal((await h.db.query("select count(*)::int as n from captures")).at(0).n, before, "no capture for Ctrl+Shift+T, Ctrl+C or a lone key");

  console.log("PASS The real extension loads, announces itself on Sparrow's site, and Ctrl + Shift captures the page with its questions");
  console.log("PASS Contact fields are skipped; shortcuts like Ctrl+Shift+T and Ctrl+C don't trigger a capture");
} finally {
  clearTimeout(guard);
  ws?.close();
  await h.close().catch(() => {});
  await new Promise((r) => page.close(r));
  try {
    if (process.platform === "win32") execFileSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    else child.kill();
  } catch {}
}
