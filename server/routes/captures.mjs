// Captured opportunities: saved from the extension (the page as the student sees it) or from a pasted link,
// read by AI when the student has allowed it, then planned with a checklist and answered from the answer bank.
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { cleanUrl, inspectCaptureUrl, normalizeForMatch, redactAiText } from "../../shared/text.mjs";
import { CAPTURE_SYSTEM, DRAFT_SYSTEM, KINDS, PICK_SYSTEM, POSTS_SYSTEM, VIDEO_FRAMES_SYSTEM, VIDEO_SYSTEM, captureOutput, draftOutput, framesOutput, pickOutput, postsOutput, videoOutput } from "../ai/capture.mjs";
import { callModel, requireBudget, webSearch } from "../ai/client.mjs";
import { pgArray } from "../db/index.mjs";
import { HttpError, fail, parseWith, respond } from "../http.mjs";
import { appOrigin } from "../config.mjs";
import { buildCalendar } from "../ics.mjs";
import { videoLink } from "../video.mjs";
import { acceptanceFor, lookupRate, lookupsOn, rateFromCapturedText } from "../rates.mjs";
import { SHORTENER, SOCIAL } from "../short-links.mjs";

const STATUSES = ["saved", "working", "submitted", "accepted", "closed"];
export const RESULTS = ["accepted", "waitlisted", "not_accepted", "withdrew"];
const RECOMMENDER_ROLES = ["teacher", "counselor", "coach", "mentor", "employer", "other"];
const RECOMMENDER_STATUSES = ["to_ask", "asked", "confirmed", "submitted"];
const MAX_RECOMMENDERS = 6;
const MAX_CAPTURES = 500;
const MAX_QUESTIONS = 40;
const AI_TEXT = 24_000;
const PRIVATE_LINK_REASON = "This link contained a private access parameter. Sparrow saved the cleaned link without reading the page.";
const iso = (v) => (v instanceof Date ? v.toISOString() : v ?? null);

// Form fields that are about the applicant's contact details, not questions to answer.
const PERSONAL_FIELD = /^(?:(?:first|last|middle|full|preferred|legal|your)\s*name|name|e-?mail(?: address)?|phone(?: number)?|mobile|address(?: line \d)?|street|city|state|zip(?: code)?|postal code|country|date of birth|birthday|dob|age|gender|pronouns|school(?: name)?|grade|graduation year|parent|guardian|password|username|search)\b/i;

const httpUrl = z
  .string()
  .trim()
  .max(2000)
  .refine((v) => {
    try {
      const u = new URL(v);
      return (u.protocol === "https:" || u.protocol === "http:") && !u.username && !u.password;
    } catch {
      return false;
    }
  }, "That doesn't look like a web page address.");

// Page text is data: anything shaped like an API key is dropped before it is stored or sent to AI.
const pageText = (max) => z.string().max(max).transform((s) => s.replace(/(?:pat_|pk_|pbt_|sb_secret_|spx_)[A-Za-z0-9_-]{8,}/g, "[removed]"));
const question = z.object({ prompt: z.string().trim().min(1).max(700), limit: z.string().trim().max(60).nullable().optional() });
const aiFields = {
  useAi: z.boolean().default(false),
  requestId: z.uuid().optional(),
  confirmed: z.literal(true).optional(),
};
const captureBody = z
  .object({
    url: httpUrl,
    title: z.string().trim().max(300).default(""),
    text: pageText(80_000).default(""),
    selection: pageText(10_000).default(""),
    questions: z.array(question).max(80).default([]),
    ...aiFields,
  })
  .refine((b) => !b.useAi || (b.requestId && b.confirmed), "Confirm the AI request before sending it.");

// ---------- shapes ----------

function captureJson(row) {
  return {
    id: row.id,
    url: cleanUrl(row.url),
    site: row.site,
    title: row.title,
    organization: row.organization,
    kind: row.kind,
    summary: row.summary,
    eligibility: row.eligibility,
    cost: row.cost,
    location: row.location,
    deadline: row.deadline,
    deadlineQuote: row.deadline_quote,
    requirements: row.requirements || [],
    status: row.status,
    note: row.note,
    aiStatus: row.ai_status,
    source: row.source,
    result: row.result ?? null,
    resultAt: iso(row.result_at),
    catalogId: row.catalog_id ?? null,
    pageChangedAt: iso(row.page_changed_at),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
    ...(row.q_total !== undefined
      ? { questions: { total: row.q_total, ready: row.q_ready, drafted: row.q_drafted }, steps: { total: row.s_total, left: row.s_left, next: row.s_next ?? null } }
      : {}),
  };
}

const stepJson = (r) => ({ id: r.id, title: r.title, due: r.due, done: !!r.done_at, position: r.position });
const questionJson = (r) => ({
  id: r.id,
  prompt: r.prompt,
  limit: r.limit_text,
  draft: r.draft,
  status: r.status,
  answerId: r.answer_id,
  answerTitle: r.answer_title ?? null,
  position: r.position,
});

const recommenderJson = (r) => ({
  id: r.id,
  name: r.name,
  role: r.role,
  email: r.email ?? null,
  status: r.status,
  askedOn: r.asked_on ?? null,
  due: r.due ?? null,
  note: r.note,
});

const CAPTURE_FIELDS = "c.*, c.deadline::text as deadline";
// When the official page changed since the student last looked (checked about weekly; see server/page-checks.mjs).
const PAGE_CHANGED = "(select pc.changed_at from page_checks pc where pc.url = c.url and pc.changed_at > coalesce(c.page_seen_at, c.created_at)) as page_changed_at";

export async function ownCapture(ctx, id) {
  const rows = await ctx.db.query(`select ${CAPTURE_FIELDS}, ${PAGE_CHANGED} from captures c where c.id = $1 and c.user_id = $2`, [id, ctx.user.id]);
  if (!rows[0]) fail(404, "That opportunity isn't in your list.");
  return rows[0];
}

export const shareUrl = (ctx, token) => `${appOrigin(ctx.req)}/s/${token}`;

