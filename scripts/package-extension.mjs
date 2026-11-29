// npm run extension:package — store-ready packages in release/ (not committed):
//   release/sparrow-chrome-web-store.zip  (Chrome Web Store; also works for Edge Add-ons)
//   release/sparrow-firefox-addons.zip    (addons.mozilla.org)
// Same code as the site's downloads, minus the local-development addresses, which store reviewers would ask about.
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { zipSync } from "fflate";

const ROOT = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const EXT = path.join(ROOT, "extension");
const OUT = path.join(ROOT, "release");
const LOCAL = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//;

const files = {};
async function add(dir, prefix = "") {
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) await add(full, prefix + entry.name + "/");
    else files[prefix + entry.name] = new Uint8Array(await fs.readFile(full));
  }
}
await add(EXT);
const manifest = JSON.parse(new TextDecoder().decode(files["manifest.json"]));
manifest.host_permissions = manifest.host_permissions.filter((p) => !LOCAL.test(p));
const encode = (m) => new TextEncoder().encode(JSON.stringify(m, null, 2));
const zip = (m) => zipSync({ ...files, "manifest.json": encode(m) }, { level: 9, mtime: new Date("2026-01-01T00:00:00Z") });

await fs.mkdir(OUT, { recursive: true });
await fs.writeFile(path.join(OUT, "sparrow-chrome-web-store.zip"), zip(manifest));
await fs.writeFile(
  path.join(OUT, "sparrow-firefox-addons.zip"),
  zip({
    ...manifest,
    background: { scripts: ["background.js"] },
    browser_specific_settings: { gecko: { id: "extension@sparrow.college", strict_min_version: "121.0", data_collection_permissions: { required: ["websiteContent"] } } },
  }),
);
console.log(`Packaged Sparrow ${manifest.version} into release/: sparrow-chrome-web-store.zip, sparrow-firefox-addons.zip`);
