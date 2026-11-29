// The toolbar popup: connection status, "Save this page", and the double-tap setting.
const view = document.getElementById("view");
const send = (message) => chrome.runtime.sendMessage(message);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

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
      <p class="muted">Then double-tap <kbd>Shift</kbd> on any opportunity page.</p>`;
    return;
  }
  const name = s.me?.name ? `, ${esc(s.me.name)}` : "";
  view.innerHTML = `
    ${s.publik === "sign_in" ? `<p class="warn">Finish signing in with publik in Sparrow before saving. <a href="${esc(s.apiOrigin)}/app" target="_blank" rel="noopener">Open Sparrow</a></p>` : ""}
    <p>Hi${name}. Save this page with its deadline and questions.</p>
    <button class="btn" id="save" type="button">Save this page</button>
    <div class="card">
      <label class="switch"><span>Double-tap <kbd>Shift</kbd> to save</span><input id="double" type="checkbox" ${s.doubleShift ? "checked" : ""} /></label>
      <span class="muted">Or press <kbd>Alt</kbd> <kbd>Shift</kbd> <kbd>S</kbd> on any page.</span>
    </div>
    ${s.me && !s.me.aiCapture ? `<p class="muted">AI reading is off, so pages are saved without details. <a href="${esc(s.apiOrigin)}/app/settings#ai" target="_blank" rel="noopener">Turn it on</a></p>` : ""}
    <div class="links">
      <a href="${esc(s.apiOrigin)}/app" target="_blank" rel="noopener">Open Sparrow${s.me ? ` (${s.me.captures} saved)` : ""}</a>
      <button class="link" id="disconnect" type="button">Disconnect</button>
    </div>`;
  document.getElementById("save").addEventListener("click", async () => {
    // The worker carries on after the popup closes; the sparrow appears on the page.
    send({ type: "sparrow:capture-active" }).catch(() => {});
    setTimeout(() => window.close(), 50);
  });
  document.getElementById("double").addEventListener("change", (e) => send({ type: "sparrow:set-double-shift", on: e.currentTarget.checked }));
  document.getElementById("disconnect").addEventListener("click", async () => {
    await send({ type: "sparrow:disconnect" });
    render();
  });
}

render();
