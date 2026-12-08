// Sparrow's application helper: a panel on the right of an application page, opened only by the student (the toolbar
// menu, Alt+Shift+A, or "Help me answer" after saving a page). It lists the page's questions, shows the student's saved
// answers, drafts with AI from those answers when asked, and puts the text the student picks into the box they choose.
// It never clicks buttons, never submits, and never fills a box on its own: each Insert is one press by the student.
(() => {
  if (window.__sparrowHelper) return;

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const send = (message) => chrome.runtime.sendMessage(message).catch(() => ({ ok: false, status: 0, error: { message: "Sparrow was updated. Reload this page and try again." } }));
  const words = (s) => (String(s || "").trim().match(/\S+/g) || []).length;
  const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

  /** Puts text into a form box the way typing would, so the page's own scripts notice. Never submits. */
  function insertInto(el, text) {
    if (!el?.isConnected) return false;
    el.scrollIntoView({ block: "center", behavior: "smooth" });
    el.focus();
    if (el.tagName === "TEXTAREA" || el.tagName === "INPUT") {
      const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, "value").set.call(el, text);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    } else {
      // Rich-text boxes: select what's there and type over it.
      const range = document.createRange();
      range.selectNodeContents(el);
      const sel = getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      if (!document.execCommand("insertText", false, text)) el.textContent = text;
    }
    const before = el.style.outline;
    el.style.outline = "3px solid #2b7fff";
    setTimeout(() => (el.style.outline = before), 1600);
    return true;
  }
  const currentText = (el) => (el?.tagName === "TEXTAREA" || el?.tagName === "INPUT" ? el.value : el?.innerText || "").trim();
  const editable = (el) => !!el && (el.tagName === "TEXTAREA" || (el.tagName === "INPUT" && /^(text|)$/i.test(el.getAttribute("type") || "")) || el.isContentEditable || el.getAttribute?.("role") === "textbox");

  let state = null; // the open panel

  /** Opens the panel (or brings it back). `page` gives { fields(), pageText(), title() } from the content script. */
  function open(page) {
    if (state) return state.show();
    const host = document.createElement("div");
    host.id = "sparrow-helper-root";
    host.style.cssText = "all: initial; position: fixed; z-index: 2147483646; top: 0; right: 0; bottom: 0;";
    const root = host.attachShadow({ mode: "closed" });
    root.innerHTML = `<style>${CSS}</style>
      <button class="fab" hidden aria-label="Open Sparrow's application helper">${BIRD}</button>
      <aside class="panel" role="complementary" aria-label="Sparrow application helper">
        <header><span class="mark">${BIRD}</span><strong>Sparrow</strong><span class="sub">Application helper</span>
          <button class="icon" data-min aria-label="Minimize">–</button><button class="icon" data-close aria-label="Close">×</button></header>
        <div class="body">
          <p class="note">Pick a question, then insert a saved answer or an AI draft into its box. You review everything and submit it yourself; Sparrow never submits.</p>
          <section class="qs"></section>
          <section class="chat" aria-live="polite"></section>
        </div>
        <footer>
          <p class="err" hidden></p>
          <label class="consent"><input type="checkbox" class="ok-ai" /> <span>Send this page's text, its questions and my saved answers to AI through publik.</span></label>
          <form class="ask"><textarea rows="2" placeholder="Ask about this application, or say “help me answer question 2”"></textarea><button type="submit">Send</button></form>
        </footer>
      </aside>`;
    document.documentElement.append(host);
    const $ = (sel) => root.querySelector(sel);
    const panel = $(".panel");
    const fab = $(".fab");
    const qsBox = $(".qs");
    const chatBox = $(".chat");
    const errBox = $(".err");

    const s = {
      fields: page.fields(), // [{ el, prompt, limit }]
      answers: null, // the answer bank, loaded once
      drafts: {}, // index → text
      openIndex: null,
      messages: [],
      lastBox: null, // the last form box the student clicked into
      busy: false,
      show() {
        panel.hidden = false;
        fab.hidden = true;
      },
    };
    state = s;

    const onFocus = (e) => {
      const t = e.composedPath?.()[0] || e.target;
      if (host.contains(t) || !editable(t)) return;
      s.lastBox = t;
      const i = s.fields.findIndex((f) => f.el === t);
      if (i >= 0 && s.openIndex !== i) {
        s.openIndex = i;
        renderQuestions();
      }
    };
    document.addEventListener("focusin", onFocus, true);

    const error = (msg, link) => {
      errBox.hidden = !msg;
      errBox.innerHTML = msg ? esc(msg) + (link ? ` <a href="${esc(link)}" target="_blank" rel="noopener noreferrer">Open publik</a>` : "") : "";
    };

    async function loadAnswers() {
      if (s.answers) return s.answers;
      const r = await send({ type: "sparrow:answers" });
      if (!r?.ok) {
        error(r?.status === 401 ? "Connect Sparrow first: open the Sparrow menu in your toolbar." : r?.error?.message || "Couldn't load your answers.");
        return (s.answers = null);
      }
      return (s.answers = r.data.items || []);
    }

    // Saved answers that look like they fit the question, best first.
    const matches = (prompt) => {
      const q = new Set(norm(prompt).split(" ").filter((w) => w.length > 3));
      return (s.answers || [])
        .filter((a) => a.body?.trim())
        .map((a) => ({ a, score: norm(a.title + " " + a.body.slice(0, 300)).split(" ").filter((w) => q.has(w)).length }))
        .sort((x, y) => y.score - x.score)
        .slice(0, 4)
        .map((x) => x.a);
    };

    function renderQuestions() {
      if (!s.fields.length) {
        qsBox.innerHTML = `<p class="muted">No question boxes found on this page. Click into a box, then use the chat below and press Insert.</p>`;
        return;
      }
      qsBox.innerHTML = `<h3>Questions on this page</h3>` + s.fields
        .map((f, i) => {
          const opened = s.openIndex === i;
          const draft = s.drafts[i];
          const saved = opened ? matches(f.prompt) : [];
          return `<div class="q ${opened ? "open" : ""}" data-i="${i}">
            <button class="q__head" data-toggle="${i}"><span class="n">${i + 1}</span><span class="p">${esc(f.prompt.slice(0, 160))}</span>${f.limit ? `<span class="lim">${esc(f.limit)}</span>` : ""}</button>
            ${opened ? `<div class="q__body">
              ${draft != null ? `<textarea class="draft" data-draft="${i}" rows="7">${esc(draft)}</textarea>
                <div class="row"><span class="muted">${words(draft)} words</span><button class="btn" data-insert="${i}">Insert</button><button class="ghost" data-copy="${i}">Copy</button></div>` : ""}
              <div class="row"><button class="ghost" data-ai="${i}">${draft != null ? "Redraft with AI" : "Draft with AI"}</button></div>
              ${s.answers == null ? `<p class="muted">Loading your saved answers…</p>` : saved.length ? `<p class="lbl">Your saved answers</p>${saved.map((a) => `<div class="saved"><strong>${esc(a.title)}</strong><p>${esc(a.body.slice(0, 220))}${a.body.length > 220 ? "…" : ""}</p><button class="ghost" data-use="${i}" data-id="${esc(a.id)}">Use this one</button></div>`).join("")}` : `<p class="muted">No saved answers fit yet. Try “Draft with AI”, or add answers in Sparrow.</p>`}
            </div>` : ""}
          </div>`;
        })
        .join("");
    }

    function renderChat() {
      chatBox.innerHTML = s.messages
        .map((m) => `<div class="msg ${m.role}">${esc(m.content).replace(/\n/g, "<br>")}</div>`)
        .join("") + (s.busy ? `<div class="msg assistant busy"><span class="spin"></span> Thinking…</div>` : "");
      chatBox.scrollTop = chatBox.scrollHeight;
      if (s.messages.length) chatBox.lastElementChild?.scrollIntoView({ block: "nearest" });
    }

    async function ask(content, focus = s.openIndex) {
      if (s.busy) return;
      if (!$(".ok-ai").checked) return error("Check the box to send this to AI.");
      error("");
      s.messages.push({ role: "user", content });
      s.busy = true;
      renderChat();
      const r = await send({
        type: "sparrow:assist",
        payload: {
          url: location.href.slice(0, 2000),
          title: page.title(),
          pageText: page.pageText(),
          questions: s.fields.slice(0, 60).map((f, index) => ({ index, prompt: f.prompt.slice(0, 700), limit: f.limit })),
          focus: focus ?? null,
          messages: s.messages.slice(-20).map((m) => ({ role: m.role, content: m.content.slice(0, 6000) })),
        },
      });
      s.busy = false;
      if (!r?.ok) {
        s.messages.pop();
        renderChat();
        return error(r?.error?.message || "Something went wrong.", r?.error?.topUpUrl);
      }
      s.messages.push({ role: "assistant", content: r.data.reply });
      for (const d of r.data.drafts || []) s.drafts[d.index] = d.text;
      if (r.data.drafts?.length) s.openIndex = r.data.drafts[0].index;
      renderChat();
      renderQuestions();
    }

    function doInsert(i) {
      const f = s.fields[i];
      const text = s.drafts[i] ?? "";
      const target = f?.el?.isConnected ? f.el : s.lastBox;
      if (!target) return error("Click into the box you want to fill, then press Insert.");
      if (currentText(target) && currentText(target) !== text.trim() && !confirm("Replace what's already in this box?")) return;
      if (!insertInto(target, text)) error("That box is gone from the page. Click into the box you want, then press Insert.");
      else error("");
    }

    root.addEventListener("click", async (e) => {
      const t = e.target.closest("button");
      if (!t) return;
      if (t === fab) return s.show();
      if (t.matches("[data-close]")) return close();
      if (t.matches("[data-min]")) {
        panel.hidden = true;
        fab.hidden = false;
        return;
      }
      if (t.dataset.toggle != null) {
        const i = Number(t.dataset.toggle);
        s.openIndex = s.openIndex === i ? null : i;
        if (s.openIndex != null) s.fields[i]?.el?.scrollIntoView({ block: "center", behavior: "smooth" });
        renderQuestions();
        if (s.openIndex != null && !s.answers) loadAnswers().then(renderQuestions);
        return;
      }
      if (t.dataset.use != null) {
        const a = (s.answers || []).find((x) => x.id === t.dataset.id);
        if (a) s.drafts[Number(t.dataset.use)] = a.body;
        return renderQuestions();
      }
      if (t.dataset.ai != null) return ask(`Help me answer question ${Number(t.dataset.ai) + 1}.`, Number(t.dataset.ai));
      if (t.dataset.insert != null) return doInsert(Number(t.dataset.insert));
      if (t.dataset.copy != null) {
        await navigator.clipboard?.writeText(s.drafts[Number(t.dataset.copy)] || "").catch(() => {});
        t.textContent = "Copied";
        setTimeout(() => (t.textContent = "Copy"), 1400);
      }
    });
    root.addEventListener("input", (e) => {
      const i = e.target.dataset?.draft;
      if (i != null) s.drafts[Number(i)] = e.target.value;
    });
    // Keep keystrokes in the panel from reaching the page's own shortcuts.
    for (const type of ["keydown", "keyup", "keypress"]) root.addEventListener(type, (e) => e.stopPropagation());
    $(".ask").addEventListener("submit", (e) => {
      e.preventDefault();
      const box = $(".ask textarea");
      const text = box.value.trim();
      if (!text) return;
      box.value = "";
      ask(text);
    });
    $(".ask textarea").addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        $(".ask").requestSubmit();
      }
    });

    function close() {
      document.removeEventListener("focusin", onFocus, true);
      host.remove();
      state = null;
    }

    renderQuestions();
    renderChat();
    loadAnswers().then(renderQuestions);
    return s;
  }

  window.__sparrowHelper = { open, insertInto };

  const BIRD = '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M6 24 30 33 58 10 44 40 22 52 27 37Z" fill="currentColor"/><path d="M30 33 44 40 58 10Z" fill="currentColor" opacity=".55"/></svg>';
  const CSS = `
    :host { all: initial; }
    * { box-sizing: border-box; }
    [hidden] { display: none !important; }
    .panel { position: fixed; top: 12px; right: 12px; bottom: 12px; width: 380px; max-width: calc(100vw - 24px); display: flex; flex-direction: column;
      border-radius: 20px; overflow: hidden; color: #fff; font: 14px/1.45 system-ui, "Segoe UI", -apple-system, sans-serif;
      background: linear-gradient(170deg, #08205f 0%, #0f37a0 60%, #1a4fd0 100%);
      box-shadow: 0 30px 70px -20px rgba(2,10,50,.75), 0 0 0 1px rgba(255,255,255,.28), inset 0 1px 0 rgba(255,255,255,.35); animation: in .35s cubic-bezier(.165,.84,.44,1) both; }
    header { display: flex; align-items: center; gap: 8px; padding: 14px 14px 12px 16px; border-bottom: 1px solid rgba(255,255,255,.16); }
    header strong { font-weight: 700; }
    .sub { flex: 1; color: rgba(232,240,255,.75); font-size: 12px; }
    .mark, .fab { color: #fff; }
    .mark svg { width: 20px; height: 20px; display: block; }
    .icon { width: 28px; height: 28px; border: 0; border-radius: 8px; background: rgba(255,255,255,.12); color: #fff; font-size: 16px; line-height: 1; cursor: pointer; }
    .icon:hover { background: rgba(255,255,255,.22); }
    .body { flex: 1; overflow-y: auto; padding: 12px 14px; display: grid; gap: 12px; align-content: start; }
    .note, .muted { color: rgba(232,240,255,.78); font-size: 12.5px; margin: 0; }
    h3 { margin: 0 0 6px; font-size: 12px; letter-spacing: .04em; text-transform: uppercase; color: rgba(232,240,255,.7); }
    .q { border: 1px solid rgba(255,255,255,.18); border-radius: 12px; margin-bottom: 8px; background: rgba(255,255,255,.06); }
    .q.open { background: rgba(255,255,255,.1); border-color: rgba(255,255,255,.34); }
    .q__head { display: flex; gap: 8px; align-items: flex-start; width: 100%; padding: 10px 12px; border: 0; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
    .n { flex: none; display: grid; place-items: center; width: 20px; height: 20px; border-radius: 50%; background: #fff; color: #1a3aa3; font-size: 11px; font-weight: 700; }
    .p { flex: 1; }
    .lim { flex: none; font-size: 11px; padding: 1px 7px; border-radius: 999px; border: 1px solid rgba(255,255,255,.3); color: rgba(232,240,255,.85); }
    .q__body { padding: 0 12px 12px; display: grid; gap: 8px; }
    .lbl { margin: 4px 0 0; font-size: 12px; font-weight: 600; color: rgba(232,240,255,.8); }
    .saved { padding: 8px 10px; border-radius: 10px; background: rgba(0,0,0,.16); display: grid; gap: 4px; justify-items: start; }
    .saved p { margin: 0; font-size: 12.5px; color: rgba(232,240,255,.85); }
    textarea { width: 100%; resize: vertical; border-radius: 10px; border: 1px solid rgba(255,255,255,.3); background: rgba(3,12,48,.45); color: #fff; padding: 9px 11px; font: 13.5px/1.45 system-ui, "Segoe UI", sans-serif; }
    textarea:focus { outline: 2px solid #8fd0ff; outline-offset: 1px; }
    .row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .row .muted { flex: 1; }
    .btn, .ghost, .ask button { min-height: 32px; padding: 0 14px; border-radius: 999px; font: 700 13px system-ui, sans-serif; cursor: pointer; }
    .btn, .ask button { border: 0; background: #fff; color: #1a3aa3; }
    .ghost { border: 1px solid rgba(255,255,255,.4); background: transparent; color: #fff; }
    .btn:hover, .ask button:hover { filter: brightness(1.06); }
    .ghost:hover { background: rgba(255,255,255,.12); }
    .chat { display: grid; gap: 8px; }
    .msg { padding: 9px 12px; border-radius: 14px; max-width: 92%; font-size: 13.5px; }
    .msg.user { justify-self: end; background: #fff; color: #10287a; border-bottom-right-radius: 4px; }
    .msg.assistant { justify-self: start; background: rgba(255,255,255,.12); border: 1px solid rgba(255,255,255,.2); border-bottom-left-radius: 4px; }
    .busy { display: inline-flex; align-items: center; gap: 8px; }
    footer { padding: 10px 14px 14px; border-top: 1px solid rgba(255,255,255,.16); display: grid; gap: 8px; }
    .err { margin: 0; color: #ffd88a; font-size: 12.5px; }
    .err a { color: inherit; }
    .consent { display: flex; gap: 8px; align-items: flex-start; font-size: 12px; color: rgba(232,240,255,.85); cursor: pointer; }
    .consent input { margin-top: 2px; }
    .ask { display: flex; gap: 8px; align-items: flex-end; margin: 0; }
    .ask textarea { flex: 1; resize: none; }
    .spin { width: 14px; height: 14px; border: 2px solid #fff; border-right-color: transparent; border-radius: 50%; animation: spin .7s linear infinite; }
    .fab { position: fixed; right: 18px; bottom: 18px; width: 52px; height: 52px; border-radius: 50%; border: 0; cursor: pointer; display: grid; place-items: center;
      background: linear-gradient(160deg, #1f6bff, #2b7fff 60%, #8fe1ff); box-shadow: 0 14px 30px -10px rgba(2,10,50,.6), 0 0 0 1px rgba(255,255,255,.4); }
    .fab svg { width: 26px; height: 26px; }
    @keyframes in { from { opacity: 0; transform: translateX(24px); } }
    @keyframes spin { to { transform: rotate(360deg); } }
    @media (prefers-reduced-motion: reduce) { .panel { animation: none; } }
  `;
})();
