// End-to-end test of the Firefox package: installs sparrow-extension-firefox.zip into headless Firefox over
// WebDriver BiDi, connects it through Sparrow's page, double-taps backslash on an opportunity page and checks the capture.
// Needs `npm run build` first and port 4173 free. Run with: npm run test:firefox
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startHarness } from "./support/harness.mjs";

const ZIP = path.resolve(fileURLToPath(new URL("../sparrow/dist/sparrow-extension-firefox.zip", import.meta.url)));
if (!fs.existsSync(ZIP)) throw new Error("Run npm run build first.");
const firefox = [process.env.FIREFOX_PATH, "C:/Program Files/Mozilla Firefox/firefox.exe", "/usr/bin/firefox", "/Applications/Firefox.app/Contents/MacOS/firefox"].find(
  (x) => x && fs.existsSync(x),
);
if (!firefox) {
  console.log("SKIP Firefox isn't installed (set FIREFOX_PATH).");
  process.exit(0);
}

const h = await startHarness({ seedColleges: 0, port: 4173 });
const page = http.createServer((req, res) => {
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  res.end(`<!doctype html><html><head><title>Coastal Science Fellowship</title></head><body><main>
    <h1>Coastal Science Fellowship</h1>
    <p>High school students spend eight weeks studying shoreline ecosystems with a field mentor.</p>
    <p>Applications are due May 1, 2027.</p>
    <form><label for="n">Full name</label><input id="n">
    <label for="q">Why do you want to study the ocean? (250 words)</label><textarea id="q"></textarea></form>
  </main></body></html>`);
});
await new Promise((r) => page.listen(0, "127.0.0.1", r));
const pageUrl = `http://127.0.0.1:${page.address().port}/fellowship`;

const profile = fs.mkdtempSync(path.join(os.tmpdir(), "sparrow-ff-"));
const PORT = 9333;
const child = spawn(firefox, ["--headless", "--no-remote", "--profile", profile, "--remote-debugging-port", String(PORT)], { stdio: "ignore", windowsHide: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const guard = setTimeout(() => {
  console.error("Firefox extension test timed out");
  process.exit(1);
}, 150_000);
let ws;
try {
  const c = await h.client("firefox-e2e@example.test").ready(h.provider);
  await c.patch("/api/profile", { settings: { aiCapture: true } });
  const token = (await c.post("/api/extension/connect", { label: "Firefox" })).body.token;

  for (let i = 0; i < 100 && !ws; i++) {
    await sleep(200);
    try {
      const socket = new WebSocket(`ws://127.0.0.1:${PORT}/session`);
      await new Promise((r, j) => (socket.addEventListener("open", r, { once: true }), socket.addEventListener("error", j, { once: true })));
      ws = socket;
    } catch {}
  }
  assert.ok(ws, "Firefox's WebDriver BiDi is reachable");
  let seq = 0;
  const pending = new Map();
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) pending.get(m.id)(m), pending.delete(m.id);
  });
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, (m) => (m.type === "error" ? reject(new Error(`${method}: ${m.error} ${m.message}`)) : resolve(m.result)));
      ws.send(JSON.stringify({ id, method, params }));
    });
  await send("session.new", { capabilities: {} });
  const installed = await send("webExtension.install", { extensionData: { type: "archivePath", path: ZIP } });
  assert.ok(installed.extension, "the Firefox package installs");

  const { contexts } = await send("browsingContext.getTree", {});
  const context = contexts[0].context;
  const go = (url) => send("browsingContext.navigate", { context, url, wait: "complete" });
  const ev = async (expression) => {
    const r = await send("script.evaluate", { expression, target: { context }, awaitPromise: true });
    return r.result?.value;
  };

  await go(h.origin + "/privacy");
  for (let i = 0; i < 50 && !(await ev("document.documentElement.dataset.sparrowExtension || ''")); i++) await sleep(100);
  assert.equal(await ev("document.documentElement.dataset.sparrowExtension || ''"), JSON.parse(fs.readFileSync(new URL("../extension/manifest.json", import.meta.url), "utf8")).version, "the bridge is present on Sparrow's site");
  const connected = await ev(
    "new Promise((resolve) => { addEventListener('message', (e) => e.data?.source === 'sparrow-extension' && e.data.type === 'connected' && resolve(true)); setTimeout(() => resolve(false), 5000); " +
      "postMessage({ source: 'sparrow-web', type: 'connect', token: " + JSON.stringify(token) + ", apiOrigin: location.origin }, location.origin); })",
  );
  assert.equal(connected, true, "the extension accepted the token from Sparrow's page");

  await go(pageUrl);
  await sleep(600);
  const BACKSLASH = "\\";
  await send("input.performActions", {
    context,
    actions: [{ type: "key", id: "keyboard", actions: [{ type: "keyDown", value: BACKSLASH }, { type: "keyUp", value: BACKSLASH }, { type: "pause", duration: 120 }, { type: "keyDown", value: BACKSLASH }, { type: "keyUp", value: BACKSLASH }] }],
  });
  let row;
  for (let i = 0; i < 80 && row?.ai_status !== "done"; i++) {
    [row] = await h.db.query("select id, source, ai_status from captures where url = $1", [pageUrl]);
    if (row?.ai_status !== "done") await sleep(150);
  }
  assert.ok(row, "the capture reached Sparrow");
  assert.equal(row.source, "extension");
  assert.equal(row.ai_status, "done");
  const questions = (await h.db.query("select prompt from capture_questions where capture_id = $1 order by position", [row.id])).map((q) => q.prompt);
  assert.equal(questions[0], "Why do you want to study the ocean? (250 words)");
  assert.ok(!questions.includes("Full name"));
  assert.equal(await ev("!!document.getElementById('sparrow-capture-root')"), true, "the sparrow appears on the page");
  console.log("PASS Firefox: the add-on installs, connects through Sparrow's page, and a double backslash captures the page with its questions");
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