export async function detailJson(ctx, row) {
  const [steps, questions, recommenders, share, change, acceptance] = await Promise.all([
    ctx.db.query("select *, due::text as due from capture_steps where capture_id = $1 order by position, created_at", [row.id]),
    ctx.db.query(
      `select q.*, a.title as answer_title from capture_questions q left join answers a on a.id = q.answer_id
        where q.capture_id = $1 order by q.position, q.updated_at`,
      [row.id],
    ),
    ctx.db.query("select *, asked_on::text as asked_on, due::text as due from recommenders where capture_id = $1 order by created_at", [row.id]),
    ctx.db.query("select token, opens, saves from share_links where capture_id = $1", [row.id]),
    row.page_changed_at ? ctx.db.query("select added, removed, changed_at from page_checks where url = $1", [row.url]) : [],
    acceptanceFor(ctx, row),
  ]);
  return {
    ...captureJson(row),
    steps: steps.map(stepJson),
    questions: questions.map(questionJson),
    recommenders: recommenders.map(recommenderJson),
    share: share[0] ? { url: shareUrl(ctx, share[0].token), opens: share[0].opens, saves: share[0].saves } : null,
    pageChange: change[0] ? { changedAt: iso(change[0].changed_at), added: change[0].added || [], removed: change[0].removed || [] } : null,
    acceptance,
  };
}

// ---------- capturing ----------

function formQuestions(list) {
  const seen = new Set();
  const out = [];
  for (const q of list) {
    const prompt = q.prompt.replace(/\s+/g, " ").replace(/\s*\*\s*$/, "").trim();
    const key = normalizeForMatch(prompt);
    if (prompt.length < 8 || PERSONAL_FIELD.test(prompt) || seen.has(key)) continue;
    seen.add(key);
    out.push({ prompt, limit: q.limit || null });
  }
  return out.slice(0, MAX_QUESTIONS);
}

async function addQuestions(t, userId, captureId, list) {
  const existing = await t.query("select prompt, position from capture_questions where capture_id = $1", [captureId]);
  const have = new Set(existing.map((r) => normalizeForMatch(r.prompt)));
  let position = existing.reduce((m, r) => Math.max(m, r.position + 1), 0);
  let added = 0;
  for (const q of list) {
    const key = normalizeForMatch(q.prompt);
    if (!key || have.has(key) || have.size >= MAX_QUESTIONS) continue;
    have.add(key);
    await t.query("insert into capture_questions (capture_id, user_id, position, prompt, limit_text) values ($1, $2, $3, $4, $5)", [
      captureId, userId, position++, q.prompt, q.limit || null,
    ]);
    added++;
  }
  return added;
}

/** Saves the page (and any form questions) right away, so nothing is lost if AI is off or fails. */
export async function saveRaw(ctx, { url, title, questions, source }) {
  const [{ n }] = await ctx.db.query("select count(*)::int as n from captures where user_id = $1", [ctx.user.id]);
  return ctx.db.tx(async (t) => {
    const site = new URL(url).hostname.replace(/^www\./, "");
    const rows = await t.query(
      `insert into captures (user_id, url, site, title, source) values ($1, $2, $3, $4, $5)
       on conflict (user_id, url) do update set updated_at = now()
       returning id, (xmax = 0) as created`,
      [ctx.user.id, url, site, (title || site).slice(0, 300), source],
    );
    const { id, created } = rows[0];
    if (created && n >= MAX_CAPTURES) fail(409, `You've saved ${MAX_CAPTURES} opportunities. Delete a few old ones first.`);
    await addQuestions(t, ctx.user.id, id, questions);
    return { id, created };
  });
}

async function aiAllowed(ctx) {
  const [p] = await ctx.db.query("select settings from profiles where user_id = $1", [ctx.user.id]);
  return p?.settings?.aiCapture === true;
}

/** Reads the page with AI and fills in the opportunity. Errors are returned, not thrown: the capture is already saved. */
async function readWithAi(ctx, id, { title, text, questions, requestId }) {
  const source = redactAiText(text).slice(0, AI_TEXT);
  const form = questions.map((q) => ({ ...q, prompt: redactAiText(q.prompt) }));
  try {
    const { data } = await callModel(ctx, {
      kind: "capture",
      requestId,
      tier: "balanced",
      system: CAPTURE_SYSTEM(ctx.services.now().toISOString().slice(0, 10)),
      user: { pageTitle: redactAiText(title), pageText: source, formFields: form.map((q) => q.prompt) },
      schema: captureOutput(source, form),
      maxTokens: 5000,
      temperature: 0.1,
    });
    await ctx.db.tx(async (t) => {
      await t.query(
        `update captures set title = coalesce($3, title), organization = coalesce($4, organization), kind = $5,
           summary = coalesce($6, summary), eligibility = coalesce($7, eligibility), cost = coalesce($8, cost),
           location = coalesce($9, location), deadline = coalesce($10::date, deadline),
           deadline_quote = case when $10::date is null then deadline_quote else $11 end,
           requirements = case when cardinality($12::text[]) > 0 then $12::text[] else requirements end,
           ai_status = 'done', updated_at = now()
         where id = $1 and user_id = $2`,
        [id, ctx.user.id, data.title, data.organization, KINDS.includes(data.kind) ? data.kind : "other", data.summary, data.eligibility,
          data.cost, data.location, data.deadline.date, data.deadline.quote, pgArray(data.requirements)],
      );
      const [{ n }] = await t.query("select count(*)::int as n from capture_steps where capture_id = $1", [id]);
      if (!n) {
        const steps = data.steps.length ? data.steps : ["Read the official page", "Submit the application"];
        let position = 0;
        for (const step of steps) {
          const last = position === steps.length - 1;
          await t.query("insert into capture_steps (capture_id, user_id, title, due, position) values ($1, $2, $3, $4, $5)", [
            id, ctx.user.id, step, last ? data.deadline.date : null, position++,
          ]);
        }
      }
      await addQuestions(t, ctx.user.id, id, data.questions);
    });
    return { status: "done" };
  } catch (error) {
    await ctx.db.query("update captures set ai_status = 'failed' where id = $1 and ai_status = 'none'", [id]);
    if (!(error instanceof HttpError)) throw error;
    return { status: "failed", error: { status: error.status, message: error.message, topUpUrl: error.extra?.topUpUrl ?? null, insideUrl: error.extra?.insideUrl ?? null, code: error.extra?.code ?? null, retryAfter: error.extra?.retryAfter ?? null } };
  }
}

