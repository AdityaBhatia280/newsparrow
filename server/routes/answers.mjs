// The answer bank: the student's own answers to the questions applications keep asking.
import { z } from "zod";
import { CATEGORY_IDS } from "../../shared/answers.mjs";
import { redactContact } from "../../shared/text.mjs";
import { RESUME_SYSTEM, resumeOutput } from "../ai/capture.mjs";
import { callModel } from "../ai/client.mjs";
import { fail, parseWith } from "../http.mjs";

const MAX_ANSWERS = 200;
const fields = {
  category: z.enum(CATEGORY_IDS).default("other"),
  title: z.string().trim().min(1, "Give this answer a question or topic.").max(200),
  body: z.string().max(12_000, "Answers can be up to 12,000 characters.").default(""),
};

const answerJson = (r) => ({
  id: r.id,
  category: r.category,
  title: r.title,
  body: r.body,
  uses: r.uses ?? 0,
  updatedAt: r.updated_at instanceof Date ? r.updated_at.toISOString() : r.updated_at,
});

async function list(ctx) {
  const rows = await ctx.db.query(
    `select a.*, (select count(*)::int from capture_questions q where q.answer_id = a.id) as uses
       from answers a where a.user_id = $1 order by a.updated_at desc`,
    [ctx.user.id],
  );
  return { items: rows.map(answerJson) };
}

async function create(ctx) {
  const a = parseWith(z.object(fields), await ctx.body(16_000));
  const [{ n }] = await ctx.db.query("select count(*)::int as n from answers where user_id = $1", [ctx.user.id]);
  if (n >= MAX_ANSWERS) fail(409, `Your answer bank holds up to ${MAX_ANSWERS} answers.`);
  const [row] = await ctx.db.query("insert into answers (user_id, category, title, body) values ($1, $2, $3, $4) returning *", [
    ctx.user.id, a.category, a.title, a.body,
  ]);
  return answerJson(row);
}

async function patch(ctx) {
  const p = parseWith(z.object({ category: fields.category.unwrap(), title: fields.title, body: fields.body.unwrap() }).partial().strict(), await ctx.body(16_000));
  const sets = [], params = [ctx.params.id, ctx.user.id];
  for (const [k, v] of Object.entries(p)) sets.push(`${k} = $${params.push(v)}`);
  if (!sets.length) fail(400, "Nothing to change.");
  const rows = await ctx.db.query(`update answers set ${sets.join(", ")}, updated_at = now() where id = $1 and user_id = $2 returning *`, params);
  if (!rows[0]) fail(404, "That answer is gone.");
  return answerJson(rows[0]);
}

async function remove(ctx) {
  const rows = await ctx.db.query("delete from answers where id = $1 and user_id = $2 returning id", [ctx.params.id, ctx.user.id]);
  if (!rows.length) fail(404, "That answer is gone.");
  return { deleted: true };
}

/** A resume (read in the browser, contact details removed there and again here) becomes answer-bank entries. */
async function fromResume(ctx) {
  const body = parseWith(
    z.object({
      text: z.string().max(20_000).refine((t) => t.trim().length >= 40, "Add a little more text from your resume first."),
      requestId: z.uuid(),
      confirmed: z.literal(true),
    }),
    await ctx.body(30_000),
    "Confirm the AI request before sending it.",
  );
  const text = redactContact(body.text).replace(/(?:pat_|pk_|pbt_|sb_secret_|spx_)[A-Za-z0-9_-]{8,}/g, "[removed]");
  const { data } = await callModel(ctx, { kind: "resume", requestId: body.requestId, tier: "balanced", system: RESUME_SYSTEM, user: { resumeText: text }, schema: resumeOutput(text), maxTokens: 2500, temperature: 0.2 });
  const [{ n }] = await ctx.db.query("select count(*)::int as n from answers where user_id = $1", [ctx.user.id]);
  const room = Math.max(0, MAX_ANSWERS - n);
  const added = [];
  for (const a of data.answers.slice(0, room)) {
    const [row] = await ctx.db.query("insert into answers (user_id, category, title, body) values ($1, $2, $3, $4) returning *", [ctx.user.id, a.category, a.title, a.body]);
    added.push(answerJson(row));
  }
  return { added };
}

export default [
  { method: "GET", path: "/api/answers", access: "app", handler: list },
  { method: "POST", path: "/api/answers", access: "app", handler: create, limit: 16_000 },
  { method: "POST", path: "/api/answers/from-resume", access: "app", handler: fromResume, limit: 30_000 },
  { method: "PATCH", path: "/api/answers/:id", access: "app", handler: patch, limit: 16_000 },
  { method: "DELETE", path: "/api/answers/:id", access: "app", handler: remove },
];
