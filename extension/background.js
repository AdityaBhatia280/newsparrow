// Sparrow's extension worker: keeps the connection token, sends captures to Sparrow, and runs the shortcut.
// The token is a long random value minted by the Sparrow website for this browser; it never goes to other sites.

const DEFAULT_ORIGIN = "https://www.sparrow.college";
const SPARROW_ORIGINS = [
  "https://www.sparrow.college",
  "https://sparrow.college",
  "https://newsparrow.vercel.app",
  "http://127.0.0.1:4173",
  "http://localhost:4173",
];

const store = {
  get: () => chrome.storage.local.get({ token: null, apiOrigin: DEFAULT_ORIGIN, doubleTap: true, tapKey: "Backslash", swarm: true }),
  set: (values) => chrome.storage.local.set(values),
};

async function call(path, { method = "GET", body } = {}) {
  const { token, apiOrigin } = await store.get();
  if (!token) return { ok: false, status: 401, error: { code: "not_connected", message: "Connect Sparrow first." } };
  let res;
  try {
    res = await fetch(apiOrigin + path, {
      method,
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json", Accept: "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    return { ok: false, status: 0, error: { message: "Sparrow can't be reached. Check your connection." } };
  }
  const data = await res.json().catch(() => null);
  if (res.status === 401) await store.set({ token: null });
  if (!res.ok) return { ok: false, status: res.status, error: { code: data?.code ?? null, message: data?.error || "Something went wrong.", topUpUrl: data?.topUpUrl ?? null } };
  return { ok: true, status: res.status, data };
}

async function capture(payload) {
  const result = await call("/api/captures", {
    method: "POST",
    body: { ...payload, useAi: true, confirmed: true, requestId: crypto.randomUUID() },
  });
  const { apiOrigin } = await store.get();
  return { ...result, apiOrigin };
}

/**
 * Opens a Sparrow page. When Sparrow is already open in a tab (this window first), that tab shows the page and comes to
 * the front: inside the app without a reload when it can, else by loading the address. Otherwise a new tab opens.
 */
async function openInSparrow(target) {
  const [current] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }).catch(() => []);
  const tabs = await chrome.tabs.query({ url: `${target.origin}/app*` }).catch(() => []);
  const tab = tabs.find((t) => t.windowId === current?.windowId) || tabs[0];
  if (!tab) {
    await chrome.tabs.create({ url: target.href, ...(current ? { index: current.index + 1 } : {}) });
    return { ok: true, reused: false };
  }
  const moved = await chrome.tabs.sendMessage(tab.id, { type: "sparrow:navigate", path: target.pathname }).catch(() => null);
  await chrome.tabs.update(tab.id, { active: true, ...(moved?.ok ? {} : { url: target.href }) });
  await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
  return { ok: true, reused: true };
}

/** Asks the page's content script to capture; injects it first on pages opened before Sparrow was installed. */
async function captureTab(tab) {
  if (!tab?.id || !/^https?:/.test(tab.url || "")) {
    await flag(tab, "Sparrow can't save this kind of page. Paste its link into Sparrow instead.");
    return { ok: false };
  }
  try {
    return await chrome.tabs.sendMessage(tab.id, { type: "sparrow:run-capture" });
  } catch {
    try {
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["swarm.js", "content.js"] });
      return await chrome.tabs.sendMessage(tab.id, { type: "sparrow:run-capture" });
    } catch {
      await flag(tab, "Chrome doesn't let extensions read this page. Paste its link into Sparrow instead.");
      return { ok: false };
    }
  }
}

/** Opens the application helper on a tab; injects the scripts first on pages opened before Sparrow was installed. */
async function openHelperTab(tab) {
  if (!tab?.id || !/^https?:/.test(tab.url || "")) {
    await flag(tab, "Sparrow's helper can't open on this kind of page.");
    return { ok: false };
  }
  try {
    return await chrome.tabs.sendMessage(tab.id, { type: "sparrow:open-helper" });
  } catch {
    try {
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["helper.js", "swarm.js", "content.js"] });
      return await chrome.tabs.sendMessage(tab.id, { type: "sparrow:open-helper" });
    } catch {
      await flag(tab, "Chrome doesn't let extensions open on this page.");
      return { ok: false };
    }
  }
}

