// Same-origin JSON client. Errors carry the server's message, plus publik's one top-up link on 402.
export class ApiError extends Error {
  constructor(status, body) {
    super(body?.error || (status === 0 ? "Sparrow can't reach the server. Check your connection." : "Something went wrong. Try again."));
    this.status = status;
    this.code = body?.code ?? null;
    this.topUpUrl = body?.topUpUrl ?? null;
    this.insideUrl = body?.insideUrl ?? null;
    this.providerRequestId = body?.providerRequestId ?? null;
    this.retryAfter = body?.retryAfter ?? null;
    this.slug = body?.slug ?? null;
  }
}

const listeners = new Set();
/** Called for every failed request (used to react to an ended session or the publik gate). */
export const onApiError = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

// In the demo, requests are answered in the browser (lib/demo.js) instead of by Sparrow's server.
let transport = null;
export const setTransport = (fn) => (transport = fn);

export async function api(path, { method = "GET", body, signal } = {}) {
  if (transport) {
    try {
      return await transport(method, path, body);
    } catch (error) {
      if (error instanceof ApiError) for (const fn of listeners) fn(error);
      throw error;
    }
  }
  let res;
  try {
    res = await fetch(path, {
      method,
      credentials: "same-origin",
      headers: method === "GET" ? { accept: "application/json" } : { "content-type": "application/json", accept: "application/json" },
      body: method === "GET" ? undefined : JSON.stringify(body ?? {}),
      signal,
    });
  } catch (error) {
    if (error?.name === "AbortError") throw error;
    throw new ApiError(0, null);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const error = new ApiError(res.status, data);
    for (const fn of listeners) fn(error);
    throw error;
  }
  return data;
}

api.get = (path, options) => api(path, options);
api.post = (path, body) => api(path, { method: "POST", body });
api.patch = (path, body) => api(path, { method: "PATCH", body });
api.put = (path, body) => api(path, { method: "PUT", body });
api.del = (path, body) => api(path, { method: "DELETE", body });

export const uuid = () =>
  crypto.randomUUID?.() ??
  "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16));

export function query(params) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== "" && v !== false) q.set(k, v === true ? "1" : String(v));
  const s = q.toString();
  return s ? "?" + s : "";
}

// Requests started early, while the session check is still running, and handed to the first screen that asks.
const early = new Map();
export function prefetch(path) {
  if (!early.has(path)) early.set(path, { at: Date.now(), result: fetchQuietly(path) });
}
/** The early result for `path` (used once), or a fresh request. */
export async function getOnce(path) {
  const pending = early.get(path);
  early.delete(path);
  if (!pending || Date.now() - pending.at > 10_000) return api.get(path); // too old to trust
  const result = await pending.result;
  if (result && result.__error) return api.get(path); // e.g. signed out at the time; ask again now
  return result;
}

/** An early request that doesn't trigger the signed-out or publik-gate handlers; the session check decides those. */
async function fetchQuietly(path) {
  try {
    const res = await fetch(path, { credentials: "same-origin", headers: { accept: "application/json" } });
    const data = await res.json().catch(() => null);
    return res.ok ? data : { __error: new ApiError(res.status, data) };
  } catch (error) {
    return { __error: error };
  }
}
