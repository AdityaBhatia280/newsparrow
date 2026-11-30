// Reading a short video's words: YouTube's title and description, TikTok's caption (its public oEmbed service), and
// Instagram's caption (the public page's preview tags). Videos themselves are never downloaded. Every request goes
// through the SSRF-safe reader.
import { decodeEntities, safeRead } from "./safe-fetch.mjs";

const clean = (s, max = 6000) => decodeEntities(String(s ?? "")).replace(/\r/g, "").replace(/[ \t]+/g, " ").trim().slice(0, max);

/** Which platform a link belongs to, and its canonical address. Null for anything else. */
export function videoLink(raw) {
  let u;
  try {
    u = new URL(String(raw).trim());
  } catch {
    return null;
  }
  const host = u.hostname.toLowerCase().replace(/^(www|m|vm|vt)\./, "");
  if (host === "youtu.be") {
    const id = u.pathname.slice(1).split("/")[0];
    return /^[\w-]{6,20}$/.test(id) ? { platform: "youtube", url: `https://www.youtube.com/watch?v=${id}` } : null;
  }
  if (host === "youtube.com") {
    const id = u.searchParams.get("v") || /^\/(?:shorts|live|embed)\/([\w-]{6,20})/.exec(u.pathname)?.[1];
    return id && /^[\w-]{6,20}$/.test(id) ? { platform: "youtube", url: `https://www.youtube.com/watch?v=${id}` } : null;
  }
  if (host === "tiktok.com") return { platform: "tiktok", url: `https://${u.hostname}${u.pathname}` };
  if (host === "instagram.com" && /^\/(reel|reels|p|tv)\/[\w-]+/.test(u.pathname)) return { platform: "instagram", url: `https://www.instagram.com${u.pathname}` };
  return null;
}

const meta = (html, prop) => {
  const m = new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]*content=["']([^"']*)["']`, "i").exec(html) ||
    new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${prop}["']`, "i").exec(html);
  return m ? clean(m[1]) : "";
};

async function youtube(link, read) {
  const page = await read(link.url, { maxBytes: 4_000_000 });
  if (!page.ok) return { ok: false, reason: page.reason };
  let title = "", description = "", author = "";
  const player = /var ytInitialPlayerResponse\s*=\s*(\{.+?\})\s*;\s*(?:var |<\/script>)/s.exec(page.text);
  if (player) {
    try {
      const d = JSON.parse(player[1]).videoDetails || {};
      title = clean(d.title, 300);
      description = clean(d.shortDescription);
      author = clean(d.author, 120);
    } catch {}
  }
  title ||= meta(page.text, "og:title");
  description ||= meta(page.text, "og:description");
  return { ok: true, title, author, text: description };
}

async function tiktok(link, read) {
  // Short links (vm.tiktok.com) redirect to the full address; the oEmbed service wants that.
  const embed = await read(`https://www.tiktok.com/oembed?url=${encodeURIComponent(link.url)}`, { json: true, maxBytes: 200_000 });
  let title = "", author = "";
  if (embed.ok) {
    try {
      const j = JSON.parse(embed.text);
      title = clean(j.title, 2200);
      author = clean(j.author_name, 120);
    } catch {}
  }
  if (!title) {
    const page = await read(link.url, { maxBytes: 4_000_000 });
    if (page.ok) {
      const desc = /"desc":"((?:[^"\\]|\\.){1,2200})"/.exec(page.text)?.[1];
      try {
        title = desc ? clean(JSON.parse(`"${desc}"`)) : meta(page.text, "og:description");
      } catch {
        title = meta(page.text, "og:description");
      }
    }
  }
  return title ? { ok: true, title: "", author, text: title } : { ok: false, reason: "TikTok didn't share this video's caption." };
}

async function instagram(link, read) {
  const page = await read(link.url, { maxBytes: 2_000_000 });
  if (!page.ok) return { ok: false, reason: page.reason };
  const text = meta(page.text, "og:description") || meta(page.text, "description");
  const title = meta(page.text, "og:title");
  // A login wall has no caption in it.
  if (!text || /^see instagram photos and videos/i.test(text)) return { ok: false, reason: "Instagram didn't share this post's caption." };
  return { ok: true, title, author: "", text };
}

/** The words of a video: { ok, platform, url, title, author, text } or { ok: false, reason }. */
export function createVideoReader(read = safeRead) {
  return async function readVideo(raw) {
    const link = videoLink(raw);
    if (!link) return { ok: false, reason: "Paste a YouTube, TikTok or Instagram video link." };
    const reader = { youtube, tiktok, instagram }[link.platform];
    const result = await reader(link, read);
    return result.ok ? { ...result, platform: link.platform, url: link.url } : { ...result, platform: link.platform, url: link.url };
  };
}

export const readVideo = createVideoReader();
