// The capture animation: a swarm of small cursor agents flies in, each one reading a part of the page (the title, the
// dates, who can apply, the cost, the form's questions), then carries what it read into Sparrow's card in the corner.
// It is only a picture drawn over the page: it never clicks, moves or changes anything on the page, and the real
// capture runs at the same time. Esc, a click or a scroll skips it; it's off for people who prefer reduced motion.
(() => {
  if (window.__sparrowSwarm) return;

  const T = 2800; // the whole show, in ms
  const WORK_UNTIL = 1750; // agents read until here, then carry their pieces to the card
  const EASE = "cubic-bezier(.22,1,.36,1)";
  const CURSOR =
    '<svg viewBox="0 0 22 22" aria-hidden="true"><path d="M3.5 2.2v15.6l4.2-3.7 2.9 6.6 2.7-1.2-2.9-6.4h5.7z" fill="#fff" stroke="#0b2a7a" stroke-width="1.4" stroke-linejoin="round"/></svg>';

  // What each agent does, read from the page's own words. Labels say what the agent is doing, never what it "found".
  const DATE = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+\d{1,2}\b|\b\d{1,2}\/\d{1,2}\/\d{2,4}\b|\b20\d\d-\d\d-\d\d\b/i;
  const RULES = [
    ["Checking dates", (t) => /\b(deadlines?|due|apply by|closes?|applications? open)\b/i.test(t) || DATE.test(t), 2],
    ["Who can apply", (t) => /\b(eligib\w*|grades? \d+|high school|rising|ages? \d+|juniors?|seniors?|sophomores?|freshm[ae]n)\b/i.test(t), 1],
    ["Cost & aid", (t) => /\$\s?\d|\b(free|stipend|tuition|fees?|cost|financial aid)\b/i.test(t), 1],
    ["What to send", (t) => /\b(essays?|transcripts?|recommendations?|letters?|r[ée]sum[ée]s?|portfolio|requirements?)\b/i.test(t), 1],
  ];

  const inView = (r) => r.width >= 24 && r.height >= 10 && r.bottom > 8 && r.right > 8 && r.top < innerHeight - 8 && r.left < innerWidth - 8;
  const clamp = (r) => {
    const left = Math.max(6, r.left);
    const top = Math.max(6, r.top);
    return { left, top, width: Math.min(innerWidth - 6, r.right) - left, height: Math.min(innerHeight - 6, r.bottom) - top };
  };
  const overlaps = (a, b) => !(a.left + a.width < b.left || b.left + b.width < a.left || a.top + a.height < b.top || b.top + b.height < a.top);
  const ours = (el) => !!el.closest("#sparrow-capture-root, #sparrow-helper-root, [aria-hidden=true]");

  /** Up to `max` visible parts of the page for agents to read, with what each agent is doing there. */
  function findTargets(fields = [], max = 9) {
    const out = [];
    const add = (el, label) => {
      if (out.length >= max || !el || ours(el)) return false;
      const raw = el.getBoundingClientRect();
      if (!inView(raw)) return false;
      const rect = clamp(raw);
      if (rect.width < 24 || rect.height < 10 || rect.width * rect.height > innerWidth * innerHeight * 0.3) return false;
      if (out.some((o) => overlaps(o.rect, rect))) return false;
      out.push({ rect, label });
      return true;
    };
    for (const el of document.querySelectorAll("h1, [role=heading][aria-level='1'], h2")) if (add(el, "Reading the title")) break;
    const used = new Map();
    let looked = 0;
    for (const el of document.querySelectorAll("p, li, dt, dd, td, th, label, h3, h4, strong, b, span, time")) {
      if (out.length >= max - 2 || ++looked > 3000) break;
      if (el.childElementCount > 4) continue;
      const t = (el.textContent || "").replace(/\s+/g, " ").trim();
      if (t.length < 16 || t.length > 260) continue; // a short heading ("Requirements") isn't the part to read
      const rule = RULES.find(([label, test, cap]) => (used.get(label) || 0) < cap && test(t));
      if (rule && add(el, rule[0])) used.set(rule[0], (used.get(rule[0]) || 0) + 1);
    }
    fields.slice(0, 3).forEach((el, i) => add(el, `Question ${i + 1}`));
    // The page's biggest apply button, not a small menu link.
    const buttons = [...document.querySelectorAll("a, button")]
      .filter((el) => {
        const t = (el.textContent || "").trim();
        return t.length < 40 && /\b(apply|register|sign up|start (your )?application)\b/i.test(t);
      })
      .map((el) => {
        const r = el.getBoundingClientRect();
        return { el, area: r.width * r.height };
      })
      .sort((a, b) => b.area - a.area);
    for (const { el } of buttons) if (add(el, "How to apply")) break;
    for (const el of document.querySelectorAll("p, li, img, h3")) {
      if (out.length >= Math.min(max, 6)) break;
      add(el, "Reading");
    }
    // A page with nothing to point at: the agents still read a few spots in the middle.
    if (!out.length) {
      const w = Math.min(420, innerWidth * 0.5);
      for (let i = 0; i < 4; i++) out.push({ rect: { left: innerWidth / 2 - w / 2, top: innerHeight * (0.2 + i * 0.15), width: w, height: 28 }, label: "Reading" });
    }
    return out;
  }

  /**
   * Plays the swarm in `layer` (inside Sparrow's shadow root) and flies the pieces into `card`.
   * Returns { ended, skip, park, release }: park() leaves a few agents waiting on the card until the save finishes.
   */
  function play({ layer, card, targets }) {
    const anims = [];
    let finished = false;
    let resolveEnd;
    const ended = new Promise((r) => (resolveEnd = r));
    const make = (cls, parent = layer) => {
      const d = document.createElement("div");
      d.className = cls;
      parent.append(d);
      return d;
    };
    const run = (node, frames, opts) => {
      const a = node.animate(frames, { duration: T, fill: "both", easing: "linear", ...opts });
      anims.push(a);
      return a;
    };
    const at = (ms) => Math.min(1, Math.max(0, ms / T));
    const W = innerWidth;
    const H = innerHeight;
    const dockBox = card.getBoundingClientRect();
    const dock = { x: dockBox.left + Math.min(dockBox.width, 320) / 2, y: dockBox.top + 28 };

    const dim = make("sw-dim");
    run(dim, [{ opacity: 0 }, { opacity: 1, offset: at(260) }, { opacity: 1, offset: at(2250) }, { opacity: 0 }]);
    const beam = make("sw-beam");
    run(beam, [{ transform: "translateY(-90px)", opacity: 0 }, { opacity: 1, offset: 0.04 }, { transform: `translateY(${H}px)`, opacity: 0.85, offset: at(1150) }, { transform: `translateY(${H}px)`, opacity: 0 }], {
      easing: "cubic-bezier(.45,0,.25,1)",
    });
    const glow = make("glow", card);
    const landings = [];

    targets.forEach((t, i) => {
      const { rect } = t;
      const start = 90 + i * 70;
      const arrive = start + 700;
      const build = WORK_UNTIL + i * 45;
      const land = build + 620;
      landings.push(land);
      // Where the agent comes from: around the edges of the window.
      const side = i % 4;
      const sx = side === 0 ? -40 : side === 1 ? W + 40 : W * (0.15 + Math.random() * 0.7);
      const sy = side === 2 ? -40 : side === 3 ? H + 40 : H * (0.15 + Math.random() * 0.7);
      const tx = rect.left + Math.min(Math.max(8, rect.width - 14), 10 + Math.random() * Math.max(0, rect.width - 40));
      const ty = rect.top + Math.min(rect.height - 4, Math.max(4, rect.height * 0.5));
      const mx = (sx + tx) / 2 + (Math.random() - 0.5) * 260;
      const my = (sy + ty) / 2 + (Math.random() - 0.5) * 200;
      const hop = (dx) => `translate(${Math.min(rect.left + rect.width - 10, Math.max(rect.left + 2, tx + dx))}px, ${ty + (Math.random() - 0.5) * Math.min(12, rect.height / 2)}px)`;

      // The box the agent reads: drawn from its middle when the agent lands, with a scan line, gone when it's carried off.
      const box = make("sw-box");
      Object.assign(box.style, { left: rect.left + "px", top: rect.top + "px", width: rect.width + "px", height: rect.height + "px" });
      make("sw-box__scan", box);
      // ...then, when it's read, the box closes into a small pill in its middle.
      const shut = `inset(${rect.height / 2}px ${rect.width / 2}px round 6px)`;
      const open = "inset(0px 0px round 6px)";
      const pill = `inset(${Math.max(0, (rect.height - 14) / 2)}px ${Math.max(0, (rect.width - 64) / 2)}px round 999px)`;
      run(box, [
        { clipPath: shut, opacity: 0 },
        { clipPath: shut, opacity: 0, offset: at(arrive - 80), easing: EASE },
        { clipPath: open, opacity: 1, offset: at(arrive + 280) },
        { clipPath: open, opacity: 1, offset: at(build), easing: "cubic-bezier(.6,0,.3,1)" },
        { clipPath: pill, opacity: 1, offset: at(build + 260) },
        { clipPath: pill, opacity: 0, offset: at(build + 290) },
        { clipPath: pill, opacity: 0 },
      ]);

      // What the agent read, as a small glowing pill (never a copy of the page), carried into the card.
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const chip = make("sw-chip");
      Object.assign(chip.style, { left: cx - 32 + "px", top: cy - 7 + "px" });
      const dx = dock.x - cx;
      const dy = dock.y - cy;
      const lift = build + 260;
      run(chip, [
        { transform: "none", opacity: 0 },
        { transform: "none", opacity: 0, offset: at(lift - 20) },
        { transform: "none", opacity: 1, offset: at(lift), easing: "cubic-bezier(.5,0,.2,1)" },
        { transform: `translate(${dx}px, ${dy}px) scale(.8)`, opacity: 1, offset: at(land) },
        { transform: `translate(${dx}px, ${dy}px) scale(.3)`, opacity: 0, offset: at(land + 100) },
        { transform: `translate(${dx}px, ${dy}px) scale(.3)`, opacity: 0 },
      ]);

      const agent = make("sw-agent");
      agent.innerHTML = CURSOR;
      const tag = make(tx > W - 170 ? "sw-tag sw-tag--left" : "sw-tag", agent);
      tag.textContent = t.label;
      run(agent, [
        { transform: `translate(${sx}px, ${sy}px) scale(.6)`, opacity: 0 },
        { transform: `translate(${sx}px, ${sy}px) scale(.6)`, opacity: 0, offset: at(start), easing: "cubic-bezier(.3,0,.6,1)" },
        { transform: `translate(${mx}px, ${my}px) scale(1)`, opacity: 1, offset: at(start + 360), easing: EASE },
        { transform: `translate(${tx}px, ${ty}px)`, opacity: 1, offset: at(arrive), easing: "ease-in-out" },
        { transform: hop(34), opacity: 1, offset: at(arrive + (build - arrive) * 0.4), easing: "ease-in-out" },
        { transform: hop(-18), opacity: 1, offset: at(arrive + (build - arrive) * 0.75), easing: "ease-in-out" },
        { transform: `translate(${tx}px, ${ty}px)`, opacity: 1, offset: at(build), easing: "ease-in-out" },
        // It picks up the pill at its right end and carries it to the card.
        { transform: `translate(${cx + 26}px, ${cy}px)`, opacity: 1, offset: at(lift), easing: "cubic-bezier(.5,0,.2,1)" },
        { transform: `translate(${dock.x + 21}px, ${dock.y}px) scale(.8)`, opacity: 1, offset: at(land) },
        { transform: `translate(${dock.x + 21}px, ${dock.y}px) scale(.4)`, opacity: 0, offset: at(land + 120) },
        { transform: `translate(${dock.x + 21}px, ${dock.y}px) scale(.4)`, opacity: 0 },
      ]);
      run(tag, [
        { opacity: 0, transform: "translateY(4px)" },
        { opacity: 0, transform: "translateY(4px)", offset: at(arrive), easing: EASE },
        { opacity: 1, transform: "none", offset: at(arrive + 220) },
        { opacity: 1, transform: "none", offset: at(build) },
        { opacity: 0, transform: "none", offset: at(build + 140) },
        { opacity: 0, transform: "none" },
      ]);
    });

    // The card brightens while the pieces land in it.
    landings.sort((a, b) => a - b);
    const first = landings[0] ?? WORK_UNTIL + 600;
    const last = landings.at(-1) ?? first;
    run(glow, [
      { opacity: 0 },
      { opacity: 0, offset: at(first - 40) },
      { opacity: 0.9, offset: at(first + 20) },
      { opacity: 0.55, offset: at((first + last) / 2 + 20) },
      { opacity: 0.9, offset: at(last + 20) },
      { opacity: 0, offset: at(last + 300) },
      { opacity: 0 },
    ]);

    const clear = () => {
      if (finished) return;
      finished = true;
      for (const a of anims) a.cancel();
      layer.replaceChildren();
      glow.remove();
      stopListening();
      resolveEnd();
    };
    const skip = () => clear();
    // Anything the student does ends the show at once; the page itself still gets the click, key or scroll.
    // Only the page's own scrolling counts (not a carousel scrolling itself), so window scroll isn't captured.
    const onKey = (e) => e.key === "Escape" && skip();
    const listeners = [
      ["keydown", onKey, true],
      ["pointerdown", skip, true],
      ["wheel", skip, true],
      ["touchmove", skip, true],
      ["scroll", skip, false],
    ];
    for (const [type, fn, capture] of listeners) window.addEventListener(type, fn, { capture, passive: true });
    function stopListening() {
      for (const [type, fn, capture] of listeners) window.removeEventListener(type, fn, { capture });
    }
    Promise.all(anims.map((a) => a.finished.catch(() => {}))).then(clear);
    // Animations can stall in a tab the browser treats as hidden; the card never waits on them for long.
    const failsafe = setTimeout(clear, T + 700);
    ended.then(() => clearTimeout(failsafe));

    let perched = [];
    return {
      ended,
      skip,
      /** A few agents wait on top of the card while the save finishes. */
      park() {
        if (perched.length) return;
        const box = card.getBoundingClientRect();
        if (!box.width) return;
        perched = [0, 1, 2].map((i) => {
          const p = document.createElement("div");
          p.className = "sw-perch";
          p.innerHTML = CURSOR;
          Object.assign(p.style, { left: box.left + 28 + i * 24 + "px", top: box.top - 15 + "px", animationDelay: i * 0.18 + "s" });
          layer.append(p);
          p.animate([{ opacity: 0, transform: "translateY(-10px)" }, { opacity: 1, transform: "none" }], { duration: 260, delay: i * 70, fill: "backwards", easing: EASE });
          return p;
        });
      },
      /** The waiting agents fly off (the save is done or failed). */
      release() {
        for (const [i, p] of perched.entries()) {
          const a = p.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: `translate(${20 + i * 14}px, -60px) rotate(-20deg)` }], { duration: 420, delay: i * 60, fill: "forwards", easing: "cubic-bezier(.5,0,.75,0)" });
          a.finished.then(() => p.remove(), () => p.remove());
        }
        perched = [];
      },
    };
  }

  const CSS = `
    .swarm { position: fixed; inset: 0; pointer-events: none; overflow: hidden; }
    .sw-dim { position: absolute; inset: 0; background:
      radial-gradient(120% 90% at 50% 45%, rgba(10,30,90,0) 45%, rgba(6,18,60,.30) 100%),
      linear-gradient(rgba(31,107,255,.05), rgba(31,107,255,.05)); }
    .sw-beam { position: absolute; left: 0; right: 0; top: 0; height: 90px;
      background: linear-gradient(to bottom, rgba(79,163,255,0), rgba(79,163,255,.10) 75%, rgba(143,208,255,.85) 98%, #fff 100%);
      box-shadow: 0 2px 16px rgba(79,163,255,.75); }
    .sw-box { position: absolute; border-radius: 6px; overflow: hidden; border: 1.5px solid rgba(143,208,255,.95); background: rgba(43,127,255,.10);
      box-shadow: 0 0 0 3px rgba(43,127,255,.14), 0 0 22px rgba(79,163,255,.45); }
    .sw-box__scan { position: absolute; left: 0; right: 0; top: -45%; height: 45%;
      background: linear-gradient(to bottom, rgba(143,208,255,0), rgba(143,208,255,.38)); animation: sw-scan .9s linear infinite; }
    .sw-chip { position: absolute; width: 64px; height: 14px; border-radius: 999px; background: linear-gradient(90deg, #fff, #d9f0ff);
      box-shadow: 0 0 0 1px rgba(143,208,255,.9), 0 0 16px rgba(79,163,255,.85), 0 4px 10px rgba(2,10,50,.25); }
    .sw-agent { position: absolute; left: 0; top: 0; width: 22px; height: 22px; will-change: transform, opacity;
      filter: drop-shadow(0 0 6px rgba(79,163,255,.95)) drop-shadow(0 3px 6px rgba(2,10,50,.45)); }
    .sw-agent svg, .sw-perch svg { width: 100%; height: 100%; display: block; }
    .sw-tag { position: absolute; left: 16px; top: 18px; white-space: nowrap; padding: 3px 8px; border-radius: 999px;
      font: 600 11px/1.25 system-ui, "Segoe UI", -apple-system, sans-serif; letter-spacing: .1px; color: #fff;
      background: linear-gradient(135deg, #1f6bff, #4fb3ff); box-shadow: 0 4px 12px rgba(2,10,50,.35), inset 0 1px 0 rgba(255,255,255,.35); }
    .sw-tag--left { left: auto; right: 10px; }
    .sw-perch { position: absolute; width: 16px; height: 16px; animation: sw-bob 1.1s ease-in-out infinite alternate;
      filter: drop-shadow(0 0 5px rgba(79,163,255,.9)) drop-shadow(0 2px 4px rgba(2,10,50,.4)); }
    .glow { position: absolute; inset: 0; border-radius: inherit; pointer-events: none; opacity: 0;
      box-shadow: inset 0 0 0 2px rgba(143,208,255,.9), 0 0 36px rgba(79,163,255,.85); }
    @keyframes sw-scan { to { transform: translateY(330%); } }
    @keyframes sw-bob { to { transform: translateY(-5px) rotate(-8deg); } }
  `;

  window.__sparrowSwarm = { findTargets, play, CSS };
})();
