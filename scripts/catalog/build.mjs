// npm run catalog:build — builds Find more (server/catalog/catalog.json) from the sources in scripts/catalog/sources:
//   *.txt               curated lists, one per line: name | organization | official URL | type | interests | attributes
//   directories.json    entries from official national directories (state chapters, regional fairs and competitions)
// Every entry's page is fetched first. Pages that turn plain requests away or draw themselves with JavaScript are read
// again in headless Chrome, and a curated entry whose page has moved is tried at its site's home page. Only pages that
// answer, are web pages, and name the program are kept. The page's own description becomes the entry's blurb, and a
// deadline is kept only with the sentence it was read from. Results are cached for two weeks in scripts/catalog/.cache.
// Flags: --fresh (ignore the cache), --only=<text> (just entries whose name contains it), --limit=<n>, --no-chrome.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { findAcceptanceRate } from "../../shared/acceptance.mjs";

const ROOT = path.resolve(fileURLToPath(new URL("../../", import.meta.url)));
const SOURCES = path.join(ROOT, "scripts/catalog/sources");
const CACHE = path.join(ROOT, "scripts/catalog/.cache/checks.json");
const OUT = path.join(ROOT, "server/catalog/catalog.json");
const REPORT = path.join(ROOT, "scripts/catalog/report.md");
// An honest, generic agent: says it is a link check, names no person or project.
const UA = "Mozilla/5.0 (compatible; opportunity-link-check/1.0)";
const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, "").split("=")).map(([k, v]) => [k, v ?? true]));
const TODAY = new Date();
const todayIso = TODAY.toISOString().slice(0, 10);

const TYPES = ["program", "competition", "internship", "research", "scholarship", "award", "volunteering", "club", "job"];
const INTERESTS = ["medicine", "biology", "computing", "engineering", "math", "environment", "business", "policy", "writing", "arts", "music", "education", "service"];
const STATES = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut", DE: "Delaware",
  DC: "District of Columbia", FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa",
  KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota",
  MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey",
  NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon",
  PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah",
  VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming", PR: "Puerto Rico",
};

// ---------- reading the sources ----------

const slug = (s) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);

function parseAttributes(text = "") {
  const out = { grades: [9, 10, 11, 12], cost: null, format: null, states: [], tags: [] };
  for (const token of text.split(/\s+/).filter(Boolean)) {
    let m;
    if ((m = /^g(\d{1,2})(?:-(\d{1,2}))?$/.exec(token))) {
      const from = +m[1], to = +(m[2] || m[1]);
      out.grades = [9, 10, 11, 12].filter((g) => g >= from && g <= to);
    } else if (["free", "paid", "stipend"].includes(token)) out.cost = token;
    else if (token === "online") out.format = "virtual";
    else if (token === "inperson") out.format = "in_person";
    else if (token === "hybrid") out.format = "hybrid";
    else if ((m = /^st:([A-Z]{2}(?:,[A-Z]{2})*)$/.exec(token))) out.states = m[1].split(",").filter((s) => STATES[s]);
    else if ((m = /^tag:(.+)$/.exec(token))) out.tags.push(m[1].replace(/-/g, " "));
    else throw new Error(`Unknown attribute "${token}"`);
  }
  return out;
}

