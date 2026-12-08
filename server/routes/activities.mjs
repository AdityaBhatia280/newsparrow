// The activities list: activities and honors in the Common App's shape (with its character limits), kept in the
// student's own words. Programs they got into can start an entry; Sparrow never writes the description for them.
import { z } from "zod";
import { ACTIVITY_CATEGORIES, HONOR_LEVELS, LIMITS, ids } from "../../shared/taxonomy.mjs";
import { pgArray } from "../db/index.mjs";
import { fail, parseWith } from "../http.mjs";
import { ownCapture } from "./captures.mjs";

// Room for more than the Common App takes; the app shows which ones would be on it (the first 10 and 5).
export const MAX = { activity: 25, honor: 10 };
const iso = (v) => (v instanceof Date ? v.toISOString() : v ?? null);

const activityJson = (r) => ({
  id: r.id,
  kind: r.kind,
  captureId: r.capture_id ?? null,
  category: r.category ?? null,
  title: r.title,
  organization: r.organization,
  description: r.description,
  grades: (r.grades || []).map(Number),
  timing: r.timing ?? null,
  hoursPerWeek: r.hours_per_week ?? null,
  weeksPerYear: r.weeks_per_year ?? null,
  levels: r.levels || [],
  sort: r.sort,
  updatedAt: iso(r.updated_at),
});

const fields = {
  category: z.enum(ACTIVITY_CATEGORIES).nullable(),
  title: z.string().trim().max(LIMITS.honor),
  organization: z.string().trim().max(LIMITS.organization),
  description: z.string().trim().max(LIMITS.description),
  grades: z.array(z.number().int().min(9).max(12)).max(4),
  timing: z.enum(["school", "break", "all_year"]).nullable(),
  hoursPerWeek: z.number().int().min(0).max(168).nullable(),
  weeksPerYear: z.number().int().min(0).max(52).nullable(),
  levels: z.array(z.enum(ids(HONOR_LEVELS))).max(4),
};
const COLUMNS = {
  category: "category", title: "title", organization: "organization", description: "description", grades: ["grades", "smallint[]"],
  timing: "timing", hoursPerWeek: "hours_per_week", weeksPerYear: "weeks_per_year", levels: ["levels", "text[]"],
};

function checkLimits(kind, value) {
  if (kind === "activity" && value.title !== undefined && value.title.length > LIMITS.position)
    fail(400, `Keep the position or leadership description to ${LIMITS.position} characters.`);
}

async function list(ctx) {
  const rows = await ctx.db.query("select * from activities where user_id = $1 order by kind, sort, created_at", [ctx.user.id]);
  return { activities: rows.filter((r) => r.kind === "activity").map(activityJson), honors: rows.filter((r) => r.kind === "honor").map(activityJson), max: MAX };
}

async function insert(ctx, kind, value, captureId = null) {
  const [{ n }] = await ctx.db.query("select count(*)::int as n from activities where user_id = $1 and kind = $2", [ctx.user.id, kind]);
  if (n >= MAX[kind]) fail(400, kind === "activity" ? `Up to ${MAX.activity} activities.` : `Up to ${MAX.honor} honors.`);
  const [row] = await ctx.db.query(
    `insert into activities (user_id, kind, capture_id, category, title, organization, description, grades, timing, hours_per_week, weeks_per_year, levels, sort)
     values ($1, $2, $3, $4, $5, $6, $7, $8::smallint[], $9, $10, $11, $12::text[],
             (select coalesce(max(sort), -1) + 1 from activities where user_id = $1 and kind = $2))
     returning *`,
    [
      ctx.user.id, kind, captureId, kind === "activity" ? value.category ?? null : null, value.title ?? "", value.organization ?? "",
      value.description ?? "", pgArray(value.grades ?? []), value.timing ?? null, value.hoursPerWeek ?? null, value.weeksPerYear ?? null,
      pgArray(kind === "honor" ? value.levels ?? [] : []),
    ],
  );
  return row;
}

async function create(ctx) {
  const body = parseWith(z.object({ kind: z.enum(["activity", "honor"]), ...fields }).partial().required({ kind: true }).strict(), await ctx.body(4000));
  checkLimits(body.kind, body);
  return activityJson(await insert(ctx, body.kind, body));
}