// consented: the student agreed to AI reading for this save in the same screen (adding many from posts).
async function finishCapture(ctx, body, { text = "", questions = [], source, skipReason, consented = false }) {
  const saved = await saveRaw(ctx, { url: body.url, title: body.title, questions, source });
  let ai = { status: "skipped" };
  if (skipReason) ai.reason = skipReason;
  else if (body.useAi && text.trim().length >= 80) {
    if (consented || (await aiAllowed(ctx))) ai = await readWithAi(ctx, saved.id, { title: body.title, text, questions, requestId: body.requestId });
    else ai = { status: "skipped", reason: "Turn on AI reading in Sparrow's Settings to fill in details automatically." };
  }
  // A rate the captured page states itself costs nothing to read.
  if (text) await rateFromCapturedText(ctx, saved.id, body.url, text);
  const row = await ownCapture(ctx, saved.id);
  return { created: saved.created, ai, capture: await detailJson(ctx, row) };
}

async function capture(ctx) {
  const body = parseWith(captureBody, await ctx.body(200_000));
  const { url, privateLink } = inspectCaptureUrl(body.url);
  const source = ctx.viaExtension ? "extension" : "manual";
  if (privateLink) return finishCapture(ctx, { url, title: "" }, { source, skipReason: PRIVATE_LINK_REASON });
  const text = [body.selection && `Selected on the page:\n${body.selection}`, body.text].filter(Boolean).join("\n\n");
  return finishCapture(ctx, { ...body, url }, { text, questions: formQuestions(body.questions), source });
}

async function captureLink(ctx) {
  const body = parseWith(z.object({ url: httpUrl, ...aiFields }).refine((b) => !b.useAi || (b.requestId && b.confirmed), "Confirm the AI request before sending it."), await ctx.body(4000));
  const { url, privateLink } = inspectCaptureUrl(body.url);
  if (privateLink) return finishCapture(ctx, { url, title: "" }, { source: "link", skipReason: PRIVATE_LINK_REASON });
  const page = await ctx.services.fetchPage(url);
  if (!page.ok) {
    // Still save the link, so it isn't lost.
    const saved = await saveRaw(ctx, { url, title: "", questions: [], source: "link" });
    return { created: saved.created, ai: { status: "skipped", reason: page.reason }, capture: await detailJson(ctx, await ownCapture(ctx, saved.id)) };
  }
  return finishCapture(ctx, { ...body, url, title: page.title || "" }, { text: [page.description, page.text].filter(Boolean).join("\n"), source: "link" });
}

// Reading a saved page again is asked for explicitly (with confirmation each time), so it doesn't need the
// "read captured pages automatically" setting.
async function reread(ctx) {
  const body = parseWith(z.object({ requestId: z.uuid(), confirmed: z.literal(true) }), await ctx.body(1000), "Confirm the AI request before sending it.");
  const row = await ownCapture(ctx, ctx.params.id);
  await requireBudget(ctx, 1); // refused before the page is fetched, so Add all can wait and send it again
  const page = await ctx.services.fetchPage(cleanUrl(row.url));
  if (!page.ok) fail(422, page.reason + " Capture it again from the page with the Sparrow extension instead.");
  const ai = await readWithAi(ctx, row.id, { title: page.title || row.title, text: page.text, questions: [], requestId: body.requestId });
  return { ai, capture: await detailJson(ctx, await ownCapture(ctx, row.id)) };
}

// ---------- acceptance rates ----------

// Turned on once in Settings (or from the program page), which is the student's say-so for each lookup after it.
async function lookupAcceptance(ctx) {
  const body = parseWith(z.object({ requestId: z.uuid(), confirmed: z.literal(true), again: z.boolean().optional() }), await ctx.body(1000), "Confirm the AI request before sending it.");
  const row = await ownCapture(ctx, ctx.params.id);
  if (!(await lookupsOn(ctx))) fail(409, "Turn on acceptance-rate lookups first.", { code: "rate_lookups_off" });
  return { acceptance: await lookupRate(ctx, row, body.requestId, { again: body.again === true }) };
}

// ---------- from a video ----------

// Never an opportunity's official page: social media, video sites and forums.
const NOT_OFFICIAL = /(^|\.)(youtube\.com|youtu\.be|tiktok\.com|instagram\.com|facebook\.com|x\.com|twitter\.com|reddit\.com|linkedin\.com|pinterest\.com|quora\.com|medium\.com)$/i;

const videoBody = z
  .object({
    url: z.string().trim().max(2000).optional(),
    text: pageText(8000).optional(),
    // Frames the student's browser took from a video file they uploaded: small JPEGs, read by AI for names on screen.
    frames: z
      .array(z.string().max(600_000).regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/, "Each frame must be an image."))
      .max(16)
      .optional(),
    requestId: z.uuid(),
    confirmed: z.literal(true),
  })
  .refine((b) => b.url || (b.text && b.text.trim().length >= 3) || b.frames?.length, "Paste a video link, upload the video, or type the program names.");

/**
 * A YouTube, TikTok or Instagram video (or its pasted caption): AI lists the opportunities it names, publik search finds
 * each one's official page, and each is saved like a pasted link. The page reading that follows is the usual "read".
 */