function readSources() {
  const records = [];
  for (const file of fs.readdirSync(SOURCES).sort()) {
    const full = path.join(SOURCES, file);
    if (file.endsWith(".txt")) {
      const lines = fs.readFileSync(full, "utf8").split(/\r?\n/);
      lines.forEach((line, i) => {
        if (!line.trim() || line.trim().startsWith("#")) return;
        const [name, org, url, type, interests, attrs] = line.split("|").map((s) => s.trim());
        const where = `${file}:${i + 1}`;
        if (!name || !url || !type) throw new Error(`${where}: needs a name, URL and type`);
        if (!TYPES.includes(type)) throw new Error(`${where}: unknown type "${type}"`);
        const ints = (interests || "").split(",").map((s) => s.trim()).filter(Boolean);
        for (const x of ints) if (!INTERESTS.includes(x)) throw new Error(`${where}: unknown interest "${x}"`);
        let a;
        try {
          a = parseAttributes(attrs);
        } catch (e) {
          throw new Error(`${where}: ${e.message}`);
        }
        records.push({ source: file.replace(/\.txt$/, ""), where, name, org: org || null, url, type, interests: ints, ...a, listed: null });
      });
    } else if (file.endsWith(".json")) {
      for (const r of JSON.parse(fs.readFileSync(full, "utf8"))) records.push({ ...r, where: `${file}:${r.source}`, cost: r.cost ?? null });
    }
  }
  // Addresses as directories write them: "//site.org", "site.org/page", stray spaces.
  const fix = (u) => {
    if (!u) return null;
    let s = String(u).trim().replace(/\s+/g, "");
    if (s.startsWith("//")) s = "https:" + s;
    if (!/^https?:\/\//i.test(s)) s = "https://" + s;
    try {
      const parsed = new URL(s);
      return /\./.test(parsed.hostname) ? parsed.href : null;
    } catch {
      return null;
    }
  };
  return records
    .map((r) => ({ ...r, url: fix(r.url), urlHttps: fix(r.urlHttps) }))
    .filter((r) => {
      if (!r.url) console.warn(`  skipped (bad address): ${r.name} (${r.where})`);
      return !!r.url;
    });
}

// ---------- checking a page ----------

const decode = (s) =>
  String(s || "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;|&rsquo;|&lsquo;/g, "'")
    .replace(/&ldquo;|&rdquo;/g, '"')
    .replace(/&ndash;/g, "–")
    .replace(/&mdash;/g, "—")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&[a-z]+;/gi, " ");
const textOf = (html) =>
  decode(
    html
      .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<noscript[\s\S]*?<\/noscript>|<svg[\s\S]*?<\/svg>/gi, " ")
      .replace(/<\/(p|div|li|h\d|tr|section|article|br)>|<br\s*\/?>/gi, ".\n")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/[ \t]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .trim();
const meta = (html, name) => {
  const re = new RegExp(`<meta[^>]+(?:name|property)=["']${name}["'][^>]*>`, "i");
  const tag = re.exec(html)?.[0];
  return tag ? decode(/content=["']([^"']*)["']/i.exec(tag)?.[1] || "").replace(/\s+/g, " ").trim() : "";
};

async function check(url) {
  const started = Date.now();
  try {
    const r = await fetch(url, {
      headers: { "user-agent": UA, accept: "text/html,application/xhtml+xml,*/*;q=0.8", "accept-language": "en-US,en;q=0.9" },
      redirect: "follow",
      signal: AbortSignal.timeout(20_000),
    });
    const type = r.headers.get("content-type") || "";
    let html = "";
    if (/html|xml|text\/plain/i.test(type) || !type) {
      const buf = Buffer.from(await r.arrayBuffer());
      html = buf.subarray(0, 2_000_000).toString("utf8");
    } else await r.body?.cancel();
    const text = textOf(html).slice(0, 80_000);
    return {
      status: r.status,
      finalUrl: r.url,
      type: type.slice(0, 80),
      title: decode(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] || "").replace(/\s+/g, " ").trim().slice(0, 300),
      description: (meta(html, "description") || meta(html, "og:description")).slice(0, 600),
      text,
      at: new Date().toISOString(),
      ms: Date.now() - started,
    };
  } catch (error) {
    return { status: 0, error: String(error?.cause?.code || error?.name || error?.message || error).slice(0, 120), at: new Date().toISOString() };
  }
}

// ---------- deciding what to keep ----------

