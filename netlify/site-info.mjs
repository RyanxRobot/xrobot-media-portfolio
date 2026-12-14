// Runs on Netlify before each deploy (netlify.toml → build.command). Never fails the deploy.
//
// 1. Writes data/site.json with the date of the commit being deployed, which the footer shows as
//    "Site last updated …" (filled in by xr-edit.js).
// 2. Stamps every local script on every page with a fingerprint of that file's contents
//    (./xr-ravers.js → ./xr-ravers.js?v=3f9a1c07de). Cloudflare tells browsers to keep scripts for
//    hours without checking, so without this a deploy could pair a new page with an old copy of a
//    script it needs. A changed file gets a new address; an unchanged one stays cached. This only
//    changes the deployed copy, never the files in the repo.
import { execSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";

let updated = "";
try { updated = execSync("git log -1 --format=%cI", { encoding: "utf8" }).trim(); } catch {}
if (!updated) updated = new Date().toISOString();

const info = { updated, commit: (process.env.COMMIT_REF || "").slice(0, 7) };
try {
  writeFileSync("data/site.json", JSON.stringify(info) + "\n");
  console.log("site-info:", info);
} catch (e) {
  console.warn("site-info: couldn't write data/site.json:", e.message);
}

try {
  const fingerprints = new Map();
  const fingerprint = (path) => {
    if (!fingerprints.has(path)) {
      fingerprints.set(path, existsSync(path) ? createHash("sha256").update(readFileSync(path)).digest("hex").slice(0, 10) : "");
    }
    return fingerprints.get(path);
  };
  // src="./name.js", src="./data/name.js" (and stylesheets), in the site's top-level pages.
  const LOCAL_ASSET = /(\s(?:src|href)=")\.\/((?:data\/)?[A-Za-z0-9_.-]+\.(?:js|css))(")/g;
  let stamped = 0, pages = 0;
  for (const page of readdirSync(".").filter((f) => f.endsWith(".html"))) {
    const html = readFileSync(page, "utf8");
    const out = html.replace(LOCAL_ASSET, (whole, before, path, after) => {
      const v = fingerprint(path);
      if (!v) return whole;
      stamped++;
      return `${before}./${path}?v=${v}${after}`;
    });
    if (out !== html) { writeFileSync(page, out); pages++; }
  }
  console.log(`site-info: fingerprinted ${stamped} script addresses on ${pages} pages`);
} catch (e) {
  console.warn("site-info: couldn't fingerprint scripts:", e.message);
}