async function fromVideo(ctx) {
  const body = parseWith(videoBody, await ctx.body(4_200_000), "Confirm the AI request before sending it.");
  let video = null;
  let words = "";
  if (body.url) {
    video = await ctx.services.readVideo(body.url);
    if (video.ok) words = [video.title && `Title: ${video.title}`, video.author && `By: ${video.author}`, video.text].filter(Boolean).join("\n");
  }
  if (body.text?.trim()) words = [words, body.text.trim()].filter(Boolean).join("\n\n");
  // An uploaded video: AI reads the program names shown on screen in its frames.
  if (body.frames?.length) {
    const { data: seen } = await callModel(ctx, {
      kind: "video-frames",
      requestId: crypto.randomUUID(), // its own record; the request's id goes to the name reading below
      tier: "balanced",
      system: VIDEO_FRAMES_SYSTEM,
      user: [
        { type: "text", text: `${body.frames.length} frames from the video, in order.` },
        ...body.frames.map((url) => ({ type: "image_url", image_url: { url } })),
      ],
      schema: framesOutput,
      maxTokens: 2000,
      temperature: 0,
    });
    const onScreen = seen.names.map((n) => (n.organization ? `${n.name} (${n.organization})` : n.name));
    if (onScreen.length) words = [words, `On screen in the uploaded video: ${onScreen.join("; ")}`].filter(Boolean).join("\n\n");
  }
  if (!words.trim())
    fail(
      422,
      body.frames?.length
        ? "Sparrow couldn't read any program names on screen in that video. Type the names you see instead."
        : `${video?.reason || "Sparrow couldn't read that video."} Paste its caption or the program names instead.`,
      { code: "video_unreadable" },
    );
  const link = body.url ? videoLink(body.url) : null;
  const info = video?.ok ? { platform: video.platform, url: cleanUrl(video.url), title: video.title || null } : link && { ...link, title: null };

  const source = redactAiText(words).slice(0, 12_000);
  const { data } = await callModel(ctx, {
    kind: "video",
    requestId: body.requestId,
    tier: "balanced",
    system: VIDEO_SYSTEM,
    user: { videoText: source },
    schema: videoOutput(source),
    maxTokens: 4000,
    temperature: 0.1,
  });
  const seen = new Set();
  const programs = data.programs.filter((p) => {
    const k = normalizeForMatch(p.name);
    return !seen.has(k) && seen.add(k);
  });
  if (!programs.length) return { video: info, added: [], skipped: [], found: 0 };

  // Each program's official page: search in parallel, then one AI pick among each program's own results.
  const candidates = await Promise.all(
    programs.map(async (p) => {
      try {
        const q = `${p.name}${p.organization ? " " + p.organization : ""} official site apply high school`;
        const { results } = await webSearch(ctx, { requestId: crypto.randomUUID(), q, count: 6 });
        return { ...p, results: results.filter((r) => !NOT_OFFICIAL.test(new URL(r.url).hostname)) };
      } catch (error) {
        if (error instanceof HttpError && error.status === 402) throw error; // out of allowance: say so once
        return { ...p, results: [] };
      }
    }),
  );
  let picks = [];
  if (candidates.some((c) => c.results.length)) {
    const result = await callModel(ctx, {
      kind: "video-pick",
      requestId: crypto.randomUUID(),
      tier: "balanced",
      system: PICK_SYSTEM,
      user: {
        opportunities: candidates.map((c, index) => ({
          index, name: c.name, organization: c.organization, results: c.results.map(({ url, title, snippet, site }) => ({ url, title, snippet, site })),
        })),
      },
      schema: pickOutput(candidates),
      maxTokens: 3000,
      temperature: 0,
    });
    picks = result.data.picks;
  }

  const added = [];
  const skipped = [];
  for (const [index, c] of candidates.entries()) {
    const url = picks.find((p) => p.index === index)?.url;
    if (!url) {
      skipped.push({ name: c.name, reason: c.results.length ? "Couldn't tell which result is the official site." : "No official site found." });
      continue;
    }
    const saved = await saveRaw(ctx, { url: cleanUrl(url), title: c.name, questions: [], source: "video" });
    await ctx.db.query(
      `update captures set organization = coalesce(organization, $3), note = case when note = '' then $4 else note end
        where id = $1 and user_id = $2`,
      [saved.id, ctx.user.id, c.organization, info?.url ? `Found in a video: ${info.url}` : "Found in a video."],
    );
    const row = await ownCapture(ctx, saved.id);
    added.push({ id: row.id, title: row.title, url: row.url, site: row.site, organization: row.organization, created: saved.created, aiStatus: row.ai_status });
  }
  return { video: info, found: programs.length, added, skipped };
}

// ---------- from posts the student copied (their LinkedIn likes, for example) ----------

// The browser sends the copied text a part at a time (each part one AI request the student can see), with each link
// written in parentheses after its words. Nothing is saved here: the student reviews the list first.
const POSTS_PART = 16_000;
const postsBody = z.object({ text: pageText(POSTS_PART).refine((t) => t.trim().length >= 40, "Paste the posts first."), requestId: z.uuid(), confirmed: z.literal(true) });

/** Emails, phone numbers and addresses come out; links stay, since they lead to the opportunities (unless one carries an email). */
function redactPosts(text) {
  const links = [];
  const held = text.replace(/https?:\/\/[^\s)]+/gi, (u) => `⟦${links.push(u) - 1}⟧`);
  return redactAiText(held).replace(/⟦(\d+)⟧/g, (_, i) => (links[i].includes("@") ? "[link removed]" : links[i]));
}

const hostOf = (url) => {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "";
  }
};

async function fromPosts(ctx) {
  const body = parseWith(postsBody, await ctx.body(40_000), "Confirm the AI request before sending it.");
  const source = redactPosts(body.text).slice(0, POSTS_PART);
  const { data } = await callModel(ctx, {
    kind: "posts",
    requestId: body.requestId,
    tier: "balanced",
    system: POSTS_SYSTEM,
    user: { postsText: source },
    schema: postsOutput(source),
    maxTokens: 7000,
    temperature: 0.1,
  });
  const mine = await ctx.db.query("select id, url, title, post_name, post_url from captures where user_id = $1", [ctx.user.id]);
  const seen = new Set();
  const items = [];
  for (const p of data.opportunities) {
    const key = normalizeForMatch(p.name);
    if (seen.has(key)) continue;
    seen.add(key);
    // A link to a profile, hashtag or the post itself isn't the opportunity's page; a short link is opened later.
    const h = p.url ? hostOf(p.url) : "";
    const url = p.url && (!SOCIAL.test(h) || SHORTENER.test(h)) ? cleanUrl(p.url) : null;
    // Already saved: by its page, the link in the post, or its name (as the post gave it, or as its page does).
    const existing = mine.find((c) => (url && (cleanUrl(c.url) === url || c.post_url === url)) || normalizeForMatch(c.title) === key || (c.post_name && normalizeForMatch(c.post_name) === key));
    items.push({ name: p.name, organization: p.organization, url, quote: p.quote, level: p.level, existingId: existing?.id ?? null });
  }
  return { items };
}

const postItem = z.object({
  name: z.string().trim().min(2).max(140),
  organization: z.string().trim().max(120).nullable().optional(),
  url: httpUrl.nullable().optional(),
  quote: z.string().trim().max(1500).nullable().optional(),
  // Read the program's page with AI for its deadline, steps and questions (agreed to on the same screen).
  read: z.boolean().default(false),
  // Where the student pasted it: the "From posts" screen, or a message in Ask Sparrow.
  from: z.enum(["post", "chat"]).default("post"),
  requestId: z.uuid(),
  confirmed: z.literal(true),
});

