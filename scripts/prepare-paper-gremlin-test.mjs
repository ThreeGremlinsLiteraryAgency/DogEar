// Isolated development artifact; never deploy this output to production.
import { cpSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
const root = fileURLToPath(new URL("../", import.meta.url));
const source = join(root, "cloudflare/site/dist");
const output = join(root, "cloudflare/site/test-dist");
const productionRef = "nrtutxjznkfvvbmaagum";
const productionHost = productionRef + ".supabase.co";
const testUrl = process.env.PG_TEST_SUPABASE_URL || "http://127.0.0.1:54321";
const testKey = process.env.PG_TEST_SUPABASE_PUBLISHABLE_KEY || "sb_publishable_test_backend_not_configured";
const parsed = new URL(testUrl);
if (parsed.hostname === productionHost || testUrl.includes(productionRef) ||
    parsed.username || parsed.password || parsed.search || parsed.hash || parsed.pathname !== "/" ||
    !((parsed.protocol === "https:" && parsed.hostname.endsWith(".supabase.co")) ||
      (parsed.protocol === "http:" && ["127.0.0.1", "localhost"].includes(parsed.hostname)))) {
  throw new Error("Test backend must be a separate Supabase project or local Supabase.");
}
if (!/^sb_publishable_[A-Za-z0-9_-]+$/.test(testKey)) throw Error("Use a test publishable key, not a secret.");
execFileSync(process.execPath, [join(root, "scripts/prepare-cloudflare-site.mjs")], {stdio:"inherit"});
rmSync(output, {recursive:true, force:true});
cpSync(source, output, {recursive:true});
const textExt = new Set([".html",".js",".css",".json",".xml",".txt",".svg"]);
let rewritten = 0;
function walk(dir) {
  for (const e of readdirSync(dir,{withFileTypes:true})) {
    const p=join(dir,e.name);
    if(e.isDirectory()) {walk(p);continue;}
    if(!textExt.has(extname(e.name))) continue;
    let s=readFileSync(p,"utf8");
    const productionKeys = [...s.matchAll(/sb_publishable_[A-Za-z0-9_-]+/g)].map(m=>m[0]);
    if (productionKeys.includes(testKey)) throw Error("Test key matches production key.");
    s=s.replaceAll("https://"+productionHost, parsed.origin).replace(/sb_publishable_[A-Za-z0-9_-]+/g,testKey);
    if(s.includes(productionRef)) throw Error("Production Supabase reference remains: "+p);
    if(e.name.endsWith(".html")){
      s=s.replace(/<head(?:\s[^>]*)?>/i, m=>m+'<meta name="robots" content="noindex,nofollow">');
      s=s.replace(/<body(?:\s[^>]*)?>/i,m=>m+'<div role="status" style="position:relative;z-index:99999;background:#63330d;color:white;padding:8px;text-align:center;font:14px system-ui">PAPER GREMLIN — TEST ENVIRONMENT · Not for customer use</div>');
    }
    writeFileSync(p,s);rewritten++;
  }
}
walk(output);
writeFileSync(join(output,"robots.txt"), "User-agent: *\nDisallow: /\n");
writeFileSync(join(output,"sitemap.xml"), "<?xml version=\"1.0\" encoding=\"UTF-8\"?><urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\"/>\n");
console.log("Prepared isolated test artifact ("+rewritten+" text files). Backend: "+parsed.origin);