async function flag(tab, title) {
  if (!tab?.id) return;
  await chrome.action.setBadgeBackgroundColor({ color: "#b42318", tabId: tab.id }).catch(() => {});
  await chrome.action.setBadgeText({ text: "!", tabId: tab.id }).catch(() => {});
  await chrome.action.setTitle({ title, tabId: tab.id }).catch(() => {});
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  (async () => {
    switch (message?.type) {
      case "sparrow:capture":
        return capture(message.payload);
      case "sparrow:rate":
        // The program's published acceptance rate, looked up after a save when the student turned lookups on in Sparrow.
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(message.id || "")) return { ok: false };
        return call(`/api/captures/${message.id}/rate`, { method: "POST", body: { requestId: crypto.randomUUID(), confirmed: true } });
      case "sparrow:answers":
        return call("/api/answers");
      case "sparrow:fill-profile":
        return call("/api/extension/fill-profile");
      case "sparrow:assist":
        return call("/api/extension/assist", { method: "POST", body: { ...message.payload, confirmed: true, requestId: crypto.randomUUID() } }).then((r) =>
          r.ok || !r.error ? r : { ...r, error: { ...r.error } },
        );
      case "sparrow:helper-active": {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        return openHelperTab(tab);
      }
      case "sparrow:connect": {
        // Only Sparrow's own pages can hand over a token, for their own origin.
        const from = sender.url ? new URL(sender.url).origin : null;
        if (!from || from !== message.apiOrigin || !SPARROW_ORIGINS.includes(from) || !/^spx_[A-Za-z0-9_-]{30,100}$/.test(message.token || ""))
          return { ok: false };
        await store.set({ token: message.token, apiOrigin: from });
        return { ok: true };
      }
      case "sparrow:status": {
        const { token, apiOrigin, doubleTap, tapKey, swarm } = await store.get();
        if (!token) return { connected: false, apiOrigin, doubleTap, tapKey, swarm };
        const me = await call("/api/extension/me");
        return { connected: me.ok || me.status === 428, publik: me.status === 428 ? "sign_in" : "ok", me: me.data ?? null, apiOrigin, doubleTap, tapKey, swarm, error: me.ok ? null : me.error };
      }
      case "sparrow:open": {
        // "Open in Sparrow": use a Sparrow tab that's already open (same account address) when there is one.
        const { apiOrigin } = await store.get();
        if (typeof message.path !== "string" || !/^\/app(\/[\w-]*)*$/.test(message.path)) return { ok: false };
        return openInSparrow(new URL(message.path, apiOrigin));
      }
      case "sparrow:capture-active": {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        return captureTab(tab);
      }
      case "sparrow:set-double-tap":
        await store.set({ doubleTap: !!message.on });
        return { ok: true };
      case "sparrow:set-swarm":
        await store.set({ swarm: !!message.on });
        return { ok: true };
      case "sparrow:set-tap-key":
        if (["Backslash", "Control+Shift", "Control", "Shift", "Alt", "Meta"].includes(message.key)) await store.set({ tapKey: message.key });
        return { ok: true };
      case "sparrow:disconnect":
        await call("/api/extension/disconnect", { method: "POST", body: {} });
        await store.set({ token: null });
        return { ok: true };
      case "sparrow:settings":
        return store.get().then(({ doubleTap, tapKey, apiOrigin, swarm }) => ({ doubleTap, tapKey, apiOrigin, swarm }));
      default:
        return undefined;
    }
  })().then(reply, () => reply({ ok: false }));
  return true;
});

chrome.commands.onCommand.addListener(async (command, tab) => {
  const target = tab || (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
  if (command === "capture") await captureTab(target);
  if (command === "helper") await openHelperTab(target);
});

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  if (reason === "install") {
    const { apiOrigin } = await store.get();
    chrome.tabs.create({ url: apiOrigin + "/app/extension" });
  }
});