/** Finds an opportunity's official page by name: publik search, then one AI pick among the results (as for videos). */
async function officialPage(ctx, name, organization) {
  const q = `${name}${organization ? " " + organization : ""} official site apply high school`;
  const { results } = await webSearch(ctx, { requestId: crypto.randomUUID(), q, count: 6 });
  const candidates = [{ name, organization, results: results.filter((r) => !NOT_OFFICIAL.test(new URL(r.url).hostname)) }];
  if (!candidates[0].results.length) return null;
  const { data } = await callModel(ctx, {
    kind: "posts-pick",
    requestId: crypto.randomUUID(),
    tier: "balanced",
    system: PICK_SYSTEM,
    user: { opportunities: [{ index: 0, name, organization, results: candidates[0].results.map(({ url, title, snippet, site }) => ({ url, title, snippet, site })) }] },
    schema: pickOutput(candidates),
    maxTokens: 600,
    temperature: 0,
  });
  return data.picks.find((p) => p.index === 0)?.url || null;
}

/**
 * Adds one opportunity the student ticked: its link (a short link is opened to see where it leads), or its official
 * site found by name, then the page is read like a pasted link. What the post said stays as a note, never as a fact.
 */
async function addFromPost(ctx) {
  const body = parseWith(postItem, await ctx.body(8000), "Confirm the AI request before sending it.");
  let url = body.url || null;
  let found = "post";
  if (url && SHORTENER.test(hostOf(url))) {
    const r = await ctx.services.resolveLink(url);
    url = r.ok ? r.url : null;
  }
  if (url && SOCIAL.test(hostOf(url))) url = null;
  // Every AI call this needs (search and pick, then the read) must fit the limits before any of them starts.
  await requireBudget(ctx, (url ? 0 : 2) + (body.read ? 1 : 0));
  if (!url) {
    url = await officialPage(ctx, body.name, body.organization || null);
    found = "search";
    if (!url) return { added: false, reason: "Sparrow couldn't find its official site. Paste its link to add it." };
  }
  const { url: clean, privateLink } = inspectCaptureUrl(url);
  const note = `${body.from === "chat" ? "From what you pasted in Ask Sparrow" : "From a post"}${body.quote ? `: “${body.quote}”` : "."}${found === "search" ? " Sparrow found the official site by searching for its name." : ""}`;
  let result;
  if (privateLink) result = await finishCapture(ctx, { url: clean, title: body.name }, { source: "post", skipReason: PRIVATE_LINK_REASON });
  else {
    const page = await ctx.services.fetchPage(clean);
    if (!page.ok) {
      const saved = await saveRaw(ctx, { url: clean, title: body.name, questions: [], source: "post" });
      result = { created: saved.created, ai: { status: "skipped", reason: page.reason }, id: saved.id };
    } else {
      const text = [page.description, page.text].filter(Boolean).join("\n");
      result = await finishCapture(ctx, { url: clean, title: body.name, useAi: body.read, requestId: body.requestId }, { text, source: "post", consented: true });
    }
  }
  const id = result.id || result.capture.id;
  await ctx.db.query(
    `update captures set post_name = coalesce(post_name, $3), post_url = coalesce(post_url, $4)${result.created ? ", organization = coalesce(organization, $5), note = case when note = '' then $6 else note end" : ""}
      where id = $1 and user_id = $2`,
    [id, ctx.user.id, body.name, body.url ? cleanUrl(body.url) : null, ...(result.created ? [body.organization || null, note.slice(0, 4000)] : [])],
  );
  const row = await ownCapture(ctx, id);
  return { added: true, created: result.created, found, ai: result.ai, item: { id: row.id, title: row.title, url: cleanUrl(row.url), site: row.site, aiStatus: row.ai_status } };
}

// What the student pasted about a saved opportunity (in Ask Sparrow, for example research they did elsewhere), added
// to its notes when they press the button. It stays a note in their words: never a deadline or another fact.
const NOTE_MAX = 8000;
async function appendNote(ctx) {
  const body = parseWith(z.object({ text: z.string().trim().min(1).max(3000), from: z.enum(["chat"]).default("chat") }), await ctx.body(8000));
  const row = await ownCapture(ctx, ctx.params.id);
  const text = `From what you pasted in Ask Sparrow: “${body.text}”`;
  if ((row.note || "").includes(body.text)) return { added: false, note: row.note };
  const note = row.note ? `${row.note}\n\n${text}` : text;
  if (note.length > NOTE_MAX) fail(422, "Its notes are full. Open it and make some room first.");
  const [r] = await ctx.db.query("update captures set note = $3, updated_at = now() where id = $1 and user_id = $2 returning note", [row.id, ctx.user.id, note]);
  return { added: true, note: r.note };
}

// ---------- the list and one opportunity ----------

async function list(ctx) {
  const rows = await ctx.db.query(
    `select ${CAPTURE_FIELDS},
       (select count(*)::int from capture_questions q where q.capture_id = c.id) as q_total,
       (select count(*)::int from capture_questions q where q.capture_id = c.id and q.status = 'ready') as q_ready,
       (select count(*)::int from capture_questions q where q.capture_id = c.id and q.status = 'draft') as q_drafted,
       (select count(*)::int from capture_steps s where s.capture_id = c.id) as s_total,
       (select count(*)::int from capture_steps s where s.capture_id = c.id and s.done_at is null) as s_left,
       (select s.title from capture_steps s where s.capture_id = c.id and s.done_at is null order by s.position limit 1) as s_next,
       ${PAGE_CHANGED}
     from captures c where c.user_id = $1
     order by (c.status in ('submitted', 'accepted', 'closed')), c.deadline nulls last, c.created_at desc`,
    [ctx.user.id],
  );
  return { items: rows.map(captureJson) };
}

async function detail(ctx) {
  return detailJson(ctx, await ownCapture(ctx, ctx.params.id));
}

const text = (max) => z.string().trim().max(max);
const capturePatch = z
  .object({
    title: text(300).min(1, "Give it a name."),
    organization: text(120).nullable(),
    summary: text(600).nullable(),
    deadline: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
    status: z.enum(STATUSES),
    note: text(8000),
    // What happened after applying, as the student tells it.
    result: z.enum(RESULTS).nullable(),
  })
  .partial()
  .strict();
