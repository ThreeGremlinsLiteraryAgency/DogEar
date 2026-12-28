// Build only user-facing static files; never expose repository or backend files.
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, extname } from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../", import.meta.url));
const output = join(root, "cloudflare/site/dist");
const origin = "https://paper-gremlin.threegremlinsliteraryagency.workers.dev";
const rootExtensions = new Set([".html", ".js", ".css", ".svg", ".png", ".jpg", ".jpeg", ".webp", ".ico", ".xml", ".txt"]);
rmSync(output, { recursive: true, force: true });
mkdirSync(output, { recursive: true });
for (const entry of readdirSync(root, { withFileTypes: true })) {
  if (entry.isFile() && rootExtensions.has(extname(entry.name).toLowerCase()) && !entry.name.startsWith(".")) {
    cpSync(join(root, entry.name), join(output, entry.name));
  }
}
cpSync(join(root, "assets"), join(output, "assets"), { recursive: true, filter: (source) => !source.split(/[\\/]/).some(part => part.startsWith(".")) });
// Version the shared app stylesheet by content so a released style change is
// fetched immediately instead of reusing older browser/CDN query-string caches.
const skinName = "paper-gremlin-app.css";
const skinVersion = createHash("sha256").update(readFileSync(join(output, "assets", skinName))).digest("hex").slice(0, 12);
const skinReference = /paper-gremlin-app\.css\?v=[a-zA-Z0-9_-]+/g;
function refreshSkinReferences(file) {
  const before = readFileSync(file, "utf8");
  const after = before.replace(skinReference, skinName + "?v=" + skinVersion);
  if (before !== after) writeFileSync(file, after);
}
for (const entry of readdirSync(output, {withFileTypes:true})) {
  if (entry.isFile() && entry.name.endsWith(".html")) refreshSkinReferences(join(output, entry.name));
}
// The global navigation also injects the skin when a page lacks a direct link.
refreshSkinReferences(join(output, "assets", "paper-gremlin-nav.js"));
writeFileSync(join(output, "_redirects"), "/ /index.html 302\n");
const sitemapPath = join(output, "sitemap.xml");
writeFileSync(sitemapPath, readFileSync(sitemapPath, "utf8").replaceAll("https://threegremlinsliteraryagency.github.io/DogEar/", origin + "/"));
let count=0, bytes=0, max=0;
function check(dir) {
  for (const entry of readdirSync(dir, { withFileTypes:true })) {
    const filename=join(dir,entry.name);
    if(entry.isDirectory())check(filename);
    else {
      const size=statSync(filename).size;
      count++;bytes+=size;max=Math.max(max,size);
      if(size>25*1024*1024)throw Error("Asset exceeds Cloudflare limit: "+filename);
    }
  }
}
check(output);
if(count>20000)throw Error("Too many static assets");
console.log(`Prepared ${count} files, ${bytes} bytes; largest file ${max} bytes.`);
