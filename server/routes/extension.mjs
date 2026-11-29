// Connecting the Chrome extension. The website (signed in with cookies) mints a long random token and hands it to the
// extension once; only its SHA-256 is stored. Tokens end when revoked, or when the person signs out everywhere.
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { fail, parseWith } from "../http.mjs";

export const hashToken = (token) => createHash("sha256").update("sparrow-extension:" + token).digest("hex");
const MAX_TOKENS = 10;

async function connect(ctx) {
  const { label } = parseWith(z.object({ label: z.string().trim().min(1).max(60).default("Chrome") }), await ctx.body(512));
  const [{ n }] = await ctx.db.query("select count(*)::int as n from extension_tokens where user_id = $1", [ctx.user.id]);
  if (n >= MAX_TOKENS) fail(409, "You've connected 10 browsers. Disconnect one in Settings first.");
  const token = "spx_" + randomBytes(32).toString("base64url");
  const [row] = await ctx.db.query(
    `insert into extension_tokens (user_id, token_hash, label, session_version)
     select $1, $2, $3, session_version from app_users where id = $1 returning id, label, created_at`,
    [ctx.user.id, hashToken(token), label],
  );
  return { token, connection: connectionJson(row) };
}

const connectionJson = (row) => ({ id: row.id, label: row.label, createdAt: row.created_at, lastUsedAt: row.last_used_at ?? null });

async function list(ctx) {
  const rows = await ctx.db.query(
    `select t.id, t.label, t.created_at, t.last_used_at from extension_tokens t join app_users u on u.id = t.user_id
      where t.user_id = $1 and t.session_version = u.session_version order by t.created_at desc`,
    [ctx.user.id],
  );
  return { connections: rows.map(connectionJson) };
}

async function revoke(ctx) {
  const rows = await ctx.db.query("delete from extension_tokens where id = $1 and user_id = $2 returning id", [ctx.params.id, ctx.user.id]);
  if (!rows.length) fail(404, "That connection is already gone.");
  return { revoked: true };
}

/** What the extension shows in its popup. */
async function me(ctx) {
  const [p] = await ctx.db.query("select first_name, settings from profiles where user_id = $1", [ctx.user.id]);
  const [{ n }] = await ctx.db.query("select count(*)::int as n from captures where user_id = $1", [ctx.user.id]);
  return { name: p?.first_name || ctx.user.name || null, aiCapture: p?.settings?.aiCapture === true, captures: n };
}

/** The extension disconnects itself (for example, "Disconnect" in its popup). */
async function forget(ctx) {
  const token = /^Bearer (\S+)$/.exec(String(ctx.req.headers.authorization || ""))?.[1];
  if (token) await ctx.db.query("delete from extension_tokens where token_hash = $1", [hashToken(token)]);
  return { revoked: true };
}

export default [
  { method: "POST", path: "/api/extension/connect", access: "app", handler: connect },
  { method: "GET", path: "/api/extension/connections", access: "app", handler: list },
  { method: "DELETE", path: "/api/extension/connections/:id", access: "app", handler: revoke },
  { method: "GET", path: "/api/extension/me", access: "app", token: true, handler: me },
  { method: "POST", path: "/api/extension/disconnect", access: "user", token: true, handler: forget },
];