const CAPTURE_COLUMNS = { title: "title", organization: "organization", summary: "summary", deadline: "deadline", status: "status", note: "note" };

async function patchCapture(ctx) {
  const patch = parseWith(capturePatch, await ctx.body(20_000));
  await ownCapture(ctx, ctx.params.id);
  const sets = [], params = [ctx.params.id];
  for (const [k, v] of Object.entries(patch)) {
    if (k === "result") continue;
    params.push(v === "" ? null : v);
    sets.push(`${CAPTURE_COLUMNS[k]} = $${params.length}${k === "deadline" ? "::date" : ""}`);
    if (k === "deadline") sets.push("deadline_quote = null");
  }
  if (patch.result !== undefined) {
    const n = params.push(patch.result);
    sets.push(`result = $${n}::text`, `result_at = case when $${n}::text is null then null else now() end`);
    // The result moves the opportunity along unless the student set the status in the same change.
    if (patch.status === undefined && patch.result === "accepted") sets.push("status = 'accepted'");
    else if (patch.status === undefined && (patch.result === "not_accepted" || patch.result === "withdrew")) sets.push("status = 'closed'");
    else if (patch.status === undefined && patch.result === "waitlisted") sets.push("status = case when status in ('saved', 'working') then 'submitted' else status end");
  } else if (patch.status === "accepted") sets.push("result = coalesce(result, 'accepted')", "result_at = coalesce(result_at, now())");
  if (sets.length) await ctx.db.query(`update captures set ${sets.join(", ")}, updated_at = now() where id = $1`, params);
  return detailJson(ctx, await ownCapture(ctx, ctx.params.id));
}

/** The student has seen what changed on the official page. */
async function seenChange(ctx) {
  await ownCapture(ctx, ctx.params.id);
  await ctx.db.query("update captures set page_seen_at = now() where id = $1", [ctx.params.id]);
  return detailJson(ctx, await ownCapture(ctx, ctx.params.id));
}

async function deleteCapture(ctx) {
  const rows = await ctx.db.query("delete from captures where id = $1 and user_id = $2 returning id", [ctx.params.id, ctx.user.id]);
  if (!rows.length) fail(404, "That opportunity isn't in your list.");
  return { deleted: true };
}

// ---------- checklist ----------

const stepFields = { title: text(160).min(1, "Write the step."), due: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional() };

async function addStep(ctx) {
  const step = parseWith(z.object(stepFields), await ctx.body(1000));
  await ownCapture(ctx, ctx.params.id);
  const [row] = await ctx.db.query(
    `insert into capture_steps (capture_id, user_id, title, due, position)
     values ($1, $2, $3, $4, (select coalesce(max(position), -1) + 1 from capture_steps where capture_id = $1))
     returning *, due::text as due`,
    [ctx.params.id, ctx.user.id, step.title, step.due ?? null],
  );
  return stepJson(row);
}

async function patchStep(ctx) {
  const patch = parseWith(z.object({ ...stepFields, title: stepFields.title.optional(), done: z.boolean().optional() }).strict(), await ctx.body(1000));
  const sets = [], params = [ctx.params.id, ctx.user.id];
  if (patch.title !== undefined) sets.push(`title = $${params.push(patch.title)}`);
  if (patch.due !== undefined) sets.push(`due = $${params.push(patch.due)}::date`);
  if (patch.done !== undefined) sets.push(patch.done ? "done_at = coalesce(done_at, now())" : "done_at = null");
  if (!sets.length) fail(400, "Nothing to change.");
  const rows = await ctx.db.query(`update capture_steps set ${sets.join(", ")} where id = $1 and user_id = $2 returning *, due::text as due`, params);
  if (!rows[0]) fail(404, "That step is gone.");
  return stepJson(rows[0]);
}

async function deleteStep(ctx) {
  const rows = await ctx.db.query("delete from capture_steps where id = $1 and user_id = $2 returning id", [ctx.params.id, ctx.user.id]);
  if (!rows.length) fail(404, "That step is gone.");
  return { deleted: true };
}

// ---------- questions ----------

async function addQuestion(ctx) {
  const q = parseWith(z.object({ prompt: text(700).min(4, "Write the question."), limit: text(60).nullable().optional() }), await ctx.body(2000));
  await ownCapture(ctx, ctx.params.id);
  const [{ n }] = await ctx.db.query("select count(*)::int as n from capture_questions where capture_id = $1", [ctx.params.id]);
  if (n >= MAX_QUESTIONS) fail(400, `Up to ${MAX_QUESTIONS} questions per opportunity.`);
  const [row] = await ctx.db.query(
    `insert into capture_questions (capture_id, user_id, position, prompt, limit_text)
     values ($1, $2, (select coalesce(max(position), -1) + 1 from capture_questions where capture_id = $1), $3, $4) returning *`,
    [ctx.params.id, ctx.user.id, q.prompt, q.limit || null],
  );
  return questionJson(row);
}

async function patchQuestion(ctx) {
  const patch = parseWith(
    z.object({ prompt: text(700).min(4), limit: text(60).nullable(), draft: z.string().max(12_000), status: z.enum(["todo", "draft", "ready"]) }).partial().strict(),
    await ctx.body(16_000),
  );
  const sets = [], params = [ctx.params.id, ctx.user.id];
  if (patch.prompt !== undefined) sets.push(`prompt = $${params.push(patch.prompt)}`);
  if (patch.limit !== undefined) sets.push(`limit_text = $${params.push(patch.limit || null)}`);
  if (patch.draft !== undefined) {
    sets.push(`draft = $${params.push(patch.draft)}`);
    if (patch.status === undefined) sets.push(`status = case when $${params.length} = '' then 'todo' when status = 'todo' then 'draft' else status end`);
  }
  if (patch.status !== undefined) sets.push(`status = $${params.push(patch.status)}`);
  if (!sets.length) fail(400, "Nothing to change.");
  const rows = await ctx.db.query(`update capture_questions set ${sets.join(", ")}, updated_at = now() where id = $1 and user_id = $2 returning *`, params);
  if (!rows[0]) fail(404, "That question is gone.");
  return questionJson(rows[0]);
}