const STOP = new Set(
  "the and for with from your high school students student program programs summer national american association society foundation institute center centre university college annual award awards scholarship scholarships competition challenge contest prize youth young league club academy fund international council project inc official state regional of a an in at on to by".split(" "),
);
// "ScienceMontgomery" reads as "Science Montgomery".
const words = (s) => String(s || "").replace(/([a-z])([A-Z])/g, "$1 $2");
const tokens = (s) => [...new Set(String(s || "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, " ").split(" ").filter((t) => t.length >= 4 && !STOP.has(t)))];

const flat = (s) => ` ${String(s || "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, " ").trim()} `;
const FILLER = new Set(["of", "and", "the", "for", "in", "at", "on", "a", "an", "to"]);
const STATE_WORDS = new Set(Object.values(STATES).flatMap((n) => tokens(n)));
// Names programs use for their state instead of its name ("Palmetto Boys State", "Hoosier Girls State").
const NICKNAMES = {
  DC: ["d c", "dc"], IN: ["hoosier"], NE: ["cornhusker"], NJ: ["jersey"], OH: ["buckeye"], PA: ["keystone"],
  RI: ["little rhody"], SC: ["palmetto"], WA: ["evergreen"], TX: ["lone star"], MN: ["north star"], NV: ["silver state"],
};
// Postal codes that are also everyday capitalized words are not proof of a state.
const AMBIGUOUS_CODES = new Set(["IN", "OR", "ME", "OK", "HI", "ID", "CO", "LA", "DE", "MA", "AL", "PA", "OH", "MD", "MS", "GA", "DC"]);

// Words most entries of one directory share ("science", "engineering", "fair") say nothing about which state a page is for.
let PROGRAM_WORDS = new Map();
function learnProgramWords(records) {
  const counts = new Map();
  for (const r of records) {
    if (!counts.has(r.source)) counts.set(r.source, new Map());
    const m = counts.get(r.source);
    for (const t of tokens(r.name.replace(/\(.*?\)/g, " "))) m.set(t, (m.get(t) || 0) + 1);
  }
  PROGRAM_WORDS = new Map([...counts].map(([source, m]) => [source, new Set([...m].filter(([, n]) => n >= 3).map(([t]) => t))]));
}

/**
 * Does the page look like this entry's page? Its full name or acronym, a distinctive word of its name in the page
 * title or address, or two distinctive words of it on the page. Entries from official directories need one word.
 * An entry named for a state (like "Ohio Boys State") must also be that state's page, unless the page's title or
 * address carries a word of the name that belongs to this entry alone (like "Ritchey" or "San Juan").
 */
function namesIt(record, page) {
  const address = new URL(page.finalUrl);
  const host = address.hostname.replace(/^www\./, "");
  const head = flat(`${page.title} ${host.replace(/\./g, " ")} ${address.pathname.replace(/[/_-]+/g, " ")}`);
  const hay = flat([page.title, page.description, page.text.slice(0, 40_000), page.finalUrl].join(" "));
  const raw = record.name.replace(/\(.*?\)/g, " ");
  const bare = words(raw);
  // Both "CollegePoint" and "College Point" count.
  const nameTokens = [...new Set([...tokens(raw), ...tokens(bare)])];
  const acronyms = [
    ...[...record.name.matchAll(/\(([A-Za-z0-9&.\- ]{2,14})\)/g)].map((m) => m[1]),
    bare.split(/[\s-]+/).filter((w) => w && !FILLER.has(w.toLowerCase())).map((w) => w[0]).join(""),
  ]
    .map((a) => a.toLowerCase().replace(/[^a-z0-9]/g, ""))
    .filter((a) => a.length >= 3);
  const hit = (t, where = hay) => where.includes(` ${t} `) || where.includes(` ${t}s `);
  const directory = !String(record.where).includes(".txt");
  const named =
    hay.includes(flat(raw)) ||
    hay.includes(flat(bare)) ||
    acronyms.some((a) => hit(a)) ||
    nameTokens.some((t) => hit(t, head)) ||
    (nameTokens.length > 0 && nameTokens.filter((t) => hit(t)).length >= (directory ? 1 : Math.min(2, nameTokens.length)));
  if (!named) return false;
  if (record.states?.length === 1 && flat(record.name).includes(flat(STATES[record.states[0]]))) {
    const st = record.states[0];
    const program = PROGRAM_WORDS.get(record.source) || new Set();
    const own = nameTokens.filter((t) => !STATE_WORDS.has(t) && !program.has(t));
    if (own.some((t) => hit(t, head))) return true;
    const stateName = flat(STATES[st]);
    const flatUrl = page.finalUrl.toLowerCase().replace(/[^a-z]/g, "");
    const label = host.split(".")[0].toLowerCase();
    const shown = `${page.title}\n${page.text.slice(0, 20_000)}`;
    const ok =
      hay.includes(stateName) ||
      flatUrl.includes(stateName.trim().replace(/ /g, "")) ||
      new RegExp(`[^a-z]${st.toLowerCase()}[^a-z]`).test(page.finalUrl.toLowerCase()) ||
      (NICKNAMES[st] || []).some((n) => hay.includes(` ${n} `)) ||
      (!AMBIGUOUS_CODES.has(st) && new RegExp(`\\b${st}\\b`).test(shown)) ||
      // "ilfccla.org", "mtenvirothon.com": the state's code followed by the program's name.
      (label.startsWith(st.toLowerCase()) && [...nameTokens, ...acronyms].some((t) => label.slice(2).startsWith(t)));
    if (!ok) return false;
  }
  return true;
}

function judge(record, page) {
  if (!page) return "no answer";
  if (page.status === 0) return page.error || "no answer";
  if (page.status < 200 || page.status >= 300) return `HTTP ${page.status}`;
  if (page.type && !/html|xml/i.test(page.type)) return `not a web page (${page.type})`;
  if ((page.text || "").length < 200 && !page.title) return "empty page";
  if (!namesIt(record, page)) return `page doesn't name it (“${String(page.title).slice(0, 80)}”)`;
  // Some directory entries only count if the page says so (a community foundation's page must mention scholarships).
  if (record.mustSay && !flat(`${page.title} ${page.description} ${page.text}`).includes(` ${record.mustSay}`)) return `page doesn't mention “${record.mustSay}”`;
  return null;
}

// Social pages need a sign-in and say little; a directory pointing at one has no official page to keep.
const SOCIAL = /(^|\.)(facebook|instagram|twitter|x|tiktok|linkedin)\.com$|^sites\.google\.com$|^docs\.google\.com$/i;
// Only a page that answered normally but draws its text with JavaScript is read again in a browser. A site that turns
// automated requests away (401/403/429, bot checks) is respected: the build never tries to get past it.
const needsBrowser = (page) => !!page && page.status >= 200 && page.status < 300 && (page.text || "").length < 2_000;
// A curated entry (written by hand from the program's official site) whose site refuses automated checks or is down is
// kept, marked unchecked, with no description or deadline. A missing domain or a broken certificate still drops it.
const unreachable = (page) =>
  !!page && (page.status === 401 || page.status === 403 || page.status === 429 || page.status >= 500 || (page.status === 0 && !/ENOTFOUND|CERT|SSL|TLS|ERR_INVALID_URL/i.test(page.error || "")));

const GENERIC = /^(home|homepage|welcome|just another wordpress site|index|untitled|default|loading)\b/i;
function blurbFor(page) {
  let d = page.description;
  if (!d || d.length < 40 || GENERIC.test(d) || /cookie|javascript|browser|lorem ipsum|wordpress/i.test(d)) return null;
  d = d.replace(/\s+/g, " ").trim();
  if (d.length > 320) d = d.slice(0, 317).replace(/\s+\S*$/, "") + "…";
  return d;
}

// Dates written with a year: "March 15, 2027", "Mar. 15 2027", "15 March 2027", "3/15/2027".
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const DATE_PATTERNS = [
  [new RegExp(`\\b${MONTH}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(20\\d\\d)\\b`, "gi"), (m) => [m[3], MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()), +m[2]]],
  [new RegExp(`\\b(\\d{1,2})\\s+${MONTH}\\.?,?\\s+(20\\d\\d)\\b`, "gi"), (m) => [m[3], MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()), +m[1]]],
  [/\b(\d{1,2})\/(\d{1,2})\/(20\d\d)\b/g, (m) => [m[3], +m[1] - 1, +m[2]]],
];
const DEADLINE_WORDS = /\b(deadline|due|apply by|applications? (?:are |is )?(?:due|close|closes|must be (?:received|submitted))|submit(?:ted)? by|postmarked|closes?|closing date|last day to apply|registration (?:closes|ends|deadline)|nominations? (?:are )?due|entries (?:are )?due|must be received)\b/i;
const NOT_DEADLINE = /\b(opens?|opened|begins?|starts?|launch(?:es)?|announced?|notif(?:y|ied|ication)|results|ceremony|posted|updated|copyright|©|published|webinar|info session|information session)\b/i;

function deadlineFor(page) {
  const latest = new Date(TODAY);
  latest.setUTCMonth(latest.getUTCMonth() + 15);
  const sentences = page.text.split(/(?<=[.!?])\s+|\n+/).filter((s) => s.length >= 12 && s.length <= 400);
  const found = [];
  for (const sentence of sentences) {
    if (!DEADLINE_WORDS.test(sentence)) continue;
    for (const [re, parts] of DATE_PATTERNS) {
      for (const m of sentence.matchAll(re)) {
        const [y, mo, d] = parts(m);
        if (mo < 0) continue;
        const date = new Date(Date.UTC(+y, mo, d));
        if (date.getUTCMonth() !== mo || date.getUTCDate() !== d) continue;
        if (date < TODAY || date > latest) continue;
        // The words just before the date should be about a deadline, not an opening or an announcement.
        const before = sentence.slice(Math.max(0, m.index - 70), m.index);
        if (NOT_DEADLINE.test(before) && !DEADLINE_WORDS.test(before)) continue;
        found.push({ date: date.toISOString().slice(0, 10), quote: sentence.replace(/\s+/g, " ").trim().slice(0, 240) });
      }
    }
  }
  found.sort((a, b) => a.date.localeCompare(b.date));
  return found[0] || null;
}

// ---------- headless Chrome ----------

const CHROME = [
  process.env.CHROME_PATH,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
].find((x) => x && fs.existsSync(x));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function openChrome() {
  if (!CHROME || args["no-chrome"]) return null;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "catalog-chrome-"));
  const child = spawn(
    CHROME,
    ["--headless=new", `--user-data-dir=${dir}`, "--remote-debugging-port=0", "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--mute-audio", "about:blank"],
    { stdio: "ignore", windowsHide: true },
  );
  let port;
  for (let i = 0; i < 150 && !port; i++) {
    await sleep(100);
    try {
      port = parseInt(fs.readFileSync(path.join(dir, "DevToolsActivePort"), "utf8"));
    } catch {}
  }
  if (!port) {
    child.kill();
    return null;
  }
  const { webSocketDebuggerUrl } = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  const ws = new WebSocket(webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", reject, { once: true });
  });
  let seq = 0;
  const pending = new Map();
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) {
      pending.get(m.id)(m);
      pending.delete(m.id);
    }
  });
  const send = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, (m) => (m.error ? reject(new Error(m.error.message)) : resolve(m.result)));
      ws.send(JSON.stringify({ id, method, params, sessionId }));
    });

  async function load(url) {
    const started = Date.now();
    const { targetId } = await send("Target.createTarget", { url: "about:blank" });
    try {
      const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
      const S = (m, p) => send(m, p, sessionId);
      const ev = async (expression) => (await S("Runtime.evaluate", { expression, returnByValue: true })).result?.value;
      await S("Page.enable");
      const nav = await S("Page.navigate", { url });
      if (nav.errorText) return { status: 0, error: nav.errorText.slice(0, 120), at: new Date().toISOString(), via: "chrome" };
      for (let i = 0; i < 50 && (await ev("document.readyState").catch(() => "")) !== "complete"; i++) await sleep(300);
      // A moment more for the page to draw itself.
      await sleep(2_500);
      const page = await ev(`(() => {
        const nav = performance.getEntriesByType("navigation")[0];
        const meta = (sel) => document.querySelector(sel)?.getAttribute("content") || "";
        return { status: nav ? nav.responseStatus || 0 : 0, finalUrl: location.href, type: document.contentType || "", title: document.title || "",
          description: meta('meta[name="description"]') || meta('meta[property="og:description"]'), text: document.body ? document.body.innerText : "" };
      })()`);
      const text = String(page.text || "").replace(/[ \t]+/g, " ").replace(/\s*\n\s*/g, "\n").trim().slice(0, 60_000);
      return {
        status: page.status || (text.length > 500 ? 200 : 0),
        error: page.status || text.length > 500 ? undefined : "no status",
        finalUrl: page.finalUrl,
        type: page.type,
        title: page.title.replace(/\s+/g, " ").trim().slice(0, 300),
        description: page.description.replace(/\s+/g, " ").trim().slice(0, 600),
        text,
        at: new Date().toISOString(),
        ms: Date.now() - started,
        via: "chrome",
      };
    } finally {
      await send("Target.closeTarget", { targetId }).catch(() => {});
    }
  }

  return {
    read: (url) =>
      Promise.race([load(url), sleep(45_000).then(() => ({ status: 0, error: "TimeoutError" }))]).catch((error) => ({
        status: 0,
        error: String(error?.message || error).slice(0, 120),
        at: new Date().toISOString(),
        via: "chrome",
      })),
    close() {
      try {
        ws.close();
      } catch {}
      child.kill();
    },
  };
}

