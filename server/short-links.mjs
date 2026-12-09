// Short links in posts (lnkd.in, bit.ly and the like) are opened once, with the same honest, private-network-safe
// fetch as any page, to learn where they lead. A redirect gives the address; LinkedIn's own "you're leaving LinkedIn"
// page names it in a link. Nothing is retried, and a link that won't open is reported as such.
import { decodeEntities } from "./safe-fetch.mjs";

export const SHORTENER = /(^|\.)(lnkd\.in|bit\.ly|tinyurl\.com|t\.co|buff\.ly|ow\.ly|rebrand\.ly|shorturl\.at|tiny\.cc|rb\.gy|cutt\.ly|is\.gd|bl\.ink)$/i;
// Pages about a post, a person or a hashtag, never an opportunity's own page.
export const SOCIAL = /(^|\.)(linkedin\.com|licdn\.com|lnkd\.in|facebook\.com|instagram\.com|x\.com|twitter\.com|tiktok\.com|youtube\.com|youtu\.be|reddit\.com|threads\.net)$/i;

const host = (url) => {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "";
  }
};

/** The first link on a LinkedIn page that leaves LinkedIn (its "external link" notice). */
export function externalLinkIn(html) {
  for (const m of html.matchAll(/href\s*=\s*["']([^"']+)["']/gi)) {
    const href = decodeEntities(m[1]).trim();
    if (!/^https?:\/\//i.test(href)) continue;
    const h = host(href);
    if (h && !SOCIAL.test(h) && !/(^|\.)(w3\.org|schema\.org|microsoft\.com|apple\.com|google\.com)$/i.test(h)) return href;
  }
  return null;
}

/** read: the safe raw reader from safe-fetch.mjs. Answers { ok, url } or { ok: false, reason }. */
export function createLinkResolver(read) {
  return async function resolveLink(raw) {
    const r = await read(raw, { maxBytes: 600_000, accept: /^text\/html\b/i });
    if (!r.ok) return { ok: false, reason: "The short link didn't open." };
    if (!SOCIAL.test(host(r.url)) && !SHORTENER.test(host(r.url))) return { ok: true, url: r.url };
    const out = externalLinkIn(r.text || "");
    return out ? { ok: true, url: out } : { ok: false, reason: "The short link didn't say where it leads." };
  };
}