async function deleteQuestion(ctx) {
  const rows = await ctx.db.query("delete from capture_questions where id = $1 and user_id = $2 returning id", [ctx.params.id, ctx.user.id]);
  if (!rows.length) fail(404, "That question is gone.");
  return { deleted: true };
}

/** Keeps a finished answer in the answer bank, so the next application can start from it. */
async function questionToBank(ctx) {
  const body = parseWith(z.object({ title: text(200).optional(), category: text(30).optional() }), await ctx.body(1000));
  const [q] = await ctx.db.query("select * from capture_questions where id = $1 and user_id = $2", [ctx.params.id, ctx.user.id]);
  if (!q) fail(404, "That question is gone.");
  if (!q.draft.trim()) fail(400, "Write an answer first.");
  const { CATEGORY_IDS } = await import("../../shared/answers.mjs");
  const [a] = await ctx.db.query(
    "insert into answers (user_id, category, title, body) values ($1, $2, $3, $4) returning id, title",
    [ctx.user.id, CATEGORY_IDS.includes(body.category) ? body.category : "other", (body.title || q.prompt).slice(0, 200), q.draft.slice(0, 12_000)],
  );
  await ctx.db.query("update capture_questions set answer_id = $2 where id = $1", [q.id, a.id]);
  return { answer: { id: a.id, title: a.title } };
}

// ---------- AI drafts from the answer bank ----------

async function draft(ctx) {
  const body = parseWith(
    z.object({ requestId: z.uuid(), confirmed: z.literal(true), questionIds: z.array(z.uuid()).max(MAX_QUESTIONS).optional() }),
    await ctx.body(4000),
    "Confirm the AI request before sending it.",
  );
  const row = await ownCapture(ctx, ctx.params.id);
  const all = await ctx.db.query("select * from capture_questions where capture_id = $1 order by position", [row.id]);
  const chosen = body.questionIds ? all.filter((q) => body.questionIds.includes(q.id)) : all.filter((q) => !q.draft.trim());
  if (!chosen.length) fail(400, body.questionIds ? "Choose a question to draft." : "Every question already has a draft.");
  const answers = await ctx.db.query("select id, category, title, body from answers where user_id = $1 and body <> '' order by updated_at desc limit 40", [ctx.user.id]);
  if (!answers.length) fail(400, "Add a few answers to your answer bank first. Sparrow drafts only from your own words.");
  const keywords = new Set(normalizeForMatch(chosen.map((q) => q.prompt).join(" ")).split(" ").filter((word) => word.length >= 4));
  const ranked = answers.map((answer) => {
    const words = new Set(normalizeForMatch(`${answer.category} ${answer.title} ${answer.body}`).split(" "));
    const score = [...keywords].filter((word) => words.has(word)).length;
    return { answer, score };
  }).sort((a, b) => b.score - a.score);
  const matches = ranked.filter(({ score }) => score > 0);
  const material = (matches.length ? matches.slice(0, 5) : ranked.slice(0, 2)).map(({ answer }) => ({
    id: answer.id,
    topic: redactAiText(answer.title),
    text: redactAiText(answer.body).slice(0, 3000),
  }));
  const { data } = await callModel(ctx, {
    kind: "draft",
    requestId: body.requestId,
    tier: "balanced",
    system: DRAFT_SYSTEM,
    user: {
      opportunity: { title: redactAiText(row.title), organization: redactAiText(row.organization), summary: redactAiText(row.summary) },
      questions: chosen.map((q) => ({ questionId: q.id, prompt: redactAiText(q.prompt), limit: redactAiText(q.limit_text) })),
      savedAnswers: material,
    },
    schema: draftOutput(chosen.map((q) => q.id), material.map((m) => m.id)),
    maxTokens: 4000,
    temperature: 0.4,
  });
  for (const d of data.drafts)
    await ctx.db.query("update capture_questions set draft = $3, status = 'draft', answer_id = $4, updated_at = now() where id = $1 and user_id = $2", [
      d.questionId, ctx.user.id, d.text, d.usedAnswerIds[0] ?? null,
    ]);
  return detailJson(ctx, row);
}

// ---------- recommenders (Sparrow never contacts them; the student does) ----------

const recommenderFields = {
  name: text(80).min(1, "Write their name."),
  role: z.enum(RECOMMENDER_ROLES),
  email: z.union([z.literal(""), z.email("That email doesn't look right.").max(200)]).nullable(),
  status: z.enum(RECOMMENDER_STATUSES),
  askedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  due: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  note: text(1000),
};

async function addRecommender(ctx) {
  const r = parseWith(z.object(recommenderFields).partial().required({ name: true }).strict(), await ctx.body(4000));
  await ownCapture(ctx, ctx.params.id);
  const [{ n }] = await ctx.db.query("select count(*)::int as n from recommenders where capture_id = $1", [ctx.params.id]);
  if (n >= MAX_RECOMMENDERS) fail(400, `Up to ${MAX_RECOMMENDERS} recommenders per opportunity.`);
  const [row] = await ctx.db.query(
    `insert into recommenders (capture_id, user_id, name, role, email, status, asked_on, due, note)
     values ($1, $2, $3, $4, $5, $6, $7::date, $8::date, $9) returning *, asked_on::text as asked_on, due::text as due`,
    [ctx.params.id, ctx.user.id, r.name, r.role || "teacher", r.email || null, r.status || "to_ask", r.askedOn ?? null, r.due ?? null, r.note || ""],
  );
  return recommenderJson(row);
}

const RECOMMENDER_COLUMNS = { name: "name", role: "role", email: "email", status: "status", askedOn: "asked_on", due: "due", note: "note" };

async function patchRecommender(ctx) {
  const patch = parseWith(z.object(recommenderFields).partial().strict(), await ctx.body(4000));
  const sets = [], params = [ctx.params.id, ctx.user.id];
  for (const [k, v] of Object.entries(patch)) {
    const n = params.push(v === "" ? null : v);
    sets.push(`${RECOMMENDER_COLUMNS[k]} = $${n}${k === "askedOn" || k === "due" ? "::date" : ""}`);
  }
  // Marking someone as asked fills in today, unless a date came with it.
  if (patch.status === "asked" && patch.askedOn === undefined) sets.push("asked_on = coalesce(asked_on, current_date)");
  if (!sets.length) fail(400, "Nothing to change.");
  const rows = await ctx.db.query(
    `update recommenders set ${sets.join(", ")}, updated_at = now() where id = $1 and user_id = $2 returning *, asked_on::text as asked_on, due::text as due`,
    params,
  );
  if (!rows[0]) fail(404, "That recommender is gone.");
  return recommenderJson(rows[0]);
}