// ---------- the build ----------

async function pool(items, size, fn, label = "checked") {
  const queue = [...items];
  let done = 0;
  await Promise.all(
    Array.from({ length: size }, async () => {
      while (queue.length) {
        const item = queue.shift();
        await fn(item);
        if (++done % 100 === 0) console.log(`  ${label} ${done}/${items.length}`);
      }
    }),
  );
}

// One page per site in turn, so no single site sees a burst of requests.
function spread(urls) {
  const bySite = new Map();
  for (const u of urls) {
    const host = new URL(u).hostname;
    if (!bySite.has(host)) bySite.set(host, []);
    bySite.get(host).push(u);
  }
  const order = [];
  for (let round = 0; order.length < urls.length; round++) for (const list of bySite.values()) if (list[round]) order.push(list[round]);
  return order;
}

const homeOf = (u) => {
  const x = new URL(u);
  return x.pathname === "/" && !x.search ? null : `${x.origin}/`;
};

const sameSite = (a, b) => {
  const base = (u) => new URL(u).hostname.replace(/^www\./, "").split(".").slice(-2).join(".");
  try {
    return base(a) === base(b);
  } catch {
    return false;
  }
};

async function main() {
  let records = readSources();
  if (args.only) records = records.filter((r) => r.name.toLowerCase().includes(String(args.only).toLowerCase()));
  if (args.limit) records = records.slice(0, +args.limit);
  // One entry per official page.
  const byUrl = new Map();
  for (const r of records) {
    const key = r.url.replace(/^https?:\/\/(www\.)?/i, "").replace(/[#?].*$/, "").replace(/\/+$/, "").toLowerCase();
    if (byUrl.has(key) && !r.states?.length) continue;
    byUrl.set(key + (r.states?.length ? `|${r.states.join(",")}|${r.name}` : ""), r);
  }
  records = [...byUrl.values()].filter((r) => {
    try {
      return !SOCIAL.test(new URL(r.url).hostname.replace(/^www\./, ""));
    } catch {
      return false;
    }
  });
  learnProgramWords(records);
  fs.mkdirSync(path.dirname(CACHE), { recursive: true });
  const cache = !args.fresh && fs.existsSync(CACHE) ? JSON.parse(fs.readFileSync(CACHE, "utf8")) : {};
  const fresh = (c) => c && Date.now() - Date.parse(c.at) < 14 * 86_400_000 && c.status !== 0;
  const save = () => fs.writeFileSync(CACHE, JSON.stringify(cache));
  const fetchAll = async (list) => {
    const urls = [...new Set(list)].filter((u) => !fresh(cache[u]));
    if (!urls.length) return;
    console.log(`  fetching ${urls.length} pages`);
    await pool(spread(urls), 8, async (url) => {
      cache[url] = await check(url);
      if (cache[url].text) cache[url].text = cache[url].text.slice(0, 60_000);
    });
    save();
  };
  let chrome;
  const chromeAll = async (list) => {
    const urls = [...new Set(list)].filter((u) => !fresh(cache["chrome:" + u]));
    if (!urls.length) return;
    chrome ??= (await openChrome()) || false;
    if (!chrome) return console.log("  (no Chrome found; skipping the browser pass)");
    console.log(`  reading ${urls.length} pages in Chrome`);
    await pool(spread(urls), 4, async (url) => {
      cache["chrome:" + url] = await chrome.read(url);
    }, "read");
    save();
  };

  const linksOf = (r) => [r.urlHttps && r.urlHttps !== r.url ? r.urlHttps : null, r.url].filter(Boolean);
  const curated = (r) => String(r.where).includes(".txt");
  // Every way of reading an entry, best first: the page itself, then in Chrome, then (curated entries) the site's home page.
  const attempts = (r) => {
    const links = linksOf(r);
    const home = curated(r) ? homeOf(r.url) : null;
    return [
      ...links.map((u) => ({ u, page: cache[u], how: "fetch" })),
      ...links.map((u) => ({ u, page: cache["chrome:" + u], how: "chrome" })),
      ...(home ? [{ u: home, page: cache[home], how: "home" }, { u: home, page: cache["chrome:" + home], how: "home" }] : []),
    ].filter((a) => a.page);
  };
  const settle = (r) => {
    let why = "no answer";
    for (const a of attempts(r)) {
      const problem = judge(r, a.page);
      if (!problem) return { ...a };
      why = problem;
    }
    if (curated(r) && linksOf(r).some((u) => unreachable(cache[u]))) return { unchecked: true, why };
    return { why };
  };

  console.log(`${records.length} entries (${Object.keys(cache).length} pages cached)`);
  await fetchAll(records.flatMap(linksOf));
  // Pages that answered but came back nearly empty (drawn with JavaScript) are read again in a browser.
  const retry = records.filter((r) => !settle(r).page).flatMap((r) => linksOf(r).filter((u) => needsBrowser(cache[u])));
  await chromeAll(retry);
  // A curated page that moved (404) or no longer names the program: try the site's home page.
  const homes = records
    .filter((r) => curated(r) && !settle(r).page && linksOf(r).every((u) => !unreachable(cache[u])))
    .map((r) => homeOf(r.url))
    .filter(Boolean);
  await fetchAll(homes);
  await chromeAll(homes.filter((u) => needsBrowser(cache[u])));
  chrome?.close?.();

  const kept = [], dropped = [], unchecked = [];
  const ids = new Set();
  const how = { fetch: 0, chrome: 0, home: 0, unchecked: 0 };
  for (const r of records) {
    const found = settle(r);
    if (!found.page && !found.unchecked) {
      dropped.push({ r, why: found.why });
      continue;
    }
    if (found.unchecked) unchecked.push({ r, why: found.why });
    const page = found.page || { finalUrl: r.url, title: "", description: "", text: "", at: null };
    how[found.unchecked ? "unchecked" : found.how]++;
    const url = found.unchecked ? r.url : sameSite(page.finalUrl, found.u) ? page.finalUrl : found.u;
    let id = slug(r.name);
    if (ids.has(id)) id = slug(`${r.name} ${r.states?.join(" ") || r.org || ""}`);
    for (let n = 2; ids.has(id); n++) id = `${slug(r.name)}-${n}`;
    ids.add(id);
    const read = deadlineFor(page);
    const deadline = read ? { ...read, from: url } : r.listed && r.listed.date >= todayIso ? r.listed : null;
    // A published acceptance rate, only when the program's own page states it (kept with its sentence).
    const rate = page.text ? findAcceptanceRate(page.text) : null;
    kept.push({
      id,
      name: r.name,
      org: r.org || null,
      url,
      type: r.type,
      interests: r.interests || [],
      grades: r.grades?.length === 4 ? [] : r.grades || [],
      format: r.format || null,
      cost: r.cost || null,
      states: r.states || [],
      tags: r.tags || [],
      blurb: blurbFor(page),
      deadline,
      ...(rate ? { acceptance: { percent: rate.percent, text: rate.text, detail: rate.detail, year: rate.year, quote: rate.quote, from: url } } : {}),
      checked: page.at ? page.at.slice(0, 10) : null,
      source: r.source,
    });
  }
  kept.sort((a, b) => a.name.localeCompare(b.name));
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify({ builtAt: new Date().toISOString(), count: kept.length, items: kept.map(({ source, ...x }) => x) }) + "\n");

  const count = (list, key) => Object.entries(list.reduce((m, x) => ((m[key(x)] = (m[key(x)] || 0) + 1), m), {})).sort((a, b) => b[1] - a[1]);
  const lines = [
    `# Find more build — ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC`,
    "",
    `Kept **${kept.length}** of ${records.length}. With a deadline read from the page or an official listing: ${kept.filter((k) => k.deadline).length}. With a published acceptance rate: ${kept.filter((k) => k.acceptance).length}. With the site's own description: ${kept.filter((k) => k.blurb).length}.`,
    "",
    `Read directly: ${how.fetch}. Read in headless Chrome (pages drawn with JavaScript): ${how.chrome}. Moved to the site's home page: ${how.home}. Kept unchecked: ${how.unchecked}.`,
    "",
    `## Kept unchecked (${unchecked.length})`,
    "Curated entries whose site refuses automated checks or was down. Kept with no description or deadline; worth a look by hand.",
    ...unchecked.map(({ r, why }) => `- ${r.name} — ${r.url} — ${why} (${r.where})`),
    "",
    "## Kept by type",
    ...count(kept, (k) => k.type).map(([k, n]) => `- ${k}: ${n}`),
    "",
    "## Kept by source",
    ...count(kept, (k) => k.source).map(([k, n]) => `- ${k}: ${n}`),
    "",
    `## Dropped (${dropped.length})`,
    ...dropped.map(({ r, why }) => `- ${r.name} — ${r.url} — ${why} (${r.where})`),
  ];
  fs.writeFileSync(REPORT, lines.join("\n") + "\n");
  console.log(`kept ${kept.length}, dropped ${dropped.length}; ${kept.filter((k) => k.deadline).length} with deadlines. Report: scripts/catalog/report.md`);
}

await main();
