// Sparrow's content script. On every page it listens for Ctrl + Shift (or the double-tap chosen in the menu, the toolbar or Alt+Shift+S),
// and only then reads the page: its address, title, visible text and the questions in its forms. The application helper
// (helper.js) opens only when the student asks for it, from the toolbar menu, Alt+Shift+A or "Help me answer".
// On Sparrow's own site it also lets the "Connect this browser" button hand this extension its token.
(() => {
  if (window.__sparrowCapture) return;
  window.__sparrowCapture = true;

  const VERSION = chrome.runtime.getManifest().version;
  const SPARROW_ORIGINS = ["https://www.sparrow.college", "https://sparrow.college", "https://newsparrow.vercel.app", "http://127.0.0.1:4173", "http://localhost:4173"];
  const onSparrow = SPARROW_ORIGINS.includes(location.origin);

  // ---------- the bridge on Sparrow's site ----------
  if (onSparrow) {
    document.documentElement.dataset.sparrowExtension = VERSION;
    window.addEventListener("message", async (e) => {
      // Same-origin messages only (Firefox wraps window for content scripts, so the origin is what is compared).
      if (e.origin !== location.origin || e.data?.source !== "sparrow-web") return;
      if (e.data.type === "ping") window.postMessage({ source: "sparrow-extension", type: "hello", version: VERSION }, location.origin);
      if (e.data.type === "connect") {
        const r = await chrome.runtime.sendMessage({ type: "sparrow:connect", token: e.data.token, apiOrigin: location.origin }).catch(() => null);
        if (r?.ok) window.postMessage({ source: "sparrow-extension", type: "connected" }, location.origin);
      }
    });
    window.postMessage({ source: "sparrow-extension", type: "hello", version: VERSION }, location.origin);
    // "Open in Sparrow" from another tab: show that page here, inside the app (no reload).
    chrome.runtime.onMessage.addListener((message, _sender, reply) => {
      if (message?.type !== "sparrow:navigate" || !/^\/app(\/[\w-]*)*$/.test(message.path || "")) return;
      if (!location.pathname.startsWith("/app") || !document.getElementById("root")) return reply({ ok: false });
      window.postMessage({ source: "sparrow-extension", type: "navigate", path: message.path }, location.origin);
      reply({ ok: true });
    });
  }

  // ---------- the keyboard shortcut: a double-tap of backslash (\ \) by default; or Ctrl + Shift together, or a
  // double-tap of Ctrl, Shift, Alt or Command, chosen in the extension's menu ----------
  const CHORD = "Control+Shift";
  const DEFAULT_KEY = "Backslash";
  let doubleTap = true; // the shortcut is on (the setting keeps its first name)
  let tapKey = DEFAULT_KEY;
  let swarmOn = true; // the capture animation (swarm.js), switched in the toolbar menu
  chrome.storage.local
    .get({ doubleTap: true, tapKey: DEFAULT_KEY, swarm: true })
    .then((s) => ((doubleTap = s.doubleTap !== false), (tapKey = s.tapKey || DEFAULT_KEY), (swarmOn = s.swarm !== false)))
    .catch(() => {});
  chrome.storage.onChanged.addListener((changes) => {
    if (changes.doubleTap) doubleTap = changes.doubleTap.newValue !== false;
    if (changes.tapKey) tapKey = changes.tapKey.newValue || DEFAULT_KEY;
    if (changes.swarm) swarmOn = changes.swarm.newValue !== false;
  });
  // Backslash is a typing key: while the student types in a field, two backslashes are just text.
  const typing = (e) => {
    const t = e.composedPath?.()[0] || e.target;
    return !!t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || ""));
  };
  const keyOf = (e) => (e.key === "\\" || e.code === "Backslash" || e.code === "IntlBackslash" ? DEFAULT_KEY : e.key);
  const fire = () => doubleTap && !onSparrow && run();

  // Ctrl + Shift: pressed together, then released, with no other key in between. It fires on release,
  // so shortcuts like Ctrl+Shift+T keep working.
  let armed = false;
  // Double-tap: the same key pressed and released twice within 400 ms, nothing else in between. A tap counts only
  // when its key goes up quickly with no other key pressed, so Ctrl+F, Ctrl+C and the like never count as taps,
  // even when the browser's find bar takes the focus before the key is released.
  let lastTap = 0;
  let downAt = 0; // when the tap key went down, 0 if this press is spoiled
  const reset = () => ((lastTap = 0), (downAt = 0), (armed = false));
  window.addEventListener(
    "keydown",
    (e) => {
      if (tapKey === CHORD) {
        const modifier = e.key === "Control" || e.key === "Shift";
        if (!modifier || e.altKey || e.metaKey) armed = false;
        else if (!e.repeat && e.ctrlKey && e.shiftKey) armed = true;
        return;
      }
      if (e.repeat) return void (downAt = 0);
      const other = keyOf(e) !== tapKey || (tapKey === DEFAULT_KEY && (e.ctrlKey || e.altKey || e.metaKey));
      const modifierHeld = tapKey !== DEFAULT_KEY && ["Control", "Shift", "Alt", "Meta"].some((k) => k !== tapKey && e.getModifierState(k));
      if (other || modifierHeld || (tapKey === DEFAULT_KEY && typing(e))) return void reset();
      downAt = performance.now();
    },
    true,
  );
  window.addEventListener(
    "keyup",
    (e) => {
      if (tapKey === CHORD) {
        if (!armed || (e.key !== "Control" && e.key !== "Shift")) return;
        armed = false;
        return void fire();
      }
      if (keyOf(e) !== tapKey || !downAt) return;
      const now = performance.now();
      const quick = now - downAt < 350;
      downAt = 0;
      if (!quick) return void (lastTap = 0);
      if (lastTap && now - lastTap < 400) {
        lastTap = 0;
        return void fire();
      }
      lastTap = now;
    },
    true,
  );
  window.addEventListener("mousedown", reset, true);
  window.addEventListener("blur", reset);
  document.addEventListener("visibilitychange", reset); // the window itself losing focus

  chrome.runtime.onMessage.addListener((message, _sender, reply) => {
    if (message?.type === "sparrow:run-capture") {
      run().then(reply);
      return true;
    }
    if (message?.type === "sparrow:open-helper") {
      openHelper();
      reply({ ok: true });
    }
  });

  // ---------- reading the page ----------
  const clip = (s, n) => String(s || "").replace(/\s+/g, " ").trim().slice(0, n);
  const visible = (el) => !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length) && getComputedStyle(el).visibility !== "hidden";
  const SKIP_TYPES = new Set(["hidden", "password", "email", "tel", "number", "date", "datetime-local", "month", "week", "time", "url", "search", "checkbox", "radio", "file", "submit", "button", "reset", "image", "range", "color"]);

  function labelFor(el) {
    const by = el.getAttribute("aria-labelledby");
    if (by) {
      const text = by.split(/\s+/).map((id) => document.getElementById(id)?.innerText || "").join(" ");
      if (clip(text, 700).length > 3) return clip(text, 700);
    }
    const item = el.closest("[role=listitem], .freebirdFormviewerComponentsQuestionBaseRoot");
    const heading = item?.querySelector("[role=heading]");
    if (heading && clip(heading.innerText, 700).length > 3) return clip(heading.innerText, 700);
    if (el.labels?.[0] && clip(el.labels[0].innerText, 700).length > 3) return clip(el.labels[0].innerText, 700);
    const aria = el.getAttribute("aria-label");
    if (aria && aria.length > 3) return clip(aria, 700);
    const legend = el.closest("fieldset")?.querySelector("legend");
    if (legend) return clip(legend.innerText, 700);
    // The nearest text just before the field, within a few levels.
    let node = el;
    for (let depth = 0; depth < 4 && node && node !== document.body; depth++) {
      let prev = node.previousElementSibling;
      while (prev) {
        const t = clip(prev.innerText, 700);
        // A block that holds its own form boxes (a whole form or section) is not this box's label.
        if (t.length > 6 && !prev.matches("input, textarea, select, button") && !prev.querySelector("input, textarea, select, [contenteditable]")) return t;
        prev = prev.previousElementSibling;
      }
      node = node.parentElement;
    }
    return clip(el.getAttribute("placeholder"), 300);
  }

  function limitFor(el, label) {
    const m = /(\d[\d,]*)\s*(words?|characters?|chars?)/i.exec(label + " " + (el.closest("[role=listitem], .form-group, .field, div")?.innerText || "").slice(0, 400));
    if (m) return `${m[1]} ${m[2].toLowerCase().startsWith("w") ? "words" : "characters"}`;
    const max = Number(el.getAttribute("maxlength"));
    return max > 40 && max < 100_000 ? `${max} characters` : null;
  }

  /** The form boxes that ask questions, with the box itself (for the helper's Insert). */
  function questionFields() {
    const out = [];
    const seen = new Set();
    const fields = document.querySelectorAll("textarea, input, [contenteditable=''], [contenteditable='true'], [role=textbox]");
    for (const el of fields) {
      if (out.length >= 60) break;
      if (el.closest("#sparrow-capture-root, #sparrow-helper-root")) continue;
      if (el.tagName === "INPUT" && SKIP_TYPES.has((el.getAttribute("type") || "text").toLowerCase())) continue;
      if (el.getAttribute("autocomplete") && /name|email|tel|address|postal|country|bday|organization/.test(el.getAttribute("autocomplete"))) continue;
      if (!visible(el)) continue;
      const prompt = labelFor(el);
      if (!prompt || prompt.length < 6 || seen.has(prompt)) continue;
      seen.add(prompt);
      out.push({ el, prompt, limit: limitFor(el, prompt) });
    }
    return out;
  }
  // The basic boxes "Fill this page for review" can fill from the student's profile. Text boxes and dropdowns only:
  // never checkboxes, radio buttons, files or passwords.
  const PROFILE_KINDS = [
    ["email", (ac, l, type) => ac === "email" || type === "email" || /\be ?mail\b/.test(l)],
    ["firstName", (ac, l) => ac === "given-name" || /\b(first|given|preferred) name\b/.test(l)],
    ["lastName", (ac, l) => ac === "family-name" || /\b(last|family|sur) ?name\b/.test(l)],
    ["gradYear", (ac, l) => /graduat\w* (year|class|date)|\bclass of\b|year of graduation|high school graduation/.test(l)],
    ["grade", (ac, l) => /^(current |your |student'?s? )?grade( level)?\b|\bgrade level\b|year in (high )?school|current grade/.test(l)],
    ["state", (ac, l) => ac === "address-level1" || /^(home |your )?state\b|state of residence|state ?\/ ?province/.test(l)],
    ["fullName", (ac, l) => ac === "name" || /^(full |legal |your |student'?s? |applicant'?s? )?name\b/.test(l)],
  ];
  function profileFields() {
    const out = [];
    for (const el of document.querySelectorAll("input, select")) {
      if (out.length >= 30) break;
      if (el.closest("#sparrow-capture-root, #sparrow-helper-root") || el.disabled || el.readOnly || !visible(el)) continue;
      const type = (el.getAttribute("type") || "text").toLowerCase();
      if (el.tagName === "INPUT" && !["text", "email", "number"].includes(type)) continue;
      const ac = (el.getAttribute("autocomplete") || "").toLowerCase().split(/\s+/).pop();
      const label = clip([labelFor(el), el.getAttribute("name"), el.id].filter(Boolean).join(" ").replace(/[_-]+/g, " "), 200).toLowerCase();
      if (!ac && label.length > 120) continue; // a long label is a question, not a name or email box
      // Someone else's details (a parent's email, a teacher's name) are never the student's to fill in.
      if (/parent|guardian|mother|father|recommend|teacher|counselor|mentor|referen|emergency|contact person|sibling/.test(label)) continue;
      const kind = PROFILE_KINDS.find(([, test]) => test(ac, label, type))?.[0];
      if (kind) out.push({ el, kind, prompt: clip(labelFor(el), 120) || kind });
    }
    return out;
  }
  const questions = () => questionFields().map(({ prompt, limit }) => ({ prompt, limit }));
  // Visible only to this extension's own scripts (the content-script world), never to the page.
  window.__sparrowOpenHelper = () => openHelper();

  function openHelper() {
    if (onSparrow || !window.__sparrowHelper) return;
    document.getElementById("sparrow-capture-root")?.remove();
    window.__sparrowHelper.open({
      fields: questionFields,
      profileFields,
      pageText: () => pageText().slice(0, 20_000),
      title: () => clip(document.title || document.querySelector("h1")?.innerText, 300),
    });
  }

  function pageText() {
    const main = document.querySelector("main, article, [role=main]");
    const source = main && main.innerText.length > 600 ? main : document.body;
    return String(source?.innerText || "").replace(/\n{3,}/g, "\n\n").slice(0, 60_000);
  }

  function collect() {
    return {
      url: location.href.slice(0, 2000),
      title: clip(document.title || document.querySelector("h1")?.innerText, 300),
      text: pageText(),
      selection: String(getSelection()?.toString() || "").slice(0, 8000),
      questions: questions(),
    };
  }

  // ---------- saving, with the swarm ----------
  let busy = false;
  async function run() {
    if (busy) return { ok: false };
    busy = true;
    const payload = collect();
    const ui = overlay();
    const show = swarmOn && !!window.__sparrowSwarm && !matchMedia("(prefers-reduced-motion: reduce)").matches;
    ui.saving(show);
    // The swarm is only a picture; the save starts at the same moment and never waits for it.
    const swarm = show ? ui.swarm(window.__sparrowSwarm.findTargets(questionFields().map((f) => f.el))) : null;
    let settled = false;
    swarm?.ended.then(() => !settled && swarm.park());
    let result;
    try {
      result = await chrome.runtime.sendMessage({ type: "sparrow:capture", payload });
    } catch {
      result = { ok: false, status: 0, error: { message: "Sparrow was updated. Reload this page and try again." } };
    }
    settled = true;
    busy = false;
    if (swarm) {
      await swarm.ended;
      swarm.release();
    }
    if (result?.ok) ui.done(result.data, result.apiOrigin);
    else ui.failed(result || {}, result?.apiOrigin);
    return { ok: !!result?.ok };
  }

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const dayLabel = (iso) => {
    const [y, m, d] = String(iso).split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: "short", day: "numeric", year: y === new Date().getFullYear() ? undefined : "numeric" });
  };
  // How a published rate reads in words (the same scale as Sparrow's site). Never a personal chance.
  const selectivity = (p) => (!(p > 0) ? "" : p <= 10 ? "Very selective" : p <= 25 ? "Selective" : p <= 50 ? "Somewhat selective" : "Most applicants get in");
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  function overlay() {
    document.getElementById("sparrow-capture-root")?.remove();
    const host = document.createElement("div");
    host.id = "sparrow-capture-root";
    // The whole window, but it never takes the page's clicks: only the card does.
    host.style.cssText = "all: initial; position: fixed; inset: 0; z-index: 2147483647; pointer-events: none;";
    const root = host.attachShadow({ mode: "closed" });
    root.innerHTML = `<style>${CSS}${window.__sparrowSwarm?.CSS || ""}</style><div class="swarm"></div><div class="dock"><section class="card" role="status" aria-live="polite"></section></div>`;
    document.documentElement.append(host);
    const card = root.querySelector(".card");
    const layer = root.querySelector(".swarm");
    let playing = false;
    let timer = null;
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      window.removeEventListener("keydown", onKey, true);
      card.classList.add("out");
      setTimeout(() => host.remove(), 260);
    };
    const autoClose = (ms) => {
      clearTimeout(timer);
      timer = setTimeout(close, ms);
      card.onmouseenter = () => clearTimeout(timer);
      card.onmouseleave = () => (timer = setTimeout(close, 2500));
    };
    // Esc skips the swarm first; once it's over, Esc closes the card.
    const onKey = (e) => e.key === "Escape" && !playing && close();
    window.addEventListener("keydown", onKey, true);
    root.addEventListener("click", async (e) => {
      if (e.target.closest("[data-close]")) close();
      if (e.target.closest("[data-helper]")) {
        close();
        openHelper();
        return;
      }
      // "Open in Sparrow": switch to a Sparrow tab that's already open; a new tab only when there's none.
      const open = e.target.closest("a[data-open]");
      if (!open) return;
      e.preventDefault();
      const r = await chrome.runtime.sendMessage({ type: "sparrow:open", path: open.dataset.open }).catch(() => null);
      if (!r?.ok) window.open(open.href, "_blank", "noopener");
      close();
    });

    /** The acceptance-rate line: what Sparrow knows, or a lookup that fills it in when it comes back. */
    function rateLine(c) {
      const a = c.acceptance;
      if (!a) return "";
      if (a.status === "found")
        return `<p class="rate"><span class="rate__label">Acceptance rate</span> <strong>${esc(a.text)}</strong> <span class="soft">${esc(selectivity(a.percent))}</span></p>`;
      if (a.status === "not_published") return `<p class="rate"><span class="rate__label">Acceptance rate</span> <span class="soft">Not published</span></p>`;
      if (a.lookups && UUID.test(c.id)) return `<p class="rate" data-rate><span class="rate__label">Acceptance rate</span> <span class="soft">Looking it up…</span></p><div class="scan" data-rate-scan></div>`;
      return "";
    }
    async function lookUpRate(c, origin) {
      const line = card.querySelector("[data-rate]");
      if (!line) return;
      const r = await chrome.runtime.sendMessage({ type: "sparrow:rate", id: c.id }).catch(() => null);
      card.querySelector("[data-rate-scan]")?.remove();
      const a = r?.ok ? r.data?.acceptance : null;
      if (a?.status === "found") line.innerHTML = `<span class="rate__label">Acceptance rate</span> <strong>${esc(a.text)}</strong> <span class="soft">${esc(selectivity(a.percent))}</span>`;
      else if (a?.status === "not_published") line.innerHTML = `<span class="rate__label">Acceptance rate</span> <span class="soft">Not published</span>`;
      else if (r && !r.ok && r.status === 402)
        line.innerHTML = `<span class="warn">${esc(r.error?.message || "Your AI allowance is used up.")}${r.error?.topUpUrl ? ` <a href="${esc(r.error.topUpUrl)}" target="_blank" rel="noopener noreferrer">Open publik</a>` : ""}</span>`;
      else line.innerHTML = `<span class="rate__label">Acceptance rate</span> <a href="${esc(origin)}/app/o/${esc(c.id)}" data-open="/app/o/${esc(c.id)}" target="_blank" rel="noopener">See it in Sparrow</a>`;
      autoClose(r && !r.ok && r.status === 402 ? 14000 : 7000);
    }

    return {
      saving(withSwarm) {
        if (withSwarm) card.classList.add("late");
        card.innerHTML = `<div class="row"><span class="spin"></span><strong>Saving to Sparrow…</strong></div><p class="muted">Reading the deadline and questions.</p>`;
      },
      swarm(targets) {
        playing = true;
        const show = window.__sparrowSwarm.play({ layer, card, targets });
        show.ended.then(() => (playing = false));
        return show;
      },
      done(data, origin) {
        const c = data.capture;
        const facts = [
          c.deadline ? `<span>Due ${esc(dayLabel(c.deadline))}</span>` : `<span class="soft">No deadline found</span>`,
          c.steps?.length ? `<span>${c.steps.length} steps</span>` : "",
          `<span>${c.questions?.length || 0} question${c.questions?.length === 1 ? "" : "s"}</span>`,
        ].join("");
        const note =
          data.ai?.status === "failed"
            ? `<p class="warn">${esc(data.ai.error?.message || "AI couldn't read the page this time.")}${data.ai.error?.topUpUrl ? ` <a href="${esc(data.ai.error.topUpUrl)}" target="_blank" rel="noopener noreferrer">Open publik</a>` : ""}</p>`
            : data.ai?.reason
              ? `<p class="muted">${esc(data.ai.reason)}</p>`
              : "";
        const rate = rateLine(c);
        card.innerHTML = `
          <div class="row"><span class="ok">✓</span><strong>${data.created ? "Saved to Sparrow" : "Updated in Sparrow"}</strong><button class="x" data-close aria-label="Close">×</button></div>
          <p class="title">${esc(c.title)}</p>
          <div class="facts">${facts}</div>
          ${rate}
          ${note}
          <div class="actions"><a class="btn" href="${esc(origin)}/app/o/${esc(c.id)}" data-open="/app/o/${esc(c.id)}" target="_blank" rel="noopener">Open in Sparrow</a>${c.questions?.length ? `<button class="btn ghost" data-helper>Help me answer</button>` : ""}</div>`;
        card.classList.remove("late");
        card.classList.add("pop");
        // While the rate is looked up the card stays open; it closes itself a few seconds after.
        if (card.querySelector("[data-rate]")) {
          clearTimeout(timer);
          lookUpRate(c, origin);
        } else autoClose(data.ai?.status === "failed" ? 14000 : 7000);
      },
      failed(result, origin) {
        const code = result.error?.code;
        const base = origin || "https://www.sparrow.college";
        const action =
          code === "not_connected" || code === "extension_signed_out" || result.status === 401
            ? `<a class="btn" href="${esc(base)}/app/extension" target="_blank" rel="noopener">Connect Sparrow</a>`
            : result.status === 428
              ? `<a class="btn" href="${esc(base)}/app" target="_blank" rel="noopener">Finish signing in</a>`
              : "";
        card.innerHTML = `
          <div class="row"><span class="bad">!</span><strong>Not saved</strong><button class="x" data-close aria-label="Close">×</button></div>
          <p>${esc(result.error?.message || "Something went wrong.")}</p>
          ${action ? `<div class="actions">${action}</div>` : ""}`;
        card.classList.remove("late");
        autoClose(12000);
      },
    };
  }

  const CSS = `
    :host { all: initial; }
    * { box-sizing: border-box; }
    .dock { position: fixed; right: 20px; bottom: 20px; pointer-events: auto; }
    .card {
      width: 320px; max-width: calc(100vw - 40px); padding: 16px 18px; border-radius: 18px;
      background: linear-gradient(170deg, #08205f 0%, #1141b8 75%, #1f57d8 100%); color: #fff; font: 14px/1.45 system-ui, "Segoe UI", -apple-system, sans-serif;
      box-shadow: 0 24px 60px -20px rgba(2,10,50,.7), 0 0 0 1px rgba(255,255,255,.3), inset 0 1px 0 rgba(255,255,255,.4);
      animation: rise .4s cubic-bezier(.165,.84,.44,1) both; position: relative; overflow: hidden; isolation: isolate;
    }
    .card.late { animation-delay: .25s; }
    .card.pop { animation: pop .35s cubic-bezier(.22,1,.36,1) both; }
    .card::before { content: ""; position: absolute; inset: auto -20% -70% -20%; height: 120%; z-index: -1; filter: blur(22px); opacity: .7;
      background: radial-gradient(40% 60% at 25% 70%, rgba(176,160,255,.4), transparent 70%), radial-gradient(40% 60% at 80% 80%, rgba(156,195,238,.45), transparent 70%); }
    .card.out { animation: sink .25s ease both; }
    .row { display: flex; align-items: center; gap: 10px; }
    .row strong { font-weight: 500; flex: 1; }
    .title { margin: 10px 0 8px; font-size: 16px; line-height: 1.3; }
    p { margin: 8px 0 0; }
    .muted { color: rgba(232,240,255,.8); font-size: 13px; }
    .warn { color: #ffd88a; font-size: 13px; }
    .warn a, .rate a { color: inherit; }
    .facts { display: flex; flex-wrap: wrap; gap: 6px; }
    .facts span { padding: 3px 9px; border-radius: 999px; border: 1px solid rgba(255,255,255,.28); background: rgba(255,255,255,.12); font-size: 12px; }
    .facts .soft { color: rgba(232,240,255,.8); }
    .rate { margin-top: 10px; font-size: 13px; display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px; }
    .rate__label { color: rgba(232,240,255,.8); }
    .rate strong { font-size: 15px; font-weight: 600; }
    .rate .soft { color: rgba(232,240,255,.8); }
    .scan { margin-top: 6px; height: 3px; border-radius: 999px; background: linear-gradient(90deg, transparent, rgba(255,255,255,.25) 20%, #8fd0ff 50%, rgba(255,255,255,.25) 80%, transparent) 0 0 / 200% 100%; animation: scan 1.4s linear infinite; }
    .actions { margin-top: 12px; display: flex; gap: 8px; }
    .btn { display: inline-flex; align-items: center; min-height: 34px; padding: 0 14px; border-radius: 999px; background: #fff; color: #1a3aa3; font-weight: 700; font-size: 13px; text-decoration: none; }
    .btn:hover { filter: brightness(1.08); }
    button.btn { border: 0; cursor: pointer; font-family: inherit; }
    .btn.ghost { background: transparent; color: #fff; box-shadow: inset 0 0 0 1px rgba(255,255,255,.5); }
    .x { border: 0; background: none; color: rgba(232,240,255,.8); font-size: 20px; line-height: 1; cursor: pointer; padding: 0 2px; }
    .x:hover { color: #fff; }
    .ok, .bad { display: grid; place-items: center; width: 22px; height: 22px; border-radius: 50%; font-size: 12px; font-weight: 700; }
    .ok { background: #6ed6a0; color: #0e1110; }
    .bad { background: #ff6b6b; color: #0e1110; }
    .spin { width: 16px; height: 16px; border: 2px solid rgba(255,255,255,.95); border-right-color: transparent; border-radius: 50%; animation: spin .7s linear infinite; }
    @keyframes rise { from { opacity: 0; transform: translateY(14px) scale(.97); } }
    @keyframes pop { 0% { transform: scale(.98); } 60% { transform: scale(1.015); } 100% { transform: none; } }
    @keyframes sink { to { opacity: 0; transform: translateY(10px); } }
    @keyframes spin { to { transform: rotate(360deg); } }
    @keyframes scan { from { background-position: 100% 0; } to { background-position: -100% 0; } }
    @media (prefers-reduced-motion: reduce) { .card, .card.pop, .scan { animation: none !important; } }
  `;
})();