async function patch(ctx) {
  const body = parseWith(z.object(fields).partial().strict(), await ctx.body(4000));
  const [current] = await ctx.db.query("select kind from activities where id = $1 and user_id = $2", [ctx.params.id, ctx.user.id]);
  if (!current) fail(404, "That entry is gone.");
  checkLimits(current.kind, body);
  const sets = [], params = [ctx.params.id, ctx.user.id];
  for (const [k, v] of Object.entries(body)) {
    const [column, cast] = Array.isArray(COLUMNS[k]) ? COLUMNS[k] : [COLUMNS[k]];
    const n = params.push(cast ? pgArray([...new Set(v)].sort()) : v);
    sets.push(`${column} = $${n}${cast ? "::" + cast : ""}`);
  }
  if (!sets.length) fail(400, "Nothing to change.");
  const [row] = await ctx.db.query(`update activities set ${sets.join(", ")}, updated_at = now() where id = $1 and user_id = $2 returning *`, params);
  return activityJson(row);
}

async function remove(ctx) {
  const rows = await ctx.db.query("delete from activities where id = $1 and user_id = $2 returning id", [ctx.params.id, ctx.user.id]);
  if (!rows.length) fail(404, "That entry is gone.");
  return { deleted: true };
}

/** New order for one list: every id of that kind, in order. */
async function reorder(ctx) {
  const body = parseWith(z.object({ kind: z.enum(["activity", "honor"]), ids: z.array(z.uuid()).max(MAX.activity) }), await ctx.body(4000));
  const rows = await ctx.db.query("select id from activities where user_id = $1 and kind = $2", [ctx.user.id, body.kind]);
  const have = new Set(rows.map((r) => r.id));
  if (body.ids.length !== have.size || !body.ids.every((id) => have.has(id))) fail(409, "Your list changed. Reload and try again.");
  await ctx.db.tx(async (t) => {
    for (const [i, id] of body.ids.entries()) await t.query("update activities set sort = $3 where id = $1 and user_id = $2", [id, ctx.user.id, i]);
  });
  return list(ctx);
}

// Opportunity kinds that read as an honor on an application; the rest are activities.
const HONOR_KINDS = new Set(["award", "scholarship", "competition"]);
const CATEGORY_FOR = { research: "Research", internship: "Internship", volunteering: "Community Service (Volunteer)", job: "Work (Paid)", program: "Academic" };

/**
 * Starts an entry from an opportunity on the student's list (usually one they got into): the name and organization
 * from the page, the student's grade, and an empty description for them to write.
 */
async function fromCapture(ctx) {
  const body = parseWith(z.object({ kind: z.enum(["activity", "honor"]).optional() }), await ctx.body(500));
  const row = await ownCapture(ctx, ctx.params.id);
  const [existing] = await ctx.db.query("select * from activities where user_id = $1 and capture_id = $2", [ctx.user.id, row.id]);
  if (existing) return { entry: activityJson(existing), created: false };
  const kind = body.kind || (HONOR_KINDS.has(row.kind) ? "honor" : "activity");
  const [profile] = await ctx.db.query("select grade from profiles where user_id = $1", [ctx.user.id]);
  const title = kind === "honor" ? row.title.slice(0, LIMITS.honor) : "";
  const entry = await insert(
    ctx,
    kind,
    {
      title,
      organization: kind === "activity" ? (row.organization || row.title).slice(0, LIMITS.organization) : "",
      category: kind === "activity" ? CATEGORY_FOR[row.kind] ?? null : null,
      grades: profile?.grade ? [profile.grade] : [],
      timing: kind === "activity" && row.kind === "program" ? "break" : null,
    },
    row.id,
  );
  return { entry: activityJson(entry), created: true };
}

export default [
  { method: "GET", path: "/api/activities", access: "app", handler: list },
  { method: "POST", path: "/api/activities", access: "app", handler: create },
  { method: "POST", path: "/api/activities/order", access: "app", handler: reorder },
  { method: "PATCH", path: "/api/activities/:id", access: "app", handler: patch },
  { method: "DELETE", path: "/api/activities/:id", access: "app", handler: remove },
  { method: "POST", path: "/api/captures/:id/activity", access: "app", handler: fromCapture },
];
