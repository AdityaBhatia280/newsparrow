// npm run build: sparrow/public + bundled sparrow/src → sparrow/dist (static output for Vercel), then a server syntax check.
import { build } from "esbuild";
import { zipSync } from "fflate";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const at = (...p) => path.join(ROOT, ...p);
const DIST = at("sparrow", "dist");

await fs.rm(DIST, { recursive: true, force: true });
await fs.cp(at("sparrow", "public"), DIST, { recursive: true });

// The browser extension, zipped for download from the site (fonts and images are already in sparrow/public).
// One package for Chrome, Edge, Brave, Opera, Vivaldi and Arc; one for Firefox, whose manifest differs:
// Firefox runs the worker as a background script and needs an add-on ID.
const extFiles = {};
async function addExtension(dir, prefix = "") {
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) await addExtension(full, prefix + entry.name + "/");
    else extFiles[prefix + entry.name] = new Uint8Array(await fs.readFile(full));
  }
}
await addExtension(at("extension"));
const manifest = JSON.parse(new TextDecoder().decode(extFiles["manifest.json"]));
// The Chrome Web Store refuses a description over 132 characters.
if (manifest.description.length > 132) throw new Error(`Extension description is ${manifest.description.length} characters; the Chrome Web Store allows 132.`);
const firefoxManifest = {
  ...manifest,
  background: { scripts: ["background.js"] },
  browser_specific_settings: { gecko: { id: "extension@sparrow.college", strict_min_version: "121.0" } },
};
const pack = (folder, files) =>
  zipSync(Object.fromEntries(Object.entries(files).map(([name, data]) => [folder + "/" + name, data])), { level: 9, mtime: new Date("2026-01-01T00:00:00Z") });
const extension = pack("sparrow-extension", extFiles);
await fs.writeFile(path.join(DIST, "sparrow-extension.zip"), extension);
// Firefox loads an add-on from the zip itself, so its files sit at the top level.
const firefox = zipSync(
  { ...extFiles, "manifest.json": new TextEncoder().encode(JSON.stringify(firefoxManifest, null, 2)) },
  { level: 9, mtime: new Date("2026-01-01T00:00:00Z") },
);
await fs.writeFile(path.join(DIST, "sparrow-extension-firefox.zip"), firefox);

// The pdf.js worker, for reading resumes in the browser (the file never leaves the device).
await fs.mkdir(path.join(DIST, "vendor"), { recursive: true });
await fs.copyFile(at("node_modules", "pdfjs-dist", "build", "pdf.worker.min.mjs"), path.join(DIST, "vendor", "pdf.worker.min.mjs"));

// The public contact address comes from the server environment at build time (Vercel exposes it to builds).
// Sparrow's public contact address; SPARROW_SUPPORT_EMAIL (read at build time) can override it.
const email = (process.env.SPARROW_SUPPORT_EMAIL || "sparrowinq@gmail.com").trim();
const validEmail = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(email);
if (!validEmail) console.warn("build: SPARROW_SUPPORT_EMAIL is not set. Legal pages will say the contact address isn't configured.");
const contact = validEmail
  ? `<a href="mailto:${email}">${email}</a>`
  : `<span class="contact-missing">the contact address shown here once Sparrow's operator adds it</span>`;
const year = String(new Date().getFullYear());
for (const file of await fs.readdir(DIST)) {
  if (!file.endsWith(".html")) continue;
  const full = path.join(DIST, file);
  const html = await fs.readFile(full, "utf8");
  await fs.writeFile(full, html.replaceAll("{{SUPPORT_CONTACT}}", contact).replaceAll("{{YEAR}}", year));
}

const common = {
  bundle: true,
  minify: true,
  legalComments: "none",
  logLevel: "warning",
  target: ["es2022", "chrome111", "safari16.4", "firefox115"],
  define: { "process.env.NODE_ENV": '"production"' },
  external: ["/fonts/*", "/images/*", "fs", "path", "url", "module", "canvas", "http", "https", "zlib", "stream", "node:*"],
};

const app = await build({
  ...common,
  entryPoints: { app: at("sparrow", "src", "main.jsx") },
  outdir: DIST,
  format: "esm",
  splitting: true,
  chunkNames: "chunks/[name]-[hash]",
  jsx: "automatic",
  jsxImportSource: "preact",
  metafile: true,
});

const site = await build({
  ...common,
  entryPoints: [
    { in: at("sparrow", "src", "styles", "site.css"), out: "site" },
    { in: at("sparrow", "src", "site.js"), out: "site" },
  ],
  outdir: DIST,
  format: "esm",
  metafile: true,
});

// The API runs as plain Node modules; catch syntax errors before deploying.
const serverFiles = [];
async function walk(dir) {
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) await walk(full);
    else if (entry.name.endsWith(".mjs")) serverFiles.push(full);
  }
}
await walk(at("server"));
await walk(at("shared"));
for (const file of serverFiles) execFileSync(process.execPath, ["--check", file], { stdio: "inherit" });

const size = (meta, name) => {
  const out = Object.entries(meta.outputs).find(([p]) => p.endsWith(name));
  return out ? `${(out[1].bytes / 1024).toFixed(1)} KB` : "—";
};
console.log(
  `Sparrow build ready: app.js ${size(app.metafile, "app.js")}, app.css ${size(app.metafile, "app.css")}, site.css ${size(site.metafile, "site.css")}, extension ${(extension.length / 1024).toFixed(1)} KB; ${serverFiles.length} server modules checked.`,
);
