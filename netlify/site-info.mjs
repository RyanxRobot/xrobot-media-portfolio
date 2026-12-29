// Runs on Netlify before each deploy (netlify.toml → build.command). Never fails the deploy.
//
// 1. Writes data/site.json with the date of the commit being deployed, which the footer shows as
//    "Site last updated …" (filled in by xr-edit.js).
// 2. Gives every Colorado Ravers show its own link preview. The event page fills in the show with a
//    script, which Facebook doesn't run, so each show in data/ravers.js gets a copy of that page
//    (ravers-event-<id>.html) with the show's name, blurb and cover in its <head>, and a line in
//    _redirects that serves the copy at /events/<id>. Netlify reads _redirects before netlify.toml, so
//    the rules there stay as the fallback for shows without a copy. Both are made only for the deploy.
// 3. Stamps every local script on every page with a fingerprint of that file's contents
//    (./xr-ravers.js → ./xr-ravers.js?v=3f9a1c07de). Cloudflare tells browsers to keep scripts for
//    hours without checking, so without this a deploy could pair a new page with an old copy of a
//    script it needs. A changed file gets a new address; an unchanged one stays cached. This only
//    changes the deployed copy, never the files in the repo.
import { execSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import vm from "node:vm";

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
  const SITE = "https://coloradoravers.xrobot.media";
  const sandbox = { window: {} };
  vm.runInNewContext(readFileSync("data/ravers.js", "utf8"), sandbox, { timeout: 2000, filename: "data/ravers.js" });
  const page = readFileSync("xRobot Ravers Event.dc.html", "utf8");
  const headEnd = page.indexOf("</head>");
  if (headEnd < 0) throw new Error("the event page has no </head>");
  const esc = (v) => String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const rules = [], seen = new Set();
  for (const show of sandbox.window.XR_DATA.ravers.events || []) {
    const id = String((show && show.id) || "");
    try {
      if (!/^[A-Za-z0-9-]+$/.test(id)) throw new Error("its id may only use letters, numbers and hyphens");
      if (seen.has(id.toLowerCase())) throw new Error("another show has the same id");
      let head = page.slice(0, headEnd);
      // Swaps one tag; a tag that's missing or doubled means the event page changed, so leave that show out.
      const swap = (pattern, replacement) => {
        if ((head.match(new RegExp(pattern, "g")) || []).length !== 1) throw new Error(`the event page needs exactly one ${pattern}`);
        head = head.replace(new RegExp(pattern), () => replacement);
      };
      const current = /<meta name="description" content="([^"]*)">/.exec(head);
      const title = esc(`${show.name || id} · Colorado Ravers`);
      const about = String(show.blurb || "").trim() ? esc(String(show.blurb).trim()) : current ? current[1] : "";
      const url = `${SITE}/events/${id}`;
      const image = esc(new URL(show.cover || "assets/ravers-square.png", SITE + "/").href);
      swap('<title>[^<]*</title>', `<title>${title}</title>`);
      swap('<meta name="description" content="[^"]*">', `<meta name="description" content="${about}">`);
      swap('<meta property="og:title" content="[^"]*">', `<meta property="og:title" content="${title}">`);
      swap('<meta property="og:description" content="[^"]*">', `<meta property="og:description" content="${about}">`);
      // A wide card for a cover photo, a small one for the square logo.
      swap('<meta property="og:image" content="[^"]*">', `<meta property="og:image" content="${image}">
<meta property="og:url" content="${url}">
<meta name="twitter:card" content="${show.cover ? "summary_large_image" : "summary"}">
<link rel="canonical" href="${url}">`);
      const file = `ravers-event-${id}.html`;
      writeFileSync(file, head + page.slice(headEnd));
      seen.add(id.toLowerCase());
      for (const scheme of ["https", "http"]) rules.push(`${scheme}://coloradoravers.xrobot.media/events/${id} /${file} 200!`);
    } catch (e) {
      console.warn(`site-info: no link preview for show "${id}":`, e.message);
    }
  }
  if (rules.length) writeFileSync("_redirects", rules.join("\n") + "\n");
  console.log(`site-info: made link previews for ${seen.size} shows`);
} catch (e) {
  console.warn("site-info: couldn't make the shows' link previews:", e.message);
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