async function deleteRecommender(ctx) {
  const rows = await ctx.db.query("delete from recommenders where id = $1 and user_id = $2 returning id", [ctx.params.id, ctx.user.id]);
  if (!rows.length) fail(404, "That recommender is gone.");
  return { deleted: true };
}

// ---------- send to a friend ----------

/** A link to this opportunity's public facts (never the student's notes, answers, checklist or status). */
async function share(ctx) {
  const row = await ownCapture(ctx, ctx.params.id);
  const token = randomBytes(12).toString("base64url");
  await ctx.db.query("insert into share_links (token, capture_id, user_id) values ($1, $2, $3) on conflict (capture_id) do nothing", [token, row.id, ctx.user.id]);
  return detailJson(ctx, row);
}

async function unshare(ctx) {
  const row = await ownCapture(ctx, ctx.params.id);
  await ctx.db.query("delete from share_links where capture_id = $1", [row.id]);
  return detailJson(ctx, row);
}

// ---------- calendar ----------

/** Everything dated in a student's list: deadlines, checklist steps and when letters are due. */
export async function calendarEvents(db, userId, origin) {
  const [captures, steps, letters] = await Promise.all([
    db.query(
      "select id, title, url, deadline::text as deadline, deadline_quote from captures where user_id = $1 and deadline is not null and status not in ('closed')",
      [userId],
    ),
    db.query(
      `select s.id, s.title, s.due::text as due, c.id as capture_id, c.title as capture_title, c.deadline::text as capture_deadline
         from capture_steps s join captures c on c.id = s.capture_id
        where s.user_id = $1 and s.due is not null and s.done_at is null and c.status not in ('closed')`,
      [userId],
    ),
    db.query(
      `select r.id, r.name, r.due::text as due, c.id as capture_id, c.title as capture_title from recommenders r join captures c on c.id = r.capture_id
        where r.user_id = $1 and r.due is not null and r.status <> 'submitted' and c.status not in ('closed')`,
      [userId],
    ),
  ]);
  const page = (id) => `${origin}/app/o/${id}`;
  return [
    ...captures.map((c) => ({
      uid: "deadline-" + c.id,
      date: c.deadline,
      title: `Deadline: ${c.title}`,
      description: [c.deadline_quote && `From the page: "${c.deadline_quote}"`, `In Sparrow: ${page(c.id)}`, `Official page: ${cleanUrl(c.url)}`].filter(Boolean).join("\n"),
      url: page(c.id),
      alarm: true,
    })),
    // A last step due on the deadline itself is already the deadline event.
    ...steps
      .filter((s) => s.due !== s.capture_deadline)
      .map((s) => ({ uid: "step-" + s.id, date: s.due, title: `${s.title} (${s.capture_title})`, description: `In Sparrow: ${page(s.capture_id)}`, url: page(s.capture_id) })),
    ...letters.map((r) => ({
      uid: "letter-" + r.id,
      date: r.due,
      title: `Letter due from ${r.name} (${r.capture_title})`,
      description: `In Sparrow: ${page(r.capture_id)}`,
      url: page(r.capture_id),
      alarm: true,
    })),
  ];
}

async function calendar(ctx) {
  const events = await calendarEvents(ctx.db, ctx.user.id, appOrigin(ctx.req));
  return respond(200, buildCalendar(events, ctx.services.now()), {
    raw: true,
    headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'attachment; filename="sparrow-deadlines.ics"' },
  });
}

export default [
  { method: "POST", path: "/api/captures", access: "app", token: true, handler: capture, limit: 200_000 },
  { method: "POST", path: "/api/captures/link", access: "app", handler: captureLink },
  { method: "POST", path: "/api/captures/video", access: "app", handler: fromVideo, limit: 4_200_000 },
  { method: "POST", path: "/api/captures/posts", access: "app", handler: fromPosts, limit: 40_000 },
  { method: "POST", path: "/api/captures/posts/add", access: "app", handler: addFromPost },
  { method: "GET", path: "/api/captures", access: "app", handler: list },
  { method: "GET", path: "/api/captures/:id", access: "app", handler: detail },
  { method: "PATCH", path: "/api/captures/:id", access: "app", handler: patchCapture },
  { method: "DELETE", path: "/api/captures/:id", access: "app", handler: deleteCapture },
  { method: "POST", path: "/api/captures/:id/read", access: "app", handler: reread },
  { method: "POST", path: "/api/captures/:id/note", access: "app", handler: appendNote },
  { method: "POST", path: "/api/captures/:id/rate", access: "app", token: true, handler: lookupAcceptance },
  { method: "POST", path: "/api/captures/:id/steps", access: "app", handler: addStep },
  { method: "PATCH", path: "/api/steps/:id", access: "app", handler: patchStep },
  { method: "DELETE", path: "/api/steps/:id", access: "app", handler: deleteStep },
  { method: "POST", path: "/api/captures/:id/questions", access: "app", handler: addQuestion },
  { method: "PATCH", path: "/api/questions/:id", access: "app", handler: patchQuestion, limit: 16_000 },
  { method: "DELETE", path: "/api/questions/:id", access: "app", handler: deleteQuestion },
  { method: "POST", path: "/api/questions/:id/to-bank", access: "app", handler: questionToBank },
  { method: "POST", path: "/api/captures/:id/draft", access: "app", handler: draft },
  { method: "POST", path: "/api/captures/:id/seen-change", access: "app", handler: seenChange },
  { method: "POST", path: "/api/captures/:id/recommenders", access: "app", handler: addRecommender },
  { method: "PATCH", path: "/api/recommenders/:id", access: "app", handler: patchRecommender },
  { method: "DELETE", path: "/api/recommenders/:id", access: "app", handler: deleteRecommender },
  { method: "POST", path: "/api/captures/:id/share", access: "app", handler: share },
  { method: "DELETE", path: "/api/captures/:id/share", access: "app", handler: unshare },
  { method: "GET", path: "/api/calendar.ics", access: "app", handler: calendar },
];
