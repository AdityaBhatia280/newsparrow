// The toolbar popup: connection status, "Save this page", and the keyboard shortcut.
const view = document.getElementById("view");
const send = (message) => chrome.runtime.sendMessage(message);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const mac = /Mac/.test(navigator.platform);
const ctrl = mac ? "Control" : "Ctrl";
const NAMES = { Control: ctrl, Shift: "Shift", Alt: mac ? "Option" : "Alt", Meta: mac ? "Command" : "Windows key" };
const KEYS = [
  ["Backslash", "Double-tap \\ (backslash)"],
  ["Control+Shift", `${ctrl} + Shift together`],
  ...["Control", "Shift", "Alt", "Meta"].map((k) => [k, `Double-tap ${NAMES[k]}`]),
];
/** The shortcut in a sentence, as HTML. */
const howTo = (k) =>
  !k || k === "Backslash"
    ? `double-tap <kbd>\\</kbd>`
    : k === "Control+Shift"
      ? `press <kbd>${ctrl}</kbd> + <kbd>Shift</kbd>`
      : `double-tap <kbd>${esc(NAMES[k] || ctrl)}</kbd>`;

async function render() {
  const s = await send({ type: "sparrow:status" }).catch(() => null);
  if (!s) {
    view.innerHTML = `<p class="warn">Sparrow didn't respond. Try reopening this menu.</p>`;
    return;
  }
  if (!s.connected) {
    view.innerHTML = `
      <p>Connect this browser to your Sparrow account to start saving opportunities.</p>
      <a class="btn" href="${esc(s.apiOrigin)}/app/extension" target="_blank" rel="noopener">Connect Sparrow</a>
      <p class="muted">Then ${howTo(s.tapKey)} on any opportunity page.</p>`;
    return;
  }
  const name = s.me?.name ? `, ${esc(s.me.name)}` : "";
  view.innerHTML = `
    ${s.publik === "sign_in" ? `<p class="warn">Finish signing in with publik in Sparrow before saving. <a href="${esc(s.apiOrigin)}/app" target="_blank" rel="noopener">Open Sparrow</a></p>` : ""}
    <p>Hi${name}. Save this page with its deadline and questions.</p>
    <button class="btn" id="save" type="button">Save this page</button>
    <button class="btn btn--soft" id="helper" type="button">Help me apply on this page</button>
    <p class="muted">Lists the page's questions with your saved answers and AI drafts, and can fill the empty boxes for you to review. Sparrow never submits. Or press <kbd>Alt</kbd> <kbd>Shift</kbd> <kbd>A</kbd>.</p>
    <div class="card">
      <label class="switch"><span>Keyboard shortcut</span><input id="double" type="checkbox" ${s.doubleTap !== false ? "checked" : ""} /></label>
      <label class="switch"><span>Shortcut</span>
        <select id="key">${KEYS.map(([id, label]) => `<option value="${id}" ${id === (s.tapKey || "Backslash") ? "selected" : ""}>${esc(label)}</option>`).join("")}</select>
      </label>
      <span class="muted">Or press <kbd>Alt</kbd> <kbd>Shift</kbd> <kbd>S</kbd>. <a href="#" id="shortcuts">Change shortcut</a></span>
      <label class="switch"><span>Capture animation</span><input id="swarm" type="checkbox" ${s.swarm !== false ? "checked" : ""} /></label>
    </div>
    ${s.me && s.me.aiCapture && !s.me.rateLookups ? `<p class="muted">See acceptance rates when you save. <a href="${esc(s.apiOrigin)}/app/settings#ai" target="_blank" rel="noopener">Turn on lookups</a></p>` : ""}
    ${s.me && !s.me.aiCapture ? `<p class="muted">AI reading is off, so pages are saved without details. <a href="${esc(s.apiOrigin)}/app/settings#ai" target="_blank" rel="noopener">Turn it on</a></p>` : ""}
    <div class="links">
      <a href="${esc(s.apiOrigin)}/app" target="_blank" rel="noopener">Open Sparrow${s.me ? ` (${s.me.captures} saved)` : ""}</a>
      <button class="link" id="disconnect" type="button">Disconnect</button>
    </div>`;
  document.getElementById("save").addEventListener("click", () => {
    // The worker carries on after the popup closes; the sparrow appears on the page.
    send({ type: "sparrow:capture-active" }).catch(() => {});
    setTimeout(() => window.close(), 50);
  });
  document.getElementById("helper").addEventListener("click", () => {
    send({ type: "sparrow:helper-active" }).catch(() => {});
    setTimeout(() => window.close(), 50);
  });
  document.getElementById("double").addEventListener("change", (e) => send({ type: "sparrow:set-double-tap", on: e.currentTarget.checked }));
  document.getElementById("swarm").addEventListener("change", (e) => send({ type: "sparrow:set-swarm", on: e.currentTarget.checked }));
  document.getElementById("key").addEventListener("change", (e) => send({ type: "sparrow:set-tap-key", key: e.currentTarget.value }));
  document.getElementById("shortcuts").addEventListener("click", (e) => {
    e.preventDefault();
    // Each browser has its own shortcuts page; Firefox manages them under Add-ons.
    const firefox = /Firefox\//.test(navigator.userAgent);
    chrome.tabs.create({ url: firefox ? "about:addons" : "chrome://extensions/shortcuts" });
  });
  document.getElementById("disconnect").addEventListener("click", async () => {
    await send({ type: "sparrow:disconnect" });
    render();
  });
}

render();
