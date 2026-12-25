// Build only user-facing static files; never expose repository or backend files.
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, extname } from "node:path";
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
