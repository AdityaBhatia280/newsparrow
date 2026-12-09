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

const h = await startHarness({ port: 4173 });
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
      <label for="st">State</label><select id="st"><option value="">Choose one</option><option value="CA">California</option><option value="TX">Texas</option></select>
      <label for="g">Current grade</label><select id="g"><option value="">Choose one</option><option>10th grade</option><option>11th grade</option></select>
      <label for="pe">Parent or guardian email</label><input id="pe" type="email">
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
  await c.patch("/api/profile", { settings: { aiCapture: true, rateLookups: true } });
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
    // The extension's own world on the page (its content scripts), for checks the page itself can't see.
    if (m.method === "Runtime.executionContextCreated" && m.params.context.auxData?.type === "isolated") isolated.push({ ...m.params.context, sessionId: m.sessionId });
  });
  const isolated = [];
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

  // On an opportunity page: two taps of backslash (the default shortcut).
  await S("Page.navigate", { url: pageUrl });
  for (let i = 0; i < 50 && (await ev("document.readyState")) !== "complete"; i++) await sleep(100);
  await sleep(500);
  // CDP modifiers: 2 = Ctrl, 8 = Shift.
  const key = (type, name, code, vk, modifiers = 0) => S("Input.dispatchKeyEvent", { type, key: name, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers });
  const backslash = async () => {
    await key("keyDown", "\\", "Backslash", 220);
    await key("keyUp", "\\", "Backslash", 220);
  };
  await backslash();
  await sleep(120);
  await backslash();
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
  // With lookups on, the card then asks for the program's acceptance rate (this fixture page publishes none).
  let rated;
  for (let i = 0; i < 80 && !rated?.rate; i++) {
    [rated] = await h.db.query("select rate from captures where id = $1", [row.id]);
    if (!rated?.rate) await sleep(150);
  }
  assert.equal(rated?.rate?.status, "not_published", "the extension looked up the acceptance rate after saving");
  const sent = h.provider.calls.filter((x) => x.type === "chat" && x.system.includes("a high school student saved")).at(-1);
  assert.match(sent.user.pageText, /Applications are due April 2, 2027/, "the page's own text was read");

  // A single backslash, two far apart, Ctrl+\, and two backslashes typed into a text field don't capture.
  const before = (await h.db.query("select count(*)::int as n from captures")).at(0).n;
  await backslash();
  await sleep(700);
  await backslash();
  await key("keyDown", "Control", "ControlLeft", 17, 2);
  await key("keyDown", "\\", "Backslash", 220, 2);
  await key("keyUp", "\\", "Backslash", 220, 2);
  await key("keyUp", "Control", "ControlLeft", 17, 0);
  await ev("(() => { const i = document.createElement('input'); i.id = 'typing-test'; document.body.append(i); i.focus(); })()");
  await backslash();
  await sleep(100);
  await backslash();
  await sleep(1500);
  assert.equal((await h.db.query("select count(*)::int as n from captures")).at(0).n, before, "no capture for a lone or slow backslash, Ctrl+backslash, or backslashes typed in a field");

  // ---------- the application helper ----------
  // Opened by the student (here, the toolbar's message); it lists the page's questions, gets drafts, and Insert puts the
  // chosen text into that one box the way typing does. It never submits.
  await ev("document.getElementById('q1').addEventListener('input', () => (window.__typed = (window.__typed || 0) + 1))");
  await c.post("/api/answers", { category: "activity", title: "Robotics", body: "I captain my school's robotics team." });
  // Opened the way the toolbar menu and Alt+Shift+A do (their message lands on this same function).
  const world = isolated.filter((x) => x.sessionId === sessionId).at(-1);
  assert.ok(world, "the extension's content-script world is on the page");
  await S("Runtime.evaluate", { expression: "window.__sparrowOpenHelper()", contextId: world.id });
  for (let i = 0; i < 30 && !(await ev("!!document.getElementById('sparrow-helper-root')")); i++) await sleep(100);
  assert.equal(await ev("!!document.getElementById('sparrow-helper-root')"), true, "the helper panel opens");
  const inWorld = async (expression) => (await S("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, contextId: world.id })).result?.value;
  const assisted = await inWorld(`chrome.runtime.sendMessage({ type: "sparrow:assist", payload: { url: location.href, title: document.title, pageText: document.body.innerText, questions: [{ index: 0, prompt: "What problem does your invention solve? (200 words)", limit: "200 words" }], focus: 0, messages: [{ role: "user", content: "Help me answer question 1." }] } })`);
  assert.equal(assisted?.ok, true, JSON.stringify(assisted));
  assert.match(assisted.data.drafts[0].text, /^Fixture answer for/);
  const bank = await inWorld(`chrome.runtime.sendMessage({ type: "sparrow:answers" })`);
  assert.equal(bank?.data?.items?.[0]?.title, "Robotics", "the helper reads the saved answers");
  assert.equal(await inWorld(`window.__sparrowHelper.insertInto(document.getElementById("q1"), ${JSON.stringify("My invention filters river water.")})`), true);
  assert.equal(await ev("document.getElementById('q1').value"), "My invention filters river water.", "Insert puts the text in that box");
  if (process.env.SPARROW_SHOTS) {
    await S("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
    await sleep(600);
    fs.writeFileSync(path.join(process.env.SPARROW_SHOTS, "ext-helper.png"), Buffer.from((await S("Page.captureScreenshot", { format: "png" })).data, "base64"));
  }
  assert.ok((await ev("window.__typed")) >= 1, "the page sees it as typing");
  assert.equal(await ev("location.href"), pageUrl, "nothing was submitted");

  // "Fill this page for review": fills only the empty boxes (profile basics, then AI drafts), marks them, and stops.
  await c.patch("/api/profile", { firstName: "Maya", grade: 11, region: "TX" });
  const report = await inWorld("window.__sparrowHelper.fill(true)");
  assert.ok(Array.isArray(report), JSON.stringify(report));
  assert.equal(await ev("document.getElementById('n').value"), "Maya", "first name from the profile");
  assert.equal(await ev("document.getElementById('e').value"), "extension-e2e@example.test", "the student's own email");
  assert.equal(await ev("document.getElementById('st').value"), "TX", "the state dropdown");
  assert.equal(await ev("document.getElementById('g').value"), "11th grade", "the grade dropdown");
  assert.equal(await ev("document.getElementById('pe').value"), "", "a parent's email is never filled");
  assert.equal(await ev("document.getElementById('q1').value"), "My invention filters river water.", "what the student already wrote is kept");
  assert.match(await ev("document.querySelector('textarea[maxlength]').value"), /^Fixture answer for: Tell us about your team/, "the empty question gets an AI draft");
  assert.equal(await ev("document.querySelector('textarea[maxlength]').style.outlineStyle"), "dashed", "filled boxes are marked for review");
  assert.ok(report.some((x) => x.status === "kept" && /invention/.test(x.prompt)), "the report says what it kept");
  if (process.env.SPARROW_SHOTS) {
    await sleep(600);
    fs.writeFileSync(path.join(process.env.SPARROW_SHOTS, "ext-fill.png"), Buffer.from((await S("Page.captureScreenshot", { format: "png" })).data, "base64"));
  }
  assert.equal(await ev("location.href"), pageUrl, "and still nothing was submitted");

  console.log("PASS The application helper opens on request, drafts from the page's questions, reads saved answers, and Insert fills one box without submitting");
  console.log("PASS Fill this page for review fills only empty boxes (profile basics and AI drafts), skips a parent's email, marks what it filled, and never submits");
  console.log("PASS The real extension loads, announces itself on Sparrow's site, and a double backslash captures the page with its questions");
  console.log("PASS Contact fields are skipped; a slow or single backslash, Ctrl+backslash and typing in a field don't trigger a capture");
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
