// Sparrow's application helper: a panel on the right of an application page, opened only by the student (the toolbar
// menu, Alt+Shift+A, or "Help me answer" after saving a page). It lists the page's questions, shows the student's saved
// answers, drafts with AI from those answers when asked, and puts the text the student picks into the box they choose.
// "Fill this page for review" fills the page's empty boxes at once (profile basics, saved answers, AI drafts), marks each
// one, and stops so the student reads them. It never clicks buttons, ticks boxes, uploads, pays or submits, never
// overwrites what the student already typed, and fills nothing until the student presses Insert or Fill.
(() => {
  if (window.__sparrowHelper) return;

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const send = (message) => chrome.runtime.sendMessage(message).catch(() => ({ ok: false, status: 0, error: { message: "Sparrow was updated. Reload this page and try again." } }));
  const words = (s) => (String(s || "").trim().match(/\S+/g) || []).length;
  const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

  /** Puts text into a form box (or picks a dropdown option) the way a person would, so the page's own scripts notice.
   *  Never submits. `quiet` skips scrolling and the flash, for filling a whole page. */
  function insertInto(el, text, { quiet = false } = {}) {
    if (!el?.isConnected) return false;
    if (!quiet) el.scrollIntoView({ block: "center", behavior: "smooth" });
    if (el.tagName === "TEXTAREA" || el.tagName === "INPUT" || el.tagName === "SELECT") {
      const proto = { TEXTAREA: HTMLTextAreaElement, INPUT: HTMLInputElement, SELECT: HTMLSelectElement }[el.tagName].prototype;
      if (!quiet) el.focus();
      Object.getOwnPropertyDescriptor(proto, "value").set.call(el, text);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    } else {
      // Rich-text boxes: select what's there and type over it.
      el.focus({ preventScroll: quiet });
      const range = document.createRange();
      range.selectNodeContents(el);
      const sel = getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      if (!document.execCommand("insertText", false, text)) el.textContent = text;
    }
    if (!quiet) {
      const before = el.style.outline;
      el.style.outline = "3px solid #2b7fff";
      setTimeout(() => (el.style.outline = before), 1600);
    }
    return true;
  }
  const currentText = (el) => (el?.tagName === "TEXTAREA" || el?.tagName === "INPUT" ? el.value : el?.innerText || "").trim();
  const isEmpty = (el) => (el.tagName === "SELECT" ? !el.value || el.selectedIndex <= 0 : !currentText(el));

  // Boxes filled by "Fill this page" keep a dashed outline until the student types in them, undoes them, or closes Sparrow.
  const marked = new Map(); // el → the outline it had
  const mark = (el) => {
    if (!marked.has(el)) marked.set(el, [el.style.outline, el.style.outlineOffset]);
    el.style.outline = "2px dashed #2b7fff";
    el.style.outlineOffset = "2px";
  };
  const unmark = (el) => {
    if (!marked.has(el)) return;
    [el.style.outline, el.style.outlineOffset] = marked.get(el);
    marked.delete(el);
  };
  document.addEventListener("input", (e) => e.isTrusted && unmark(e.target), true);
  document.addEventListener("change", (e) => e.isTrusted && e.target?.tagName === "SELECT" && unmark(e.target), true);

  // What goes into a profile box, from the student's Sparrow profile. Null when Sparrow doesn't know it.
  const CLASS_NAME = { 9: "freshman", 10: "sophomore", 11: "junior", 12: "senior" };
  function profileValue(field, p) {
    const { el, kind } = field;
    if (el.tagName === "SELECT") {
      const opts = [...el.options].filter((o) => !o.disabled && o.value !== "");
      const low = (t) => String(t || "").trim().toLowerCase();
      let hit;
      if (kind === "state" && p.stateCode) hit = opts.find((o) => [o.text, o.value].some((t) => low(t) === low(p.state) || low(t) === low(p.stateCode)));
      if (kind === "grade" && p.grade) {
        const re = new RegExp(`\\b${p.grade}(th)?\\b|\\b${CLASS_NAME[p.grade]}\\b`, "i");
        hit = opts.find((o) => re.test(o.text));
      }
      if (kind === "gradYear" && p.gradYear) hit = opts.find((o) => o.text.includes(String(p.gradYear)) || o.value === String(p.gradYear));
      return hit ? { value: hit.value, shown: hit.text.trim() } : null;
    }
    const v = { email: p.email, firstName: p.firstName, lastName: p.lastName, fullName: p.fullName, grade: p.grade, gradYear: p.gradYear, state: p.state }[kind];
    if (v == null || v === "") return null;
    if (el.type === "number" && !/^\d+$/.test(String(v))) return null;
    return { value: String(v), shown: String(v) };
  }

  // Whether a draft is longer than the question allows ("200 words", "1500 characters").
  function overLimit(text, limit) {
    const m = /^(\d[\d,]*) (words|characters)$/.exec(limit || "");
    if (!m) return false;
    const n = Number(m[1].replace(/,/g, ""));
    return m[2] === "words" ? words(text) > n : text.length > n;
  }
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
          <section class="fill">
            <button class="btn wide" data-fill>Fill this page for review</button>
            <p class="note">Fills the empty boxes with your profile, your saved answers and AI drafts, then stops so you can read each one. It never ticks boxes, uploads files, pays or submits. Or pick one question below and insert an answer.</p>
            <div class="report" aria-live="polite" hidden></div>
          </section>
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
    const reportBox = $(".report");

    const s = {
      report: null, // what the last "Fill this page" did: [{ el, prompt, status, source, shown, prev, notes, over }]
      filling: null, // a status line while filling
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
    const scored = (prompt) => {
      const q = new Set(norm(prompt).split(" ").filter((w) => w.length > 3));
      return (s.answers || [])
        .filter((a) => a.body?.trim())
        .map((a) => ({ a, score: new Set(norm(a.title + " " + a.body.slice(0, 300)).split(" ").filter((w) => q.has(w))).size }))
        .sort((x, y) => y.score - x.score);
    };
    const matches = (prompt) => scored(prompt).slice(0, 4).map((x) => x.a);
    // A saved answer close enough to use without AI: it shares at least three distinct words with the question.
    const strongMatch = (prompt) => {
      const [best] = scored(prompt);
      return best && best.score >= 3 ? best.a : null;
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
      const r = await send({ type: "sparrow:assist", payload: payload(focus) });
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

    function payload(focus) {
      return {
        url: location.href.slice(0, 2000),
        title: page.title(),
        pageText: page.pageText(),
        questions: s.fields.slice(0, 60).map((f, index) => ({ index, prompt: f.prompt.slice(0, 700), limit: f.limit })),
        focus: focus ?? null,
        messages: s.messages.slice(-20).map((m) => ({ role: m.role, content: m.content.slice(0, 6000) })),
      };
    }

    /** "Fill this page for review": fills only empty boxes, marks each, and reports what it did. Never submits. */
    async function fill(useAi) {
      if (s.filling || s.busy) return null;
      error("");
      s.filling = "Reading the page…";
      renderReport();
      s.fields = page.fields();
      const profileFields = page.profileFields?.() || [];
      const [answers, prof] = await Promise.all([loadAnswers(), send({ type: "sparrow:fill-profile" })]);
      if (answers == null) {
        s.filling = null;
        renderReport();
        return null;
      }
      const profile = prof?.ok ? prof.data : {};
      const report = [];
      const handled = new Set();

      // 1. Name, email, grade, graduation year and state, from the student's Sparrow profile.
      for (const f of profileFields) {
        handled.add(f.el);
        if (!isEmpty(f.el)) {
          report.push({ el: f.el, prompt: f.prompt, status: "kept" });
          continue;
        }
        const v = profileValue(f, profile);
        if (!v) {
          report.push({ el: f.el, prompt: f.prompt, status: "left", why: f.el.tagName === "SELECT" ? "No option matched your profile" : "Not in your Sparrow profile" });
          continue;
        }
        const prev = f.el.value;
        if (insertInto(f.el, v.value, { quiet: true })) {
          mark(f.el);
          report.push({ el: f.el, prompt: f.prompt, status: "filled", source: "Your profile", shown: v.shown, prev });
        }
      }

      // 2. The questions: AI drafts from the saved answers (when the student allowed AI), or a close saved answer.
      const qs = s.fields.map((f, index) => ({ ...f, index })).filter((f) => !handled.has(f.el));
      const empty = qs.filter((f) => isEmpty(f.el));
      for (const f of qs) if (!isEmpty(f.el)) report.push({ el: f.el, prompt: f.prompt, status: "kept" });
      const texts = {};
      const sources = {};
      let aiFailed = false;
      if (empty.length && useAi) {
        s.filling = `Drafting ${empty.length} answer${empty.length === 1 ? "" : "s"} from your saved answers…`;
        renderReport();
        s.messages.push({ role: "user", content: "Fill this page for review: draft the empty questions from my saved answers." });
        s.busy = true;
        renderChat();
        const r = await send({ type: "sparrow:assist", payload: { ...payload(null), fill: empty.map((f) => f.index) } });
        s.busy = false;
        if (!r?.ok) {
          s.messages.pop();
          aiFailed = true;
          error(r?.error?.message || "The AI drafts didn't come back.", r?.error?.topUpUrl);
        } else {
          s.messages.push({ role: "assistant", content: r.data.reply });
          for (const d of r.data.drafts || []) {
            texts[d.index] = d.text;
            const used = (s.answers || []).find((a) => d.usedAnswerIds?.includes(a.id));
            sources[d.index] = used ? `AI draft from “${used.title}”` : "AI draft";
          }
        }
        renderChat();
      }
      for (const f of empty) {
        if (texts[f.index] == null) {
          const saved = strongMatch(f.prompt);
          if (saved) {
            texts[f.index] = saved.body;
            sources[f.index] = `Saved answer “${saved.title}”`;
          }
        }
        const text = texts[f.index];
        if (text == null) {
          report.push({ el: f.el, prompt: f.prompt, status: "left", why: useAi && !aiFailed ? "Nothing in your saved answers fits" : "Check the AI box below to draft it" });
          continue;
        }
        if (insertInto(f.el, text, { quiet: true })) {
          mark(f.el);
          s.drafts[f.index] = text;
          report.push({ el: f.el, prompt: f.prompt, status: "filled", source: sources[f.index], shown: text, prev: "", notes: /\[[^\]]{3,}\]/.test(text), over: overLimit(text, f.limit) });
        }
      }

      s.report = report;
      s.filling = null;
      renderReport();
      renderQuestions();
      $(".body").scrollTop = 0;
      const first = report.find((x) => x.status === "filled");
      first?.el.scrollIntoView({ block: "center", behavior: "smooth" });
      return report.map(({ prompt, status, source }) => ({ prompt, status, source: source || null }));
    }

    function undo(item) {
      if (item.status !== "filled" || !item.el.isConnected) return;
      insertInto(item.el, item.prev ?? "", { quiet: true });
      unmark(item.el);
      item.status = "undone";
    }

    function renderReport() {
      const fillBtn = $("[data-fill]");
      fillBtn.disabled = !!s.filling;
      fillBtn.textContent = s.filling ? "Filling…" : s.report ? "Fill empty boxes again" : "Fill this page for review";
      if (s.filling) {
        reportBox.hidden = false;
        reportBox.innerHTML = `<p class="muted busy"><span class="spin"></span> ${esc(s.filling)}</p>`;
        return;
      }
      if (!s.report) return void (reportBox.hidden = true);
      const filled = s.report.filter((x) => x.status === "filled");
      const left = s.report.filter((x) => x.status === "left");
      const kept = s.report.filter((x) => x.status === "kept").length;
      const row = (x) => {
        const k = s.report.indexOf(x);
        const flags = [x.notes ? `<span class="flag">Has [notes] for you to fill in</span>` : "", x.over ? `<span class="flag">Over the limit</span>` : ""].join("");
        return `<div class="fr"><div class="fr__top"><span class="tag">${esc(x.source)}</span><button class="link" data-show="${k}">Show</button><button class="link" data-undo="${k}">Undo</button></div>
          <p class="fr__q">${esc(x.prompt.slice(0, 120))}</p>${x.el.tagName === "SELECT" || x.shown.length < 60 ? `<p class="fr__v">${esc(x.shown)}</p>` : ""}${flags}</div>`;
      };
      reportBox.hidden = false;
      reportBox.innerHTML = `
        <p class="sum"><strong>${filled.length ? `Filled ${filled.length} box${filled.length === 1 ? "" : "es"}.` : "Nothing was filled."}</strong>
          ${filled.length ? "They have a dashed blue outline on the page. Read each one, fix what's off, then submit it yourself." : ""}</p>
        ${filled.map(row).join("")}
        ${left.length ? `<p class="lbl">Left for you</p>${left.map((x) => `<div class="fr left"><button class="link" data-show="${s.report.indexOf(x)}">${esc(x.prompt.slice(0, 120))}</button><span class="muted">${esc(x.why)}</span></div>`).join("")}` : ""}
        ${kept ? `<p class="muted">Kept ${kept} box${kept === 1 ? "" : "es"} you'd already filled in.</p>` : ""}
        <p class="muted">Sparrow didn't tick any boxes, upload anything or submit.</p>
        ${filled.length ? `<button class="ghost" data-undo-all>Undo all</button>` : ""}`;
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
      if (t.matches("[data-fill]")) return fill($(".ok-ai").checked);
      if (t.dataset.show != null) {
        const el = s.report?.[Number(t.dataset.show)]?.el;
        if (el?.isConnected) {
          el.scrollIntoView({ block: "center", behavior: "smooth" });
          el.focus({ preventScroll: true });
        }
        return;
      }
      if (t.dataset.undo != null) {
        const item = s.report?.[Number(t.dataset.undo)];
        if (item) undo(item);
        if (item) s.report.splice(s.report.indexOf(item), 1);
        return renderReport();
      }
      if (t.matches("[data-undo-all]")) {
        for (const item of s.report || []) undo(item);
        s.report = null;
        return renderReport();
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
      for (const el of [...marked.keys()]) unmark(el);
      host.remove();
      state = null;
    }

    s.fill = fill;
    renderQuestions();
    renderChat();
    loadAnswers().then(renderQuestions);
    return s;
  }

  // Visible only to the extension's own scripts (and its tests), never to the page.
  window.__sparrowHelper = { open, insertInto, fill: (useAi) => state?.fill(useAi) ?? null };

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
    .fill { display: grid; gap: 8px; padding: 12px; border-radius: 14px; background: rgba(255,255,255,.08); border: 1px solid rgba(255,255,255,.22); }
    .wide { width: 100%; min-height: 40px; font-size: 14px; }
    .btn:disabled { opacity: .7; cursor: progress; }
    .report { display: grid; gap: 8px; }
    .sum { margin: 0; font-size: 13px; }
    .fr { padding: 8px 10px; border-radius: 10px; background: rgba(0,0,0,.18); display: grid; gap: 3px; }
    .fr.left { background: rgba(255,200,97,.1); border: 1px solid rgba(255,200,97,.3); }
    .fr__top { display: flex; gap: 10px; align-items: center; }
    .fr__top .tag { flex: 1; }
    .tag { font-size: 11px; font-weight: 700; color: #8fd0ff; }
    .fr__q { margin: 0; font-size: 12.5px; color: rgba(232,240,255,.9); }
    .fr__v { margin: 0; font-size: 12.5px; font-weight: 600; }
    .flag { font-size: 11.5px; color: #ffd88a; }
    .link { border: 0; background: none; padding: 0; color: #fff; font: 600 12px system-ui, sans-serif; text-decoration: underline; cursor: pointer; text-align: left; }
    .busy.muted { display: flex; }
    @keyframes in { from { opacity: 0; transform: translateX(24px); } }
    @keyframes spin { to { transform: rotate(360deg); } }
    @media (prefers-reduced-motion: reduce) { .panel { animation: none; } }
  `;
})();
